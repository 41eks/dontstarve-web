import { removeComponent } from '../../prefab/src/components';
import type { LuaFn } from './luaFn';
import type { Vector3 } from 'three';
import type { WorkInst } from './workable';
import { GameTimeScheduler } from './gameTimeScheduler';
import { ComponentTimer } from './timer';
import type { Propagator } from './propagator';
import type { FireFX } from './firefx';
import { peekWorldContent, WorldContentKey, batch, createMemo, createSignal, readonlySignal } from '../../signals/src';

const SMOLDER_TICK_TIME = 2;
// tuning.lua: MIN_SMOLDER_TIME = .5*seg_time, MAX_SMOLDER_TIME = seg_time.
const MIN_SMOLDER_TIME = 15;
const MAX_SMOLDER_TIME = 30;

interface Smotherer {
  components: {
    finiteuses?: { Use(): void };
    stackable?: { Get(): { Remove(): void } };
    health?: { DoFireDamage(amount: number, source?: undefined, instant?: boolean): void };
    combat?: object;
  };
  PushEvent?(event: string, data: unknown): void;
}
interface ControlledBurn {
  readonly duration_creature?: number;
  readonly damage?: number;
}
function controlledBurner(entity?: IgniteSource) {
  const inst = entity as
    | { hasTag?(tag: string): boolean; components?: { skilltreeupdater?: { IsActivated(skill: string): boolean } } }
    | undefined;
  return inst?.hasTag?.('controlled_burner') ? inst : undefined;
}

export interface BurnableInst extends WorkInst {
  readonly worldServices?: {
    worldEvents?: { emit(event: 'plantkilled', data: { doer: undefined; pos: Vector3 }): void };
  };
  readonly sprite?: object;
  onRemove(fn: () => void): () => void;
  ListenForEvent?(event: 'death', fn: () => void): () => void;
  components: {
    burnable?: Burnable;
    propagator?: Propagator;
    lunarhailbuildup?: object;
    diseaseable?: { IsDiseased(): boolean };
    rainimmunity?: object;
    explosive?: { OnBurnt(): void };
    /** propagator.lua OnUpdate heat damage. */
    health?: {
      nofadeout?: boolean;
      destroytime?: number;
      readonly vulnerabletoheatdamage?: boolean;
      DoFireDamage(amount: number): void;
    };
  };
  getPosition(): Vector3;
}

/** Ignite's source and doer: the igniting entities, passed through to onignite as Lua passes them. */
export type IgniteSource = object;
export type BurnableOnIgniteFn = LuaFn<[inst: BurnableInst, source?: IgniteSource, doer?: IgniteSource]>;
export type BurnableOnExtinguishFn = LuaFn<[inst: BurnableInst]>;
export type BurnableOnBurntFn = LuaFn<[inst: BurnableInst]>;

/** One AddBurnFX entry; offsets are in animation pixels when following a symbol. */
export interface BurnFXData {
  build?: string;
  finaloffset?: number;
  radius_levels?: readonly number[];
  readonly prefab: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly follow?: string;
  readonly followaschild?: boolean;
  readonly followlayered?: boolean;
  readonly scale: number;
}

/** An fx child SpawnFX made: SpawnPrefab(v.prefab), followed or parented as `data` says. */
export interface BurnFX {
  readonly components: { firefx?: FireFX; heater?: { IsEndothermic(): boolean; IsExothermic(): boolean } };
  SetBuild?(build: string): void;
  SetFinalOffset?(offs: number): void;
  readonly prefab?: string;
  FollowSymbol?(inst: BurnableInst, symbol: string, x: number, y: number, z: number, layered?: boolean): void;
  Remove(): void;
  /** fx:ListenForEvent("animover", fx.Remove) after a going-out animation. */
  RemoveOnAnimOver(): void;
}

/** The smoke_plant StartWildfire spawns; StopSmoldering kills its sound and removes it. */
export interface BurnSmoke {
  Remove(): void;
}

/** `inst:AddOrRemoveTag(tag, condition)`. */
function AddOrRemoveTag(inst: BurnableInst, tag: string, condition: boolean): void {
  if (condition) {
    inst.addTag(tag);
  } else {
    inst.removeTag(tag);
  }
}

/** Lua 6-10. The `canlight` property setter. */
function oncanlight(self: Burnable): void {
  // Lua 7: local can_light_state = not self.burning and self.canlight
  const can_light_state = !self.IsBurning() && self.canlight;
  // Lua 8: self.inst:AddOrRemoveTag("canlight", can_light_state)
  AddOrRemoveTag(self.inst, 'canlight', can_light_state);
  // Lua 9: self.inst:AddOrRemoveTag("nolight", not can_light_state)
  AddOrRemoveTag(self.inst, 'nolight', !can_light_state);
}

/** Lua 12-15. The `burning` property setter. */
function onburning(self: Burnable, burning: boolean): void {
  // Lua 13: self.inst:AddOrRemoveTag("fire", burning)
  AddOrRemoveTag(self.inst, 'fire', burning);
  // Lua 14: oncanlight(self)
  oncanlight(self);
}

