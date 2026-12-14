import type { LuaFn } from './luaFn';
import { createRenderEffect, createSignal, type GameTimeScheduler, type ReadonlySignal } from '@dontstarve-web/signals';
import { BASE_COOK_TIME, CalculateRecipe, GetRecipe } from './cooking';
import { ComponentTimer, type TimerSnapshot } from './timer';

export interface StewerContainer {
  canbeopened: boolean;
  IsFull(): boolean;
  IsOpen(): boolean;
  GetAllItems(): readonly { prefab: string }[];
  Close(): void;
  DestroyContents(): void;
  TrackContents(): void;
  readonly openCount: ReadonlySignal<number>;
}

export interface StewerInstance {
  prefab: string;
  components: { container?: StewerContainer };
  addTag(tag: string): void;
  removeTag(tag: string): void;
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
}

/** The harvester's inventory: GiveItem(loot, nil, pos). False means it has none, so the product is launched instead. */
export interface StewerHarvester {
  giveItem(prefab: string, count: number, position: { x: number; y: number; z: number }): boolean;
}

/** SpawnPrefab(product) put into the world at the stewer (LaunchAt / SetPosition), `count` of it. */
export type StewerDropProduct = (prefab: string, count?: number) => void;

export interface StewerSaveData {
  product?: string;
  done?: boolean;
  remainingtime?: number;
  ingredient_prefabs?: readonly string[];
  chef_id?: string;
}

// Lua 1: local cooking = require("cooking") — the imports from ./cooking.

/** Lua 3-9. */
function ondone(self: Stewer, done: boolean): void {
  if (done) {
    self.inst.addTag('donecooking');
  } else {
    self.inst.removeTag('donecooking');
  }
}

/** Lua 11-17. */
function oncheckready(inst: StewerInstance): void {
  if (
    inst.components.container !== undefined &&
    !inst.components.container.IsOpen() &&
    inst.components.container.IsFull()
  ) {
    inst.addTag('readytocook');
  }
}

/** Lua 19-21. */
function onnotready(inst: StewerInstance): void {
  inst.removeTag('readytocook');
}

// /** Lua 65-73. */
// function dospoil(inst: StewerInstance, self: Stewer): void {
//   // Lua 66: self.task = nil
//   // Lua 67: self.targettime = nil
//   // Lua 68: self.spoiltime = nil
//   // Lua 70-72: if self.onspoil ~= nil then self.onspoil(inst) end
// }

/** Lua 75-100. */
function dostew(inst: StewerInstance, self: Stewer): void {
  // Lua 76-78: self.task, self.targettime and self.spoiltime = nil — the task has expired or was stopped.
  if (self.ondonecooking !== undefined) {
    self.ondonecooking(inst);
  }
  // Not ported (Lua 84-97): the product spoiling in the pot; prepared foods have no perishable here.
  //   if self.product == self.spoiledproduct then
  //       if self.onspoil ~= nil then self.onspoil(inst) end
  //   elseif self.product ~= nil then
  //       local recipe = cooking.GetRecipe(inst.prefab, self.product)
  //       local prep_perishtime = (recipe ~= nil and (recipe.cookpot_perishtime or recipe.perishtime)) or 0
  //       if prep_perishtime > 0 then
  //           local prod_spoil = self.product_spoilage or 1
  //           self.spoiltime = prep_perishtime * prod_spoil
  //           self.targettime =  GetTime() + self.spoiltime
  //           self.task = self.inst:DoTaskInTime(self.spoiltime, dospoil, self)
  //       end
  //   end
  self.done = true;
}

// Not ported (Lua 180-182): StopProductPhysics; StopCooking's product is dropped as an item, without physics.

/**
 * Lua 23-57: components/stewer.lua `Stewer`. Its one task runs dostew while cooking; dospoil, which it would run once
 * done, is not ported. `dropProduct` puts a product into the world at the stewer when no harvester takes it.
 */
export class Stewer {
  readonly inst: StewerInstance;
  private readonly doneState = createSignal(false);
  private readonly productState = createSignal<string | undefined>(undefined);
  /** self.task: DoTaskInTime(cooktime, dostew). While it is scheduled, its end is self.targettime. */
  private readonly task: ComponentTimer;
  /** The task's whole duration: `targettime - GetTime()` can round above it, and a save rejects a longer time. */
  private tasktime = 0;
  /** Read-only view of self.task. */
  readonly taskState: ReadonlySignal<TimerSnapshot>;
  cooktimemult: number;
  chef_id?: string;
  ingredient_prefabs?: readonly string[];
  onstartcooking?: LuaFn<[inst: StewerInstance]>;
  ondonecooking?: LuaFn<[inst: StewerInstance]>;
  oncontinuecooking?: LuaFn<[inst: StewerInstance]>;
  oncontinuedone?: LuaFn<[inst: StewerInstance]>;
  onharvest?: LuaFn<[inst: StewerInstance]>;
  private readonly scheduler: GameTimeScheduler;
  private readonly dropProduct: StewerDropProduct;
  private readonly stopListening: () => void;

