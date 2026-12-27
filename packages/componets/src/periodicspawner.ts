import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { ComponentTimer } from './timer';
import type { Vector3 } from 'three';

export interface PeriodicSpawnerInst {
  getPosition(): Vector3;
  /** EntityScript:IsAsleep, for a spawner that only spawns offscreen. */
  IsAsleep?(): boolean;
}

/** TheSim:FindEntities for the configured prefab: the host resolves it and excludes INLIMBO entities. */
export type FindPrefabPositions = () => Iterable<ReadonlyVector3>;

/** What the host's spawn reports: whether it spawned, the retry delay, and the entity it made for `onspawn`. */
export interface PeriodicSpawnResult<Ent> {
  spawned: boolean;
  retrySeconds?: number;
  ent?: Ent;
}

/**
 * periodicspawner.lua's scheduled spawn/retry and persistence; the host spawns `prefab` (SpawnPrefab and
 * Transform:SetPosition, Lua 182-186) and supplies the map validation. The flotsamgenerator branch (Lua 177-181) and
 * SetGetSpawnPointFn are not ported.
 */
export class PeriodicSpawner<Ent = unknown> {
  private readonly timer: ComponentTimer;
  private readonly random: () => number;
  private readonly trySpawn: (prefab: string | undefined) => PeriodicSpawnResult<Ent>;
  basetime = 40;
  randtime = 60;
  /** self.prefab: what the host's spawn makes. */
  prefab?: string;
  /** self.onspawn(inst, ent), called after a spawn. */
  onspawn?: (inst: PeriodicSpawnerInst, ent: Ent | undefined) => void;
  private disposed = false;
  private range?: number;
  private density?: number;
  private spacing?: number;
  private spawnoffscreen = false;
  private spawntest?: () => boolean;
  private readonly inst: PeriodicSpawnerInst;
  private readonly findPrefabPositions?: FindPrefabPositions;

  constructor(
    inst: PeriodicSpawnerInst,
    trySpawn: PeriodicSpawner<Ent>['trySpawn'],
    random = Math.random,
    findPrefabPositions?: FindPrefabPositions,
  ) {
    this.inst = inst;
    this.trySpawn = trySpawn;
    this.random = random;
    this.findPrefabPositions = findPrefabPositions;
    this.timer = new ComponentTimer(() => this.DoSpawn());
  }

  get timerState() {
    return this.timer.snapshot;
  }
  get remainingSeconds(): number | undefined {
    return this.timer.remainingSeconds;
  }

  SetRandomTimes(basetime: number, variance: number, noReset = false): void {
    this.basetime = basetime;
    this.randtime = variance;
    if (!noReset && this.timer.snapshot.value.status === 'scheduled') {
      this.Start();
    }
  }
  Start(timeoverride?: number): void {
    if (!this.disposed) {
      this.timer.start(timeoverride ?? this.basetime + this.random() * this.randtime);
    }
  }
  Stop(): void {
    this.timer.stop();
  }
  SetDensityInRange(range: number, density: number): void {
    this.range = range;
    this.density = density;
  }
  SetMinimumSpacing(spacing: number): void {
    this.spacing = spacing;
  }
  SetOnlySpawnOffscreen(offscreen: boolean): void {
    this.spawnoffscreen = offscreen;
  }
  SetOnSpawnFn(fn: PeriodicSpawner<Ent>['onspawn']): void {
    this.onspawn = fn;
  }
  SetSpawnTestFn(fn: (() => boolean) | undefined): void {
    this.spawntest = fn;
  }
  TrySpawn(): PeriodicSpawnResult<Ent> {
    if (
      this.disposed ||
      (this.spawnoffscreen && this.inst.IsAsleep?.() !== true) ||
      (this.spawntest !== undefined && !this.spawntest())
    ) {
      return { spawned: false, retrySeconds: this.basetime * 0.25 };
    }
    if (this.findPrefabPositions && (this.range !== undefined || this.spacing !== undefined)) {
      const density = this.density ?? 0;
      if (density <= 0) {
        return { spawned: false };
      }
      const origin = this.inst.getPosition(),
        radius = this.range ?? this.spacing!;
      let count = 0;
      for (const point of this.findPrefabPositions()) {
        const distanceSquared = point.distanceToSquared(origin);
        if (distanceSquared > radius ** 2) {
          continue;
        }
        // TrySpawn checks the default spawn point (the inst's foot), before beefalo's OnSpawn
        // moves the new manure behind it. A density failure uses the normal randomized retry.
        if (
          this.range === undefined ||
          (this.spacing !== undefined && (this.spacing >= this.range || distanceSquared < this.spacing ** 2))
        ) {
          return { spawned: false };
        }
        if (++count >= density) {
          return { spawned: false };
        }
      }
    }
    const result = this.trySpawn(this.prefab);
    if (result.spawned && this.onspawn !== undefined) {
      this.onspawn(this.inst, result.ent);
    }
    return result;
  }
  DoSpawn(): void {
    if (this.disposed) {
      return;
    }
    this.Start(this.TrySpawn().retrySeconds);
  }
  OnSave(): { time: number } | undefined {
    const time = this.timer.remainingSeconds;
    return time !== undefined && time > 0 ? { time: Math.floor(time) } : undefined;
  }
  OnLoad(data?: { time?: number }): void {
    if (data?.time !== undefined) {
      this.Start(data.time);
    }
  }
  dispose(): void {
    this.disposed = true;
    this.Stop();
  }
}
