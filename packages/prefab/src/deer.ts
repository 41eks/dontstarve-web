import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import type { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { DeerBrain } from '../../brains/src/deerbrain';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Burnable } from '../../componets/src/burnable';
import { Combat, type CombatInst } from '../../componets/src/combat';
import type { DeerHerding } from '../../componets/src/deerherding';
import type { EventData } from '../../componets/src/entityEvents';
import { ErodeAway } from '../../componets/src/erodeaway';
import type { Freezable } from '../../componets/src/freezable';
import type { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable, type LootSpawn } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import type { Propagator } from '../../componets/src/propagator';
import { SaltLicker } from '../../componets/src/saltlicker';
import { Sleeper } from '../../componets/src/sleeper';
import { Timer } from '../../componets/src/timer';
import type { Workable } from '../../componets/src/workable';
import { DeerStateGraph, type DeerStateGraph as DeerGraph } from '../../stategraphs/src/SGdeer';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { addComponent } from './components';
import { DEER_CONFIG as CONFIG } from './generated/deer.schema';
import type * as Lua from './generated/deer.schema';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { EntityPersistData } from './saveRecord';
import { CreateBrainWorld } from './shadowcreature';
import type { SoundEmitter } from './soundEmitter';
import {
  MakeCharacterPhysics,
  MakeHauntablePanic,
  MakeMediumBurnableCharacter,
  MakeMediumFreezableCharacter,
} from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

/**
 * prefabs/deer.lua: common_fn without a gem, and growantler_fn. Not ported: deer_red and deer_blue with their spells
 * (Lua 176-380, 384-397 and the gem branches of common_fn), and unshackle_fn, whose fx only they leave.
 */
export const DEER_ID = CONFIG.prefab;
export const DEER_GROWANTLER_FX_ID = CONFIG.growantlerFx.prefab;

/** The antler an inst grew: swap_antler1 to swap_antler3, and deer_antler1 to deer_antler3 once shed. */
export type DeerAntler = 1 | 2 | 3;

declare module '../../componets/src/entityEvents' {
  interface EntityEventData {
    /** deer.lua setantlered, at itself. */
    growantler: undefined;
    /** deerherdspawner.lua, at each member as winter comes and as the herd leaves. */
    queuegrowantler: undefined;
    deerherdmigration: undefined;
  }
}

/** TheWorld and SpawnPrefab as deer.lua, SGdeer.lua and deerbrain.lua reach them. */
export type DeerWorld = Pick<PrefabWorldContext, 'physics' | 'pathfinder' | 'fire'> &
  Required<Pick<PrefabWorldContext, 'getWatchWorldContent' | 'player'>> & {
    fx: Pick<import('./world_fx').WorldFx, 'spawn' | 'shatter' | 'collapse'>;
    groundMap?: PrefabWorldContext['groundMap'];
    groundCreep?: PrefabWorldContext['groundCreep'];
    /** Map:IsAboveGroundAtPoint, for the brain's walks. */
    isWalkable(position: Vector3): boolean;
    spawnLoot: LootSpawn;
    /** SpawnPrefab, for the growing antler's fx. */
    spawnPrefab(prefab: string, position: ReadonlyVector3): PrefabInstance | undefined;
    /** TheWorld.components.deerherding, which only a forest has. */
    deerherding?: DeerHerding;
  };

const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));
/** Each clip's anim.bin frame rate: its frames over its seconds. */
const FRAME_RATES = new Map<string, number>(
  Object.values(CONFIG.clips).map(clip => [clip.name, clip.frames / CONFIG.clipSeconds[clip.name]]),
);

/** Lua 1-10, and frozen.zip for the frozen states' swap_frozen symbol. */
export const DEER_ART = {
  animationArchive: CONFIG.archives[1],
  extraAnimationArchives: [CONFIG.archives[2]],
  buildArchives: [CONFIG.build, 'frozen.zip'],
  bank: CONFIG.bank,
};

// Lua 49-53
SetSharedLootTable(DEER_ID, CONFIG.loot.map(({ prefab, chance }) => [prefab, chance] as const) as never);

