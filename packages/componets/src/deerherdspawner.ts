import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { createEffect, createMemo, untrack, type ReadonlySignal, type WorldSeason } from '@dontstarve-web/signals';
import type { Vector3 } from 'three';
import { FindWalkableOffset } from '../../behaviours/src/simutil';
import type { BrainWorld } from '../../behaviours/src/types';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { GetRandomWithVariance } from '../../prefab/src/util';
import type { DeerHerding } from './deerherding';
import { ComponentTimer } from './timer';

/** TheWorld as deerherdspawner.lua reaches it. */
export interface DeerHerdSpawnerWorld extends Pick<BrainWorld, 'isAboveGroundAtPoint'> {
  /** TheWorld.components.deerherding. */
  readonly deerherding: DeerHerding;
  /** TheWorld.state's season, for isautumn and iswinter. */
  readonly season: ReadonlySignal<{ readonly season: WorldSeason }>;
  /** TheWorld.state.cycles. */
  cycles(): number;
  /** simutil.lua IsAnyPlayerInRange(x, y, z, range). */
  IsAnyPlayerInRange(position: Vector3, range: number): boolean;
  /** SpawnPrefab(prefab), then Transform:SetPosition. */
  SpawnPrefab(prefab: string, position: Vector3): PrefabInstance | undefined;
}

/** deerherdspawner.lua OnSave: seconds left, the day of the last summoning, and the members' saved entity IDs. */
export interface DeerHerdSpawnerSave {
  _timetospawn?: number;
  _prevherdsummonday: number;
  _timetomigrate?: number;
  _activedeer?: string[];
}

// Lua 17-23
const HERD_SPAWN_DIST = dstUnitsToWorld(35);
const HERD_SPAWN_RADIUS = dstUnitsToWorld(4);
const HERD_SPAWN_SIZE = 5;
const HERD_SPAWN_SIZE_VARIANCE = 1;
const HERD_OVERPOPULATION_SIZE = HERD_SPAWN_SIZE + HERD_SPAWN_SIZE_VARIANCE + 1;
/** TUNING.TOTAL_DAY_TIME. */
const TOTAL_DAY_TIME = 480;
/** seasons.lua is not ported: TheWorld.state.autumnlength is TUNING.AUTUMN_LENGTH, the default world's. */
const AUTUMN_LENGTH = 20;
const TWOPI = Math.PI * 2;

/**
 * components/deerherdspawner.lua, TheWorld's (forest.lua 651): it summons the herd in autumn and sends it away in winter.
 * The two countdowns its OnUpdate runs are game-time timers; as there, the migration waits while a summoning is due.
 *
 * Not ported: the deerspawningground prefab with ms_registerdeerspawningground and FindHerdSpawningGroundPt (Lua 58-82,
 * 120-129), so without a herd a summoning finds no place; its retry (Lua 162-165), which needs
 * TheWorld.state.remainingdaysinseason; GetDebugString and DebugSummonHerd (Lua 303-322).
 */
export class DeerHerdSpawner {
  private readonly world: DeerHerdSpawnerWorld;
  /** _activedeer: whether each member runs with the herd, as deerherding.lua last found it. */
  private readonly _activedeer = new Map<PrefabInstance, boolean>();
  private readonly listening = new Map<PrefabInstance, () => void>();
  private readonly _timetospawn = new ComponentTimer(() => {
    this.SummonHerd();
    this.resumeMigration();
  });
  private readonly _timetomigrate = new ComponentTimer(() => this.MigrateHerd());
  /** Lua 38: very negative, so it triggers in the first autumn, even if it is the starting season. */
  private _prevherdsummonday = -200;
  private readonly stopWatching: () => void;

  constructor(world: DeerHerdSpawnerWorld) {
    this.world = world;
    // Lua 328-329: self:WatchWorldState("isautumn", QueueSummonHerd) and ("iswinter", QueueHerdMigration)
    const stops = [
      this.WatchWorldState('autumn', () => this.QueueSummonHerd()),
      this.WatchWorldState('winter', () => this.QueueHerdMigration()),
    ];
    this.stopWatching = () => stops.forEach(stop => stop());
  }

  /** The countdowns, which the save keeps as seconds left. */
  get timetospawn() {
    return this._timetospawn.snapshot;
  }
  get timetomigrate() {
    return this._timetomigrate.snapshot;
  }

