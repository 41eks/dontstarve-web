import type { LuaFn } from '../../../componets/src/luaFn';
import * as THREE from 'three';
import { batch, createMemo, createSignal, readonlySignal } from '@dontstarve-web/signals';
import type { PickableComponent, PickDoer } from '@dontstarve-web/stategraphs/pick';
import { ComponentTimer } from './timer';
import { ItemEntity } from '@dontstarve-web/inventory';
import type { Burnable } from '../../../componets/src/burnable';
import type { LootDropper } from '../../../componets/src/lootdropper';
import type { Witherable } from '../../../componets/src/witherable';
import type { SoundEventPath } from '../sound';

/** EntityScript services used by pickable.lua; components and tags stay on the inst. */
export interface PickableInst {
  readonly components: {
    pickable?: unknown;
    burnable?: Burnable;
    witherable?: Witherable;
    lootdropper?: Pick<LootDropper, 'GenerateLoot' | 'SpawnLootPrefab'>;
  };
  getPosition(): THREE.Vector3;
  hasTag(tag: string): boolean;
  addTag(tag: string): void;
  removeTag(tag: string): void;
  PushEvent?(name: string, data: unknown): void;
}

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

export interface PickableTiming {
  /** simutil.lua SpringGrowthMod, evaluated only when setting/resuming a task. */
  growthDuration?: (seconds: number) => number;
  getRegenTime?: (pickable: Pickable) => number;
  maxCycles?: number;
  onBarren?: (wasEmpty: boolean) => void;
  onEmpty?: () => void;
  onTransplant?: () => void;
  onRemove?: () => void;
}

/** pickable.lua: component data, regeneration tasks, tags and synchronous domain transitions. */
export class Pickable implements PickableComponent {
  private readonly ready = createSignal(true);
  private readonly interactable = createSignal(true);
  private readonly removed = createSignal(false);
  private readonly paused = createSignal(false);
  private readonly cycles = createSignal<number | undefined>(undefined);
  private readonly transplanted = createSignal(false);
  private readonly protection = createSignal<number | undefined>(undefined);
  private maxCycles?: number;
  private readonly callbacks?: PickableTiming;
  private readonly growthDuration: (seconds: number) => number;
  private readonly timer: ComponentTimer;
  private readonly phaseMemo = createMemo(() =>
    this.removed.get() ? 'removed' : this.ready.get() ? 'ready' : this.cycles.get() === 0 ? 'barren' : 'picked',
  );
  private readonly regrowingMemo;
  readonly state;
  /** pickable.lua quickpick defaults to false; SGwilson reads this field. */
  quickpick = false;
  picksound?: string;
  wildfirestarter = false;
  remove_when_picked = false;
  /** pickable.lua SpawnProductLoot: the product is the lootdropper's loot instead of `product`. */
  use_lootdropper_for_product = false;
  /** pickable.lua makefullfn(inst): Regen and an OnLoad of a full plant call it. */
  makefullfn?: LuaFn<[inst: PickableInst]>;
  /** pickable.lua onpickedfn(inst, picker, loot), called after the constructor's onPicked. */
  onpickedfn?: LuaFn<[inst: PickableInst, picker: unknown, loot: unknown]>;
  /** Prefabs retaining an original item provide it instead of spawning a product copy. */
  getProductEntity?: () => ItemEntity | undefined;
  get productEntity(): ItemEntity | undefined {
    return this.getProductEntity?.();
  }

  private readonly inst: PickableInst;
  private productName: string | undefined;
  private regrowTime: number | undefined;
  private harvestCount: number;
  private readonly onPicked: (doer?: PickDoer) => void;
  private readonly onRegen: () => void;

