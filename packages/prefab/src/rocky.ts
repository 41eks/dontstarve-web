import { ItemEntity } from '@dontstarve-web/inventory';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import {
  GetTime,
  WorldContentKey,
  createRenderEffect,
  untrack,
  type GetWatchWorldContent,
  type ReadonlySignal,
} from '@dontstarve-web/signals';
import type { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { RockyBrain } from '../../brains/src/rockybrain';
import { RockyStateGraph, type RockyGraph } from '../../stategraphs/src/SGrocky';
import { AcidInfusible } from '../../componets/src/acidinfusible';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat } from '../../componets/src/combat';
import { Eater } from '../../componets/src/eater';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Follower } from '../../componets/src/follower';
import type { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { HerdMember } from '../../componets/src/herdmember';
import { Inspectable } from '../../componets/src/inspectable';
import { Inventory } from '../../componets/src/inventory';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, type LootSpawn } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { Scaler } from '../../componets/src/scaler';
import { Sleeper } from '../../componets/src/sleeper';
import { SpawnFader } from '../../componets/src/spawnfader';
import { Trader } from '../../componets/src/trader';
import { spawnAcidSmokeFx } from './acidsmoke_fx';
import { addComponent } from './components';
import { createInventoryEquipmentViews } from './equipmentVisual';
import { ROCKY_CONFIG as CONFIG } from './generated/rocky.schema';
import type * as Lua from './generated/rocky.schema';
import { herdSpawn, type HerdInstance } from './herds';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { CreateBrainWorld } from './shadowcreature';
import type { SoundEmitter } from './soundEmitter';
import { AddHauntableCustomReaction, MakeCharacterPhysics, MakeHauntablePanic } from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

export const ROCKY_ID = CONFIG.prefab;
const { tuning, colours } = CONFIG;

export type RockyWorld = Pick<PrefabWorldContext, 'physics' | 'pathfinder' | 'groundMap'> &
  Required<Pick<PrefabWorldContext, 'player'>> & {
    spawnPrefab(prefab: string, position: ReadonlyVector3): PrefabInstance | undefined;
    getWatchWorldContent: GetWatchWorldContent;
    isWalkable(position: Vector3): boolean;
    spawnLoot: LootSpawn;
    restoreItem: PrefabWorldContext['restoreItem'];
    dropItem: ConstructorParameters<typeof Inventory>[2];
    spawnItem: NonNullable<ConstructorParameters<typeof Inventory>[3]>;
  };

const LENGTHS = new Map(Object.entries(CONFIG.clipSeconds));
const FRAME_RATES = new Map(
  Object.values(CONFIG.clips).map(clip => [clip.name, clip.frames / CONFIG.clipSeconds[clip.name]] as const),
);
export const ROCKY_ART = {
  animationArchive: CONFIG.animationArchives[0],
  buildArchives: [CONFIG.buildArchive, 'frozen.zip'],
  bank: CONFIG.bank,
};

