import { SpriteState } from '@dontstarve-web/display';
import type { CombatInst } from '../../componets/src/combat';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { EntityTracker } from '../../componets/src/entitytracker';
import { Inspectable } from '../../componets/src/inspectable';
import { PointOfInterest } from '../../componets/src/statueglommerSignatures';
import { STRINGS } from '../../componets/src/stringutil';
import { Timer } from '../../componets/src/timer';
import { Workable } from '../../componets/src/workable';
import type { BeeQueenInstance } from './beequeen';
import { backgroundMeshOrder } from './animSortOrder';
import { addComponent } from './components';
import { BEEQUEENHIVE_CONFIG as BASE } from './generated/beequeenhive.schema';
import type * as Lua from './generated/beequeenhive.schema';
import {
  BEEQUEENHIVEGROWN_CONFIG as CONFIG,
  type CalcHoneyLevel as CalcHoneyLevelFn,
  type DoSpawnQueen as DoSpawnQueenFn,
  type OnHiveRegenTimer as OnHiveRegenTimerFn,
  type OnHoneyTask as OnHoneyTaskFn,
  type OnWorked as OnWorkedFn,
  type RefreshHoneyState as RefreshHoneyStateFn,
  type SetHoneyLevel as SetHoneyLevelFn,
} from './generated/beequeenhivegrown.schema';
import { instLootSpawner } from './groundPrefab';
import { CanMouseThroughWithoutActions } from './mouseThrough';
import { LaunchAt } from './physics';
import { COLLISION } from '../../componets/src/physicsState';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { SoundEmitter } from './soundEmitter';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';
import { MakeHauntableWork, MakeObstaclePhysics } from './standardcomponents';

export const BEEQUEENHIVEGROWN_ID = CONFIG.prefab;
export const BEEQUEENHIVE_ID = BASE.prefab;
const CLIPS = CONFIG.clips;
const REGEN_TIMER = CONFIG.regen.timer;
const LENGTHS = new Map<string, number>(Object.entries(BASE.clipSeconds));

/** SpawnPrefab of the honey splash, of the loot OnWorked launches, and of the queen and the hive that call for each other. */
export type BeeQueenHiveWorld = Pick<PrefabWorldContext, 'fx' | 'spawnGroundItem'> & {
  spawnPrefab(prefab: string, position: ReadonlyVector3): PrefabInstance;
};

/** beequeenhive.lua fn: the fields it sets on inst. */
export class BeeQueenHiveInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inspectable: Inspectable;
    pointofinterest: PointOfInterest;
    timer: Timer;
    workable: Workable<BeeQueenHiveInstance>;
  };
  declare SoundEmitter: SoundEmitter;
  hiveWorld!: BeeQueenHiveWorld;
  /** The honey level a transition is about to show. */
  _honeytask?: EntityTask;
  /** The base the hive grew from, which it holds back while it stands. */
  hivebase?: BeeQueenHiveBaseInstance;
}

/** beequeenhive.lua base_fn: the hole a hive grows from. */
export class BeeQueenHiveBaseInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    entitytracker: EntityTracker<PrefabInstance>;
    inspectable: Inspectable;
    timer: Timer;
  };
  declare SoundEmitter: SoundEmitter;
  hiveWorld!: BeeQueenHiveWorld;
  _honeytask?: EntityTask;
  /** Set as the queen dies, until she is removed: the next hive then takes BEEQUEEN_RESPAWN_TIME. */
  queenkilled = false;
  displaynamefn!: Lua.BaseDisplayNameFn;
}

// Not ported (Lua 23-71): CreatePhysicsEntity, OnPhysRadDirty, OnCleanupPhysTask, PushPhysRad and the physrad net_tinybyte.
// They put a heavy moving body over a growing hive for one tick, as Bullet does not push characters out of a static shape
// that grew over them. Here the static capsule itself pushes out what it overlaps on the next step.

