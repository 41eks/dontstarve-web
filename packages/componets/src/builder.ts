import {
  createEffect,
  createSignal,
  readonlySignal,
  watchSignal,
  getBoundWatchWorldContent,
  WorldContentKey,
  type GetWatchWorldContent,
  type ReadonlySignal,
} from '@dontstarve-web/signals';
import type { Vector3 } from 'three';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import type { PrototyperDoer, PrototyperInst } from './prototyper';
import { CanPrototypeRecipe, CreateTechTree, TECH } from './techtree';
import type { CharacterIngredient, InventoryRecipeDefinition } from '../../inventory/src/types';
import { Health } from './health';
import { InventoryStore } from '../../inventory/src/store';
import { createBufferedAction, type PlayerActionDoer } from '../../stategraphs/src/actionfns';

type BuildRecipe = Pick<
  InventoryRecipeDefinition,
  'productId' | 'buffered' | 'minSpacing' | 'buildDistance' | 'builderTag'
>;

declare module './entityEvents' {
  interface EntityEventData {
    /** builder.lua RemoveIngredients and resurrectionstatue.lua onattunecost, before the health is taken. */
    consumehealthcost: undefined;
  }
}

/** tuning.lua OLDAGE_HEALTH_SCALE */
const OLDAGE_HEALTH_SCALE = 40 / 100;

/** A crafted recipe: its name and `tech`, the constants.lua TECH entry recipes.lua gives it (NONE when absent). */
export interface BuilderRecipe {
  readonly name: string;
  readonly tech?: string;
}

function recipeLevel(recipe: BuilderRecipe) {
  const level = TECH[recipe.tech ?? 'NONE'];
  if (!level) {
    throw new Error(`Recipe ${recipe.name} names an unknown TECH.${recipe.tech}`);
  }
  return level;
}

interface BuildProduct {
  setRotation(rotation: number): void;
  PushEvent(name: 'onbuilt', data: { readonly builder: BuilderInst }): void;
}

interface BuilderInst extends PrototyperDoer {
  readonly components?: object;
}

function getInventory(inst: BuilderInst): InventoryStore | undefined {
  const components = inst.components;
  return components && 'inventory' in components && components.inventory instanceof InventoryStore
    ? components.inventory
    : undefined;
}

function getHealth(inst: BuilderInst): Health | undefined {
  const components = inst.components;
  return components && 'health' in components && components.health instanceof Health ? components.health : undefined;
}

function canBufferBuild(inst: BuilderInst): inst is BuilderInst & PlayerActionDoer {
  return !!getInventory(inst) && 'position' in inst && inst.PushEvent !== undefined;
}

export interface BuilderWorld {
  findEntities(
    position: Vector3,
    radius: number,
    mustTags: readonly string[],
    cantTags: readonly string[],
  ): PrototyperInst[];
  placement?: {
    recipe(id: string): BuildRecipe | undefined;
    CanDeployRecipeAtPoint(point: ReadonlyVector3, recipe: BuildRecipe): boolean;
    SpawnPrefab(prefab: string, point: Vector3, skin?: string): BuildProduct | undefined;
  };
  researchMachineDistance?: number;
  getWatchWorldContent?: GetWatchWorldContent;
  /** World query-index changes: creation, removal, activity and tags. */
  entitiesChanged?: ReadonlySignal<number>;
}

/** builder.lua's tech selection, evaluated on position/query/configuration changes. */
export class Builder {
  private readonly techTrees = createSignal(CreateTechTree());
  readonly accessible_tech_trees = readonlySignal(this.techTrees);
  private current?: PrototyperInst;
  private override?: PrototyperInst;
  private enabled = true;
  private disposed = false;
  private stopRemoval?: () => void;
  private readonly cleanups: (() => void)[] = [];
  private readonly stationWatches = new Map<PrototyperInst, () => void>();
  private readonly inst: BuilderInst;
  private readonly world: BuilderWorld;
  readonly exclude_tags = ['INLIMBO', 'fire'];

