import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import groundItems from '../../prefab/src/groundItems.json' with { type: 'json' };
import { Physics, TryTeleportToLaunchPos, type LaunchedInst } from '../../prefab/src/physics';
import { getRecipe, type DeconstructionRecipe } from './recipes';

// tuning.lua HAMMER_LOOT_PERCENT, BURNT_HAMMER_LOOT_PERCENT and BURNED_LOOT_OVERRIDES.
const HAMMER_LOOT_PERCENT = 0.5;
const BURNT_HAMMER_LOOT_PERCENT = 0.25;
const BURNED_LOOT_OVERRIDES: Readonly<Partial<Record<string, string>>> = {
  carrot_seeds: 'seeds_cooked',
  corn_seeds: 'seeds_cooked',
  pumpkin_seeds: 'seeds_cooked',
  eggplant_seeds: 'seeds_cooked',
  durian_seeds: 'seeds_cooked',
  pomegranate_seeds: 'seeds_cooked',
  dragonfruit_seeds: 'seeds_cooked',
  watermelon_seeds: 'seeds_cooked',
  tomato_seeds: 'seeds_cooked',
  potato_seeds: 'seeds_cooked',
  asparagus_seeds: 'seeds_cooked',
  onion_seeds: 'seeds_cooked',
  garlic_seeds: 'seeds_cooked',
  pepper_seeds: 'seeds_cooked',
  pondfish: 'fishmeat_small_cooked',
  tree_rock_seed: 'ash',
};
/** MakeInventoryPhysics' default radius, in DST units: the body of loot that does not declare its own. */
const INVENTORY_PHYSICS_RADIUS = 0.5;
const DEGREES = Math.PI / 180;
const TWOPI = Math.PI * 2;

/** GetLuckyUser's result: the killer or the last worker. */
export interface LuckyUser {
  /** EntityScript:IsValid; entities without it are treated as valid. */
  IsValid?(): boolean;
}

/** The inst that drops loot. */
export interface LootInst {
  readonly prefab?: string;
  hasTag?(tag: string): boolean;
  readonly components?: {
    readonly finiteuses?: { GetPercent?(): number };
    readonly health?: { readonly causeofdeath?: LuckyUser };
    readonly workable?: { readonly lastworker?: LuckyUser };
    readonly hauntable?: { IsHaunted(): boolean };
    readonly inventoryitem?: unknown;
    readonly rainimmunity?: unknown;
    readonly fueled?: unknown;
    readonly burnable?: { IsBurning(): boolean; readonly ignorefuel?: boolean; GetControlledBurn(): unknown };
  };
  getPosition(): ReadonlyVector3;
  /** EntityScript:GetPhysicsRadius in scene units; undefined for an inst without Physics. */
  getPhysicsRadius?(fallback: undefined): number | undefined;
  /** EntityScript:GetAngleToPoint in degrees. */
  GetAngleToPoint?(point: ReadonlyVector3): number;
  PushEvent?(name: string, data: unknown): void;
}

/** A spawned piece of loot. */
export interface LootEntity extends LaunchedInst {
  readonly components: LaunchedInst['components'] & {
    readonly inventoryitem?: { InheritWorldWetnessAtTarget(target: LootInst): void };
    readonly heavyobstaclephysics?: { ForceDropPhysics(): void };
    readonly burnable?: { StartWildfire(): void };
  };
  getPhysicsRadius(fallback: number): number;
  PushEvent(name: string, data: unknown): void;
}

/**
 * SpawnPrefab of a piece of loot, set down at `position`; FlingItem throws it from there. A host without the prefab, or
 * one that throws the loot itself, returns undefined.
 */
export type LootSpawn = (prefab: string, position: ReadonlyVector3, skinId?: string) => LootEntity | undefined;

interface WeightedLoot {
  readonly prefab: string;
  readonly weight: number;
}

export type ChanceLootTable = readonly (readonly [prefab: string, chance: number])[];

/** Lua 21. */
const LootTables = new Map<string, ChanceLootTable>();

/** Lua 22-24. */
export function SetSharedLootTable(name: string, table: ChanceLootTable): void {
  // Lua 23: LootTables[name] = table
  LootTables.set(name, table);
}

