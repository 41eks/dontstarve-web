import { ComponentTimer } from './timer';
import type { GameTimeScheduler } from './gameTimeScheduler';
import type { WorldSettingsTimer, WorldSettingsTimerSave } from './worldsettingstimer';

export const CHILD_SPAWN_TIMER = 'ChildSpawner_SpawnPeriod';
export const CHILD_REGEN_TIMER = 'ChildSpawner_RegenPeriod';
export type ChildSpawnerTimerName = typeof CHILD_SPAWN_TIMER | typeof CHILD_REGEN_TIMER;

export interface ChildSpawnerTarget {
  readonly components: {
    health?: { readonly invincible?: boolean; IsInvincible?(): boolean };
  };
}

interface ReleaseOptions<Child> {
  valid(): boolean;
  nearbyPlayers(radius: number): number;
  spawn(prefab: string, target?: ChildSpawnerTarget): Child | undefined;
  resolve(child: unknown): Child | undefined;
}

/** worldsettingsutil.lua WorldSettings_ChildSpawner_PreLoad. */
export function ChildSpawnerPreLoad(
  child: ChildSpawnerSave | undefined,
  spawnPeriod: number,
  regenPeriod: number,
): WorldSettingsTimerSave<ChildSpawnerTimerName> | undefined {
  if (child?.timetonextspawn === undefined || child.timetonextregen === undefined) {
    return;
  }
  return {
    timers: {
      [CHILD_SPAWN_TIMER]: {
        timeleft: Math.min(child.timetonextspawn, spawnPeriod) / spawnPeriod,
        paused: child.spawning ?? false,
        initial_time: 0,
      },
      [CHILD_REGEN_TIMER]: {
        timeleft: Math.min(child.timetonextregen, regenPeriod) / regenPeriod,
        paused: child.regening ?? false,
        initial_time: 0,
      },
    },
  };
}

export interface ChildSpawnerChild<Home> {
  readonly id: string;
  setHome(home?: Home): void;
  ListenForEvent(name: string, fn: () => void): () => void;
  remove(): void;
}
export interface ChildSpawnerSave {
  childreninside: number;
  childrenoutside: string[];
  emergencychildrenoutside?: string[];
  spawning?: boolean;
  regening?: boolean;
  queued_spawn?: boolean;
  timetonextspawn?: number;
  timetonextregen?: number;
  emergencychildreninside?: number;
}

