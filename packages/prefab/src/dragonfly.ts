import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import type { ItemEntity } from '../../inventory/src/entity';
import type { InventoryStack } from '../../inventory/src/types';
import type { BrainWorld } from '../../behaviours/src/types';
import { DragonflyBrain } from '../../brains/src/dragonflybrain';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat, type CombatInst } from '../../componets/src/combat';
import {
  DamageTracker,
  ExplosiveResist,
  GroundPounder,
  GroupTargeter,
  HealthTrigger,
  Inspectable,
  RampingSpawner,
  StuckDetection,
  Stunnable,
} from '../../componets/src/dragonflySignatures';
import type { EventData } from '../../componets/src/entityEvents';
import { ErodeAway } from '../../componets/src/erodeaway';
import type { Freezable } from '../../componets/src/freezable';
import { Health } from '../../componets/src/health';
import { HomeSeeker } from '../../componets/src/homeseeker';
import { Inventory } from '../../componets/src/inventory';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable, type LootSpawn } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { Moisture } from '../../componets/src/moisture';
import type { Propagator } from '../../componets/src/propagator';
import { Sleeper } from '../../componets/src/sleeper';
import { Timer } from '../../componets/src/timer';
import { DragonflyStateGraph, type DragonflyStateGraph as DragonflyGraph } from '../../stategraphs/src/SGdragonfly';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { addComponent } from './components';
import { DRAGONFLY_CONFIG as CONFIG } from './generated/dragonfly.schema';
import type * as Lua from './generated/dragonfly.schema';
import type { LavaeInstance } from './lavae';
import { LaunchAt, type LaunchedInst } from './physics';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { CreateBrainWorld } from './shadowcreature';
import { FindClosestPlayerToInst, FindPlayersInRange, GetClosest } from './simutil';
import type { SoundEmitter } from './soundEmitter';
import { MakeFlyingGiantCharacterPhysics, MakeHugeFreezableCharacter, MakeLargePropagator } from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

declare module '../../componets/src/entityEvents' {
  interface EntityEventData {
    /** rampingspawner.lua, at the spawner's own entity. */
    rampingspawner_death: { readonly remaining_spawns: number };
    rampingspawner_spawn: { readonly newent: PrefabInstance };
    /** dragonfly.lua, at itself: the stategraph's transform_fire or transform_normal. */
    transform: { readonly transformstate: 'fire' | 'normal' };
    /** dragonfly.lua SetEngaged, at its spawner, which tells the lava ponds. */
    dragonflyengaged: { readonly engaged: boolean; readonly dragonfly?: PrefabInstance };
  }
}

/**
 * prefabs/dragonfly.lua. Not ported: PushMusic, OnIsEngagedDirty and _playingmusic (Lua 97-122), as DynamicMusic has no
 * triggeredevent; AwardRadialAchievement (Lua 232); IsSpecialEventActive, so the builds are the ordinary ones (Lua 140,
 * 162, 466).
 */
export const DRAGONFLY_ID = CONFIG.prefab;

const { tuning: TUNING } = CONFIG;

/** TheWorld, SpawnPrefab and TheCamera as dragonfly.lua, SGdragonfly.lua and dragonflybrain.lua reach them. */
export type DragonflyWorld = Pick<PrefabWorldContext, 'physics' | 'pathfinder' | 'fire'> &
  Required<Pick<PrefabWorldContext, 'getWatchWorldContent' | 'player' | 'worldEvents'>> & {
    fx: Pick<import('./world_fx').WorldFx, 'spawn' | 'shatter' | 'collapse'>;
    /** Map:IsPassableAtPoint, for the brain. */
    isWalkable(position: Vector3): boolean;
    /** Map:IsSurroundedByWater, with the radius in DST units. */
    isSurroundedByWater(position: ReadonlyVector3, radius: number): boolean;
    spawnLoot: LootSpawn;
    /** SpawnPrefab, for the lavae and the fire it spits. */
    spawnPrefab(prefab: string, position: ReadonlyVector3): PrefabInstance;
    dropItem(item: ItemEntity, position: Vector3): void;
    spawnItem(state: InventoryStack): ItemEntity;
    /** ShakeAllCameras(mode, duration, speed, scale, inst, maxDist), in world units. */
    shakeCamera?(position: ReadonlyVector3, duration: number, speed: number, scale: number, maxDist: number): void;
  };

const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));

/** Lua 3-13, and frozen.zip for the frozen states' swap_frozen symbol. */
export const DRAGONFLY_ART = {
  animationArchive: CONFIG.archives[0],
  extraAnimationArchives: CONFIG.archives.slice(1),
  buildArchives: [`${CONFIG.builds.normal}.zip`, `${CONFIG.builds.fire}.zip`, 'frozen.zip'],
  bank: CONFIG.bank,
};