/** Lua 92-98. */
function WeightedRandomLootTotal(loot: readonly WeightedLoot[]): number {
  // Lua 93: local total = 0
  let total = 0;
  // Lua 94: pairs(loot)
  for (const v of loot) {
    // Lua 95: total = total + v.weight
    total = total + v.weight;
  }
  // Lua 97: return total
  return total;
}

/** util.lua GetRandomWithVariance. */
function GetRandomWithVariance(baseval: number, randomval: number): number {
  return baseval + (Math.random() * 2 * randomval - randomval);
}

/** The engine's PrefabExists, of the items loot can be. */
function PrefabExists(name: string): boolean {
  return Object.hasOwn(groundItems.items, name);
}

/** Lua 404. */
const DONT_BURN_LOOT_TAGS = ['tree', 'boulder'];

/** Lua 1-19: components/lootdropper.lua `LootDropper`. `spawn` is SpawnPrefab in the inst's world. */
export class LootDropper {
  readonly inst: LootInst;
  numrandomloot?: number;
  private randomloot?: WeightedLoot[];
  private randomhauntedloot?: WeightedLoot[];
  chancerandomloot?: number;
  // Not ported (Lua 6, 44, 48, 53, 61, 65): totalrandomweight and totalhauntedrandomweight are kept but never read.
  private chanceloot?: { readonly prefab: string; readonly chance: number }[];
  private ifnotchanceloot?: { readonly prefab: string }[];
  private droppingchanceloot = false;
  loot?: readonly string[];
  chanceloottable?: string;
  trappable = true;
  droprecipeloot = true;
  // Not ported (Lua 16): self.lootfn is never read.
  private lootsetupfn?: (lootdropper: LootDropper) => void;
  private flingtargetpos?: ReadonlyVector3;
  private flingtargetvariance?: number;
  /** FlingItem's speeds and height, in DST units; unset ones take its defaults. */
  min_speed?: number;
  max_speed?: number;
  y_speed?: number;
  y_speed_variance?: number;
  y_offset?: number;
  spawn_loot_inside_prefab?: boolean;
  private readonly spawn: LootSpawn;

  constructor(inst: LootInst, spawn: LootSpawn) {
    // Lua 2: self.inst = inst
    this.inst = inst;
    this.spawn = spawn;
  }

  /** Lua 26-28. */
  SetChanceLootTable(name: string | undefined): void {
    // Lua 27: self.chanceloottable = name
    this.chanceloottable = name;
  }

  /** Lua 30-35. */
  SetLoot(loots: readonly string[] | undefined): void {
    // Lua 31: self.loot = loots
    this.loot = loots;
    // Lua 32: self.chanceloot = nil
    this.chanceloot = undefined;
    // Lua 33: self.randomloot = nil
    this.randomloot = undefined;
    // Lua 34: self.numrandomloot = nil
    this.numrandomloot = undefined;
  }

  /** Lua 37-39. */
  SetLootSetupFn(fn: ((lootdropper: LootDropper) => void) | undefined): void {
    // Lua 38: self.lootsetupfn = fn
    this.lootsetupfn = fn;
  }

  /** Lua 41-49. */
  AddRandomLoot(prefab: string, weight: number): void {
    // Lua 42-43: if not self.randomloot then self.randomloot = {} end
    this.randomloot ??= [];
    // Lua 47: table.insert(self.randomloot, { prefab = prefab, weight = weight })
    this.randomloot.push({ prefab, weight });
  }

  /** Lua 51-55. */
  ClearRandomLoot(): void {
    // Lua 52: self.randomloot = nil
    this.randomloot = undefined;
    // Lua 54: self.numrandomloot = nil
    this.numrandomloot = undefined;
  }

  /** Lua 58-66. This overrides the normal loot table while haunted. */
  AddRandomHauntedLoot(prefab: string, weight: number): void {
    // Lua 59-60: if not self.randomhauntedloot then self.randomhauntedloot = {} end
    this.randomhauntedloot ??= [];
    // Lua 64: table.insert(self.randomhauntedloot, { prefab = prefab, weight = weight })
    this.randomhauntedloot.push({ prefab, weight });
  }

