import { SpriteState } from '@dontstarve-web/display';
import { createEffect, createMemo, WorldContentKey } from '@dontstarve-web/signals';
import type { GetWatchWorldContent, ReadonlySignal, WorldContentSignal, WorldMoonState } from '@dontstarve-web/signals';
import { BathBombable } from '../../componets/src/bathbombable';
import { BathingPool } from '../../componets/src/bathingpool';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Heater } from '../../componets/src/heater';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { WaterSource } from '../../componets/src/watersource';
import { Workable } from '../../componets/src/workable';
import { addComponent, removeComponent } from './components';
import {
  HOTSPRING_CONFIG as CONFIG,
  type choose_anim_by_level as ChooseAnimByLevel,
  type delay_refill as DelayRefill,
  type EnableBathingPool as EnableBathingPoolFn,
  type GetHeat as GetHeatFn,
  type GetStatus as GetStatusFn,
  type hotspring as Hotspring,
  type OnBathBombed as OnBathBombedFn,
  type OnFullMoonChanged as OnFullMoonChangedFn,
  type OnGlassedSpringMineFinished as OnGlassedSpringMineFinishedFn,
  type OnGlassSpringMined as OnGlassSpringMinedFn,
  type OnLoad as OnLoadFn,
  type OnSave as OnSaveFn,
  type OnSleep as OnSleepFn,
  type OnWake as OnWakeFn,
  type push_special_idle as PushSpecialIdle,
  type Refill as RefillFn,
  type RemoveGlass as RemoveGlassFn,
  type SetGlassedLayering as SetGlassedLayeringFn,
  type StartFx as StartFxFn,
  type StopFx as StopFxFn,
  type TurnToGlassed as TurnToGlassedFn,
} from './generated/hotspring.schema';
import { groundLootSpawner, type SpawnGroundItem } from './groundPrefab';
import { POPULATING, PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { SoundEmitter } from './soundEmitter';
import { MakePondPhysics, WORLD_SCALE } from './standardcomponents';
import type { WorldFx } from './world_fx';

export const HOTSPRING_ID = CONFIG.prefab;
/** tuning.lua HOTSPRING_WORK. */
export const HOTSPRING_WORK = CONFIG.work.workLeft;
/** inst.Light's settings while it is enabled, with the radius in scene units. */
export const HOTSPRING_LIGHT = { ...CONFIG.light, radius: CONFIG.light.radius * WORLD_SCALE };
/** LAYER_BACKGROUND with this sort order: above the turf and below the world entities, still facing the camera. */
const BACKGROUND_MESH_ORDER = -0.5 + (CONFIG.sortOrder - 3) * 0.01;
const [GLASS_LOW, GLASS_MED, GLASS_FULL] = CONFIG.glassLevels;

/** The idle clip and the sparkles of one amount of remaining glass. */
export type HotspringGlassLevel = (typeof CONFIG.glassLevels)[number];

/** hotspring.lua OnSave writes at most one of these. */
export interface HotspringSaveState {
  delay_refill?: true;
  glassed?: true;
  isbathbombed?: true;
  empty?: true;
}

export interface HotspringWorld {
  scheduler: GameTimeScheduler;
  /** SpawnPrefab for fx.lua's crater_steam_fx1..4 and slow_steam_fx1..5. */
  fx: Pick<WorldFx, 'spawn'>;
  spawnGroundItem: SpawnGroundItem;
  getWatchWorldContent?: GetWatchWorldContent;
  random?: () => number;
}

export class HotspringInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inspectable: Inspectable;
    heater: Heater;
    bathbombable: BathBombable;
    workable: Workable<HotspringInstance>;
    lootdropper: LootDropper;
    watersource: WaterSource<HotspringInstance>;
    bathingpool?: BathingPool;
  };
  declare SoundEmitter: SoundEmitter;
  readonly no_wet_prefix = CONFIG.noWetPrefix;
  _bathbombed = false;
  _glassed = false;
  _glass_sparkle_tick?: number;
  _fx_task?: EntityTask;
  delay_refill_task?: EntityTask;
  /** TheWorld.state.isfullmoon. */
  isfullmoon?: ReadonlySignal<boolean>;
  /** The world's Moon content, for TheWorld.state.moonphase. */
  moon?: WorldContentSignal<WorldMoonState>;
  /** StopWatchingWorldState("moonphase", delay_refill), while RemoveGlass's watch runs. */
  stopWatchingMoonPhase?: () => void;
  readonly world: HotspringWorld;
  readonly random: () => number;

  constructor(world: HotspringWorld) {
    super(CONFIG.prefab, new SpriteState({ name: clip(CONFIG.initialClip), billboard: true }));
    this.world = world;
    this.random = world.random ?? Math.random;
  }
}