// Lua 36-74. The world spawns nothing for dragonflyfurnace_blueprint: not ported.
SetSharedLootTable(DRAGONFLY_ID, CONFIG.lootTable);

/** dragonfly.lua's inst: the fields fn keeps on it, and the engine's AnimState clock its stategraph waits on. */
export class DragonflyInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    combat: Combat;
    damagetracker: DamageTracker<DragonflyInstance>;
    explosiveresist: ExplosiveResist;
    groundpounder: GroundPounder<import('./world_fx').WorldFxPrefab>;
    grouptargeter: GroupTargeter<PrefabInstance>;
    health: Health;
    healthtrigger: HealthTrigger<DragonflyInstance>;
    inspectable: Inspectable;
    knownlocations: KnownLocations;
    lootdropper: LootDropper;
    locomotor: LocoMotor;
    moisture: Moisture;
    rampingspawner: RampingSpawner<DragonflyInstance>;
    sleeper: Sleeper;
    stuckdetection: StuckDetection;
    stunnable: Stunnable;
    timer: Timer;
    freezable: Freezable;
    propagator: Propagator;
    homeseeker?: HomeSeeker<PrefabInstance>;
  };
  declare sg: DragonflyGraph;
  declare brain: DragonflyBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  declare DynamicShadow: import('./dynamicShadow').DynamicShadow;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  fx!: DragonflyWorld['fx'];
  shakeCamera?: DragonflyWorld['shakeCamera'];
  isSurroundedByWater!: DragonflyWorld['isSurroundedByWater'];
  erosion!: ErodeAway;
  /** SpawnPrefab("vomitfire_fx") at the dragonfly, turned as it is. */
  SpawnVomitFx!: (position: ReadonlyVector3, rotation: number) => PrefabInstance;
  vomitfx?: PrefabInstance;
  /** Transform:SetSixFaced, or SetTwoFaced while it spits out a lavae. */
  facings: 2 | 6 = CONFIG.facings;
  /** Where spawn_electrocute_fx would draw; the electrocute fx is not ported. */
  override_combat_fx_height?: string;

  /** inst._isengaged, its net_bool. */
  _isengaged = false;
  enraged?: boolean;
  can_ground_pound = false;
  hit_recovery: number = TUNING.DRAGONFLY_HIT_RECOVERY;
  /** The fight is over: it flies home. */
  reset?: boolean;
  sleeptask?: EntityTask;
  reverttask?: EntityTask;
  SoftResetTask?: EntityTask;
  _ontargetdeathtask?: EntityTask;
  _ontargetdeath!: () => void;
  Reset!: Lua.Reset;
  DoDespawn!: Lua.DoDespawn;
  TransformFire!: Lua.TransformFire;
  TransformNormal!: Lua.TransformNormal;

  /** ChildSpawnerChild.id. */
  get id(): string {
    return String(this.entityId);
  }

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

  /** childspawner.lua DoTakeOwnership: the spawner becomes the remembered home and the homeseeker's. */
  // conventions-allow instance-method: ChildSpawnerChild.setHome, which childspawner:TakeOwnership calls on the child
  setHome(home?: PrefabInstance): void {
    if (home === undefined) {
      this.components.homeseeker?.SetHome(undefined);
      return;
    }
    this.components.knownlocations.RememberLocation('home', home.getPosition());
    (this.components.homeseeker ?? addComponent(this, 'homeseeker', HomeSeeker<PrefabInstance>)).SetHome(home);
  }

  // conventions-allow instance-method: Transform:SetTwoFaced and SetSixFaced draw the current heading anew.
  SetFacings(facings: 2 | 6): void {
    this.facings = facings;
    this.sprite.setFacingRotation(this.rotation, facings);
  }

  // conventions-allow instance-method: Transform:SetRotation draws the heading with the current facings.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, this.facings);
  }
}

/** inst.components.homeseeker ~= nil and inst.components.homeseeker.home or nil */
const GetHome = (inst: DragonflyInstance): PrefabInstance | undefined => inst.components.homeseeker?.home;
/** knownlocations:GetLocation("spawnpoint"), which the brain remembers first of all. */
const GetSpawnPoint = (inst: DragonflyInstance): Vector3 => {
  const { x, y, z } = inst.components.knownlocations.GetLocation('spawnpoint') ?? inst.getPosition();
  return new Vector3(x, y, z);
};

// Lua 79-82
const ForceDespawn: Lua.ForceDespawn = luaFunction('ForceDespawn', (inst: DragonflyInstance): void => {
  inst.Reset(inst);
  inst.DoDespawn(inst);
});