  constructor(inst: BuilderInst, world: BuilderWorld) {
    this.inst = inst;
    this.world = world;
    const removal = watchSignal(inst.removal, stop => {
      this.stopRemoval = stop;
    });
    createEffect(() => {
      if (removal.get()) {
        this.dispose();
      }
    });
    if (this.disposed) {
      return;
    }
    const positions = (world.getWatchWorldContent ?? getBoundWatchWorldContent())?.(
      WorldContentKey.PlayerPositions,
      stop => this.cleanups.push(stop),
    );
    const entities = world.entitiesChanged && watchSignal(world.entitiesChanged, stop => this.cleanups.push(stop));
    if (positions || entities) {
      createEffect(() => {
        positions?.get();
        entities?.get();
        this.EvaluateTechTrees();
      });
    }
  }
  get current_prototyper(): PrototyperInst | undefined {
    return this.current;
  }

  /** builder.lua CanLearn: recipes that declare builder_tag require that tag on the builder. */
  CanLearn(recipe: Pick<InventoryRecipeDefinition, 'builderTag'>): boolean {
    return recipe.builderTag === undefined || this.inst.hasTag(recipe.builderTag);
  }

  /**
   * Lua 593-619, for the one CHARACTER_INGREDIENT the project's recipes take: HEALTH.
   * Not ported (Lua 601-617): MAX_HEALTH, SANITY and MAX_SANITY.
   */
  HasCharacterIngredient(ingredient: CharacterIngredient): boolean {
    const health = getHealth(this.inst);
    // Round up health to match UI display
    const amount_required = this.inst.hasTag('health_as_oldage')
      ? Math.ceil(ingredient.amount * OLDAGE_HEALTH_SCALE)
      : ingredient.amount;
    // Don't die from crafting!
    return health !== undefined && Math.ceil(health.currenthealth) > amount_required;
  }

  /** Lua 934-938: HasIngredients' character ingredients. The inventory checks the items as it takes them. */
  HasCharacterIngredients(recipe: Pick<InventoryRecipeDefinition, 'characterIngredients'>): boolean {
    return (recipe.characterIngredients ?? []).every(v => this.HasCharacterIngredient(v));
  }

  /** Lua 567-572: RemoveIngredients' character ingredients, once the items are taken. */
  RemoveCharacterIngredients(recipe: Pick<InventoryRecipeDefinition, 'characterIngredients'>): void {
    for (const v of recipe.characterIngredients ?? []) {
      this.inst.PushEvent?.('consumehealthcost', undefined);
      getHealth(this.inst)!.DoDelta(-v.amount, false, 'builder', true, undefined, true);
    }
  }

  CanBuildAtPoint(recipeId: string, point: ReadonlyVector3, skin?: string): boolean {
    const placement = this.world.placement;
    const recipe = placement?.recipe(recipeId);
    const inventory = getInventory(this.inst);
    return (
      this.enabled &&
      !this.disposed &&
      !this.inst.isRemoved &&
      !!placement &&
      !!recipe?.buffered &&
      this.CanLearn(recipe) &&
      inventory?.isBuffered(recipeId) === true &&
      inventory.bufferedSkin(recipeId) === skin &&
      placement.CanDeployRecipeAtPoint(point, recipe)
    );
  }

  /** builder.lua MakeRecipeAtPoint: only a paid recipe with a placer can start a point build. */
  MakeRecipeAtPoint(recipeId: string, point: Vector3, rotation: number, skin?: string): boolean {
    const inst = this.inst;
    if (!canBufferBuild(inst) || !this.CanBuildAtPoint(recipeId, point, skin)) {
      return false;
    }
    const recipe = this.world.placement?.recipe(recipeId);
    const pos = point.clone();
    return (
      inst.components.playercontroller?.DoAction(
        createBufferedAction(
          'BUILD',
          {
            doer: inst,
            pos,
            recipe: recipeId,
            rotation,
            skin,
            distance: recipe?.buildDistance,
          },
          () =>
            inst.components.inventory.isBuffered(recipeId) && inst.components.inventory.bufferedSkin(recipeId) === skin,
        ),
      ) ?? false
    );
  }

  /** ACTIONS.BUILD commits at the stategraph's hit frame. An invalid point or failed spawn leaves the build paid. */
  DoBuild(recipeId: string, point: Vector3, rotation = 0, skin?: string): boolean {
    const placement = this.world.placement;
    const inventory = getInventory(this.inst);
    const recipe = placement?.recipe(recipeId);
    if (!placement || !inventory || !recipe || !this.CanBuildAtPoint(recipeId, point, skin)) {
      return false;
    }
    let product: BuildProduct | undefined;
    if (
      !inventory.CommitBufferedBuild(recipeId, skin, () => {
        product = placement.SpawnPrefab(recipe.productId, point, skin);
        return product !== undefined;
      }) ||
      !product
    ) {
      return false;
    }
    product.setRotation(rotation);
    product.PushEvent('onbuilt', { builder: this.inst });
    return true;
  }

