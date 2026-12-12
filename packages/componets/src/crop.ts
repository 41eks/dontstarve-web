import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import {
  createMemo,
  createSignal,
  peekWorldContent,
  readonlySignal,
  WorldContentKey,
  type ReadonlySignal,
  type WorldContentValues,
} from '../../signals/src';
import type { DerivedTags } from './derivedTags';
import type { GameTimeScheduler } from './gameTimeScheduler';
import type { LuaFn } from './luaFn';
import { ComponentTimer, type TimerSnapshot } from './timer';

// tuning.lua (total_day_time = 480).
const MIN_CROP_GROW_TEMP = 5;
const CROP_RAIN_BONUS = 3;
const CROP_DARK_WITHER_TIME = 480 * 1.5;
const SPRING_GROWTH_MODIFIER = 0.75;
/** Lua 112 / TUNING.DAYLIGHT_SEARCH_RANGE, in DST units. */
const DAYLIGHT_SEARCH_RANGE = 30;
/** Lua 113. */
const CANGROW_TAGS: readonly string[] = Object.freeze(['daylight', 'lightsource']);
/** Resume / StartGrowing: `local dt = 2`, the period of the DoPeriodicTask that grows the crop. */
const GROW_PERIOD = 2;

const READY_TAGS: readonly string[] = Object.freeze(['readyforharvest']);
const NOT_READY_TAGS: readonly string[] = Object.freeze(['notreadyforharvest']);

/** A light DoGrow finds by its daylight and lightsource tags: inst.Light and the distance to the crop. */
export interface CropLightSource {
  /** inst.Light; its radius stands in for Light:GetCalculatedRadius, in world units. */
  readonly light: { peek(): { readonly radius: number } | undefined };
  GetDistanceSqToPoint(point: ReadonlyVector3): number;
}

/** The farm plot that planted the crop: grower:RemoveCrop once it is harvested, and whether the plot burns. */
export interface CropGrower<Inst> {
  isValid(): boolean;
  readonly components: {
    readonly grower?: { RemoveCrop(crop: Inst): void };
    readonly burnable?: { IsBurning(): boolean };
  };
}

/** The harvested product: SpawnPrefab's inst. */
export interface CropProduct {
  readonly prefab: string;
  readonly components: {
    readonly cookable?: { readonly product?: unknown };
    readonly inventoryitem?: { InheritWorldWetnessAtTarget(target: object): void };
  };
  remove(): unknown;
}

/** What crop.lua spawns in the crop's world. */
export interface CropWorld<Product> {
  /** SpawnPrefab(prefab); undefined when the prefab does not exist. */
  spawn(prefab: string): Product | undefined;
  /** product.Transform:SetPosition(x, y, z) of a product just spawned: it is set down in the world there. */
  place(product: Product, position: ReadonlyVector3): void;
}

/** The harvester whose inventory receives the product. */
export interface CropHarvester<Product> {
  readonly components: {
    readonly inventory: { GiveItem(item: Product, srcPos?: ReadonlyVector3): unknown };
  };
}

/** The fertilizer crop:Fertilize applies, and the doer whose SoundEmitter plays its sound. */
export interface CropFertilizer {
  readonly components: {
    readonly fertilizer?: { readonly fertilizervalue: number; readonly fertilize_sound?: string };
  };
}
export interface CropFertilizerDoer {
  readonly SoundEmitter?: { PlaySound(path: string): void };
}

/** What components/crop.lua reads from its inst. */
export interface CropInst {
  hasTag(tag: string): boolean;
  readonly isRemoved?: boolean;
  readonly position: ReadonlyVector3;
  getPosition(): import('three').Vector3;
  remove(): unknown;
  readonly AnimState: { PlayAnimation(name: string, loop?: boolean): void; SetPercent(name: string, p: number): void };
  readonly TheSim: {
    FindEntities(position: ReadonlyVector3, radius: number, mustTags?: readonly string[]): readonly unknown[];
  };
  readonly components: {
    readonly burnable?: { IsBurning(): boolean; StopSmoldering(): void };
    readonly witherable?: { ForceWither(): void };
    readonly rainimmunity?: unknown;
  };
}