// Lua 84-93
const ToggleDespawnOffscreen: Lua.ToggleDespawnOffscreen = luaFunction(
  'ToggleDespawnOffscreen',
  (inst: DragonflyInstance): void => {
    if (inst.IsAsleep()) {
      if (inst.sleeptask === undefined) {
        inst.sleeptask = inst.DoTaskInTime(10, () => ForceDespawn(inst));
      }
    } else if (inst.sleeptask !== undefined) {
      inst.sleeptask.Cancel();
      inst.sleeptask = undefined;
    }
  },
);

// Lua 124-135. Not ported (Lua 127): OnIsEngagedDirty, the music.
const SetEngaged: Lua.SetEngaged = luaFunction('SetEngaged', (inst: DragonflyInstance, engaged): void => {
  if (inst._isengaged !== engaged) {
    inst._isengaged = engaged;
    ToggleDespawnOffscreen(inst);

    const home = GetHome(inst);
    if (home !== undefined) {
      home.PushEvent('dragonflyengaged', { engaged, dragonfly: inst });
    }
  }
});

// Lua 139-152
const TransformNormal: Lua.TransformNormal = luaFunction('TransformNormal', (inst: DragonflyInstance): void => {
  inst.AnimState.SetBuild(`${CONFIG.builds.normal}.zip`);
  inst.enraged = false;
  //Set normal stats
  inst.components.locomotor.walkspeed = dstUnitsToWorld(TUNING.DRAGONFLY_SPEED);
  inst.components.combat.SetDefaultDamage(TUNING.DRAGONFLY_DAMAGE);
  inst.components.combat.SetAttackPeriod(TUNING.DRAGONFLY_ATTACK_PERIOD);
  inst.components.combat.SetRange(
    dstUnitsToWorld(TUNING.DRAGONFLY_ATTACK_RANGE),
    dstUnitsToWorld(TUNING.DRAGONFLY_HIT_RANGE),
  );

  inst.components.freezable.SetResistance(TUNING.DRAGONFLY_FREEZE_THRESHOLD);

  inst.components.propagator.StopSpreading();
  inst.light.set(null);
});

// Lua 154-159
const _OnRevert: Lua._OnRevert = luaFunction('_OnRevert', (inst: DragonflyInstance): void => {
  inst.reverttask = undefined;
  if (inst.enraged) {
    inst.PushEvent('transform', { transformstate: 'normal' });
  }
});

// Lua 161-182
const TransformFire: Lua.TransformFire = luaFunction('TransformFire', (inst: DragonflyInstance): void => {
  inst.AnimState.SetBuild(`${CONFIG.builds.fire}.zip`);
  inst.enraged = true;
  inst.can_ground_pound = true;
  //Set fire stats
  inst.components.locomotor.walkspeed = dstUnitsToWorld(TUNING.DRAGONFLY_FIRE_SPEED);
  inst.components.combat.SetDefaultDamage(TUNING.DRAGONFLY_FIRE_DAMAGE);
  inst.components.combat.SetAttackPeriod(TUNING.DRAGONFLY_FIRE_ATTACK_PERIOD);
  inst.components.combat.SetRange(
    dstUnitsToWorld(TUNING.DRAGONFLY_ATTACK_RANGE),
    dstUnitsToWorld(TUNING.DRAGONFLY_FIRE_HIT_RANGE),
  );

  inst.light.set({ ...CONFIG.light, radius: dstUnitsToWorld(CONFIG.light.radius) });
  inst.components.propagator.StartSpreading();

  inst.components.moisture.DoDelta(-inst.components.moisture.GetMoisture());

  inst.components.freezable.SetResistance(TUNING.DRAGONFLY_ENRAGED_FREEZE_THRESHOLD);

  if (inst.reverttask !== undefined) {
    inst.reverttask.Cancel();
  }
  inst.reverttask = inst.DoTaskInTime(TUNING.DRAGONFLY_ENRAGE_DURATION, () => _OnRevert(inst));
});

// Not ported (Lua 184-186): IsFightingPlayers, which nothing calls.

// Lua 188-210
const UpdatePlayerTargets: Lua.UpdatePlayerTargets = luaFunction(
  'UpdatePlayerTargets',
  (inst: DragonflyInstance): void => {
    const toadd: PrefabInstance[] = [];
    const pos = GetSpawnPoint(inst);

    const toremove = new Set(inst.components.grouptargeter.GetTargets().keys());
    for (const v of FindPlayersInRange(pos, dstUnitsToWorld(TUNING.DRAGONFLY_RESET_DIST), true, inst.worldServices)) {
      if (!toremove.delete(v)) {
        toadd.push(v);
      }
    }

    for (const k of toremove) {
      inst.components.grouptargeter.RemoveTarget(k);
    }
    for (const v of toadd) {
      inst.components.grouptargeter.AddTarget(v);
    }
  },
);

