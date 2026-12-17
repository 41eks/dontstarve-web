import { wortoxSoulPrefab } from './wortox_soul';
import { moonrockidolPrefab } from './moonrockidol';
import { TRAP_ID, trapPrefab } from './trap';
import { definePrefabIds } from './prefabRegistration';
import { BIRD_IDS, birdPrefabs } from './birds';
import { BEDROLL_STRAW_ID, bedrollStrawPrefab } from './bedroll';
import { BUNDLE_ID, BUNDLEWRAP_ID, bundlePrefab, bundlewrapPrefab } from './bundle';
import { MUSHROOM_ITEM_IDS } from './food';
import { FARM_PLOW_ITEM_ID } from './farm_plow';
import { ROCK_AVOCADO_FRUIT_ID } from './rock_avocado_bush';
import { TRINKET_IDS } from './trinkets';
import { VEGGIE_ITEM_IDS } from './veggies';
import type { ItemEntity, InventoryStack } from '@dontstarve-web/inventory';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import type { LootLaunch } from '../../componets/src/inventoryphysics';
import { LootDropper } from '../../componets/src/lootdropper';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { foods } from '../../componets/src/preparedfoods';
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
  iconItemPrefab,
  type ItemPrefabDefinition,
} from './groundItems';
import type { GroundItemDefinition, GroundSpawnOptions, ItemPrefabWorld } from './groundPrefab';
import { glasscutterPrefab, GLASSCUTTER_CONFIG } from './glasscutter';
import { gunpowderPrefabs, GUNPOWDER_ID } from './gunpowder';
import { hatPrefabs } from './hats';
import { declareHeatRockSprite, HEATROCK_ID } from './heatrock';
import { lanternPrefabs } from './lantern';
import { lightbulbPrefabs } from './lightbulb';
import { wormlightLesserPrefabs } from './wormlight_lesser';
import { CHESTER_EYEBONE_ID, chesterEyebonePrefabs } from './chester_eyebone';
import { moonstormSparkPrefabs } from './moonstorm_spark';
import { lightflierPrefabs } from './lightflier';
import { MULTITOOL_AXE_PICKAXE_CONFIG } from './generated/multitool_axe_pickaxe.schema';
import { multitoolAxePickaxePrefab } from './multitool_axe_pickaxe';
import { PICKAXE_LUNARPLANT_CONFIG, pickaxeLunarplantPrefab } from './pickaxe_lunarplant';
import { LUNARPLANT_KIT_CONFIG, lunarplantKitPrefab } from './lunarplant_kit';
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
import { rabbitPrefabs } from './rabbit';
import { declareNightmareTimepieceSprite, NIGHTMARE_TIMEPIECE_ID } from './nightmare_timepiece';
import { phonographPrefabs } from './phonograph';
import { poopPrefabs, POOP_ID } from './poop';
import { rockAvocadoFruitPrefabs } from './rock_avocado_fruit';
import { torchPrefabs } from './torch';
import { WALL_ITEM_IDS, wallItemPrefabs } from './walls';
import { KRAMPUS_SACK_ID } from './krampus_sack';
import { BOAT_ITEM_ID, boatItemPrefabs } from './boat';
import { PLANTABLE_IDS, plantablePrefabs } from './plantables';

/**
 * The item prefabs: every inventory item and piece of ground art, each from its own module where it has one, else drawn
 * from its ground art, else from its inventory image (`icons`).
 */