  /** Lua 55-57: the `done` property setter runs ondone after each assignment. */
  get done(): boolean {
    return this.doneState.value;
  }
  set done(value: boolean) {
    this.doneState.set(value);
    ondone(this, value);
  }
  get product(): string | undefined {
    return this.productState.value;
  }
  set product(value: string | undefined) {
    this.productState.set(value);
  }

  constructor(inst: StewerInstance, scheduler: GameTimeScheduler, dropProduct: StewerDropProduct) {
    this.scheduler = scheduler;
    this.dropProduct = dropProduct;
    this.inst = inst;
    this.done = false;
    // Lua 27-28: self.targettime and self.task = nil.
    this.task = new ComponentTimer(scheduler, () => dostew(this.inst, this));
    this.taskState = this.task.snapshot;
    this.product = undefined;
    // Not ported (Lua 30-32): self.product_spoilage, self.spoiledproduct = "spoiled_food" and self.spoiltime, for the
    // product spoiling in the pot.
    this.cooktimemult = 1;
    this.chef_id = undefined;
    this.ingredient_prefabs = undefined;
    // Lua 45-49: ListenForEvent("itemget" / "onclose", oncheckready) and ("itemlose" / "onopen", onnotready). The
    // container's slots and openers are signals, read here as those events: closed and full is oncheckready's case,
    // anything else follows an itemlose or onopen.
    this.stopListening = createRenderEffect(() => {
      const container = inst.components.container!;
      container.TrackContents();
      container.openCount.get();
      if (!container.IsOpen() && container.IsFull()) {
        oncheckready(inst);
      } else {
        onnotready(inst);
      }
    });
    inst.addTag('stewer');
  }

  /** self.targettime: the scheduled task's end. */
  private get targettime(): number | undefined {
    const task = this.task.snapshot.value;
    return task.status === 'scheduled' ? task.endTime : undefined;
  }

  /** self.task = DoTaskInTime(time, dostew), remembering its duration for GetTimeToCook. */
  private startTask(time: number): void {
    this.tasktime = time;
    this.task.start(time);
  }

  /** Lua 59-63; the task and the container listeners end with the component. */
  OnRemoveFromEntity(): void {
    this.task.stop();
    this.stopListening();
    this.inst.removeTag('stewer');
    this.inst.removeTag('donecooking');
    this.inst.removeTag('readytocook');
  }

  /** Lua 102-104. */
  IsDone(): boolean {
    return this.done;
  }

  // /** Lua 106-108. */
  // IsSpoiling(): boolean {
  //   // Lua 107: return self.done and self.targettime ~= nil
  // }

  /** Lua 110-112. */
  IsCooking(): boolean {
    return !this.done && this.targettime !== undefined;
  }

  /** Lua 114-116, never above the task's duration. */
  GetTimeToCook(): number {
    const targettime = this.targettime;
    return !this.done && targettime !== undefined ? Math.min(targettime - this.scheduler.now, this.tasktime) : 0;
  }

  // /** Lua 118-120. */
  // GetTimeToSpoil(): number {
  //   // Lua 119: return self.done and self.targettime ~= nil and self.targettime - GetTime() or 0
  // }

  /** Lua 122-124. */
  CanCook(): boolean {
    return this.inst.components.container !== undefined && this.inst.components.container.IsFull();
  }

  /** Lua 126-128. */
  GetRecipeForProduct() {
    return this.product !== undefined ? GetRecipe(this.inst.prefab, this.product) : undefined;
  }

  /** Lua 130-178; true when it started cooking. */
  StartCooking(doer?: { userid?: string }): boolean {
    const container = this.inst.components.container;
    if (this.targettime === undefined && container !== undefined) {
      // Lua 132: doer.player_classified ~= nil — only players carry a userid here.
      this.chef_id = doer?.userid;
      const ingredient_prefabs: string[] = [];
      this.ingredient_prefabs = ingredient_prefabs;
      this.done = false;
      // Lua 136: self.spoiltime = nil — spoiling is not ported.
      if (this.onstartcooking !== undefined) {
        this.onstartcooking(this.inst);
      }
      for (const v of container.GetAllItems()) {
        ingredient_prefabs.push(v.prefab);
      }
      // Lua 146-147: wetgoop matches any ingredients, so only an empty pot has no recipe.
      const recipe = CalculateRecipe(this.inst.prefab, ingredient_prefabs);
      if (recipe === undefined) {
        throw new Error(`${this.inst.prefab} has no recipe for [${ingredient_prefabs.join(', ')}]`);
      }
      let cooktime: number;
      [this.product, cooktime] = recipe;
      // Not ported (Lua 148-165): self.product_spoilage from the ingredients' freshness, for the product spoiling.
      //   local productperishtime = cooking.GetRecipe(self.inst.prefab, self.product).perishtime or 0
      //   if productperishtime > 0 then ... self.product_spoilage = ... else self.product_spoilage = nil end
      cooktime = BASE_COOK_TIME * cooktime * this.cooktimemult;
      // Lua 168-172: self.targettime and the task; starting it replaces a running one.
      this.startTask(cooktime);
      container.Close();
      container.DestroyContents();
      container.canbeopened = false;
      return true;
    }
    return false;
  }