// Lua 212-219
const TryGetNewTarget: Lua.TryGetNewTarget = luaFunction('TryGetNewTarget', (inst: DragonflyInstance): void => {
  UpdatePlayerTargets(inst);

  const new_target = inst.components.grouptargeter.SelectTarget();
  if (new_target !== undefined) {
    inst.components.combat.SetTarget(new_target);
  }
});

// Lua 221-229
const ResetLavae: Lua.ResetLavae = luaFunction('ResetLavae', (inst: DragonflyInstance): void => {
  //Despawn all lavae
  for (const k of inst.components.rampingspawner.spawns as ReadonlySet<PrefabInstance> as Set<LavaeInstance>) {
    k.components.combat.SetTarget(undefined);
    k.components.locomotor.Clear();
    k.reset = true;
  }
});

// Lua 231-235. Not ported (Lua 232): AwardRadialAchievement.
const OnDeath: Lua.OnDeath = luaFunction('OnDeath', (inst: DragonflyInstance): void => {
  ResetLavae(inst);
  SetEngaged(inst, false);
});

// Lua 237-259
const SoftReset: Lua.SoftReset = luaFunction('SoftReset', (inst: DragonflyInstance): void => {
  inst.SoftResetTask = undefined;
  //Double check for nearby players & combat targets before reseting.
  TryGetNewTarget(inst);
  if (inst.components.combat.HasTarget()) {
    return;
  }

  ResetLavae(inst);
  SetEngaged(inst, false);
  inst.components.freezable.Unfreeze();
  inst.components.freezable.SetExtraResist(0);
  inst.components.sleeper.WakeUp();
  inst.components.sleeper.SetExtraResist(0);
  inst.components.health.SetCurrentHealth(inst.components.health.maxhealth);
  inst.components.rampingspawner.Stop();
  inst.components.rampingspawner.Reset();
  TransformNormal(inst);
  inst.components.stunnable.stun_threshold = TUNING.DRAGONFLY_STUN;
  inst.components.stunnable.stun_period = TUNING.DRAGONFLY_STUN_PERIOD;
});

// Lua 261-267
const Reset: Lua.Reset = luaFunction('Reset', (inst: DragonflyInstance): void => {
  ResetLavae(inst);
  //Fly off
  inst.reset = true;

  //No longer start the respawn task here - was possible to duplicate this if the exiting failed.
});

// Lua 269-279
const DoDespawn: Lua.DoDespawn = luaFunction('DoDespawn', (inst: DragonflyInstance): void => {
  //Schedule new spawn time
  //Called at the time the dragonfly actually leaves the world.
  const home = GetHome(inst);
  if (home !== undefined) {
    const { childspawner } = home.components as DragonflyHomeComponents;
    childspawner.GoHome(inst);
    childspawner.StartSpawning();
  } else {
    inst.remove(); //Dragonfly was probably debug spawned in?
  }
});

/** What DoDespawn asks of its home, the dragonfly_spawner. */
interface DragonflyHomeComponents {
  readonly childspawner: { GoHome(child: DragonflyInstance): boolean; StartSpawning(): void };
}

// Lua 281-286
const TrySoftReset: Lua.TrySoftReset = luaFunction('TrySoftReset', (inst: DragonflyInstance): void => {
  if (inst.SoftResetTask === undefined) {
    inst.SoftResetTask = inst.DoTaskInTime(10, () => SoftReset(inst));
  }
});

// Lua 288-294
const OnTargetDeathTask: Lua.OnTargetDeathTask = luaFunction('OnTargetDeathTask', (inst: DragonflyInstance): void => {
  inst._ontargetdeathtask = undefined;
  TryGetNewTarget(inst);
  if (inst.components.combat.target === undefined && inst.components.grouptargeter.num_targets <= 0) {
    TrySoftReset(inst);
  }
});

// Lua 296-311
const OnNewTarget: Lua.OnNewTarget = luaFunction('OnNewTarget', (inst: DragonflyInstance, data): void => {
  if (inst.SoftResetTask !== undefined) {
    inst.SoftResetTask.Cancel();
    inst.SoftResetTask = undefined;
  }
  if (data.oldtarget !== undefined) {
    inst.RemoveEventCallback('death', inst._ontargetdeath, data.oldtarget as PrefabInstance);
  }
  if (data.target !== undefined) {
    inst.ListenForEvent('death', inst._ontargetdeath, data.target as PrefabInstance);
    if (data.target.hasTag('player')) {
      SetEngaged(inst, true);
    }
  }
});