  constructor(
    inst: PickableInst,
    product: string | undefined,
    regenTime: number | undefined,
    numToHarvest = 1,
    onPicked: (doer?: PickDoer) => void = () => {},
    onRegen: () => void = () => {},
    saved?: PickableSaveState,
    timing?: PickableTiming,
  ) {
    this.inst = inst;
    this.productName = product;
    this.regrowTime = regenTime;
    this.harvestCount = numToHarvest;
    this.onPicked = onPicked;
    this.onRegen = onRegen;
    this.growthDuration = timing?.growthDuration ?? (seconds => seconds);
    this.callbacks = timing;
    this.maxCycles = saved?.maxCycles ?? timing?.maxCycles;
    this.cycles.set(saved?.cyclesLeft ?? this.maxCycles);
    this.transplanted.set(saved?.transplanted ?? false);
    this.protection.set(saved?.protectedCycles);
    this.timer = new ComponentTimer(() => this.regen());
    this.regrowingMemo = createMemo(() => this.timer.snapshot.get().status === 'scheduled');
    this.state = Object.freeze({
      canBePicked: readonlySignal(this.ready),
      canInteractWith: readonlySignal(this.interactable),
      removed: readonlySignal(this.removed),
      paused: readonlySignal(this.paused),
      timer: this.timer.snapshot,
      phase: readonlySignal(this.phaseMemo),
      regrowing: readonlySignal(this.regrowingMemo),
      cyclesLeft: readonlySignal(this.cycles),
      transplanted: readonlySignal(this.transplanted),
      protectedCycles: readonlySignal(this.protection),
    });
    this.ready.set(!saved?.picked);
    this.paused.set(saved?.paused ?? false);
    if (saved?.regrowSeconds !== undefined) {
      if (saved.paused) {
        this.timer.restorePaused(saved.regrowSeconds);
      } else {
        this.timer.start(saved.regrowSeconds);
      }
    }
    this.refreshTag();
  }

  get product(): string | undefined {
    return this.productName;
  }
  get regenTime(): number | undefined {
    return this.regrowTime;
  }
  ChangeProduct(product: string | undefined): void {
    this.productName = product;
  }
  get numToHarvest(): number {
    return this.harvestCount;
  }

  /** pickable.lua SetUp(product, regen, number): a new product is immediately pickable; either may be nil. */
  SetUp(product: string | undefined, regenTime?: number, numToHarvest = 1): void {
    if (this.removed.value) {
      return;
    }
    batch(() => {
      this.productName = product;
      this.regrowTime = regenTime;
      this.harvestCount = numToHarvest;
      this.ready.set(true);
      this.refreshTag();
    });
  }

  get canBePicked(): boolean {
    return !this.removed.value && this.ready.value;
  }
  set canBePicked(value: boolean) {
    this.ready.set(value);
    this.refreshTag();
  }
  get canInteractWith(): boolean {
    return this.interactable.value;
  }
  set canInteractWith(value: boolean) {
    this.interactable.set(value);
    this.refreshTag();
  }
  get remainingSeconds(): number | undefined {
    return this.timer.remainingSeconds;
  }
  get cyclesLeft(): number | undefined {
    return this.cycles.value;
  }
  get maximumCycles(): number | undefined {
    return this.maxCycles;
  }
  set cyclesLeft(value: number | undefined) {
    this.cycles.set(value);
    this.refreshTag();
  }
  IsBarren(): boolean {
    return this.cycles.value === 0;
  }
  CanBeFertilized(): boolean {
    return !this.removed.value && (this.IsBarren() || this.inst.hasTag('withered'));
  }

  MakeBarren(): void {
    if (this.removed.value) {
      return;
    }
    batch(() => {
      const wasEmpty = !this.ready.value;
      this.cycles.set(0);
      this.ready.set(false);
      this.timer.stop();
      this.refreshTag();
      this.callbacks?.onBarren?.(wasEmpty);
    });
  }

  OnTransplant(): void {
    if (this.removed.value) {
      return;
    }
    this.transplanted.set(true);
    this.callbacks?.onTransplant?.();
  }

  MakeEmpty(): void {
    if (this.removed.value) {
      return;
    }
    batch(() => {
      this.timer.stop();
      this.callbacks?.onEmpty?.();
      this.ready.set(false);
      this.refreshTag();
      if (!this.paused.value && this.regrowTime !== undefined) {
        this.timer.start(this.nextGrowthDuration());
      }
    });
  }

  /** pickable.lua Fertilize(fertilizer, doer): the doer's SoundEmitter plays the fertilizer's fertilize_sound. */
  Fertilize(
    fertilizer: {
      components?: { fertilizer?: { withered_cycles: number; readonly fertilize_sound?: SoundEventPath } };
    },
    doer?: { readonly SoundEmitter?: { PlaySound(path: SoundEventPath): void } },
  ): boolean {
    if (!this.CanBeFertilized()) {
      return false;
    }
    this.inst.components.burnable?.StopSmoldering();
    const sound = fertilizer.components?.fertilizer?.fertilize_sound;
    if (sound !== undefined) {
      doer?.SoundEmitter?.PlaySound(sound);
    }
    batch(() => {
      this.cycles.set(this.maxCycles);
      const witherable = this.inst.components.witherable;
      if (witherable) {
        const protection = (this.protection.value ?? 0) + (fertilizer.components?.fertilizer?.withered_cycles ?? 0);
        this.protection.set(protection > 0 ? protection : undefined);
        witherable.Enable(protection <= 0);
        if (witherable.IsWithered()) {
          witherable.ForceRejuvenate();
        } else {
          this.MakeEmpty();
        }
      } else {
        this.MakeEmpty();
      }
      this.refreshTag();
    });
    return true;
  }

