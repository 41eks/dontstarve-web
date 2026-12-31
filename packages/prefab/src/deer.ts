import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { DeerBrain } from '../../brains/src/deerbrain';
import { DeerGemmedBrain } from '../../brains/src/deergemmedbrain';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Burnable } from '../../componets/src/burnable';
import { Combat, type CombatInst } from '../../componets/src/combat';
import type { Commander } from '../../componets/src/commander';
import { Drownable } from '../../componets/src/drownable';
import type { EventData } from '../../componets/src/entityEvents';
import { EntityTracker } from '../../componets/src/entitytracker';
import { ErodeAway } from '../../componets/src/erodeaway';
import type { Freezable } from '../../componets/src/freezable';
import type { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import type { Propagator } from '../../componets/src/propagator';
import { SaltLicker } from '../../componets/src/saltlicker';
import { Sleeper } from '../../componets/src/sleeper';
import { SpawnFader } from '../../componets/src/spawnfader';
import { Timer } from '../../componets/src/timer';
import type { Workable } from '../../componets/src/workable';
import { DeerStateGraph, type DeerStateGraph as DeerGraph } from '../../stategraphs/src/SGdeer';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { addComponent } from './components';
import type { DeerFxInstance } from './deer_fx';
import { DEER_CONFIG as CONFIG } from './generated/deer.schema';
import { DEER_BLUE_CONFIG } from './generated/deer_blue.schema';
import { DEER_RED_CONFIG } from './generated/deer_red.schema';
import type * as Lua from './generated/deer.schema';
// deer_blue.schema.ts types the functions alike.
import type * as GemLua from './generated/deer_red.schema';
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
import { TheSim } from './TheSim';
import { SpawnPrefab } from './SpawnPrefab';

/**
 * prefabs/deer.lua: the deer, Klaus's deer_red and deer_blue, and the fx of a growing antler and of broken chains. Not
 * ported: what each has only at the Winter's Feast (the bells of Lua 369-371, 377-379 and 387-391, the symbols of 453-458,
 * 635-639 and 659-662), as no special event is.
 */
export const DEER_ID = CONFIG.prefab;
export const DEER_GROWANTLER_FX_ID = CONFIG.growantlerFx.prefab;
/** What common_fn(gem) has of its own by gem. What it has as the deer without one is in CONFIG. */
const GEM_CONFIGS = { red: DEER_RED_CONFIG, blue: DEER_BLUE_CONFIG };
export type DeerGem = keyof typeof GEM_CONFIGS;
export const DEER_RED_ID = DEER_RED_CONFIG.prefab;
export const DEER_BLUE_ID = DEER_BLUE_CONFIG.prefab;
export type DeerId = typeof DEER_ID | typeof DEER_RED_ID | typeof DEER_BLUE_ID;
/** Lua 620-668: the same fx for either gem. */
const UNSHACKLE_FX = DEER_RED_CONFIG.unshackleFx;
export const DEER_UNSHACKLE_FX_ID = UNSHACKLE_FX.prefab;

/** The antler an inst grew: swap_antler1 to swap_antler3, and deer_antler1 to deer_antler3 once shed. */
export type DeerAntler = 1 | 2 | 3;

declare module '../../componets/src/entityEvents' {
  interface EntityEventData {
    /** deer.lua setantlered, at itself. */
    growantler: undefined;
    /** deerherdspawner.lua, at each member as winter comes and as the herd leaves. */
    queuegrowantler: undefined;
    deerherdmigration: undefined;
    /** deergemmedbrain.lua, at a gemmed deer without a keeper. */
    unshackle: undefined;
    /** SGklaus.lua command_pre, at the gemmed deer it picks. */
    deercast: undefined;
  }
}

/** TheWorld and SpawnPrefab as deer.lua, SGdeer.lua and deerbrain.lua reach them. */
export type DeerWorld = Pick<PrefabWorldContext, 'physics'> & {
  groundCreep?: PrefabWorldContext['groundCreep'];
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
    drownable: Drownable;
    hauntable: Hauntable;
    /** All but deer_red. */
    burnable?: Burnable;
    propagator?: Propagator;
    /** All but deer_blue. */
    freezable?: Freezable;
    /** The deer without a gem. */
    saltlicker?: SaltLicker;
    /** The gemmed deer. */
    spawnfader?: SpawnFader;
    entitytracker?: EntityTracker<PrefabInstance>;
  };
  declare sg: DeerGraph;
  declare brain: DeerBrain | DeerGemmedBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  erosion!: ErodeAway;
  /** Where spawn_electrocute_fx would draw; the electrocute fx is not ported. */
  override_combat_fx_height?: string;
  hasantler?: DeerAntler;
  migrating?: true;
  migrationtask?: EntityTask;
  /** Lua 417: getstatus reads it, and nothing in the source sets it on a deer without a gem. */
  charged?: boolean;
  /** inst:SetPrefabNameOverride. */
  nameoverride?: string;
  gem?: DeerGem;
  /** Lua 316: undefined at instantiation; whether a gemmed deer fights, when deercast_cd runs. */
  engaged?: boolean;
  /** Set by a circle of the other gem it stands in (deer_fx.lua), until the brain reads it. */
  shouldavoidmagic?: boolean;
  castfx?: 'deer_fire_circle' | 'deer_ice_circle';
  castduration?: number;
  castcd?: number;
  SetEngaged?: (inst: DeerInstance, engaged: boolean) => void;
  FindCastTargets?: (inst: DeerInstance, target?: PrefabInstance) => PrefabInstance[] | undefined;
  DoCast?: (inst: DeerInstance, targets: readonly PrefabInstance[] | undefined) => DeerFxInstance[] | undefined;
  /** klaus.lua, as it grows. */
  OnUpdateOffset?: (inst: DeerInstance, offset: ReadonlyVector3) => void;
  /** SetEngaged's listener on newcombattarget, while it is there. */
  stopNewTarget?: () => void;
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
}

