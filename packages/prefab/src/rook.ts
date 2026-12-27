import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import type { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { RookBrain } from '../../brains/src/rookbrain';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Burnable } from '../../componets/src/burnable';
import { Combat } from '../../componets/src/combat';
import { Embarker } from '../../componets/src/embarker';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Follower } from '../../componets/src/follower';
import type { Freezable } from '../../componets/src/freezable';
import type { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable, type LootSpawn } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import type { Propagator } from '../../componets/src/propagator';
import { Sleeper } from '../../componets/src/sleeper';
import type { Workable } from '../../componets/src/workable';
import { RookStateGraph, type RookStateGraph as RookGraph } from '../../stategraphs/src/SGrook';
import { FRAMES } from '../../stategraphs/src/stategraph';
import * as clockwork_common from './clockwork_common';
import { ClockworkInstance } from './clockwork_common';
import { addComponent } from './components';
import { ROOK_CONFIG as CONFIG } from './generated/rook.schema';
import type * as Lua from './generated/rook.schema';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { CreateBrainWorld } from './shadowcreature';
import type { SoundEmitter } from './soundEmitter';
import {
  MakeCharacterPhysics,
  MakeHauntablePanic,
  MakeLargeBurnableCharacter,
  MakeMediumFreezableCharacter,
} from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

/**
 * prefabs/rook.lua: MakeRook with the normal postinits. Not ported: rook_nightmare (nightmare_common_postinit,
 * nightmare_master_postinit, Lua 262-279) and its ruinsrespawners (onruinsrespawn, Lua 283-287).
 */
export const ROOK_ID = CONFIG.prefab;
/** CreateGroundFx's entity, which has no prefab name in Lua; it is neither saved nor spawned by c_spawn. */
export const ROOK_GROUND_FX_ID = 'rook_groundfx';

/** TheWorld, SpawnPrefab and TheCamera as rook.lua, SGrook.lua and rookbrain.lua reach them. */
export type RookWorld = Pick<PrefabWorldContext, 'physics' | 'pathfinder'> &
  Required<Pick<PrefabWorldContext, 'getWatchWorldContent' | 'player' | 'worldEvents'>> &
  Pick<PrefabWorldContext, 'fire'> & {
    fx: Pick<import('./world_fx').WorldFx, 'spawn' | 'shatter' | 'collapse'>;
    /** Map:IsAboveGroundAtPoint, for the brain's RunAway. */
    isWalkable(position: Vector3): boolean;
    spawnLoot: LootSpawn;
    /** SpawnPrefab, for the skid's ground fx. */
    spawnPrefab(prefab: string, position: ReadonlyVector3): PrefabInstance | undefined;
    /** ShakeAllCameras(mode, duration, speed, scale, inst, maxDist), in world units. */
    shakeCamera?(position: ReadonlyVector3, duration: number, speed: number, scale: number, maxDist: number): void;
  };

const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));
/** Each clip's anim.bin frame rate: its frames over its seconds. */
const FRAME_RATES = new Map<string, number>(
  Object.values(CONFIG.clips).map(clip => [clip.name, clip.frames / CONFIG.clipSeconds[clip.name]]),
);

/** Lua 4-18, and frozen.zip for the frozen states' swap_frozen symbol. */
export const ROOK_ART = {
  animationArchive: CONFIG.animationArchives[0],
  extraAnimationArchives: CONFIG.animationArchives.slice(1),
  buildArchives: [CONFIG.buildArchive, 'frozen.zip'],
  bank: CONFIG.bank,
};

// Lua 38-42
SetSharedLootTable(ROOK_ID, CONFIG.lootTable);

