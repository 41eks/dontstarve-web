import { SpriteState } from '@dontstarve-web/display';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { createRenderEffect, untrack } from '@dontstarve-web/signals';
import { AnimState } from '../../componets/src/animstate';
import type { Combat } from '../../componets/src/combat';
import { Deployable } from '../../componets/src/deployable';
import { Inspectable } from '../../componets/src/dragonflySignatures';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Hauntable } from '../../componets/src/hauntable';
import type { Health } from '../../componets/src/health';
import { LootDropper } from '../../componets/src/lootdropper';
import { Mine } from '../../componets/src/mine';
import { Workable } from '../../componets/src/workable';
import { addComponent } from './components';
import {
  TRAP_STARFISH_CONFIG as CONFIG,
  type calculate_mine_test_time as CalculateMineTestTime,
  type do_snap as DoSnap,
  type get_status as GetStatus,
  type on_anim_over as OnAnimOver,
  type on_deactivate as OnDeactivate,
  type on_deploy as OnDeploy,
  type on_explode as OnExplode,
  type on_load as OnLoad,
  type on_reset as OnReset,
  type on_save as OnSave,
  type on_sprung as OnSprung,
  type on_starfish_dug_up as OnStarfishDugUp,
  type reset as Reset,
  type start_reset_task as StartResetTask,
  type trap_starfish as TrapStarfishFn,
} from './generated/trap_starfish.schema';
import { groundLootSpawner, type SpawnGroundItem } from './groundPrefab';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { SoundEmitter } from './soundEmitter';
import { WORLD_SCALE } from './standardcomponents';

export const TRAP_STARFISH_ID = CONFIG.prefab;
export const DUG_TRAP_STARFISH_ID = CONFIG.item;
export const TRAP_STARFISH_ARCHIVES = [CONFIG.archive] as const;
/** The longest reset task GetRandomWithVariance draws: what on_save can write. */
export const TRAP_STARFISH_RESET_MAX = CONFIG.reset.base + CONFIG.reset.variance;
type Clip = keyof typeof CONFIG.clips;
const CLIPS = CONFIG.clips;
/** Each clip's length in seconds: the logical AnimState sends animover after it, as the engine does on the game clock. */
const FRAME_RATE = 30;
const LENGTHS = new Map(Object.values(CLIPS).map(({ name, frames }) => [name, frames / FRAME_RATE]));
/** DEPLOYSPACING_RADIUS[DEPLOYSPACING.DEFAULT]: deployable's default spacing, in DST units. */
const DEPLOYSPACING_DEFAULT = 2;

export interface TrapStarfishWorld {
  readonly scheduler: GameTimeScheduler;
  /** lootdropper:SpawnLootPrefab's dug_trap_starfish. */
  readonly spawnGroundItem: SpawnGroundItem;
}

/** What do_snap attacks: a visible creature with combat, and health when it has some. */
interface SnapTarget {
  readonly components: { readonly combat?: Combat; readonly health?: Health };
  IsVisible(): boolean;
}

/** trap_starfish.lua trap_starfish's inst and the fields the Lua keeps on it. */
export class TrapStarfishInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inspectable: Inspectable;
    lootdropper: LootDropper;
    workable: Workable<TrapStarfishInstance>;
    hauntable: Hauntable;
    mine: Mine<TrapStarfishInstance>;
  };
  declare SoundEmitter: SoundEmitter;
  /** The engine's AnimState as it plays on the game clock: animover and IsCurrentAnimation read it. */
  declare animstate: AnimState;
  scrapbook_damage?: number;
  _snap_task?: EntityTask;
  _reset_task?: EntityTask;
  _reset_task_end_time?: number;

  constructor() {
    super(CONFIG.prefab, new SpriteState({ name: CLIPS[CONFIG.initialClip].name, billboard: true }));
  }
}

/** AnimState:PlayAnimation on the logical AnimState and on the sprite. */
function PlayAnimation(inst: TrapStarfishInstance, clip: Clip, loop = false): void {
  inst.animstate.PlayAnimation(CLIPS[clip].name, loop);
  inst.AnimState.PlayAnimation(CLIPS[clip].name, loop);
}

/** AnimState:PushAnimation on both; the source's omitted loop is passed by the caller (see the port notes). */
function PushAnimation(inst: TrapStarfishInstance, clip: Clip, loop: boolean): void {
  inst.animstate.PushAnimation(CLIPS[clip].name, loop);
  inst.AnimState.PushAnimation(CLIPS[clip].name, loop);
}

/** AnimState:SetFrame(math.random(AnimState:GetCurrentAnimationNumFrames()) - 1): a random frame of the clip playing. */
function SetRandomFrame(inst: TrapStarfishInstance): void {
  const playing = inst.animstate.animation.value.name;
  const clip = Object.values(CLIPS).find(({ name }) => name === playing)!;
  const frame = Math.floor(Math.random() * clip.frames);
  inst.animstate.SetTime(frame / FRAME_RATE);
  inst.sprite.setFrameAt(frame / clip.frames);
}