/** Lua 17-19. The `smoldering` property setter. */
function onsmoldering(self: Burnable, smoldering: boolean): void {
  // Lua 18: self.inst:AddOrRemoveTag("smolder", smoldering)
  AddOrRemoveTag(self.inst, 'smolder', smoldering);
}

/** Lua 21-23. The `ignorefuel` property setter. */
function onignorefuel(self: Burnable, ignorefuel: boolean): void {
  // Lua 22: self.inst:AddOrRemoveTag("burnableignorefuel", ignorefuel)
  AddOrRemoveTag(self.inst, 'burnableignorefuel', ignorefuel);
}

/** Lua 25-27. */
function onstokeablefire(self: Burnable, stokeablefire: boolean): void {
  AddOrRemoveTag(self.inst, 'stokeablefire', stokeablefire);
}
/** Lua 212-249. One smolder tick, every SMOLDER_TICK_TIME seconds while smoldering. */
function SmolderUpdate(inst: BurnableInst, self: Burnable): void {
  // Lua 213-222: the heat of every propagator within 12 units (TheSim:FindEntities(x, y, z, 12)).
  // The ported propagator sums it: NearbyHeat(12). Without a propagator of its own the inst cannot search.
  const nearbyheat = inst.components.propagator?.NearbyHeat(12) ?? 0;
  // Lua 224-233: rainRate is precipitationRate during rain, zero otherwise.
  const rate = peekWorldContent(WorldContentKey.RainRate) ?? 0;
  if (rate > 0 && !inst.components.rainimmunity) {
    if (nearbyheat > 0) {
      const rainmod = 1.8 * rate;
      self.smoldertimeremaining = self.smoldertimeremaining! + SMOLDER_TICK_TIME * rainmod;
    } else {
      self.smoldertimeremaining = self.smoldertimeremaining! + SMOLDER_TICK_TIME * 3;
    }
  }
  // Lua 236: local heatmod = math.clamp(Remap(nearbyheat, 20, 90, 1, 2.2), 1, 2.2)
  const heatmod = Math.min(2.2, Math.max(1, 1 + ((nearbyheat - 20) / (90 - 20)) * (2.2 - 1)));
  // Lua 238: self.smoldertimeremaining = self.smoldertimeremaining - SMOLDER_TICK_TIME * heatmod
  self.smoldertimeremaining = self.smoldertimeremaining! - SMOLDER_TICK_TIME * heatmod;
  if (
    // Lua 239: self.smoldertimeremaining <= 0
    self.smoldertimeremaining <= 0
  ) {
    // Lua 240: self:StopSmoldering() --JUST in case ignite fails...
    self.StopSmoldering();
    // Lua 241: self:Ignite()
    self.Ignite();
  } else if (
    // Lua 242-244: self.inst.components.propagator and self.inst.components.propagator.flashpoint and self.smoldertimeremaining > self.inst.components.propagator.flashpoint * 1.1
    self.inst.components.propagator !== undefined &&
    self.smoldertimeremaining > self.inst.components.propagator.flashpoint * 1.1
  ) {
    // Lua 247: self:StopSmoldering()
    self.StopSmoldering();
  }
}

/** Lua 291-315. The `self.task` callback: the burn time ran out. */
function DoneBurning(inst: BurnableInst, self: Burnable): void {
  // Lua 292-293
  const isplant = inst.hasTag('plant') && !inst.components.diseaseable?.IsDiseased();
  const pos = isplant ? inst.getPosition().clone() : undefined;
  // Lua 295: inst:PushEvent("onburnt")
  inst.PushEvent?.('onburnt', undefined);
  if (
    // Lua 297: self.onburnt ~= nil
    self.onburnt !== undefined
  ) {
    // Lua 298: self.onburnt(inst)
    self.onburnt(inst);
  }
  if (
    // Lua 301: self.inst:IsValid()
    !self.inst.isRemoved
  ) {
    if (
      // Lua 302: inst.components.explosive ~= nil
      inst.components.explosive !== undefined
    ) {
      // Lua 304: inst.components.explosive:OnBurnt()
      inst.components.explosive.OnBurnt();
    }
    if (
      // Lua 307: self.extinguishimmediately
      self.extinguishimmediately
    ) {
      // Lua 308: self:Extinguish()
      self.Extinguish();
    }
  }
  // Lua 312-314
  if (pos) {
    inst.worldServices?.worldEvents?.emit('plantkilled', { doer: undefined, pos });
  }
}

/** Lua 317-321. */
function OnHealthErodeAway(inst: BurnableInst) {
  const self = inst.components.burnable;
  if (self) {
    self.fastextinguish = true;
    self.KillFX();
  }
}
/** Lua 323-336. */
function OnKilled(inst: BurnableInst) {
  const self = inst.components.burnable;
  // Lua 325-327
  if (self?.IsBurning() && !self.nocharring) {
    if (inst.sprite && 'setMultColour' in inst.sprite && typeof inst.sprite.setMultColour === 'function') {
      inst.sprite.setMultColour([0.2, 0.2, 0.2, 1]);
    }
  }
  const health = inst.components.health;
  if (health && !health.nofadeout) {
    self?.scheduleErosion(health.destroytime ?? 2);
  }
}