/** What `_combat` and `_health` mark. */
type Fighter = PrefabInstance & { readonly components: { readonly combat: Combat; readonly health: Health } };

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

    SpawnPrefab('collapse_small', other.position);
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
  const { x, y, z } = inst.getPosition();
  const buildings = TheSim.FindEntities(x, y, z, dstUnitsToWorld(30), undefined, undefined, WALLS_ONEOF_TAGS);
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

// Lua 181-183
const GemmedShouldSleep: GemLua.GemmedShouldSleep = luaFunction(
  'GemmedShouldSleep',
  (_inst: DeerInstance): boolean => false,
);

// Lua 185-187
const GemmedShouldWake: GemLua.GemmedShouldWake = luaFunction(
  'GemmedShouldWake',
  (_inst: DeerInstance): boolean => true,
);

// Lua 189-191, in DST units
const SPELL_OVERLAP_MIN = 3;
const SPELL_OVERLAP_MAX = 6;
const NOSPELLOVERLAP_ONEOF_TAGS = ['deer_ice_circle', 'deer_fire_circle'];
/** The casts of either gem are alike but for their fx, how long it lasts and castcd. */
const CAST = DEER_RED_CONFIG.cast;

// Lua 192-194: r is in DST units.
const NoSpellOverlap: GemLua.NoSpellOverlap = luaFunction(
  'NoSpellOverlap',
  (x: number, _y: number, z: number, r?: number): boolean =>
    TheSim.FindEntities(
      x,
      0,
      z,
      dstUnitsToWorld(r ?? SPELL_OVERLAP_MIN),
      undefined,
      undefined,
      NOSPELLOVERLAP_ONEOF_TAGS,
    ).length <= 0,
);