  /** Lua 184-201. */
  StopCooking(reason?: string): void {
    this.task.stop();
    if (this.product !== undefined && reason === 'fire') {
      // Lua 190-194: SpawnPrefab(self.product) at the stewer; StopProductPhysics is not ported.
      this.dropProduct(this.product);
    }
    this.product = undefined;
    // Lua 197-198: self.product_spoilage and self.spoiltime — spoiling is not ported.
    // Lua 199: self.targettime = nil — the stopped task.
    this.done = false;
  }

  /** Lua 203-216; nil fields are left out. */
  OnSave(): StewerSaveData {
    const remainingtime = this.GetTimeToCook();
    // Not ported (Lua 209-210): product_spoilage and spoiltime.
    return {
      ...(this.done ? { done: true } : {}),
      ...(this.product !== undefined ? { product: this.product } : {}),
      ...(remainingtime > 0 ? { remainingtime } : {}),
      ...(this.chef_id !== undefined ? { chef_id: this.chef_id } : {}),
      ...(this.ingredient_prefabs !== undefined ? { ingredient_prefabs: [...this.ingredient_prefabs] } : {}),
    };
  }

  /** Lua 218-261. */
  OnLoad(data: StewerSaveData): void {
    if (data.product !== undefined) {
      this.chef_id = data.chef_id;
      this.ingredient_prefabs = data.ingredient_prefabs ? [...data.ingredient_prefabs] : undefined;
      this.done = data.done ?? false;
      this.product = data.product;
      // Not ported (Lua 225-226): self.product_spoilage and self.spoiltime.
      // Lua 228-232: the task is cancelled; self.targettime = nil.
      this.task.stop();
      if (data.remainingtime !== undefined) {
        if (this.done) {
          // Not ported (Lua 235, 237): DoTaskInTime(data.remainingtime, dospoil, self) — spoiling is not ported.
          if (this.oncontinuedone !== undefined) {
            this.oncontinuedone(this.inst);
          }
        } else {
          // Lua 235, 242: self.targettime = GetTime() + math.max(0, data.remainingtime), with dostew then.
          this.startTask(Math.max(0, data.remainingtime));
          if (this.oncontinuecooking !== undefined) {
            this.oncontinuecooking(this.inst);
          }
        }
      }
      // Not ported (Lua 247-252): with product_spoilage saved and no time left, DoTaskInTime(0, dostew) to start the
      // product spoiling — spoiling is not ported.
      else if (this.oncontinuedone !== undefined) {
        this.oncontinuedone(this.inst);
      }
      if (this.inst.components.container !== undefined) {
        this.inst.components.container.canbeopened = false;
      }
    }
  }

  // Not ported (Lua 263-274): GetDebugString; there is no debug-string view.

  /** Lua 276-330; true when it was harvested. */
  Harvest(harvester?: StewerHarvester): boolean {
    if (this.done) {
      if (this.onharvest !== undefined) {
        this.onharvest(this.inst);
      }
      if (this.product !== undefined) {
        const recipe = GetRecipe(this.inst.prefab, this.product);
        // Not ported (Lua 287-294): the chef's "learncookbookrecipe" event; there is no cookbook.
        const stacksize = recipe?.stacksize ?? 1;
        // Not ported (Lua 301-305): the loot's perishable percent from the time left to spoil — spoiling is not ported.
        // Lua 283-284, 298, 306-310: the loot, stacksize of it, goes to the harvester's inventory or is launched.
        if (!harvester?.giveItem(this.product, stacksize, this.inst.position)) {
          this.dropProduct(this.product, stacksize);
        }
        this.product = undefined;
      }
      this.task.stop();
      // Lua 319: self.targettime = nil — the stopped task.
      this.done = false;
      // Lua 321-322: self.spoiltime and self.product_spoilage — spoiling is not ported.
      if (this.inst.components.container !== undefined) {
        this.inst.components.container.canbeopened = true;
      }
      return true;
    }
    return false;
  }

  /** Lua 332-358. */
  LongUpdate(dt: number): void {
    if (this.IsCooking()) {
      const targettime = this.targettime!;
      if (targettime - dt > this.scheduler.now) {
        // Lua 334-339: self.targettime - dt, with the task rescheduled to it.
        this.startTask(Math.min(targettime - dt - this.scheduler.now, this.tasktime));
        // Lua 340: dt = 0 — only the spoiling branch below reads dt.
      } else {
        // Lua 342: dt = dt - self.targettime + GetTime() — only the spoiling branch below reads dt.
        this.task.stop();
        dostew(this.inst, this);
      }
    }
    // Not ported (Lua 347-357): with dt left and IsSpoiling(), the spoil task moved earlier or dospoil — spoiling is
    // not ported.
  }
}