/**
 * Lua 29-68: components/burnable.lua `Burnable`.
 *
 * Property setters (Lua 61-68): `burning` → `onburning`, `canlight` → `oncanlight`, `smoldering` → `onsmoldering` and
 * `ignorefuel` → `onignorefuel` run after each assignment, including the constructor's first one.
 *
 * `burning` and `smoldering` are private signals behind read-only views, so displays and `phase` follow them; Lua's
 * assignments go through `SetBurning` / `SetSmoldering`, which run the setters. `self.task` is the burn timer and
 * `self.smolder_task` the smolder tick, both on the game-time scheduler (packages/componets/AGENTS.md).
 */
export class Burnable {
  readonly inst: BurnableInst;
  private controlled_burn?: ControlledBurn;
  private stopDeath?: () => void;
  private readonly erosion: ComponentTimer;
  readonly erosionTimer;
  readonly smolderTimer;
  onsmoldering?: LuaFn<[inst: BurnableInst]>;
  onstopsmoldering?: LuaFn<[inst: BurnableInst]>;
  nocharring = false;
  fastextinguish = false;
  fxprefab?: string;
  get stokeablefire() {
    return this.inst.hasTag('stokeablefire');
  }
  set stokeablefire(value: boolean) {
    onstokeablefire(this, value);
  }
  flammability: number;
  private readonly fxdata: BurnFXData[];
  private fxlevel: number;
  private readonly fxchildren: BurnFX[];
  private fxoffset?: { x: number; y: number; z: number };
  private readonly burningState = createSignal(false);
  /** Lua `self.burning`. */
  readonly burning = readonlySignal(this.burningState);
  burntime?: number;
  extinguishimmediately: boolean;
  smoldertimeremaining?: number;
  private readonly smolderingState = createSignal(false);
  /** Lua `self.smoldering`. */
  readonly smoldering = readonlySignal(this.smolderingState);
  onignite?: BurnableOnIgniteFn;
  onextinguish?: BurnableOnExtinguishFn;
  onburnt?: BurnableOnBurntFn;
  private canlightValue = false;
  private ignorefuelValue = false;
  lightningimmune: boolean;
  private smoke?: BurnSmoke;
  /** SpawnPrefab for this inst's burn fx; the owning prefab supplies it with its AddBurnFX entries. */
  private spawnfx?: (data: BurnFXData) => BurnFX | undefined;
  /** SpawnPrefab("smoke_plant"); `data` is the only burn fx entry when that one follows a symbol, as the smoke then does. */
  private spawnsmoke?: (data?: BurnFXData) => BurnSmoke | undefined;
  private readonly scheduler: GameTimeScheduler;
  private readonly ownsScheduler: boolean;
  /** Lua `self.task`: DoneBurning after the burn time. */
  private readonly task: ComponentTimer;
  /** Lua `self.smolder_task`: the next SmolderUpdate. */
  private readonly smolder_task: ComponentTimer;
  private readonly removedState = createSignal(false);
  private readonly phaseMemo;
  /** Read-only view of the burn timer: scheduled while burning with a burn time, expired once it burnt out. */
  readonly timer;
  readonly phase;

  constructor(inst: BurnableInst, scheduler?: GameTimeScheduler) {
    this.scheduler = scheduler ?? new GameTimeScheduler();
    this.ownsScheduler = !scheduler;
    this.task = new ComponentTimer(this.scheduler, () => DoneBurning(this.inst, this));
    this.smolder_task = new ComponentTimer(this.scheduler, () => {
      // DoPeriodicTask: the next tick is due whatever this one does; StopSmoldering cancels it.
      this.smolder_task.start(SMOLDER_TICK_TIME);
      SmolderUpdate(this.inst, this);
    });
    this.smolderTimer = this.smolder_task.snapshot;
    this.erosion = new ComponentTimer(this.scheduler, () => OnHealthErodeAway(inst));
    this.erosionTimer = this.erosion.snapshot;
    this.timer = this.task.snapshot;
    this.phaseMemo = createMemo(() => {
      if (this.removedState.get()) {
        return 'removed';
      }
      const burnt = this.task.snapshot.get().status === 'expired';
      return this.burningState.get() ? 'burning' : this.smolderingState.get() ? 'smoldering' : burnt ? 'burnt' : 'idle';
    });
    this.phase = readonlySignal(this.phaseMemo);
    // Lua 30: self.inst = inst
    this.inst = inst;
    // Lua 32: self.flammability = 1
    this.flammability = 1;
    // Lua 34: self.fxdata = {}
    this.fxdata = [];
    // Lua 35: self.fxlevel = 1
    this.fxlevel = 1;
    // Lua 36: self.fxchildren = {}
    this.fxchildren = [];
    // Lua 37: self.fxoffset = nil
    // Lua 38: self.burning = false
    this.SetBurning(false);
    // Lua 39: self.burntime = nil
    // Lua 40: self.extinguishimmediately = true
    this.extinguishimmediately = true;
    // Lua 41: self.smoldertimeremaining = nil
    // Lua 42: self.smoldering = false
    this.SetSmoldering(false);
    // Lua 43: self.stokeablefire = false
    this.stokeablefire = false;
    // Lua 45-49: callbacks start nil.
    // Lua 50: self.canlight = true
    this.canlight = true;
    // Lua 52: self.lightningimmune = false
    this.lightningimmune = false;
    // Lua 58-59: self.task and self.smolder_task are the timers above, stopped.
  }