// Lua 313-334
const RetargetFn: Lua.RetargetFn = luaFunction(
  'RetargetFn',
  (inst: DragonflyInstance): [CombatInst | undefined, true] => {
    UpdatePlayerTargets(inst);

    const AGGRO_DIST = dstUnitsToWorld(TUNING.DRAGONFLY_AGGRO_DIST);
    const ATTACK_RANGE = dstUnitsToWorld(TUNING.DRAGONFLY_ATTACK_RANGE);
    const target = inst.components.combat.target as PrefabInstance | undefined;
    if (target !== undefined && target.hasTag('player')) {
      const newplayer = inst.components.grouptargeter.TryGetNewTarget();
      return [newplayer !== undefined && newplayer.IsNear(inst, AGGRO_DIST) ? newplayer : undefined, true];
    }

    const inrange = target !== undefined && inst.IsNear(target, ATTACK_RANGE + target.getPhysicsRadius(0));
    const nearplayers: PrefabInstance[] = [];
    for (const k of inst.components.grouptargeter.GetTargets().keys()) {
      if (inst.IsNear(k, inrange ? ATTACK_RANGE + k.getPhysicsRadius(0) : AGGRO_DIST)) {
        nearplayers.push(k);
      }
    }
    return [nearplayers[Math.floor(inst.random() * nearplayers.length)], true];
  },
);

// Lua 336-343. Not ported (Lua 340): pos.y - .3, as the lavae's body stands on the ground here and its fn drops a height.
const GetLavaePos: Lua.GetLavaePos = luaFunction('GetLavaePos', (inst: DragonflyInstance): Vector3 => {
  const pos = inst.getPosition().clone();
  const facingangle = (inst.rotation * Math.PI) / 180;
  pos.x += dstUnitsToWorld(1.7) * Math.cos(-facingangle);
  pos.z += dstUnitsToWorld(1.7) * Math.sin(-facingangle);
  return pos;
});

// Lua 345-353
const OnLavaeDeath: Lua.OnLavaeDeath = luaFunction('OnLavaeDeath', (inst: DragonflyInstance, data): void => {
  //If that was my last lavae & I'm out of lavaes to spawn then enrage.
  if (inst.components.rampingspawner.GetCurrentWave() <= 0 && data.remaining_spawns <= 0) {
    //Blargh!
    inst.components.rampingspawner.Stop();
    inst.components.rampingspawner.Reset();
    inst.PushEvent('transform', { transformstate: 'fire' });
  }
});

// Lua 355-366
const OnLavaeSpawn: Lua.OnLavaeSpawn = luaFunction('OnLavaeSpawn', (inst: DragonflyInstance, data): void => {
  //Lavae should pick the closest player and imprint on them.
  //This allows players to pick a person to kite lavaes.
  const lavae = data.newent;
  const target =
    GetClosest(lavae, inst.components.grouptargeter.GetTargets().keys()) ??
    inst.components.grouptargeter.SelectTarget();
  lavae.components.entitytracker.TrackEntity('mother', inst);
  lavae.LockTargetFn(lavae, target);
});

// Lua 368-375
const OnMoistureDelta = luaFunction(
  'OnMoistureDelta',
  (inst: DragonflyInstance, data: EventData<'moisturedelta'>): void => {
    if (inst.enraged) {
      const break_threshold = inst.components.moisture.maxmoisture * 0.9;
      if (data.old < break_threshold && data.new >= break_threshold) {
        TransformNormal(inst);
      }
    }
  },
);

// Lua 377-379
const KeepTargetFn: Lua.KeepTargetFn = luaFunction('KeepTargetFn', (inst: DragonflyInstance, target): boolean =>
  inst.components.combat.CanTarget(target),
);

// Lua 386-389
const OnSave: Lua.OnSave = luaFunction('OnSave', (inst: DragonflyInstance, data): void => {
  //Check if the dragonfly is in combat with players so we can reset.
  if (inst._isengaged) {
    data.playercombat = true;
  }
});

//delayed until homeseeker is initialized (from dragonfly_spawner)
// Lua 392-399
const OnInitEngaged: Lua.OnInitEngaged = luaFunction('OnInitEngaged', (inst: DragonflyInstance): void => {
  if (inst._isengaged) {
    const home = GetHome(inst);
    if (home !== undefined) {
      home.PushEvent('dragonflyengaged', { engaged: true, dragonfly: inst });
    }
  }
});

// Lua 401-408
const OnLoad: Lua.OnLoad = luaFunction('OnLoad', (inst: DragonflyInstance, data): void => {
  //If the dragonfly was in combat when the game saved then we're going to reset the fight.
  if (data.playercombat) {
    SetEngaged(inst, true);
    inst.DoTaskInTime(0, () => OnInitEngaged(inst));
    inst.DoTaskInTime(1, () => Reset(inst));
  }
});

