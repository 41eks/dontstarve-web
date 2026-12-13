import type { Vector3 } from 'three';
import { createMemo, createSignal, readonlySignal, type ReadonlySignal } from '../../signals/src';
import type { DerivedTags } from './derivedTags';
import type { LuaFn } from './luaFn';

const INFERTILE_TAGS: readonly string[] = Object.freeze(['infertile']);
const FERTILE_TAGS: readonly string[] = Object.freeze(['fertile']);
const FULLFERTILE_TAGS: readonly string[] = Object.freeze(['fullfertile']);
const NO_FERTILITY_TAGS: readonly string[] = Object.freeze([]);

/** An entity grower:Reset or OnLoad listens to or removes. */
interface GrowerEventSource {
  remove(): unknown;
}

/** The crop entity (plant_normal) grower spawns, saves and removes. */
export interface GrowerCrop extends GrowerEventSource {
  persists: boolean;
  setPosition(x: number, y: number, z: number): void;
  /** EntityScript:GetSaveRecord, which grower:OnSave writes for each crop. */
  GetSaveRecord(): GrowerCropRecord;
  readonly components: {
    readonly crop?: {
      grower?: unknown;
      readonly matured: boolean;
      readonly product_prefab?: string;
      StartGrowing(prod: string, grow_time: number, grower?: unknown): void;
      Resume(): void;
    };
  };
}

/** A crop's save record: the position grower:OnLoad puts the crop back at. */
export interface GrowerCropRecord {
  readonly x?: number;
  readonly y?: number;
  readonly z?: number;
}

/** The seed PlantItem plants: its plantable and its own prefab. */
export interface GrowerPlantItem {
  readonly prefab: string;
  readonly components: {
    readonly plantable?: { readonly growtime: number; readonly product?: string | ((inst: never) => string) };
  };
  remove(): unknown;
}

/** The burnt product grower:Reset("fire") leaves on the plot. */
export interface GrowerBurntProduct extends GrowerEventSource {
  readonly components: { readonly cookable?: { readonly product?: unknown } };
}

/** The fertilizer grower:Fertilize applies, and the doer whose SoundEmitter plays its sound. */
export interface GrowerFertilizer {
  readonly components: {
    readonly fertilizer?: { readonly soil_cycles: number; readonly fertilize_sound?: string };
  };
}
export interface GrowerFertilizerDoer {
  readonly SoundEmitter?: { PlaySound(path: string): void };
}

export interface GrowerInst<Burnt extends GrowerBurntProduct = GrowerBurntProduct> {
  addTag(tag: string): void;
  removeTag(tag: string): void;
  getPosition(): Vector3;
  /** EntityScript:ListenForEvent(event, fn, source), for Reset's burnt product. */
  ListenForEvent(event: 'onpickup' | 'onremove', fn: () => void, source: Burnt): () => void;
}

/** What grower spawns in the farm plot's world. */
export interface GrowerWorld<Crop extends GrowerCrop, Burnt extends GrowerBurntProduct> {
  /** SpawnPrefab("plant_normal"). */
  spawnCrop(): Crop;
  /** SpawnSaveRecord of a saved crop; undefined when it cannot be spawned. */
  spawnSaveRecord(record: GrowerCropRecord): Crop | undefined;
  /** SpawnPrefab of a burnt product or a matured crop's product; undefined when the prefab does not exist. */
  spawnItem(prefab: string): Burnt | undefined;
  /** burntproduct.Transform:SetPosition of a product just spawned: it is set down in the world there. */
  placeItem(item: Burnt, position: Vector3): void;
  /** TheWorld:PushEvent("itemplanted", { doer, pos }). */
  itemPlanted?(doer: unknown, pos: Vector3): void;
}

export interface GrowerSave<Record extends GrowerCropRecord = GrowerCropRecord> {
  crops: Record[];
  cycles_left: number;
}

/**
 * components/grower.lua, from `pnpm extract:lua --scaffold components/grower.lua`: a farm plot plants a seed as one
 * crop per crop point, owns those crops (it saves and restores them) and spends a fertility cycle each time it empties.
 * The infertile / fertile / fullfertile tags (onfertile, Lua 1-14) are derived from isempty and the cycles.
 */
export class Grower<
  Inst extends GrowerInst<Burnt> = GrowerInst,
  Crop extends GrowerCrop = GrowerCrop,
  Burnt extends GrowerBurntProduct = GrowerBurntProduct,