  /** Lua 68-73. */
  AddChanceLoot(prefab: string, chance: number): void {
    // Lua 69-70: if not self.chanceloot then self.chanceloot = {} end
    this.chanceloot ??= [];
    // Lua 72: table.insert(self.chanceloot, { prefab = prefab, chance = chance })
    this.chanceloot.push({ prefab, chance });
  }

  /** Lua 75-80. */
  AddIfNotChanceLoot(prefab: string): void {
    // Lua 76-77: if not self.ifnotchanceloot then self.ifnotchanceloot = {} end
    this.ifnotchanceloot ??= [];
    // Lua 79: table.insert(self.ifnotchanceloot, { prefab = prefab })
    this.ifnotchanceloot.push({ prefab });
  }

  /** Lua 82-85. */
  ClearChanceLoot(): void {
    // Lua 83: self.chanceloot = nil
    this.chanceloot = undefined;
    // Lua 84: self.ifnotchanceloot = nil
    this.ifnotchanceloot = undefined;
  }

  /** Lua 87-90. */
  GetRandomLootTable(): readonly WeightedLoot[] | undefined {
    // Lua 88-89: return (self.inst.components.hauntable and self.inst.components.hauntable.haunted) and self.randomhauntedloot
    //   or self.randomloot
    return (this.inst.components?.hauntable?.IsHaunted() ? this.randomhauntedloot : undefined) ?? this.randomloot;
  }

  /** Lua 99-112. */
  PickRandomLoot(): string | undefined {
    // Lua 100: local randomloot = self:GetRandomLootTable()
    const randomloot = this.GetRandomLootTable();
    // Lua 101: randomloot
    if (randomloot) {
      // Lua 104: local rnd = math.random() * WeightedRandomLootTotal(randomloot)
      let rnd = Math.random() * WeightedRandomLootTotal(randomloot);
      // Lua 105: pairs(randomloot)
      for (const v of randomloot) {
        // Lua 106: rnd = rnd - v.weight
        rnd = rnd - v.weight;
        // Lua 107: rnd <= 0
        if (rnd <= 0) {
          // Lua 108: return v.prefab
          return v.prefab;
        }
      }
    }
    return undefined;
  }

  /** Lua 114-132. */
  GetFullRecipeLoot(recipe: DeconstructionRecipe): string[] {
    // Lua 115
    const loots: string[] = [];
    // Lua 117-118
    for (const v of recipe.ingredients) {
      for (let n = 1; n <= v.amount; n++) {
        // Lua 119
        const deconstructed = v.deconstruct ? getRecipe(v.type) : undefined;
        if (deconstructed) {
          // Lua 120-123
          loots.push(...this.GetFullRecipeLoot(deconstructed));
        } else {
          // Lua 125
          loots.push(v.type);
        }
      }
    }
    // Lua 131
    return loots;
  }

  /** Lua 134-161. */
  GetRecipeLoot(recipe: DeconstructionRecipe): string[] {
    // Lua 135: local percent = 1
    let percent = 1;
    // Lua 137: local loots = {}
    const loots: string[] = [];
    // Lua 139: self.inst.components.finiteuses
    if (this.inst.components?.finiteuses) {
      // Lua 140: percent = self.inst.components.finiteuses:GetPercent()
      percent = this.inst.components.finiteuses.GetPercent?.() ?? 1;
    }
    // Lua 143: for k,v in ipairs(recipe.ingredients) do
    for (const v of recipe.ingredients) {
      // Lua 144: local amt = math.ceil( (v.amount * TUNING.HAMMER_LOOT_PERCENT) * percent)
      let amt = Math.ceil(v.amount * HAMMER_LOOT_PERCENT * percent);
      // Lua 145: self.inst:HasTag("burnt")
      if (this.inst.hasTag?.('burnt')) {
        // Lua 146: amt = math.ceil( (v.amount * TUNING.BURNT_HAMMER_LOOT_PERCENT) * percent)
        amt = Math.ceil(v.amount * BURNT_HAMMER_LOOT_PERCENT * percent);
      }
      // Lua 148: for n = 1, amt do
      for (let n = 1; n <= amt; n++) {
        // Lua 149: v.deconstruct
        const deconstructed = v.deconstruct ? getRecipe(v.type) : undefined;
        if (deconstructed) {
          // Lua 150-153: the loots of self:GetRecipeLoot(AllRecipes[v.type])
          loots.push(...this.GetRecipeLoot(deconstructed));
        } else {
          // Lua 155: table.insert(loots, v.type)
          loots.push(v.type);
        }
      }
    }
    // Lua 160: return loots
    return loots;
  }

