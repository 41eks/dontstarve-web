import type { ItemEntity } from '../../inventory/src/entity';
import { LaunchAt } from '../../prefab/src/physics';
import type { EntityTask, PrefabInstance } from '../../prefab/src/prefabInstance';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';
import { createSignal, GetTime } from '@dontstarve-web/signals';
import { BASE_COOK_TIME, CalculateRecipe, cookbook_recipes, GetRecipe } from './cooking';
import type { ItemPosition } from './inventoryitem';
import type { LuaFn } from './luaFn';

/** Who starts the pot; only a player is its chef. */
export interface StewerDoer {
  readonly userid?: string;
  hasTag(tag: string): boolean;
}

/** Who takes the product: what Harvest reads from it. */
export interface StewerHarvester {
  readonly userid?: string;
  readonly components: { readonly inventory?: { GiveItem(item: ItemEntity, src_pos?: ItemPosition): boolean } };
  PushEvent(name: string, data?: unknown): void;
}

export interface StewerSaveData {
  done?: boolean;
  product?: string;
  /** How fresh the ingredients leave the product: the share of its perish time it starts with. */
  product_spoilage?: number;
  /** The whole time the product keeps in the pot, whose rest is `remainingtime` once it is done. */
  spoiltime?: number;
  remainingtime?: number;
  /** False when no player lit the pot. */
  chef_id?: string | false;
  ingredient_prefabs?: readonly string[];
}

// Lua 1: local cooking = require("cooking") — the imports from ./cooking.

/** Lua 3-9. */
function ondone(self: Stewer, done: boolean): void {
  // Lua 4-8
  if (done) {
    self.inst.addTag('donecooking');
  } else {
    self.inst.removeTag('donecooking');
  }
}

/** Lua 11-17. */
function oncheckready(inst: PrefabInstance): void {
  // Lua 12-16
  if (
    inst.components.container !== undefined &&
    !inst.components.container.IsOpen() &&
    inst.components.container.IsFull()
  ) {
    inst.addTag('readytocook');
  }
}

/** Lua 19-21. */
function onnotready(inst: PrefabInstance): void {
  // Lua 20
  inst.removeTag('readytocook');
}

/** Lua 65-73. */
function dospoil(inst: PrefabInstance, self: Stewer): void {
  // Lua 66-68
  self.task = undefined;
  self.targettime = undefined;
  self.spoiltime = undefined;
  // Lua 70-72
  if (self.onspoil !== undefined) {
    self.onspoil(inst);
  }
}

/** Lua 75-100. */
function dostew(inst: PrefabInstance, self: Stewer): void {
  // Lua 76-78
  self.task = undefined;
  self.targettime = undefined;
  self.spoiltime = undefined;
  // Lua 80-82
  if (self.ondonecooking !== undefined) {
    self.ondonecooking(inst);
  }
  // Lua 84-97
  if (self.product === self.spoiledproduct) {
    if (self.onspoil !== undefined) {
      self.onspoil(inst);
    }
  } else if (self.product !== undefined) {
    // Lua 89-90
    const recipe = GetRecipe(inst.prefab, self.product);
    const prep_perishtime = recipe?.cookpot_perishtime ?? recipe?.perishtime ?? 0;
    // Lua 91-96
    if (prep_perishtime > 0) {
      const prod_spoil = self.product_spoilage ?? 1;
      self.spoiltime = prep_perishtime * prod_spoil;
      self.targettime = GetTime() + self.spoiltime;
      self.task = self.inst.DoTaskInTime(self.spoiltime, () => dospoil(inst, self));
    }
  }
  // Lua 99
  self.done = true;
}

/** Lua 180-182. */
function StopProductPhysics(prod: PrefabInstance): void {
  // Lua 181
  (prod as ItemEntity).components.inventoryphysics?.Stop();
}

