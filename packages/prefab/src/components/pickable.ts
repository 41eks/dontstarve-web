import type { Vector3 } from 'three';
import {
  createMemo,
  createSignal,
  getBoundWatchWorldContent,
  readonlySignal,
  type Memo,
  type ReadonlySignal,
} from '@dontstarve-web/signals';
import type { PickActor, PickableComponent } from '@dontstarve-web/stategraphs/pick';
import { ItemEntity } from '@dontstarve-web/inventory';
import type { Burnable } from '../../../componets/src/burnable';
import { NO_TAGS, type DerivedTags } from '../../../componets/src/derivedTags';
import type { LootDropper, LootEntity } from '../../../componets/src/lootdropper';
import type { LuaFn } from '../../../componets/src/luaFn';
import type { Witherable } from '../../../componets/src/witherable';
import { GROUND_ITEM_DEFINITIONS } from '../groundItems';
import { SpringGrowthMod } from '../simutil';
import type { SoundEventPath } from '../sound';
import type { PrefabWorldContext } from '../worldContext';
import { ComponentTimer } from './timer';

/** EntityScript services used by pickable.lua; components and tags stay on the inst. */
export interface PickableInst {
  readonly prefab?: string;
  readonly components: {
    pickable?: unknown;
    burnable?: Burnable;
    witherable?: Witherable;
    lootdropper?: Pick<LootDropper, 'GenerateLoot' | 'SpawnLootPrefab'>;
    readonly rainimmunity?: unknown;
  };
  readonly worldServices?: Pick<Partial<PrefabWorldContext>, 'getWatchWorldContent' | 'spawnGroundItem'>;
  getPosition(): Vector3;
  hasTag(tag: string): boolean;
  onRemove(remove: () => void): () => void;
  remove(): void;
  PushEvent(name: 'picked', data: unknown): void;
}

/** The save record's names for what OnSave writes; `regrowSeconds` is `time`, or `pause_time` while paused. */
export interface PickableSaveState {
  picked?: boolean;
  /** pickable.lua OnSave includes this only when interaction is enabled. */
  caninteractwith?: true;
  regrowSeconds?: number;
  paused?: boolean;
  transplanted?: boolean;
  cyclesLeft?: number;
  maxCycles?: number;
  protectedCycles?: number;
}

type PickableFn<Args extends readonly unknown[] = [], R = void> = LuaFn<[inst: PickableInst, ...args: Args], R>;

/** Lua 95-97. */
function OnRegen(self: Pickable): void {
  // Lua 96: inst.components.pickable:Regen()
  self.Regen();
}

/**
 * Lua 33-81: components/pickable.lua `Pickable`. Its property setters only add and remove `pickable`, `barren` and
 * `quickpick` with the fields, so the tags are derived from them.
 *
 * Not ported: useexternaltimer and its regen timer functions, which no prefab sets (Lua 63-70 and every branch on
 * it); jostlepick, droppicked and dropheight, which only berrybush_juicy sets (Lua 25-31, 49, 53-54, 460-470); and
 * stuck, which only atrium_gate sets (Lua 303, 331, 536, 595-601).
 */
export class Pickable implements PickableComponent, DerivedTags {
  private readonly inst: PickableInst;
  private readonly canbepickedState = createSignal(false);
  private readonly caninteractwithState = createSignal(true);
  private readonly cyclesLeftState = createSignal<number | undefined>(undefined);
  private readonly quickpickState = createSignal(false);
  private readonly removedState = createSignal(false);
  private readonly derivedTagsMemo: Memo<readonly string[]>;
  readonly derivedTags: ReadonlySignal<readonly string[]>;
  regentime?: number;
  baseregentime?: number;
  product?: string;
  onregenfn?: PickableFn;
  /** Lua 553: `picker` is the entity that picks; nil for a pick that has none. */
  onpickedfn?: PickableFn<[picker: PickActor | undefined, loot: LootEntity | LootEntity[] | undefined]>;
  makeemptyfn?: PickableFn;
  makebarrenfn?: PickableFn<[wasempty: boolean]>;
  makefullfn?: PickableFn;
  ontransplantfn?: PickableFn;
  getregentimefn?: PickableFn<[], number>;
  max_cycles?: number;
  transplanted = false;
  numtoharvest = 1;
  wildfirestarter = false;
  paused = false;
  protected_cycles?: number;
  /** self.task with its targettime while it runs, and self.pause_time while it is paused. */
  readonly task = new ComponentTimer(() => OnRegen(this));
  picksound?: string;
  remove_when_picked = false;
  use_lootdropper_for_product = false;
  /**
   * OnSave writes caninteractwith unless donotsavecaninteractwithstate. Reloading it only matters to a prefab whose fn
   * turns interaction off; that prefab sets this, and the other prefabs' save records have no such key.
   */
  savesCanInteractWith = false;
  private springGrowthMod?: (seconds: number) => number;

