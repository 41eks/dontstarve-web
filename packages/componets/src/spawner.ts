import { ComponentTimer } from './timer';
import type { GameTimeScheduler } from './gameTimeScheduler';

/** spawner.lua's single persistent child: occupancy differs from ownership. */
export interface SpawnerChild {
  ListenForEvent(name: string, fn: () => void): () => void;
  setHome(home: unknown): void;
  enterHome(): void;
  leaveHome(): void;
  /** EntityScript:GetSaveRecord, which OnSave writes for the child inside. */
  GetSaveRecord(): unknown;
  /** child.GUID, which OnSave writes for a living child outside and LoadPostPass finds in newents. */
  readonly id: string;
  readonly components: { readonly health?: { IsDead(): boolean } };
}

/** The record a child's GetSaveRecord writes, which SpawnSaveRecord reads back. */
export type SpawnerChildRecord<T extends SpawnerChild> = ReturnType<T['GetSaveRecord']>;

/** spawner.lua OnSave: the child inside's save record, a living child outside's GUID, or the pending spawn's delay. */
export interface SpawnerSave<Record = unknown> {
  child?: Record;
  childid?: string;
  startdelay?: number;
}

/** What loading a spawner needs from its owner's world. */
export interface SpawnerLoad<T extends SpawnerChild> {
  /** SpawnSaveRecord of the child inside. */
  SpawnSaveRecord(record: SpawnerChildRecord<T>): T | undefined;
  /** LoadPostPass's newents[childid].entity, when it is this spawner's kind of child. */
  childOf(entity: unknown): T | undefined;
}
export class Spawner<T extends SpawnerChild> {
  child?: T;
  private occupied = false;
  private queued = false;
  private retry = 0;
  private readonly task: ComponentTimer;
  readonly timer;
  private readonly stops: (() => void)[] = [];
  onoccupied?: () => void;
  onvacate?: (child: T) => void;
  private readonly inst: unknown;
  /** SpawnPrefab(self.childname): undefined, as Lua's nil, when the child prefab cannot be spawned. */
  private readonly spawn: () => T | undefined;
  private delay: number;
  /** Configure's childname, which a prefab's own spawn code reads (rabbithouse.lua oninit). */
  childname?: string;
  private readonly load?: SpawnerLoad<T>;
  constructor(
    inst: unknown,
    scheduler: GameTimeScheduler,
    spawn: () => T | undefined,
    delay: number,
    load?: SpawnerLoad<T>,
  ) {
    this.inst = inst;
    this.spawn = spawn;
    this.delay = delay;
    this.load = load;
    this.task = new ComponentTimer(scheduler, () => this.ReleaseChild());
    this.timer = this.task.snapshot;
  }
  /** Configure(childname, delay, startdelay): the child prefab and respawn delay, then the first spawn's delay. */
  Configure(childname: string, delay: number, startdelay = 0): void {
    this.childname = childname;
    this.delay = delay;
    this.SpawnWithDelay(startdelay);
  }
  SpawnWithDelay(delay: number): void {
    this.task.start(Math.max(0, delay));
  }
  IsSpawnPending(): boolean {
    return this.timer.value.status === 'scheduled';
  }
  CancelSpawning(): void {
    this.task.stop();
  }
  SetQueueSpawning(queued: boolean, retry = 0): void {
    this.queued = queued;
    this.retry = retry;
  }
  IsOccupied(): boolean {
    return this.child !== undefined && this.occupied;
  }
  TakeOwnership(child: T): void {
    if (this.child !== child) {
      this.stops.splice(0).forEach(stop => stop());
      this.child = child;
      for (const event of ['ontrapped', 'death', 'detachchild', 'onremove']) {
        this.stops.push(child.ListenForEvent(event, () => this.OnChildKilled(child)));
      }
    }
    child.setHome(this.inst);
  }
  GoHome(child: T): boolean {
    if (this.child !== child || this.occupied) {
      return false;
    }
    this.occupied = true;
    child.enterHome();
    this.onoccupied?.();
    return true;
  }
  ReleaseChild(): boolean {
    this.CancelSpawning();
    if (!this.child) {
      const child = this.spawn();
      if (child) {
        this.TakeOwnership(child);
        if (this.GoHome(child)) {
          this.CancelSpawning();
        }
      }
    }
    if (!this.IsOccupied()) {
      return false;
    }
    if (this.queued) {
      this.SpawnWithDelay(this.retry);
      return false;
    }
    this.occupied = false;
    this.TakeOwnership(this.child!);
    this.child!.leaveHome();
    this.onvacate?.(this.child!);
    return true;
  }
  private OnChildKilled(child: T): void {
    if (this.child !== child) {
      return;
    }
    this.stops.splice(0).forEach(stop => stop());
    this.child = undefined;
    this.occupied = false;
    this.SpawnWithDelay(this.delay);
  }
  get remainingSeconds(): number | undefined {
    return this.task.remainingSeconds;
  }
  /**
   * Spawner:OnSave: the child inside, else a living child outside by GUID, else the pending spawn's delay. The external
   * world-settings timer is not ported, so the delay is always this timer's.
   */
  OnSave(): SpawnerSave<SpawnerChildRecord<T>> {
    const child = this.child;
    if (child !== undefined && this.IsOccupied()) {
      return { child: child.GetSaveRecord() as SpawnerChildRecord<T> };
    }
    if (child !== undefined && !child.components.health?.IsDead()) {
      return { childid: child.id };
    }
    const startdelay = this.task.remainingSeconds;
    return startdelay === undefined ? {} : { startdelay };
  }
  /** Spawner:OnLoad: SpawnSaveRecord of the child inside, which goes home, or the saved delay. */
  OnLoad(data: SpawnerSave<SpawnerChildRecord<T>>): void {
    this.CancelSpawning();
    if (data.child !== undefined) {
      const child = this.load?.SpawnSaveRecord(data.child);
      if (child !== undefined) {
        this.TakeOwnership(child);
        this.GoHome(child);
      }
    }
    if (data.startdelay !== undefined) {
      this.SpawnWithDelay(data.startdelay);
    }
  }
  /** Spawner:LoadPostPass: the child outside, found by its GUID among the entities this load restored. */
  LoadPostPass(newents: (id: string) => unknown, saved: SpawnerSave<SpawnerChildRecord<T>>): void {
    if (saved.childid !== undefined) {
      const child = this.load?.childOf(newents(saved.childid));
      if (child !== undefined) {
        this.TakeOwnership(child);
      }
    }
  }
  dispose(): void {
    this.CancelSpawning();
    this.stops.splice(0).forEach(stop => stop());
  }
}
