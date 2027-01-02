import type { Vector3 } from 'three';
import { dstUnitsToWorld } from '../../animation/src/units';
import { TheSim } from '../../prefab/src/TheSim';
import { weighted_random_choice } from '../../prefab/src/util';
import type { LuaFn } from './luaFn';
import { ComponentTimer } from './timer';

export const CHILD_SPAWN_TIMER = 'ChildSpawner_SpawnPeriod';
export const CHILD_REGEN_TIMER = 'ChildSpawner_RegenPeriod';
export type ChildSpawnerTimerName = typeof CHILD_SPAWN_TIMER | typeof CHILD_REGEN_TIMER;

export interface ChildSpawnerTarget {
  readonly components: {
    health?: { readonly invincible?: boolean; IsInvincible?(): boolean };
  };
}

/** FunctionOrValue(childtospawn, inst, isemergency, target): a child prefab, or a function that picks one. */
export type ChildPrefab<Home> =
  | string
  | LuaFn<[inst: Home, isemergency: boolean, target: ChildSpawnerTarget | undefined], string>;

/** childspawner.lua EMERGENCYCOMMIT_MUST_TAGS and EMERGENCYCOMMIT_CANT_TAGS. */
const EMERGENCYCOMMIT_MUST_TAGS: readonly string[] = ['player'];
const EMERGENCYCOMMIT_CANT_TAGS: readonly string[] = ['playerghost'];

interface ReleaseOptions<Child> {
  valid(): boolean;
  spawn(prefab: string, target?: ChildSpawnerTarget): Child | undefined;
  resolve(child: unknown): Child | undefined;
}

/** The entity whose childspawner it is. */
export interface ChildSpawnerHome {
  getPosition(): Vector3;
  PushEvent(event: string, data?: unknown): void;
}

export interface ChildSpawnerChild<Home> {
  readonly id: string;
  readonly prefab: string;
  /** Kept in a den of other children as the prefab it is, not as one of the den's (ChildSpawner:TakeInChild). */
  save_in_foreign_childspawner?: boolean;
  setHome(home?: Home): void;
  ListenForEvent(name: string, fn: () => void): () => void;
  PushEvent(event: string, data?: unknown): void;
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
  otherchildreninside?: Record<string, number>;
  otheremergencychildreninside?: Record<string, number>;
}

/** childspawner.lua WeightedTotal (Lua 509-515). */
const WeightedTotal = (choices: Readonly<Record<string, number>>): number =>
  Object.values(choices).reduce((total, weight) => total + weight, 0);