  /** Lua 163-171. */
  GetLuckyUser(): LuckyUser | undefined {
    // Lua 164: local health = self.inst.components.health
    const health = this.inst.components?.health;
    // Lua 165: local workable = self.inst.components.workable
    const workable = this.inst.components?.workable;
    const isValid = (user: LuckyUser) => user.IsValid?.() !== false;
    // Lua 166: health and health.causeofdeath and health.causeofdeath:IsValid()
    if (health?.causeofdeath && isValid(health.causeofdeath)) {
      // Lua 167: return health.causeofdeath
      return health.causeofdeath;
      // Lua 168: workable and workable.lastworker and workable.lastworker:IsValid()
    } else if (workable?.lastworker && isValid(workable.lastworker)) {
      // Lua 169: return workable.lastworker
      return workable.lastworker;
    }
    return undefined;
  }

  /** Lua 173-184. */
  GetChance(chance: number): number {
    // Not ported (Lua 178-181): there is no luck stat, under which GetEntityLuckChance returns the chance unchanged.
    //   local lucky_user = self:GetLuckyUser()
    //   if lucky_user then
    //     return GetEntityLuckChance(lucky_user, chance, LuckFormulas.LootDropperChance)
    //   end
    // Lua 183: return chance
    return chance;
  }

  /** Lua 186-257. */
  GenerateLoot(): string[] {
    // Lua 187: local loots = {}
    const loots: string[] = [];
    // Lua 189-191: if self.lootsetupfn then self.lootsetupfn(self) end
    this.lootsetupfn?.(this);
    // Lua 193: self.numrandomloot and math.random() <= self:GetChance(self.chancerandomloot or 1)
    if (this.numrandomloot !== undefined && Math.random() <= this.GetChance(this.chancerandomloot ?? 1)) {
      // Lua 194: for k = 1, self.numrandomloot do
      for (let k = 1; k <= this.numrandomloot; k++) {
        // Lua 195: local loot = self:PickRandomLoot()
        const loot = this.PickRandomLoot();
        // Lua 196-198: if loot then table.insert(loots, loot) end
        if (loot !== undefined) {
          loots.push(loot);
        }
      }
    }
    // Lua 202: self.chanceloot
    if (this.chanceloot) {
      // Lua 203: pairs(self.chanceloot)
      for (const v of this.chanceloot) {
        // Lua 204: v.chance >= 1.0
        if (v.chance >= 1) {
          loots.push(v.prefab);
          // Lua 206: math.random() <= self:GetChance(v.chance)
        } else if (Math.random() <= this.GetChance(v.chance)) {
          loots.push(v.prefab);
          // Lua 208: self.droppingchanceloot = true
          this.droppingchanceloot = true;
        }
      }
    }
    // Lua 213: self.chanceloottable
    if (this.chanceloottable !== undefined) {
      // Lua 214-215: local loot_table = LootTables[self.chanceloottable]
      const loot_table = LootTables.get(this.chanceloottable);
      if (loot_table) {
        // Lua 216-218: for i, entry in ipairs(loot_table) do
        for (const [prefab, chance] of loot_table) {
          // Lua 219: chance >= 1.0
          if (chance >= 1) {
            loots.push(prefab);
            // Lua 221: math.random() <= self:GetChance(chance)
          } else if (Math.random() <= this.GetChance(chance)) {
            loots.push(prefab);
            // Lua 223: self.droppingchanceloot = true
            this.droppingchanceloot = true;
          }
        }
      }
    }
    // Lua 229: not self.droppingchanceloot and self.ifnotchanceloot
    if (!this.droppingchanceloot && this.ifnotchanceloot) {
      // Lua 230: self.inst:PushEvent("ifnotchanceloot")
      this.inst.PushEvent?.('ifnotchanceloot', undefined);
      // Lua 231-233: each of pairs(self.ifnotchanceloot)
      loots.push(...this.ifnotchanceloot.map(v => v.prefab));
    }
    // Lua 236: self.loot
    if (this.loot) {
      // Lua 237-239: each of ipairs(self.loot)
      loots.push(...this.loot);
    }
    // Lua 242: self.droprecipeloot
    if (this.droprecipeloot) {
      // Lua 243: local recipe = AllRecipes[self.inst.prefab]
      const recipe = this.inst.prefab === undefined ? undefined : getRecipe(this.inst.prefab);
      // Lua 244: recipe
      if (recipe) {
        // Lua 245-248: the loots of self:GetRecipeLoot(recipe)
        loots.push(...this.GetRecipeLoot(recipe));
      }
    }
    // Lua 252: self.inst:HasTag("burnt") and math.random() < .4
    if (this.inst.hasTag?.('burnt') && Math.random() < 0.4) {
      // Lua 253: table.insert(loots, "charcoal")
      loots.push('charcoal');
    }
    // Lua 256: return loots
    return loots;
  }