export function itemPrefabs(
  world: ItemPrefabWorld,
  icons: Readonly<Record<string, { readonly atlas: string; readonly image: string }>>,
): Record<string, ItemPrefabDefinition> {
  const prefabs: Record<string, ItemPrefabDefinition> = {};
  for (const [id, icon] of Object.entries(icons)) {
    prefabs[id] = iconItemPrefab(id, icon, world);
  }
  for (const id of Object.keys(GROUND_ART_DEFINITIONS)) {
    prefabs[id] = groundItemPrefab(id, world);
  }
  return Object.assign(
    prefabs,
    {
      wortox_soul: wortoxSoulPrefab(world),
      moonrockidol: moonrockidolPrefab(world),
      [FOSSIL_PIECE_CONFIG.prefab]: fossilPiecePrefab(world),
      [GLASSCUTTER_CONFIG.prefab]: glasscutterPrefab(world),
      [MULTITOOL_AXE_PICKAXE_CONFIG.prefab]: multitoolAxePickaxePrefab(world),
      [PICKAXE_LUNARPLANT_CONFIG.prefab]: pickaxeLunarplantPrefab(world),
      [LUNARPLANT_KIT_CONFIG.prefab]: lunarplantKitPrefab(world),
      [BANDAGE_ID]: bandagePrefab(world),
      [BANDAGE_BUTTERFLYWINGS_ID]: bandageButterflywingsPrefab(world),
      [HEALINGSALVE_ID]: healingsalvePrefab(world),
      [HEALINGSALVE_ACID_ID]: healingsalveAcidPrefab(world),
      [HEALINGSALVE_FUMAROLE_ID]: healingsalveFumarolePrefab(world),
      [TILLWEEDSALVE_ID]: tillweedsalvePrefab(world),
    },
    Object.fromEntries(MOON_ALTAR_PIECE_IDS.map(id => [id, moonAltarPiecePrefab(id, world)])),
    burnableItemPrefabs(world, [
      GUNPOWDER_ID,
      POOP_ID,
      'rock_avocado_fruit_ripe',
      WATERINGCAN_ID,
      ...WALL_ITEM_IDS,
      BOAT_ITEM_ID,
      ...PLANTABLE_IDS,
    ]),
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
    rabbitPrefabs(world),
    birdPrefabs(world),
    lightbulbPrefabs(world),
    wormlightLesserPrefabs(world),
    chesterEyebonePrefabs(world),
    moonstormSparkPrefabs(world),
    lanternPrefabs(world),
    phonographPrefabs(world),
    torchPrefabs(world),
    poopPrefabs(world),
    rockAvocadoFruitPrefabs(world),
    gunpowderPrefabs(world),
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
      ROCK_AVOCADO_FRUIT_ID,
      ...TURF_ITEM_IDS,
      'backpack',
      KRAMPUS_SACK_ID,
      'armorsnurtleshell',
      'amulet',
      'fireflies',
      'lightflier',
      ...BIRD_IDS,
      'bird_egg',
      'rottenegg',
      'smallmeat',
      'pondfish',
      HEATROCK_ID,
      CHESTER_EYEBONE_ID,
      NIGHTMARE_TIMEPIECE_ID,
      BERNIE_ITEM_ID,
      FARM_PLOW_ITEM_ID,
      'torch',
      'lantern',
      'lightbulb',
      'phonograph',
      'record',
      BOAT_ITEM_ID,
      'seeds',
      ...VEGGIE_ITEM_IDS,
      ...Object.keys(foods),
      ...MUSHROOM_ITEM_IDS,
      'spoiled_food',
      'farm_hoe',
      'golden_farm_hoe',
      'shovel',
      'goldenshovel',
      'pickaxe',
      'goldenpickaxe',
      'nightsword',
      GLASSCUTTER_CONFIG.prefab,
      WATERINGCAN_ID,
      OAR_ID,
      MULTITOOL_AXE_PICKAXE_CONFIG.prefab,
      PICKAXE_LUNARPLANT_CONFIG.prefab,
      LUNARPLANT_KIT_CONFIG.prefab,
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
      'beardhair',
      'cookingrecipecard',
      'scrapbook_page',
      'blueprint',
      ...TRINKET_IDS,
      'pinecone',
      'acorn',
      'mole',
      'carrat',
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
      'trident',
      'opalstaff',
      'opalpreciousgem',
      // c_spawn of a wall item places its wall, which the buildings register.
      ...Object.keys(BURNABLE_ITEM_DEFINITIONS).filter(id => !WALL_ITEM_IDS.some(item => item === id)),
      'ash',
    ]),
  ]);
  const ids = new Set(itemIds);
  return {
    create(world: ItemPrefabWorld, icons: Parameters<typeof itemPrefabs>[1]) {
      return Object.fromEntries(Object.entries(itemPrefabs(world, icons)).filter(([id]) => ids.has(id)));
    },
    families: { groundItems },
  };
}

/** A stack to put on the ground, optionally supplied with its item definition. */
export type GroundStack = Omit<GroundItemDefinition, 'name' | 'icon'> &
  Partial<Pick<GroundItemDefinition, 'name' | 'icon'>>;

/** Strip display metadata and saved prefab records from a ground stack. */
function definitionStack(definition: GroundStack): InventoryStack {
  const {
    entity: _entity,
    name: _name,
    icon: _icon,
    atlas: _atlas,
    torchLit: _torchLit,
    lanternOn: _lanternOn,
    playbackRemaining: _playback,
    ...stack
  } = definition;
  return stack;
}

/** The body radius of a dropper that flings ground stacks without its own lootdropper, as a tree's loot. */
const DROPPER_RADIUS = dstUnitsToWorld(0.4);

/**
 * SpawnPrefab of a stack, set down at `position` as inventoryitem:OnDropped does, then thrown: by lootdropper FlingItem
 * (`fling`) or along the exact flight `launch`; otherwise it lands where it is put. A given `entity` is that inst itself.
 */
export function spawnGroundStack(
  world: Pick<ItemPrefabWorld, 'spawnItem'>,
  definition: GroundStack,
  position: ReadonlyVector3,
  { fling = false, launch }: GroundSpawnOptions = {},
): ItemEntity {
  if (!Number.isSafeInteger(definition.count) || definition.count < 1) {
    throw new RangeError('Invalid ground item count');
  }
  const inst = definition.entity ?? world.spawnItem(definitionStack(definition));
  inst.setPosition(position.x, 0, position.z);
  inst.components.inventoryitem.OnDropped();
  if (launch) {
    inst.components.inventoryphysics?.Launch(launch);
  } else if (fling) {
    new LootDropper({ getPosition: () => position, getPhysicsRadius: () => DROPPER_RADIUS }, () => undefined).FlingItem(
      inst,
      position,
    );
  }
  return inst;
}

/** lootdropper DropLoot: each piece of each stack is spawned on its own and flung. */
export function flingLoot(
  world: Pick<ItemPrefabWorld, 'spawnItem'>,
  definitions: readonly GroundStack[],
  position: ReadonlyVector3,
  launch?: () => LootLaunch,
): void {
  const origin = position.clone();
  for (const definition of definitions) {
    if (!Number.isSafeInteger(definition.count) || definition.count < 1) {
      throw new RangeError('Invalid loot count');
    }
    for (let index = 0; index < definition.count; index++) {
      spawnGroundStack(world, { ...definition, entity: undefined, count: 1 }, origin, {
        fling: true,
        launch: launch?.(),
      });
    }
  }
}