  constructor(inst: PickableInst) {
    // Lua 34: self.inst = inst
    this.inst = inst;
    // Lua 75-81
    this.derivedTagsMemo = createMemo(() => {
      if (this.removedState.get()) {
        return NO_TAGS;
      }
      const tags: string[] = [];
      // Lua 2: self.canbepicked and self.caninteractwith
      if (this.canbepickedState.get() && this.caninteractwithState.get()) {
        tags.push('pickable');
      }
      // Lua 10: cyclesleft == 0
      if (this.cyclesLeftState.get() === 0) {
        tags.push('barren');
      }
      // Lua 18: quickpick
      if (this.quickpickState.get()) {
        tags.push('quickpick');
      }
      return Object.freeze(tags);
    });
    this.derivedTags = readonlySignal(this.derivedTagsMemo);
  }

  get canbepicked(): boolean {
    return this.canbepickedState.value;
  }
  set canbepicked(value: boolean) {
    this.canbepickedState.set(value);
  }
  get caninteractwith(): boolean {
    return this.caninteractwithState.value;
  }
  set caninteractwith(value: boolean) {
    this.caninteractwithState.set(value);
  }
  get cycles_left(): number | undefined {
    return this.cyclesLeftState.value;
  }
  set cycles_left(value: number | undefined) {
    this.cyclesLeftState.set(value);
  }
  get quickpick(): boolean {
    return this.quickpickState.value;
  }
  set quickpick(value: boolean) {
    this.quickpickState.set(value);
  }

  /** Lua 83-93. */
  OnRemoveFromEntity(): void {
    // Lua 85: self.task:Cancel()
    this.task.Cancel();
    // Lua 89-92: the derived tags go with the component.
    this.removedState.set(true);
    this.derivedTagsMemo.dispose();
  }

  // /** Lua 99-123. */
  // LongUpdate(dt: number): void {
  //   void [dt];
  //   if (
  //     // Lua 100: not self.paused and self.targettime ~= nil and not self.inst:HasTag("withered")
  //     !(
  //       // JS draft: this.paused.value
  //       TODO<boolean>(100)
  //     ) &&
  //     // JS draft: (this.targettime !== undefined)
  //     TODO<unknown>(100) !== undefined &&
  //     !this.inst.hasTag('withered')
  //   ) {
  //     if (
  //       // Lua 101: not self.useexternaltimer
  //       !(
  //         // JS draft: this.useexternaltimer
  //         TODO<boolean>(101)
  //       )
  //     ) {
  //       if (
  //         // Lua 102: self.task ~= nil
  //         // JS draft: (this.task !== undefined)
  //         TODO<unknown>(102) !== undefined
  //       ) {
  //         // Lua 103: self.task:Cancel()
  //         // JS draft: this.task!.Cancel();
  //         TODO<void>(103);
  //         // Lua 104: self.task = nil
  //         // JS draft: this.task = undefined;
  //         TODO<void>(104);
  //       }
  //       // Lua 106: local time = GetTime()
  //       let time = TODO<number>(106);
  //       if (
  //         // Lua 107: self.targettime > time + dt
  //         // JS draft: (this.targettime > (time + dt))
  //         TODO<number>(107) >
  //         time + dt
  //       ) {
  //         // Lua 109: local time_to_pickable = self.targettime - time - dt
  //         // JS draft: let time_to_pickable = ((this.targettime - time) - dt);
  //         let time_to_pickable = TODO<number>(109) - time - dt;
  //         void [time_to_pickable];
  //         // Lua 110: time_to_pickable = SpringGrowthMod(time_to_pickable)
  //         time_to_pickable = TODO<number>(110);
  //         // Lua 111: self.task = self.inst:DoTaskInTime(time_to_pickable, OnRegen)
  //         // JS draft: this.task = this.inst.DoTaskInTime(time_to_pickable, OnRegen);
  //         TODO<void>(111);
  //         // Lua 112: self.targettime = time + time_to_pickable
  //         // JS draft: this.targettime = (time + time_to_pickable);
  //         TODO<void>(112);
  //       } else {
  //         // Lua 115: self:Regen()
  //         this.Regen();
  //       }
  //     } else {
  //       // Lua 118: local time_to_pickable = self.getregentimertime(self.inst) - dt
  //       let time_to_pickable = TODO<unknown>(118);
  //       void [time_to_pickable];
  //       // Lua 119: time_to_pickable = SpringGrowthMod(time_to_pickable)
  //       time_to_pickable = TODO<unknown>(119);
  //       // Lua 120: self.setregentimertime(self.inst, time_to_pickable)
  //       TODO<void>(120);
  //     }
  //   }
  // }