const on_anim_over: OnAnimOver = inst => {
  if (inst.components.mine.issprung) {
    return;
  }
  const random_value = Math.random();
  if (random_value < CONFIG.idleChances.idle_2) {
    PushAnimation(inst, 'idle_2', false);
    PushAnimation(inst, 'idle', true);
  } else if (random_value < CONFIG.idleChances.idle_3) {
    PushAnimation(inst, 'idle_3', false);
    PushAnimation(inst, 'idle', true);
  }
};

// mine.lua's test, copied by trap_starfish.lua. "_combat" is the combat replica's tag, which no TS entity carries: the
// found entities are checked for the combat component instead.
const mine_test_fn = (target: SnapTarget): boolean =>
  !(target.components.health?.IsDead() ?? false) &&
  target.components.combat !== undefined &&
  target.components.combat.CanBeAttacked();

const do_snap: DoSnap = inst => {
  // We're going off whether we hit somebody or not, so play the trap sound.
  inst.SoundEmitter.PlaySound(CONFIG.sounds.snap);
  // Do an AOE attack, based on how the combat component does it.
  const target_ents = inst.TheSim.FindEntities(
    inst.position,
    CONFIG.mine.radius * WORLD_SCALE,
    [],
    CONFIG.snap.cant,
    CONFIG.snap.oneof,
  ) as readonly (PrefabInstance & SnapTarget)[];
  for (const target of target_ents) {
    if (target !== inst && target.IsVisible() && mine_test_fn(target)) {
      target.components.combat!.GetAttacked(inst, CONFIG.damage);
    }
  }
  if (inst._snap_task) {
    inst._snap_task.Cancel();
    inst._snap_task = undefined;
  }
};

const reset: Reset = inst => {
  inst.components.mine.Reset();
};

const start_reset_task: StartResetTask = inst => {
  inst._reset_task?.Cancel();
  // GetRandomWithVariance(BASE, VARIANCE).
  const reset_task_randomized_time = CONFIG.reset.base + (Math.random() * 2 - 1) * CONFIG.reset.variance;
  inst._reset_task = inst.DoTaskInTime(reset_task_randomized_time, reset);
  inst._reset_task_end_time = inst.GetTime() + reset_task_randomized_time;
};

const on_explode: OnExplode = (inst, target) => {
  PlayAnimation(inst, 'trap');
  PushAnimation(inst, 'trap_idle', true);
  inst.RemoveEventCallback('animover', on_anim_over);
  if (target !== undefined && inst._snap_task === undefined) {
    inst._snap_task = inst.DoTaskInTime(CONFIG.snapDelay, do_snap);
  }
  start_reset_task(inst);
};

const on_reset: OnReset = inst => {
  inst.ListenForEvent('animover', on_anim_over);
  if (inst.animstate.animation.value.name === CLIPS.trap_idle.name) {
    PlayAnimation(inst, 'reset');
    inst.SoundEmitter.PlaySound(CONFIG.sounds.reset);
    PushAnimation(inst, 'idle', true);
  }
};

const on_sprung: OnSprung = inst => {
  PlayAnimation(inst, 'trap_idle', true);
  SetRandomFrame(inst);
  inst.RemoveEventCallback('animover', on_anim_over);
  start_reset_task(inst);
};

const on_deactivate: OnDeactivate = inst => {
  inst.components.lootdropper.SpawnLootPrefab(CONFIG.item);
  inst.remove();
};

const get_status: GetStatus = inst => (inst.components.mine.issprung ? 'CLOSED' : undefined);

const on_starfish_dug_up: OnStarfishDugUp = inst => {
  on_deactivate(inst);
};

const calculate_mine_test_time: CalculateMineTestTime = () =>
  CONFIG.mine.testTime.BASE + Math.random() * CONFIG.mine.testTime.VARIANCE;

/**
 * If we have an unfinished reset task and its projected end time is past our save time, save out that end time so we
 * can restart from where we saved on load.
 */
const on_save: OnSave = (inst, data) => {
  if (inst._reset_task && inst._reset_task_end_time !== undefined) {
    const remaining_task_time = inst._reset_task_end_time - inst.GetTime();
    if (remaining_task_time >= 0) {
      data.reset_task_time_remaining = remaining_task_time;
    }
  }
};

/**
 * If we saved out a reset time, we should cancel the task the mine component's load started and start a new one with
 * the remaining time.
 */
const on_load: OnLoad = (inst, data) => {
  if (data.reset_task_time_remaining !== undefined) {
    inst._reset_task?.Cancel();
    inst._reset_task = inst.DoTaskInTime(data.reset_task_time_remaining, reset);
    inst._reset_task_end_time = inst.GetTime() + data.reset_task_time_remaining;
  }
};

/**
 * Asleep, the engine stops updating the AnimState, so no animover arrives; the logical clip keeps its remaining time.
 */