/** deer.lua's inst: the fields common_fn keeps on it, and the engine's AnimState clock its stategraph waits on. */
export class DeerInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    timer: Timer;
    knownlocations: KnownLocations;
    health: Health;
    combat: Combat;
    sleeper: Sleeper;
    lootdropper: LootDropper;
    inspectable: Inspectable;
    locomotor: LocoMotor;
    burnable: Burnable;
    propagator: Propagator;
    freezable: Freezable;
    hauntable: Hauntable;
    saltlicker: SaltLicker;
  };
  declare sg: DeerGraph;
  declare brain: DeerBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  deerherding?: DeerHerding;
  fx!: DeerWorld['fx'];
  spawnPrefab!: DeerWorld['spawnPrefab'];
  erosion!: ErodeAway;
  /** Where spawn_electrocute_fx would draw; the electrocute fx is not ported. */
  override_combat_fx_height?: string;
  hasantler?: DeerAntler;
  migrating?: true;
  migrationtask?: EntityTask;
  /** Lua 417: getstatus reads it, and nothing in the source sets it on a deer without a gem. */
  charged?: boolean;
  ShowAntler!: (inst: DeerInstance) => void;
  SetAntlered!: (inst: DeerInstance, antler: DeerAntler | undefined, animate?: boolean) => void;
  DoChainSound!: (volume?: number) => void;
  DoChainIdleSound!: (volume?: number) => void;
  DoBellSound!: (volume?: number) => void;
  DoBellIdleSound!: (volume?: number) => void;

  // conventions-allow instance-method: GetTime(), read by the brain and the stategraph.
  getTime(): number {
    return GetTime();
  }

  // conventions-allow instance-method: math.random(), read by the brain and the stategraph.
  random(): number {
    return Math.random();
  }

  // conventions-allow instance-method: EntityScript:DropDeathLoot; deathloothandler is not ported.
  DropDeathLoot(): void {
    this.components.lootdropper.DropLoot(this.getPosition());
  }

  // conventions-allow instance-method: EntityScript:GetDeathLootLevel; deathloothandler is not ported.
  GetDeathLootLevel(): number {
    return 0;
  }

  // conventions-allow instance-method: Transform:SetRotation drives the source's six facings.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

/** The fx growantler_fn returns, which SGdeer turns as the deer. */
export class DeerGrowantlerFxInstance extends PrefabInstance {
  // conventions-allow instance-method: Transform:SetRotation drives the source's six facings.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.growantlerFx.facings);
  }
}

// Lua 55-57
const KeepTargetFn = luaFunction(
  'KeepTargetFn',
  (inst: DeerInstance, target: CombatInst): boolean =>
    (target as unknown as PrefabInstance).isValid() &&
    inst.IsNear(target as unknown as PrefabInstance, dstUnitsToWorld(CONFIG.combat.keepTargetDistance)),
);

// Lua 59-61
const ShareTargetFn = luaFunction(
  'ShareTargetFn',
  (dude: PrefabInstance): boolean =>
    dude.hasTag(CONFIG.combat.shareTarget.tag) && !(dude as DeerInstance).components.health.IsDead(),
);

// Lua 63-66
const OnAttacked: Lua.OnAttacked = luaFunction(
  'OnAttacked',
  (inst: DeerInstance, data: EventData<'attacked'>): void => {
    const { range, max } = CONFIG.combat.shareTarget;
    const attacker = data.attacker as CombatInst | undefined;
    inst.components.combat.SetTarget(attacker);
    inst.components.combat.ShareTarget(
      attacker,
      dstUnitsToWorld(range),
      dude => ShareTargetFn(dude as unknown as PrefabInstance),
      max,
    );
  },
);

// Lua 68-75
const ValidShedAntlerTarget = luaFunction(
  'ValidShedAntlerTarget',
  (inst: DeerInstance, other: PrefabInstance | undefined): boolean =>
    inst.hasantler !== undefined &&
    other !== undefined &&
    other.isValid() &&
    other.hasTag('tree') &&
    !other.hasTag('stump') &&
    !!(other.components.workable as Workable | undefined)?.CanBeWorked(),
);

// Lua 77-88
const OnShedAntler = luaFunction('OnShedAntler', (inst: DeerInstance, other: PrefabInstance): void => {
  if (ValidShedAntlerTarget(inst, other)) {
    inst.components.lootdropper.SpawnLootPrefab(`deer_antler${inst.hasantler}`);
    if (!(inst.components.health.IsDead() || inst.sg.hasStateTag('busy'))) {
      inst.sg.goToState('knockoffantler');
    }
    inst.SetAntlered(inst, undefined, false);

    inst.fx.collapse('small', other.position);
    (other.components.workable as Workable).WorkedBy(inst, 1);
  }
});