function clip(name: keyof typeof CONFIG.clips): string {
  return CONFIG.clips[name].name;
}

/** An element at math.random(#values). */
function pick<T>(inst: HotspringInstance, values: readonly T[]): T {
  return values[Math.floor(inst.random() * values.length)];
}

function between(inst: HotspringInstance, { min, maxExclusive }: { min: number; maxExclusive: number }): number {
  return min + inst.random() * (maxExclusive - min);
}

const choose_anim_by_level: ChooseAnimByLevel = (remaining, low, med, full) => {
  if (remaining < CONFIG.work.workLeft / 3) {
    return low;
  }
  return remaining < (CONFIG.work.workLeft * 2) / 3 ? med : full;
};

function glassLevel(remaining: number): HotspringGlassLevel {
  return choose_anim_by_level(remaining, GLASS_LOW, GLASS_MED, GLASS_FULL);
}

const push_special_idle: PushSpecialIdle = inst => {
  if (inst._glassed) {
    inst._glass_sparkle_tick = (inst._glass_sparkle_tick ?? 0) - 1;
    if (inst._glass_sparkle_tick < 0) {
      const level = glassLevel(inst.components.workable.workleft.value);
      inst.sprite.pushAnimation(clip(pick(inst, level.sparkles)), false);
      // PushAnimation(idle_anim) without a loop argument: the still glass holds until the next sparkle.
      inst.sprite.pushAnimation(clip(level.idle), true);
      const { min, max } = CONFIG.fx.sparkleTicks;
      inst._glass_sparkle_tick = min + Math.floor(inst.random() * (max - min + 1));
    }
  } else {
    const variants = inst.components.bathbombable.is_bathbombed ? CONFIG.steam.bathed : CONFIG.steam.plain;
    inst.world.fx.spawn(pick<(typeof variants)[number]>(inst, variants), inst.position);
  }
};

const StartFx: StartFxFn = (inst, delay) => {
  inst._fx_task?.Cancel();
  inst._fx_task = inst.DoPeriodicTask(
    CONFIG.fx.period,
    push_special_idle,
    delay ?? between(inst, CONFIG.fx.initialDelay),
  );
};

const StopFx: StopFxFn = inst => {
  inst._fx_task?.Cancel();
  inst._fx_task = undefined;
};

/** The occupant callbacks (health and sanity per tick) are not ported: nothing can enter the pool yet. */
const EnableBathingPool: EnableBathingPoolFn = (inst, enable) => {
  if (!enable) {
    removeComponent(inst, 'bathingpool');
  } else if (!inst.components.bathingpool) {
    addComponent(inst, 'bathingpool', BathingPool).SetRadius(CONFIG.bathingPoolRadius * WORLD_SCALE);
  }
};

const SetGlassedLayering: SetGlassedLayeringFn = (inst, enable) => {
  inst.sprite.setLayer(enable ? 'world' : 'background');
  inst.sprite.setMeshOrder(enable ? 0 : BACKGROUND_MESH_ORDER);
};

const Refill: RefillFn = (inst, snap) => {
  inst.delay_refill_task?.Cancel();
  inst.delay_refill_task = undefined;
  inst._glassed = false;
  inst.removeTag(CONFIG.glassTag);
  inst.components.watersource.available = true;
  inst.components.bathbombable.Reset();
  EnableBathingPool(inst, false);
  SetGlassedLayering(inst, false);
  if (!snap) {
    inst.sprite.playOnce(clip(CONFIG.plays.refill.pre));
    inst.sprite.pushAnimation(clip(CONFIG.plays.refill.idle), true);
    StartFx(inst, CONFIG.fx.refillDelay);
    inst.SoundEmitter.PlaySound(CONFIG.sounds.refill);
  } else {
    inst.sprite.start(clip(CONFIG.plays.refill.idle));
    StartFx(inst, undefined);
  }
};

const delay_refill: DelayRefill = inst => {
  inst.stopWatchingMoonPhase?.();
  inst.stopWatchingMoonPhase = undefined;
  inst.delay_refill_task = inst.DoTaskInTime(between(inst, CONFIG.refillDelay), () => Refill(inst, undefined));
};