  /** Lua `self.burning = value`, through its property setter. */
  private SetBurning(burning: boolean): void {
    batch(() => {
      this.burningState.set(burning);
      onburning(this, burning);
    });
  }

  /** Lua `self.smoldering = value`, through its property setter. */
  private SetSmoldering(smoldering: boolean): void {
    this.smolderingState.set(smoldering);
    onsmoldering(this, smoldering);
  }

  get canlight(): boolean {
    return this.canlightValue;
  }
  set canlight(value: boolean) {
    this.canlightValue = value;
    oncanlight(this);
  }

  /** Set true so igniting and extinguishing leave a fueled component alone. */
  get ignorefuel(): boolean {
    return this.ignorefuelValue;
  }
  set ignorefuel(value: boolean) {
    this.ignorefuelValue = value;
    onignorefuel(this, value);
  }

  /** A world entity's Fueled; an inventory item's fueled settles its own consumption. */
  private get fueled(): { StartConsuming(): void; StopConsuming(): void } | undefined {
    const fueled = (this.inst.components as { fueled?: object }).fueled;
    return fueled && 'StartConsuming' in fueled
      ? (fueled as { StartConsuming(): void; StopConsuming(): void })
      : undefined;
  }

  /** Lua 71-73. */
  SetOnStopSmolderingFn(fn: Burnable['onstopsmoldering']): void {
    this.onstopsmoldering = fn;
  }

  /** Lua 76-78. */
  SetOnSmolderingFn(fn: Burnable['onsmoldering']): void {
    this.onsmoldering = fn;
  }

  /** Lua 81-83. */
  SetOnIgniteFn(fn: BurnableOnIgniteFn | undefined): void {
    // Lua 82: self.onignite = fn
    this.onignite = fn;
  }

  /** Lua 85-87. */
  OnBurnt_Internal(): void {
    // Lua 86: standardcomponents.lua RemoveLunarHailBuildup
    if (this.inst.components.lunarhailbuildup) {
      removeComponent(this.inst, 'lunarhailbuildup');
    }
  }
  /** Lua 90-104. */
  SetOnBurntFn(fn: BurnableOnBurntFn | undefined): void {
    if (fn) {
      this.onburnt = inst => {
        fn(inst);
        if (!inst.isRemoved) {
          this.OnBurnt_Internal();
        }
      };
    } else {
      this.onburnt = undefined;
    }
  }
  /** Lua 107-109. */
  SetOnExtinguishFn(fn: BurnableOnExtinguishFn | undefined): void {
    // Lua 108: self.onextinguish = fn
    this.onextinguish = fn;
  }

  /** Lua 112-114. */
  SetBurningFX(name: string): void {
    this.fxprefab = name;
  }

  /** Lua 116-118. */
  SetBurnTime(time: number): void {
    // Lua 117: self.burntime = time
    this.burntime = time;
  }

  /** Lua 120-122. */
  IsBurning(): boolean {
    // Lua 121: return self.burning
    return this.burningState.value;
  }

  /** Lua 124-126. */
  IsSmoldering(): boolean {
    // Lua 125: return self.smoldering
    return this.smolderingState.value;
  }

  /** Lua 135-137. Add an effect to be spawned when burning. */
  AddBurnFX(
    prefab: string,
    offset: { x: number; y: number; z: number },
    followsymbol?: string,
    followaschild?: boolean,
    scale?: number,
    followlayered?: boolean,
  ): void {
    // Lua 136: table.insert(self.fxdata, { prefab = prefab, x = offset.x, y = offset.y, z = offset.z, follow = followsymbol, followaschild = followaschild or nil, followlayered = followlayered or nil, scale = scale or 1 })
    this.fxdata.push({
      prefab,
      x: offset.x,
      y: offset.y,
      z: offset.z,
      follow: followsymbol,
      followaschild: followaschild || undefined,
      followlayered: followlayered || undefined,
      scale: scale ?? 1,
    });
  }

  /** SpawnPrefab for the fx SpawnFX spawns, from the owning prefab: it places each fx as its data says. */
  SetFXSpawner(spawn: Burnable['spawnfx']): void {
    this.spawnfx = spawn;
  }