export interface CropSave {
  prefab?: string;
  percent: number;
  rate: number;
  matured: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** TheWorld.state.<key>, read when the Lua reads it; the crop lives in a bound world. */
function worldState<K extends WorldContentKey>(key: K): WorldContentValues[K] {
  const value = peekWorldContent(key);
  if (value === undefined) {
    throw new Error(`crop reads TheWorld.state.${key}, which no world binds`);
  }
  return value;
}

function isLightSource(entity: unknown): entity is CropLightSource {
  return typeof entity === 'object' && entity !== null && 'light' in entity && 'GetDistanceSqToPoint' in entity;
}

/**
 * components/crop.lua, from `pnpm extract:lua --scaffold components/crop.lua`: a crop on a farm plot grows by its rate
 * every 2 seconds of game time while it is day, near a light or forced, matures into its product and is harvested.
 * The `matured` setter's readyforharvest / notreadyforharvest tags are derived from `matured`.
 */
export class Crop<
  Inst extends CropInst = CropInst,
  Product extends CropProduct = CropProduct,
  Harvester extends CropHarvester<Product> = CropHarvester<Product>,
> implements DerivedTags
{
  readonly inst: Inst;
  product_prefab?: string;
  growthpercent = 0;
  rate = 1 / 120;
  private readonly maturedState = createSignal(false);
  onmatured?: LuaFn<[inst: Inst]>;
  onwithered?: LuaFn<[inst: Inst]>;
  onharvest?: LuaFn<[inst: Inst, product: Product | undefined, harvester: Harvester | undefined]>;
  cantgrowtime = 0;
  /** crop.grower: the farm plot StartGrowing (or grower:OnLoad) names. */
  grower?: CropGrower<Inst>;
  readonly derivedTags: ReadonlySignal<readonly string[]>;
  /** self.task: the periodic grow task while it runs, as a read-only timer view. */
  readonly task: ReadonlySignal<ReadonlySignal<TimerSnapshot> | undefined>;
  private readonly taskState = createSignal<ReadonlySignal<TimerSnapshot> | undefined>(undefined);
  private growTimer?: ComponentTimer;
  private readonly scheduler: GameTimeScheduler;
  private readonly world: CropWorld<Product>;

  constructor(inst: Inst, scheduler: GameTimeScheduler, world: CropWorld<Product>) {
    this.inst = inst;
    this.scheduler = scheduler;
    this.world = world;
    this.derivedTags = readonlySignal(createMemo(() => (this.maturedState.get() ? READY_TAGS : NOT_READY_TAGS)));
    this.task = readonlySignal(this.taskState);
  }

  /** self.matured; its setter (onmatured, Lua 3-11) is the derived tags. */
  get matured(): boolean {
    return this.maturedState.value;
  }
  set matured(matured: boolean) {
    this.maturedState.set(matured);
  }

  /** Lua 30-33: the derived tags leave with the component. Lua cancels no task here. */
  OnRemoveFromEntity(): void {}

  /** inst:Remove cancels the inst's tasks, the grow task among them. */
  OnRemoveEntity(): void {
    this.cancelTask();
  }

  SetOnMatureFn(fn: LuaFn<[inst: Inst]> | undefined): void {
    this.onmatured = fn;
  }

  SetOnWitheredFn(fn: LuaFn<[inst: Inst]> | undefined): void {
    this.onwithered = fn;
  }

  SetOnHarvestFn(
    fn: LuaFn<[inst: Inst, product: Product | undefined, harvester: Harvester | undefined]> | undefined,
  ): void {
    this.onharvest = fn;
  }

  OnSave(): CropSave {
    return {
      ...(this.product_prefab === undefined ? {} : { prefab: this.product_prefab }),
      percent: this.growthpercent,
      rate: this.rate,
      matured: this.matured,
    };
  }

  OnLoad(data: Partial<CropSave> | undefined): void {
    if (data !== undefined) {
      this.product_prefab = data.prefab ?? this.product_prefab;
      this.growthpercent = data.percent === undefined ? this.growthpercent : clamp(data.percent, 0, 1);
      this.rate = data.rate ?? this.rate;
      if (data.matured !== undefined) {
        this.matured = data.matured;
      }
    }

    if (!this.inst.hasTag('withered')) {
      this.DoGrow(0);
      if (this.product_prefab !== undefined && this.matured) {
        this.inst.AnimState.SetPercent('grow_pst', 1);
        this.onmatured?.(this.inst);
      }
    }
  }

  /** Lua 79-83: a crop no farm plot restores (grower:OnLoad resumes its own) starts growing again. */
  LoadPostPass(): void {
    if (this.grower === undefined) {
      this.Resume();
    }
  }

  Fertilize(fertilizer: CropFertilizer, doer?: CropFertilizerDoer): boolean | undefined {
    this.inst.components.burnable?.StopSmoldering();

    if (!(worldState(WorldContentKey.Season).season === 'winter' && worldState(WorldContentKey.Temperature) <= 0)) {
      const component = fertilizer.components.fertilizer;
      if (component !== undefined) {
        if (doer?.SoundEmitter !== undefined && component.fertilize_sound !== undefined) {
          doer.SoundEmitter.PlaySound(component.fertilize_sound);
        }
        this.growthpercent = clamp(this.growthpercent + component.fertilizervalue * this.rate, 0, 1);
      }
      this.showGrowth();
      return true;
    }
    return undefined;
  }

  GetWorldGrowthRateMultiplier(): number {
    if (worldState(WorldContentKey.Temperature) < MIN_CROP_GROW_TEMP) {
      return 0;
    }
    if (worldState(WorldContentKey.PrecipType) === 'rain' && this.inst.components.rainimmunity === undefined) {
      return 1 + CROP_RAIN_BONUS * worldState(WorldContentKey.PrecipitationRate);
    }
    if (worldState(WorldContentKey.Season).season === 'spring') {
      return 1 + SPRING_GROWTH_MODIFIER / 3;
    }
    return 1;
  }

  DoGrow(dt: number, nowither?: boolean): boolean {
    if (!this.inst.hasTag('withered') && this.growthpercent < 1) {
      let shouldgrow = nowither || worldState(WorldContentKey.Cycle) !== 'night';
      if (!shouldgrow) {
        const position = this.inst.position;
        for (const v of this.inst.TheSim.FindEntities(position, dstUnitsToWorld(DAYLIGHT_SEARCH_RANGE), CANGROW_TAGS)) {
          // Light:GetCalculatedRadius is the engine's; the declared radius stands in for it.
          const lightrad = isLightSource(v) ? (v.light.peek()?.radius ?? 0) * 0.7 : 0;
          if (isLightSource(v) && v.GetDistanceSqToPoint(position) < lightrad * lightrad) {
            shouldgrow = true;
            break;
          }
        }
      }
      if (shouldgrow) {
        const temp_rate = this.GetWorldGrowthRateMultiplier();
        this.growthpercent = clamp(this.growthpercent + dt * this.rate * temp_rate, 0, 1);
        this.cantgrowtime = 0;
      } else {
        this.cantgrowtime = this.cantgrowtime + dt;
        if (this.cantgrowtime > CROP_DARK_WITHER_TIME && this.inst.components.witherable !== undefined) {
          this.inst.components.witherable.ForceWither();
          if (this.inst.hasTag('withered')) {
            return false;
          }
        }
      }

      this.showGrowth();
      return true;
    }
    return false;
  }

  // Lua 168-172. Not ported: the debug string.
  // GetDebugString(): unknown {
  //   Lua 169-171: return (self.inst:HasTag("withered") and "WITHERED")
  //     or (self.matured and string.format("[%s] DONE", tostring(self.product_prefab)))
  //     or string.format("[%s] %.2f%% (done in %.2f) darkwither: %.2f", tostring(self.product_prefab), self.growthpercent, (1 - self.growthpercent) / self.rate, TUNING.CROP_DARK_WITHER_TIME - self.cantgrowtime)
  //   return TODO<unknown>(169);
  // }

  Resume(): void {
    if (!(this.matured || this.inst.hasTag('withered'))) {
      this.inst.AnimState.SetPercent('grow', this.growthpercent);
      this.startTask();
    }
  }

  StartGrowing(prod: string, grow_time: number, grower?: CropGrower<Inst>, percent?: number): void {
    this.product_prefab = prod;
    this.rate = 1 / grow_time;
    this.growthpercent = clamp(percent ?? 0, 0, 1);
    this.inst.AnimState.SetPercent('grow', this.growthpercent);
    this.grower = grower;
    this.startTask();
  }

  /** Lua's `return true, product`, or nothing when there is nothing to harvest. */
  Harvest(harvester?: Harvester): [harvested: true, product: Product | undefined] | undefined {
    if (!(this.matured || this.inst.hasTag('withered'))) {
      return undefined;
    }
    let product: Product | undefined;
    // `grower ~= nil and grower burns or inst burns`: Lua's `and` binds tighter than its `or`.
    if (
      (this.grower !== undefined && this.grower.components.burnable?.IsBurning()) ||
      this.inst.components.burnable?.IsBurning()
    ) {
      const temp = this.world.spawn(this.product_prefab!);
      const cooked = temp?.components.cookable?.product;
      product = this.world.spawn(typeof cooked === 'string' ? cooked : 'seeds_cooked');
      temp?.remove();
    } else {
      product = this.world.spawn(this.product_prefab!);
    }

    this.onharvest?.(this.inst, product, harvester);

    if (product !== undefined) {
      product.components.inventoryitem?.InheritWorldWetnessAtTarget(this.inst);

      if (harvester !== undefined) {
        harvester.components.inventory.GiveItem(product, this.inst.getPosition());
      } else {
        // just drop the thing (happens if you haunt the fully grown crop)
        this.world.place(product, this.inst.position);
      }
      // Not ported (Lua 224): profile stats.
      //   ProfileStatsAdd("grown_"..product.prefab)
    }

    this.matured = false;
    this.growthpercent = 0;
    this.product_prefab = undefined;

    const grower = this.grower;
    if (grower !== undefined && grower.isValid() && grower.components.grower !== undefined) {
      grower.components.grower.RemoveCrop(this.inst);
      this.grower = undefined;
    } else {
      this.inst.remove();
    }

    return [true, product];
  }

  Mature(): void {
    if (this.product_prefab !== undefined && !(this.matured || this.inst.hasTag('withered'))) {
      this.matured = true;
      this.onmatured?.(this.inst);
    }
  }

  MakeWithered(): void {
    this.cancelTask();
    this.matured = false;
    this.product_prefab = 'cutgrass';
    this.growthpercent = 0;
    this.rate = 0;
    this.inst.AnimState.PlayAnimation('picked');
    // Not ported (Lua 261-264): MakeMediumBurnable / MakeSmallPropagator are prefab helpers; plant_normal is already
    // burnable (MakeSmallBurnable), so this branch never runs for a ported crop.
    //   if self.inst.components.burnable == nil then
    //       MakeMediumBurnable(self.inst)
    //       MakeSmallPropagator(self.inst)
    //   end
    // Not ported (Lua 265-267): halloweenmoonmutable is not ported.
    //   if self.inst.components.halloweenmoonmutable ~= nil then
    //       self.inst:RemoveComponent("halloweenmoonmutable")
    //   end
    this.onwithered?.(this.inst);
  }

  IsReadyForHarvest(): boolean {
    return this.matured;
  }

  LongUpdate(dt: number): void {
    this.DoGrow(dt);
  }

  /** The tail DoGrow and Fertilize share: show the growth, or mature at 100% and stop the task. */
  private showGrowth(): void {
    if (this.growthpercent < 1) {
      this.inst.AnimState.SetPercent('grow', this.growthpercent);
    } else {
      this.inst.AnimState.PlayAnimation('grow_pst');
      this.Mature();
      this.cancelTask();
    }
  }

  /** `self.task = self.inst:DoPeriodicTask(dt, _DoGrow, nil, self, dt)`, cancelling the previous task. */
  private startTask(): void {
    this.cancelTask();
    const timer = new ComponentTimer(this.scheduler, () => {
      if (this.growTimer !== timer || this.inst.isRemoved) {
        return;
      }
      // Periodic: the next period is armed before the callback runs.
      timer.start(GROW_PERIOD);
      // Lua 176-178 _DoGrow.
      this.DoGrow(GROW_PERIOD);
    });
    this.growTimer = timer;
    this.taskState.set(timer.snapshot);
    timer.start(GROW_PERIOD);
  }

  private cancelTask(): void {
    this.growTimer?.stop();
    this.growTimer = undefined;
    this.taskState.set(undefined);
  }
}