  // Not ported (Lua 259-314): GetAllPossibleLoot serves the scrapbook and wagpunk bits, which are not ported.
  // /** Lua 259-314. */
  // GetAllPossibleLoot(setuploot: unknown): unknown {
  //   return TODO<unknown>(313);
  // }

  /** Lua 316-319. Loot flies towards `pos`, `variance` degrees to either side; nil flings it in any direction. */
  SetFlingTarget(pos: ReadonlyVector3 | undefined, variance?: number): void {
    // Lua 317: self.flingtargetpos = pos
    this.flingtargetpos = pos;
    // Lua 318: self.flingtargetvariance = variance
    this.flingtargetvariance = variance;
  }

  /** Lua 321-370. `pt` is a scene position; the speeds are DST units, which the loot's body scales. */
  FlingItem(loot: LootEntity | undefined, pt: ReadonlyVector3 = this.inst.getPosition()): void {
    if (loot !== undefined) {
      const physics = Physics(loot);
      // Lua 327: loot.Transform:SetPosition(pt:Get()). An inst stays on the ground; its body keeps the height.
      const y = pt.y / WORLD_SCALE;
      const { x, z } = pt;
      loot.setPosition(x, 0, z);
      // Lua 329-333: the fling fields or their defaults.
      const min_speed = this.min_speed ?? 0;
      const max_speed = this.max_speed ?? 2;
      const y_speed = this.y_speed ?? 8;
      const y_speed_variance = this.y_speed_variance ?? 4;
      const y_offset = this.y_offset ?? 0;
      // Lua 335: loot.Physics ~= nil
      if (physics !== undefined) {
        physics.Teleport(x, y, z);
        // Lua 336-337: around flingtargetpos, or math.random() * TWOPI
        const angle =
          this.flingtargetpos !== undefined && this.inst.GetAngleToPoint !== undefined
            ? GetRandomWithVariance(this.inst.GetAngleToPoint(this.flingtargetpos), this.flingtargetvariance ?? 0) *
              DEGREES
            : Math.random() * TWOPI;
        // Lua 338: local speed = min_speed + math.random() * (max_speed - min_speed)
        const speed = min_speed + Math.random() * (max_speed - min_speed);
        // Not ported (Lua 339-346): an item spawned this frame is awake or asleep only once its tile settles, so it always flies.
        //   if loot:IsAsleep() then
        //     local radius = .5 * speed + (self.inst.Physics ~= nil and loot:GetPhysicsRadius(1) + self.inst:GetPhysicsRadius(1) or 0)
        //     TryTeleportToLaunchPos(loot, pt.x + math.cos(angle) * radius, 0, pt.z - math.sin(angle) * radius)
        //   else
        // Lua 347-348
        const sinangle = Math.sin(angle);
        const cosangle = Math.cos(angle);
        // Lua 349: self.inst ~= nil and self.inst.Physics ~= nil
        const instRadius = this.inst.getPhysicsRadius?.(undefined);
        if (instRadius !== undefined) {
          // Lua 350: local radius = loot:GetPhysicsRadius(1) + self.inst:GetPhysicsRadius(1)
          let radius = loot.getPhysicsRadius(dstUnitsToWorld(INVENTORY_PHYSICS_RADIUS)) + instRadius;
          // Lua 351: not self.spawn_loot_inside_prefab
          if (!this.spawn_loot_inside_prefab) {
            TryTeleportToLaunchPos(loot, x + cosangle * radius, y + y_offset, z - sinangle * radius);
          } else {
            // Lua 358: radius = radius * math.random()
            radius = radius * Math.random();
            TryTeleportToLaunchPos(loot, x + cosangle * radius, y + y_offset + 0.5, z - sinangle * radius);
          }
        }
        // Lua 366: loot.Physics:SetVel(speed * cosangle, GetRandomWithVariance(y_speed, y_speed_variance), speed * -sinangle)
        physics.SetVel(speed * cosangle, GetRandomWithVariance(y_speed, y_speed_variance), speed * -sinangle);
      }
    }
  }