  // /** Lua 125-127. */
  // IsWildfireStarter(): boolean {
  //   // Lua 126: return self.wildfirestarter == true or self.inst:HasTag("withered")
  //   // JS draft: return ((this.wildfirestarter === true) || this.inst.hasTag("withered"));
  //   return TODO<boolean>(126);
  // }

  /** Lua 129-145. */
  FinishGrowing(): boolean {
    // Lua 131: self.task ~= nil and not (self.canbepicked or self.inst:HasTag("withered"))
    if (this.task.snapshot.value.status === 'scheduled' && !(this.canbepicked || this.inst.hasTag('withered'))) {
      // Lua 132: self.task:Cancel()
      this.task.Cancel();
      // Lua 134: self:Regen()
      this.Regen();
      // Lua 135: return true
      return true;
    }
    // Lua 144: return false
    return false;
  }

  /** Lua 147-177. */
  Resume(): void {
    // Lua 149: self.paused
    if (this.paused) {
      // Lua 150: self.paused = false
      this.paused = false;
      // Lua 151: not (self.canbepicked or self:IsBarren())
      if (!(this.canbepicked || this.IsBarren())) {
        const pause_time = this.task.remainingSeconds;
        // Lua 152: self.pause_time ~= nil
        if (pause_time !== undefined) {
          // Lua 153-158: self.pause_time = SpringGrowthMod(self.pause_time), and the task for it
          this.task.start(this.SpringGrowthMod(pause_time));
        } else {
          // Lua 160: self:MakeEmpty()
          this.MakeEmpty();
        }
      }
    }
  }

  /** Lua 179-194. */
  Pause(): void {
    // Lua 181: not self.paused
    if (!this.paused) {
      // Lua 182: self.paused = true
      this.paused = true;
      // Lua 183-188: pause_time is what the task had left; the task stops.
      this.task.pause();
    }
  }

  // /** Lua 196-220. */
  // GetDebugString(): string {
  //   // Lua 197: local time = GetTime()
  //   let time = TODO<number>(197);
  //   // Lua 198: local str = ""
  //   let str: string = '';
  //   if (
  //     // Lua 199: self.caninteractwith
  //     // JS draft: this.caninteractwith
  //     TODO<boolean>(199)
  //   ) {
  //     // Lua 200: str = str.."caninteractwith "
  //     // JS draft: str = `${str}caninteractwith `;
  //     str = TODO<string>(200);
  //   }
  //   if (
  //     // Lua 202: self.paused
  //     // JS draft: this.paused.value
  //     TODO<boolean>(202)
  //   ) {
  //     // Lua 203: str = str.."paused "
  //     // JS draft: str = `${str}paused `;
  //     str = TODO<string>(203);
  //     if (
  //       // Lua 204: self.pause_time ~= nil
  //       // JS draft: (this.pause_time !== undefined)
  //       TODO<unknown>(204) !== undefined
  //     ) {
  //       // Lua 205: str = str..string.format("%2.2f ", self.pause_time)
  //       str = TODO<string>(205);
  //     }
  //   }
  //   if (
  //     // Lua 208: not self.transplanted
  //     !(
  //       // JS draft: this.transplanted.value
  //       TODO<boolean>(208)
  //     )
  //   ) {
  //     // Lua 209: str = str.."Not transplanted "
  //     // JS draft: str = `${str}Not transplanted `;
  //     str = TODO<string>(209);
  //   } else if (
  //     // Lua 210: self.max_cycles ~= nil and self.cycles_left ~= nil
  //     // JS draft: (this.max_cycles !== undefined)
  //     TODO<unknown>(210) !== undefined &&
  //     // JS draft: (this.cycles_left !== undefined)
  //     TODO<unknown>(210) !== undefined
  //   ) {
  //     // Lua 211: str = str..string.format("transplated; cycles: %d/%d ", self.cycles_left, self.max_cycles)
  //     str = TODO<string>(211);
  //   }
  //   if (
  //     // Lua 213: self.protected_cycles ~= nil and self.protected_cycles > 0
  //     // JS draft: (this.protected_cycles !== undefined)
  //     TODO<unknown>(213) !== undefined &&
  //     // JS draft: (this.protected_cycles > 0)
  //     TODO<number>(213) > 0
  //   ) {
  //     // Lua 214: str = str..string.format("protected cycles: %d ", self.protected_cycles)
  //     str = TODO<string>(214);
  //   }
  //   if (
  //     // Lua 216: self.targettime ~= nil and self.targettime > time
  //     // JS draft: (this.targettime !== undefined)
  //     TODO<unknown>(216) !== undefined &&
  //     // JS draft: (this.targettime > time)
  //     TODO<number>(216) > time
  //   ) {
  //     // Lua 217: str = str..string.format("Regen in: %.2f ", self.targettime - time)
  //     str = TODO<string>(217);
  //   }
  //   // Lua 219: return str
  //   return str;
  // }