/** Lua 75-85 */
const OnHoneyTask: OnHoneyTaskFn = (inst, honeylevel) => {
  // Lua 76
  inst._honeytask = undefined;
  // Lua 77
  honeylevel = Math.max(0, Math.min(3, honeylevel));
  // Lua 78-84
  for (const [i, layer] of CONFIG.honeyLayers.entries()) {
    if (i === honeylevel) {
      inst.sprite.showLayer(layer);
    } else {
      inst.sprite.hideLayer(layer);
    }
  }
};

/** Lua 87-99 */
const SetHoneyLevel: SetHoneyLevelFn = (inst, honeylevel, delay) => {
  // Lua 88-90
  inst._honeytask?.Cancel();
  if (delay !== undefined) {
    // Lua 93-94
    OnHoneyTask(inst, honeylevel - 1);
    inst._honeytask = inst.DoTaskInTime(delay, () => OnHoneyTask(inst, honeylevel));
  } else {
    // Lua 96-97
    inst._honeytask = undefined;
    OnHoneyTask(inst, honeylevel);
  }
};

/** AnimState:SetLayer and SetSortOrder: the hole lies under what stands on it, a growing hive among it. */
function setLayering(inst: BeeQueenHiveBaseInstance, layer: 'background' | 'world'): void {
  inst.sprite.setLayer(layer);
  inst.sprite.setMeshOrder(layer === 'background' ? backgroundMeshOrder(BASE.sortOrder) : 0);
}

/** Lua 101-112 */
const StopHiveGrowthTimer: Lua.StopHiveGrowthTimer = inst => {
  // Lua 102-106
  const { timer } = inst.components;
  timer.StopTimer('hivegrowth1');
  timer.StopTimer('hivegrowth2');
  timer.StopTimer('hivegrowth');
  timer.StopTimer('shorthivegrowth');
  timer.StopTimer('firsthivegrowth');
  // Lua 107-111
  inst.AnimState.PlayAnimation(BASE.clips.hole_idle.name);
  setLayering(inst, 'background');
  SetHoneyLevel(inst, 0, undefined);
  inst.queenkilled = false;
};

/** Lua 114-122 */
const StartHiveGrowthTimer: Lua.StartHiveGrowthTimer = inst => {
  if (inst.queenkilled) {
    // Lua 116-117
    StopHiveGrowthTimer(inst);
    inst.components.timer.StartTimer('hivegrowth1', BASE.growth.interval);
  } else {
    // Lua 119-120
    StopHiveGrowthTimer(inst);
    inst.components.timer.StartTimer('shorthivegrowth', BASE.growth.short);
  }
};

/** Lua 124-132 */
const OnQueenRemoved: Lua.OnQueenRemoved = queen => {
  if (queen.hivebase !== undefined) {
    // Lua 126-130
    const { entitytracker } = queen.hivebase.components;
    const otherqueen = entitytracker.GetEntity('queen');
    if ((otherqueen === undefined || otherqueen === queen) && entitytracker.GetEntity('hive') === undefined) {
      StartHiveGrowthTimer(queen.hivebase);
    }
  }
};

/** Lua 134-157 */
const DoSpawnQueen: DoSpawnQueenFn = (inst, worker, x1, y1, z1) => {
  // Lua 135-137
  const position = inst.getPosition().clone();
  const { hivebase } = inst;
  const { spawnPrefab } = inst.hiveWorld;
  inst.remove();
  // Lua 139-141
  const queen = spawnPrefab(CONFIG.queen.prefab, position) as BeeQueenInstance;
  queen.ForceFacePoint(x1, y1, z1);
  // Lua 143-148
  if (
    worker.IsValid?.() !== false &&
    worker.components?.health !== undefined &&
    !worker.components.health.IsDead() &&
    !worker.hasTag?.('playerghost')
  ) {
    queen.components.combat.SetTarget(worker as CombatInst);
  }
  // Lua 150
  queen.sg.goToState('emerge');
  // Lua 151-156
  if (hivebase !== undefined) {
    queen.hivebase = hivebase;
    StopHiveGrowthTimer(hivebase);
    hivebase.components.entitytracker.TrackEntity('queen', queen);
    hivebase.ListenForEvent('onremove', OnQueenRemoved, queen);
  }
};

