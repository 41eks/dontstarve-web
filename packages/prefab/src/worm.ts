import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { WormBrain } from '../../brains/src/wormbrain';
import { AcidInfusible } from '../../componets/src/acidinfusible';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Burnable } from '../../componets/src/burnable';
import { Combat, type CombatInst } from '../../componets/src/combat';
import { Eater } from '../../componets/src/eater';
import { ErodeAway } from '../../componets/src/erodeaway';
import type { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { Inventory } from '../../componets/src/inventory';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable, type LootSpawn } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { PlayerProx } from '../../componets/src/playerprox';
import { SanityAura } from '../../componets/src/sanityaura';
import { STRINGS } from '../../componets/src/stringutil';
import { WormStateGraph, type WormGraph } from '../../stategraphs/src/SGworm';
import { spawnAcidSmokeFx } from './acidsmoke_fx';
import { addComponent } from './components';
import { Pickable } from './components/pickable';
import { WORM_CONFIG as CONFIG } from './generated/worm.schema';
import type * as Lua from './generated/worm.schema';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { CreateBrainWorld } from './shadowcreature';
import type { SoundEmitter } from './soundEmitter';
import { AddHauntableCustomReaction, MakeCharacterPhysics } from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

/**
 * prefabs/worm.lua default_fn: the depths worm. Not ported: yots_worm (Lua 402-508) with the YOTS loot of Lua 377-379
 * (lootsetfn), and the ruins respawners (Lua 385-387, 511-512; no objectspawner).
 */
export const WORM_ID = CONFIG.prefab;
const { tuning } = CONFIG;

export type WormWorld = Pick<
  PrefabWorldContext,
  'physics' | 'pathfinder' | 'getWatchWorldContent' | 'groundMap' | 'player' | 'restoreItem'
> & {
  isWalkable(position: Vector3): boolean;
  spawnLoot: LootSpawn;
  dropItem: ConstructorParameters<typeof Inventory>[2];
  spawnItem: NonNullable<ConstructorParameters<typeof Inventory>[3]>;
};

// Lua 55-62
SetSharedLootTable(CONFIG.chanceLootTable, [
  ['monstermeat', 1],
  ['monstermeat', 1],
  ['monstermeat', 1],
  ['monstermeat', 1],
  ['wormlight', 1],
]);

const FRAMES = 1 / 30;
// Lua 66
const MAX_LIGHT_FRAME = 20;

const LENGTHS = new Map(Object.entries(CONFIG.clipSeconds));
const FRAME_RATES = new Map(
  Object.values(CONFIG.clips).map(clip => [clip.name, clip.frames / CONFIG.clipSeconds[clip.name]] as const),
);
export const WORM_ART = {
  animationArchive: CONFIG.animationArchive,
  buildArchives: [CONFIG.buildArchive, 'frozen.zip'],
  bank: CONFIG.bank,
};