  /** builder.lua ActivateCurrentResearchMachine(recipe). */
  ActivateCurrentResearchMachine(recipe: BuilderRecipe): void {
    const station = this.current;
    if (station?.components.prototyper && !station.isRemoved) {
      station.components.prototyper.Activate(this.inst, recipe);
    }
  }

  /**
   * builder.lua TryActivateCurrentResearchMachineOnFreeBuild(self, recipe), the branch MakeRecipeFromMenu's success
   * action and BufferBuild take in free-build mode: this project crafts every recipe without learning it, so free-build
   * prototyping is its path. No recipe is ever learned (`self.recipes` stays empty), and `craftingstation` is not
   * ported, so the station's tech must cover the recipe's level.
   */
  TryActivateCurrentResearchMachineOnFreeBuild(recipe: BuilderRecipe): void {
    if (this.current?.components.prototyper && CanPrototypeRecipe(recipeLevel(recipe), this.techTrees.value)) {
      this.ActivateCurrentResearchMachine(recipe);
    }
  }

  private eligible(station: PrototyperInst): boolean {
    return (
      !station.isRemoved &&
      station.hasTag('prototyper') &&
      !this.exclude_tags.some(tag => station.hasTag(tag)) &&
      !!station.components.prototyper &&
      (!station.components.prototyper.restrictedtag || this.inst.hasTag(station.components.prototyper.restrictedtag))
    );
  }
  UsePrototyper(station?: PrototyperInst): boolean {
    if (!this.enabled || this.disposed || (station && !this.eligible(station))) {
      return false;
    }
    this.override = station;
    this.EvaluateTechTrees();
    return true;
  }
  SetCraftingEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.EvaluateTechTrees();
  }

  private watchStations(stations: PrototyperInst[]): void {
    for (const [station, stop] of this.stationWatches) {
      if (!stations.includes(station)) {
        stop();
        this.stationWatches.delete(station);
      }
    }
    for (const station of stations) {
      if (!station.components.prototyper || this.stationWatches.has(station)) {
        continue;
      }
      const stops: (() => void)[] = [];
      const config = watchSignal(station.components.prototyper.configurationChanged, stop => stops.push(stop));
      const removal = watchSignal(station.removal, stop => stops.push(stop));
      this.stationWatches.set(station, () => stops.forEach(stop => stop()));
      let initialized = false;
      createEffect(() => {
        config.get();
        removal.get();
        if (initialized) {
          this.EvaluateTechTrees();
        }
        initialized = true;
      });
    }
  }

  EvaluateTechTrees(): void {
    if (this.disposed) {
      return;
    }
    const old = this.current;
    const position = this.inst.getPosition();
    let stations: PrototyperInst[] = [];
    if (
      this.override &&
      (!this.enabled ||
        !this.eligible(this.override) ||
        !this.override.components.prototyper!.CanUsePrototyper(this.inst))
    ) {
      this.override = undefined;
    }
    if (this.enabled) {
      stations = this.override
        ? [this.override]
        : this.world
            .findEntities(position, this.world.researchMachineDistance ?? 4, ['prototyper'], this.exclude_tags)
            .sort((a, b) => a.getPosition().distanceToSquared(position) - b.getPosition().distanceToSquared(position));
    }
    this.current = undefined;
    this.watchStations(stations);
    for (const station of stations) {
      if (!this.eligible(station)) {
        continue;
      }
      if (!this.current) {
        station.components.prototyper!.TurnOn(this.inst);
        this.current = station;
      } else {
        station.components.prototyper!.TurnOff(this.inst);
      }
    }
    if (old !== this.current && old && !old.isRemoved) {
      old.components.prototyper?.TurnOff(this.inst);
    }
    const trees = this.current?.components.prototyper?.GetTechTrees() ?? CreateTechTree();
    const previous = this.techTrees.value;
    if (Object.keys(trees).some(key => trees[key] !== previous[key])) {
      this.techTrees.set(trees);
      this.inst.PushEvent?.('techtreechange', { level: trees });
    }
  }
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.enabled = false;
    this.EvaluateTechTrees();
    this.disposed = true;
    this.cleanups.splice(0).forEach(stop => stop());
    this.stopRemoval?.();
    this.stopRemoval = undefined;
  }
}