  /** SpawnPrefab("smoke_plant") for StartWildfire, from the owning prefab. */
  SetSmokeSpawner(spawn: Burnable['spawnsmoke']): void {
    this.spawnsmoke = spawn;
  }

  /** Lua 139-147. */
  OverrideBurnFXBuild(build: string): void {
    for (const v of this.fxdata) {
      v.build = build;
    }
    for (const v of this.fxchildren) {
      v.SetBuild?.(build);
    }
  }

  /** Lua 149-156. */
  OverrideBurnFXFinalOffset(offs: number): void {
    for (const v of this.fxdata) {
      v.finaloffset = offs;
    }
    for (const v of this.fxchildren) {
      v.SetFinalOffset?.(offs);
    }
  }

  /** Lua 158-168. */
  OverrideBurnFXRadius(radius_levels: readonly number[] | undefined): void {
    for (const v of this.fxdata) {
      v.radius_levels = radius_levels;
    }
    for (const v of this.fxchildren) {
      if (v.components.firefx) {
        v.components.firefx.radius_levels = radius_levels;
        v.components.firefx.UpdateRadius();
      }
    }
  }

  /** Lua 171-173. An optional offset added on top of every AddBurnFX offset; Lua also takes `x, y, z`. */
  SetFXOffset(offset: { x: number; y: number; z: number } | undefined): void {
    // Lua 172: self.fxoffset = x ~= nil and (y ~= nil and z ~= nil and Vector3(x, y, z) or Vector3(x:Get())) or nil
    this.fxoffset = offset;
  }

  /** Lua 176-184. The level of any current or future burning effects. */
  SetFXLevel(level: number, percent?: number): void {
    // Lua 177: self.fxlevel = level
    this.fxlevel = level;
    // Lua 178: for i, v in ipairs(self.fxchildren) do
    for (const v of this.fxchildren) {
      if (
        // Lua 179: v.components.firefx ~= nil
        v.components.firefx !== undefined
      ) {
        // Lua 180: v.components.firefx:SetLevel(level)
        v.components.firefx.SetLevel(level);
        // Lua 181: v.components.firefx:SetPercentInLevel(percent or 1)
        v.components.firefx.SetPercentInLevel(percent ?? 1);
      }
    }
  }

  /**
   * Lua 186-198. The largest enabled light of the fire. Lua compares Light:GetCalculatedRadius, which the engine
   * derives from the light's radius, intensity and falloff; its formula is unknown, so this is the firefx's declared
   * radius, in DST units. A firefx with a level has its light enabled.
   */
  GetLargestLightRadius(): number | undefined {
    // Lua 187: local largestRadius = nil
    let largestRadius: number | undefined;
    // Lua 188: for i, v in ipairs(self.fxchildren) do
    for (const v of this.fxchildren) {
      // Lua 189: local light = v.components.firefx ~= nil and v.components.firefx.light ~= nil and v.components.firefx.light.Light or v.Light
      const light = v.components.firefx;
      if (
        // Lua 190: light ~= nil and light:IsEnabled()
        light !== undefined &&
        light.level !== undefined
      ) {
        // Lua 191: local radius = light:GetCalculatedRadius()
        const radius = light.current_radius;
        if (
          // Lua 192: largestRadius == nil or radius > largestRadius
          largestRadius === undefined ||
          radius > largestRadius
        ) {
          // Lua 193: largestRadius = radius
          largestRadius = radius;
        }
      }
    }
    // Lua 197: return largestRadius
    return largestRadius;
  }

  /** Lua 200-204. */
  GetDebugString(): string {
    return this.IsSmoldering()
      ? `SMOLDERING ${this.smoldertimeremaining?.toFixed(2)}`
      : this.IsBurning()
        ? 'BURNING'
        : 'NOT BURNING';
  }

  /** Lua 206-210. Removing the entity kills the fire without running the prefab's extinguish callback. */
  OnRemoveEntity(): void {
    // Lua 207: self:StopSmoldering()
    this.StopSmoldering();
    // Lua 208: self.fastextinguish = true
    this.fastextinguish = true;
    // Lua 209: self:KillFX()
    this.KillFX();
    // The entity's removal cancels its tasks.
    this.release();
  }