/** Lua 159-161 */
const CalcHoneyLevel: CalcHoneyLevelFn = workleft =>
  Math.max(0, Math.min(3, 3 + Math.ceil((workleft - CONFIG.maxWork) * 0.5)));

/** Lua 163-165 */
const RefreshHoneyState: RefreshHoneyStateFn = inst => {
  SetHoneyLevel(inst, CalcHoneyLevel(inst.components.workable.workleft.value), undefined);
};

/** Lua 173-219 */
const OnWorked: OnWorkedFn = (inst, worker, workleft) => {
  const { workable, timer } = inst.components;
  // Lua 174-176
  if (!workable.enabled.value) {
    return;
  }
  // Lua 178
  timer.StopTimer(REGEN_TIMER);
  // Lua 180-182: TUNING.BEEQUEEN_SPAWN_WORK_THRESHOLD > 0
  if (workleft < 1) {
    workable.SetWorkLeft(1);
  }
  // Lua 184-186
  inst.SoundEmitter.PlaySound(CONFIG.hitSound);
  inst.AnimState.PlayAnimation(CLIPS.large_hit.name);
  inst.worldServices?.fx?.spawn(CONFIG.splashFx, inst.getPosition());
  // Lua 188-190
  if (
    worker.IsValid?.() !== false &&
    worker.components?.health !== undefined &&
    !worker.components.health.IsDead() &&
    worker.hasTag?.('player') &&
    !worker.hasTag('playerghost')
  ) {
    // Lua 192-201. TryLuckRoll is the plain chance: the project has no luck stat.
    const { threshold } = CONFIG.queen;
    const spawnchance = workleft < threshold ? Math.min(0.8, 1 - workleft / threshold) : 0;
    if (Math.random() <= spawnchance) {
      workable.SetWorkable(false);
      SetHoneyLevel(inst, 0, undefined);
      const { x, y, z } = (worker as PrefabInstance).getPosition();
      inst.DoTaskInTime(CONFIG.hitSeconds, () => DoSpawnQueen(inst, worker, x, y, z));
      return;
    }
    // Lua 203-208
    const lootscale = workleft / CONFIG.maxWork;
    const rnd = lootscale > 0 ? Math.random() / lootscale : 1;
    const loot = rnd < 0.01 ? CONFIG.loot.honeycomb : rnd < 0.5 ? CONFIG.loot.honey : undefined;
    // Lua 210-212
    if (loot !== undefined) {
      const { startheight, startradius } = CONFIG.loot.launch;
      LaunchAt(instLootSpawner(inst)(loot, inst.getPosition()), inst, worker, 1, startheight, startradius);
    }
  }
  // Lua 215-216
  inst.AnimState.PushAnimation(CLIPS.large.name, false);
  RefreshHoneyState(inst);
  // Lua 218
  timer.StartTimer(REGEN_TIMER, CONFIG.regen.delay);
};

/** Lua 221-239 */
const OnHiveRegenTimer: OnHiveRegenTimerFn = (inst, data) => {
  const { workable, timer } = inst.components;
  // Lua 222-224
  if (data.name === REGEN_TIMER && workable.enabled.value && workable.workleft.value < CONFIG.maxWork) {
    // Lua 225-227
    const oldhoneylevel = CalcHoneyLevel(workable.workleft.value);
    workable.SetWorkLeft(workable.workleft.value + 1);
    const newhoneylevel = CalcHoneyLevel(workable.workleft.value);
    // Lua 228-230
    if (workable.workleft.value < CONFIG.maxWork) {
      timer.StartTimer(REGEN_TIMER, CONFIG.regen.interval);
    }
    if (oldhoneylevel !== newhoneylevel && !inst.IsAsleep()) {
      // Lua 232-234
      inst.AnimState.PlayAnimation(CLIPS.transition.name);
      inst.AnimState.PushAnimation(CLIPS.large.name, false);
      SetHoneyLevel(inst, newhoneylevel, CONFIG.regen.honeyDelay);
    } else {
      // Lua 236
      SetHoneyLevel(inst, newhoneylevel, undefined);
    }
  }
};