/** childspawner.lua's normal children branch. Ownership is separate from the inside population. */
export class ChildSpawner<Home extends ChildSpawnerHome, Child extends ChildSpawnerChild<Home>> {
  readonly childrenoutside = new Set<Child>();
  childreninside = 1;
  maxchildren = 1;
  /** childspawner.childname: the prefab SpawnChild makes. Here children come from ConfigureSpawning's function. */
  childname?: string;
  /** childspawner.lua SetRareChild: the rare child prefab, or what picks it, and the chance of choosing it. */
  rarechild?: ChildPrefab<Home>;
  rarechildchance = 0.1;
  /** The emergency children's settings and inside count. */
  emergencychildname?: string;
  emergencychildrenperplayer = 1;
  /** childspawner.lua allowboats: whether a child may leave onto a boat; the spawn branch is not ported. */
  allowboats = false;
  canemergencyspawn = true;
  maxemergencychildren = 0;
  emergencychildreninside = 0;
  /** Of the children inside, those of another prefab than the den's, by prefab. */
  otherchildreninside?: Record<string, number>;
  otheremergencychildreninside?: Record<string, number>;
  /** In DST units. */
  emergencydetectionradius = 10;
  /** childspawner.lua maxemergencycommit: how many emergency children the players near may draw out. */
  maxemergencycommit = 0;
  onchildkilled?: (child: Child) => void;
  onspawned?: (inst: Home, child: Child) => void;
  ongohome?: (inst: Home, child: Child) => void;
  /** childspawner.lua useexternaltimer: worldsettingsutil.lua's timers replace the periodic update, through the hooks. */
  useexternaltimer = false;
  regentimerstart?(inst: Home): void;
  regentimerstop?(inst: Home): void;
  spawntimerstart?(inst: Home): void;
  spawntimerstop?(inst: Home): void;
  spawntimerset?(inst: Home, time: number): void;
  /** childspawner.lua spawnoffscreen: whether a child may spawn while the entity sleeps. */
  spawnoffscreen = false;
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
  private isSpawning = false;
  private queued = false;
  private isRegening = true;
  private awake = true;
  private spawnChild?: () => Child | undefined;
  private readonly home: Home;
  private readonly random: () => number;
  constructor(home: Home, saved?: ChildSpawnerSave, random = Math.random) {
    this.home = home;
    this.random = random;
    this.childreninside = saved?.childreninside ?? 1;
    this.isSpawning = saved?.spawning ?? false;
    this.queued = saved?.queued_spawn ?? false;
    this.isRegening = saved?.regening ?? true;
    this.nextSpawn = saved?.timetonextspawn ?? 0;
    this.nextRegen = saved?.timetonextregen ?? 0;
    this.regen = new ComponentTimer(() => {
      if (this.useexternaltimer) {
        return;
      }
      this.childreninside = Math.min(this.maxchildren, this.childreninside + 1);
      this.nextRegen = this.GetTimeToNextRegen();
      this.startRegen();
    });
    this.timer = this.regen.snapshot;
    this.spawnTick = new ComponentTimer(() => {
      if (this.useexternaltimer) {
        return;
      }
      if (!this.isSpawning || this.queued || !this.spawnChild || this.childreninside === 0) {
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
      if (this.isSpawning && !this.queued && this.childreninside > 0) {
        this.spawnTick.start(this.tickPeriod);
      }
    });
    this.queuedSpawn = new ComponentTimer(() => {
      if (!this.awake || !this.queued) {
        return;
      }
      this.queued = false;
      if (this.isSpawning) {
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
  /** self.spawning */
  get spawning(): boolean {
    return this.isSpawning;
  }
  /** self.regening */
  get regening(): boolean {
    return this.isRegening;
  }
  /** self.queued_spawn */
  get queued_spawn(): boolean {
    return this.queued;
  }
  /** ChildSpawner:IsFull (Lua 169-171). */
  IsFull(): boolean {
    return this.numchildrenoutside + this.childreninside >= this.maxchildren;
  }
  /** ChildSpawner:IsEmergencyFull (Lua 177-179). */
  IsEmergencyFull(): boolean {
    return this.emergencyOutside.size + this.emergencychildreninside >= this.maxemergencychildren;
  }
  /** ChildSpawner:DoRegen (Lua 185-194). */
  DoRegen(): void {
    if (this.isRegening) {
      if (!this.IsFull()) {
        this.AddChildrenInside(1);
      }
      if (!this.IsEmergencyFull()) {
        this.AddEmergencyChildrenInside(1);
      }
    }
  }
  /**
   * ChildSpawner:StartUpdate (Lua 234-246): resumes the external timers whose work is due. Without them the update is
   * the regen and spawn timers, which startRegen and startSpawnUpdate arm.
   */
  StartUpdate(): void {
    if (this.useexternaltimer) {
      if (this.isSpawning && !this.queued && this.childreninside > 0) {
        this.spawntimerstart?.(this.home);
      }
      if (this.isRegening && !(this.IsFull() && this.IsEmergencyFull())) {
        this.regentimerstart?.(this.home);
      }
    }
    // Not ported (Lua 242-245): the DoPeriodicTask(OnUpdate); this port's internal update is the regen and spawnTick
    // timers.
  }
  /** ChildSpawner:TryStopUpdate (Lua 248-260): pauses the external timers whose work is over. */
  TryStopUpdate(): void {
    if (this.useexternaltimer) {
      if (!(this.isSpawning && this.childreninside > 0)) {
        this.spawntimerstop?.(this.home);
      }
      if (!(this.isRegening && !(this.IsFull() && this.IsEmergencyFull()))) {
        this.regentimerstop?.(this.home);
      }
    }
    // Not ported (Lua 256-259): cancelling the periodic task; the internal timers stop where they are armed.
  }
  /** ChildSpawner:CanSpawnOffscreenOrAwake (Lua 717-719). */
  CanSpawnOffscreenOrAwake(): boolean {
    return this.spawnoffscreen || this.awake;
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
  SetRareChild(childname: ChildPrefab<Home> | undefined, chance: number): void {
    this.rarechild = childname;
    this.rarechildchance = chance;
  }
  /** ChildSpawner:SetSpawnedFn (Lua 281-283). */
  SetSpawnedFn(fn: ((inst: Home, child: Child) => void) | undefined): void {
    this.onspawned = fn;
  }
  /** ChildSpawner:SetGoHomeFn (Lua 289-291). */
  SetGoHomeFn(fn: ((inst: Home, child: Child) => void) | undefined): void {
    this.ongohome = fn;
  }
  /** ChildSpawner:CountChildrenOutside (Lua 305-313). A removed child has left childrenoutside with its onremove. */
  CountChildrenOutside(fn?: (child: Child) => boolean): number {
    let vacantchildren = 0;
    for (const child of this.childrenoutside) {
      if (fn === undefined || fn(child)) {
        vacantchildren++;
      }
    }
    return vacantchildren;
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
  /** ChildSpawner:SetMaxEmergencyChildren (Lua 323-330). */
  SetMaxEmergencyChildren(max: number): void {
    this.emergencychildreninside = Math.max(0, max - this.emergencyOutside.size);
    this.maxemergencychildren = max;
    this.TryStopUpdate();
    this.StartUpdate();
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
    if (!this.useexternaltimer && this.childreninside + this.numchildrenoutside >= this.maxchildren) {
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
    // Lua 669-673. Not ported (Lua 703-707): gohomevalidatefn.
    this.home.PushEvent('childgoinghome', { child });
    child.PushEvent('goinghome', { home: this.home });
    // Source calls ongohome before removing the child. Remove listeners first so
    // its onremove does not also execute the death/capture callback.
    this.ongohome?.(this.home, child);
    this.forget(child);
    child.remove();
    if (emergency) {
      this.emergencychildreninside = Math.min(this.maxemergencychildren, this.emergencychildreninside + 1);
    } else {
      this.childreninside = Math.min(this.maxchildren, this.childreninside + 1);
    }
    this.regen.stop();
    this.TryStopUpdate();
    this.StartUpdate();
    // Lua 690-698
    if (
      child.save_in_foreign_childspawner &&
      this.childname !== child.prefab &&
      this.emergencychildname !== child.prefab
    ) {
      if (emergency) {
        this.otheremergencychildreninside ??= {};
        this.otheremergencychildreninside[child.prefab] = (this.otheremergencychildreninside[child.prefab] ?? 0) + 1;
      } else {
        this.otherchildreninside ??= {};
        this.otherchildreninside[child.prefab] = (this.otherchildreninside[child.prefab] ?? 0) + 1;
      }
    }
    return true;
  }
  private forget(child: Child): void {
    this.listeners.get(child)?.forEach(stop => stop());
    this.listeners.delete(child);
    this.childrenoutside.delete(child);
    this.emergencyOutside.delete(child);
  }
  private startRegen(): void {
    if (this.useexternaltimer) {
      this.TryStopUpdate();
      this.StartUpdate();
      return;
    }
    if (
      this.isRegening &&
      this.childreninside + this.numchildrenoutside < this.maxchildren &&
      this.timer.value.status !== 'scheduled'
    ) {
      this.regen.start(this.nextRegen);
    }
  }
  ConfigureRelease(options: ReleaseOptions<Child>): void {
    this.releaseOptions = options;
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
    failures = 0;
    this.UpdateMaxEmergencyCommit();
    while (this.CanEmergencySpawn() && failures < 3) {
      const child = this.SpawnEmergencyChild(target, prefab);
      if (child) {
        released.push(child);
        failures = 0;
      } else {
        failures++;
      }
    }
    return released;
  }
  /** ChildSpawner:CanEmergencySpawn (Lua 729-737). */
  CanEmergencySpawn(): boolean {
    return (
      (this.releaseOptions?.valid() ?? false) &&
      this.canemergencyspawn &&
      this.emergencychildreninside > 0 &&
      // Committed children are those outside and those dead.
      this.maxemergencychildren - this.emergencychildreninside < this.maxemergencycommit &&
      this.CanSpawnOffscreenOrAwake()
    );
  }
  /** ChildSpawner:SpawnEmergencyChild (Lua 635-647); the radius argument is not ported. */
  SpawnEmergencyChild(target?: ChildSpawnerTarget, prefab?: string): Child | undefined {
    if (!this.CanEmergencySpawn()) {
      return undefined;
    }
    const child = this.DoSpawnChild(target, prefab ?? this.emergencychildname, true);
    if (child) {
      this.emergencychildreninside--;
      this.ProcessOtherChildren(child, true);
      this.ownChild(child, this.emergencyOutside);
      this.TryStopUpdate();
    }
    return child;
  }
  /** ChildSpawner:UpdateMaxEmergencyCommit (Lua 652-660). */
  UpdateMaxEmergencyCommit(): void {
    if (this.emergencydetectionradius === 0) {
      this.maxemergencycommit = 0;
      return;
    }
    // Lua 657-658
    const { x, y, z } = this.home.getPosition();
    const ents = TheSim.FindEntities(
      x,
      y,
      z,
      dstUnitsToWorld(this.emergencydetectionradius),
      EMERGENCYCOMMIT_MUST_TAGS,
      EMERGENCYCOMMIT_CANT_TAGS,
    );
    // RoundBiasedDown
    this.maxemergencycommit = Math.ceil(ents.length * this.emergencychildrenperplayer - 0.5);
  }
  /** ChildSpawner:TrySpawnEmergencyChild (Lua 662-665). */
  TrySpawnEmergencyChild(target?: ChildSpawnerTarget): Child | undefined {
    this.UpdateMaxEmergencyCommit();
    return this.SpawnEmergencyChild(target);
  }
  /** ChildSpawner:GetChildPrefab (Lua 517-529): the rare child, when its chance comes up, before any other. */
  private GetChildPrefab(overridedefaultprefab: string | undefined): ChildPrefab<Home> | undefined {
    // Lua 518: TryLuckRoll is the plain chance: the project has no luck stat.
    if (this.rarechild !== undefined && this.random() <= this.rarechildchance) {
      // Lua 519
      return this.rarechild;
    }
    // Lua 522-526
    if (
      this.otherchildreninside !== undefined &&
      this.random() <= WeightedTotal(this.otherchildreninside) / this.childreninside
    ) {
      const childchoice = weighted_random_choice(this.otherchildreninside);
      this.otherchildreninside[childchoice]!--;
      return childchoice;
    }
    // Lua 528
    return overridedefaultprefab ?? this.childname;
  }
  /**
   * ChildSpawner:DoSpawnChild (Lua 532-577); ConfigureRelease's spawn finds the walkable offset, places the child and
   * gives it the target.
   */
  private DoSpawnChild(
    target: ChildSpawnerTarget | undefined,
    prefab: string | undefined,
    isemergency: boolean,
  ): Child | undefined {
    const childtospawn = this.GetChildPrefab(prefab);
    // Lua 554: FunctionOrValue
    const name = typeof childtospawn === 'function' ? childtospawn(this.home, isemergency, target) : childtospawn;
    const child = name ? this.releaseOptions?.spawn(name, target) : undefined;
    if (child) {
      this.onspawned?.(this.home, child);
    }
    return child;
  }
  /** ChildSpawner:ProcessOtherChildren (Lua 594-611). */
  private ProcessOtherChildren(child: Child, isemergency: boolean): void {
    const otherchildren = isemergency ? this.otheremergencychildreninside : this.otherchildreninside;
    const childreninside = isemergency ? this.emergencychildreninside : this.childreninside;

    if (otherchildren) {
      if (otherchildren[child.prefab] && otherchildren[child.prefab]! > 0) {
        otherchildren[child.prefab]!--;
      }

      // More of them than children inside, after a rare child or another spawn: flush them out.
      while (WeightedTotal(otherchildren) > childreninside) {
        otherchildren[weighted_random_choice(otherchildren)]!--;
      }
    }
  }
  /** childspawner.lua normal spawning branch; the periodic update interval is sampled once per task. */
  ConfigureSpawning(spawn: () => Child | undefined, period: number, variance = period * 0.1): void {
    this.spawnChild = spawn;
    this.spawnPeriod = period;
    this.spawnVariance = variance;
    if (!this.isSpawning) {
      this.nextSpawn = period;
    }
    this.startSpawnUpdate();
  }
  StartSpawning(): void {
    this.isSpawning = true;
    this.nextSpawn = 0;
    this.startSpawnUpdate();
    if (this.useexternaltimer) {
      this.spawntimerset?.(this.home, 0);
    }
  }
  StopSpawning(): void {
    this.isSpawning = false;
    this.spawnTick.stop();
    this.TryStopUpdate();
  }
  StartRegen(): void {
    this.isRegening = true;
    if (this.useexternaltimer) {
      this.StartUpdate();
    } else if (this.childreninside + this.numchildrenoutside < this.maxchildren) {
      this.regen.stop();
      this.nextRegen = this.GetTimeToNextRegen();
      this.startRegen();
    }
  }
  StopRegen(): void {
    this.isRegening = false;
    this.regen.stop();
    this.TryStopUpdate();
  }
  AddChildrenInside(count: number): void {
    this.childreninside = Math.min(this.maxchildren, this.childreninside + count);
    this.startSpawnUpdate();
  }
  /** ChildSpawner:AddEmergencyChildrenInside (Lua 811-817). */
  AddEmergencyChildrenInside(count: number): void {
    this.emergencychildreninside = Math.min(this.maxemergencychildren, this.emergencychildreninside + count);
    this.TryStopUpdate();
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
    if (this.useexternaltimer) {
      this.TryStopUpdate();
      this.StartUpdate();
      return;
    }
    if (
      !this.spawnChild ||
      !this.isSpawning ||
      this.queued ||
      this.childreninside === 0 ||
      this.spawnTick.snapshot.value.status === 'scheduled'
    ) {
      return;
    }
    this.tickPeriod = 5 + this.random() * 5;
    this.spawnTick.start(this.tickPeriod);
  }
  /** ChildSpawner:QueueSpawnChild (Lua 579-582). */
  QueueSpawnChild(): void {
    this.queued = true;
    this.spawnTick.stop();
    this.TryStopUpdate();
  }
  /** childspawner.lua ChildSpawner:SpawnChild(target, prefab, radius); the radius branch is not ported. */
  SpawnChild(target?: ChildSpawnerTarget, override?: string): Child | undefined {
    if (!this.CanSpawn() || target?.components.health?.IsInvincible?.()) {
      return;
    }
    const child = this.releaseOptions
      ? this.DoSpawnChild(target, override ?? this.childname, false)
      : this.spawnChild?.();
    if (child) {
      this.childreninside--;
      this.ProcessOtherChildren(child, false);
      this.TakeOwnership(child);
      this.TryStopUpdate();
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
      ...(this.spawnChild || this.useexternaltimer
        ? {
            spawning: this.isSpawning,
            regening: this.isRegening,
            queued_spawn: this.queued,
            timetonextspawn: Math.floor(this.nextSpawn),
            timetonextregen: Math.floor(this.nextRegen),
          }
        : {}),
      ...(this.spawnChild || this.useexternaltimer || this.maxemergencychildren > 0
        ? { emergencychildreninside: this.emergencychildreninside }
        : {}),
      ...(this.otherchildreninside && { otherchildreninside: { ...this.otherchildreninside } }),
      ...(this.otheremergencychildreninside && {
        otheremergencychildreninside: { ...this.otheremergencychildreninside },
      }),
    };
  }
  /** ChildSpawner:OnLoad, after the prefab's fn: saved flags are or'ed into what fn set; the children outside link in TakeSavedChildren. */
  OnLoad(data: ChildSpawnerSave): void {
    if (data.otherchildreninside !== undefined) {
      this.otherchildreninside = { ...data.otherchildreninside };
    }
    if (data.otheremergencychildreninside !== undefined) {
      this.otheremergencychildreninside = { ...data.otheremergencychildreninside };
    }
    if (data.childreninside !== undefined) {
      this.childreninside = 0;
      this.AddChildrenInside(data.childreninside);
    }
    // AddEmergencyChildrenInside from 0: clamped to maxemergencychildren.
    if (data.emergencychildreninside !== undefined) {
      this.emergencychildreninside = Math.max(0, Math.min(this.maxemergencychildren, data.emergencychildreninside));
    }
    this.isSpawning = data.spawning || this.isSpawning;
    this.isRegening = data.regening || this.isRegening;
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
    if (this.isRegening) {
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
    this.StartUpdate();
    this.TryStopUpdate();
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
    for (const child of this.listeners.keys()) {
      this.forget(child);
    }
  }
}