  /** Lua 251-289. */
  StartWildfire(): void {
    if (
      // Lua 252: not (self.burning or self.smoldering or self.inst:HasTag("fireimmune"))
      !(this.IsBurning() || this.IsSmoldering() || this.inst.hasTag('fireimmune')) &&
      !this.removedState.value
    ) {
      // Lua 253: self.smoldering = true
      this.SetSmoldering(true);
      // Lua 254-256
      this.onsmoldering?.(this.inst);
      // Lua 258-277: self.smoke = SpawnPrefab("smoke_plant"), following the only burn fx's symbol (with fxoffset) when
      // it has one and otherwise a child at the origin. The smoke spawner places it from that entry.
      // Lua 260: local fxdata1 = #self.fxdata == 1 and self.fxdata[1] or nil
      const fxdata1 = this.fxdata.length === 1 ? this.fxdata[0] : undefined;
      const fxoffset = this.fxoffset ?? { x: 0, y: 0, z: 0 };
      this.smoke = this.spawnsmoke?.(
        fxdata1?.follow === undefined
          ? undefined
          : { ...fxdata1, x: fxdata1.x + fxoffset.x, y: fxdata1.y + fxoffset.y, z: fxdata1.z + fxoffset.z },
      );
      // Lua 279-282: self.smoldertimeremaining = self.inst.components.propagator ~= nil and self.inst.components.propagator.flashpoint or math.random(TUNING.MIN_SMOLDER_TIME, TUNING.MAX_SMOLDER_TIME)
      this.smoldertimeremaining =
        this.inst.components.propagator !== undefined
          ? this.inst.components.propagator.flashpoint
          : MIN_SMOLDER_TIME + Math.floor(Math.random() * (MAX_SMOLDER_TIME - MIN_SMOLDER_TIME + 1));
      // Lua 284-287: self.smolder_task = self.inst:DoPeriodicTask(SMOLDER_TICK_TIME, SmolderUpdate, math.random() * SMOLDER_TICK_TIME, self)
      this.smolder_task.start(Math.random() * SMOLDER_TICK_TIME);
    }
  }

  /** Lua 338-340. */
  IsControlledBurn(): boolean {
    return this.controlled_burn !== undefined;
  }

  /** Lua 342-344. */
  GetControlledBurn(): ControlledBurn | undefined {
    return this.controlled_burn;
  }

  /** Lua 346-350. */
  StokeControlledBurn(): void {
    this.controlled_burn = undefined;
    this.stokeablefire = false;
    this.SetFXLevel(this.fxlevel, 1);
  }

  /** Lua 352-390. Burning damage is done in the propagator component, not here. */
  Ignite(immediate = false, source?: IgniteSource, doer?: IgniteSource): void {
    if (
      // Lua 354: not (self.burning or self.inst:HasTag("fireimmune"))
      !(this.IsBurning() || this.inst.hasTag('fireimmune')) &&
      !this.removedState.value
    ) {
      // Lua 356-367
      const controlled_burn_source = controlledBurner(doer) ?? controlledBurner(source);
      if (controlled_burn_source) {
        const skills = controlled_burn_source.components?.skilltreeupdater;
        this.controlled_burn = {
          duration_creature: skills?.IsActivated('willow_controlled_burn_2') ? 3 : undefined,
          damage: skills?.IsActivated('willow_controlled_burn_3') ? 1.5 : undefined,
        };
        this.stokeablefire = !this.inst.components.health;
      } else {
        this.controlled_burn = undefined;
        this.stokeablefire = false;
      }
      // Lua 369: self:StopSmoldering()
      this.StopSmoldering();
      // Lua 371: self.burning = true
      this.SetBurning(true);
      // Lua 372: self.inst:ListenForEvent("death", OnKilled)
      this.stopDeath = this.inst.ListenForEvent?.('death', () => OnKilled(this.inst));
      // Lua 373: self:SpawnFX(immediate)
      this.SpawnFX(immediate);
      // Lua 375: self.inst:PushEvent("onignite", { source = source, doer = doer })
      this.inst.PushEvent?.('onignite', { source, doer });
      if (
        // Lua 376: self.onignite ~= nil
        this.onignite !== undefined
      ) {
        // Lua 377: self.onignite(self.inst, source, doer)
        this.onignite(this.inst, source, doer);
      }
      if (
        // Lua 380: self.inst.components.fueled ~= nil and not self.ignorefuel
        this.fueled !== undefined &&
        !this.ignorefuel
      ) {
        // Lua 381: self.inst.components.fueled:StartConsuming()
        this.fueled.StartConsuming();
      }
      if (
        // Lua 384: self.inst.components.propagator ~= nil
        this.inst.components.propagator !== undefined
      ) {
        // Lua 385: self.inst.components.propagator:StartSpreading(source)
        this.inst.components.propagator.StartSpreading(source);
      }
      // Lua 388: self:ExtendBurning()
      this.ExtendBurning();
    }
  }

  /** Lua 392-396. */
  CalculateControlledBurnDuration(): number | undefined {
    if (this.controlled_burn?.duration_creature && this.inst.components.health) {
      return this.controlled_burn.duration_creature;
    }
    return undefined;
  }

  /** Lua 399-404. */
  ExtendBurning(): void {
    // Lua 400-403: cancel self.task, then DoneBurning after self.burntime (times a controlled burn's duration), if any
    this.erosion.stop();
    if (this.burntime !== undefined) {
      this.task.start(this.burntime * (this.CalculateControlledBurnDuration() ?? 1));
    } else {
      this.task.stop();
    }
  }

  /** Lua 406-415. */
  LongUpdate(dt: number): void {
    void dt;
    if (this.IsBurning()) {
      if (this.task.snapshot.value.status === 'scheduled' || this.erosion.snapshot.value.status === 'scheduled') {
        this.task.stop();
        this.erosion.stop();
        DoneBurning(this.inst, this);
      }
    }
  }