/** Lua 241-254 */
const EnableBase: Lua.EnableBase = (inst, enable) => {
  // Lua 242-244
  inst.physics.SetCapsule(BASE.radii.small, 2);
  inst.physics.SetActive(enable);
  inst.minimap.SetEnabled(enable);
  // Lua 245-248
  inst.AnimState.PlayAnimation(BASE.clips.hole_idle.name);
  setLayering(inst, 'background');
  SetHoneyLevel(inst, 0, undefined);
  // Lua 249-253
  if (enable) {
    inst.Show();
  } else {
    inst.Hide();
  }
};

/** Lua 256-267 */
const OnHiveRemoved: Lua.OnHiveRemoved = hive => {
  if (hive.hivebase !== undefined) {
    // Lua 258-259
    const { entitytracker } = hive.hivebase.components;
    const otherhive = entitytracker.GetEntity('hive');
    if (otherhive === undefined || otherhive === hive) {
      EnableBase(hive.hivebase, true);
      // Lua 262-264
      if (entitytracker.GetEntity('queen') === undefined) {
        StartHiveGrowthTimer(hive.hivebase);
      }
    }
  }
};

/** The next growth of a hive, as OnHiveShortGrowAnimOver and OnHiveLongGrowAnimOver share it: Lua 271-274 and 291-294. */
function growTo(
  inst: BeeQueenHiveInstance,
  radius: number,
  clip: 'grow_small_to_medium' | 'grow_medium_to_large',
): void {
  inst.physics.SetCapsule(radius, 2);
  inst.AnimState.PlayAnimation(BASE.clips[clip].name);
  inst.SoundEmitter.PlaySound(BASE.growSound);
}

/** Lua 269-287 */
const OnHiveShortGrowAnimOver: Lua.OnHiveShortGrowAnimOver = inst => {
  if (inst.AnimState.IsCurrentAnimation(BASE.clips.grow_hole_to_small.name)) {
    // Lua 271-275
    growTo(inst, BASE.radii.medium, 'grow_small_to_medium');
    return;
  } else if (inst.AnimState.IsCurrentAnimation(BASE.clips.grow_small_to_medium.name)) {
    // Lua 277-281
    growTo(inst, BASE.radii.large, 'grow_medium_to_large');
    return;
  } else if (inst.AnimState.IsCurrentAnimation(BASE.clips.grow_medium_to_large.name)) {
    // Lua 283
    inst.AnimState.PlayAnimation(BASE.clips.large.name);
  }
  // Lua 285-286
  inst.components.workable.SetWorkable(true);
  inst.RemoveEventCallback('animover', OnHiveShortGrowAnimOver);
};

/** Lua 289-310 */
const OnHiveLongGrowAnimOver: Lua.OnHiveLongGrowAnimOver = inst => {
  if (inst.AnimState.IsCurrentAnimation(BASE.clips.grow_hole_to_small.name)) {
    // Lua 291-296
    growTo(inst, BASE.radii.medium, 'grow_small_to_medium');
    SetHoneyLevel(inst, 2, BASE.honeyDelays.medium);
    return;
  } else if (inst.AnimState.IsCurrentAnimation(BASE.clips.grow_small_to_medium.name)) {
    // Lua 298-303
    growTo(inst, BASE.radii.large, 'grow_medium_to_large');
    SetHoneyLevel(inst, 3, BASE.honeyDelays.large);
    return;
  } else if (inst.AnimState.IsCurrentAnimation(BASE.clips.grow_medium_to_large.name)) {
    // Lua 305-306
    inst.AnimState.PlayAnimation(BASE.clips.large.name);
    SetHoneyLevel(inst, 3, undefined);
  }
  // Lua 308-309
  inst.components.workable.SetWorkable(true);
  inst.RemoveEventCallback('animover', OnHiveLongGrowAnimOver);
};

