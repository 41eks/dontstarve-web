import { SpawnPrefab } from './SpawnPrefab';
import { willowEmberPrefab } from './willow_ember';
import { wortoxSoulPrefab } from './wortox_soul';
import { moonrockidolPrefab } from './moonrockidol';
import { TRAP_ID, trapPrefab } from './trap';
import { definePrefabIds } from './prefabRegistration';
import { BIRD_IDS, birdPrefabs } from './birds';
import { BEDROLL_STRAW_ID, bedrollStrawPrefab } from './bedroll';
import { BUNDLE_ID, BUNDLEWRAP_ID, bundlePrefab, bundlewrapPrefab } from './bundle';
import { boatpatchPrefabs } from './boatpatch';
import { carnivalFoodPrefabs } from './carnival_food';
import { cutlichenPrefabs } from './cutlichen';
import { eggPrefabs } from './egg';
import { foliagePrefabs } from './foliage';
import { forgetmelotsItemPrefabs } from './forgetmelots';
import { froglegsPrefabs } from './froglegs';
import { preparedFoodPrefabs } from './preparedfoods';
import { fumaroleToolPrefabs } from './fumaroletools';
import { goatmilkPrefabs } from './goatmilk';
import { ARMOR_BRAMBLE_ID } from './armor_bramble';
import { hambatPrefabs } from './hambat';
import { honeyPrefabs } from './honey';
import { meatPrefabs } from './meats';
import { milkywhitesPrefabs } from './milkywhites';
import { moonMushroomPrefabs } from './moon_mushroom';
import { moonglassPrefabs } from './moonglass';
import { MUSHROOM_PERISH, mushroomPrefabs } from './mushrooms';
import { pondfishPrefabs, PONDFISH_ID } from './pondfish';
import { nitrePrefabs } from './nitre';
import { petalsPrefabs } from './petals';
import { petalsEvilPrefabs } from './petals_evil';
import { royalJellyPrefabs } from './royal_jelly';
import { seedPrefabs } from './seeds';
import { spoiledfoodPrefabs } from './spoiledfood';
import { succulentPickedPrefabs } from './succulent_plant';
import { tillweedPrefabs } from './tillweed';
import { trunkPrefabs } from './trunk';
import { wormlightPrefabs } from './wormlight';
import { yotpFoodPrefabs } from './yotp_food';
import { yotrFoodPrefabs } from './yotr_food';
import { FARM_PLOW_ITEM_ID } from './farm_plow';
import { ROCK_AVOCADO_FRUIT_ID } from './rock_avocado_bush';
import { TRINKET_IDS } from './trinkets';
import { VEGGIE_ITEM_IDS } from './veggies';
import { OVERSIZED_VEGGIE_IDS, oversizedVeggiePrefabs } from './veggies_oversized';
import type { ItemEntity } from '@dontstarve-web/inventory';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { LootDropper } from '../../componets/src/lootdropper';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { PREPARED_FOODS } from '../../componets/src/spicedfoods';
import { BERNIE_ITEM_ID, bernieItemPrefabs } from './bernie';
import { BURNABLE_ITEM_DEFINITIONS, burnableItemPrefabs } from './burnableItems';
import { butterflyPrefabs } from './butterfly';
import { fossilPiecePrefab, FOSSIL_PIECE_CONFIG } from './fossil_piece';
import { moonAltarPiecePrefab, MOON_ALTAR_PIECE_IDS } from './moon_altar_pieces';
import { firefliesPrefabs } from './fireflies';
import {
  GROUND_ART_DEFINITIONS,
  GROUND_ART_SPAWN_IDS,
  TURF_ITEM_IDS,
  groundItemPrefab,
  noArtItemPrefab,
  type ItemPrefabDefinition,
} from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { DEER_ANTLER_IDS } from './deer_antler';
import { glasscutterPrefab, GLASSCUTTER_CONFIG } from './glasscutter';
import { gunpowderPrefabs, GUNPOWDER_ID } from './gunpowder';
import { hatPrefabs } from './hats';
import { MOLEHAT_ID } from './molehat';
import { EYEBRELLAHAT_ID } from './eyebrellahat';
import { declareHeatRockSprite, HEATROCK_ID } from './heatrock';
import { lanternPrefabs } from './lantern';
import { lightbulbPrefabs } from './lightbulb';
import { wormlightLesserPrefabs } from './wormlight_lesser';
import { MUTATOR_WATER_ID, spiderMutatorPrefabs } from './spider_mutators';
import { BEEF_BELL_ID, beefBellPrefab } from './beef_bell';
import { pocketWatchPrefabs } from './pocketwatch';
import { POCKETWATCH_IDS } from './pocketwatch_common';
import { POCKETWATCH_DISMANTLER_ID, pocketWatchDismantlerPrefab } from './pocketwatch_dismantler';
import { POCKETWATCH_PARTS_ID, pocketWatchPartsPrefab } from './pocketwatch_parts';
import { pocketWatchPortalItemPrefabs } from './pocketwatch_portal';
import { LUCY_ID, lucyPrefab } from './lucy';
import { WEREITEM_IDS, wereItemPrefabs } from './wereitems';
import { POCKETWATCH_WEAPON_ID, pocketWatchWeaponPrefab } from './pocketwatch_weapon';
import { BLUEPRINT_ID, blueprintPrefabs } from './blueprint';
import { RENAMED_ITEM_IDS } from './renamedItems';
import { SKETCH_ID, sketchPrefabs } from './sketch';
import { CHESTER_EYEBONE_ID, chesterEyebonePrefabs } from './chester_eyebone';
import { FRUITFLYFRUIT_ID, fruitflyfruitPrefabs } from './fruitflyfruit';
import { HUTCH_FISHBOWL_ID, hutchFishbowlPrefabs } from './hutch_fishbowl';
import { moonstormSparkPrefabs } from './moonstorm_spark';
import { lightflierPrefabs } from './lightflier';
import { MULTITOOL_AXE_PICKAXE_CONFIG } from './generated/multitool_axe_pickaxe.schema';
import { multitoolAxePickaxePrefab } from './multitool_axe_pickaxe';
import { VOIDCLOTH_UMBRELLA_ID, voidclothUmbrellaPrefab } from './voidcloth_umbrella';
import { BOMB_LUNARPLANT_CONFIG, bombLunarplantPrefab } from './bomb_lunarplant';
import { PUMPKIN_BOMB_ID, pumpkinBombPrefab } from './pumpkin_bomb';
import { PICKAXE_LUNARPLANT_CONFIG, pickaxeLunarplantPrefab } from './pickaxe_lunarplant';
import { LUNARPLANT_KIT_CONFIG, lunarplantKitPrefab } from './lunarplant_kit';
import { WINONA_BATTERY_LOW_ITEM_ID, winonaBatteryLowItemPrefab } from './winona_battery_low_item';
import { WINONA_SPOTLIGHT_ITEM_ID, winonaSpotlightItemPrefab } from './winona_spotlight_item';
import { OCEAN_TRAWLER_KIT_CONFIG, oceanTrawlerKitPrefab } from './ocean_trawler_kit';
import { BANDAGE_ID, bandagePrefab } from './bandage';
import { BANDAGE_BUTTERFLYWINGS_ID, bandageButterflywingsPrefab } from './bandage_butterflywings';
import {
  HEALINGSALVE_ACID_ID,
  HEALINGSALVE_FUMAROLE_ID,
  HEALINGSALVE_ID,
  healingsalveAcidPrefab,
  healingsalveFumarolePrefab,
  healingsalvePrefab,
} from './healingsalve';
import { TILLWEEDSALVE_ID, tillweedsalvePrefab } from './tillweedsalve';
import { OAR_ID, oarPrefab } from './oar';
import { WATERINGCAN_ID, wateringcanPrefab } from './wateringcan';
import { molePrefabs } from './mole';
import { carratPrefabs } from './carrat';
import { spiderPrefabs } from './spider';
import { beePrefabs } from './bee';
import { rabbitPrefabs } from './rabbit';
import { declareNightmareTimepieceSprite, NIGHTMARE_TIMEPIECE_ID } from './nightmare_timepiece';
import { RUINS_RELIC_ITEM_IDS } from './ruinsrelic';
import { phonographPrefabs } from './phonograph';
import { poopPrefabs, POOP_ID } from './poop';
import { rockAvocadoFruitPrefabs } from './rock_avocado_fruit';
import { NIGHTSTICK_ID, nightstickPrefab } from './nightstick';
import { ruinsBatPrefab, RUINS_BAT_CONFIG } from './ruins_bat';
import { staffTornadoPrefab, STAFF_TORNADO_CONFIG } from './staff_tornado';
import { torchPrefabs } from './torch';
import { WALL_ITEM_IDS, wallItemPrefabs } from './walls';
import { KRAMPUS_SACK_ID } from './krampus_sack';
import { BOAT_ITEM_ID, boatItemPrefabs } from './boat';
import { PLANTABLE_IDS, plantablePrefabs } from './plantables';