// Lua 196-199
//Hard limit target list size since casting does multiple passes it
const SPELL_MAX_TARGETS = 20;
const SPELLTARGET_MUST_TAGS = ['_combat', '_health'];
const SPELLTARGET_CANT_TAGS = ['INLIMBO', 'playerghost', 'deergemresistance', 'notarget'];
// Lua 200-233
const FindCastTargets: GemLua.FindCastTargets = luaFunction(
  'FindCastTargets',
  (inst: DeerInstance, target?: PrefabInstance): PrefabInstance[] | undefined => {
    if (target !== undefined) {
      //Single target for deer without keeper
      const at = target.getPosition();
      return target.components.health !== undefined &&
        !(target.components.health.IsDead() || target.hasTag('playerghost') || target.hasTag('deergemresistance')) &&
        target.IsNear(inst, dstUnitsToWorld(CAST.range)) &&
        NoSpellOverlap(at.x, at.y, at.z, undefined)
        ? [target]
        : undefined;
    }
    //Multi-target when receiving commands from keeper
    const { x, y, z } = inst.getPosition();
    const targets: PrefabInstance[] = [];
    let priorityindex = 0;
    for (const v of TheSim.FindEntities<Fighter>(
      x,
      y,
      z,
      dstUnitsToWorld(CAST.range),
      SPELLTARGET_MUST_TAGS,
      SPELLTARGET_CANT_TAGS,
    )) {
      if (!v.components.health.IsDead()) {
        if (v.hasTag('player')) {
          targets.splice(priorityindex, 0, v);
          if (targets.length >= SPELL_MAX_TARGETS) {
            return targets;
          }
          priorityindex = priorityindex + 1;
        } else if (v.components.combat.target?.hasTag('deergemresistance')) {
          targets.push(v);
          if (targets.length >= SPELL_MAX_TARGETS) {
            return targets;
          }
        }
      }
    }
    return targets.length > 0 ? targets : undefined;
  },
);

// Lua 235-240
const SpawnSpell: GemLua.SpawnSpell = luaFunction(
  'SpawnSpell',
  (inst: DeerInstance, x: number, z: number): DeerFxInstance => {
    const spell = SpawnPrefab(inst.castfx!, new Vector3(x, 0, z)) as DeerFxInstance;
    spell.DoTaskInTime(inst.castduration!, () => spell.KillFX());
    return spell;
  },
);

// Lua 242-277
const SpawnSpells: GemLua.SpawnSpells = luaFunction(
  'SpawnSpells',
  (inst: DeerInstance, targets: readonly PrefabInstance[]): DeerFxInstance[] | undefined => {
    const spells: DeerFxInstance[] = [];
    const nextpass: { x: number; z: number }[] = [];
    for (const v of targets) {
      if (v.isValid() && v.IsNear(inst, dstUnitsToWorld(CAST.maxRange))) {
        const { x, z } = v.getPosition();
        if (NoSpellOverlap(x, 0, z, SPELL_OVERLAP_MAX)) {
          spells.push(SpawnSpell(inst, x, z));
          if (spells.length >= CAST.maxSpells) {
            return spells;
          }
        } else {
          nextpass.push({ x, z });
        }
      }
    }
    if (nextpass.length <= 0) {
      // An empty list, not undefined, when every target has left its range: DoCast starts castcd all the same.
      return spells;
    }
    for (let range = SPELL_OVERLAP_MAX - 1; range >= SPELL_OVERLAP_MIN; range--) {
      let i = 0;
      while (i < nextpass.length) {
        const v = nextpass[i];
        if (NoSpellOverlap(v.x, 0, v.z, range)) {
          spells.push(SpawnSpell(inst, v.x, v.z));
          if (spells.length >= CAST.maxSpells || nextpass.length <= 1) {
            return spells;
          }
          nextpass.splice(i, 1);
        } else {
          i = i + 1;
        }
      }
    }
    return spells.length > 0 ? spells : undefined;
  },
);

// Lua 279-284
const DoCast: GemLua.DoCast = luaFunction(
  'DoCast',
  (inst: DeerInstance, targets: readonly PrefabInstance[] | undefined): DeerFxInstance[] | undefined => {
    const spells = targets !== undefined ? SpawnSpells(inst, targets) : undefined;
    inst.components.timer.StopTimer('deercast_cd');
    inst.components.timer.StartTimer('deercast_cd', spells !== undefined ? inst.castcd! : CAST.firstCooldown);
    return spells;
  },
);