/** Lua 312-382 */
const OnHiveGrowthTimer: Lua.OnHiveGrowthTimer = (inst, data) => {
  const { timer, entitytracker } = inst.components;
  if (data.name === 'hivegrowth' || data.name === 'shorthivegrowth' || data.name === 'firsthivegrowth') {
    // Lua 317
    EnableBase(inst, false);
    // Lua 319-320
    const hive = inst.hiveWorld.spawnPrefab(BEEQUEENHIVEGROWN_ID, inst.getPosition()) as BeeQueenHiveInstance;
    if (inst.IsAsleep()) {
      // Lua 323-327
      if (data.name === 'shorthivegrowth') {
        hive.components.workable.SetWorkLeft(BASE.shortHive.workLeft);
        hive.components.timer.StartTimer(REGEN_TIMER, BASE.shortHive.regen);
        SetHoneyLevel(hive, 0, undefined);
      }
    } else {
      if (data.name === 'hivegrowth') {
        // Lua 330-333
        hive.AnimState.PlayAnimation(BASE.clips.grow_medium_to_large.name);
        hive.ListenForEvent('animover', OnHiveLongGrowAnimOver);
        SetHoneyLevel(hive, 3, BASE.honeyDelays.large);
      } else if (data.name === 'shorthivegrowth') {
        // Lua 335-340
        hive.physics.SetCapsule(BASE.radii.small, 2);
        hive.AnimState.PlayAnimation(BASE.clips.grow_hole_to_small.name);
        hive.ListenForEvent('animover', OnHiveShortGrowAnimOver);
        hive.components.workable.SetWorkLeft(BASE.shortHive.workLeft);
        hive.components.timer.StartTimer(REGEN_TIMER, BASE.shortHive.regen);
        SetHoneyLevel(hive, 0, undefined);
      } else {
        // Lua 342-345
        hive.physics.SetCapsule(BASE.radii.small, 2);
        hive.AnimState.PlayAnimation(BASE.clips.grow_hole_to_small.name);
        hive.ListenForEvent('animover', OnHiveLongGrowAnimOver);
        SetHoneyLevel(hive, 1, undefined);
      }
      // Lua 347-348
      hive.SoundEmitter.PlaySound(BASE.growSound);
      hive.components.workable.SetWorkable(false);
    }
    // Lua 351-353
    hive.hivebase = inst;
    entitytracker.TrackEntity('hive', hive);
    inst.ListenForEvent('onremove', OnHiveRemoved, hive);
  } else if (data.name === 'hivegrowth1') {
    if (inst.IsAsleep()) {
      // Lua 356
      inst.AnimState.PlayAnimation(BASE.clips.small.name);
    } else {
      // Lua 358-360
      inst.AnimState.PlayAnimation(BASE.clips.grow_hole_to_small.name);
      inst.AnimState.PushAnimation(BASE.clips.small.name, false);
      inst.SoundEmitter.PlaySound(BASE.growSound);
    }
    // Lua 362-365
    setLayering(inst, 'world');
    SetHoneyLevel(inst, 1, undefined);
    timer.StartTimer('hivegrowth2', BASE.growth.interval);
  } else if (data.name === 'hivegrowth2') {
    if (inst.IsAsleep()) {
      // Lua 368-369
      inst.AnimState.PlayAnimation(BASE.clips.medium.name);
      SetHoneyLevel(inst, 2, undefined);
    } else {
      // Lua 371-374
      inst.AnimState.PlayAnimation(BASE.clips.grow_small_to_medium.name);
      inst.AnimState.PushAnimation(BASE.clips.medium.name, false);
      SetHoneyLevel(inst, 2, BASE.honeyDelays.medium);
      inst.SoundEmitter.PlaySound(BASE.growSound);
    }
    // Lua 376-380
    setLayering(inst, 'world');
    inst.physics.SetCapsule(BASE.radii.medium, 2);
    timer.StartTimer('hivegrowth', BASE.growth.interval);
  }
};

/** Lua 384-399 */
const OnBaseLoadPostPass: Lua.OnBaseLoadPostPass = inst => {
  // Lua 385-391
  const { entitytracker } = inst.components;
  const hive = entitytracker.GetEntity('hive') as BeeQueenHiveInstance | undefined;
  if (hive !== undefined) {
    hive.hivebase = inst;
    StopHiveGrowthTimer(inst);
    EnableBase(inst, false);
    inst.ListenForEvent('onremove', OnHiveRemoved, hive);
  }
  // Lua 393-398
  const queen = entitytracker.GetEntity('queen') as BeeQueenInstance | undefined;
  if (queen !== undefined) {
    queen.hivebase = inst;
    StopHiveGrowthTimer(inst);
    inst.ListenForEvent('onremove', OnQueenRemoved, queen);
  }
};