/** rook.lua's inst: the fields fn keeps on it, and the engine's AnimState clock its stategraph waits on. */
export class RookInstance extends ClockworkInstance {
  declare readonly components: ClockworkInstance['components'] & {
    combat: Combat;
    inspectable: Inspectable;
    lootdropper: LootDropper;
    locomotor: LocoMotor;
    embarker: Embarker;
    sleeper: Sleeper;
    burnable: Burnable;
    propagator: Propagator;
    freezable: Freezable;
    hauntable: Hauntable;
  };
  declare sg: RookGraph;
  declare brain: RookBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  fx!: RookWorld['fx'];
  spawnPrefab!: RookWorld['spawnPrefab'];
  shakeCamera?: RookWorld['shakeCamera'];
  erosion!: ErodeAway;
  /** Where spawn_electrocute_fx would draw and how large; the electrocute fx is not ported. */
  override_combat_fx_size?: string;
  override_combat_fx_height?: string;
  soundpath: typeof CONFIG.soundPath = CONFIG.soundPath;
  effortsound: typeof CONFIG.effortSound = CONFIG.effortSound;
  /** GetTime() of the last charge hit on each entity. */
  readonly recentlycharged = new Map<object, number>();
  _shaketask?: EntityTask;
  SpawnGroundFx!: Lua.SpawnGroundFx;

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