// Lua 286-290
const OnNewTarget: GemLua.OnNewTarget = luaFunction(
  'OnNewTarget',
  (inst: DeerInstance, data: { readonly target?: unknown }): void => {
    if (data.target !== undefined) {
      inst.SetEngaged!(inst, true);
    }
  },
);

/** klaus.lua's inst, as its deer read it; it is not ported. */
type Keeper = PrefabInstance & {
  readonly IsUnchained?: () => boolean;
  readonly components: PrefabInstance['components'] & {
    readonly health?: Health;
    readonly combat?: Combat;
    readonly commander?: Commander;
  };
};
const GetKeeper = (inst: DeerInstance) => inst.components.entitytracker!.GetEntity('keeper') as Keeper | undefined;

// Lua 292-296
const IsDeadKeeper: GemLua.IsDeadKeeper = luaFunction(
  'IsDeadKeeper',
  (keeper: Keeper): boolean =>
    (keeper.IsUnchained === undefined || keeper.IsUnchained()) &&
    keeper.components.health !== undefined &&
    keeper.components.health.IsDead(),
);

// Lua 298-305
const GemmedRetargetFn: GemLua.GemmedRetargetFn = luaFunction(
  'GemmedRetargetFn',
  (inst: DeerInstance): PrefabInstance | undefined => {
    const keeper = GetKeeper(inst);
    return keeper !== undefined && !IsDeadKeeper(keeper)
      ? (keeper.components.combat?.target as unknown as PrefabInstance | undefined)
      : undefined;
  },
);

// Lua 307-313
const GemmedOnAttacked: GemLua.GemmedOnAttacked = luaFunction(
  'GemmedOnAttacked',
  (inst: DeerInstance, data: EventData<'attacked'>): void => {
    const keeper = GetKeeper(inst);
    if (keeper === undefined || !IsDeadKeeper(keeper)) {
      const { range, max } = DEER_RED_CONFIG.shareTarget;
      const attacker = data.attacker as CombatInst | undefined;
      inst.components.combat.SetTarget(attacker);
      inst.components.combat.ShareTarget(
        attacker,
        dstUnitsToWorld(range),
        dude => ShareTargetFn(dude as unknown as PrefabInstance),
        max,
      );
    }
  },
);

// Lua 315-327
const SetEngaged = luaFunction('SetEngaged', (inst: DeerInstance, engaged: boolean): void => {
  //NOTE: inst.engaged is nil at instantiation, and engaged must not be nil
  if (inst.engaged !== engaged) {
    inst.engaged = engaged;
    inst.components.timer.StopTimer('deercast_cd');
    if (engaged) {
      inst.components.timer.StartTimer('deercast_cd', CAST.firstCooldown);
      inst.stopNewTarget?.();
      inst.stopNewTarget = undefined;
    } else {
      inst.stopNewTarget = inst.ListenForEvent('newcombattarget', (_, data) => OnNewTarget(inst, data));
    }
  }
});

// Lua 329-338
const OnGotCommander: GemLua.OnGotCommander = luaFunction(
  'OnGotCommander',
  (inst: DeerInstance, data: EventData<'gotcommander'>): void => {
    const keeper = GetKeeper(inst);
    if (keeper !== data.commander) {
      inst.components.entitytracker!.ForgetEntity('keeper');
      inst.components.entitytracker!.TrackEntity('keeper', data.commander);

      inst.components.knownlocations.RememberLocation(
        'keeperoffset',
        inst.getPosition().clone().sub(data.commander.getPosition()),
        false,
      );
      inst.addTag('notaunt');
    }
  },
);

// Lua 340-347
const OnLostCommander: GemLua.OnLostCommander = luaFunction(
  'OnLostCommander',
  (inst: DeerInstance, data: EventData<'lostcommander'>): void => {
    const keeper = GetKeeper(inst);
    if (keeper === data.commander) {
      inst.components.entitytracker!.ForgetEntity('keeper');
      inst.components.knownlocations.ForgetLocation('keeperoffset');
      inst.removeTag('notaunt');
    }
  },
);