/** Lua 23-57: components/stewer.lua `Stewer`. Its one task runs dostew while it cooks, then dospoil. */
export class Stewer {
  readonly inst: PrefabInstance;
  private readonly doneState = createSignal(false);
  private readonly productState = createSignal<string | undefined>(undefined);
  targettime?: number;
  task?: EntityTask;
  product_spoilage?: number;
  spoiledproduct = 'spoiled_food';
  spoiltime?: number;
  /** Set, the product is as fresh as its ingredients; by default it makes up half of what they lost. */
  keepspoilage?: boolean;
  cooktimemult = 1;
  chef_id?: string | false;
  ingredient_prefabs?: readonly string[];
  onstartcooking?: LuaFn<[inst: PrefabInstance]>;
  ondonecooking?: LuaFn<[inst: PrefabInstance]>;
  oncontinuecooking?: LuaFn<[inst: PrefabInstance]>;
  oncontinuedone?: LuaFn<[inst: PrefabInstance]>;
  onharvest?: LuaFn<[inst: PrefabInstance]>;
  onspoil?: LuaFn<[inst: PrefabInstance]>;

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

  constructor(inst: PrefabInstance) {
    // Lua 24
    this.inst = inst;
    // Lua 26; 27-39 are the fields' initial values.
    this.done = false;
    // Lua 45-46
    inst.ListenForEvent('itemget', oncheckready);
    inst.ListenForEvent('onclose', oncheckready);
    // Lua 48-49
    inst.ListenForEvent('itemlose', onnotready);
    inst.ListenForEvent('onopen', onnotready);
    // Lua 52
    inst.addTag('stewer');
  }

  /** Lua 59-63. */
  OnRemoveFromEntity(): void {
    // Lua 60-62
    this.inst.removeTag('stewer');
    this.inst.removeTag('donecooking');
    this.inst.removeTag('readytocook');
  }

  /** Lua 102-104. */
  IsDone(): boolean {
    return this.done;
  }

  /** Lua 106-108. */
  IsSpoiling(): boolean {
    return this.done && this.targettime !== undefined;
  }

  /** Lua 110-112. */
  IsCooking(): boolean {
    return !this.done && this.targettime !== undefined;
  }

  /** Lua 114-116. */
  GetTimeToCook(): number {
    return !this.done && this.targettime !== undefined ? this.targettime - GetTime() : 0;
  }

  /** Lua 118-120. */
  GetTimeToSpoil(): number {
    return this.done && this.targettime !== undefined ? this.targettime - GetTime() : 0;
  }

  /** Lua 122-124. */
  CanCook(): boolean {
    return this.inst.components.container !== undefined && this.inst.components.container.IsFull();
  }

  /** Lua 126-128. */
  GetRecipeForProduct() {
    return this.product !== undefined ? GetRecipe(this.inst.prefab, this.product) : undefined;
  }