  /** WatchWorldState("is<season>", fn): fn runs when the season starts or ends, not at once. */
  private WatchWorldState(season: WorldSeason, fn: () => void): () => void {
    const isseason = createMemo(() => this.world.season.get().season === season);
    let previous = isseason.value;
    const stop = createEffect(() => {
      const current = isseason.get();
      if (current !== previous) {
        previous = current;
        untrack(fn);
      }
    });
    return () => {
      stop();
      isseason.dispose();
    };
  }

  // Lua 45-49
  private RemoveDeer(deer: PrefabInstance): void {
    this._activedeer.delete(deer);
    this.listening.get(deer)?.();
    this.listening.delete(deer);
    // Lua 232-233: a migration without deer is dropped, once no summoning is due.
    if (this._activedeer.size === 0 && this._timetospawn.remainingSeconds === undefined) {
      this._timetomigrate.stop();
    }
  }

  // Lua 51-56
  private AddDeer(deer: PrefabInstance): void {
    this._activedeer.set(deer, true);

    this.listening.get(deer)?.();
    const stops = [
      deer.ListenForEvent('onremove', () => this.RemoveDeer(deer)),
      deer.ListenForEvent('death', () => this.RemoveDeer(deer)),
    ];
    this.listening.set(deer, () => stops.forEach(stop => stop()));
  }

  // Lua 87-118
  private FindExistingHerd(): [numexistingdeer: number, spawnpt: Vector3 | undefined] {
    let numexistingdeer = 0;
    let existingherd = false;
    for (const v of this._activedeer.values()) {
      numexistingdeer = numexistingdeer + 1;
      existingherd = existingherd || v;
    }

    let spawnpt: Vector3 | undefined;
    if (existingherd) {
      spawnpt = this.world.deerherding.herdlocation.clone();

      const notnearplayers = (pt: { x: number; y: number; z: number }): boolean =>
        !this.world.IsAnyPlayerInRange(spawnpt!.clone().set(pt.x, pt.y, pt.z), HERD_SPAWN_DIST);

      // if there are no players near the existing herd, then spawn among them
      // otherwise, look for a location around the heard that is offscreen. They should spawn close enough to run up to the herd and join it.
      if (!notnearplayers(spawnpt)) {
        // Lua 107-110: a second search ignores walls; FindWalkableOffset has no line of sight against them.
        const result_offset = FindWalkableOffset(
          this.world,
          spawnpt,
          Math.random() * TWOPI,
          HERD_SPAWN_DIST,
          8,
          notnearplayers,
        )?.offset;
        if (result_offset !== undefined) {
          const { x, y, z } = result_offset;
          spawnpt = spawnpt.clone().set(spawnpt.x + x, spawnpt.y + y, spawnpt.z + z);
        }
      }
    }

    return [numexistingdeer, spawnpt];
  }

  // Lua 131-166
  private SummonHerd(): void {
    const [existingsize, spawnpt] = this.FindExistingHerd();
    if (existingsize >= HERD_OVERPOPULATION_SIZE) {
      return;
    }

    // Not ported (Lua 137-139): spawnpt = FindHerdSpawningGroundPt() without a herd.

    if (spawnpt !== undefined) {
      const herd_target_size = GetRandomWithVariance(HERD_SPAWN_SIZE, HERD_SPAWN_SIZE_VARIANCE);
      let num_spawned = 0;
      let i = 0;
      while (num_spawned < herd_target_size && i < herd_target_size + 7) {
        i = i + 1;
        const offset = FindWalkableOffset(this.world, spawnpt, Math.random() * TWOPI, HERD_SPAWN_RADIUS, 10)?.offset;
        if (offset !== undefined) {
          const deerpos = spawnpt.clone().set(spawnpt.x + offset.x, spawnpt.y + offset.y, spawnpt.z + offset.z);
          this.SpawnDeer(deerpos, spawnpt);
          num_spawned = num_spawned + 1;
        }
      }

      if (num_spawned > 0) {
        this.world.deerherding.Init(spawnpt, this);
      }
    }
  }

  // Lua 168-179
  private QueueSummonHerd(): void {
    const cycles = this.world.cycles();
    if (this.world.season.value.season === 'autumn' && cycles - this._prevherdsummonday > AUTUMN_LENGTH) {
      this._prevherdsummonday = cycles;

      const spawndelay = AUTUMN_LENGTH * TOTAL_DAY_TIME * (cycles <= 0 ? 0.5 : 0.2);
      const spawnrandom = 0.33 * spawndelay;

      this._timetomigrate.pause();
      this._timetospawn.start(GetRandomWithVariance(spawndelay, spawnrandom));
    }
  }