  /** Lua 222-228. */
  SetUp(product: string | undefined, regen?: number, number?: number): void {
    // Lua 223: self.canbepicked = true
    this.canbepicked = true;
    // Lua 224: self.product = product
    this.product = product;
    // Lua 225: self.baseregentime = regen
    this.baseregentime = regen;
    // Lua 226: self.regentime = regen
    this.regentime = regen;
    // Lua 227: self.numtoharvest = number or 1
    this.numtoharvest = number ?? 1;
  }

  // Not ported (Lua 234-248): the setters below, which the Lua keeps only for mods; prefabs assign the fields.
  // /** Lua 234-236. */
  // SetOnPickedFn(fn: (...args: never[]) => unknown): void {
  //   void [fn];
  //   // Lua 235: self.onpickedfn = fn
  //   // JS draft: this.onpickedfn = fn;
  //   TODO<void>(235);
  // }

  // /** Lua 238-240. */
  // SetOnRegenFn(fn: (...args: never[]) => unknown): void {
  //   void [fn];
  //   // Lua 239: self.onregenfn = fn
  //   // JS draft: this.onregenfn = fn;
  //   TODO<void>(239);
  // }

  // /** Lua 242-244. */
  // SetMakeBarrenFn(fn: (...args: never[]) => unknown): void {
  //   void [fn];
  //   // Lua 243: self.makebarrenfn = fn
  //   // JS draft: this.makebarrenfn = fn;
  //   TODO<void>(243);
  // }

  // /** Lua 246-248. */
  // SetMakeEmptyFn(fn: (...args: never[]) => unknown): void {
  //   void [fn];
  //   // Lua 247: self.makeemptyfn = fn
  //   // JS draft: this.makeemptyfn = fn;
  //   TODO<void>(247);
  // }

  /** Lua 251-253. */
  CanBeFertilized(): boolean {
    // Lua 252: return self:IsBarren() or self.inst:HasTag("withered")
    return this.IsBarren() || this.inst.hasTag('withered');
  }

  /** Lua 255-257. */
  ChangeProduct(newProduct: string | undefined): void {
    // Lua 256: self.product = newProduct
    this.product = newProduct;
  }