/** Lua 401-430 */
const OnBaseLoad: Lua.OnBaseLoad = (inst, data) => {
  const { timer } = inst.components;
  // Lua 402-406
  if (data?.queenkilled) {
    StopHiveGrowthTimer(inst);
    inst.queenkilled = true;
    StartHiveGrowthTimer(inst);
  }
  if (timer.TimerExists('hivegrowth')) {
    // Lua 409-413
    inst.AnimState.PlayAnimation(BASE.clips.medium.name);
    setLayering(inst, 'world');
    inst.physics.SetCapsule(BASE.radii.medium, 2);
    SetHoneyLevel(inst, 2, undefined);
  } else if (timer.TimerExists('hivegrowth2')) {
    // Lua 415-418
    inst.AnimState.PlayAnimation(BASE.clips.small.name);
    setLayering(inst, 'world');
    SetHoneyLevel(inst, 1, undefined);
  } else if (!timer.TimerExists('hivegrowth1') && !timer.TimerExists('shorthivegrowth')) {
    // Lua 419-428: the pristine hole needs nothing drawn, and keeps its first growth when nothing else is timed.
    return;
  }
  // Lua 429
  timer.StopTimer('firsthivegrowth');
};

/** Lua 432-434 */
const OnBaseSave: Lua.OnBaseSave = (inst, data) => {
  data.queenkilled = inst.queenkilled || undefined;
};

/** Lua 436-438 */
const BaseGetStatus: Lua.BaseGetStatus = inst =>
  !inst.AnimState.IsCurrentAnimation(BASE.clips.hole_idle.name) ? BASE.status : undefined;

/** Lua 440-442 */
const BaseDisplayNameFn: Lua.BaseDisplayNameFn = inst =>
  inst.isRemoved || inst.AnimState.IsCurrentAnimation(BASE.clips.hole_idle.name)
    ? STRINGS.NAMES.BEEQUEENHIVE
    : STRINGS.NAMES.BEEQUEENHIVEGROWING;

/** The engine's clip queue on the game clock: a hive grows whether or not its art is drawn. */
function bindPlayback(inst: PrefabInstance): void {
  const animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(animstate);
  inst.onRemove(() => animstate.dispose());
}

/** Lua 444-504. MakeObstaclePhysics(inst, PHYS_RAD_LRG) is the definition's `physics`. */
function fn(world: BeeQueenHiveWorld): BeeQueenHiveInstance {
  const inst = new BeeQueenHiveInstance(
    BEEQUEENHIVEGROWN_ID,
    new SpriteState({ name: CONFIG.initialClip, held: true, billboard: true }),
  );
  inst.BindWorld(world);
  inst.hiveWorld = world;
  // Lua 449
  inst.AddSoundEmitter();
  // Lua 455-456
  inst.addTag('event_trigger');
  inst.addTag('antlion_sinkhole_blocker');
  // Lua 460-463
  bindPlayback(inst);
  inst.AnimState.PlayAnimation(CONFIG.initialClip);
  for (const layer of CONFIG.hiddenLayers) {
    inst.sprite.hideLayer(layer);
  }
  // Lua 465
  inst.setScale(CONFIG.scale);
  // Lua 470
  inst.minimap.SetIcon(CONFIG.minimapIcon);
  // Lua 475
  addComponent(inst, 'pointofinterest', PointOfInterest);
  // Not ported (Lua 476): the pointofinterest component's indicator, whose height this sets.
  // inst.components.pointofinterest:SetHeight(200)
  // Lua 487-490
  addComponent(inst, 'inspectable', Inspectable);
  addComponent(inst, 'timer', Timer);
  inst.ListenForEvent('timerdone', OnHiveRegenTimer);
  // Lua 492-497
  const workable = addComponent(inst, 'workable', Workable<BeeQueenHiveInstance>);
  workable.SetWorkAction(CONFIG.workAction);
  workable.SetOnWorkCallback(OnWorked);
  workable.SetMaxWork(CONFIG.maxWork);
  workable.SetWorkLeft(CONFIG.workLeft);
  workable.savestate = true;
  // Lua 499
  MakeHauntableWork(inst);
  // Lua 501
  inst.OnLoad = RefreshHoneyState;
  return inst;
}