/** WatchWorldState("moonphase", delay_refill): the next change of phase. */
function watchMoonPhase(inst: HotspringInstance): void {
  const { moon } = inst;
  if (!moon) {
    return;
  }
  const { phase } = moon.value;
  inst.stopWatchingMoonPhase = createEffect(() => {
    if (moon.get().phase !== phase) {
      delay_refill(inst);
    }
  });
}

const RemoveGlass: RemoveGlassFn = inst => {
  inst._glassed = false;
  inst.removeTag(CONFIG.glassTag);
  inst.components.watersource.available = false;
  inst.components.bathbombable.DisableBathBombing();
  EnableBathingPool(inst, false);
  SetGlassedLayering(inst, false);
  inst.sprite.playOnce(clip(CONFIG.plays.empty));
  StopFx(inst);
  watchMoonPhase(inst);
};

const OnGlassedSpringMineFinished: OnGlassedSpringMineFinishedFn = inst => {
  const { lootdropper } = inst.components;
  lootdropper.DropLoot();
  // TryLuckRoll is the plain chance: the project has no luck stat.
  if (inst.random() <= CONFIG.gems.chance) {
    lootdropper.SpawnLootPrefab(pick<(typeof CONFIG.gems.prefabs)[number]>(inst, CONFIG.gems.prefabs));
  }
  RemoveGlass(inst);
};

const OnGlassSpringMined: OnGlassSpringMinedFn = (inst, _miner, mines_remaining) => {
  inst.sprite.playOnce(clip(glassLevel(mines_remaining).idle));
};

/** EjectOccupant is not ported with the pool's occupants. */
const TurnToGlassed: TurnToGlassedFn = (inst, is_loading) => {
  const { watersource, bathbombable, workable } = inst.components;
  inst._glassed = true;
  inst.addTag(CONFIG.glassTag);
  watersource.available = false;
  bathbombable.DisableBathBombing();
  EnableBathingPool(inst, false);
  SetGlassedLayering(inst, true);
  inst.light.set(null);
  if (is_loading) {
    inst.sprite.playOnce(clip(glassLevel(workable.workleft.value).idle));
  } else {
    inst.sprite.playOnce(clip(CONFIG.plays.glassed.pre));
    inst.sprite.pushAnimation(clip(CONFIG.plays.glassed.idle), false);
    inst.SoundEmitter.PlaySound(CONFIG.sounds.glassify);
    workable.SetWorkLeft(CONFIG.work.workLeft);
  }
  workable.SetWorkable(true);
};

const GetHeat: GetHeatFn = inst => {
  const { heater, bathbombable } = inst.components;
  if (bathbombable.is_bathbombed) {
    heater.SetThermics(true, false);
    return CONFIG.heat.active;
  }
  if (bathbombable.can_be_bathbombed) {
    heater.SetThermics(true, false);
    return CONFIG.heat.passive;
  }
  heater.SetThermics(false, false);
  return 0;
};

const OnFullMoonChanged: OnFullMoonChangedFn = (inst, isfullmoon) => {
  if (!inst._glassed && inst.components.bathbombable.is_bathbombed && isfullmoon) {
    TurnToGlassed(inst, undefined);
  }
};

const OnBathBombed: OnBathBombedFn = inst => {
  if (inst.isfullmoon?.value) {
    TurnToGlassed(inst, undefined);
    return;
  }
  inst.light.set(HOTSPRING_LIGHT);
  EnableBathingPool(inst, true);
  SetGlassedLayering(inst, false);
  const { pre, glow, loop } = CONFIG.plays.bathed;
  if (!POPULATING) {
    inst.sprite.playOnce(clip(pre));
    inst.sprite.pushAnimation(clip(glow), false);
    inst.sprite.pushAnimation(clip(loop), true);
    inst.SoundEmitter.PlaySound(CONFIG.sounds.splash);
    inst.SoundEmitter.PlaySound(CONFIG.sounds.bathbomb);
  } else {
    inst.sprite.start(clip(loop));
  }
};

const OnSleep: OnSleepFn = inst => {
  StopFx(inst);
};

const OnWake: OnWakeFn = inst => {
  const { is_bathbombed, can_be_bathbombed } = inst.components.bathbombable;
  if (!inst._fx_task && (is_bathbombed || can_be_bathbombed)) {
    StartFx(inst, undefined);
  }
};