/** prefabs/rocky.lua: the rock lobster. */
export class RockyInstance extends PrefabInstance {
  OpenEquipmentView?: import('@dontstarve-web/signals').EquipmentOwner['OpenEquipmentView'];
  get id() {
    return String(this.entityId);
  }
  declare readonly components: PrefabInstance['components'] & {
    spawnfader: SpawnFader;
    acidinfusible: AcidInfusible;
    combat: Combat;
    eater: Eater;
    follower: Follower<PrefabInstance>;
    health: Health;
    herdmember: HerdMember<HerdInstance>;
    inspectable: Inspectable;
    inventory: Inventory;
    knownlocations: KnownLocations;
    locomotor: LocoMotor;
    lootdropper: LootDropper;
    scaler: Scaler<RockyInstance>;
    sleeper: Sleeper;
    trader: Trader;
    hauntable: Hauntable;
  };
  declare sg: RockyGraph;
  declare brain: RockyBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  world!: BrainWorld;
  animstate!: AnimPlayback;
  erosion!: ErodeAway;
  /** TheWorld.state.isacidraining. */
  isacidraining!: ReadonlySignal<boolean>;
  colour_idx!: number;
  sizeupdatetask?: EntityTask;
  _last_hitreact_time?: number;
  // conventions-allow instance-method: simulation clock for BrainInst.
  getTime() {
    return GetTime();
  }
  // conventions-allow instance-method: BrainInst random source.
  random() {
    return Math.random();
  }
  // conventions-allow instance-method: EntityScript death callback; inventory.lua drops everything on "death".
  DropDeathLoot() {
    this.components.inventory.DropEverything();
    this.components.lootdropper.DropLoot(this.getPosition());
  }
  // conventions-allow instance-method: default EntityScript death level.
  GetDeathLootLevel() {
    return 0;
  }
  // conventions-allow instance-method: Transform.SetFourFaced projects the rotation onto the sprite.
  override setRotation(degrees: number) {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

// Lua 26-28
const ShouldSleep: Lua.ShouldSleep = luaFunction(
  'ShouldSleep',
  (inst: RockyInstance) => inst.components.sleeper.GetTimeAwake() > tuning.TOTAL_DAY_TIME * 2,
);

// Lua 30-32
const ShouldWake: Lua.ShouldWake = luaFunction(
  'ShouldWake',
  (inst: RockyInstance) => inst.components.sleeper.GetTimeAsleep() > tuning.TOTAL_DAY_TIME * 0.5,
);

// Lua 34-36
const IsHost: Lua.IsHost = luaFunction('IsHost', dude => dude.hasTag('shadowthrall_parasite_hosted'));

// Lua 38-49
const OnAttacked: Lua.OnAttacked = luaFunction('OnAttacked', (inst: RockyInstance, data): void => {
  inst.components.combat.SetTarget(data.attacker);

  if (inst.hasTag('shadowthrall_parasite_hosted')) {
    inst.components.combat.ShareTarget(data.attacker, dstUnitsToWorld(20), IsHost, 10);
  } else {
    inst.components.combat.ShareTarget(data.attacker, dstUnitsToWorld(20), dude => dude.prefab === inst.prefab, 2);
  }
});

// Lua 51-63
const grow: Lua.grow = luaFunction('grow', (inst: RockyInstance, dt: number): boolean => {
  if (inst.components.scaler.scale < tuning.ROCKY_MAX_SCALE) {
    const new_scale = Math.min(inst.components.scaler.scale + tuning.ROCKY_GROW_RATE * dt, tuning.ROCKY_MAX_SCALE);
    inst.components.scaler.SetScale(new_scale);

    return true;
  } else {
    return false;
  }
});

// Lua 65-84. The rainimmunity component is not ported.
const on_size_update: Lua.on_size_update = luaFunction('on_size_update', (inst: RockyInstance, dt: number): void => {
  const { rainimmunity } = inst.components as { readonly rainimmunity?: unknown };
  if (!rainimmunity && inst.isacidraining.value) {
    if (inst.components.scaler.scale > tuning.ROCKY_MIN_SCALE) {
      const new_scale = Math.max(
        inst.components.scaler.scale - tuning.ROCKY_ACIDRAIN_SHRINK_RATE * dt,
        tuning.ROCKY_MIN_SCALE,
      );
      inst.components.scaler.SetScale(new_scale);
    } else if (inst.sizeupdatetask) {
      inst.sizeupdatetask.Cancel();
      inst.sizeupdatetask = undefined;
    }
  } else {
    const grew = grow(inst, 500);
    if (!grew && inst.sizeupdatetask) {
      inst.sizeupdatetask.Cancel();
      inst.sizeupdatetask = undefined;
    }
  }
});

// Lua 86-94
const applyscale: Lua.applyscale = luaFunction('applyscale', (inst: RockyInstance, scale: number): void => {
  inst.components.combat.SetDefaultDamage(tuning.ROCKY_DAMAGE * scale);

  inst.components.locomotor.walkspeed = dstUnitsToWorld(tuning.ROCKY_WALK_SPEED / scale);

  const percent = inst.components.health.GetPercent();
  inst.components.health.SetMaxHealth(tuning.ROCKY_HEALTH * scale);
  inst.components.health.SetPercent(percent);
});

// Lua 96-103
const OnGrowthStateDirty: Lua.OnGrowthStateDirty = luaFunction('OnGrowthStateDirty', (inst: RockyInstance): void => {
  if (!inst.sizeupdatetask) {
    // If acid rain starts or stops, queue up a check for whether
    // we should start growing or shrinking again.
    const dt = 60 + Math.random() * 10;
    inst.sizeupdatetask = inst.DoPeriodicTask(dt, () => on_size_update(inst, dt));
  }
});

// Lua 105-107
const ShouldAcceptItem: Lua.ShouldAcceptItem = luaFunction(
  'ShouldAcceptItem',
  (_inst: RockyInstance, item: ItemEntity) =>
    item.components.edible !== undefined && item.components.edible.foodtype === 'ELEMENTAL',
);

// Lua 109-142
const OnGetItemFromPlayer: Lua.OnGetItemFromPlayer = luaFunction(
  'OnGetItemFromPlayer',
  (inst: RockyInstance, giver: PrefabInstance, item: ItemEntity): void => {
    const { combat, follower, inventory, sleeper } = inst.components;
    if (
      item.components.edible !== undefined &&
      item.components.edible.foodtype === 'ELEMENTAL' &&
      item.components.inventoryitem !== undefined &&
      //make sure it didn't drop due to pockets full
      ((item.components.inventoryitem.GetGrandOwner() as unknown) === inst ||
        //could be merged into a stack
        (!item.isValid() &&
          inventory
            .GetItems()
            .some(obj => obj.prefab === item.prefab && (obj.components.stackable?.stacksize ?? 1) > 1)))
    ) {
      if (combat.TargetIs(giver)) {
        combat.SetTarget(undefined);
      } else if (giver.components.leader !== undefined) {
        // Not ported (Lua 126): giver.components.minigame_participator; there are no minigames.
        giver.PushEvent('makefriend');
        giver.components.leader.AddFollower(inst);
        follower.AddLoyaltyTime(
          giver.hasTag('polite') ? tuning.ROCKY_LOYALTY + tuning.ROCKY_POLITENESS_LOYALTY_BONUS : tuning.ROCKY_LOYALTY,
        );
        inst.sg.goToState('rocklick');
      }
    }

    if (sleeper.IsAsleep()) {
      sleeper.WakeUp();
    }
  },
);

// Lua 144-149
const OnRefuseItem: Lua.OnRefuseItem = luaFunction('OnRefuseItem', (inst: RockyInstance): void => {
  if (inst.components.sleeper.IsAsleep()) {
    inst.components.sleeper.WakeUp();
  }
  inst.PushEvent('refuseitem');
});

// AnimState:SetMultColour(unpack(colours[colour_idx])), for Lua 164 and 224.
const SetColour = (inst: RockyInstance): void => inst.sprite.setMultColour([...colours[inst.colour_idx - 1]]);

// Lua 153-155
const onsave: Lua.onsave = luaFunction('onsave', (inst: RockyInstance, data): void => {
  data.colour = inst.colour_idx;
});

// Lua 157-167
const onload: Lua.onload = luaFunction('onload', (inst: RockyInstance, data): void => {
  if (!data) {
    return;
  }

  if (data.colour !== undefined) {
    if (colours[data.colour - 1] !== undefined) {
      inst.colour_idx = data.colour;
      SetColour(inst);
    }
  }
});

// Lua 169-182
const CustomOnHaunt: Lua.CustomOnHaunt = luaFunction('CustomOnHaunt', (inst: RockyInstance): boolean => {
  if (Math.random() <= tuning.HAUNT_CHANCE_OCCASIONAL) {
    grow(inst, 500);
    inst.components.hauntable.SetHauntValueForHaunt(tuning.HAUNT_MEDIUM);
    if (inst.sizeupdatetask) {
      inst.sizeupdatetask.Cancel();
      inst.sizeupdatetask = undefined;
      OnGrowthStateDirty(inst);
    }
    return true;
  } else {
    return false;
  }
});

/** health.lua SetVal's erosion of a dead rocky that leaves no corpse, and the clip clock that sleeps with the entity. */
function BindDeathFadeAndClock(inst: RockyInstance): void {
  inst.erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    1 / 30,
    inst,
  );
  inst.components.health.SetDeathFade(() => {
    inst.persists = false;
    inst.addTag('NOCLICK');
    inst.erosion.start(2);
  });
  inst.onRemove(() => inst.erosion.dispose());

  let shownStatus = inst.status.value;
  inst.onRemove(
    createRenderEffect(() => {
      const status = inst.status.get();
      if (status === shownStatus) {
        return;
      }
      shownStatus = status;
      untrack(() => {
        if (status === 'asleep') {
          inst.animstate.pause();
        } else if (status === 'active') {
          inst.animstate.resume();
        }
      });
    }),
  );
}

// Lua 186-320
function fn(world: RockyWorld, position: ReadonlyVector3, sprites: SpriteResources): RockyInstance {
  const clip = CONFIG.clips[CONFIG.initialClip].name;
  const inst = new RockyInstance(CONFIG.prefab, new SpriteState({ name: clip, billboard: true }));
  inst.setPosition(position.x, position.y, position.z);
  inst.BindWorld({
    getWatchWorldContent: world.getWatchWorldContent,
    restoreItem: world.restoreItem,
    groundMap: world.groundMap,
    player: world.player,
    spawnPrefab: world.spawnPrefab,
  });

  // Lua 189-197. MakeCharacterPhysics is the definition's physics.
  inst.AddSoundEmitter();
  // Lua 192, 214
  inst.AddDynamicShadow().SetSize(1.75, 1.75);
  inst.setRotation(0);

  // Lua 199-208
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 210-212
  inst.AnimState.DeclareAnimationAssets(CONFIG.animationArchives.slice(0, 1), sprites.archives);
  inst.AnimState.SetBank(CONFIG.bank);
  inst.AnimState.SetBuild(CONFIG.buildArchive);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.BindPlayback(inst.animstate);
  inst.AnimState.PlayAnimation(clip, CONFIG.initialLoop);

  // Lua 216
  addComponent(inst, 'spawnfader', SpawnFader);

  // Lua 223-224
  inst.colour_idx = Math.floor(Math.random() * colours.length) + 1;
  SetColour(inst);

  // Lua 227-230
  inst.isacidraining = world.getWatchWorldContent(WorldContentKey.IsAcidRaining, stop => inst.onRemove(stop));
  const acidinfusible = addComponent(inst, 'acidinfusible', AcidInfusible, world.getWatchWorldContent);
  acidinfusible.SetFXLevel(CONFIG.acidFxLevel);
  acidinfusible.SetFXSpawner(() => spawnAcidSmokeFx(inst, sprites));
  acidinfusible.SetOnInfuseFn(() => OnGrowthStateDirty(inst));
  acidinfusible.SetOnUninfuseFn(() => OnGrowthStateDirty(inst));

  // Lua 233-236
  const combat = addComponent(inst, 'combat', Combat);
  combat.SetAttackPeriod(CONFIG.combat.attackPeriod);
  combat.SetRange(dstUnitsToWorld(CONFIG.combat.range));
  combat.SetDefaultDamage(CONFIG.combat.damage);

  // Lua 239-240
  const eater = addComponent(inst, 'eater', Eater);
  eater.SetDiet(...CONFIG.diet);

  // Lua 243-244
  const follower = addComponent(inst, 'follower', Follower<PrefabInstance>, (leader, distance) =>
    inst.IsNear(leader, distance),
  );
  follower.maxfollowtime = CONFIG.maxfollowtime;

  // Lua 247-248
  const health = addComponent(inst, 'health', Health);
  health.SetMaxHealth(CONFIG.health);
  BindDeathFadeAndClock(inst);

  // Lua 251-252
  const herdmember = addComponent(inst, 'herdmember', HerdMember, herdSpawn(world.spawnPrefab));
  herdmember.SetHerdPrefab(CONFIG.herdprefab);

  // Lua 255
  addComponent(inst, 'inspectable', Inspectable);

  // Lua 258
  addComponent(inst, 'inventory', Inventory, 15, world.dropItem, world.spawnItem);
  inst.OpenEquipmentView = createInventoryEquipmentViews(inst, sprites);

  // Lua 261
  addComponent(inst, 'knownlocations', KnownLocations);

  // Lua 264-268. Not ported (Lua 267): pathcaps { ignorecreep = false }, the path finder's default.
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, { pathfinder: world.pathfinder });
  locomotor.SetSlowMultiplier(CONFIG.slowMultiplier);
  locomotor.SetTriggersCreep(false);
  locomotor.walkspeed = dstUnitsToWorld(CONFIG.walkspeed);