  /** Lua 372-402. */
  SpawnLootPrefab(lootprefab: string, pt?: ReadonlyVector3, skinId?: string): LootEntity | undefined {
    // Lua 374: local loot = SpawnPrefab( lootprefab, linked_skinname, skin_id, userid )
    const loot = this.spawn(lootprefab, pt ?? this.inst.getPosition(), skinId);
    if (loot !== undefined) {
      // Lua 376: loot.components.inventoryitem ~= nil
      if (loot.components.inventoryitem !== undefined) {
        if (this.inst.components?.inventoryitem !== undefined) {
          // Not ported (Lua 378): inventoryitem keeps no moisture value to inherit.
          //   loot.components.inventoryitem:InheritMoisture(self.inst.components.inventoryitem:GetMoisture(), self.inst.components.inventoryitem:IsWet())
        } else {
          // Lua 380: loot.components.inventoryitem:InheritWorldWetnessAtTarget(self.inst)
          loot.components.inventoryitem.InheritWorldWetnessAtTarget(this.inst);
        }
      }
      // Lua 384-386
      loot.components.heavyobstaclephysics?.ForceDropPhysics();
      // Lua 389: self:FlingItem(loot, pt)
      this.FlingItem(loot, pt);
      // Lua 391-392
      loot.PushEvent('on_loot_dropped', { dropper: this.inst });
      this.inst.PushEvent?.('loot_prefab_spawned', { loot });
      // Lua 394-397: make it smoulder when dropped if the parent was in controlled burn
      if (this.inst.components?.burnable?.GetControlledBurn()) {
        loot.components.burnable?.StartWildfire();
      }
    }
    return loot;
  }

  /** Lua 405-458. */
  DropLoot(pt?: ReadonlyVector3, prefabs: string[] = this.GenerateLoot()): void {
    const { inst } = this;
    const burnable = inst.components?.burnable;
    const hasTag = (tag: string) => inst.hasTag?.(tag) === true;
    // Lua 408-411
    if (
      hasTag('burnt') ||
      (burnable !== undefined && burnable.IsBurning() && (inst.components?.fueled === undefined || burnable.ignorefuel))
    ) {
      // Lua 414: local isstructure = self.inst:HasTag("structure")
      const isstructure = hasTag('structure');
      // Lua 415-431
      for (const [k, v] of prefabs.entries()) {
        const override = BURNED_LOOT_OVERRIDES[v];
        if (override !== undefined) {
          prefabs[k] = override;
        } else if (PrefabExists(`${v}_cooked`)) {
          prefabs[k] = `${v}_cooked`;
        } else if (PrefabExists(`cooked${v}`)) {
          prefabs[k] = `cooked${v}`;
        } else if (burnable?.GetControlledBurn()) {
          // Leave it be, but we will drop it smouldering.
        } else if ((!isstructure && !DONT_BURN_LOOT_TAGS.some(hasTag)) || hasTag('hive')) {
          // because trees have specific burnt loot and "hive"s are structures...
          prefabs[k] = 'ash';
        }
      }
    }
    // Lua 433-435
    for (const v of prefabs) {
      this.SpawnLootPrefab(v, pt);
    }
    // Not ported (Lua 437-455): special events (Winter's Feast ornaments and food).
    //   if IsSpecialEventActive(SPECIAL_EVENTS.WINTERS_FEAST) then ... end
    // Not ported (Lua 457): only wortox.lua's and willow.lua's unported listeners hear it.
    //   TheWorld:PushEvent("entity_droploot", { inst = self.inst })
  }
}