> implements DerivedTags
{
  readonly inst: Inst;
  /** self.crops: the crops planted, as a set. */
  crops = new Set<Crop>();
  level = 1;
  /** self.croppoints: the offsets from the plot that PlantItem puts a crop at. */
  croppoints: readonly { readonly x: number; readonly y: number; readonly z: number }[] = [];
  growrate = 1;
  private readonly isemptyState = createSignal(true);
  private readonly cyclesLeftState = createSignal(1);
  private readonly maxCyclesLeftState = createSignal(6);
  /** grower.setfertility(inst, fertilepercent). */
  setfertility?: LuaFn<[inst: Inst, percent: number]>;
  /** grower.onplantfn(item). */
  onplantfn?: LuaFn<[item: GrowerPlantItem]>;
  readonly derivedTags: ReadonlySignal<readonly string[]>;
  private readonly world: GrowerWorld<Crop, Burnt>;

  constructor(inst: Inst, world: GrowerWorld<Crop, Burnt>) {
    this.inst = inst;
    this.world = world;
    this.derivedTags = readonlySignal(
      createMemo(() => {
        if (!this.isemptyState.get()) {
          return NO_FERTILITY_TAGS;
        }
        const cycles = this.cyclesLeftState.get();
        return cycles <= 0 ? INFERTILE_TAGS : cycles < this.maxCyclesLeftState.get() ? FERTILE_TAGS : FULLFERTILE_TAGS;
      }),
    );
    inst.addTag('grower');
  }

  get isempty(): boolean {
    return this.isemptyState.value;
  }
  set isempty(value: boolean) {
    this.isemptyState.set(value);
  }
  get cycles_left(): number {
    return this.cyclesLeftState.value;
  }
  set cycles_left(value: number) {
    this.cyclesLeftState.set(value);
  }
  get max_cycles_left(): number {
    return this.maxCyclesLeftState.value;
  }
  set max_cycles_left(value: number) {
    this.maxCyclesLeftState.set(value);
  }

  /** Lua 35-39: the fertility tags are derived and leave with the component. */
  OnRemoveFromEntity(): void {}

  IsEmpty(): boolean {
    return this.isempty;
  }

  IsFullFertile(): boolean {
    return this.cycles_left >= this.max_cycles_left;
  }

  GetFertilePercent(): number {
    return this.cycles_left / this.max_cycles_left;
  }

  IsFertile(): boolean {
    return this.cycles_left > 0;
  }

  OnSave(): GrowerSave {
    const data: GrowerSave = { crops: [], cycles_left: this.cycles_left };
    for (const k of this.crops) {
      data.crops.push(k.GetSaveRecord());
    }
    return data;
  }

  Fertilize(obj: GrowerFertilizer, doer?: GrowerFertilizerDoer): boolean {
    const fertilizer = obj.components.fertilizer;
    if (fertilizer !== undefined) {
      if (doer?.SoundEmitter !== undefined && fertilizer.fertilize_sound !== undefined) {
        doer.SoundEmitter.PlaySound(fertilizer.fertilize_sound);
      }
      this.cycles_left = this.cycles_left + fertilizer.soil_cycles;
    }

    this.setfertility?.(this.inst, this.GetFertilePercent());

    return true;
  }

  OnLoad(data: Partial<GrowerSave>): void {
    if (data.crops !== undefined) {
      for (const v of data.crops) {
        this.isempty = false;
        this.inst.addTag('NOCLICK');
        const child = this.world.spawnSaveRecord(v);
        if (child !== undefined) {
          child.components.crop!.grower = this.inst;
          child.setPosition(v.x ?? 0, v.y ?? 0, v.z ?? 0);
          child.persists = false;
          this.crops.add(child);
          child.components.crop!.Resume();
        }
      }
    }

    this.cycles_left = data.cycles_left ?? this.cycles_left;

    this.setfertility?.(this.inst, this.GetFertilePercent());
  }

  PlantItem(item: GrowerPlantItem, doer?: unknown): boolean {
    const plantable = item.components.plantable;
    if (plantable === undefined) {
      return false;
    }

    this.Reset();

    const product = plantable.product;
    const prefab = typeof product === 'function' ? product(item as never) : (product ?? item.prefab);

    this.inst.addTag('NOCLICK');

    const pos = this.inst.getPosition();

    for (const v of this.croppoints) {
      const plant1 = this.world.spawnCrop();
      plant1.persists = false;
      plant1.components.crop!.StartGrowing(prefab, plantable.growtime * this.growrate, this.inst);
      plant1.setPosition(pos.x + v.x, pos.y + v.y, pos.z + v.z);

      this.crops.add(plant1);
    }

    this.isempty = false;

    this.onplantfn?.(item);
    item.remove();

    this.world.itemPlanted?.(doer, pos); //this event is pushed in other places too

    return true;
  }

  RemoveCrop(crop: Crop): void {
    crop.remove();
    this.crops.delete(crop);

    if (this.crops.size > 0) {
      return;
    }

    this.isempty = true;
    this.inst.removeTag('NOCLICK');
    this.cycles_left = this.cycles_left - 1;
    if (this.cycles_left < 0) {
      this.cycles_left = 0;
    }

    this.setfertility?.(this.inst, this.GetFertilePercent());
  }

  // Lua 169-171. Not ported: the debug string.
  // GetDebugString(): unknown {
  //   Lua 170: return "Cycles left" .. tostring(self.cycles_left) .. " / " .. tostring(self.max_cycles_left)
  //   return TODO<unknown>(170);
  // }

  Reset(reason?: string): void {
    this.isempty = true;
    for (const k of this.crops) {
      if (reason === 'fire') {
        let burntproduct: Burnt | undefined;
        const crop = k.components.crop;
        if (crop?.matured && crop.product_prefab !== undefined) {
          const temp = this.world.spawnItem(crop.product_prefab);
          const cooked = temp?.components.cookable?.product;
          burntproduct = this.world.spawnItem(typeof cooked === 'string' ? cooked : 'ash');
          temp?.remove();
        } else {
          burntproduct = this.world.spawnItem('seeds_cooked');
        }
        if (burntproduct !== undefined) {
          this.world.placeItem(burntproduct, this.inst.getPosition());
          this.inst.ListenForEvent('onpickup', () => this.inst.removeTag('NOCLICK'), burntproduct);
          this.inst.ListenForEvent('onremove', () => this.inst.removeTag('NOCLICK'), burntproduct);
        }
      } else {
        this.inst.removeTag('NOCLICK');
      }
      k.remove();
    }
    this.crops = new Set();
  }
}