/**
 * The item prefabs: every inventory item and piece of ground art, each from its own module where it has one, else drawn
 * from its ground art, else (`noArtIds`, the inventory items without ground art) as nothing.
 */
export function itemPrefabs(world: ItemPrefabWorld, noArtIds: readonly string[]): Record<string, ItemPrefabDefinition> {
  const prefabs: Record<string, ItemPrefabDefinition> = {};
  for (const id of noArtIds) {
    prefabs[id] = noArtItemPrefab(id, world);
  }
  for (const id of Object.keys(GROUND_ART_DEFINITIONS)) {
    prefabs[id] = groundItemPrefab(id, world);
  }
  return Object.assign(
    prefabs,
    {
      wortox_soul: wortoxSoulPrefab(world),
      willow_ember: willowEmberPrefab(world),
      moonrockidol: moonrockidolPrefab(world),
      [FOSSIL_PIECE_CONFIG.prefab]: fossilPiecePrefab(world),
      [GLASSCUTTER_CONFIG.prefab]: glasscutterPrefab(world),
      [NIGHTSTICK_ID]: nightstickPrefab(world),
      [RUINS_BAT_CONFIG.prefab]: ruinsBatPrefab(world),
      [STAFF_TORNADO_CONFIG.prefab]: staffTornadoPrefab(world),
      [MULTITOOL_AXE_PICKAXE_CONFIG.prefab]: multitoolAxePickaxePrefab(world),
      [PICKAXE_LUNARPLANT_CONFIG.prefab]: pickaxeLunarplantPrefab(world),
      [VOIDCLOTH_UMBRELLA_ID]: voidclothUmbrellaPrefab(world),
      [BOMB_LUNARPLANT_CONFIG.prefab]: bombLunarplantPrefab(world),
      [PUMPKIN_BOMB_ID]: pumpkinBombPrefab(world),
      [BEEF_BELL_ID]: beefBellPrefab(world),
      [LUNARPLANT_KIT_CONFIG.prefab]: lunarplantKitPrefab(world),
      [OCEAN_TRAWLER_KIT_CONFIG.prefab]: oceanTrawlerKitPrefab(world),
      [WINONA_BATTERY_LOW_ITEM_ID]: winonaBatteryLowItemPrefab(world),
      [WINONA_SPOTLIGHT_ITEM_ID]: winonaSpotlightItemPrefab(world),
      [BANDAGE_ID]: bandagePrefab(world),
      [BANDAGE_BUTTERFLYWINGS_ID]: bandageButterflywingsPrefab(world),
      [HEALINGSALVE_ID]: healingsalvePrefab(world),
      [HEALINGSALVE_ACID_ID]: healingsalveAcidPrefab(world),
      [HEALINGSALVE_FUMAROLE_ID]: healingsalveFumarolePrefab(world),
      [TILLWEEDSALVE_ID]: tillweedsalvePrefab(world),
    },
    Object.fromEntries(MOON_ALTAR_PIECE_IDS.map(id => [id, moonAltarPiecePrefab(id, world)])),
    oversizedVeggiePrefabs(world),
    burnableItemPrefabs(world, [
      GUNPOWDER_ID,
      POOP_ID,
      'rock_avocado_fruit_ripe',
      WATERINGCAN_ID,
      ...WALL_ITEM_IDS,
      BOAT_ITEM_ID,
      ...PLANTABLE_IDS,
      MUTATOR_WATER_ID,
      FRUITFLYFRUIT_ID,
      POCKETWATCH_DISMANTLER_ID,
      ...WEREITEM_IDS,
      BLUEPRINT_ID,
      SKETCH_ID,
    ]),
    blueprintPrefabs(world),
    sketchPrefabs(world),
    plantablePrefabs(world),
    boatItemPrefabs(world),
    {
      [WATERINGCAN_ID]: wateringcanPrefab(world),
      [OAR_ID]: oarPrefab(world),
      [BEDROLL_STRAW_ID]: bedrollStrawPrefab(world),
      [BUNDLE_ID]: bundlePrefab(world),
      [BUNDLEWRAP_ID]: bundlewrapPrefab(world),
    },
    { [TRAP_ID]: trapPrefab(world) },
    { [LUCY_ID]: lucyPrefab(world) },
    wereItemPrefabs(world),
    pocketWatchPrefabs(world),
    pocketWatchPortalItemPrefabs(world),
    {
      [POCKETWATCH_PARTS_ID]: pocketWatchPartsPrefab(world),
      [POCKETWATCH_DISMANTLER_ID]: pocketWatchDismantlerPrefab(world),
      [POCKETWATCH_WEAPON_ID]: pocketWatchWeaponPrefab(world),
    },
    wallItemPrefabs(world),
    {
      [HEATROCK_ID]: groundItemPrefab(HEATROCK_ID, world, {
        configure: inst => declareHeatRockSprite(inst, inst.sprite),
      }),
    },
    {
      [NIGHTMARE_TIMEPIECE_ID]: groundItemPrefab(NIGHTMARE_TIMEPIECE_ID, world, {
        configure: inst => declareNightmareTimepieceSprite(inst, inst.sprite),
      }),
    },
    hatPrefabs(world),
    bernieItemPrefabs(world),
    firefliesPrefabs(world),
    butterflyPrefabs(world),
    molePrefabs(world),
    lightflierPrefabs(world),
    carratPrefabs(world),
    spiderPrefabs(world),
    beePrefabs(world),
    rabbitPrefabs(world),
    birdPrefabs(world),
    lightbulbPrefabs(world),
    wormlightLesserPrefabs(world),
    spiderMutatorPrefabs(world),
    chesterEyebonePrefabs(world),
    fruitflyfruitPrefabs(world),
    hutchFishbowlPrefabs(world),
    moonstormSparkPrefabs(world),
    lanternPrefabs(world),
    phonographPrefabs(world),
    torchPrefabs(world),
    poopPrefabs(world),
    rockAvocadoFruitPrefabs(world),
    gunpowderPrefabs(world),
    boatpatchPrefabs(world),
    carnivalFoodPrefabs(world),
    cutlichenPrefabs(world),
    eggPrefabs(world),
    foliagePrefabs(world),
    forgetmelotsItemPrefabs(world),
    froglegsPrefabs(world),
    fumaroleToolPrefabs(world),
    goatmilkPrefabs(world),
    hambatPrefabs(world),
    honeyPrefabs(world),
    meatPrefabs(world),
    milkywhitesPrefabs(world),
    moonMushroomPrefabs(world),
    moonglassPrefabs(world),
    mushroomPrefabs(world),
    nitrePrefabs(world),
    petalsPrefabs(world),
    petalsEvilPrefabs(world),
    pondfishPrefabs(world),
    preparedFoodPrefabs(world),
    royalJellyPrefabs(world),
    seedPrefabs(world),
    spoiledfoodPrefabs(world),
    succulentPickedPrefabs(world),
    tillweedPrefabs(world),
    trunkPrefabs(world),
    wormlightPrefabs(world),
    yotpFoodPrefabs(world),
    yotrFoodPrefabs(world),
  );
}