export class WormInstance extends PrefabInstance {
  get id() {
    return String(this.entityId);
  }
  declare readonly components: PrefabInstance['components'] & {
    acidinfusible: AcidInfusible;
    /** Only yots_worm's. */
    burnable?: Burnable;
    combat: Combat;
    eater: Eater;
    hauntable: Hauntable;
    health: Health;
    inspectable: Inspectable;
    inventory: Inventory;
    knownlocations: KnownLocations;
    locomotor: LocoMotor;
    lootdropper: LootDropper;
    pickable: Pickable;
    playerprox: PlayerProx<WormInstance, PrefabInstance>;
    sanityaura: SanityAura;
  };
  declare sg: WormGraph;
  declare brain: WormBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  world!: BrainWorld;
  animstate!: AnimPlayback;
  erosion!: ErodeAway;
  spawnItem!: WormWorld['spawnItem'];
  displaynamefn = displaynamefn;
  turnonlight = turnonlight;
  turnofflight = turnofflight;
  /** The net variables of Lua 305-307, which only the master sim reads here. */
  _lightframe = 0;
  _islighton = false;
  _lighttask?: EntityTask;
  attacktask?: EntityTask;
  HomeTask?: EntityTask;
  lastluretime = 0;
  // conventions-allow instance-method: simulation clock for BrainInst.
  getTime() {
    return GetTime();
  }
  // conventions-allow instance-method: BrainInst random source.
  random() {
    return Math.random();
  }
  // conventions-allow instance-method: EntityScript death callback used by CommonStates; SGworm's death drops the loot.
  DropDeathLoot() {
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

// Lua 68-90
const OnUpdateLight: Lua.OnUpdateLight = luaFunction('OnUpdateLight', (inst: WormInstance, dframes: number): void => {
  let done: boolean;
  if (inst._islighton) {
    const frame = inst._lightframe + dframes;
    done = frame >= MAX_LIGHT_FRAME;
    inst._lightframe = done ? MAX_LIGHT_FRAME : frame;
  } else {
    const frame = inst._lightframe - dframes;
    done = frame <= 0;
    inst._lightframe = done ? 0 : frame;
  }

  // Light:SetRadius, and Light:Enable while a frame of it is left.
  inst.light.set(
    inst._lightframe > 0
      ? {
          radius: dstUnitsToWorld((1.5 * inst._lightframe) / MAX_LIGHT_FRAME),
          intensity: CONFIG.light.intensity,
          falloff: CONFIG.light.falloff,
          colour: CONFIG.light.colour,
        }
      : null,
  );

  if (done) {
    inst._lighttask?.Cancel();
    inst._lighttask = undefined;
  }
});

// Lua 92-97
const OnLightDirty: Lua.OnLightDirty = luaFunction('OnLightDirty', (inst: WormInstance): void => {
  if (inst._lighttask === undefined) {
    inst._lighttask = inst.DoPeriodicTask(FRAMES, () => OnUpdateLight(inst, 1));
  }
  OnUpdateLight(inst, 0);
});

// Lua 99-103
const turnonlight: Lua.turnonlight = luaFunction('turnonlight', (inst: WormInstance): void => {
  inst._islighton = true;
  OnLightDirty(inst);
});

// Lua 105-109
const turnofflight: Lua.turnofflight = luaFunction('turnofflight', (inst: WormInstance): void => {
  inst._islighton = false;
  OnLightDirty(inst);
});

// Lua 111-113
const IsAlive: Lua.IsAlive = luaFunction(
  'IsAlive',
  (guy: PrefabInstance): boolean => guy.components.health !== undefined && !guy.components.health.IsDead(),
);

// Lua 115-117. The "_combat" and "_health" must tags are the components themselves, which CanTarget and IsAlive check.
const RETARGET_CANT_TAGS = ['prey', 'worm', 'INLIMBO'];
const RETARGET_ONEOF_TAGS = ['character', 'monster', 'animal'];
// Lua 118-130
const retargetfn: Lua.retargetfn = luaFunction('retargetfn', (inst: WormInstance): PrefabInstance | undefined =>
  //Don't search for targets when you're luring. Targets will come to you.
  !inst.sg.hasStateTag('lure')
    ? (inst.world.findEntity(
        inst,
        dstUnitsToWorld(tuning.WORM_TARGET_DIST),
        guy => guy instanceof PrefabInstance && guy.components.combat !== undefined && IsAlive(guy),
        undefined,
        RETARGET_CANT_TAGS,
        RETARGET_ONEOF_TAGS,
      ) as PrefabInstance | undefined)
    : undefined,
);

// Lua 132-145
const shouldKeepTarget: Lua.shouldKeepTarget = luaFunction(
  'shouldKeepTarget',
  (inst: WormInstance, target): boolean => {
    if (
      inst.sg.hasStateTag('lure') ||
      target === undefined ||
      !target.isValid() ||
      target.components.health === undefined ||
      target.components.health.IsDead()
    ) {
      return false;
    }

    const home = inst.components.knownlocations.GetLocation('home');
    const chasedist = dstUnitsToWorld(tuning.WORM_CHASE_DIST);
    return (
      (home !== undefined && target.GetDistanceSqToPoint(home) < chasedist * chasedist) ||
      target.IsNear(inst, chasedist)
    );
  },
);

// Lua 147-160
const onpickedfn: Lua.onpickedfn = luaFunction('onpickedfn', (inst: WormInstance, target): void => {
  //V2C: need to check valid target because this
  //     also gets queued up via a delayed task.
  if (target !== undefined && target.isValid()) {
    inst.components.combat.SetTarget(target);
    inst.FacePoint(target.getPosition());
    inst.components.combat.TryAttack(target);
  }

  if (inst.attacktask !== undefined) {
    inst.attacktask.Cancel();
    inst.attacktask = undefined;
  }
});

// Lua 162-169
const displaynamefn: Lua.displaynamefn = luaFunction(
  'displaynamefn',
  (inst: WormInstance): string =>
    STRINGS.NAMES[inst.hasTag('lure') ? 'WORM_PLANT' : inst.hasTag('dirt') ? 'WORM_DIRT' : 'WORM'],
);

// Lua 171-175
const getstatus: Lua.getstatus = luaFunction('getstatus', (inst: WormInstance) =>
  inst.hasTag('lure') ? 'PLANT' : inst.hasTag('dirt') ? 'DIRT' : 'WORM',
);

// Lua 177-178
const LUSH_MUST_TAGS = ['pickable'];
const LUSH_CANT_TAGS = ['INLIMBO'];

// Lua 180-182. TheSim is the entity's here, so the worm comes first.
const areaislush = luaFunction(
  'areaislush',
  (inst: WormInstance, x: number, y: number, z: number): boolean =>
    inst.TheSim.FindEntities(new Vector3(x, y, z), dstUnitsToWorld(7), LUSH_MUST_TAGS, LUSH_CANT_TAGS).length >= 3,
);

// Lua 184-188
const WORM_TAGS = ['worm'];
const notclaimed = luaFunction(
  'notclaimed',
  (inst: WormInstance, x: number, y: number, z: number): boolean =>
    //(1 because this will always find yourself)
    inst.TheSim.FindEntities(new Vector3(x, y, z), dstUnitsToWorld(30), WORM_TAGS).length <= 1,
);

// Lua 190-213
const LookForHome: Lua.LookForHome = luaFunction('LookForHome', (inst: WormInstance): void => {
  if (inst.components.knownlocations.GetLocation('home') !== undefined) {
    inst.HomeTask?.Cancel();
    inst.HomeTask = undefined;
    return;
  }

  const { x, z } = inst.getPosition();

  for (let i = 1; i <= 30; i++) {
    const s = i / 32; //(num/2) -- 32.0
    const a = Math.sqrt(s * 512);
    const b = dstUnitsToWorld(Math.sqrt(s) * 30);
    const x1 = x + Math.sin(a) * b;
    const z1 = z + Math.cos(a) * b;

    if (inst.world.isAboveGroundAtPoint(x1, 0, z1) && areaislush(inst, x1, 0, z1) && notclaimed(inst, x1, 0, z1)) {
      //Yay! Set this as my home
      inst.components.knownlocations.RememberLocation('home', new Vector3(x1, 0, z1));
      return;
    }
  }
});

// Lua 215-219
const playernear: Lua.playernear = luaFunction('playernear', (inst: WormInstance, player: PrefabInstance): void => {
  if (inst.attacktask === undefined && inst.sg.hasStateTag('lure')) {
    inst.attacktask = inst.DoTaskInTime(2 + Math.random(), () => onpickedfn(inst, player));
  }
});

// Lua 221-226
const playerfar: Lua.playerfar = luaFunction('playerfar', (inst: WormInstance): void => {
  if (inst.attacktask !== undefined) {
    inst.attacktask.Cancel();
    inst.attacktask = undefined;
  }
});

// Lua 228-230
const IsWorm: Lua.IsWorm = luaFunction(
  'IsWorm',
  (dude: CombatInst): boolean => dude.hasTag('worm') && !dude.components.health!.IsDead(),
);

// Lua 232-237
const onattacked: Lua.onattacked = luaFunction('onattacked', (inst: WormInstance, data): void => {
  if (data.attacker !== undefined) {
    inst.components.combat.SetTarget(data.attacker);
    inst.components.combat.ShareTarget(data.attacker, dstUnitsToWorld(40), IsWorm, 3);
  }
});

// Lua 239-258. Not ported (Lua 246-248): the worm has no sleeper to wake.
const CustomOnHaunt = luaFunction('CustomOnHaunt', (inst: WormInstance): boolean => {
  if (inst.hasTag('lure')) {
    if (Math.random() < tuning.HAUNT_CHANCE_ALWAYS) {
      inst.sg.goToState('lure_exit');
      return true;
    }
  } else if (Math.random() <= tuning.HAUNT_CHANCE_ALWAYS) {
    inst.components.hauntable.Panic(tuning.HAUNT_PANIC_TIME_SMALL);
    inst.components.hauntable.SetHauntValueForHaunt(tuning.HAUNT_SMALL);
    return true;
  }
  return false;
});

/** health.lua SetVal's erosion of a dead worm, and the clip clock that sleeps with the entity. */
function BindDeathFadeAndClock(inst: WormInstance): void {
  inst.erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    FRAMES,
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

// Lua 266-400: default_fn over fncommon, on the master sim.
function fn(world: WormWorld, position: ReadonlyVector3, sprites: SpriteResources): WormInstance {
  const clip = CONFIG.clips[CONFIG.initialClip].name;
  const inst = new WormInstance(CONFIG.prefab, new SpriteState({ name: clip, billboard: true }));
  inst.setPosition(position.x, position.y, position.z);
  inst.BindWorld({
    getWatchWorldContent: world.getWatchWorldContent,
    restoreItem: world.restoreItem,
    spawnItem: world.spawnItem,
    groundMap: world.groundMap,
    player: world.player,
  });
  inst.spawnItem = world.spawnItem;

  // Lua 269-277. MakeCharacterPhysics is the definition's physics.
  inst.AddSoundEmitter();
  inst.setRotation(0);

  // Lua 279-284. Not ported (Lua 281-283): yots_worm's override build. Lua 285-286 are the scrapbook's.
  inst.AnimState.DeclareAnimationAssets([CONFIG.animationArchive], sprites.archives);
  inst.AnimState.SetBank(CONFIG.bank);
  inst.AnimState.SetBuild(CONFIG.buildArchive);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.BindPlayback(inst.animstate);
  inst.AnimState.PlayAnimation(clip, CONFIG.initialLoop);

  // Lua 288-292
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 296-303: the light starts out of frames, so it stays off until turnonlight.

  // Lua 319-320
  const health = addComponent(inst, 'health', Health);
  health.SetMaxHealth(CONFIG.health);
  BindDeathFadeAndClock(inst);

  // Lua 322-327
  const combat = addComponent(inst, 'combat', Combat);
  combat.SetRange(dstUnitsToWorld(CONFIG.combat.range));
  combat.SetDefaultDamage(CONFIG.combat.damage);
  combat.SetAttackPeriod(CONFIG.combat.attackPeriod);
  combat.SetRetargetFunction(2 + (Math.random() * 2 - 1) * 0.5, () => retargetfn(inst));
  combat.SetKeepTargetFunction((_inst, target) =>
    shouldKeepTarget(inst, target instanceof PrefabInstance ? target : undefined),
  );

  // Lua 329-330
  addComponent(inst, 'sanityaura', SanityAura).aura = -tuning.SANITYAURA_SMALL;

  // Lua 332-336
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    pathfinder: world.pathfinder,
    pathcaps: { ignorecreep: true, ignorebridges: true },
  });
  locomotor.walkspeed = dstUnitsToWorld(CONFIG.walkspeed);
  locomotor.SetSlowMultiplier(CONFIG.slowMultiplier);
  locomotor.SetTriggersCreep(false);

  // Not ported (Lua 338): drownable.

  // Lua 340-341
  const eater = addComponent(inst, 'eater', Eater);
  eater.SetDiet(CONFIG.diet[0].map(group => group.name));

  // Lua 343-345
  const pickable = addComponent(inst, 'pickable', Pickable, undefined, undefined);
  pickable.canBePicked = false;
  // Pickable:OnSave writes it with `picked`, which every worm out of its lure saves.
  pickable.savesCanInteractWith = true;
  pickable.onpickedfn = (_inst, picker) => onpickedfn(inst, picker instanceof PrefabInstance ? picker : undefined);

  // Lua 347-350
  const playerprox = addComponent(
    inst,
    'playerprox',
    PlayerProx<WormInstance, PrefabInstance>,
    world.getWatchWorldContent,
  );
  const [near, far] = CONFIG.playerprox;
  playerprox.SetDist(dstUnitsToWorld(near), dstUnitsToWorld(far));
  playerprox.SetOnPlayerNear((_inst, player) => playernear(inst, player!));
  playerprox.SetOnPlayerFar(() => playerfar(inst));
  playerprox.SetPlayerSearch(radius => inst.TheSim.FindEntities(inst.getPosition(), radius, ['player'], ['INLIMBO']));

  // Lua 352-354
  addComponent(inst, 'knownlocations', KnownLocations);
  const inventory = addComponent(inst, 'inventory', Inventory, 15, world.dropItem, world.spawnItem);
  inst.ListenForEvent('death', () => inventory.DropEverything(true));

  // Lua 356-357
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => getstatus(inst);

  // Lua 359-360
  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot).SetChanceLootTable(CONFIG.chanceLootTable);