  // conventions-allow instance-method: Transform:SetRotation drives the source's four facings.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

// Lua 50-52
const Retarget: Lua.Retarget = luaFunction('Retarget', (inst: RookInstance) =>
  clockwork_common.Retarget(inst, CONFIG.combat.retarget.dist),
);

// Lua 54-57
const KeepTarget: Lua.KeepTarget = luaFunction(
  'KeepTarget',
  (inst: RookInstance, target) =>
    (inst.sg.hasStateTag('running') && !inst.IsAsleep()) ||
    (target !== undefined && clockwork_common.KeepTarget(inst, target)),
);

/** other.components.workable, if it can be worked by anything but a net. */
function smashable(other: PrefabInstance): Workable | undefined {
  const workable = other.components.workable as Workable | undefined;
  return workable?.CanBeWorked() && workable.GetWorkAction() !== 'NET' ? workable : undefined;
}

// Lua 59-70
const onothercollide: Lua.onothercollide = luaFunction(
  'onothercollide',
  (inst: RookInstance, other: PrefabInstance): void => {
    const workable = other.isValid() ? smashable(other) : undefined;
    if (workable) {
      inst.fx.collapse('small', other.position);
      workable.Destroy(inst);
    } else {
      inst.recentlycharged.delete(other);
    }
  },
);

// Lua 72-75. SIDE plays the full pattern too; see SGrook.ts DoShake.
const DoCollideShake: Lua.DoCollideShake = luaFunction('DoCollideShake', (inst: RookInstance): void => {
  inst._shaketask = undefined;
  inst.shakeCamera?.(inst.getPosition(), 0.3, 0.02, 0.05, dstUnitsToWorld(40));
});

/** Lua 88: vx * vx + vz * vz >= 42, in world units. */
const COLLIDE_SPEED_SQ = 42 * WORLD_SCALE * WORLD_SCALE;

// Lua 77-97
const oncollide: Lua.oncollide = luaFunction(
  'oncollide',
  (inst: RookInstance, other: PrefabInstance | undefined): void => {
    if (
      inst.sg?.hasStateTag('running_collides') &&
      other &&
      !other.hasTag('player') &&
      other.isValid() &&
      smashable(other) &&
      inst.isValid()
    ) {
      const t = GetTime();
      if ((inst.recentlycharged.get(other) ?? -Infinity) + 3 <= t) {
        const [vx, , vz] = inst.physics.GetVelocity();
        if (vx * vx + vz * vz >= COLLIDE_SPEED_SQ) {
          if (inst._shaketask === undefined) {
            inst._shaketask = inst.DoTaskInTime(0, DoCollideShake);
          }
          inst.DoTaskInTime(2 * FRAMES, () => onothercollide(inst, other));
          inst.recentlycharged.set(other, t + 2 * FRAMES);
        }
      }
    }
  },
);

/** Lua 101-121. SetBank / SetBuild are the definition's assets; SetFinalOffset(3) draws it over what shares its foot. */
const CreateGroundFx: Lua.CreateGroundFx = luaFunction('CreateGroundFx', () => {
  const { groundFx } = CONFIG;
  const inst = new PrefabInstance(ROOK_GROUND_FX_ID, new SpriteState({ name: groundFx.clip, billboard: true }));

  inst.addTag('FX');
  inst.persists = false;
  inst.AddSoundEmitter();

  inst.sprite.playOnce(groundFx.clip, () => inst.PushEvent('animover'));
  inst.sprite.setDepthOffset(true);

  inst.ListenForEvent('animover', () => inst.remove());

  return inst;
});

// Lua 123-128
const OnGroundFx_Client: Lua.OnGroundFx_Client = luaFunction('OnGroundFx_Client', (inst: RookInstance): void => {
  const fx = inst.spawnPrefab(ROOK_GROUND_FX_ID, inst.getPosition());
  fx?.SoundEmitter?.PlaySound(CONFIG.groundFx.sound);
});

// Lua 130-135. Not ported (Lua 131, 137-139): the net_event push and InitGroundFx_Client, for remote clients.
const SpawnGroundFx: Lua.SpawnGroundFx = luaFunction('SpawnGroundFx', (inst: RookInstance): void => {
  OnGroundFx_Client(inst);
});

// Lua 248-252. SetBuild is the definition's assets.
const normal_common_postinit: Lua.normal_common_postinit = luaFunction(
  'normal_common_postinit',
  (inst: RookInstance): void => {
    inst.addTag('largecreature');
  },
);

// Lua 254-258
const normal_master_postinit: Lua.normal_master_postinit = luaFunction(
  'normal_master_postinit',
  (inst: RookInstance): void => {
    inst.components.lootdropper.SetChanceLootTable(ROOK_ID);

    clockwork_common.MakeHealthRegen(inst, CONFIG.regen);
  },
);

/** Lua 144-241: MakeRook's fn on the master sim, in its order. */
function fn(world: RookWorld, position: ReadonlyVector3, sprites: { readonly archives: unknown }): RookInstance {
  const inst = new RookInstance(ROOK_ID, new SpriteState({ name: CONFIG.clips.idle.name, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({
    getWatchWorldContent: world.getWatchWorldContent,
    fx: world.fx,
    fire: world.fire,
    player: world.player,
    worldEvents: world.worldEvents,
  });
  inst.fx = world.fx;
  inst.spawnPrefab = world.spawnPrefab;
  inst.shakeCamera = world.shakeCamera;
  inst.world = CreateBrainWorld(inst, { isPassableAtPoint: world.isWalkable });

  // Lua 145-160. MakeCharacterPhysics (Lua 153) is the definition's physics and SetBank its assets.
  inst.AddSoundEmitter();
  // Lua 150, 155
  inst.AddDynamicShadow().SetSize(3, 1.25);
  inst.setRotation(0);
  inst.setScale(CONFIG.scale);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives as Parameters<SpriteState['setAnimState']>[1]);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());

  // Lua 161-164: the tags before common_postinit's.
  for (const tag of CONFIG.tags.slice(0, 4)) {
    inst.addTag(tag);
  }

  // Lua 168-170
  normal_common_postinit(inst);

  // Lua 180-185. Not ported (Lua 181): inst.kind, which nothing reads.
  inst.override_combat_fx_size = CONFIG.combatFxSize;

  // Lua 186
  inst.physics.SetCollisionCallback(other => oncollide(inst, other as PrefabInstance | undefined));

  // Lua 188-195
  const combat = addComponent(inst, 'combat', Combat);
  combat.hiteffectsymbol = CONFIG.combat.hitEffectSymbol;
  combat.playerdamagepercent = CONFIG.combat.playerDamagePercent;
  combat.SetRange(dstUnitsToWorld(CONFIG.combat.range)); // NOTE: this accounts for 0.66 scaling!
  combat.SetAttackPeriod(CONFIG.combat.attackPeriod);
  combat.SetDefaultDamage(CONFIG.combat.damage);
  combat.SetRetargetFunction(CONFIG.combat.retarget.period, () => Retarget(inst));
  combat.SetKeepTargetFunction((_, target) => KeepTarget(inst, target));

  // Lua 197
  addComponent(inst, 'follower', Follower<PrefabInstance>, (leader, distance) => inst.IsNear(leader, distance));

  // Lua 199-200
  const health = addComponent(inst, 'health', Health, undefined);
  health.SetMaxHealth(CONFIG.health);

  // Lua 202-205
  addComponent(inst, 'inspectable', Inspectable);
  addComponent(inst, 'knownlocations', KnownLocations);
  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot);

  // Lua 207-211
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, { pathfinder: world.pathfinder });
  locomotor.walkspeed = dstUnitsToWorld(CONFIG.locomotor.walkspeed);
  locomotor.runspeed = dstUnitsToWorld(CONFIG.locomotor.runspeed);
  // boat hopping setup
  locomotor.SetAllowPlatformHopping(CONFIG.locomotor.allowPlatformHopping);