  /** Lua 259-293. */
  Fertilize(
    fertilizer: {
      components?: { fertilizer?: { withered_cycles: number; readonly fertilize_sound?: SoundEventPath } };
    },
    doer?: { readonly SoundEmitter?: { PlaySound(path: SoundEventPath): void } },
  ): boolean {
    // Lua 260-262
    this.inst.components.burnable?.StopSmoldering();

    // Lua 264: local fertilize_cycles = 0
    let fertilize_cycles = 0;
    const source = fertilizer.components?.fertilizer;
    // Lua 265: fertilizer.components.fertilizer ~= nil
    if (source !== undefined) {
      // Lua 266-270
      if (source.fertilize_sound !== undefined) {
        doer?.SoundEmitter?.PlaySound(source.fertilize_sound);
      }
      // Lua 271: fertilize_cycles = fertilizer.components.fertilizer.withered_cycles
      fertilize_cycles = source.withered_cycles;
    }

    // Lua 274: self.cycles_left = self.max_cycles
    this.cycles_left = this.max_cycles;

    const { witherable } = this.inst.components;
    // Lua 276: self.inst.components.witherable ~= nil
    if (witherable !== undefined) {
      // Lua 277-280
      const protected_cycles = (this.protected_cycles ?? 0) + fertilize_cycles;
      this.protected_cycles = protected_cycles <= 0 ? undefined : protected_cycles;
      // Lua 282: self.inst.components.witherable:Enable(self.protected_cycles == nil)
      witherable.Enable(this.protected_cycles === undefined);
      // Lua 283: self.inst.components.witherable:IsWithered()
      if (witherable.IsWithered()) {
        // Lua 284
        witherable.ForceRejuvenate();
      } else {
        // Lua 286: self:MakeEmpty()
        this.MakeEmpty();
      }
    } else {
      // Lua 286: self:MakeEmpty()
      this.MakeEmpty();
    }

    // Lua 292: return true
    return true;
  }

  /** Lua 295-325. */
  OnSave(): PickableSaveState {
    const { cycles_left, max_cycles } = this;
    const regrowSeconds = this.task.remainingSeconds;
    return {
      ...(this.protected_cycles === undefined ? {} : { protectedCycles: this.protected_cycles }),
      ...(this.canbepicked ? {} : { picked: true }),
      ...(this.transplanted ? { transplanted: true } : {}),
      ...(this.paused ? { paused: true } : {}),
      ...(this.savesCanInteractWith && this.caninteractwith ? { caninteractwith: true } : {}),
      // Lua 306: self.cycles_left ~= self.max_cycles. Without max_cycles only a barren plant's record has cycles: the
      // prefab's fn sets any other count again.
      ...(cycles_left === max_cycles || (max_cycles === undefined && cycles_left !== 0)
        ? {}
        : { cyclesLeft: cycles_left, ...(max_cycles === undefined ? {} : { maxCycles: max_cycles }) }),
      ...(regrowSeconds === undefined ? {} : { regrowSeconds }),
    };
  }

  /** Lua 327-376. */
  OnLoad(data: PickableSaveState): void {
    this.transplanted = data.transplanted ?? false;
    this.cycles_left = data.cyclesLeft ?? this.cycles_left;
    this.max_cycles = data.maxCycles ?? this.max_cycles;

    // Lua 333: data.picked or data.time ~= nil
    if (data.picked || (data.regrowSeconds !== undefined && !data.paused)) {
      if (this.IsBarren() && this.makebarrenfn !== undefined) {
        this.makebarrenfn(this.inst, true);
      } else if (this.makeemptyfn !== undefined) {
        this.makeemptyfn(this.inst);
      }
      this.canbepicked = false;
    } else {
      this.makefullfn?.(this.inst);
      this.canbepicked = true;
    }

    if (data.caninteractwith) {
      this.caninteractwith = data.caninteractwith;
    }

    if (data.paused) {
      this.paused = true;
      this.task.Cancel();
      if (data.regrowSeconds !== undefined) {
        this.task.restorePaused(data.regrowSeconds);
      }
    } else if (data.regrowSeconds !== undefined) {
      this.task.start(data.regrowSeconds);
    }

    // Not ported: data.makealwaysbarren, which only worldgen's set pieces write.
    //   if data.makealwaysbarren == 1 and self.makebarrenfn ~= nil then self:MakeBarren() end

    this.protected_cycles =
      data.protectedCycles !== undefined && data.protectedCycles > 0 ? data.protectedCycles : undefined;
    this.inst.components.witherable?.Enable(this.protected_cycles === undefined);
  }

  /** Lua 378-380. */
  IsBarren(): boolean {
    // Lua 379: return self.cycles_left == 0
    return this.cycles_left === 0;
  }

  /** Lua 382-384. */
  CanBePicked(): boolean {
    // Lua 383: return self.canbepicked
    return this.canbepicked;
  }

  /** Lua 386-396. */
  Regen(): void {
    // Lua 387: self.canbepicked = true
    this.canbepicked = true;
    // Lua 389: self.onregenfn(self.inst)
    this.onregenfn?.(this.inst);
    // Lua 392: self.makefullfn(self.inst)
    this.makefullfn?.(this.inst);
    // self.targettime = nil; self.task = nil. Lua drops a task that still runs without cancelling it, so that it
    // regrows the plant once more at its old time; here it is cancelled.
    this.task.Cancel();
  }