/** Lua 92: Vector3(inst.Physics:GetVelocity()):LengthSq() >= 60, in world units. */
const SHED_SPEED_SQ = 60 * WORLD_SCALE * WORLD_SCALE;

// Lua 90-96
const OnCollide = luaFunction('OnCollide', (inst: DeerInstance, other: PrefabInstance | undefined): void => {
  if (ValidShedAntlerTarget(inst, other)) {
    const [vx, vy, vz] = inst.physics.GetVelocity();
    if (vx * vx + vy * vy + vz * vz >= SHED_SPEED_SQ) {
      inst.DoTaskInTime(2 * FRAMES, () => OnShedAntler(inst, other!));
    }
  }
});

// Lua 98-105
const ShowAntler = luaFunction('ShowAntler', (inst: DeerInstance): void => {
  if (inst.hasantler !== undefined) {
    inst.AnimState.Show('swap_antler');
    inst.AnimState.OverrideSymbol('swap_antler_red', 'deer_build', `swap_antler${inst.hasantler}`);
  } else {
    inst.AnimState.Hide('swap_antler');
  }
});

// Lua 107-116
const setantlered = luaFunction(
  'setantlered',
  (inst: DeerInstance, antler: DeerAntler | undefined, animate?: boolean): void => {
    inst.hasantler = antler;
    inst.physics.SetCollisionCallback(
      antler !== undefined ? other => OnCollide(inst, other as PrefabInstance | undefined) : undefined,
    );

    if (animate) {
      inst.PushEvent('growantler');
    } else {
      inst.ShowAntler(inst);
    }
  },
);

// Lua 119-125
const ontimerdone: Lua.ontimerdone = luaFunction(
  'ontimerdone',
  (inst: DeerInstance, data: EventData<'timerdone'>): void => {
    if (data !== undefined) {
      if (data.name === 'growantler') {
        setantlered(inst, (Math.floor(inst.random() * CONFIG.antlerTypes) + 1) as DeerAntler, true);
      }
    }
  },
);

// Lua 127-131
const onqueuegrowantler: Lua.onqueuegrowantler = luaFunction('onqueuegrowantler', (inst: DeerInstance): void => {
  if (inst.hasantler === undefined && !inst.components.timer.TimerExists('growantler')) {
    inst.components.timer.StartTimer('growantler', (1 + inst.random()) * CONFIG.dayTime);
  }
});

// Lua 134
const WALLS_ONEOF_TAGS = ['wall', 'structure'];
// Lua 135-141
const OnMigrate: Lua.OnMigrate = luaFunction('OnMigrate', (inst: DeerInstance): void => {
  const buildings = inst.TheSim.FindEntities(
    inst.getPosition(),
    dstUnitsToWorld(30),
    undefined,
    undefined,
    WALLS_ONEOF_TAGS,
  );
  if (buildings.length < 10) {
    inst.remove();
  }
});

// Lua 143-147
const StartMigrationTask = luaFunction('StartMigrationTask', (inst: DeerInstance): void => {
  if (inst.migrationtask === undefined) {
    inst.migrationtask = inst.DoTaskInTime(CONFIG.dayTime * 0.5 + inst.random() * CONFIG.segTime, () =>
      OnMigrate(inst),
    );
  }
});

// Lua 149-154
const StopMigrationTask = luaFunction('StopMigrationTask', (inst: DeerInstance): void => {
  if (inst.migrationtask !== undefined) {
    inst.migrationtask.Cancel();
    inst.migrationtask = undefined;
  }
});

// Lua 156-172
const SetMigrating = luaFunction('SetMigrating', (inst: DeerInstance, migrating: boolean | undefined): void => {
  if (migrating) {
    if (!inst.migrating) {
      inst.migrating = true;
      inst.OnEntitySleep = StartMigrationTask;
      inst.OnEntityWake = StopMigrationTask;
      if (inst.IsAsleep()) {
        StartMigrationTask(inst);
      }
    }
  } else if (inst.migrating) {
    inst.migrating = undefined;
    inst.OnEntitySleep = undefined;
    inst.OnEntityWake = undefined;
    StopMigrationTask(inst);
  }
});