/** childspawner.lua's normal children branch. Ownership is separate from the inside population. */
export class ChildSpawner<Home, Child extends ChildSpawnerChild<Home>> {
  readonly childrenoutside = new Set<Child>();
  childreninside = 1;
  maxchildren = 1;
  /** childspawner.childname: the prefab SpawnChild makes. Here children come from ConfigureSpawning's function. */
  childname?: string;
  /** childspawner.lua SetRareChild: the rare child prefab and the chance of choosing it. */
  rarechild?: string;
  rarechildchance = 0.1;
  /** The emergency children's settings and inside count. */
  emergencychildname?: string;
  emergencychildrenperplayer = 1;
  /** childspawner.lua allowboats: whether a child may leave onto a boat; the spawn branch is not ported. */
  allowboats = false;
  canemergencyspawn = true;
  maxemergencychildren = 0;
  emergencychildreninside = 0;
  emergencydetectionradius = 10;
  onchildkilled?: (child: Child) => void;
  ongohome?: (child: Child) => void;
  private externalTimers?: WorldSettingsTimer<ChildSpawnerTimerName>;
  private releaseOptions?: ReleaseOptions<Child>;
  private readonly emergencyOutside = new Set<Child>();
  private readonly listeners = new Map<Child, (() => void)[]>();
  private readonly regen: ComponentTimer;
  readonly timer;
  private readonly spawnTick: ComponentTimer;
  private readonly queuedSpawn: ComponentTimer;
  readonly spawnTimer;
  private nextRegen = 0;
  private nextSpawn = 0;
  private spawnPeriod = 20;
  private spawnVariance = 2;
  private regenPeriod = 20;
  private regenVariance = 2;
  private tickPeriod = 0;
  private spawning = false;
  private queued = false;
  private regening = true;
  private awake = true;
  private spawnChild?: () => Child | undefined;
  private readonly home: Home;
  private readonly random: () => number;
  constructor(home: Home, scheduler: GameTimeScheduler, saved?: ChildSpawnerSave, random = Math.random) {
    this.home = home;
    this.random = random;
    this.childreninside = saved?.childreninside ?? 1;
    this.spawning = saved?.spawning ?? false;
    this.queued = saved?.queued_spawn ?? false;
    this.regening = saved?.regening ?? true;
    this.nextSpawn = saved?.timetonextspawn ?? 0;
    this.nextRegen = saved?.timetonextregen ?? 0;
    this.regen = new ComponentTimer(scheduler, () => {
      this.childreninside = Math.min(this.maxchildren, this.childreninside + 1);
      this.nextRegen = this.GetTimeToNextRegen();
      this.startRegen();
    });
    this.timer = this.regen.snapshot;
    this.spawnTick = new ComponentTimer(scheduler, () => {
      if (!this.spawning || this.queued || !this.spawnChild || this.childreninside === 0) {
        return;
      }
      this.nextSpawn -= this.tickPeriod;
      if (this.nextSpawn < 0) {
        this.nextSpawn = this.spawnPeriod + (this.random() * 2 - 1) * this.spawnVariance;
        if (this.awake) {
          this.SpawnChild();
        } else {
          this.QueueSpawnChild();
        }
      }
      if (this.spawning && !this.queued && this.childreninside > 0) {
        this.spawnTick.start(this.tickPeriod);
      }
    });
    this.queuedSpawn = new ComponentTimer(scheduler, () => {
      if (!this.awake || !this.queued) {
        return;
      }
      this.queued = false;
      if (this.spawning) {
        this.SpawnChild();
      }
      this.startSpawnUpdate();
    });
    this.spawnTimer = this.spawnTick.snapshot;
    if (!saved?.childrenoutside.length) {
      this.startRegen();
    }
  }
  get numchildrenoutside(): number {
    return this.childrenoutside.size;
  }
  GetTimeToNextSpawn(): number {
    return this.spawnPeriod + (this.random() * 2 - 1) * this.spawnVariance;
  }
  GetTimeToNextRegen(): number {
    return this.regenPeriod + (this.random() * 2 - 1) * this.regenVariance;
  }
  /** ChildSpawner:SetSpawnPeriod. */
  SetSpawnPeriod(period: number, variance = period * 0.1): void {
    this.spawnPeriod = period;
    this.spawnVariance = variance;
    this.nextSpawn = this.GetTimeToNextSpawn();
  }
  /** ChildSpawner:SetRegenPeriod. */
  SetRegenPeriod(period: number, variance = period * 0.1): void {
    this.regenPeriod = period;
    this.regenVariance = variance;
    this.nextRegen = this.GetTimeToNextRegen();
  }
  /** childspawner.lua ChildSpawner:SetRareChild, scaffolded from components/childspawner.lua:143. */
  SetRareChild(childname: string, chance: number): void {
    this.rarechild = childname;
    this.rarechildchance = chance;
  }
  /** ChildSpawner:SetMaxChildren: every child not outside is inside, so a full spawner stops regenerating. */
  SetMaxChildren(max: number): void {
    this.childreninside = Math.max(0, max - this.numchildrenoutside);
    this.maxchildren = max;
    if (this.childreninside + this.numchildrenoutside >= max) {
      this.regen.stop();
    }
    this.startRegen();
    this.startSpawnUpdate();
  }
  /** ChildSpawner:SetMaxEmergencyChildren, with no emergency children outside. */
  SetMaxEmergencyChildren(max: number): void {
    this.emergencychildreninside = Math.max(0, max - this.emergencyOutside.size);
    this.maxemergencychildren = max;
  }
  /** ChildSpawner:SetEmergencyRadius. */
  SetEmergencyRadius(rad: number): void {
    this.emergencydetectionradius = rad;
  }
  TakeOwnership(child: Child): void {
    this.ownChild(child, this.childrenoutside);
  }
  private ownChild(child: Child, outside: Set<Child>): void {
    if (this.listeners.has(child)) {
      return;
    }
    child.setHome(this.home);
    outside.add(child);
    this.listeners.set(
      child,
      ['ontrapped', 'death', 'onremove', 'detachchild'].map(event =>
        child.ListenForEvent(event, () => this.OnChildKilled(child)),
      ),
    );
    if (!this.externalTimers && this.childreninside + this.numchildrenoutside >= this.maxchildren) {
      this.nextRegen = this.regen.remainingSeconds ?? this.nextRegen;
      this.regen.stop();
    }
  }
  OnChildKilled(child: Child): void {
    const normal = this.childrenoutside.has(child);
    if (!normal && !this.emergencyOutside.has(child)) {
      return;
    }
    this.forget(child);
    if (normal) {
      this.onchildkilled?.(child);
    }
    this.startRegen();
  }
  GoHome(child: Child): boolean {
    const emergency = this.emergencyOutside.has(child);
    if (!emergency && !this.childrenoutside.has(child)) {
      return false;
    }
    // Source calls ongohome before removing the child. Remove listeners first so
    // its onremove does not also execute the death/capture callback.
    this.ongohome?.(child);
    this.forget(child);
    child.remove();
    if (emergency) {
      this.emergencychildreninside = Math.min(this.maxemergencychildren, this.emergencychildreninside + 1);
    } else {
      this.childreninside = Math.min(this.maxchildren, this.childreninside + 1);
    }
    this.regen.stop();
    this.syncExternalTimers();
    return true;
  }
  private forget(child: Child): void {
    this.listeners.get(child)?.forEach(stop => stop());
    this.listeners.delete(child);
    this.childrenoutside.delete(child);
    this.emergencyOutside.delete(child);
  }
  private startRegen(): void {
    if (this.externalTimers) {
      this.syncExternalTimers();
      return;
    }
    if (
      this.regening &&
      this.childreninside + this.numchildrenoutside < this.maxchildren &&
      this.timer.value.status !== 'scheduled'
    ) {
      this.regen.start(this.nextRegen);
    }
  }
  ConfigureRelease(options: ReleaseOptions<Child>): void {
    this.releaseOptions = options;
  }
  /** worldsettingsutil.lua registers nominal maxima, with childspawner's sampled initial delays. */
  UseExternalTimers(
    timers: WorldSettingsTimer<ChildSpawnerTimerName>,
    spawn: { duration: number; enabled: boolean },
    regen: { duration: number; enabled: boolean },
  ): void {
    this.regen.stop();
    this.spawnTick.stop();
    this.externalTimers = timers;
    timers.AddTimer(CHILD_SPAWN_TIMER, spawn.duration, spawn.enabled, () => {
      const ready = this.shouldSpawn();
      timers.StartTimer(CHILD_SPAWN_TIMER, this.GetTimeToNextSpawn(), !ready);
      if (ready) {
        if (this.awake) {
          this.SpawnChild();
        } else {
          this.QueueSpawnChild();
        }
      }
    });
    timers.AddTimer(CHILD_REGEN_TIMER, regen.duration, regen.enabled, () => {
      const ready = this.shouldRegen();
      timers.StartTimer(CHILD_REGEN_TIMER, this.GetTimeToNextRegen(), !ready);
      if (ready) {
        if (this.childreninside + this.numchildrenoutside < this.maxchildren) {
          this.childreninside++;
        }
        if (this.emergencychildreninside + this.emergencyOutside.size < this.maxemergencychildren) {
          this.emergencychildreninside++;
        }
        this.syncExternalTimers();
      }
    });
    timers.StartTimer(CHILD_SPAWN_TIMER, this.GetTimeToNextSpawn(), !this.shouldSpawn());
    timers.StartTimer(CHILD_REGEN_TIMER, this.GetTimeToNextRegen(), !this.shouldRegen());
  }
  private shouldSpawn(): boolean {
    return this.spawning && !this.queued && this.childreninside > 0;
  }
  private shouldRegen(): boolean {
    return (
      this.regening &&
      (this.childreninside + this.numchildrenoutside < this.maxchildren ||
        this.emergencychildreninside + this.emergencyOutside.size < this.maxemergencychildren)
    );
  }
  private syncExternalTimers(): void {
    const timers = this.externalTimers;
    if (!timers) {
      return;
    }
    if (this.shouldSpawn()) {
      timers.ResumeTimer(CHILD_SPAWN_TIMER);
    } else {
      timers.PauseTimer(CHILD_SPAWN_TIMER);
    }
    if (this.shouldRegen()) {
      timers.ResumeTimer(CHILD_REGEN_TIMER);
    } else {
      timers.PauseTimer(CHILD_REGEN_TIMER);
    }
  }
  CanSpawn(): boolean {
    return this.awake && this.childreninside > 0 && (this.releaseOptions?.valid() ?? true);
  }
  ReleaseAllChildren(target?: ChildSpawnerTarget, prefab?: string): readonly Child[] {
    const options = this.releaseOptions;
    const released: Child[] = [];
    if (!options || target?.components.health?.invincible) {
      return released;
    }
    let failures = 0;
    while (this.CanSpawn() && failures < 3) {
      const child = this.SpawnChild(target, prefab);
      if (child) {
        released.push(child);
        failures = 0;
      } else {
        failures++;
      }
    }
    const maxCommit =
      this.emergencydetectionradius > 0
        ? Math.ceil(options.nearbyPlayers(this.emergencydetectionradius) * this.emergencychildrenperplayer - 0.5)
        : 0;
    failures = 0;
    while (
      this.awake &&
      options.valid() &&
      this.canemergencyspawn &&
      this.emergencychildreninside > 0 &&
      this.maxemergencychildren - this.emergencychildreninside < maxCommit &&
      failures < 3
    ) {
      const name = prefab ?? this.emergencychildname;
      const child = name ? options.spawn(name, target) : undefined;
      if (child) {
        this.emergencychildreninside--;
        this.ownChild(child, this.emergencyOutside);
        released.push(child);
        failures = 0;
      } else {
        failures++;
      }
    }
    return released;
  }
  /** childspawner.lua normal spawning branch; the periodic update interval is sampled once per task. */
  ConfigureSpawning(spawn: () => Child | undefined, period: number, variance = period * 0.1): void {
    this.spawnChild = spawn;
    this.spawnPeriod = period;
    this.spawnVariance = variance;
    if (!this.spawning) {
      this.nextSpawn = period;
    }
    this.startSpawnUpdate();
  }
  StartSpawning(): void {
    this.spawning = true;
    this.nextSpawn = 0;
    this.startSpawnUpdate();
    this.externalTimers?.SetTimeLeft(CHILD_SPAWN_TIMER, 0);
  }
  StopSpawning(): void {
    this.spawning = false;
    this.spawnTick.stop();
    this.syncExternalTimers();
  }
  StartRegen(): void {
    this.regening = true;
    if (this.externalTimers) {
      this.syncExternalTimers();
    } else if (this.childreninside + this.numchildrenoutside < this.maxchildren) {
      this.regen.stop();
      this.nextRegen = this.GetTimeToNextRegen();
      this.startRegen();
    }
  }
  StopRegen(): void {
    this.regening = false;
    this.regen.stop();
    this.syncExternalTimers();
  }
  AddChildrenInside(count: number): void {
    this.childreninside = Math.min(this.maxchildren, this.childreninside + count);
    this.startSpawnUpdate();
  }
  OnEntitySleep(): void {
    this.awake = false;
  }
  OnEntityWake(): void {
    this.awake = true;
    if (this.queued) {
      this.queuedSpawn.start(0);
    }
  }
  private startSpawnUpdate(): void {
    if (this.externalTimers) {
      this.syncExternalTimers();
      return;
    }
    if (
      !this.spawnChild ||
      !this.spawning ||
      this.queued ||
      this.childreninside === 0 ||
      this.spawnTick.snapshot.value.status === 'scheduled'
    ) {
      return;
    }
    this.tickPeriod = 5 + this.random() * 5;
    this.spawnTick.start(this.tickPeriod);
  }
  private QueueSpawnChild(): void {
    this.queued = true;
    this.spawnTick.stop();
    this.syncExternalTimers();
  }
  /** childspawner.lua ChildSpawner:SpawnChild(target, prefab, radius); the radius branch is not ported. */
  SpawnChild(target?: ChildSpawnerTarget, override?: string): Child | undefined {
    if (!this.CanSpawn() || target?.components.health?.IsInvincible?.()) {
      return;
    }
    // GetChildPrefab's rare-child draw; there is no luck value, so TryLuckRoll is the chance roll itself.
    const name =
      override ??
      (this.rarechild !== undefined && this.random() <= this.rarechildchance ? this.rarechild : this.childname);
    const child = this.releaseOptions
      ? name
        ? this.releaseOptions.spawn(name, target)
        : undefined
      : this.spawnChild?.();
    if (child) {
      this.childreninside--;
      this.TakeOwnership(child);
      this.syncExternalTimers();
    }
    return child;
  }
  OnSave(): ChildSpawnerSave {
    return {
      childreninside: this.childreninside,
      childrenoutside: [...this.childrenoutside].map(child => child.id),
      ...(this.emergencyOutside.size
        ? { emergencychildrenoutside: [...this.emergencyOutside].map(child => child.id) }
        : {}),
      ...(this.spawnChild || this.externalTimers
        ? {
            spawning: this.spawning,
            regening: this.regening,
            queued_spawn: this.queued,
            timetonextspawn: Math.floor(this.nextSpawn),
            timetonextregen: Math.floor(this.nextRegen),
          }
        : {}),
      ...(this.spawnChild || this.externalTimers || this.maxemergencychildren > 0
        ? { emergencychildreninside: this.emergencychildreninside }
        : {}),
    };
  }
  /** ChildSpawner:OnLoad, after the prefab's fn: saved flags are or'ed into what fn set; the children outside link in TakeSavedChildren. */
  OnLoad(data: ChildSpawnerSave): void {
    if (data.childreninside !== undefined) {
      this.childreninside = 0;
      this.AddChildrenInside(data.childreninside);
    }
    // AddEmergencyChildrenInside from 0: clamped to maxemergencychildren.
    if (data.emergencychildreninside !== undefined) {
      this.emergencychildreninside = Math.max(0, Math.min(this.maxemergencychildren, data.emergencychildreninside));
    }
    this.spawning = data.spawning || this.spawning;
    this.regening = data.regening || this.regening;
    this.queued = data.queued_spawn || this.queued;
    this.nextRegen = data.timetonextregen ?? this.nextRegen;
    this.nextSpawn = data.timetonextspawn ?? this.nextSpawn;
    // A loaded entity that is already awake gets no later OnEntityWake to release its queued spawn.
    if (this.queued) {
      this.spawnTick.stop();
      if (this.awake) {
        this.queuedSpawn.start(0);
      }
    } else {
      this.startSpawnUpdate();
    }
    if (this.regening) {
      this.startRegen();
    } else {
      this.regen.stop();
    }
  }
  LoadPostPass(newents: (id: string) => unknown, data: ChildSpawnerSave): void {
    const options = this.releaseOptions;
    if (!options) {
      return;
    }
    this.TakeSavedChildren(id => options.resolve(newents(id)), data.childrenoutside);
    for (const id of data.emergencychildrenoutside ?? []) {
      const child = options.resolve(newents(id));
      if (child) {
        this.ownChild(child, this.emergencyOutside);
      }
    }
    this.syncExternalTimers();
  }
  /** ChildSpawner:LoadPostPass's childrenoutside loop, which the prefab calls: its children may join after the post pass. */
  TakeSavedChildren(resolve: (id: string) => Child | undefined, ids: readonly string[]): string[] {
    const pending: string[] = [];
    for (const id of ids) {
      const child = resolve(id);
      if (child) {
        this.TakeOwnership(child);
      } else {
        pending.push(id);
      }
    }
    if (!pending.length) {
      this.startRegen();
    }
    return pending;
  }
  dispose(): void {
    this.regen.stop();
    this.spawnTick.stop();
    this.queuedSpawn.stop();
    this.externalTimers?.PauseTimer(CHILD_SPAWN_TIMER);
    this.externalTimers?.PauseTimer(CHILD_REGEN_TIMER);
    for (const child of this.listeners.keys()) {
      this.forget(child);
    }
  }
}
