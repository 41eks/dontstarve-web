// Ported from components/deployhelper.lua.
import type { Vector3 } from 'three';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { BuilderRecipe } from './builder';
import type { LuaFn } from './luaFn';

export interface DeployHelperPlacer {
  getPosition(): Vector3;
  readonly deployhelper_key?: string;
}

// Lua 1: local DEPLOY_HELPERS = {}
const DEPLOY_HELPERS = new Set<DeployHelper>();

/** Lua 4-15. The range and position are in world units. */
export function TriggerDeployHelpers(
  position: Vector3,
  range: number,
  recipe: BuilderRecipe | undefined,
  placerinst: DeployHelperPlacer,
): void {
  // Lua 5: range = range * range
  range = range * range;
  // Lua 6: pairs(DEPLOY_HELPERS)
  for (const helper of DEPLOY_HELPERS) {
    if (
      // Lua 7-11: filters, distance and the prefab's canenablehelper callback.
      ((!helper.keyfilters && !helper.recipefilters) ||
        (recipe !== undefined && helper.recipefilters?.has(recipe.name)) ||
        (placerinst.deployhelper_key !== undefined && helper.keyfilters?.has(placerinst.deployhelper_key))) &&
      helper.inst.getPosition().distanceToSquared(position) < range &&
      (helper.canenablehelper === undefined || helper.canenablehelper(helper.inst))
    ) {
      // Lua 12: helper:StartHelper((recipe and recipe.name) or placerinst.deployhelper_key, placerinst)
      helper.StartHelper(recipe?.name ?? placerinst.deployhelper_key, placerinst);
    }
  }
}

/** Lua 17-25: components/deployhelper.lua DeployHelper. */
export class DeployHelper<Inst extends PrefabInstance = PrefabInstance> {
  readonly inst: Inst;
  recipefilters?: Set<string>;
  keyfilters?: Set<string>;
  /** The number of wall updates the helper stays visible without a new placer trigger (Lua 55-87). */
  private delay?: number;
  onenablehelper?: LuaFn<[inst: Inst, enabled: boolean, recipename?: string, placerinst?: DeployHelperPlacer]>;
  canenablehelper?: LuaFn<[inst: Inst], boolean>;
  onstarthelper?: LuaFn<[inst: Inst, recipename: string | undefined, placerinst: DeployHelperPlacer]>;

  constructor(inst: Inst) {
    // Lua 18: self.inst = inst
    this.inst = inst;
    // Lua 23: self.onenablehelper = nil
    this.onenablehelper = undefined;
  }

  /** Lua 27-30. */
  OnEntitySleep(): void {
    // Lua 28: DEPLOY_HELPERS[self] = nil
    DEPLOY_HELPERS.delete(this);
    // Lua 29: self:StopHelper()
    this.StopHelper();
  }

  /** Lua 32-34. */
  OnEntityWake(): void {
    // Lua 33: DEPLOY_HELPERS[self] = true
    DEPLOY_HELPERS.add(this);
  }

  // Lua 36: DeployHelper.OnRemoveEntity = DeployHelper.OnEntitySleep
  OnRemoveEntity(): void {
    this.OnEntitySleep();
  }

  // Lua 37: DeployHelper.OnRemoveFromEntity = DeployHelper.OnEntitySleep
  OnRemoveFromEntity(): void {
    this.OnEntitySleep();
  }

  /** Lua 39-45. */
  AddRecipeFilter(recipename: string): void {
    if (
      // Lua 40: self.recipefilters
      this.recipefilters
    ) {
      // Lua 41: self.recipefilters[recipename] = true
      this.recipefilters.add(recipename);
    } else {
      // Lua 43: self.recipefilters = { [recipename] = true }
      this.recipefilters = new Set([recipename]);
    }
  }

  /** Lua 47-53. */
  AddKeyFilter(key: string): void {
    if (
      // Lua 48: self.keyfilters
      this.keyfilters
    ) {
      // Lua 49: self.keyfilters[key] = true
      this.keyfilters.add(key);
    } else {
      // Lua 51: self.keyfilters = { [key] = true }
      this.keyfilters = new Set([key]);
    }
  }

  /** Lua 55-69. */
  StartHelper(recipename: string | undefined, placerinst: DeployHelperPlacer): void {
    if (
      // Lua 56: self.delay
      this.delay !== undefined
    ) {
      // Lua 57: self.delay = 2
      this.delay = 2;
    } else if (
      // Lua 58: not self.inst:IsAsleep()
      !this.inst.IsAsleep()
    ) {
      // Lua 59: self.delay = 2
      this.delay = 2;
      // Lua 60: self.inst:StartWallUpdatingComponent(self)
      this.inst.StartWallUpdatingComponent(this);
      if (
        // Lua 61: self.onenablehelper
        this.onenablehelper
      ) {
        // Lua 62: self.onenablehelper(self.inst, true, recipename, placerinst)
        this.onenablehelper(this.inst, true, recipename, placerinst);
      }
    }
    if (
      // Lua 66: self.onstarthelper
      this.onstarthelper
    ) {
      // Lua 67: self.onstarthelper(self.inst, recipename, placerinst)
      this.onstarthelper(this.inst, recipename, placerinst);
    }
  }

  /** Lua 71-79. */
  StopHelper(): void {
    if (
      // Lua 72: self.delay
      this.delay !== undefined
    ) {
      // Lua 73: self.delay = nil
      this.delay = undefined;
      // Lua 74: self.inst:StopWallUpdatingComponent(self)
      this.inst.StopWallUpdatingComponent(this);
      if (
        // Lua 75: self.onenablehelper
        this.onenablehelper
      ) {
        // Lua 76: self.onenablehelper(self.inst, false)
        this.onenablehelper(this.inst, false);
      }
    }
  }

  /** Lua 81-87. */
  OnWallUpdate(): void {
    if (
      // Lua 82: self.delay > 1
      this.delay !== undefined &&
      this.delay > 1
    ) {
      // Lua 83: self.delay = self.delay - 1
      this.delay -= 1;
    } else {
      // Lua 85: self:StopHelper()
      this.StopHelper();
    }
  }
}