// Lua 174-176
const ondeerherdmigration: Lua.ondeerherdmigration = luaFunction('ondeerherdmigration', (inst: DeerInstance): void => {
  SetMigrating(inst, true);
});

// Lua 356
const DoNothing: Lua.DoNothing = luaFunction('DoNothing', () => {});

// Lua 381-398. Not ported (Lua 387-397): the gemmed deer's chain and bell sounds.
const SetupSounds = luaFunction('SetupSounds', (inst: DeerInstance): void => {
  inst.DoChainSound = DoNothing;
  inst.DoChainIdleSound = DoNothing;
  inst.DoBellSound = DoNothing;
  inst.DoBellIdleSound = DoNothing;
});

// Lua 402-405
const onsave = luaFunction('onsave', (inst: DeerInstance, data: EntityPersistData): void => {
  data.hasantler = inst.hasantler;
  data.migrating = inst.migrating;
});

// Lua 407-414
const onload: Lua.onload = luaFunction('onload', (inst: DeerInstance, data: EntityPersistData): void => {
  if (data !== undefined) {
    if (data.hasantler !== undefined) {
      setantlered(inst, data.hasantler);
    }
    SetMigrating(inst, data.migrating);
  }
});

// Lua 416-418
const getstatus = luaFunction('getstatus', (inst: DeerInstance): string | undefined =>
  inst.charged ? 'ANTLER' : undefined,
);

/** health.lua SetVal's erosion of a dead deer that leaves no corpse, and the clip clock that sleeps with the entity. */
function BindDeathFadeAndClock(inst: DeerInstance): void {
  inst.erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    FRAMES,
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

/** Lua 430-606: common_fn(nil) on the master sim, in its order. */
function common_fn(world: DeerWorld, position: ReadonlyVector3, sprites: SpriteResources): DeerInstance {
  const inst = new DeerInstance(DEER_ID, new SpriteState({ name: CONFIG.initialClip, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({
    getWatchWorldContent: world.getWatchWorldContent,
    fx: world.fx,
    fire: world.fire,
    groundMap: world.groundMap,
    groundCreep: world.groundCreep,
    player: world.player,
  });
  inst.fx = world.fx;
  inst.spawnPrefab = world.spawnPrefab;
  inst.deerherding = world.deerherding;
  inst.world = CreateBrainWorld(inst, { isPassableAtPoint: world.isWalkable });

  // Lua 433-447. MakeCharacterPhysics (Lua 443) is the definition's physics, SetBank and SetBuild its assets.
  inst.AddSoundEmitter();
  // Lua 436, 439
  inst.AddDynamicShadow().SetSize(1.75, 0.75);
  inst.setRotation(0);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(CONFIG.initialClip, true);

  // Lua 464-466
  for (const symbol of CONFIG.hiddenSymbols) {
    inst.AnimState.Hide(symbol);
  }
  inst.AnimState.OverrideSymbol(...CONFIG.collar);

  // Lua 469-475
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 483. Not ported (Lua 489-494): the scrapbook fields.
  inst.override_combat_fx_height = CONFIG.combatFxHeight;

  // Lua 500-501
  addComponent(inst, 'timer', Timer);
  addComponent(inst, 'knownlocations', KnownLocations);

  // Lua 505-507
  const health = addComponent(inst, 'health', Health, undefined);
  health.SetMaxHealth(CONFIG.health);
  health.fire_damage_scale = 1;

  // Lua 511-523
  const combat = addComponent(inst, 'combat', Combat);
  combat.SetDefaultDamage(CONFIG.combat.damage);
  combat.hiteffectsymbol = CONFIG.combat.hitEffectSymbol;
  combat.SetRange(dstUnitsToWorld(CONFIG.combat.range));
  combat.SetAttackPeriod(CONFIG.combat.attackPeriod);
  combat.SetKeepTargetFunction((_, target) => KeepTargetFn(inst, target));
  combat.SetHurtSound(CONFIG.combat.hurtSound);
  inst.ListenForEvent('attacked', (_, data) => OnAttacked(inst, data));

  // Lua 526-527
  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, () => inst.random(), WORLD_SCALE);
  sleeper.SetResistance(CONFIG.sleepResistance);

  // Lua 535-536
  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot).SetChanceLootTable(DEER_ID);

  // Lua 538-539
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => getstatus(inst);

  // Lua 541-543. Not ported (Lua 545): drownable.
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, { pathfinder: world.pathfinder });
  locomotor.walkspeed = dstUnitsToWorld(CONFIG.walkspeed);
  locomotor.runspeed = dstUnitsToWorld(CONFIG.runspeed);

  // Lua 547-557
  MakeMediumBurnableCharacter(inst, CONFIG.burnable.symbol);
  inst.components.burnable.SetBurnTime(CONFIG.burnable.burnTime);
  MakeMediumFreezableCharacter(inst, CONFIG.freezable.symbol);
  inst.components.freezable.SetResistance(CONFIG.freezable.resistance);
  inst.components.freezable.SetDefaultWearOffTime(CONFIG.freezable.wearOffTime);
  //NOTE: no diminishing returns
  MakeHauntablePanic(inst);

  // Lua 595-596, before the stategraph here: its first state may show the antler.
  inst.ShowAntler = ShowAntler;
  inst.SetAntlered = setantlered;

  // Lua 561-562
  SetupSounds(inst);
  inst.SetStateGraph(entity => DeerStateGraph(entity));

  // Lua 588-589
  addComponent(inst, 'saltlicker', SaltLicker).SetUp(CONFIG.saltlickUses);

  // Lua 591-593
  inst.ListenForEvent('queuegrowantler', () => onqueuegrowantler(inst));
  inst.ListenForEvent('timerdone', (_, data) => ontimerdone(inst, data));
  inst.ListenForEvent('deerherdmigration', () => ondeerherdmigration(inst));

  // Lua 597-600. OnEntitySleep and OnEntityWake stay unset: SetMigrating owns them.
  inst.OnSave = onsave;
  inst.OnLoad = onload;

  // Lua 602
  inst.SetBrain(entity => new DeerBrain(entity));

  BindDeathFadeAndClock(inst);
  return inst;
}

/** simutil.lua ErodeAway, for the fx. */
function erodeAway(inst: PrefabInstance): void {
  const erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    FRAMES,
    inst,
  );
  inst.onRemove(() => erosion.dispose());
  erosion.start();
}