// Lua 349-354
const GemmedOnLoadPostPass: GemLua.GemmedOnLoadPostPass = luaFunction(
  'GemmedOnLoadPostPass',
  (inst: DeerInstance): void => {
    const keeper = GetKeeper(inst);
    if (keeper !== undefined && keeper.components.commander !== undefined) {
      keeper.components.commander.AddSoldier(inst);
    }
  },
);

// Lua 356-358
const OnUpdateOffset: GemLua.OnUpdateOffset = luaFunction(
  'OnUpdateOffset',
  (inst: DeerInstance, offset: ReadonlyVector3): void => {
    inst.components.knownlocations.RememberLocation('keeperoffset', offset);
  },
);

// Lua 362-363
const DoNothing: Lua.DoNothing = luaFunction('DoNothing', () => {});

/** Lua 365-379: the sounds are played on the fx of the broken chains as well. */
type Sounding = PrefabInstance & { readonly SoundEmitter: SoundEmitter };

// Lua 365-367
const DoChainIdleSound = luaFunction('DoChainIdleSound', (inst: Sounding, volume?: number): void => {
  inst.SoundEmitter.PlaySound('dontstarve/creatures/together/deer/chain_idle', undefined, volume);
});

// Not ported (Lua 369-371): DoBellIdleSound, of the Winter's Feast.
//   inst.SoundEmitter:PlaySound("dontstarve/creatures/together/deer/bell_idle", nil, volume)

// Lua 373-375
const DoChainSound = luaFunction('DoChainSound', (inst: Sounding, volume?: number): void => {
  inst.SoundEmitter.PlaySound('dontstarve/creatures/together/deer/chain', undefined, volume);
});

// Not ported (Lua 377-379): DoBellSound, of the Winter's Feast.
//   inst.SoundEmitter:PlaySound("dontstarve/creatures/together/deer/bell", nil, volume)