  // Lua 362-364
  const acidinfusible = addComponent(inst, 'acidinfusible', AcidInfusible, world.getWatchWorldContent);
  acidinfusible.SetFXLevel(CONFIG.acid.fxLevel);
  acidinfusible.SetFXSpawner(() => spawnAcidSmokeFx(inst, sprites));
  acidinfusible.SetMultipliers(CONFIG.acid.multipliers);

  // Lua 366-369. lastluretime starts at 0 on the instance.
  inst.HomeTask = inst.DoPeriodicTask(3, () => LookForHome(inst));
  inst.ListenForEvent('attacked', (_inst, data) => onattacked(inst, data));

  // Lua 371: the instance holds turnonlight and turnofflight (Lua 373-374).
  AddHauntableCustomReaction(inst, () => CustomOnHaunt(inst));

  // Lua 376-377
  inst.world = CreateBrainWorld(inst, { isPassableAtPoint: world.isWalkable });
  inst.SetStateGraph(entity => WormStateGraph(entity));
  inst.SetBrain(entity => new WormBrain(entity));

  return inst;
}

export function wormPrefabs(world: WormWorld): Record<typeof WORM_ID, PrefabEntityDefinition<WormInstance>> {
  return {
    [WORM_ID]: {
      assets: WORM_ART,
      // health.lua's erosion of the dead worm fades it alone.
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

export const wormRegistration = {
  create: wormPrefabs,
  families: { worms: definePrefabIds([WORM_ID], true) },
};