  /** Lua 130-178. */
  StartCooking(doer?: StewerDoer): void {
    const { container } = this.inst.components;
    // Lua 131
    if (this.targettime === undefined && container !== undefined) {
      // Lua 132: doer.player_classified ~= nil, which only a player has.
      this.chef_id = doer !== undefined && doer.hasTag('player') && doer.userid;
      // Lua 133
      const ingredient_prefabs: string[] = [];
      this.ingredient_prefabs = ingredient_prefabs;
      // Lua 135-136
      this.done = false;
      this.spoiltime = undefined;
      // Lua 138-140
      if (this.onstartcooking !== undefined) {
        this.onstartcooking(this.inst);
      }
      // Lua 142-144
      for (const v of container.GetAllItems()) {
        ingredient_prefabs.push(v.prefab);
      }
      // Lua 146-147: wetgoop takes any ingredients, so only an empty pot has no recipe.
      const recipe = CalculateRecipe(this.inst.prefab, ingredient_prefabs);
      if (recipe === undefined) {
        throw new Error(`${this.inst.prefab} has no recipe for [${ingredient_prefabs.join(', ')}]`);
      }
      let cooktime: number;
      [this.product, cooktime] = recipe;
      // Lua 148
      const productperishtime = GetRecipe(this.inst.prefab, this.product)!.perishtime ?? 0;
      // Lua 150-165
      if (productperishtime > 0) {
        let spoilage_total = 0;
        let spoilage_n = 0;
        for (const v of container.GetAllItems()) {
          if (v.components.perishable !== undefined) {
            spoilage_n = spoilage_n + 1;
            spoilage_total = spoilage_total + v.components.perishable.GetPercent();
          }
        }
        this.product_spoilage =
          spoilage_n <= 0
            ? 1
            : this.keepspoilage
              ? spoilage_total / spoilage_n
              : 1 - (1 - spoilage_total / spoilage_n) * 0.5;
      } else {
        this.product_spoilage = undefined;
      }
      // Lua 167-172
      cooktime = BASE_COOK_TIME * cooktime * this.cooktimemult;
      this.targettime = GetTime() + cooktime;
      this.task?.Cancel();
      this.task = this.inst.DoTaskInTime(cooktime, inst => dostew(inst, this));
      // Lua 174-176
      container.Close();
      container.DestroyContents();
      container.canbeopened = false;
    }
  }

  /** Lua 184-201. */
  StopCooking(reason?: string): void {
    // Lua 185-188
    if (this.task !== undefined) {
      this.task.Cancel();
      this.task = undefined;
    }
    // Lua 189-195
    if (this.product !== undefined && reason === 'fire') {
      const prod = SpawnPrefab(this.product, this.inst.position);
      if (prod !== undefined) {
        prod.DoTaskInTime(0, StopProductPhysics);
      }
    }
    // Lua 196-200
    this.product = undefined;
    this.product_spoilage = undefined;
    this.spoiltime = undefined;
    this.targettime = undefined;
    this.done = false;
  }

  /** Lua 203-216; nil fields are left out. */
  OnSave(): StewerSaveData {
    // Lua 204
    const remainingtime = this.targettime !== undefined ? this.targettime - GetTime() : 0;
    // Lua 205-215
    return {
      ...(this.done ? { done: true } : {}),
      ...(this.product !== undefined ? { product: this.product } : {}),
      ...(this.product_spoilage !== undefined ? { product_spoilage: this.product_spoilage } : {}),
      ...(this.spoiltime !== undefined ? { spoiltime: this.spoiltime } : {}),
      ...(remainingtime > 0 ? { remainingtime } : {}),
      ...(this.chef_id !== undefined ? { chef_id: this.chef_id } : {}),
      ...(this.ingredient_prefabs !== undefined ? { ingredient_prefabs: [...this.ingredient_prefabs] } : {}),
    };
  }

  /** Lua 218-261. */
  OnLoad(data: StewerSaveData): void {
    // Lua 219
    if (data.product !== undefined) {
      // Lua 220-221
      this.chef_id = data.chef_id;
      this.ingredient_prefabs = data.ingredient_prefabs ? [...data.ingredient_prefabs] : undefined;
      // Lua 223-226
      this.done = data.done ?? false;
      this.product = data.product;
      this.product_spoilage = data.product_spoilage;
      this.spoiltime = data.spoiltime;
      // Lua 228-232
      if (this.task !== undefined) {
        this.task.Cancel();
        this.task = undefined;
      }
      this.targettime = undefined;
      // Lua 234-255
      if (data.remainingtime !== undefined) {
        this.targettime = GetTime() + Math.max(0, data.remainingtime);
        if (this.done) {
          this.task = this.inst.DoTaskInTime(data.remainingtime, inst => dospoil(inst, this));
          if (this.oncontinuedone !== undefined) {
            this.oncontinuedone(this.inst);
          }
        } else {
          this.task = this.inst.DoTaskInTime(data.remainingtime, inst => dostew(inst, this));
          if (this.oncontinuecooking !== undefined) {
            this.oncontinuecooking(this.inst);
          }
        }
      } else if (this.product !== this.spoiledproduct && data.product_spoilage !== undefined) {
        this.targettime = GetTime();
        this.task = this.inst.DoTaskInTime(0, inst => dostew(inst, this));
        if (this.oncontinuecooking !== undefined) {
          this.oncontinuecooking(this.inst);
        }
      } else if (this.oncontinuedone !== undefined) {
        this.oncontinuedone(this.inst);
      }
      // Lua 257-259
      if (this.inst.components.container !== undefined) {
        this.inst.components.container.canbeopened = false;
      }
    }
  }