  scheduleErosion(seconds: number) {
    this.task.stop();
    this.erosion.start(seconds);
  }
  /** Lua 417-429. */
  SmotherSmolder(smotherer?: Smotherer): void {
    // Lua 418-427
    if (smotherer) {
      const c = smotherer.components;
      if (c.finiteuses) {
        c.finiteuses.Use();
      } else if (c.stackable) {
        c.stackable.Get().Remove();
      } else if (c.health && c.combat) {
        c.health.DoFireDamage(3, undefined, true);
        smotherer.PushEvent?.('burnt', undefined);
      }
    }
    // Lua 428: self:StopSmoldering(-1) -- After you smother something, it has a bit of forgiveness before it will light again
    this.StopSmoldering(-1);
  }

  /** Lua 431-452. `heatpct` is the share of the flashpoint the propagator's heat restarts from. */
  StopSmoldering(heatpct?: number): void {
    if (
      // Lua 432: self.smoldering
      this.IsSmoldering()
    ) {
      if (
        // Lua 433: self.smoke ~= nil
        this.smoke !== undefined
      ) {
        // Lua 434-435: self.smoke.SoundEmitter:KillSound("smolder"); self.smoke:Remove()
        this.smoke.Remove();
        this.smoke = undefined;
      }
      // Lua 437: self.smoldering = false
      this.SetSmoldering(false);
      // Lua 438-441: self.smolder_task:Cancel(); self.smolder_task = nil
      this.smolder_task.stop();
      // Lua 442: self.smoldertimeremaining = nil
      this.smoldertimeremaining = undefined;
      if (
        // Lua 444: self.inst.components.propagator ~= nil
        this.inst.components.propagator !== undefined
      ) {
        // Lua 445: self.inst.components.propagator:StopSpreading(true, heatpct)
        this.inst.components.propagator.StopSpreading(true, heatpct);
      }
      // Lua 448-450
      this.onstopsmoldering?.(this.inst);
    }
  }

  /** Lua 454-494. */
  Extinguish(resetpropagator = false, heatpct?: number, smotherer?: Smotherer): void {
    // Lua 455: self:StopSmoldering(heatpct)
    this.StopSmoldering(heatpct);
    // Lua 457-463
    if (smotherer) {
      const c = smotherer.components;
      if (c.finiteuses) {
        c.finiteuses.Use();
      } else if (c.stackable) {
        c.stackable.Get().Remove();
      }
    }
    if (
      // Lua 465: self.burning
      this.IsBurning()
    ) {
      // Lua 466-469: self.task:Cancel(); self.task = nil
      // A burn timer that already ran out (DoneBurning) keeps its expired snapshot, which `phase` reads as burnt.
      if (this.task.snapshot.value.status === 'scheduled') {
        this.task.stop();
      }
      // Lua 471: self.inst:RemoveEventCallback("death", OnKilled)
      this.erosion.stop();
      this.stopDeath?.();
      this.stopDeath = undefined;
      if (
        // Lua 473: self.inst.components.propagator ~= nil
        this.inst.components.propagator !== undefined
      ) {
        if (
          // Lua 474: resetpropagator
          resetpropagator
        ) {
          // Lua 475: self.inst.components.propagator:StopSpreading(true, heatpct)
          this.inst.components.propagator.StopSpreading(true, heatpct);
        } else {
          // Lua 477: self.inst.components.propagator:StopSpreading()
          this.inst.components.propagator.StopSpreading();
        }
      }
      // Lua 481-482
      this.controlled_burn = undefined;
      this.stokeablefire = false;
      // Lua 484: self.burning = false
      this.SetBurning(false);
      // Lua 485: self:KillFX()
      this.KillFX();
      if (
        // Lua 486: self.inst.components.fueled ~= nil and not self.ignorefuel
        this.fueled !== undefined &&
        !this.ignorefuel
      ) {
        // Lua 487: self.inst.components.fueled:StopConsuming()
        this.fueled.StopConsuming();
      }
      if (
        // Lua 489: self.onextinguish ~= nil
        this.onextinguish !== undefined
      ) {
        // Lua 490: self.onextinguish(self.inst)
        this.onextinguish(this.inst);
      }
      // Lua 492: self.inst:PushEvent("onextinguish")
      this.inst.PushEvent?.('onextinguish', undefined);
    }
  }