// Lua 410-414
const OnTimerDone: Lua.OnTimerDone = luaFunction('OnTimerDone', (inst: DragonflyInstance, data): void => {
  if (data.name === 'groundpound_cd') {
    inst.can_ground_pound = true;
  }
});

// Lua 416-418
const OnSpawnStart: Lua.OnSpawnStart = luaFunction('OnSpawnStart', (inst: DragonflyInstance): void => {
  inst.components.locomotor.SetExternalSpeedMultiplier(inst, 'spawning', 1.4);
});

// Lua 420-422
const OnSpawnStop: Lua.OnSpawnStop = luaFunction('OnSpawnStop', (inst: DragonflyInstance): void => {
  inst.components.locomotor.RemoveExternalSpeedMultiplier(inst, 'spawning');
});

// Lua 424-433
const OnAttacked: Lua.OnAttacked = luaFunction('OnAttacked', (inst: DragonflyInstance, data): void => {
  if (data.attacker !== undefined) {
    const target = inst.components.combat.target as PrefabInstance | undefined;
    if (
      !(
        target !== undefined &&
        target.hasTag('player') &&
        target.IsNear(inst, dstUnitsToWorld(TUNING.DRAGONFLY_ATTACK_RANGE) + target.getPhysicsRadius(0))
      )
    ) {
      inst.components.combat.SetTarget(data.attacker);
    }
  }
});

// Lua 435-438
const OnHealthTrigger: Lua.OnHealthTrigger = luaFunction('OnHealthTrigger', (inst: DragonflyInstance): void => {
  inst.PushEvent('transform', { transformstate: 'normal' });
  inst.components.rampingspawner.Start();
});

// Lua 440-442
const ShouldSleep: Lua.ShouldSleep = luaFunction('ShouldSleep', (_inst: DragonflyInstance): boolean => false);

// Lua 444-446
const ShouldWake: Lua.ShouldWake = luaFunction('ShouldWake', (_inst: DragonflyInstance): boolean => true);

