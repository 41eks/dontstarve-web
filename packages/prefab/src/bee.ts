import { ItemEntity } from '@dontstarve-web/inventory';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { createMemo, createRenderEffect, untrack, WorldContentKey, type ReadonlySignal } from '@dontstarve-web/signals';
import type { BrainWorld } from '../../behaviours/src/types';
import { BeeBrain } from '../../brains/src/beebrain';
import { KillerBeeBrain } from '../../brains/src/killerbeebrain';
import { OnAttacked as beecommon_OnAttacked, OnWorked as beecommon_OnWorked } from '../../brains/src/beecommon';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat, SpringCombatMod, type CombatInst } from '../../componets/src/combat';
import { ErodeAway } from '../../componets/src/erodeaway';
import { GetTime } from '../../componets/src/gameTimeScheduler';
import { Health } from '../../componets/src/health';
import { HomeSeeker } from '../../componets/src/homeseeker';
import { Inspectable } from '../../componets/src/inspectable';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { Pollinator } from '../../componets/src/pollinator';
import { Sleeper } from '../../componets/src/sleeper';
import { Tradable } from '../../componets/src/tradable';
import { Workable } from '../../componets/src/workable';
import { BeeStateGraph, type BeeGraph } from '../../stategraphs/src/SGbee';
import { addComponent } from './components';
import { BEE_CONFIG as CONFIG } from './generated/bee.schema';
import type * as Lua from './generated/bee.schema';
import { groundLootSpawner, type ItemPrefabWorld } from './groundPrefab';
import { bindItemWorld, type ItemPrefabDefinition } from './groundItems';
import { PrefabInstance } from './prefabInstance';
import { CreateBrainWorld } from './shadowcreature';
import {
  MakeFeedableSmallLivestock,
  MakeFeedableSmallLivestockPristine,
  MakeFlyingCharacterPhysics,
  MakeHauntableChangePrefab,
  MakeHauntablePanic,
  MakeInventoryFloatable,
  MakeSmallBurnableCharacter,
  MakeTinyFreezableCharacter,
} from './standardcomponents';

/**
 * prefabs/bee.lua: commonfn, workerbee and killerbee. Not ported: inst.AnimState:SetRayTestOnBB and the
 * DynamicShadow (Lua 145, 150, 166), which no TS display reads; the network and pristine calls (Lua 146, 172).
 */
const { clips, variants } = CONFIG;

/** inst.sounds: workersounds or killersounds (Lua 29-45). */
export type BeeSounds = (typeof variants)[keyof typeof variants]['sounds'];

/** inventoryitem:ChangeImageName's images: both are in images/inventoryimages.xml. */
const INVENTORY_ATLAS = 'images/inventoryimages.xml';