  /** Lua 496-542. */
  SpawnFX(immediate = false): void {
    // Lua 497: self:KillFX()
    this.KillFX();
    // Lua 499-501: a nil fxdata gets a default entry; the constructor's fxdata is never nil.
    // Lua 503: local fxoffset = self.fxoffset or Vector3(0, 0, 0)
    const fxoffset = this.fxoffset ?? { x: 0, y: 0, z: 0 };
    // Lua 504: for k, v in pairs(self.fxdata) do
    for (const v of this.fxdata) {
      // Lua 505-532: local fx = v.prefab ~= nil and SpawnPrefab(v.prefab) or nil, scaled by v.scale and parented or
      // following v.follow at the offset. The fx spawner places it from the entry with fxoffset added.
      // Lua 507-515: the spawner receives the build, offset and scale.
      const fx = this.spawnfx?.({ ...v, x: v.x + fxoffset.x, y: v.y + fxoffset.y, z: v.z + fxoffset.z });
      if (
        // Lua 506: fx ~= nil
        fx !== undefined
      ) {
        // Lua 533: fx.persists = false (the spawner's fx are not saved)
        // Lua 534: table.insert(self.fxchildren, fx)
        this.fxchildren.push(fx);
        if (
          // Lua 535: fx.components.firefx ~= nil
          fx.components.firefx !== undefined
        ) {
          // Lua 536
          fx.components.firefx.radius_levels = v.radius_levels;
          // Lua 537: fx.components.firefx:SetLevel(self.fxlevel, immediate, self.controlled_burn)
          fx.components.firefx.SetLevel(this.fxlevel, immediate, this.controlled_burn);
          // Lua 538: fx.components.firefx:AttachLightTo(self.inst)
          fx.components.firefx.AttachLightTo(this.inst);
        }
      }
    }
  }

  /** Lua 546-558. */
  FixFX(): void {
    const fxoffset = this.fxoffset ?? { x: 0, y: 0, z: 0 };
    for (const fx of this.fxchildren) {
      if (fx.FollowSymbol) {
        for (const v of this.fxdata) {
          if (v.prefab === fx.prefab && v.follow !== undefined) {
            fx.FollowSymbol(this.inst, v.follow, v.x + fxoffset.x, v.y + fxoffset.y, v.z + fxoffset.z, v.followlayered);
            break;
          }
        }
      }
    }
  }

  /** Lua 560-573. */
  KillFX(): void {
    // Lua 561: for i = #self.fxchildren, 1, -1 do
    for (let i = this.fxchildren.length - 1; i >= 0; i--) {
      // Lua 562: local fx = self.fxchildren[i]
      const fx = this.fxchildren[i];
      if (
        // Lua 563: fx.components.firefx ~= nil and fx.components.firefx:Extinguish(self.fastextinguish)
        fx.components.firefx !== undefined &&
        fx.components.firefx.Extinguish(this.fastextinguish)
      ) {
        // Lua 566-567: remove once the pst animation has finished (fx:ListenForEvent("animover", fx.Remove)), with
        // a timed fallback in case it goes asleep.
        fx.RemoveOnAnimOver();
      } else {
        // Lua 569: fx:Remove()
        fx.Remove();
      }
      // Lua 571: table.remove(self.fxchildren, i)
      this.fxchildren.splice(i, 1);
    }
  }

  /** Lua 575-582. */
  HasEndothermicHeat(): boolean {
    for (const v of this.fxchildren) {
      if (v.components.heater?.IsEndothermic()) {
        return true;
      }
    }
    return false;
  }

  /** Lua 584-591. */
  HasExothermicHeat(): boolean {
    for (const v of this.fxchildren) {
      if (v.components.heater?.IsExothermic()) {
        return true;
      }
    }
    return false;
  }

  /** Lua 593-604. */
  OnRemoveFromEntity(): void {
    if (this.removedState.value) {
      return;
    }
    // Lua 596: self:Extinguish()
    this.Extinguish();
    // Lua 597-600: self.task:Cancel(); self.task = nil
    this.task.stop();
    // Lua 601: self.inst:RemoveTag("canlight")
    this.inst.removeTag('canlight');
    // Lua 602: self.inst:RemoveTag("nolight")
    this.inst.removeTag('nolight');
    // Lua 603: self.inst:RemoveTag("burnableignorefuel")
    this.inst.removeTag('burnableignorefuel');
    this.release();
  }

  /** Tears the component down while the entity stays: OnRemoveFromEntity. */
  dispose(): void {
    this.OnRemoveFromEntity();
  }

  /** Advance the burnable's own scheduler, when it was made without the scene's. */
  Update(dt: number): void {
    if (this.removedState.value || !Number.isFinite(dt) || dt <= 0) {
      return;
    }
    if (this.ownsScheduler) {
      this.scheduler.advance(dt);
    }
  }

  /** StartUpdatingComponent of each fx child's firefx. */
  UpdateFX(dt: number): void {
    for (const fx of this.fxchildren) {
      fx.components.firefx?.OnUpdate(dt);
    }
  }

  /** Stops the timers and releases the spawners, the phase memo and an owned scheduler. */
  private release(): void {
    if (this.removedState.value) {
      return;
    }
    this.removedState.set(true);
    this.stopDeath?.();
    this.stopDeath = undefined;
    this.erosion.stop();
    this.task.stop();
    this.smolder_task.stop();
    this.spawnfx = undefined;
    this.spawnsmoke = undefined;
    this.phaseMemo.dispose();
    if (this.ownsScheduler) {
      this.scheduler.dispose();
    }
  }
}