/** Lua 448-627: fn on the master sim, in its order. */
function fn(
  world: DragonflyWorld,
  position: ReadonlyVector3,
  sprites: { readonly archives: unknown },
): DragonflyInstance {
  const inst = new DragonflyInstance(DRAGONFLY_ID, new SpriteState({ name: CONFIG.initialClip, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({
    getWatchWorldContent: world.getWatchWorldContent,
    fx: world.fx,
    fire: world.fire,
    player: world.player,
    worldEvents: world.worldEvents,
  });
  inst.world = CreateBrainWorld(inst, { isPassableAtPoint: world.isWalkable });
  inst.fx = world.fx;
  inst.shakeCamera = world.shakeCamera;
  inst.isSurroundedByWater = world.isSurroundedByWater;
  inst.SpawnVomitFx = (at, rotation) => {
    const fx = world.spawnPrefab(DRAGONFLY_VOMIT_FX_ID, at);
    fx.setRotation(rotation);
    fx.sprite.setFacingRotation(rotation, 2);
    return fx;
  };

  // Lua 451-462. MakeFlyingGiantCharacterPhysics (Lua 462) is the definition's physics.
  inst.AddSoundEmitter();
  // Lua 454, 458
  inst.AddDynamicShadow().SetSize(6, 3.5);
  inst.setRotation(0);
  inst.setScale(CONFIG.scale);

  // Lua 464-467
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives as Parameters<SpriteState['setAnimState']>[1]);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(CONFIG.initialClip, true);

  // Lua 469-477
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 479-483: the light is off until TransformFire.
  inst.light.set(null);

  // Lua 485
  inst.SoundEmitter.PlaySound(...CONFIG.flyingSound);

  // Lua 501-524. Not ported (Lua 499): scrapbook_damage.
  const combat = addComponent(inst, 'combat', Combat);
  const damagetracker = addComponent(inst, 'damagetracker', DamageTracker<DragonflyInstance>);
  addComponent(inst, 'explosiveresist', ExplosiveResist);
  const groundpounder = addComponent(
    inst,
    'groundpounder',
    GroundPounder<import('./world_fx').WorldFxPrefab>,
    world.fx,
  );
  addComponent(inst, 'grouptargeter', GroupTargeter<PrefabInstance>, () => inst.random());
  const health = addComponent(inst, 'health', Health, undefined);
  const healthtrigger = addComponent(inst, 'healthtrigger', HealthTrigger<DragonflyInstance>);
  addComponent(inst, 'inspectable', Inspectable);
  addComponent(inst, 'inventory', Inventory, 15, world.dropItem, world.spawnItem);
  addComponent(inst, 'knownlocations', KnownLocations);
  const lootdropper = addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot);
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    pathfinder: world.pathfinder,
    pathcaps: { ignorewalls: true, allowocean: true },
  });
  addComponent(inst, 'moisture', Moisture);
  const rampingspawner = addComponent(inst, 'rampingspawner', RampingSpawner<DragonflyInstance>, world.spawnPrefab);
  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, () => inst.random(), WORLD_SCALE);
  const stuckdetection = addComponent(inst, 'stuckdetection', StuckDetection, WORLD_SCALE);
  const stunnable = addComponent(inst, 'stunnable', Stunnable);
  addComponent(inst, 'timer', Timer);

  // Lua 526-527: the freezable and propagator below are read only once the graph has left its init state.
  inst.SetStateGraph(entity => DragonflyStateGraph(entity));
  inst.SetBrain(entity => new DragonflyBrain(entity));

  // Lua 530-538
  combat.SetDefaultDamage(TUNING.DRAGONFLY_DAMAGE);
  combat.SetAttackPeriod(TUNING.DRAGONFLY_ATTACK_PERIOD);
  combat.playerdamagepercent = CONFIG.playerdamagepercent;
  combat.SetRange(dstUnitsToWorld(TUNING.DRAGONFLY_ATTACK_RANGE), dstUnitsToWorld(TUNING.DRAGONFLY_HIT_RANGE));
  combat.SetRetargetFunction(CONFIG.retargetPeriod, () => RetargetFn(inst));
  combat.SetKeepTargetFunction((_, target) => target !== undefined && KeepTargetFn(inst, target));
  combat.battlecryenabled = false;
  combat.hiteffectsymbol = CONFIG.hiteffectsymbol;
  combat.SetHurtSound(CONFIG.hurtSound);

  // Lua 381-384, 540-541
  const DoBreakOff: Lua.DoBreakOff = luaFunction('DoBreakOff', (dragonfly: DragonflyInstance): void => {
    const player = FindClosestPlayerToInst(dragonfly, Infinity);
    LaunchAt(
      world.spawnLoot('dragon_scales', dragonfly.getPosition()) as LaunchedInst | undefined,
      dragonfly,
      player,
      1,
      3,
      1.5,
    );
  });
  damagetracker.damage_threshold = TUNING.DRAGONFLY_BREAKOFF_DAMAGE;
  damagetracker.damage_threshold_fn = DoBreakOff;

  // Lua 543-556
  const pound = CONFIG.groundpounder;
  groundpounder.numRings = pound.numRings;
  groundpounder.initialRadius = pound.initialRadius;
  groundpounder.radiusStepDistance = pound.radiusStepDistance;
  groundpounder.ringWidth = pound.ringWidth;
  groundpounder.damageRings = pound.damageRings;
  groundpounder.destructionRings = pound.destructionRings;
  groundpounder.platformPushingRings = pound.platformPushingRings;
  groundpounder.fxRings = pound.fxRings;
  groundpounder.fxRadiusOffset = pound.fxRadiusOffset;
  groundpounder.burner = pound.burner;
  groundpounder.groundpoundfx = pound.groundpoundfx;
  groundpounder.groundpounddamagemult = pound.groundpounddamagemult;
  groundpounder.groundpoundringfx = pound.groundpoundringfx;

  // Lua 558-560
  health.SetMaxHealth(TUNING.DRAGONFLY_HEALTH);
  health.nofadeout = true; //Handled in death state instead
  health.fire_damage_scale = 0; // Take no damage from fire

  // Lua 562-564
  for (const amount of CONFIG.healthTriggers) {
    healthtrigger.AddTrigger(amount, OnHealthTrigger);
  }

  // Lua 568. Not ported (Lua 566): inspectable:RecordViews.
  lootdropper.SetChanceLootTable(DRAGONFLY_ID);

  // Lua 570-573; the path caps are the locomotor's options above.
  locomotor.EnableGroundSpeedMultiplier(false);
  locomotor.SetTriggersCreep(false);
  locomotor.walkspeed = dstUnitsToWorld(TUNING.DRAGONFLY_SPEED);

  // Lua 575-577
  rampingspawner.getspawnposfn = GetLavaePos;
  rampingspawner.onstartfn = OnSpawnStart;
  rampingspawner.onstopfn = OnSpawnStop;

  // Lua 579-582
  sleeper.SetResistance(CONFIG.sleeperResistance);
  sleeper.SetSleepTest(() => ShouldSleep(inst));
  sleeper.SetWakeTest(() => ShouldWake(inst));
  sleeper.diminishingreturns = true;

  // Lua 584
  stuckdetection.SetTimeToStuck(CONFIG.timeToStuck);

  // Lua 586-590
  stunnable.stun_threshold = TUNING.DRAGONFLY_STUN;
  stunnable.stun_period = TUNING.DRAGONFLY_STUN_PERIOD;
  stunnable.stun_duration = TUNING.DRAGONFLY_STUN_DURATION;
  stunnable.stun_resist = TUNING.DRAGONFLY_STUN_RESIST;
  stunnable.stun_cooldown = TUNING.DRAGONFLY_STUN_COOLDOWN;

  // Lua 593-596
  inst._ontargetdeath = luaFunction('_ontargetdeath', (): void => {
    inst._ontargetdeathtask = inst._ontargetdeathtask ?? inst.DoTaskInTime(2, () => OnTargetDeathTask(inst));
  });

  // Lua 598-604
  inst.ListenForEvent('attacked', (_, data) => OnAttacked(inst, data));
  inst.ListenForEvent('death', () => OnDeath(inst)); //Get rid of lavaes.
  inst.ListenForEvent('moisturedelta', (_, data) => OnMoistureDelta(inst, data));
  inst.ListenForEvent('newcombattarget', (_, data) => OnNewTarget(inst, data));
  inst.ListenForEvent('rampingspawner_death', (_, data) => OnLavaeDeath(inst, data));
  inst.ListenForEvent('rampingspawner_spawn', (_, data) => OnLavaeSpawn(inst, data as Parameters<Lua.OnLavaeSpawn>[1]));
  inst.ListenForEvent('timerdone', (_, data) => OnTimerDone(inst, data));

  // Lua 608-617
  inst.OnSave = OnSave;
  inst.OnLoad = OnLoad; // Reset fight if in combat with players.
  inst.OnEntitySleep = ToggleDespawnOffscreen;
  inst.OnEntityWake = ToggleDespawnOffscreen;
  inst.Reset = Reset;
  inst.DoDespawn = DoDespawn;
  inst.TransformFire = TransformFire;
  inst.TransformNormal = TransformNormal;
  inst.can_ground_pound = false;
  inst.hit_recovery = TUNING.DRAGONFLY_HIT_RECOVERY;

  // Lua 619-622
  MakeHugeFreezableCharacter(inst);
  const { freezable } = inst.components;
  freezable.SetResistance(TUNING.DRAGONFLY_FREEZE_THRESHOLD);
  freezable.damagetobreak = TUNING.DRAGONFLY_FREEZE_RESIST;
  freezable.diminishingreturns = true;

  // Lua 624-625
  const propagator = MakeLargePropagator(inst);
  propagator.decayrate = 0;

  // ErodeAway(inst), which the death state starts itself.
  inst.erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    FRAMES,
    inst,
  );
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