  pick(doer: PickDoer): boolean {
    return this.Pick(doer);
  }

  /** pickable.lua permits Pick() without a picker (e.g. a lightflier flower releasing its child). */
  Pick(doer?: PickDoer): boolean {
    if (!this.canBePicked || !this.canInteractWith) {
      return false;
    }
    const position = this.inst.getPosition(),
      entity = this.productEntity;
    if (
      entity
        ? !doer?.giveEntity?.(entity, position)
        : this.product !== undefined && !doer?.giveItem(this.product, this.numToHarvest, position)
    ) {
      return false;
    }
    // Lua 551: local loot = self:SpawnProductLoot(picker), for the lootdropper product the picker receives here.
    const loot = this.use_lootdropper_for_product ? this.SpawnLootdropperProduct(doer?.picker) : doer?.loot;
    // Lua invokes the prefab callback while canbepicked is still true, then clears it.
    batch(() => {
      const cycles = this.cycles.value;
      if (this.transplanted.value && cycles !== undefined) {
        this.cycles.set(Math.max(0, cycles - 1));
      }
      const protectedCycles = this.protection.value;
      if (protectedCycles !== undefined) {
        const protection = protectedCycles - 1;
        this.protection.set(protection > 0 ? protection : undefined);
        if (protection <= 0) {
          this.inst.components.witherable?.Enable(true);
        }
      }
      this.onPicked(doer);
      this.onpickedfn?.(this.inst, doer?.picker ?? doer, loot);
      this.ready.set(false);
      if (this.regrowTime !== undefined && !this.paused.value && !this.IsBarren() && !this.inst.hasTag('withered')) {
        this.timer.start(this.nextGrowthDuration());
      } else {
        this.timer.stop();
      }
      this.refreshTag();
    });
    this.inst.PushEvent?.('picked', { picker: doer?.picker ?? doer, loot, plant: this.inst });
    if (this.remove_when_picked) {
      this.callbacks?.onRemove?.();
      this.dispose();
    }
    return true;
  }

  /**
   * Lua 450-491: SpawnProductLoot with use_lootdropper_for_product and without droppicked: the lootdropper's loot is
   * spawned and given to the picker's inventory, or left at the plant. The product path is the picker's receiver.
   */
  private SpawnLootdropperProduct(picker: PickDoer['picker']): unknown[] {
    const lootdropper = this.inst.components.lootdropper;
    if (lootdropper === undefined) {
      // Not ported (Lua 460-464): droppicked's DropLoot; without a lootdropper Lua indexes nil and errors.
      throw new Error('use_lootdropper_for_product needs a lootdropper');
    }
    // Lua 455: local inventory = picker ~= nil and picker.components.inventory or nil
    const inventory = picker?.components.inventory;
    // Lua 457: local pt = self.inst:GetPosition()
    const pt = this.inst.getPosition();
    // Lua 473-477: loot = GenerateLoot(), each prefab converted to its entity.
    const loot = lootdropper
      .GenerateLoot()
      .map(prefab => lootdropper.SpawnLootPrefab(prefab))
      .filter(item => item !== undefined);
    // Lua 479
    if (loot.length > 0) {
      // Lua 480-482
      if (inventory) {
        picker?.PushEvent?.('picksomething', { object: this.inst, loot });
      }
      // Lua 484-490
      for (const item of loot) {
        if (inventory?.GiveItem && item.components.inventoryitem && item instanceof ItemEntity) {
          inventory.GiveItem(item, pt);
        } else {
          item.setPosition(pt.x, pt.y, pt.z);
        }
      }
    }
    return loot;
  }

  regen(): void {
    if (this.removed.value) {
      return;
    }
    if (this.timer.snapshot.value.status === 'scheduled') {
      this.timer.stop();
    }
    batch(() => {
      this.ready.set(true);
      this.refreshTag();
      this.onRegen();
      this.makefullfn?.(this.inst);
    });
  }

  /** pickable.lua FinishGrowing: only a pending regrow task completes early; paused plants keep waiting. */
  finishGrowing(): boolean {
    if (this.removed.value || this.ready.value || this.timer.snapshot.value.status !== 'scheduled') {
      return false;
    }
    this.regen();
    return true;
  }

