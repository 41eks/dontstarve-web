import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import type { Builder } from '../../componets/src/builder';
import { ErasablePaper } from '../../componets/src/erasablepaper';
import { Fuel } from '../../componets/src/fuel';
import { luaFunction } from '../../componets/src/luaTrace';
import { Named } from '../../componets/src/named';
import { AllRecipes, GetValidRecipe, IsRecipeValid, type Recipe } from '../../componets/src/recipes';
import { STRINGS } from '../../componets/src/stringutil';
import { Teacher } from '../../componets/src/teacher';
import { bindBurnableItem } from './burnableItems';
import { addComponent, removeComponent } from './components';
import { BUNDLEWRAP_BLUEPRINT_CONFIG as CONFIG } from './generated/bundlewrap_blueprint.schema';
import type * as Lua from './generated/bundlewrap_blueprint.schema';
import { bindItemWorld, GROUND_ART_DEFINITIONS, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import type { PrefabInstance } from './prefabInstance';
import { AddHauntableCustomReaction, MakeHauntableLaunch } from './standardcomponents';
import { AllPlayers } from './AllPlayers';

/** SetPrefabName (Lua 120): what every blueprint is, and is saved as, whichever prefab spawned it. */
export const BLUEPRINT_ID = CONFIG.prefab;
/** The ported prefabs of MakeSpecificBlueprint (Lua 237-245), by the recipe each teaches. */
const SPECIFIC_BLUEPRINTS: Readonly<Record<string, string>> = { [CONFIG.specific.prefab]: CONFIG.specific.recipe };
/** Prefabs that can be spawned or given, whose inst is a `blueprint`. */
export const SPECIFIC_BLUEPRINT_IDS: readonly string[] = Object.keys(SPECIFIC_BLUEPRINTS);

const { atlas } = GROUND_ART_DEFINITIONS[BLUEPRINT_ID];
if (atlas === undefined) {
  throw new Error(`${BLUEPRINT_ID} needs an inventory atlas`);
}
const IMAGE_ATLAS: string = atlas;
const NAMES: Readonly<Record<string, string | undefined>> = STRINGS.NAMES;

/** blueprint.lua's inst: the recipe it teaches and whether it is a rare one. */
export class BlueprintInstance extends ItemEntity {
  declare readonly components: ItemEntity['components'] & {
    erasablepaper: ErasablePaper;
    named: Named;
    teacher: Teacher<BlueprintInstance>;
  };
  recipetouse?: string;
  is_rare?: boolean;
}
registerItemEntityClass(BLUEPRINT_ID, (...args) => new BlueprintInstance(...args));

/** `STRINGS.NAMES[string.upper(recipe)].." "..STRINGS.NAMES.BLUEPRINT` */
const commonName = (name: string | undefined) => `${name} ${NAMES.BLUEPRINT}`;
/** `subfmt(STRINGS.NAMES.BLUEPRINT_RARE, { item = ... })` */
const rareName = (name: string | undefined) => NAMES.BLUEPRINT_RARE!.replace('{item}', name!);
const recipeName = (recipe: string) => NAMES[recipe.toUpperCase()];

/** The bank, build and image of a blueprint (Lua 113-114, 142; Lua 19-21, 157-159). */
function setArt(inst: BlueprintInstance, art: typeof CONFIG.common | typeof CONFIG.rare): void {
  inst.AnimState.SetBank(art.bank);
  inst.AnimState.SetBuild(`${art.build}.zip`);
  inst.components.inventoryitem.ChangeImageName(`${art.image}.tex`, IMAGE_ATLAS);
}

/** Lua 11-28. */
export const onload: Lua.onload = luaFunction('onload', (inst, data) => {
  // Lua 12
  if (data !== undefined && data.recipetouse !== undefined) {
    // Lua 13
    inst.recipetouse = data.recipetouse;
    // Lua 14
    inst.components.teacher.SetRecipe(inst.recipetouse);
    // Lua 16
    if (data.is_rare) {
      // Lua 17
      inst.is_rare = data.is_rare;
      // Lua 18
      inst.components.named.SetName(rareName(recipeName(inst.recipetouse) ?? NAMES.UNKNOWN));
      // Lua 19-21
      setArt(inst, CONFIG.rare);
      // Lua 22
      removeComponent(inst, 'burnable');
      // Lua 23
      removeComponent(inst, 'propagator');
    } else {
      // Lua 25
      inst.components.named.SetName(commonName(recipeName(inst.recipetouse) ?? NAMES.UNKNOWN));
    }
  }
});

/** Lua 30-33. */
export const onsave: Lua.onsave = luaFunction('onsave', (inst, data) => {
  // Lua 31
  data.recipetouse = inst.recipetouse;
  // Lua 32
  if (inst.is_rare) {
    data.is_rare = true;
  }
});

/** Lua 35-38. */
export const getstatus: Lua.getstatus = luaFunction('getstatus', inst =>
  inst.is_rare ? CONFIG.status.rare : CONFIG.status.common,
);

/** Lua 40-42. */
export const OnTeach: Lua.OnTeach = luaFunction('OnTeach', (inst, learner) => {
  // Lua 41. Not ported: player_classified.lua's OnLearnRecipeEvent, which plays the learning sound for it.
  learner.PushEvent('learnrecipe', { teacher: inst, recipe: inst.components.teacher.recipe });
});

/** Lua 44-60. */
export const CanBlueprintRandomRecipe: Lua.CanBlueprintRandomRecipe = recipe => {
  // Lua 45
  if (recipe.nounlock || recipe.builder_tag !== undefined) {
    // Lua 47: exclude lighter / lantern style recipes.
    return false;
  }
  // Lua 49
  let hastech = false;
  // Lua 50
  for (const v of Object.values(recipe.level)) {
    // Lua 51
    if (v >= 10) {
      // Lua 53: exclude TECH.LOST.
      return false;
      // Lua 54
    } else if (v > 0) {
      // Lua 55
      hastech = true;
    }
  }
  // Lua 59: exclude TECH.NONE.
  return hastech;
};

/** Lua 62-74. */
export const CanBlueprintSpecificRecipe: Lua.CanBlueprintSpecificRecipe = recipe => {
  // Lua 64
  if (recipe.nounlock || recipe.builder_tag !== undefined) {
    // Lua 65
    return false;
  }
  // Lua 67-71, 73
  return Object.values(recipe.level).some(v => v > 0);
};

const builderOf = (player: { readonly components: object }): Builder | undefined =>
  (player.components as { readonly builder?: Builder }).builder;
/** `recipes[math.random(#recipes)]` */
const pick = (recipes: readonly Recipe[]) => recipes[Math.floor(Math.random() * recipes.length)];

/** Lua 76-102. */
export const OnHaunt: Lua.OnHaunt = luaFunction('OnHaunt', (inst, haunter) => {
  // Lua 77
  if (!inst.is_rare && Math.random() <= CONFIG.hauntRecipe.chance) {
    // Lua 78
    const recipes: Recipe[] = [];
    // Lua 79
    const old = inst.recipetouse !== undefined ? GetValidRecipe(inst.recipetouse) : undefined;
    const builder = builderOf(haunter);
    // Lua 80
    for (const v of AllRecipes.values()) {
      // Lua 81-88. Recipe2 gives no recipe a `tab`, so Lua 83 never tells two apart.
      if (
        IsRecipeValid(v.name) &&
        old !== v &&
        CanBlueprintRandomRecipe(v) &&
        (builder === undefined || (!builder.KnowsRecipe(v.name) && builder.CanLearn(v.name)))
      ) {
        // Lua 90
        recipes.push(v);
      }
    }
    // Lua 93
    if (recipes.length > 0) {
      // Lua 94
      inst.recipetouse = pick(recipes).name;
      // Lua 95
      inst.components.teacher.SetRecipe(inst.recipetouse);
      // Lua 96
      inst.components.named.SetName(commonName(recipeName(inst.recipetouse)));
      // Lua 97
      inst.components.hauntable!.SetHauntValueForHaunt(CONFIG.hauntRecipe.value);
      // Lua 98
      return true;
    }
  }
  // Lua 101
  return false;
});

/** Lua 104-169. */
function fn(world: ItemPrefabWorld, is_rare: boolean | undefined): ReturnType<Lua.fn> {
  // Lua 105, 107-109, 120
  const inst = world.newItem(BLUEPRINT_ID, (...args) => new BlueprintInstance(...args));

  // Lua 113-115
  inst.sprite.resetPresentation({ name: CONFIG.clips[CONFIG.idle].name, held: !CONFIG.loop, billboard: true });
  inst.AnimState.DeclareAnimationAssets([CONFIG.common.archive, CONFIG.rare.archive], world.sprites.archives);
  setArt(inst, is_rare ? CONFIG.rare : CONFIG.common);

  // Lua 111, 122: MakeInventoryPhysics and MakeInventoryFloatable
  bindItemWorld(inst, world);

  // Lua 118, 136: `_named` is the replica's tag, which the MasterSim takes off before `named` is added.
  // Not ported (Lua 124): scrapbook_proxy.
  // Lua 125
  inst.pickupsound = CONFIG.pickupSound;

  // Lua 133
  inst.is_rare = is_rare;

  // Lua 138-139: every item inst has inspectable.
  inst.components.inspectable!.getstatus = () => getstatus(inst);

  // Lua 144
  addComponent(inst, 'erasablepaper', ErasablePaper);

  // Lua 146
  addComponent(inst, 'named', Named);
  // Lua 147-148
  addComponent(inst, 'teacher', Teacher<BlueprintInstance>).onteach = OnTeach;

  // Lua 150-151
  addComponent(inst, 'fuel', Fuel).fuelvalue = CONFIG.fuel;

  // Lua 153-155: see onSpawned.

  // Lua 162
  MakeHauntableLaunch(inst);
  // Lua 163
  AddHauntableCustomReaction(inst, (_, haunter) => OnHaunt(inst, haunter as PrefabInstance), true, false, true);

  // Lua 165
  inst.OnLoad = (_, data) => onload(inst, data);
  // Lua 166
  inst.OnSave = (_, data) => onsave(inst, data);

  // Lua 168
  return inst;
}

/** Lua 171-203. */
function MakeAnyBlueprint(world: ItemPrefabWorld): ReturnType<Lua.MakeAnyBlueprint> {
  // Lua 172
  const inst = fn(world, undefined);

  // Not ported (Lua 178): scrapbook_speechstatus.

  // Lua 180-181
  const unknownrecipes: Recipe[] = [];
  const knownrecipes: Recipe[] = [];
  // Lua 182
  const allplayers = AllPlayers;
  // Lua 183
  for (const v of AllRecipes.values()) {
    // Lua 184
    if (IsRecipeValid(v.name) && CanBlueprintRandomRecipe(v)) {
      // Lua 185-192
      const known = allplayers.some(player => {
        const builder = builderOf(player);
        return builder !== undefined && (builder.KnowsRecipe(v.name) || !builder.CanLearn(v.name));
      });
      // Lua 193
      (known ? knownrecipes : unknownrecipes).push(v);
    }
  }
  // Lua 196-199. The catalog always has a recipe to pick, so "unknown" (Lua 199) is never reached.
  inst.recipetouse = pick(unknownrecipes.length > 0 ? unknownrecipes : knownrecipes).name;
  // Lua 200
  inst.components.teacher.SetRecipe(inst.recipetouse);
  // Lua 201
  inst.components.named.SetName(commonName(recipeName(inst.recipetouse)));
  // Lua 202
  return inst;
}

/** Lua 205-235. */
function MakeSpecificBlueprint(
  world: ItemPrefabWorld,
  specific_item: Parameters<Lua.MakeSpecificBlueprint>[0],
): ReturnType<Lua.MakeSpecificBlueprint> {
  return () => {
    // Lua 209
    const r = GetValidRecipe(specific_item);
    // Lua 207, 210-217
    const is_rare = r !== undefined && Object.values(r.level).some(v => v >= 10);

    // Lua 219
    const inst = fn(world, is_rare);

    // Lua 225-226
    inst.recipetouse = r !== undefined && !r.nounlock ? r.name : 'unknown';
    // Lua 227
    inst.components.teacher.SetRecipe(inst.recipetouse);
    // Lua 228
    if (is_rare) {
      // Lua 229
      inst.components.named.SetName(rareName(recipeName(inst.recipetouse)));
    } else {
      // Lua 231
      inst.components.named.SetName(commonName(recipeName(inst.recipetouse)));
    }
    // Lua 233
    return inst;
  };
}

/** blueprint.lua's `blueprint` and the ported `<recipe>_blueprint` prefabs. */
export function blueprintPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  const prefab = (make: () => BlueprintInstance): ItemPrefabDefinition => ({
    fn: make,
    assets: GROUND_ART_DEFINITIONS[BLUEPRINT_ID],
    assetOptions: { instancedAnimations: 'all' },
    onSpawned(inst) {
      world.configureItem(inst);
      // Lua 153-155: MakeSmallBurnable and MakeSmallPropagator; a rare blueprint does not burn.
      if (!(inst as BlueprintInstance).is_rare) {
        bindBurnableItem(inst, world, CONFIG.burnable.fxLevel);
      }
    },
  });
  return {
    [BLUEPRINT_ID]: prefab(() => MakeAnyBlueprint(world)),
    ...Object.fromEntries(
      Object.entries(SPECIFIC_BLUEPRINTS).map(([id, recipe]) => [id, prefab(MakeSpecificBlueprint(world, recipe))]),
    ),
  };
}