  // Lua 271-272
  const lootdropper = addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot);
  lootdropper.SetLoot(CONFIG.loot);

  // Lua 275-276
  const scaler = addComponent(inst, 'scaler', Scaler<RockyInstance>);
  scaler.OnApplyScale = applyscale;

  // Lua 279-282
  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, Math.random, WORLD_SCALE);
  sleeper.SetResistance(CONFIG.sleeperResistance);
  sleeper.SetWakeTest(() => ShouldWake(inst));
  sleeper.SetSleepTest(() => ShouldSleep(inst));

  // Lua 285-289
  const trader = addComponent(inst, 'trader', Trader);
  trader.SetAcceptTest((_inst, item) => item instanceof ItemEntity && ShouldAcceptItem(inst, item));
  trader.SetOnAccept((_inst, giver, item) => {
    if (item instanceof ItemEntity) {
      OnGetItemFromPlayer(inst, giver as PrefabInstance, item);
    }
  });
  trader.SetOnRefuse((_inst, _giver, item) => OnRefuseItem(inst, item as PrefabInstance));
  trader.deleteitemonaccept = false;

  // Lua 292-293
  MakeHauntablePanic(inst);
  AddHauntableCustomReaction(
    inst,
    (_inst, haunter) => CustomOnHaunt(inst, haunter as PrefabInstance),
    true,
    false,
    true,
  );

  // Lua 296-297
  inst.world = CreateBrainWorld(inst, { isPassableAtPoint: world.isWalkable });
  inst.SetBrain(entity => new RockyBrain(entity));
  inst.SetStateGraph(entity => RockyStateGraph(entity));

  // Lua 300-302
  inst.ListenForEvent('attacked', (_inst, data) => OnAttacked(inst, data));
  inst.ListenForEvent('gainrainimmunity', () => OnGrowthStateDirty(inst));
  inst.ListenForEvent('loserainimmunity', () => OnGrowthStateDirty(inst));

  // Lua 305-306
  OnGrowthStateDirty(inst);
  scaler.SetScale(tuning.ROCKY_MIN_SCALE);

  // Not ported (Lua 309): inst.OnLongUpdate = on_size_update; there is no LongUpdate.

  // Lua 311-312
  inst.OnSave = (_inst, data) => onsave(inst, data as Parameters<typeof onsave>[1]);
  inst.OnLoad = (_inst, data) => onload(inst, data);

  return inst;
}

export function rockyPrefabs(world: RockyWorld): Record<typeof ROCKY_ID, PrefabEntityDefinition<RockyInstance>> {
  return {
    [ROCKY_ID]: {
      assets: ROCKY_ART,
      // Each rocky draws with its own colour, and spawnfader's opacity.
      assetOptions: { colour: [1, 1, 1], opacity: 1 },
      fn: (position, sprites) => fn(world, position, sprites),
      physics: {
        make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.physics.mass, radius),
        radius: CONFIG.physics.radius,
        followBody: true,
      },
      // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
      onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
    },
  };
}

export const rockyRegistration = {
  create: rockyPrefabs,
  families: { rockies: definePrefabIds([ROCKY_ID], true) },
};