/** Lua 517-526: MakeObstaclePhysics without giants, whom the hole does not stop. */
function makeBasePhysics(inst: PrefabInstance, radius: number): void {
  inst.addTag('blocker');
  const phys = inst.physics;
  phys.SetMass(0);
  phys.SetCollisionGroup(COLLISION.OBSTACLES);
  phys.SetCollisionMask(COLLISION.ITEMS, COLLISION.CHARACTERS);
  phys.SetCapsule(radius, 2);
}

/** Lua 506-579. The physics are the definition's `physics`. */
function base_fn(world: BeeQueenHiveWorld): BeeQueenHiveBaseInstance {
  const inst = new BeeQueenHiveBaseInstance(
    BEEQUEENHIVE_ID,
    new SpriteState({ name: BASE.initialClip, billboard: true }),
  );
  inst.hiveWorld = world;
  // Lua 511
  inst.AddSoundEmitter();
  // Lua 529-536
  bindPlayback(inst);
  inst.AnimState.PlayAnimation(BASE.initialClip);
  for (const layer of BASE.hiddenLayers) {
    inst.sprite.hideLayer(layer);
  }
  setLayering(inst, 'background');
  // Lua 540-544
  inst.setScale(BASE.scale);
  inst.minimap.SetIcon(BASE.minimapIcon);
  inst.displaynamefn = BaseDisplayNameFn;
  // Lua 556-557
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => BaseGetStatus(inst);
  // Lua 559-562
  addComponent(inst, 'timer', Timer);
  inst.queenkilled = false;
  inst.components.timer.StartTimer('firsthivegrowth', BASE.growth.first);
  inst.ListenForEvent('timerdone', OnHiveGrowthTimer);
  // Lua 564
  addComponent(inst, 'entitytracker', EntityTracker<PrefabInstance>);
  // Lua 566-568
  inst.OnLoadPostPass = OnBaseLoadPostPass;
  inst.OnLoad = OnBaseLoad;
  inst.OnSave = OnBaseSave;
  return inst;
}

/** The Prefab("beequeenhive", base_fn, assets) and Prefab("beequeenhivegrown", fn, assets) beequeenhive.lua returns. */
export function beeQueenHivePrefabs(
  world: BeeQueenHiveWorld,
): Readonly<
  Record<typeof BEEQUEENHIVE_ID, PrefabEntityDefinition<BeeQueenHiveBaseInstance>> &
    Record<typeof BEEQUEENHIVEGROWN_ID, PrefabEntityDefinition<BeeQueenHiveInstance>>
> {
  return {
    [BEEQUEENHIVE_ID]: {
      fn: () => base_fn(world),
      assets: { animationArchive: BASE.archive, buildArchives: [BASE.build], bank: BASE.bank },
      physics: { make: makeBasePhysics, radius: BASE.radii.small },
      onSpawned: inst => {
        inst.CanMouseThrough = CanMouseThroughWithoutActions;
      },
    },
    [BEEQUEENHIVEGROWN_ID]: {
      fn: () => fn(world),
      assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.build], bank: CONFIG.bank },
      assetOptions: { instancedAnimations: 'all' },
      physics: { make: MakeObstaclePhysics, radius: CONFIG.physicsRadius },
      onSpawned: inst => {
        inst.CanMouseThrough = CanMouseThroughWithoutActions;
      },
    },
  };
}

export const beeQueenHiveRegistration = {
  create: beeQueenHivePrefabs,
  families: {
    beeQueenHives: definePrefabIds([BEEQUEENHIVEGROWN_ID], true),
    beeQueenHiveBases: definePrefabIds([BEEQUEENHIVE_ID], true),
  },
};
