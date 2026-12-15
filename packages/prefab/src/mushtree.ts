import { definePrefabIds } from './prefabRegistration';
import { addComponent, removeComponent } from './components';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import * as THREE from 'three';
import {
  createEffect,
  createRenderEffect,
  createSignal,
  readonlySignal,
  WorldContentKey,
  type GetWatchWorldContent,
  type HandEquipment,
  type ReadonlySignal,
  type WorldContentSignal,
  type SeasonState,
  type TileStateQuery,
} from '@dontstarve-web/signals';
import { Growable, type GrowableSave } from '../../componets/src/growable';
import { LootDropper } from '../../componets/src/lootdropper';
import { Workable } from '../../componets/src/workable';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { CanMouseThroughWithoutActions } from './mouseThrough';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { AcidInfusible, type AcidInfusibleInst } from '../../componets/src/acidinfusible';
import { MakeAcidSmokes } from './acidsmoke_endless';
import { GetTaskRemaining, PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { Timer } from '../../componets/src/timer';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { MakeObstaclePhysics, RemovePhysicsColliders } from './standardcomponents';
import { BurnableBinding, type FireFxHost, type BurnSpec } from './treeFire';
import { PlaySound } from './sound';
import { TILE_SIZE } from './tile';
import type { WorldEventEmitter } from './worldContext';
import catalog from './groundItems.json' with { type: 'json' };
import { animationTiming } from './animationTimings';
import type { EntityPersistData } from './saveRecord';

export const MUSHTREE_MOON_ID = 'mushtree_moon' as const;
export const MUSHTREE_MEDIUM_ID = 'mushtree_medium' as const;
export const MUSHTREE_TALL_ID = 'mushtree_tall' as const;
export const MUSHTREE_IDS = [MUSHTREE_MOON_ID, MUSHTREE_MEDIUM_ID, MUSHTREE_TALL_ID] as const;
/** The `_stump` prefabs are the same constructors with state == "stump". */
export const MUSHTREE_SPAWN_IDS = [...MUSHTREE_IDS, ...MUSHTREE_IDS.map(id => `${id}_stump` as const)] as const;
export type MushtreeId = (typeof MUSHTREE_IDS)[number];
export type MushtreeSpawnId = (typeof MUSHTREE_SPAWN_IDS)[number];
/** makeburntfx(name, data, bloom): `<name>_burntfx` and `<name>_bloom_burntfx`. */
type MushtreeBurntFxId = `${MushtreeId}_burntfx` | `${MushtreeId}_bloom_burntfx`;
export const MUSHTREE_GROWTH_STAGES = 3;
// tuning.lua: day_time = 10 * 30 and total_day_time = 480, EVERGREEN_GROW_TIME / MUSHTREE_REGROWTH.DEAD_DECAY_TIME.
export const MUSHTREE_GROWTH_TIME = [
  { base: 450, random: 150 },
  { base: 1500, random: 600 },
  { base: 1500, random: 600 },
] as const;
const DEAD_DECAY_TIME = 480 * 30;
/** tuning.lua SEG_TIME. */
const SEG_TIME = 30;
/** Animation frames are 30 per second. */
const FRAMES = 1 / 30;
const STAGE_SCALE = [0.9, 1, 1.1] as const;
/** mushtree.lua NUM_ACID_PHASES. */
const NUM_ACID_PHASES = 2;
/** tuning.lua ACIDRAIN_MUSHTREE_PHASE_TIME = 0.9 * total_day_time, ACIDRAIN_MUSHTREE_UPDATE_TIME = 0.33 * seg_time. */
const ACIDRAIN_MUSHTREE_PHASE_TIME = 0.9 * 480;
const ACIDRAIN_MUSHTREE_UPDATE_TIME = 0.33 * SEG_TIME;
/** The stage each growth stage's growfn grows into. */
const NEXT_STAGE = [1, 2, 3] as const;

interface TreeData {
  bank: string;
  animationArchive: string;
  /** The normal build first; the bloom build, when the tree has one, second. */
  buildArchives: readonly string[];
  icon: string;
  loot: readonly string[];
  work: number;
  lightRadius: number;
  lightColour: readonly [number, number, number];
  /** mushtree.lua tree_data season: the tree blooms while this season lasts. */
  season?: 'summer' | 'winter';
  /** mushtree.lua tree_data.tall webbable. */
  webbable?: boolean;
  growable: boolean;
}

// mushtree.lua tree_data.medium / tall (TUNING.MUSHTREE_CHOPS_MEDIUM = 10, MUSHTREE_CHOPS_TALL = 15) and mushtree_moon.lua data.moon.
const TREES: Record<MushtreeId, TreeData> = {
  mushtree_moon: {
    bank: 'mushroom_tree',
    animationArchive: 'mushroom_tree_tall.zip',
    buildArchives: ['mutatedmushroom_tree_build.zip'],
    icon: 'mushtree_moon.png',
    loot: ['log', 'log', 'moon_cap'],
    work: 15,
    lightRadius: 1.25,
    lightColour: [227 / 255, 227 / 255, 227 / 255],
    growable: false,
  },
  mushtree_medium: {
    bank: 'mushroom_tree_med',
    animationArchive: 'mushroom_tree_med.zip',
    buildArchives: ['mushroom_tree_med.zip', 'mushroom_tree_med_bloom.zip'],
    icon: 'mushroom_tree_med.png',
    loot: ['log', 'red_cap'],
    work: 10,
    lightRadius: 1.25,
    lightColour: [197 / 255, 126 / 255, 126 / 255],
    season: 'summer',
    growable: true,
  },
  mushtree_tall: {
    bank: 'mushroom_tree',
    animationArchive: 'mushroom_tree_tall.zip',
    buildArchives: ['mushroom_tree_tall.zip', 'mushroom_tree_tall_bloom.zip'],
    icon: 'mushroom_tree.png',
    loot: ['log', 'log', 'blue_cap'],
    work: 15,
    lightRadius: 1.5,
    lightColour: [111 / 255, 111 / 255, 227 / 255],
    season: 'winter',
    webbable: true,
    growable: true,
  },
};
const HIDDEN_SYMBOLS = [1, 2, 3].flatMap(index => [`swap_acidglob${index}`, `swap_acidglob_bloom${index}`]);

export type MushtreeState = 'normal' | 'bloom';
/** OnSave: stump, treestate and the burning flag; a stump's decay timer is the only timer component state. */
export interface MushtreeSaveState {
  stump?: true;
  burnt?: true;
  treestate?: MushtreeState;
  decay?: number;
  /** The timer component's acidvisualsupdate time left, which the source's timer save keeps. */
  acidvisualsupdate?: number;
}
export interface MushtreeComponents {
  mushtree?: MushtreeSaveState;
  growable?: GrowableSave;
}

export function isMushtreeSpawnId(value: string): value is MushtreeSpawnId {
  return MUSHTREE_SPAWN_IDS.some(known => known === value);
}

export interface MushtreeWorld {
  handEquipment?: ReadonlySignal<HandEquipment | null>;
  scheduler: GameTimeScheduler;
  /** The world's fire art owner; it updates the fires it spawns. */
  fire: FireFxHost;
  /** Season is watched per tree through its transform's activity, so trees outside the tickingarea stop following it. */
  getWatchWorldContent?: GetWatchWorldContent;
  tickingarea?: TileStateQuery;
  worldEvents: WorldEventEmitter;
  dropLoot(items: readonly { itemId: string; count: number }[], position: ReadonlyVector3): void;
  /** The art of the client-side acidsmoke_endless; without it no acid smoke is drawn. */
  sprites?: SpriteResources;
  /** SpawnPrefab for the burnt fx. */
  spawnPrefab(prefab: MushtreeBurntFxId, position: ReadonlyVector3): PrefabInstance;
}

/** mushtree.lua maketree(name, data, state)'s inst; source tasks, components and build declarations survive visual unloading. */
export class MushtreeInstance extends PrefabInstance {
  declare readonly prefab: MushtreeId;
  declare readonly components: PrefabInstance['components'] & {
    workable: Workable;
    lootdropper: LootDropper;
    timer: Timer;
    growable?: Growable;
    acidinfusible?: AcidInfusible;
  };
  readonly world: MushtreeWorld;
  /** inst._smoke_number (net_tinybyte): 0 no glob, 1-3 that glob, 4 every glob; the display draws it. */
  readonly _smoke_number = createSignal(0);
  /** inst._bloomed (net_bool): whether the globs are the bloom build's. */
  readonly _bloomed = createSignal(false);
  _phase1_show?: number;
  _last_acid_start_time?: number;
  _acid_initialize_task?: EntityTask;
  _acid_reset_task?: EntityTask;
  private readonly data: TreeData;
  private changetask?: EntityTask;
  /** DoGrowNextStage's task. */
  private growtask?: EntityTask;
  private pendingChange?: { state: MushtreeState; phase: 'delay' | 'swap' };
  private season?: WorldContentSignal<SeasonState>;
  private stopSeason?: () => void;
  private burn?: BurnableBinding;
  /** OnLoad saw a growable save, so the random first stage is not rolled. */
  private loadedGrowth = false;
  /** inst.treestate: TREESTATES.NORMAL in fn, then swapbuild's; the build the tree declares follows it. */
  private readonly _treestate = createSignal<MushtreeState>('normal');

  get stump(): boolean {
    return this.hasTag('stump');
  }
  get treestate(): MushtreeState {
    return this._treestate.value;
  }

  constructor(prefab: MushtreeId, world: MushtreeWorld, position: ReadonlyVector3) {
    super(prefab, new SpriteState({ name: 'idle_loop', billboard: true }));
    this.data = TREES[prefab];
    this.world = world;
    this.BindScheduler(world.scheduler);
    this.setPosition(position.x, 0, position.z);
    const { data } = this;
    addComponent(this, 'timer', Timer, world.scheduler, ['decay', 'acidvisualsupdate']);
    this.ListenForEvent('timerdone', (_inst, data) => {
      if (data.name === 'decay') {
        this.remove();
      } else if (data.name === 'acidvisualsupdate') {
        try_acid_art_update(this);
        this.components.timer.StartTimer('acidvisualsupdate', ACIDRAIN_MUSHTREE_UPDATE_TIME);
      }
    });
    // The swap_acidglob symbols are hidden by the art (HideSymbol); the display shows them from the networked
    // _smoke_number and _bloomed, and the client's MakeAcidSmokeForSymbol smokes follow them.
    const globs = { smokeNumber: readonlySignal(this._smoke_number), bloomed: readonlySignal(this._bloomed) };
    this.sprite.setAcidGlobs(globs);
    if (world.sprites) {
      MakeAcidSmokes(this, globs, world.sprites, world.scheduler);
    }
    const colour = 0.5 + Math.random() * 0.5;
    this.sprite.setColour([colour, colour, colour]);
    this.sprite.setFrameAt(Math.random());
    // AnimState:SetBuild(data.build), and swapbuild's SetBuild(data.bloom_build / data.build) with its treestate: the
    // declared build is the treestate's.
    this.onRemove(
      createRenderEffect(() => {
        this.sprite.setBuildArchive(data.buildArchives[this._treestate.get() === 'bloom' ? 1 : 0]);
      }),
    );
    // MakeObstaclePhysics adds `blocker`; the body itself is the definition's physics.
    for (const tag of [
      'blocker',
      'cavedweller',
      'mushtree',
      'plant',
      'shelter',
      'tree',
      ...(data.webbable ? ['webbable'] : []),
    ]) {
      this.addTag(tag);
    }
    this.light.set({
      colour: data.lightColour,
      radius: data.lightRadius * (TILE_SIZE / 4),
      intensity: 0.8,
      falloff: 0.5,
    });
    addComponent(this, 'workable', Workable);
    addComponent(this, 'lootdropper', LootDropper, (prefab, point) => {
      this.dropCatalogLoot([prefab], new THREE.Vector3(point.x, point.y, point.z));
      return undefined;
    });
    this.components.lootdropper.SetLoot(data.loot);
    this.watchSeason();
    this.bindBurn();
    const acidinfusible = addComponent(
      this,
      'acidinfusible',
      AcidInfusible,
      world.scheduler,
      world.getWatchWorldContent,
    );
    acidinfusible.SetFXLevel();
    acidinfusible.SetOnInfuseFn(OnAcidInfused);
    acidinfusible.SetOnUninfuseFn(OnAcidUninfused);
    if (data.growable) {
      this.createGrowable();
    }
    this.setupWork();
    // WatchWorldState("is"..season) and the constructor's in-season bloom; a `_stump` makes its stump in onSpawned, after its body.
    if (data.season && this.season?.value.season === data.season) {
      this.setTreeState('bloom', true);
    }

    this.OnSave = (_inst, saved) => onsave(this, saved);
    this.OnLoad = (_inst, saved) => onload(this, saved);
    this.onRemove(() => {
      this.stopSeason?.();
      this.stopSeason = undefined;
      this.burn?.dispose();
      this.components.growable?.dispose();
      this.components.workable?.dispose();
      this.light.set(null);
    });
  }

  private watchSeason(): void {
    const { data, world } = this;
    if (!data.season || !world.getWatchWorldContent) {
      return;
    }
    const cleanups: (() => void)[] = [];
    this.stopSeason = () =>
      cleanups
        .splice(0)
        .reverse()
        .forEach(stop => stop());
    // The transform's shared activity: a stump stops following the season, not its own ticking area.
    const area = this.transform.getTileActivity(world.tickingarea, stop => cleanups.push(stop));
    const season = (this.season = world.getWatchWorldContent(
      WorldContentKey.Season,
      stop => cleanups.push(stop),
      area ? { active: area } : undefined,
    ));
    let previous = season.value.season;
    cleanups.push(
      createEffect(() => {
        const current = season.get().season;
        if (current === previous) {
          return;
        }
        const left = previous;
        previous = current;
        if (current === data.season) {
          this.onIsInSeason(true);
        } else if (left === data.season) {
          this.onIsInSeason(false);
        }
      }),
    );
  }

  /** Source burnable replacement when a tree becomes a stump. */
  private bindBurn(): void {
    this.burn?.dispose();
    const spec: BurnSpec = this.stump
      ? { propagator: 'small', burnTime: 10, fxLevel: 2, onBurnt: () => this.stumpBurnt() }
      : { propagator: 'medium', burnTime: 30, fxLevel: 5, onBurnt: () => this.treeBurnt() };
    this.burn = new BurnableBinding(this, spec, this.world);
  }

  /** tree_burnt. */
  treeBurnt(): void {
    if (this.isRemoved) {
      return;
    }
    const position = this.position.clone();
    this.world.worldEvents.emit('spawnAsh', position);
    if (Math.random() < 0.5) {
      this.world.dropLoot([{ itemId: 'charcoal', count: 1 }], position);
    }
    const bloom = this.treestate === 'bloom';
    this.world.spawnPrefab(`${this.prefab}${bloom ? '_bloom' : ''}_burntfx` as const, position);
    this.remove();
  }

  /** stump_burnt. */
  stumpBurnt(): void {
    if (this.isRemoved) {
      return;
    }
    this.world.worldEvents.emit('spawnAsh', this.position.clone());
    this.remove();
  }

  private createGrowable(): void {
    const growable = addComponent(
      this,
      'growable',
      Growable,
      this.world.scheduler,
      STAGE_SCALE.map((scale, index) => ({
        time: () => MUSHTREE_GROWTH_TIME[index].base + (Math.random() * 2 - 1) * MUSHTREE_GROWTH_TIME[index].random,
        fn: () => this.setScale(scale),
        growfn: () => this.doGrow(NEXT_STAGE[index]),
      })),
    );
    growable.loopstages = true;
    growable.growonly = true;
  }

  /** A new tree's growable: a random stage, then growing. A saved one is loaded by SetPersistData. */
  startGrowth(): void {
    const growable = this.components.growable;
    if (this.loadedGrowth || this.isRemoved || !growable) {
      return;
    }
    growable.SetStage(Math.floor(Math.random() * 3) + 1);
    if (!this.stump) {
      growable.StartGrowing();
    }
  }

  markGrowthLoaded(): void {
    this.loadedGrowth = true;
  }

  private doGrow(toStage: 1 | 2 | 3): void {
    if (this.stump || this.isRemoved) {
      return;
    }
    this.sprite.playOnce(toStage === 1 ? 'shrink' : 'change', () => this.sprite.start('idle_loop'));
    PlaySound(
      toStage === 1
        ? 'dontstarve/cave/mushtree_tall_shrink'
        : toStage === 2
          ? 'dontstarve/cave/mushtree_tall_grow_1'
          : 'dontstarve/cave/mushtree_tall_grow_2',
      this.position,
    );
    // DoGrowNextStage is a game-time task, independently of whether the transition is drawn.
    this.growtask?.Cancel();
    this.growtask = this.DoTaskInTime(14 * FRAMES, () => {
      this.growtask = undefined;
      if (this.stump) {
        return;
      }
      const growable = this.components.growable!;
      growable.SetStage(growable.GetNextStage());
    });
  }

  private setupWork(): void {
    const { workable, lootdropper } = this.components;
    workable.SetWorkAction('CHOP');
    workable.SetWorkLeft(this.data.work);
    workable.SetOnWorkCallback((_inst, _worker, workleft) => {
      PlaySound('dontstarve/wilson/use_axe_mushroom', this.position);
      if (workleft > 0) {
        this.sprite.playOnce('chop', () => this.sprite.start('idle_loop'));
      }
    });
    workable.SetOnFinishCallback(() => {
      // DropLoot, makestump, the fall sound, then fall and idle_stump.
      // The host's catalog adapter continues to omit moon_cap, which has no ground prefab yet.
      const loot = lootdropper.GenerateLoot();
      this.dropCatalogLoot(loot, this.position);
      this.makeStump();
      PlaySound('dontstarve/forest/treefall', this.position);
      this.sprite.playOnce('fall', () => this.sprite.start('idle_stump'));
    });
  }

  private dropCatalogLoot(loot: readonly string[], position: ReadonlyVector3): void {
    const counts = new Map<string, number>();
    for (const itemId of loot) {
      if (Object.hasOwn(catalog.items, itemId)) {
        counts.set(itemId, (counts.get(itemId) ?? 0) + 1);
      }
    }
    this.world.dropLoot(
      [...counts].map(([itemId, count]) => ({ itemId, count })),
      position,
    );
  }

  /** makestump. */
  makeStump(decayRemaining?: number): void {
    if (this.stump || this.isRemoved) {
      return;
    }
    this.cancelChange();
    this.components.timer.StopTimer('acidvisualsupdate');
    this.growtask?.Cancel();
    this.growtask = undefined;
    this.stopSeason?.();
    this.stopSeason = undefined;
    RemovePhysicsColliders(this);
    this.addTag('stump');
    this.removeTag('shelter');
    this.bindBurn();
    this.components.growable?.StopGrowing();
    const { workable, timer } = this.components;
    workable.SetWorkAction('DIG');
    workable.SetOnWorkCallback(undefined);
    workable.SetOnFinishCallback(() => {
      this.components.lootdropper.SpawnLootPrefab('log');
      this.remove();
    });
    workable.SetWorkLeft(1);
    this.sprite.start('idle_stump');
    this.minimap.SetIcon('mushroom_tree_stump.png');
    this.light.set(null);
    if (!timer.TimerExists('decay')) {
      timer.StartTimer('decay', decayRemaining ?? DEAD_DECAY_TIME * (1 + (Math.random() - 0.5)));
    }
    acid_reset(this);
    removeComponent(this, 'acidinfusible');
  }

  private cancelChange(): void {
    this.changetask?.Cancel();
    this.changetask = undefined;
    this.pendingChange = undefined;
  }

  /** swapbuild: a stump keeps its treestate and build. */
  private swapBuild(state: MushtreeState): void {
    if (!this.stump && !this.isRemoved) {
      this._treestate.set(state);
      try_acid_art_update(this);
    }
  }

  /** bloom_tree / normal_tree(inst, instant). */
  setTreeState(state: MushtreeState, instant: boolean): void {
    this.cancelChange();
    if (instant) {
      this.swapBuild(state);
      return;
    }
    this.pendingChange = { state, phase: 'delay' };
    this.changetask = this.DoTaskInTime(Math.random() * 3 * SEG_TIME, () => this.changeDone());
  }

  private changeDone(): void {
    this.changetask = undefined;
    const pending = this.pendingChange;
    if (!pending || this.stump || this.isRemoved) {
      return;
    }
    if (pending.phase === 'delay') {
      this.sprite.playOnce('change', () => this.sprite.start('idle_loop'));
      PlaySound(
        pending.state === 'bloom' ? 'dontstarve/cave/mushtree_tall_grow_3' : 'dontstarve/cave/mushtree_tall_shrink',
        this.position,
      );
      this.pendingChange = { state: pending.state, phase: 'swap' };
      this.changetask = this.DoTaskInTime(14 * FRAMES, () => this.changeDone());
    } else {
      this.pendingChange = undefined;
      this.swapBuild(pending.state);
    }
  }

  private onIsInSeason(inSeason: boolean): void {
    if (!this.data.season || this.stump || this.isRemoved) {
      return;
    }
    const state = inSeason ? 'bloom' : 'normal';
    if (this.treestate !== state) {
      this.setTreeState(state, false);
    } else {
      this.cancelChange();
    }
  }

  get inSeason(): boolean {
    return this.season?.value.season === this.data.season;
  }
  get seasonal(): boolean {
    return this.data.season !== undefined;
  }
  get growable(): boolean {
    return this.data.growable;
  }
}

/** get_acid_perish_time: how long the tree has been acid covered, or how long its recovery still has. */
function get_acid_perish_time(inst: MushtreeInstance): number {
  if (inst._acid_reset_task) {
    return GetTaskRemaining(inst._acid_reset_task, inst.GetTime());
  }
  const last_acid_start_time = inst._last_acid_start_time ?? inst._acid_initialize_task?.NextTime();
  return last_acid_start_time === undefined ? 0 : inst.GetTime() - last_acid_start_time;
}

/**
 * try_acid_art_update: the acid phase as _smoke_number (one random glob in phase 1, all in phase 2) and the bloom as
 * _bloomed. Which symbols that shows is the display's; a changed look shakes an idle tree.
 */
function try_acid_art_update(inst: MushtreeInstance): void {
  const phase = inst.stump
    ? 0
    : Math.min(NUM_ACID_PHASES, Math.max(0, Math.ceil(get_acid_perish_time(inst) / ACIDRAIN_MUSHTREE_PHASE_TIME)));
  const smokeenablednum = inst._smoke_number.value;
  const phase_changed =
    (smokeenablednum === 0 && phase !== 0) ||
    (smokeenablednum === 4 && phase !== 2) ||
    (smokeenablednum > 0 && smokeenablednum < 4 && phase !== 1);
  inst._phase1_show ??= 1 + Math.floor(Math.random() * 3);
  if (phase_changed) {
    inst._smoke_number.set(phase === 0 ? 0 : phase === 2 ? 4 : inst._phase1_show);
  }
  const is_bloom = inst.treestate === 'bloom';
  const bloom_changed = inst._bloomed.value !== is_bloom;
  if (bloom_changed) {
    inst._bloomed.set(is_bloom);
  }
  if ((phase_changed || bloom_changed) && inst.sprite.sprite.value.clip.name === 'idle_loop') {
    inst.sprite.playOnce('chop', () => inst.sprite.start('idle_loop'));
  }
}

/** acid_initialize. Its periodicspawner density and spore times are not ported: the tree spawns no spores here. */
function acid_initialize(inst: MushtreeInstance): void {
  inst._acid_initialize_task = undefined;
  inst._acid_reset_task?.Cancel();
  inst._acid_reset_task = undefined;
  inst._last_acid_start_time = inst.GetTime();
  const { timer } = inst.components;
  if (!timer.TimerExists('acidvisualsupdate')) {
    timer.StartTimer('acidvisualsupdate', 0.5 + 4.5 * Math.random());
  }
}

/** OnAcidInfused. */
function OnAcidInfused(inst: AcidInfusibleInst): void {
  if (!(inst instanceof MushtreeInstance)) {
    return;
  }
  inst._acid_initialize_task = inst.DoTaskInTime(FRAMES * (1 + 19 * Math.random()), acid_initialize);
}

/** acid_reset: the globs clear and the tree stops tracking this acid rain. */
function acid_reset(inst: MushtreeInstance): void {
  inst._acid_reset_task = undefined;
  inst._acid_initialize_task?.Cancel();
  inst._acid_initialize_task = undefined;
  inst._last_acid_start_time = undefined;
  try_acid_art_update(inst);
  inst.components.timer.StopTimer('acidvisualsupdate');
}

/** OnAcidUninfused: recovery takes as long as the infusion lasted. */
function OnAcidUninfused(inst: AcidInfusibleInst): void {
  if (!(inst instanceof MushtreeInstance)) {
    return;
  }
  const acidrain_time_passed = inst.GetTime() - (inst._last_acid_start_time ?? 0);
  inst._acid_reset_task = inst.DoTaskInTime(acidrain_time_passed, acid_reset);
}

/** onsave: burnt, stump, treestate; the project's save keeps the stump's decay timer under `mushtree.decay`. */
function onsave(inst: MushtreeInstance, data: EntityPersistData): void {
  const decay = inst.components.timer.GetTimeLeft('decay');
  const acidvisualsupdate = inst.components.timer.GetTimeLeft('acidvisualsupdate');
  delete data.timer;
  const mushtree: MushtreeSaveState = {
    ...(inst.stump ? { stump: true } : {}),
    ...(inst.components.burnable?.IsBurning() ? { burnt: true } : {}),
    ...(inst.growable && !inst.stump ? { treestate: inst.treestate } : {}),
    ...(decay === undefined ? {} : { decay }),
    ...(acidvisualsupdate === undefined ? {} : { acidvisualsupdate }),
  };
  // time_since_acid_infusion and acidrecoveryremaining are not written: onload reads them from the tree's
  // data table, not the save, so the source never restores them.
  if (Object.keys(mushtree).length) {
    data.mushtree = mushtree;
  }
}

/** onload. */
function onload(inst: MushtreeInstance, data: MushtreeComponents): void {
  if (data.growable) {
    inst.markGrowthLoaded();
  }
  const state = data.mushtree;
  if (!state) {
    return;
  }
  // The timer component's OnLoad, before the prefab's.
  if (state.acidvisualsupdate !== undefined && !state.stump && !state.burnt) {
    inst.components.timer.StartTimer('acidvisualsupdate', state.acidvisualsupdate);
  }
  if (state.burnt) {
    if (state.stump) {
      inst.stumpBurnt();
    } else {
      inst.treeBurnt();
    }
  } else if (state.stump) {
    inst.makeStump(state.decay);
  } else if (inst.seasonal) {
    if (state.treestate === 'normal') {
      inst.setTreeState('normal', true);
      if (inst.inSeason) {
        inst.setTreeState('bloom', false);
      }
    } else if (state.treestate === 'bloom') {
      inst.setTreeState('bloom', true);
      if (!inst.inSeason) {
        inst.setTreeState('normal', false);
      }
    }
  }
}

/** makeburntfx: logical animover plus the source's game-time fallback, without waiting for downloaded art. */
class MushtreeBurntFxInstance extends PrefabInstance {
  private readonly animstate: AnimPlayback;

  constructor(
    prefab: MushtreeBurntFxId,
    data: TreeData,
    bloom: boolean,
    scheduler: GameTimeScheduler,
    position: ReadonlyVector3,
  ) {
    super(prefab, new SpriteState({ name: 'chop_burnt', billboard: true }));
    this.BindScheduler(scheduler);
    this.setPosition(position.x, 0, position.z);
    this.persists = false;
    this.addTag('FX');
    this.sprite.setBuildArchive(data.buildArchives[bloom ? 1 : 0]);
    const clip = animationTiming(data.animationArchive, 'chop_burnt'),
      duration = clip.frames / clip.frameRate;
    this.animstate = new AnimPlayback(scheduler, new Map([['chop_burnt', duration]]), event => {
      if (event === 'animover') {
        this.remove();
      }
    });
    this.onRemove(() => this.animstate.dispose());
    this.AnimState.BindPlayback(this.animstate);
    this.AnimState.PlayAnimation('chop_burnt');
    this.DoTaskInTime(duration + FRAMES, inst => inst.remove());
    PlaySound('dontstarve/forest/treeCrumble', this.position);
  }
}

const assetsOf = (data: TreeData) => ({
  animationArchive: data.animationArchive,
  buildArchives: data.buildArchives,
  bank: data.bank,
  hiddenSymbols: HIDDEN_SYMBOLS,
});
const ASSET_OPTIONS = { colour: [1, 1, 1], instancedAnimations: ['idle_loop'], staticBillboard: true } as const;

/** The Prefabs mushtree.lua and mushtree_moon.lua return: each tree, its `_stump`, and both burnt fx. */
export function mushtreePrefabs(
  world: MushtreeWorld,
): Readonly<Record<MushtreeSpawnId | MushtreeBurntFxId, PrefabEntityDefinition<PrefabInstance>>> {
  const prefabs: Partial<Record<MushtreeSpawnId | MushtreeBurntFxId, PrefabEntityDefinition<PrefabInstance>>> = {};
  for (const id of MUSHTREE_IDS) {
    const data = TREES[id];
    const tree = (stump: boolean): PrefabEntityDefinition<MushtreeInstance> => ({
      fn: position => new MushtreeInstance(id, world, position),
      assets: assetsOf(data),
      assetOptions: ASSET_OPTIONS,
      physics: { make: MakeObstaclePhysics, radius: 0.25 },
      minimapIcon: data.icon,
      onSpawned: inst => {
        if (inst.isRemoved) {
          return;
        }
        inst.startGrowth();
        if (stump) {
          inst.makeStump();
        }
        inst.CanMouseThrough = CanMouseThroughWithoutActions;
      },
    });
    prefabs[id] = tree(false);
    prefabs[`${id}_stump`] = tree(true);
    for (const bloom of data.buildArchives.length > 1 ? [false, true] : [false]) {
      const fx = `${id}${bloom ? '_bloom' : ''}_burntfx` as const;
      prefabs[fx] = {
        fn: position => new MushtreeBurntFxInstance(fx, data, bloom, world.scheduler, position),
        assets: assetsOf(data),
        assetOptions: ASSET_OPTIONS,
        targetable: false,
      };
    }
  }
  return prefabs as Record<MushtreeSpawnId | MushtreeBurntFxId, PrefabEntityDefinition<PrefabInstance>>;
}

export const mushtreeRegistration = {
  create: mushtreePrefabs,
  families: { mushtrees: definePrefabIds(MUSHTREE_IDS, MUSHTREE_SPAWN_IDS) },
};