export class BeeInstance extends ItemEntity {
  declare readonly components: ItemEntity['components'] & {
    locomotor: LocoMotor;
    lootdropper: LootDropper;
    workable: Workable;
    burnable: import('../../componets/src/burnable').Burnable;
    propagator: import('../../componets/src/propagator').Propagator;
    freezable: import('../../componets/src/freezable').Freezable;
    health: Health;
    combat: Combat;
    sleeper?: Sleeper;
    knownlocations: KnownLocations;
    inspectable: Inspectable;
    tradable: Tradable;
    hauntable: import('../../componets/src/hauntable').Hauntable;
    /** workerbee's. */
    pollinator?: Pollinator<PrefabInstance>;
    /** childspawner.lua DoTakeOwnership adds it to a hive's child. */
    homeseeker?: HomeSeeker<PrefabInstance>;
  };
  /** SetStateGraph("SGbee"). */
  declare sg: BeeGraph;
  declare brain: BeeBrain | KillerBeeBrain | undefined;
  declare SoundEmitter: import('./soundEmitter').SoundEmitter;
  world!: BrainWorld;
  itemWorld!: ItemPrefabWorld;
  animstate!: AnimPlayback;
  erosion!: ErodeAway;
  /** TheWorld.state.iscaveday, isspring and iswinter, which the brain and worker_OnIsSpring read. */
  iscaveday?: ReadonlySignal<boolean>;
  isspring?: ReadonlySignal<boolean>;
  iswinter?: ReadonlySignal<boolean>;
  /** EntityScript:IsInLight's hysteresis without a LightWatcher: undefined until first asked. */
  inLight?: boolean;
  buzzing = false;
  EnableBuzz!: Lua.EnableBuzz;
  sounds!: BeeSounds;
  incineratesound!: string;
  // conventions-allow instance-method: BrainInst clock
  getTime() {
    return GetTime();
  }
  // conventions-allow instance-method: BrainInst random source
  random() {
    return Math.random();
  }
  // conventions-allow instance-method: EntityScript default loot level
  GetDeathLootLevel() {
    return 0;
  }
  // conventions-allow instance-method: EntityScript death loot for SGbee's death state
  DropDeathLoot() {
    this.components.lootdropper.DropLoot(this.getPosition());
  }
  /**
   * EntityScript:IsInLight (Lua 2070-2088) without a LightWatcher: TheSim:GetLightAtPoint against lightThresh .1 to
   * come into the light and darkThresh .05 to leave it.
   */
  // conventions-allow instance-method: EntityScript:IsInLight, which beebrain.lua's IsNight reads
  IsInLight(): boolean {
    const lightThresh = 0.1;
    const darkThresh = 0.05;
    const light = this.itemWorld.getLightLevel?.(this.getPosition()) ?? 1;
    const move_to_light = this.inLight === false && light >= lightThresh;
    if (move_to_light || (this.inLight !== false && light <= darkThresh)) {
      this.inLight = move_to_light;
    }
    return this.inLight !== false;
  }
  /** childspawner.lua DoTakeOwnership (Lua 457-469): the hive becomes the remembered home and the homeseeker's. */
  // conventions-allow instance-method: ChildSpawnerChild.setHome, which childspawner:TakeOwnership calls on the child
  setHome(home?: PrefabInstance): void {
    if (home === undefined) {
      this.components.homeseeker?.SetHome(undefined);
      return;
    }
    this.components.knownlocations.RememberLocation('home', home.getPosition());
    (this.components.homeseeker ?? addComponent(this, 'homeseeker', HomeSeeker<PrefabInstance>)).SetHome(home);
  }
  // conventions-allow instance-method: Transform:SetFourFaced draws the heading with four facings
  override setRotation(degrees: number) {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

// Lua 47-54
const OnWorked: Lua.OnWorked = (inst, worker) => {
  inst.PushEvent('detachchild');
  const inventory = (worker.components as { inventory?: { GiveItem(item: ItemEntity, src_pos?: unknown): unknown } })
    .inventory;
  if (inventory !== undefined) {
    inst.SoundEmitter.KillAllSounds();

    // inventory:GiveItem(inst, nil, inst:GetPosition()): TS GiveItem has no slot argument.
    inventory.GiveItem(inst, inst.getPosition());
  }
};

// Lua 56-58
const bonus_damage_via_allergy: Lua.bonus_damage_via_allergy = (_inst, target) =>
  (target.hasTag('allergictobees') && CONFIG.combat.allergyExtraDamage) || 0;

// Lua 60-80
const OnDropped: Lua.OnDropped = inst => {
  if (inst.buzzing && !(inst.IsAsleep() || inst.SoundEmitter.PlayingSound('buzz'))) {
    inst.SoundEmitter.PlaySound(inst.sounds.buzz, 'buzz');
  }
  inst.sg.goToState('catchbreath');
  if (inst.components.workable !== undefined) {
    inst.components.workable.SetWorkLeft(1);
  }
  if (inst.components.stackable !== undefined && inst.components.stackable.IsStack()) {
    const { x, y, z } = inst.getPosition();
    while (inst.components.stackable.IsStack()) {
      const item = inst.components.stackable.Get();
      if (item !== undefined) {
        if (item.components.inventoryitem !== undefined) {
          item.components.inventoryitem.OnDropped();
        }
        // item.Physics:Teleport(x, y, z)
        item.setPosition(x, y, z);
        item.physics.Teleport();
      }
    }
  }
};

// Lua 82-86
const OnPickedUp: Lua.OnPickedUp = inst => {
  inst.sg.goToState('idle');
  inst.SoundEmitter.KillSound('buzz');
  inst.SoundEmitter.KillAllSounds();
};

// Lua 88-100
const EnableBuzz: Lua.EnableBuzz = luaFunction('EnableBuzz', (inst: BeeInstance, enable: boolean) => {
  if (enable) {
    if (!inst.buzzing) {
      inst.buzzing = true;
      if (!(inst.components.inventoryitem.IsHeld() || inst.IsAsleep() || inst.SoundEmitter.PlayingSound('buzz'))) {
        inst.SoundEmitter.PlaySound(inst.sounds.buzz, 'buzz');
      }
    }
  } else if (inst.buzzing) {
    inst.buzzing = false;
    inst.SoundEmitter.KillSound('buzz');
  }
});

// Lua 102-106
const OnWake: Lua.OnWake = inst => {
  if (inst.buzzing && !(inst.components.inventoryitem.IsHeld() || inst.SoundEmitter.PlayingSound('buzz'))) {
    inst.SoundEmitter.PlaySound(inst.sounds.buzz, 'buzz');
  }
};

// Lua 108-110
const OnSleep: Lua.OnSleep = inst => {
  inst.SoundEmitter.KillSound('buzz');
};

// Lua 112-114
const RETARGET_MUST_TAGS = ['_combat', '_health'];
const RETARGET_CANT_TAGS = ['insect', 'INLIMBO', 'plantkin'];
const RETARGET_ONEOF_TAGS = ['character', 'animal', 'monster'];

/** The retarget functions' guy test (Lua 117-120, 129-132). Not ported: the skilltreeupdater, which no target has. */
const CanTarget = (inst: BeeInstance, guy: unknown): boolean =>
  guy instanceof PrefabInstance && inst.components.combat.CanTarget(guy as CombatInst);

// Lua 115-124
const KillerRetarget: Lua.KillerRetarget = luaFunction('KillerRetarget', (inst: BeeInstance) => {
  const found = inst.world.findEntity(
    inst,
    dstUnitsToWorld(SpringCombatMod(8)),
    guy => CanTarget(inst, guy),
    RETARGET_MUST_TAGS,
    RETARGET_CANT_TAGS,
    RETARGET_ONEOF_TAGS,
  );
  return found instanceof PrefabInstance ? found : undefined;
});

// Lua 126-137
const SpringBeeRetarget: Lua.SpringBeeRetarget = luaFunction('SpringBeeRetarget', (inst: BeeInstance) => {
  if (!(inst.isspring?.value ?? false)) {
    return false;
  }
  const found = inst.world.findEntity(
    inst,
    dstUnitsToWorld(4),
    guy => CanTarget(inst, guy),
    RETARGET_MUST_TAGS,
    RETARGET_CANT_TAGS,
    RETARGET_ONEOF_TAGS,
  );
  return found instanceof PrefabInstance ? found : undefined;
});

/** WatchWorldState(var, fn) for a TheWorld.state flag read from a world content signal. */
function WatchWorldState(
  inst: BeeInstance,
  state: ReadonlySignal<boolean>,
  fn: (inst: BeeInstance, v: boolean) => void,
) {
  let last = untrack(() => state.value);
  inst.onRemove(
    createRenderEffect(() => {
      const next = state.get();
      if (next !== last) {
        last = next;
        untrack(() => fn(inst, next));
      }
    }),
  );
}

export function beePrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  const animTimings = {
    lengths: new Map(Object.entries(CONFIG.clipSeconds)),
    frameRates: new Map(
      Object.values(clips)
        .filter(clip => (CONFIG.clipSeconds as Record<string, number>)[clip.name] !== undefined)
        .map(clip => [clip.name, clip.frames / (CONFIG.clipSeconds as Record<string, number>)[clip.name]!] as const),
    ),
  };

  // Lua 139-245
  const commonfn = (prefab: keyof typeof variants, build: string, tags: readonly string[]): BeeInstance => {
    const inst = world.newItem(prefab, (...args) => new BeeInstance(...args));
    inst.itemWorld = world;
    inst.AddSoundEmitter();
    // Not ported (Lua 145, 150): the DynamicShadow.
    MakeFlyingCharacterPhysics(inst, CONFIG.physics.mass, CONFIG.physics.radius);
    // Lua 151: Transform:SetFourFaced, in setRotation.
    inst.sprite.resetPresentation({ name: clips[CONFIG.initialClip].name, billboard: true });
    inst.sprite.setFacingRotation(inst.rotation, CONFIG.facings);

    // Lua 153-161
    inst.addTag('bee');
    inst.addTag('insect');
    inst.addTag('smallcreature');
    inst.addTag('cattoyairborne');
    inst.addTag('flying');
    inst.addTag('ignorewalkableplatformdrowning');
    for (const v of tags) {
      inst.addTag(v);
    }

    // Lua 163-165
    inst.animstate = new AnimPlayback(animTimings.lengths, event => inst.PushEvent(event), animTimings.frameRates);
    inst.AnimState.BindPlayback(inst.animstate, () => animTimings);
    inst.AnimState.DeclareAnimationAssets([CONFIG.archive], world.sprites.archives);
    inst.AnimState.SetBank(CONFIG.bank);
    inst.AnimState.SetBuild(build);
    inst.sprite.setAnimState(inst.AnimState.json, world.sprites.archives);
    bindItemWorld(inst, world);
    inst.world = CreateBrainWorld(inst, {
      isPassableAtPoint: (p, allowWater) =>
        (world.rabbitWorld?.isWalkable(p) ?? true) || (allowWater === true && world.map?.isOceanAtPoint(p) === true),
    });
    inst.AnimState.PlayAnimation(clips.idle.name, true);
    // Not ported (Lua 166): SetRayTestOnBB.

    // Lua 168-170
    MakeInventoryFloatable(inst);
    MakeFeedableSmallLivestockPristine(inst);

    // Lua 178-181
    const loco = addComponent(inst, 'locomotor', LocoMotor); // locomotor must be constructed before the stategraph
    loco.EnableGroundSpeedMultiplier(false);
    loco.SetTriggersCreep(false);
    inst.SetStateGraph(i => BeeStateGraph(i));

    // Lua 183-190: stackable and inventoryitem are the ItemEntity's own.
    const item = inst.components.inventoryitem;
    item.nobounce = CONFIG.inventoryitem.nobounce;
    item.canbepickedup = CONFIG.inventoryitem.canbepickedup;
    item.canbepickedupalive = CONFIG.inventoryitem.canbepickedupalive;
    item.pushlandedevents = CONFIG.inventoryitem.pushlandedevents;

    // Lua 194-197
    const { spawnGroundItem } = world;
    const loot = addComponent(
      inst,
      'lootdropper',
      LootDropper,
      spawnGroundItem ? groundLootSpawner({ spawnGroundItem }) : () => undefined,
    );
    for (const { prefab: lootprefab, weight } of CONFIG.loot.random) {
      loot.AddRandomLoot(lootprefab, weight);
    }
    loot.numrandomloot = CONFIG.loot.count;

    // Lua 200-203
    const workable = addComponent(inst, 'workable', Workable);
    workable.SetWorkAction(CONFIG.workable.action);
    workable.SetWorkLeft(CONFIG.workable.workLeft);
    workable.SetOnFinishCallback((_, worker) => OnWorked(inst, worker as PrefabInstance));

    // Lua 205-206
    MakeSmallBurnableCharacter(inst, CONFIG.combat.hitSymbol, { x: 0, y: -1, z: 1 });
    MakeTinyFreezableCharacter(inst, CONFIG.combat.hitSymbol, { x: 0, y: -1, z: 1 });

    // Lua 210-215
    const health = addComponent(inst, 'health', Health);
    // health.lua SetVal: a dead bee erodes away after two seconds.
    inst.erosion = new ErodeAway(
      amount => inst.sprite.setErosion(amount),
      () => inst.remove(),
      1 / 30,
    );
    health.SetDeathFade(() => {
      inst.persists = false;
      inst.addTag('NOCLICK');
      inst.erosion.start(2);
    });
    inst.onRemove(() => inst.erosion.dispose());
    const combat = addComponent(inst, 'combat', Combat);
    combat.SetRange(dstUnitsToWorld(CONFIG.combat.range));
    combat.hiteffectsymbol = CONFIG.combat.hitSymbol;
    combat.SetPlayerStunlock(CONFIG.combat.playerStunlock);
    combat.bonusdamagefn = (attacker, target, damage, weapon) =>
      bonus_damage_via_allergy(attacker as BeeInstance, target as PrefabInstance, damage, weapon as PrefabInstance);

    // Lua 219-220
    const watch = world.getWatchWorldContent;
    if (watch) {
      const sleeper = addComponent(inst, 'sleeper', Sleeper, watch, () => inst.random(), WORLD_SCALE);
      sleeper.watchlight = CONFIG.sleeper.watchlight;
    }

    // Lua 223-231
    addComponent(inst, 'knownlocations', KnownLocations);
    addComponent(inst, 'inspectable', Inspectable);
    addComponent(inst, 'tradable', Tradable);

    // Lua 233-234
    inst.ListenForEvent('attacked', (_, data) => beecommon_OnAttacked(inst, data));
    inst.ListenForEvent('worked', (_, data) =>
      beecommon_OnWorked(inst, data as Parameters<typeof beecommon_OnWorked>[1]),
    );

    // Lua 236
    MakeFeedableSmallLivestock(
      inst,
      CONFIG.perishTime,
      i => OnPickedUp(i as BeeInstance),
      i => OnDropped(i as BeeInstance),
    );

    // Lua 239-242
    inst.buzzing = true;
    inst.EnableBuzz = EnableBuzz;
    inst.OnEntityWake = () => OnWake(inst);
    inst.OnEntitySleep = () => OnSleep(inst);

    // TheWorld.state's iscaveday (the clock's day phase, the cave clock not being separate), isspring and iswinter.
    if (watch) {
      const cleanups: (() => void)[] = [];
      const cycle = watch(WorldContentKey.Cycle, stop => cleanups.push(stop));
      const season = watch(WorldContentKey.Season, stop => cleanups.push(stop));
      const iscaveday = createMemo(() => cycle.get() === 'day');
      const isspring = createMemo(() => season.get().season === 'spring');
      const iswinter = createMemo(() => season.get().season === 'winter');
      inst.iscaveday = iscaveday;
      inst.isspring = isspring;
      inst.iswinter = iswinter;
      inst.onRemove(() => {
        iscaveday.dispose();
        isspring.dispose();
        iswinter.dispose();
        cleanups.forEach(stop => stop());
      });
    }
    inst.onRemove(() => inst.animstate.dispose());
    return inst;
  };

  // Lua 250-258
  const worker_OnIsSpring: Lua.worker_OnIsSpring = (inst, isspring) => {
    if (isspring) {
      inst.AnimState.SetBuild(CONFIG.spring.build);
      inst.components.inventoryitem.ChangeImageName(`${CONFIG.spring.image}.tex`, INVENTORY_ATLAS);
    } else {
      inst.AnimState.SetBuild(variants.bee.build);
      // ChangeImageName(): the prefab's own image.
      inst.components.inventoryitem.ChangeImageName('bee.tex', INVENTORY_ATLAS);
    }
  };

  // Lua 260-288
  const workerbee: Lua.workerbee = () => {
    //pollinator (from pollinator component) added to pristine state for optimization
    //for searching: inst:AddTag("pollinator")
    const inst = commonfn('bee', variants.bee.build, ['worker', 'pollinator']);

    if (inst.isspring !== undefined) {
      WatchWorldState(inst, inst.isspring, worker_OnIsSpring);
      if (inst.isspring.value) {
        worker_OnIsSpring(inst, true);
      }
    }

    inst.components.health.SetMaxHealth(variants.bee.health);
    inst.components.combat.SetDefaultDamage(variants.bee.damage);
    inst.components.combat.SetAttackPeriod(variants.bee.attackPeriod);
    inst.components.combat.SetRetargetFunction(
      variants.bee.retarget.period,
      () => SpringBeeRetarget(inst) || undefined,
    );
    addComponent(inst, 'pollinator', Pollinator<PrefabInstance>);
    inst.SetBrain(i => new BeeBrain(i));
    inst.sounds = variants.bee.sounds;

    MakeHauntableChangePrefab(inst, 'killerbee');
    inst.components.hauntable.panicable = true;

    inst.incineratesound = inst.sounds.death;

    return inst;
  };

  // Lua 290-294
  const OnSpawnedFromHaunt: Lua.OnSpawnedFromHaunt = inst => {
    if (inst.components.hauntable !== undefined) {
      inst.components.hauntable.Panic();
    }
  };

  // Lua 296-316
  const killerbee: Lua.killerbee = () => {
    const inst = commonfn('killerbee', variants.killerbee.build, ['killer', 'scarytoprey']);

    inst.components.health.SetMaxHealth(variants.killerbee.health);
    inst.components.combat.SetDefaultDamage(variants.killerbee.damage);
    inst.components.combat.SetAttackPeriod(variants.killerbee.attackPeriod);
    inst.components.combat.SetRetargetFunction(variants.killerbee.retarget.period, () => KillerRetarget(inst));
    inst.SetBrain(i => new KillerBeeBrain(i));
    inst.sounds = variants.killerbee.sounds;

    MakeHauntablePanic(inst);
    inst.ListenForEvent('spawnedfromhaunt', () => OnSpawnedFromHaunt(inst));

    inst.incineratesound = inst.sounds.death;

    return inst;
  };

  const definition = (prefab: keyof typeof variants, fn: () => BeeInstance): ItemPrefabDefinition => ({
    fn,
    assets: {
      animationArchive: CONFIG.archive,
      bank: CONFIG.bank,
      // bee.lua's assets: both builds, as the worker switches to the angry one in spring.
      buildArchives: [
        variants[prefab].build,
        prefab === 'bee' ? CONFIG.spring.build : variants.bee.build,
        'frozen.zip',
      ],
    },
    onSpawned(inst) {
      if (!(inst instanceof BeeInstance)) {
        return;
      }
      world.configureItem(inst);
      if (world.physics) {
        inst.bindPhysics(world.physics, () => inst.getPosition(), true);
      }
    },
  });
  // Lua 318-319
  return {
    bee: definition('bee', workerbee),
    killerbee: definition('killerbee', killerbee),
  };
}