  // Lua 213. Not ported (Lua 214): drownable.
  addComponent(inst, 'embarker', Embarker, WORLD_SCALE);

  // Lua 216-219
  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, () => inst.random(), WORLD_SCALE);
  sleeper.SetWakeTest(() => clockwork_common.ShouldWake(inst));
  sleeper.SetSleepTest(() => clockwork_common.ShouldSleep(inst));
  sleeper.SetResistance(CONFIG.sleeper.resistance);

  // Lua 221-223
  MakeLargeBurnableCharacter(inst, CONFIG.burnable.fxSymbol, undefined, CONFIG.burnable.fxScale);
  MakeMediumFreezableCharacter(inst, CONFIG.freezable.shatterSymbol);
  MakeHauntablePanic(inst);

  // Lua 225-226
  inst.SetStateGraph(entity => RookStateGraph(entity));
  inst.SetBrain(entity => new RookBrain(entity));

  // Lua 228-229
  inst.ListenForEvent('attacked', (_, data) => clockwork_common.OnAttacked(inst, data));
  inst.ListenForEvent('newcombattarget', (_, data) => clockwork_common.OnNewCombatTarget(inst, data));

  // Lua 231-232
  clockwork_common.InitHomePosition(inst);
  clockwork_common.MakeBefriendable(inst);

  // Lua 234
  inst.SpawnGroundFx = SpawnGroundFx;

  // Lua 236-238
  normal_master_postinit(inst);

  // health.lua SetVal: a dead rook erodes away after two seconds.
  inst.erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    FRAMES,
    inst,
  );
  health.SetDeathFade(() => {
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
  return inst;
}

/** MakeRook("rook", ...), Lua 289, and the entity CreateGroundFx makes. */
export function rookPrefabs(
  world: RookWorld,
): Record<typeof ROOK_ID, PrefabEntityDefinition<RookInstance>> &
  Record<typeof ROOK_GROUND_FX_ID, PrefabEntityDefinition<PrefabInstance>> {
  const { groundFx } = CONFIG;
  return {
    [ROOK_ID]: {
      fn: (position, sprites) => fn(world, position, sprites),
      assets: ROOK_ART,
      physics: {
        make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.physics.mass, radius),
        radius: CONFIG.physics.radius,
        followBody: true,
      },
      // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
      onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
    },
    [ROOK_GROUND_FX_ID]: {
      fn: CreateGroundFx,
      assets: { animationArchive: groundFx.archive, buildArchives: [groundFx.archive], bank: groundFx.bank },
      loadsWithDependents: true,
    },
  };
}

export const rookRegistration = {
  create: rookPrefabs,
  families: { rooks: definePrefabIds([ROOK_ID], true) },
};