  // Lua 181-196
  private QueueHerdMigration(): void {
    if (this.world.season.value.season === 'winter' && this._activedeer.size > 0) {
      const spawndelay = 0.75 * AUTUMN_LENGTH * TOTAL_DAY_TIME;
      const spawnrandom = 0.1 * AUTUMN_LENGTH * TOTAL_DAY_TIME;

      this.startMigration(GetRandomWithVariance(spawndelay, spawnrandom));

      // Trigger antler growing
      for (const k of this._activedeer.keys()) {
        if (k.isValid()) {
          k.PushEvent('queuegrowantler');
        }
      }
    }
  }

  /** Lua 224-244: OnUpdate only counts the migration down while no summoning is due. */
  private startMigration(seconds: number): void {
    if (this._timetospawn.remainingSeconds === undefined) {
      this._timetomigrate.start(seconds);
    } else {
      this._timetomigrate.restorePaused(seconds);
    }
  }
  private resumeMigration(): void {
    const seconds = this._timetomigrate.remainingSeconds;
    if (seconds !== undefined) {
      if (this._activedeer.size === 0) {
        this._timetomigrate.stop();
      } else {
        this._timetomigrate.start(seconds);
      }
    }
  }

  // Lua 198-204. Members may leave as they hear it.
  private MigrateHerd(): void {
    for (const k of [...this._activedeer.keys()]) {
      if (k.isValid()) {
        k.PushEvent('deerherdmigration');
      }
    }
  }

  /** Lua 210-212. */
  GetDeer(): Map<PrefabInstance, boolean> {
    return this._activedeer;
  }

  /** Lua 214-222. */
  SpawnDeer(pos: Vector3, center: Vector3): void {
    const deer = this.world.SpawnPrefab('deer', pos);
    if (deer) {
      deer.setRotation(Math.floor(Math.random() * 360));
      deer.components.knownlocations!.RememberLocation('herdoffset', pos.clone().sub(center));
      this.AddDeer(deer);
    }
  }

  /** Lua 252-271. */
  OnSave(): DeerHerdSpawnerSave {
    const _timetospawn = this._timetospawn.remainingSeconds;
    const _timetomigrate = this._timetomigrate.remainingSeconds;
    const _activedeer = [...this._activedeer.keys()].filter(k => k.isValid()).map(k => String(k.entityId));
    return {
      ...(_timetospawn === undefined ? {} : { _timetospawn }),
      _prevherdsummonday: this._prevherdsummonday,
      ...(_timetomigrate === undefined ? {} : { _timetomigrate }),
      ...(_activedeer.length === 0 ? {} : { _activedeer }),
    };
  }

  /** Lua 273-282. Not ported (Lua 276-278): the _lastherdsummonday of old saves. */
  OnLoad(data: DeerHerdSpawnerSave | undefined): void {
    if (data !== undefined) {
      this._prevherdsummonday = data._prevherdsummonday;
      if (data._timetospawn !== undefined) {
        this._timetospawn.start(Math.max(0, data._timetospawn));
      }
      if (data._timetomigrate !== undefined) {
        this.startMigration(Math.max(0, data._timetomigrate));
      }
    }
  }

  /** Lua 284-297. */
  LoadPostPass(newents: (id: string) => PrefabInstance | undefined, data: DeerHerdSpawnerSave | undefined): void {
    for (const id of data?._activedeer ?? []) {
      const deer = newents(id);
      if (deer !== undefined) {
        this.AddDeer(deer);
      }
    }
  }

  /** Lua 331-339. */
  OnPostInit(): void {
    if (this._prevherdsummonday < 0 && this.world.cycles() === 0 && this.world.season.value.season === 'winter') {
      this._prevherdsummonday = this.world.cycles();
      this.SummonHerd();
      this.QueueHerdMigration();
    } else {
      this.QueueSummonHerd();
    }
  }

  dispose(): void {
    this.stopWatching();
    this._timetospawn.stop();
    this._timetomigrate.stop();
    for (const stop of this.listening.values()) {
      stop();
    }
    this.listening.clear();
  }
}