// Lua 381-398
const SetupSounds = luaFunction('SetupSounds', (inst: DeerInstance): void => {
  if (inst.gem === undefined) {
    inst.DoChainSound = DoNothing;
    inst.DoChainIdleSound = DoNothing;
    inst.DoBellSound = DoNothing;
    inst.DoBellIdleSound = DoNothing;
    // Not ported (Lua 387-391): IsSpecialEventActive(SPECIAL_EVENTS.WINTERS_FEAST), when the bells ring too.
  } else {
    inst.DoChainSound = volume => DoChainSound(inst, volume);
    inst.DoChainIdleSound = volume => DoChainIdleSound(inst, volume);
    inst.DoBellSound = DoNothing;
    inst.DoBellIdleSound = DoNothing;
  }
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

/** Lua 430-606: common_fn(gem) on the master sim, in its order. */
function common_fn(
  gem: DeerGem | undefined,
  world: DeerWorld,
  position: ReadonlyVector3,
  sprites: SpriteResources,
): DeerInstance {
  const config = gem !== undefined ? GEM_CONFIGS[gem] : undefined;
  const inst = new DeerInstance(
    config?.prefab ?? DEER_ID,
    new SpriteState({ name: CONFIG.initialClip, billboard: true }),
  );
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({
    groundCreep: world.groundCreep,
  });
  inst.world = CreateBrainWorld();

  // Lua 433-447. MakeCharacterPhysics (Lua 443) is the definition's physics, SetBank and SetBuild its assets.
  inst.AddSoundEmitter();
  // Lua 436, 439
  inst.AddDynamicShadow().SetSize(1.75, 0.75);
  inst.SetSixFaced();
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(CONFIG.initialClip, true);

  // Lua 449-470
  if (config !== undefined) {
    for (const symbol of config.symbols) {
      inst.AnimState.OverrideSymbol(...symbol);
    }
    // Not ported (Lua 453-458): IsSpecialEventActive(SPECIAL_EVENTS.WINTERS_FEAST) and its wintersFeastSymbols.
    inst.nameoverride = config.nameOverride;

    addComponent(inst, 'spawnfader', SpawnFader);
  } else {
    for (const symbol of CONFIG.hiddenSymbols) {
      inst.AnimState.Hide(symbol);
    }
    inst.AnimState.OverrideSymbol(...CONFIG.collar);
  }

  // Lua 459, 469-475
  for (const tag of (config ?? CONFIG).tags) {
    inst.addTag(tag);
  }

  // Lua 483. Not ported (Lua 485-494): the scrapbook fields.
  inst.override_combat_fx_height = CONFIG.combatFxHeight;

  // Lua 496
  inst.gem = gem;

  // Lua 500-501
  addComponent(inst, 'timer', Timer);
  addComponent(inst, 'knownlocations', KnownLocations);

  // Lua 505-507
  const health = addComponent(inst, 'health', Health, undefined);
  health.SetMaxHealth((config ?? CONFIG).health);
  health.fire_damage_scale = config?.fireDamageScale ?? 1;

  // Lua 511-523
  const combat = addComponent(inst, 'combat', Combat);
  combat.SetDefaultDamage(config?.damage ?? CONFIG.combat.damage);
  combat.hiteffectsymbol = CONFIG.combat.hitEffectSymbol;
  combat.SetRange(dstUnitsToWorld(CONFIG.combat.range));
  combat.SetAttackPeriod(CONFIG.combat.attackPeriod);
  combat.SetKeepTargetFunction((_, target) => KeepTargetFn(inst, target));
  combat.SetHurtSound(CONFIG.combat.hurtSound);
  if (config !== undefined) {
    combat.SetRetargetFunction(config.retargetPeriod, () => GemmedRetargetFn(inst) as CombatInst | undefined);
    inst.ListenForEvent('attacked', (_, data) => GemmedOnAttacked(inst, data));
    // Lua 577, before its first use here: OnNewTarget calls it.
    inst.SetEngaged = SetEngaged;
    SetEngaged(inst, false);
  } else {
    inst.ListenForEvent('attacked', (_, data) => OnAttacked(inst, data));
  }

  // Lua 526-533
  const sleeper = addComponent(inst, 'sleeper', Sleeper, () => inst.random(), WORLD_SCALE);
  sleeper.SetResistance(CONFIG.sleepResistance);
  if (config !== undefined) {
    sleeper.SetSleepTest(() => GemmedShouldSleep(inst));
    sleeper.SetWakeTest(() => GemmedShouldWake(inst));
    sleeper.diminishingreturns = config.sleeper.diminishingreturns;
    sleeper.testperiod = config.sleeper.testperiod;
  }

  // Lua 535-536
  addComponent(inst, 'lootdropper', LootDropper).SetChanceLootTable(DEER_ID);

  // Lua 538-539
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => getstatus(inst);

  // Lua 541-545
  const locomotor = addComponent(inst, 'locomotor', LocoMotor);
  locomotor.walkspeed = dstUnitsToWorld(CONFIG.walkspeed);
  locomotor.runspeed = dstUnitsToWorld(CONFIG.runspeed);
  addComponent(inst, 'drownable', Drownable);

  // Lua 547-557
  if (gem !== 'red') {
    const [burnable] = MakeMediumBurnableCharacter(inst, CONFIG.burnable.symbol);
    burnable.SetBurnTime(CONFIG.burnable.burnTime);
  }
  if (gem !== 'blue') {
    const freezable = MakeMediumFreezableCharacter(inst, CONFIG.freezable.symbol);
    freezable.SetResistance(CONFIG.freezable.resistance);
    freezable.SetDefaultWearOffTime(CONFIG.freezable.wearOffTime);
    //NOTE: no diminishing returns
  }
  MakeHauntablePanic(inst);

  if (config !== undefined) {
    // Lua 565, 578-579, before the stategraph here: its first state may cast.
    addComponent(inst, 'entitytracker', EntityTracker<PrefabInstance>);
    inst.FindCastTargets = FindCastTargets;
    inst.DoCast = DoCast;
  } else {
    // Lua 595-596, before the stategraph here: its first state may show the antler.
    inst.ShowAntler = ShowAntler;
    inst.SetAntlered = setantlered;
  }

  // Lua 561-562
  SetupSounds(inst);
  inst.SetStateGraph(entity => DeerStateGraph(entity));

  if (config !== undefined) {
    // Lua 567-568
    inst.ListenForEvent('gotcommander', (_, data) => OnGotCommander(inst, data));
    inst.ListenForEvent('lostcommander', (_, data) => OnLostCommander(inst, data));

    // Lua 570-578
    inst.castfx = config.cast.fx;
    inst.castduration = config.cast.duration;
    inst.castcd = config.cast.cooldown;

    // Lua 580-586
    inst.OnLoadPostPass = () => GemmedOnLoadPostPass(inst);
    inst.OnUpdateOffset = OnUpdateOffset;

    inst.SetBrain(entity => new DeerGemmedBrain(entity));
  } else {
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
  }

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

/** Lua 620-668: unshackle_fn. SetBank and SetBuild are the definition's assets. */
const unshackle_fn = (position: ReadonlyVector3): PrefabInstance => {
  const fx = UNSHACKLE_FX;
  const inst = new PrefabInstance(DEER_UNSHACKLE_FX_ID, new SpriteState({ name: fx.initialClip, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.AddSoundEmitter();
  inst.SetSixFaced();
  inst.sprite.playOnce(fx.initialClip);
  // Lua 633: SetFinalOffset(1) draws it over the deer it stands on.
  inst.sprite.setDepthOffset(true);

  // Lua 641-643. Not ported (Lua 635-639): IsSpecialEventActive(SPECIAL_EVENTS.WINTERS_FEAST).
  for (const symbol of fx.hidden) {
    inst.AnimState.Hide(symbol);
  }
  inst.sprite.setAnimState(inst.AnimState.json);

  // Lua 645-646
  DoChainSound(inst as Sounding);
  inst.SoundEmitter!.PlaySound('dontstarve/creatures/together/klaus/lock_break');

  for (const tag of fx.tags) {
    inst.addTag(tag);
  }

  inst.persists = false;

  // Lua 657-664. Not ported (Lua 659-662): the bells of the Winter's Feast.
  const [chain, erode] = fx.tasks;
  inst.DoTaskInTime(chain, () => DoChainSound(inst as Sounding));
  inst.DoTaskInTime(erode, () => erodeAway(inst));

  return inst;
};

/** Lua 670-698: growantler_fn. SetBank and SetBuild are the definition's assets. */
function growantler_fn(position: ReadonlyVector3): PrefabInstance {
  const { growantlerFx: fx } = CONFIG;
  const inst = new PrefabInstance(DEER_GROWANTLER_FX_ID, new SpriteState({ name: fx.initialClip, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.SetSixFaced();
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

/** Lua 700-705: Prefab("deer", fn), ("deer_red", redfn), ("deer_blue", bluefn) and the two fx. */
export function deerPrefabs(
  world: DeerWorld,
): Record<DeerId, PrefabEntityDefinition<DeerInstance>> &
  Record<typeof DEER_GROWANTLER_FX_ID | typeof DEER_UNSHACKLE_FX_ID, PrefabEntityDefinition<PrefabInstance>> {
  const { growantlerFx } = CONFIG;
  // Lua 608-618: fn, redfn and bluefn.
  const deer = (gem?: DeerGem): PrefabEntityDefinition<DeerInstance> => ({
    fn: (position, sprites) => common_fn(gem, world, position, sprites),
    assets: DEER_ART,
    physics: {
      make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.physics.mass, radius),
      radius: CONFIG.physics.radius,
      followBody: true,
    },
  });
  return {
    [DEER_ID]: deer(),
    [DEER_RED_ID]: deer('red'),
    [DEER_BLUE_ID]: deer('blue'),
    [DEER_UNSHACKLE_FX_ID]: {
      fn: unshackle_fn,
      assets: {
        animationArchive: UNSHACKLE_FX.archive,
        buildArchives: [CONFIG.build],
        bank: UNSHACKLE_FX.bank,
      },
      loadsWithDependents: true,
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
  families: {
    deer: definePrefabIds([DEER_ID], true),
    gemDeer: definePrefabIds([DEER_RED_ID, DEER_BLUE_ID], true),
  },
};
