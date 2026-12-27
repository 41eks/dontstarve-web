import { SpriteState } from '@dontstarve-web/display';
import type { CombatInst } from '../../componets/src/combat';
import { Inspectable } from '../../componets/src/inspectable';
import { PointOfInterest } from '../../componets/src/statueglommerSignatures';
import { Timer } from '../../componets/src/timer';
import { Workable } from '../../componets/src/workable';
import type { BeeQueenInstance } from './beequeen';
import { addComponent } from './components';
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
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { SoundEmitter } from './soundEmitter';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';
import { MakeHauntableWork, MakeObstaclePhysics } from './standardcomponents';

export const BEEQUEENHIVEGROWN_ID = CONFIG.prefab;
const CLIPS = CONFIG.clips;
const REGEN_TIMER = CONFIG.regen.timer;

/** SpawnPrefab of the honey splash, of the loot OnWorked launches and of the queen. */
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
}

// Not ported (Lua 23-71): CreatePhysicsEntity, OnPhysRadDirty, OnCleanupPhysTask and PushPhysRad push characters out of
// a hive that is growing. Only the unported beequeenhive base (OnHiveGrowthTimer, Lua 312-382) starts them.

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
    inst._honeytask = inst.DoTaskInTime(delay, inst => OnHoneyTask(inst, honeylevel));
  } else {
    // Lua 96-97
    inst._honeytask = undefined;
    OnHoneyTask(inst, honeylevel);
  }
};

/** Lua 134-157 */
const DoSpawnQueen: DoSpawnQueenFn = (inst, worker, x1, y1, z1) => {
  // Lua 135-137
  const position = inst.getPosition().clone();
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
  // Not ported (Lua 136, 151-156): hivebase, the beequeenhive base she would hold back from growing.
  // if hivebase ~= nil then
  //     queen.hivebase = hivebase
  //     StopHiveGrowthTimer(hivebase)
  //     hivebase.components.entitytracker:TrackEntity("queen", queen)
  //     hivebase:ListenForEvent("onremove", OnQueenRemoved, queen)
  // end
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

/** The Prefab("beequeenhivegrown", fn, assets) beequeenhive.lua returns. */
export function beeQueenHivePrefabs(
  world: BeeQueenHiveWorld,
): Readonly<Record<typeof BEEQUEENHIVEGROWN_ID, PrefabEntityDefinition<BeeQueenHiveInstance>>> {
  return {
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
  families: { beeQueenHives: definePrefabIds([BEEQUEENHIVEGROWN_ID], true) },
};