function followSleep(inst: TrapStarfishInstance): void {
  let shown = inst.status.value;
  inst.onRemove(
    createRenderEffect(() => {
      const status = inst.status.get();
      if (status === shown) {
        return;
      }
      shown = status;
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

function trap_starfish_fn(world: TrapStarfishWorld): ReturnType<TrapStarfishFn> {
  const inst = new TrapStarfishInstance();
  inst.BindScheduler(world.scheduler);
  inst.AddSoundEmitter();
  inst.deploySmartRadius = CONFIG.deployRadius * WORLD_SCALE;
  inst.animstate = new AnimState(world.scheduler, LENGTHS, event => inst.PushEvent(event));
  inst.onRemove(() => inst.animstate.dispose());
  followSleep(inst);
  PlayAnimation(inst, CONFIG.initialClip, true);
  inst.scrapbook_damage = CONFIG.scrapbookDamage;
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  const inspectable = addComponent(inst, 'inspectable', Inspectable);
  inspectable.nameoverride = CONFIG.nameoverride;
  inspectable.getstatus = () => get_status(inst);

  addComponent(inst, 'lootdropper', LootDropper, groundLootSpawner(world));

  const workable = addComponent(inst, 'workable', Workable<TrapStarfishInstance>);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnFinishCallback(on_starfish_dug_up);
  workable.SetWorkable(true);

  addComponent(inst, 'hauntable', Hauntable, world.scheduler).SetHauntValue(CONFIG.hauntValue);

  const mine = addComponent(inst, 'mine', Mine<TrapStarfishInstance>, world.scheduler, WORLD_SCALE);
  mine.SetRadius(CONFIG.mine.radius);
  // Starfish trigger on EVERYTHING on the ground, players and non-players alike.
  mine.SetAlignment(undefined);
  mine.SetOnExplodeFn(on_explode);
  mine.SetOnResetFn(on_reset);
  mine.SetOnSprungFn(on_sprung);
  mine.SetOnDeactivateFn(on_deactivate);
  mine.SetTestTimeFn(calculate_mine_test_time);
  mine.SetReusable(CONFIG.mine.reusable);
  reset(inst);

  // Stop the starfish from idling in unison.
  SetRandomFrame(inst);

  // Start the task for the characterizing additional idles.
  inst.ListenForEvent('animover', on_anim_over);

  inst.OnSave = on_save;
  inst.OnLoad = on_load;
  return inst;
}

/**
 * on_deploy: a deployed trap starts sprung, so it does not bite the deployer. The generated signature has no map, which
 * this port's Deployable hands its ondeploy in place of the SpawnPrefab global, and no result.
 */
const on_deploy = (
  inst: ItemEntity,
  position: Parameters<OnDeploy>[1],
  _deployer: Parameters<OnDeploy>[2],
  map: Parameters<ConstructorParameters<typeof Deployable>[1]>[2],
): boolean => {
  const new_trap_starfish = map.SpawnPrefab(CONFIG.prefab, position);
  if (!(new_trap_starfish instanceof TrapStarfishInstance)) {
    return false;
  }
  // Dropped and deployed starfish traps shouldn't spawn in a reset state (or they'll bite the deployer).
  PlayAnimation(new_trap_starfish, 'trap_idle');
  new_trap_starfish.components.mine.Spring();
  new_trap_starfish.SoundEmitter.PlaySound(CONFIG.sounds.plant);
  inst.remove();
  return true;
};

/**
 * dug_trap_starfish's components beyond the item catalog's: deployable, its random first frame and
 * InheritMoisture. The stack size is the inventory's (slots.ts) and the floater the ground art's.
 */
export function configureTrapStarfishItemEntity(inst: ItemEntity): void {
  if (inst.prefab !== CONFIG.item || inst.components.deployable) {
    return;
  }
  // Stop the starfish from idling in unison.
  inst.sprite.setFrameAt(Math.random());
  inst.components.inventoryitem.InheritMoisture(...CONFIG.inheritMoisture);
  addComponent(inst, 'deployable', Deployable, (point, deployer, map) => on_deploy(inst, point, deployer, map), {
    mode: 'DEFAULT',
    spacing: DEPLOYSPACING_DEFAULT * WORLD_SCALE,
    // MakePlacer("dug_trap_starfish_placer", "star_trap", "star_trap", "trap_idle").
    placer: {
      bank: CONFIG.bank,
      build: CONFIG.bank,
      animationArchive: CONFIG.archive,
      animation: CLIPS[CONFIG.placerClip].name,
    },
  });
}

/** The trap_starfish Prefab; dug_trap_starfish is the ground item of the item catalog. */
export function trapStarfishPrefabs(
  world: TrapStarfishWorld,
): Readonly<Record<typeof CONFIG.prefab, PrefabEntityDefinition<TrapStarfishInstance>>> {
  return {
    [CONFIG.prefab]: {
      fn: () => trap_starfish_fn(world),
      assets: { animationArchive: CONFIG.archive, buildArchives: TRAP_STARFISH_ARCHIVES, bank: CONFIG.bank },
      assetOptions: { instancedAnimations: 'all' },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}

export const trapStarfishRegistration = {
  create: trapStarfishPrefabs,
  families: { trapStarfish: definePrefabIds([CONFIG.prefab], true) },
};