/**
 * Inventory and ground-art items use their own save IDs unless a world prefab already owns the ID.
 * A smaller set is exposed by c_spawn.
 */
export function groundItemRegistration(inventoryItemIds: readonly string[], worldPrefabIds: ReadonlySet<string>) {
  const itemIds = [...new Set([...inventoryItemIds, ...Object.keys(GROUND_ART_DEFINITIONS)])].filter(
    id => !worldPrefabIds.has(id),
  );
  const groundItems = definePrefabIds(itemIds, [
    ...new Set([
      ...GROUND_ART_SPAWN_IDS.filter(id => !worldPrefabIds.has(id)),
      ...MOON_ALTAR_PIECE_IDS,
      ...DEER_ANTLER_IDS,
      ROCK_AVOCADO_FRUIT_ID,
      ...TURF_ITEM_IDS,
      'backpack',
      KRAMPUS_SACK_ID,
      'armorsnurtleshell',
      ARMOR_BRAMBLE_ID,
      'amulet',
      'fireflies',
      'lightflier',
      ...BIRD_IDS,
      'bird_egg',
      'bird_egg_cooked',
      'froglegs',
      'froglegs_cooked',
      'trunk_summer',
      'trunk_winter',
      'trunk_cooked',
      'rottenegg',
      'smallmeat',
      PONDFISH_ID,
      HEATROCK_ID,
      CHESTER_EYEBONE_ID,
      BEEF_BELL_ID,
      ...POCKETWATCH_IDS,
      POCKETWATCH_PARTS_ID,
      POCKETWATCH_DISMANTLER_ID,
      POCKETWATCH_WEAPON_ID,
      LUCY_ID,
      ...WEREITEM_IDS,
      FRUITFLYFRUIT_ID,
      HUTCH_FISHBOWL_ID,
      NIGHTMARE_TIMEPIECE_ID,
      BERNIE_ITEM_ID,
      FARM_PLOW_ITEM_ID,
      'torch',
      'lantern',
      'lightbulb',
      'phonograph',
      'record',
      ...RUINS_RELIC_ITEM_IDS,
      BOAT_ITEM_ID,
      'seeds',
      ...VEGGIE_ITEM_IDS,
      ...OVERSIZED_VEGGIE_IDS,
      ...Object.keys(PREPARED_FOODS),
      ...Object.keys(MUSHROOM_PERISH),
      'spoiled_food',
      'farm_hoe',
      'golden_farm_hoe',
      'shovel',
      'goldenshovel',
      'pickaxe',
      'goldenpickaxe',
      'nightsword',
      GLASSCUTTER_CONFIG.prefab,
      MOLEHAT_ID,
      EYEBRELLAHAT_ID,
      WATERINGCAN_ID,
      OAR_ID,
      MULTITOOL_AXE_PICKAXE_CONFIG.prefab,
      PICKAXE_LUNARPLANT_CONFIG.prefab,
      VOIDCLOTH_UMBRELLA_ID,
      BOMB_LUNARPLANT_CONFIG.prefab,
      PUMPKIN_BOMB_ID,
      LUNARPLANT_KIT_CONFIG.prefab,
      OCEAN_TRAWLER_KIT_CONFIG.prefab,
      WINONA_SPOTLIGHT_ITEM_ID,
      WINONA_BATTERY_LOW_ITEM_ID,
      BANDAGE_ID,
      BANDAGE_BUTTERFLYWINGS_ID,
      HEALINGSALVE_ID,
      HEALINGSALVE_ACID_ID,
      HEALINGSALVE_FUMAROLE_ID,
      TILLWEEDSALVE_ID,
      'dreadstone',
      'wagpunk_bits',
      'cutstone',
      'marble',
      'marblebean',
      'moonrocknugget',
      'moonrockidol',
      'wortox_soul',
      'willow_ember',
      FOSSIL_PIECE_CONFIG.prefab,
      'moonglass',
      'hammer',
      'axe',
      'goldenaxe',
      'moonglassaxe',
      'fishingrod',
      'moon_tree_blossom',
      'cactus_flower',
      'foliage',
      'forgetmelots',
      'beardhair',
      'cookingrecipecard',
      'scrapbook_page',
      BLUEPRINT_ID,
      SKETCH_ID,
      ...RENAMED_ITEM_IDS,
      ...TRINKET_IDS,
      'pinecone',
      'acorn',
      'mole',
      'carrat',
      'spider',
      'spider_warrior',
      'spider_dropper',
      'spider_healer',
      'spider_hider',
      'spider_spitter',
      'spider_water',
      'spider_moon',
      'bee',
      'killerbee',
      'rabbit',
      'butterfly',
      'butterflywings',
      'butter',
      'petals',
      'moonbutterfly',
      'moonbutterflywings',
      'bugnet',
      'razor',
      'panflute',
      'reskin_tool',
      'greenstaff',
      'firestaff',
      'telestaff',
      'orangestaff',
      'icestaff',
      NIGHTSTICK_ID,
      'ruins_bat',
      'staff_tornado',
      'trident',
      'opalstaff',
      'opalpreciousgem',
      // c_spawn of a wall item places its wall, which the buildings register.
      ...Object.keys(BURNABLE_ITEM_DEFINITIONS).filter(
        id => Object.hasOwn(GROUND_ART_DEFINITIONS, id) && !WALL_ITEM_IDS.some(item => item === id),
      ),
      'ash',
    ]),
  ]);
  // A specific blueprint or sketch is spawned under its own prefab and saved as the `blueprint` or `sketch` it is.
  const ids = new Set([...itemIds, ...RENAMED_ITEM_IDS]);
  return {
    create(world: ItemPrefabWorld, noArtIds: Parameters<typeof itemPrefabs>[1]) {
      return Object.fromEntries(Object.entries(itemPrefabs(world, noArtIds)).filter(([id]) => ids.has(id)));
    },
    families: { groundItems },
  };
}

/** The body radius of a dropper that flings loot without its own lootdropper, as a tree's. */
const DROPPER_RADIUS = dstUnitsToWorld(0.4);

/** One piece of loot DropLoot spawns `count` times. */
export interface FlungLoot {
  readonly itemId: string;
  readonly count: number;
  readonly skinId?: string;
}

/** lootdropper DropLoot of an inst without one: each piece is spawned on its own and flung, or thrown along `launch`. */
export function flingLoot(loots: readonly FlungLoot[], position: ReadonlyVector3): void {
  const origin = position.clone();
  const dropper = new LootDropper({ getPosition: () => origin, getPhysicsRadius: () => DROPPER_RADIUS });
  for (const { itemId, count, skinId } of loots) {
    if (!Number.isSafeInteger(count) || count < 1) {
      throw new RangeError('Invalid loot count');
    }
    for (let index = 0; index < count; index++) {
      const loot = SpawnPrefab(itemId, origin, skinId) as ItemEntity | undefined;
      if (loot === undefined) {
        continue;
      }
      dropper.FlingItem(loot, origin);
    }
  }
}