  /** Lua 398-416. */
  MakeBarren(): void {
    // Lua 399: self.cycles_left = 0
    this.cycles_left = 0;

    // Lua 401: local wasempty = not self.canbepicked
    const wasempty = !this.canbepicked;
    // Lua 402: self.canbepicked = false
    this.canbepicked = false;

    // Lua 406: self.task:Cancel()
    this.task.Cancel();

    // Lua 414: self.makebarrenfn(self.inst, wasempty)
    this.makebarrenfn?.(this.inst, wasempty);
  }

  /** Lua 418-424. */
  OnTransplant(): void {
    // Lua 419: self.transplanted = true
    this.transplanted = true;

    // Lua 422: self.ontransplantfn(self.inst)
    this.ontransplantfn?.(this.inst);
  }

  /** Lua 426-448. */
  MakeEmpty(): void {
    // Lua 428: self.task:Cancel()
    this.task.Cancel();

    // Lua 433: self.makeemptyfn(self.inst)
    this.makeemptyfn?.(this.inst);

    // Lua 436: self.canbepicked = false
    this.canbepicked = false;

    // Lua 438: not self.paused and self.baseregentime ~= nil
    if (!this.paused && this.baseregentime !== undefined) {
      this.StartRegen(this.baseregentime);
    }
  }

  /** The lines MakeEmpty and Pick share: self.regentime for this regrowth, and the task that ends it. */
  private StartRegen(baseregentime: number): void {
    this.regentime = this.SpringGrowthMod(this.getregentimefn?.(this.inst) ?? baseregentime);
    this.task.start(this.regentime);
  }

  /** simutil.lua SpringGrowthMod, which reads TheWorld.state.isspring. */
  private SpringGrowthMod(amount: number): number {
    const watch = this.inst.worldServices?.getWatchWorldContent ?? getBoundWatchWorldContent();
    if (watch !== undefined) {
      this.springGrowthMod ??= SpringGrowthMod(this.inst, watch);
    }
    return this.springGrowthMod?.(amount) ?? amount;
  }

  /** Lua 450-518. Returns the loot as Lua does: one inst for `product`, a list for the lootdropper's. */
  SpawnProductLoot(picker: PickActor | undefined): LootEntity | LootEntity[] | undefined {
    // Lua 451: not (picker ~= nil and self.product ~= nil or self.use_lootdropper_for_product)
    if (!((picker !== undefined && this.product !== undefined) || this.use_lootdropper_for_product)) {
      // Lua 452: return
      return undefined;
    }

    // Lua 455: local inventory = picker ~= nil and picker.components.inventory or nil
    const inventory = picker?.components.inventory;

    // Lua 457: local pt = self.inst:GetPosition()
    const pt = this.inst.getPosition().clone();

    // Not ported (Lua 460-470): droppicked, which only berrybush_juicy sets.
    //   if self.droppicked and self.inst.components.lootdropper ~= nil then
    //     pt.y = pt.y + (self.dropheight or 0)
    //     if self.use_lootdropper_for_product then
    //       self.inst.components.lootdropper:DropLoot(pt)
    //     else
    //       local num = self.numtoharvest or 1
    //       for i = 1, num do
    //         self.inst.components.lootdropper:SpawnLootPrefab(self.product, pt)
    //       end
    //     end
    // Lua 472: self.use_lootdropper_for_product
    if (this.use_lootdropper_for_product) {
      const { lootdropper } = this.inst.components;
      if (lootdropper === undefined) {
        throw new Error('use_lootdropper_for_product needs a lootdropper');
      }
      // Lua 473-477: loot = GenerateLoot(), then each prefab converted to its entity
      const loot = lootdropper
        .GenerateLoot()
        .map(prefab => lootdropper.SpawnLootPrefab(prefab))
        .filter(item => item !== undefined);
      // Lua 479: #loot > 0
      if (loot.length > 0) {
        // Lua 480: inventory
        if (inventory !== undefined) {
          // Lua 481
          picker?.PushEvent?.('picksomething', { object: this.inst, loot });
        }
        // Lua 484: ipairs(loot)
        for (const item of loot) {
          // Lua 485: inventory and item.components.inventoryitem
          if (inventory !== undefined && item instanceof ItemEntity) {
            // Lua 486: inventory:GiveItem(item, nil, pt)
            inventory.GiveItem(item, pt);
          } else {
            // Lua 488: item.Transform:SetPosition(pt:Get())
            item.setPosition(pt.x, pt.y, pt.z);
          }
        }
      }
      return loot;
    }

    // Lua 493: loot = SpawnPrefab(self.product)
    const loot = this.SpawnPrefab(this.product!, pt);
    // Lua 495: loot ~= nil
    if (loot !== undefined) {
      // Lua 496-498
      loot.components.inventoryitem.InheritWorldWetnessAtTarget(this.inst);

      // Lua 500: self.numtoharvest > 1 and loot.components.stackable ~= nil
      if (this.numtoharvest > 1) {
        // Lua 501
        loot.components.stackable.SetStackSize(this.numtoharvest);
      }

      // Lua 504: inventory
      if (inventory !== undefined) {
        // Lua 505
        picker?.PushEvent?.('picksomething', { object: this.inst, loot });
      }

      // Lua 508: inventory and loot.components.inventoryitem
      if (inventory !== undefined) {
        // Lua 509: inventory:GiveItem(loot, nil, pt)
        inventory.GiveItem(loot, pt);
      }
      // Lua 511: loot.Transform:SetPosition(pt:Get()); SpawnPrefab has already put it there.
    }

    // Lua 517: return loot
    return loot;
  }