const GetStatus: GetStatusFn = inst => {
  const { is_bathbombed, can_be_bathbombed } = inst.components.bathbombable;
  if (inst._glassed) {
    return 'GLASS';
  }
  // hotspring.lua never sets _bathbombed, so a bathed spring reports no status.
  if (inst._bathbombed) {
    return 'BOMBED';
  }
  return !is_bathbombed && !can_be_bathbombed ? 'EMPTY' : undefined;
};

const OnSave: OnSaveFn = (inst, data) => {
  const { is_bathbombed, can_be_bathbombed } = inst.components.bathbombable;
  const saved: HotspringSaveState = {};
  if (inst.delay_refill_task) {
    saved.delay_refill = true;
  } else if (inst._glassed) {
    saved.glassed = true;
  } else if (is_bathbombed) {
    saved.isbathbombed = true;
  } else if (!can_be_bathbombed) {
    saved.empty = true;
  }
  data.hotspring = saved;
};

const OnLoad: OnLoadFn = (inst, data) => {
  if (data.hotspring?.delay_refill) {
    Refill(inst, true);
  } else if (data.hotspring?.glassed) {
    TurnToGlassed(inst, true);
  } else if (data.hotspring?.empty) {
    RemoveGlass(inst);
  } else if (data.hotspring?.isbathbombed) {
    inst.components.bathbombable.OnBathBombed();
  }
};

/** WatchWorldState("isfullmoon", OnFullMoonChanged): isnight and moonphase == "full". The glass is saved, so it runs asleep. */
function watchFullMoon(inst: HotspringInstance): void {
  const watch = inst.world.getWatchWorldContent;
  if (!watch) {
    return;
  }
  const moon = watch(WorldContentKey.Moon, stop => inst.onRemove(stop));
  const cycle = watch(WorldContentKey.Cycle, stop => inst.onRemove(stop));
  const isfullmoon = createMemo(() => moon.get().phase === 'full' && cycle.get() === 'night');
  inst.moon = moon;
  inst.isfullmoon = isfullmoon;
  let previous = isfullmoon.value;
  const stop = createEffect(() => {
    const next = isfullmoon.get();
    if (next !== previous) {
      previous = next;
      OnFullMoonChanged(inst, next);
    }
  });
  inst.onRemove(() => {
    stop();
    inst.stopWatchingMoonPhase?.();
    isfullmoon.dispose();
  });
}

/** The Prefab hotspring.lua returns. */
export function hotspringPrefabs(
  world: HotspringWorld,
): Readonly<Record<typeof HOTSPRING_ID, PrefabEntityDefinition<HotspringInstance>>> {
  const fn: Hotspring = () => {
    const inst = new HotspringInstance(world);
    inst.BindScheduler(world.scheduler);
    inst.AddSoundEmitter();
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }
    SetGlassedLayering(inst, false);
    inst.light.set(null); // Light:Enable(false)
    inst.deploySmartRadius = CONFIG.deployRadius * WORLD_SCALE;

    const inspectable = addComponent(inst, 'inspectable', Inspectable);
    inspectable.getstatus = () => GetStatus(inst);

    const heater = addComponent(inst, 'heater', Heater);
    heater.SetHeatFn(() => GetHeat(inst));

    watchFullMoon(inst);

    const bathbombable = addComponent(inst, 'bathbombable', BathBombable);
    bathbombable.SetOnBathBombedFn(() => OnBathBombed(inst));

    const workable = addComponent(inst, 'workable', Workable<HotspringInstance>);
    workable.SetWorkAction(CONFIG.work.action);
    workable.SetOnFinishCallback(OnGlassedSpringMineFinished);
    workable.SetOnWorkCallback(OnGlassSpringMined);
    workable.SetWorkLeft(CONFIG.work.workLeft);
    workable.SetWorkable(false);
    workable.savestate = CONFIG.work.saved;

    addComponent(inst, 'lootdropper', LootDropper, groundLootSpawner(world)).SetLoot(CONFIG.loot);
    addComponent(inst, 'watersource', WaterSource<HotspringInstance>);

    StartFx(inst, undefined);

    inst.OnSave = OnSave;
    inst.OnLoad = OnLoad;
    inst.OnEntitySleep = OnSleep;
    inst.OnEntityWake = OnWake;
    return inst;
  };
  return {
    [HOTSPRING_ID]: {
      fn,
      assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
      physics: { make: MakePondPhysics, radius: CONFIG.physicsRadius },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}

export const hotspringRegistration = {
  create: hotspringPrefabs,
  families: { hotsprings: definePrefabIds([HOTSPRING_ID], true) },
};