  /** Lua 585-593. */
  ConsumeCycles(cycles: number): void {
    const cycles_left = this.cycles.value;
    if (this.transplanted.value && cycles_left !== undefined) {
      this.cycles.set(Math.max(0, cycles_left - cycles));
    }

    const protected_cycles = this.protection.value;
    if (protected_cycles !== undefined) {
      this.protection.set(Math.max(0, protected_cycles - cycles));
    }
  }

  pause(): void {
    if (this.removed.value || this.paused.value) {
      return;
    }
    batch(() => {
      this.paused.set(true);
      this.timer.pause();
    });
  }

  resume(): void {
    if (this.removed.value || !this.paused.value) {
      return;
    }
    batch(() => {
      this.paused.set(false);
      if (this.regrowTime !== undefined && !this.ready.value && !this.IsBarren()) {
        this.timer.start(
          this.timer.remainingSeconds === undefined
            ? this.nextGrowthDuration()
            : this.growthDuration(this.timer.remainingSeconds),
        );
      }
    });
  }

  /** Pickable:OnSave writes caninteractwith whenever it is true. Reloading it only matters to a prefab whose
   * constructor turns interaction off; that prefab sets this, and other pickables' records stay without it. */
  savesCanInteractWith = false;

  OnSave(): PickableSaveState {
    return {
      ...this.exportState(),
      ...(this.savesCanInteractWith && this.canInteractWith ? { caninteractwith: true } : {}),
    };
  }

  /** pickable.lua OnLoad: restore data and timers through this component's own state. */
  OnLoad(saved: PickableSaveState): void {
    if (!saved || this.removed.value) {
      return;
    }
    batch(() => {
      this.timer.stop();
      this.maxCycles = saved.maxCycles ?? this.maxCycles;
      // self.cycles_left = data.cycles_left or self.cycles_left: a record without cycles keeps what fn set.
      this.cycles.set(saved.cyclesLeft ?? this.cycles.value);
      this.transplanted.set(saved.transplanted ?? false);
      // Lua 372: ConsumeCycles may have left 0, which loads as none.
      this.protection.set(saved.protectedCycles || undefined);
      if (saved.picked || saved.regrowSeconds !== undefined) {
        if (this.IsBarren()) {
          this.callbacks?.onBarren?.(true);
        } else {
          this.callbacks?.onEmpty?.();
        }
        this.ready.set(false);
      } else {
        this.makefullfn?.(this.inst);
        this.ready.set(true);
      }
      this.paused.set(saved.paused ?? false);
      if (saved.caninteractwith) {
        this.interactable.set(true);
      }
      if (saved.regrowSeconds !== undefined) {
        if (saved.paused) {
          this.timer.restorePaused(saved.regrowSeconds);
        } else {
          this.timer.start(saved.regrowSeconds);
        }
      }
      this.inst.components.witherable?.Enable(!(saved.protectedCycles && saved.protectedCycles > 0));
      this.refreshTag();
    });
  }

  exportState(): PickableSaveState {
    return {
      ...(!this.ready.value ? { picked: true } : {}),
      ...(this.timer.remainingSeconds !== undefined ? { regrowSeconds: this.timer.remainingSeconds } : {}),
      ...(this.paused.value ? { paused: true } : {}),
      ...(this.transplanted.value ? { transplanted: true } : {}),
      // Pickable:OnSave writes the cycles only once a transplanted plant has used some.
      ...(this.maxCycles === undefined || this.cycles.value === this.maxCycles
        ? {}
        : { cyclesLeft: this.cycles.value, maxCycles: this.maxCycles }),
      ...(this.protection.value === undefined ? {} : { protectedCycles: this.protection.value }),
    };
  }

  dispose(): void {
    if (this.removed.value) {
      return;
    }
    batch(() => {
      this.removed.set(true);
      this.timer.stop();
      this.refreshTag();
    });
    this.phaseMemo.dispose();
    this.regrowingMemo.dispose();
    this.getProductEntity = undefined;
  }

  private nextGrowthDuration(): number {
    return this.growthDuration(this.callbacks?.getRegenTime?.(this) ?? this.regrowTime!);
  }

  private refreshTag(): void {
    for (const [tag, present] of [
      ['pickable', this.canBePicked && this.canInteractWith],
      ['barren', !this.removed.value && this.IsBarren()],
    ] as const) {
      if (present) {
        this.inst.addTag(tag);
      } else {
        this.inst.removeTag(tag);
      }
    }
  }
}