/** Lua 670-698: growantler_fn. SetBank and SetBuild are the definition's assets. */
function growantler_fn(position: ReadonlyVector3): DeerGrowantlerFxInstance {
  const { growantlerFx: fx } = CONFIG;
  const inst = new DeerGrowantlerFxInstance(
    DEER_GROWANTLER_FX_ID,
    new SpriteState({ name: fx.initialClip, billboard: true }),
  );
  inst.setPosition(position.x, 0, position.z);
  inst.setRotation(0);
  inst.sprite.playOnce(fx.initialClip);
  // Lua 684: SetFinalOffset(1) draws it over the deer it stands on.
  inst.sprite.setDepthOffset(true);

  for (const tag of fx.tags) {
    inst.addTag(tag);
  }

  inst.persists = false;

  inst.DoTaskInTime(fx.erodeDelay, () => erodeAway(inst));

  return inst;
}

/** Lua 700-705: Prefab("deer", fn) and Prefab("deer_growantler_fx", growantler_fn). */
export function deerPrefabs(
  world: DeerWorld,
): Record<typeof DEER_ID, PrefabEntityDefinition<DeerInstance>> &
  Record<typeof DEER_GROWANTLER_FX_ID, PrefabEntityDefinition<DeerGrowantlerFxInstance>> {
  const { growantlerFx } = CONFIG;
  return {
    [DEER_ID]: {
      fn: (position, sprites) => common_fn(world, position, sprites),
      assets: DEER_ART,
      physics: {
        make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.physics.mass, radius),
        radius: CONFIG.physics.radius,
        followBody: true,
      },
      // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
      onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
    },
    [DEER_GROWANTLER_FX_ID]: {
      fn: growantler_fn,
      assets: {
        animationArchive: growantlerFx.archive,
        buildArchives: [growantlerFx.build],
        bank: growantlerFx.bank,
      },
      loadsWithDependents: true,
    },
  };
}

export const deerRegistration = {
  create: deerPrefabs,
  families: { deer: definePrefabIds([DEER_ID], true) },
};