/** The world fx prefab the lavae state removes itself, so it is an instance here. */
export const DRAGONFLY_VOMIT_FX_ID = 'vomitfire_fx';

/** fx.lua vomitfire_fx: twofaced art of the fire it spits, gone with its clip. Not ported: bloom. */
function vomitFx(): PrefabInstance {
  const inst = new PrefabInstance(DRAGONFLY_VOMIT_FX_ID, new SpriteState({ name: 'vomit', billboard: true }));
  inst.addTag('FX');
  inst.persists = false;
  inst.sprite.playOnce('vomit', () => inst.remove());
  return inst;
}

/** Prefab("dragonfly", fn, assets, prefabs), Lua 630, and the fire it spits. */
export function dragonflyPrefabs(
  world: DragonflyWorld,
): Record<typeof DRAGONFLY_ID, PrefabEntityDefinition<DragonflyInstance>> &
  Record<typeof DRAGONFLY_VOMIT_FX_ID, PrefabEntityDefinition<PrefabInstance>> {
  return {
    [DRAGONFLY_ID]: {
      fn: (position, sprites) => fn(world, position, sprites),
      assets: DRAGONFLY_ART,
      physics: {
        make: (inst, radius) => MakeFlyingGiantCharacterPhysics(inst, CONFIG.physics.mass, radius),
        radius: CONFIG.physics.radius,
        followBody: true,
        followHeight: true,
      },
      // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
      onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, inst.facings),
    },
    [DRAGONFLY_VOMIT_FX_ID]: {
      fn: vomitFx,
      assets: { animationArchive: 'dragonfly_fx.zip', buildArchives: ['dragonfly_fx.zip'], bank: 'dragonfly_fx' },
    },
  };
}

export const dragonflyRegistration = {
  create: dragonflyPrefabs,
  families: { dragonflies: definePrefabIds([DRAGONFLY_ID], true) },
};