  // Not ported (Lua 263-274): GetDebugString; there is no debug-string view.

  /** Lua 276-330; true when it was harvested. */
  Harvest(harvester?: StewerHarvester): boolean {
    // Lua 277
    if (this.done) {
      // Lua 278-280
      if (this.onharvest !== undefined) {
        this.onharvest(this.inst);
      }
      // Lua 282-313
      if (this.product !== undefined) {
        const loot = SpawnPrefab(this.product, this.inst.position) as ItemEntity | undefined;
        if (loot !== undefined) {
          const recipe = GetRecipe(this.inst.prefab, this.product);
          // Lua 287-294
          if (
            harvester !== undefined &&
            this.chef_id === harvester.userid &&
            recipe !== undefined &&
            cookbook_recipes[recipe.cookbook_category]?.[this.product] !== undefined
          ) {
            harvester.PushEvent('learncookbookrecipe', {
              product: this.product,
              ingredients: this.ingredient_prefabs,
            });
          }
          // Lua 296-299
          const stacksize = recipe?.stacksize ?? 1;
          if (stacksize > 1) {
            loot.components.stackable.SetStackSize(stacksize);
          }
          // Lua 301-305
          if (this.spoiltime !== undefined && loot.components.perishable !== undefined) {
            const spoilpercent = this.GetTimeToSpoil() / this.spoiltime;
            loot.components.perishable.SetPercent(this.product_spoilage! * spoilpercent);
            loot.components.perishable.StartPerishing();
          }
          // Lua 306-310
          if (harvester !== undefined && harvester.components.inventory !== undefined) {
            harvester.components.inventory.GiveItem(loot, this.inst.getPosition());
          } else {
            LaunchAt(loot, this.inst, undefined, 1, 1);
          }
        }
        // Lua 312
        this.product = undefined;
      }
      // Lua 315-318
      if (this.task !== undefined) {
        this.task.Cancel();
        this.task = undefined;
      }
      // Lua 319-322
      this.targettime = undefined;
      this.done = false;
      this.spoiltime = undefined;
      this.product_spoilage = undefined;
      // Lua 324-326
      if (this.inst.components.container !== undefined) {
        this.inst.components.container.canbeopened = true;
      }
      // Lua 328
      return true;
    }
    return false;
  }

  /** Lua 332-358. */
  LongUpdate(dt: number): void {
    // Lua 333-345
    if (this.IsCooking()) {
      this.task?.Cancel();
      if (this.targettime! - dt > GetTime()) {
        this.targettime = this.targettime! - dt;
        this.task = this.inst.DoTaskInTime(this.targettime - GetTime(), inst => dostew(inst, this));
        dt = 0;
      } else {
        dt = dt - this.targettime! + GetTime();
        dostew(this.inst, this);
      }
    }
    // Lua 347-357
    if (dt > 0 && this.IsSpoiling()) {
      this.task?.Cancel();
      if (this.targettime! - dt > GetTime()) {
        this.targettime = this.targettime! - dt;
        this.task = this.inst.DoTaskInTime(this.targettime - GetTime(), inst => dospoil(inst, this));
      } else {
        dospoil(this.inst, this);
      }
    }
  }
}