  /** SpawnPrefab of a product in the inst's world, at `pt`: every product is an item. */
  private SpawnPrefab(prefab: string, pt: Vector3): ItemEntity | undefined {
    const spawnGroundItem = this.inst.worldServices?.spawnGroundItem;
    if (spawnGroundItem === undefined) {
      throw new Error(`${this.inst.prefab} has no world to spawn ${prefab} in`);
    }
    return spawnGroundItem({ ...GROUND_ITEM_DEFINITIONS[prefab], itemId: prefab, count: 1 }, pt);
  }

  /** Lua 535-583. `picker` is nil for a pick that has none, which yields no `product`. */
  Pick(picker?: PickActor): boolean {
    // Lua 536: self.canbepicked and self.caninteractwith and not self.stuck
    if (!(this.canbepicked && this.caninteractwith)) {
      return false;
    }

    // Lua 537: self.transplanted and self.cycles_left ~= nil
    if (this.transplanted && this.cycles_left !== undefined) {
      this.cycles_left = Math.max(0, this.cycles_left - 1);
    }

    // Lua 541: self.protected_cycles ~= nil
    if (this.protected_cycles !== undefined) {
      this.protected_cycles = this.protected_cycles - 1;
      if (this.protected_cycles <= 0) {
        this.protected_cycles = undefined;
        this.inst.components.witherable?.Enable(true);
      }
    }

    // Lua 551: local loot = self:SpawnProductLoot(picker)
    const loot = this.SpawnProductLoot(picker);

    // Lua 554: self.onpickedfn(self.inst, picker, loot)
    this.onpickedfn?.(this.inst, picker, loot);

    // Lua 557: self.canbepicked = false
    this.canbepicked = false;

    // Lua 559: self.baseregentime ~= nil and not (self.paused or self:IsBarren() or self.inst:HasTag("withered"))
    if (this.baseregentime !== undefined && !(this.paused || this.IsBarren() || this.inst.hasTag('withered'))) {
      this.StartRegen(this.baseregentime);
    }

    // Lua 575: self.inst:PushEvent("picked", { picker = picker, loot = loot, plant = self.inst })
    this.inst.PushEvent('picked', { picker, loot, plant: this.inst });

    // Lua 577: self.remove_when_picked
    if (this.remove_when_picked) {
      // Lua 578: self.inst:Remove()
      this.inst.remove();
    }

    // Lua 581. Not ported: the second result, the loot as a list, which no ported caller reads.
    return true;
  }

  /** Lua 585-593. */
  ConsumeCycles(cycles: number): void {
    // Lua 586: self.transplanted and self.cycles_left ~= nil
    if (this.transplanted && this.cycles_left !== undefined) {
      this.cycles_left = Math.max(0, this.cycles_left - cycles);
    }

    // Lua 590: self.protected_cycles ~= nil
    if (this.protected_cycles !== undefined) {
      this.protected_cycles = Math.max(0, this.protected_cycles - cycles);
    }
  }
}
