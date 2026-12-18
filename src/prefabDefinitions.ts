import { pigmanRegistration } from '@dontstarve-web/prefab/pigman';
import { PIGMAN_CONFIG } from '../packages/prefab/src/generated/pigman.schema';
import { monkeyRegistration } from '@dontstarve-web/prefab/monkey';
import { MONKEY_CONFIG } from '../packages/prefab/src/generated/monkey.schema';
import { TRAP_ID } from '../packages/prefab/src/trap';
import { hutchRegistration, HUTCH_SKINS } from '@dontstarve-web/prefab/hutch';
import { HUTCH_CONFIG } from '../packages/prefab/src/generated/hutch.schema';
import { chesterRegistration, CHESTER_ID, CHESTER_SKINS, SHADOW_CONTAINER_ID } from '@dontstarve-web/prefab/chester';
import { CHESTER_EYEBONE_ID } from '@dontstarve-web/prefab/chester_eyebone';
import { CHESTER_CONFIG } from '../packages/prefab/src/generated/chester.schema';
import { statueMarbleRegistration, STATUE_MARBLE_CONFIG } from '@dontstarve-web/prefab/statue_marble';
import { statueMaxwellRegistration, STATUEMAXWELL_CONFIG } from '@dontstarve-web/prefab/statuemaxwell';
import { sculptureRegistration, SCULPTURE_KNIGHTBODY_CONFIG } from '@dontstarve-web/prefab/sculptures';
import { fossilStalkerRegistration, FOSSIL_STALKER_CONFIG } from '@dontstarve-web/prefab/fossil_stalker';
import { groundItemRegistration } from '@dontstarve-web/prefab/itemPrefabs';
import { definePrefabIds, type PrefabIds } from '@dontstarve-web/prefab/prefabRegistration';
import { moonTreeRegistration } from '@dontstarve-web/prefab/moontree';
import { deciduousRegistration } from '@dontstarve-web/prefab/deciduoustrees';
import { evergreenArchives, evergreenRegistration } from '@dontstarve-web/prefab/evergreens';
import { LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_LARGE } from '../packages/componets/src/lunarhailbuildup';
import { pigKingRegistration } from '@dontstarve-web/prefab/pigking';
import { flowerRegistration } from '@dontstarve-web/prefab/flower';
import { lightflierFlowerRegistration } from '@dontstarve-web/prefab/lightflier_flower';
import { molehillRegistration } from '@dontstarve-web/prefab/molehill';
import { beefaloRegistration } from '@dontstarve-web/prefab/beefalo';
import { lightningGoatRegistration } from '@dontstarve-web/prefab/lightninggoat';
import { herdRegistration } from '@dontstarve-web/prefab/herds';
import { grassGekkoRegistration, GRASSGEKKO_ART } from '@dontstarve-web/prefab/grassgekko';
import { mandrakeActiveRegistration, MANDRAKE_ACTIVE_ART } from '@dontstarve-web/prefab/mandrake_active';
import { fruitDragonRegistration, FRUITDRAGON_ART } from '@dontstarve-web/prefab/fruitdragon';
import { FRUITDRAGON_CONFIG } from '../packages/prefab/src/generated/fruitdragon.schema';
import { shadowCreatureRegistration, SHADOWCREATURE_ART } from '@dontstarve-web/prefab/shadowcreature';
import type { ChildSpawnerSave } from '../packages/componets/src/childspawner';
import { nightmareCreatureRegistration, NIGHTMARECREATURE_ART } from '@dontstarve-web/prefab/nightmarecreature';
import { GRASSGEKKO_CONFIG } from '../packages/prefab/src/generated/grassgekko.schema';
import { worldFxRegistration } from '@dontstarve-web/prefab/world_fx';
import { staffProjectileRegistration } from '@dontstarve-web/prefab/staff_projectile';
import { staffCastingLightRegistration } from '@dontstarve-web/prefab/staff_castinglight';
import { stalagmiteRegistration, stalagmiteBank } from '@dontstarve-web/prefab/stalagmite';
import {
  ruinsRelicRegistration,
  RUINS_RELIC_IDS,
  relicName,
  isRelicItem,
  isRelicReplica,
  relicSkins,
  type RuinsRelicId,
} from '@dontstarve-web/prefab/ruinsrelic';
import { bernieRegistration, bernieFormSkins } from '@dontstarve-web/prefab/bernie';
import { WALL_SKIN_ARCHIVES } from '@dontstarve-web/prefab/wallSkins';
import { FENCE_ID, FENCE_SKIN_ARCHIVES } from '@dontstarve-web/prefab/fenceSkins';
import { wormholeRegistration, WORMHOLE_SKINS } from '@dontstarve-web/prefab/wormhole';
import { telebaseRegistration, TELEBASE_SKINS } from '@dontstarve-web/prefab/telebase';
import {
  boatRegistration,
  BOAT_ARCHIVES,
  BOAT_MAX_HEALTH,
  BOAT_PLANK_SKINS,
  BOAT_SKINS,
} from '@dontstarve-web/prefab/boat';
import { OAR_ID, OAR_MAX_USES } from '@dontstarve-web/prefab/oar';
import {
  TRAP_STARFISH_ARCHIVES,
  TRAP_STARFISH_RESET_MAX,
  trapStarfishRegistration,
} from '@dontstarve-web/prefab/trap_starfish';
import { GROUND_ART_DEFINITIONS, GROUND_ART_VARIANTS } from '@dontstarve-web/prefab/groundItems';
import { farmRegistration } from '@dontstarve-web/prefab/farm_plow';
import { staffLightRegistration } from '@dontstarve-web/prefab/stafflight';
import { bulbPlantRegistration, BULB_PLANT_VARIANTS } from '@dontstarve-web/prefab/bulb_plant';
import { caveHoleRegistration } from '@dontstarve-web/prefab/cave_hole';
import { pillarRegistration } from '@dontstarve-web/prefab/pillar';
import { atriumPillarRegistration } from '@dontstarve-web/prefab/atrium_pillar';
import { tentaclePillarRegistration } from '@dontstarve-web/prefab/tentacle_pillar';
import { tentacleRegistration, TENTACLE_ANIMATION_ARCHIVE } from '@dontstarve-web/prefab/tentacle';
import { catcoondenRegistration, CATCOONDEN_ARCHIVE, CATCOONDEN_CONFIG } from '@dontstarve-web/prefab/catcoonden';
import {
  FISSURE_ARCHIVES,
  FISSURE_DREADSTONE_WORK,
  fissureRegistration,
  NIGHTMAREFISSURE_MAXCHILDREN,
} from '@dontstarve-web/prefab/nightmarefissure';
import {
  NIGHTMARELIGHT_ARCHIVES,
  NIGHTMARELIGHT_MAXCHILDREN,
  nightmareLightRegistration,
} from '@dontstarve-web/prefab/nightmarelight';
import { moonFissureRegistration } from '@dontstarve-web/prefab/moon_fissure';
import { moonAltarRegistration, MOON_ALTAR_CONFIG } from '@dontstarve-web/prefab/moon_altar';
import { LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_MEDIUM } from '../packages/componets/src/lunarhailbuildup';
import {
  watertreePillarRegistration,
  WATERTREE_PILLAR_ARCHIVES,
  type WatertreePillarSaveState,
} from '@dontstarve-web/prefab/watertree_pillar';
import { oceanTreePillarRegistration, OCEANTREE_PILLAR_ARCHIVES } from '@dontstarve-web/prefab/oceantree_pillar';
import {
  oceanTreeRegistration,
  OCEANTREE_ARCHIVES,
  STAGES_TO_SUPERTALL,
  type OceanTreeSaveState,
} from '@dontstarve-web/prefab/oceantree';
import { oceanVineRegistration, OCEANVINE_REGROW_TIME } from '@dontstarve-web/prefab/oceanvine';
import {
  bullkelpPlantRegistration,
  BULLKELP_PLANT_ARCHIVES,
  BULLKELP_PLANT_REGROW_TIME,
} from '@dontstarve-web/prefab/bullkelp_plant';
import { oceanVineDecoRegistration, OCEANVINE_DECO_ANIMNUMS } from '@dontstarve-web/prefab/oceanvine_deco';
import { archivePillarRegistration, ARCHIVE_PILLAR_ARCHIVES } from '@dontstarve-web/prefab/archive_pillar';
import { vaultPillarRegistration } from '@dontstarve-web/prefab/vault_pillar';
import { monkeyPillarRegistration, MONKEY_PILLAR_IDS } from '@dontstarve-web/prefab/monkeypillar';
import {
  rockRegistration,
  petrifiedTreeRegistration,
  petrifiedTreeArchives,
  moonglassRockRegistration,
  ROCK_PREFABS,
  moonglassRockArchives,
  rockArchives,
} from '@dontstarve-web/prefab/rocks';
import { caveinBoulderRegistration } from '@dontstarve-web/prefab/cavein_boulder';
import { moonrockseedRegistration } from '@dontstarve-web/prefab/moonrockseed';
import { marbleShrubRegistration, MARBLESHRUB_MAX_GROW_TIME } from '@dontstarve-web/prefab/marbleshrub';
import {
  archivePropsRegistration,
  ARCHIVE_PROP_IDS,
  ARCHIVE_MOON_STATUE_ID,
  ARCHIVE_RUNE_STATUE_ID,
  ARCHIVE_PORTAL_ID,
  ARCHIVE_SWITCH_BASE_ID,
} from '@dontstarve-web/prefab/archive_props';
import { houndboneRegistration } from '@dontstarve-web/prefab/houndbone';
import { beeQueenHiveRegistration, BEEQUEEN_HIVE_MAX_WORK } from '@dontstarve-web/prefab/beequeenhivegrown';
import { dragonflyRegistration } from '@dontstarve-web/prefab/dragonfly';
import { dragonflySpawnerRegistration } from '@dontstarve-web/prefab/dragonfly_spawner';
import { statueGlommerRegistration, STATUEGLOMMER_WORK } from '@dontstarve-web/prefab/statueglommer';
import {
  atriumFenceRegistration,
  ATRIUM_FENCE_ARCHIVE,
  ATRIUM_FENCE_SHAPE_ID,
} from '@dontstarve-web/prefab/atrium_fence';
import { atriumGateRegistration, ATRIUM_GATE_TIMER_NAMES } from '@dontstarve-web/prefab/atrium_gate';
import { ruinsStatueRegistration, RUINS_STATUE_GEMS } from '@dontstarve-web/prefab/ruins_statue_mage';
import { atriumStatueRegistration } from '@dontstarve-web/prefab/atrium_statue';
import {
  atriumOvergrowthRegistration,
  ATRIUM_OVERGROWTH_ARCHIVES,
  ATRIUM_OVERGROWTH_STORY_LINES,
} from '@dontstarve-web/prefab/atrium_overgrowth';
import {
  atriumRubbleRegistration,
  ATRIUM_RUBBLE_ANIM_IDS,
  ATRIUM_RUBBLE_ARCHIVES,
  ATRIUM_RUBBLE_STORY_LINES,
} from '@dontstarve-web/prefab/atrium_rubble';
import { chessJunkRegistration } from '@dontstarve-web/prefab/chessjunk';
import { chesspieceRegistration, CHESSPIECE_MARBLE_MATERIAL_ID } from '@dontstarve-web/prefab/chesspieces';
import { archiveCentipedeHuskRegistration } from '@dontstarve-web/prefab/archive_centipede';
import { parseDragonflyState } from './save/dragonfly';
import {
  skeletonRegistration,
  SKELETON_IDS,
  SKELETON_ANIMS,
  SKELETON_PLAYER_ID,
} from '@dontstarve-web/prefab/skeleton';
import { marbleBeanSaplingRegistration } from '@dontstarve-web/prefab/marblebean_sapling';
import {
  pineconeSaplingRegistration,
  PINECONE_SAPLING_ARCHIVES,
  PINECONE_SAPLING_GROWTH,
} from '@dontstarve-web/prefab/pinecone_sapling';
import {
  rockAvocadoSaplingRegistration,
  ROCK_AVOCADO_SPROUT_GROW_TIME,
} from '@dontstarve-web/prefab/rock_avocado_fruit_sprout_sapling';
import { rockAvocadoBushRegistration } from '@dontstarve-web/prefab/rock_avocado_bush';
import {
  berrybushRegistration,
  BERRYBUSH_ARCHIVE,
  BERRYBUSH_MAX_REGROW_TIME,
  BERRYBUSH_SKINS,
} from '@dontstarve-web/prefab/berrybush';
import { monkeytailRegistration, MONKEYTAIL_REGROW_TIME } from '@dontstarve-web/prefab/monkeytail';
import {
  grassRegistration,
  GRASS_ANIM_ARCHIVE,
  GRASS_BUILD_ARCHIVE,
  GRASS_CYCLES,
  GRASS_REGROW_TIME,
} from '@dontstarve-web/prefab/grass';
import { lichenRegistration, LICHEN_ARCHIVE, LICHEN_REGROW_TIME } from '@dontstarve-web/prefab/lichen';
import {
  reedsRegistration,
  REEDS_ANIM_ARCHIVE,
  REEDS_BUILD_ARCHIVE,
  REEDS_REGROW_TIME,
} from '@dontstarve-web/prefab/reeds';
import {
  wormlightPlantRegistration,
  WORMLIGHT_PLANT_ANIMATION_ARCHIVE,
  WORMLIGHT_PLANT_BUILD_ARCHIVE,
  WORMLIGHT_PLANT_REGROW_TIME,
} from '@dontstarve-web/prefab/wormlight_plant';
import { FARMPLOT_ARCHIVES, farmPlotRegistration } from '@dontstarve-web/prefab/farmplot';
import {
  PLANT_DUG_FX_ARCHIVE,
  PLANT_NORMAL_ARCHIVE,
  plantNormalRegistration,
} from '@dontstarve-web/prefab/plant_normal';
import {
  mastMalbatrossRegistration,
  MAST_MALBATROSS_ANIMATION_ARCHIVES,
  MAST_MALBATROSS_BUILD_ARCHIVE,
  MAST_MALBATROSS_SKINS,
} from '@dontstarve-web/prefab/mast_malbatross';
import {
  supportPillarRegistration,
  SUPPORT_PILLAR_ARCHIVES,
  SUPPORT_PILLAR_REINFORCED_LEVELS,
} from '@dontstarve-web/prefab/support_pillar';
import { oasislakeRegistration, OASISLAKE_ARCHIVES, OASISLAKE_MAX_FISH } from '@dontstarve-web/prefab/oasislake';
import {
  beehiveRegistration,
  BEEHIVE_ARCHIVES,
  BEEHIVE_HEALTH,
  BEEHIVE_MAX_BEES,
} from '@dontstarve-web/prefab/beehive';
import { shadowForgeRegistration, SHADOW_FORGE_ARCHIVES } from '@dontstarve-web/prefab/shadow_forge';
import {
  slurtleholeRegistration,
  SLURTLEHOLE_ARCHIVES,
  SLURTLEHOLE_HEALTH,
  SLURTLEHOLE_MAX_CHILDREN,
} from '@dontstarve-web/prefab/slurtlehole';
import { spiderdenRegistration, SPIDERDEN_ARCHIVES, SPIDERDEN_HEALTH } from '@dontstarve-web/prefab/spiderden';
import { dropperwebRegistration, DROPPERWEB_HEALTH, DROPPERWEB_MAX_CHILDREN } from '@dontstarve-web/prefab/dropperweb';
import {
  seastackRegistration,
  SEASTACK_ARCHIVES,
  SEASTACK_MINE,
  SEASTACK_STACK_TYPES,
} from '@dontstarve-web/prefab/seastack';
import {
  wasphiveRegistration,
  WASPHIVE_ARCHIVES,
  WASPHIVE_HEALTH,
  WASPHIVE_WASPS,
} from '@dontstarve-web/prefab/wasphive';
import { saplingRegistration, SAPLING_REGROW_TIME } from '@dontstarve-web/prefab/sapling';
import { pondRegistration } from '@dontstarve-web/prefab/pond';
import { monkeybarrelRegistration, MONKEYBARREL_ANIMATION_ARCHIVE } from '@dontstarve-web/prefab/monkeybarrel';
import { resurrectionStoneRegistration } from '@dontstarve-web/prefab/resurrectionstone';
import { daywalkerPillarRegistration } from '@dontstarve-web/prefab/daywalker_pillar';
import { POND_CAVE_CONFIG } from '../packages/prefab/src/generated/pond_cave.schema';
import { marshPlantRegistration } from '@dontstarve-web/prefab/marsh_plant';
import { tumbleweedRegistration } from '@dontstarve-web/prefab/tumbleweed';
import { HOTSPRING_WORK, hotspringRegistration } from '@dontstarve-web/prefab/hotspring';
import { lavaPondRegistration } from '@dontstarve-web/prefab/lava_pond';
import { portalComponents } from './save/rerollData';
import { portalRegistration } from '@dontstarve-web/prefab/portal';
import { nightmareGrowthRegistration } from '@dontstarve-web/prefab/nightmaregrowth';
import { nightmareRockRegistration } from '@dontstarve-web/prefab/nightmarerock';
import { caveEntranceRegistration } from '@dontstarve-web/prefab/cave_entrance';
import { caveExitRegistration } from '@dontstarve-web/prefab/cave_exit';
import { grottoPoolRegistration } from '@dontstarve-web/prefab/grotto_pool';
import {
  caveFernRegistration,
  CAVE_FERN_ANIM_ARCHIVE,
  CAVE_FERN_ANIMATIONS,
  CAVE_FERN_BUILD_ARCHIVES,
} from '@dontstarve-web/prefab/cave_fern';
import {
  carrotPlantedRegistration,
  CARROT_PLANTED_ARCHIVE,
  CARROT_PLANTED_REGROW_TIME,
} from '@dontstarve-web/prefab/carrot_planted';
import { cactusRegistration, CACTUS_REGROW_TIME } from '@dontstarve-web/prefab/cactus';
import {
  caveBananaTreeRegistration,
  CAVE_BANANA_GROW_TIME,
  CAVE_BANANA_TREE_ARCHIVE,
} from '@dontstarve-web/prefab/cave_banana_tree';
import { mushroomPlantRegistration } from '@dontstarve-web/prefab/mushroom_plant';
import { mushtreeRegistration, MUSHTREE_GROWTH_STAGES, MUSHTREE_GROWTH_TIME } from '@dontstarve-web/prefab/mushtree';
import { TENT_ID, TENT_USES } from '@dontstarve-web/prefab/tent';
import { BUILDING_PREFAB_IDS } from './placeableBuilding';
import { INVENTORY_ITEM_SPECS } from './inventoryItems';
import type { AnimationArchiveSpec } from '@dontstarve-web/animation/preloadArchives';
import wholeSkins from '@dontstarve-web/prefab/wholeSkins.json' with { type: 'json' };
import definitions from '@dontstarve-web/prefab/definitions.json' with { type: 'json' };
import { componentParser, PLANT_NORMAL_COMPONENTS, type PrefabComponentParser } from './save/prefabComponents';
import { fail } from './save/validation';
import { CHILD_REGEN_TIMER, CHILD_SPAWN_TIMER } from '../packages/componets/src/childspawner';
import { BEEHIVE_CONFIG } from '../packages/prefab/src/generated/beehive.schema';
import { array, choice, field, integer, number, object, string } from './save/validation';
import type { EntityPersistData } from '@dontstarve-web/prefab/saveRecord';
import { TORCH_ID } from '@dontstarve-web/prefab/torch';
import { LANTERN_ID } from '@dontstarve-web/prefab/lantern';
import { PHONOGRAPH_ID } from '@dontstarve-web/prefab/phonograph';
import { COOK_POT_ID } from '@dontstarve-web/prefab/cook_pot';
import { TREASURE_CHEST_ID } from '@dontstarve-web/prefab/treasurechest';
import { BOOKSTATION_ID } from '@dontstarve-web/prefab/bookstation';
import { WINTEROMETER_ID } from '@dontstarve-web/prefab/winterometer';
import { PIG_HEAD_ID, MERM_HEAD_ID } from '@dontstarve-web/prefab/stickheads';
import { livingTreeRegistration, LIVINGTREE_ART } from '@dontstarve-web/prefab/livingtree';
import { LIVINGTREE_CONFIG } from '../packages/prefab/src/generated/livingtree.schema';
import { stagehandRegistration, STAGEHAND_ART } from '@dontstarve-web/prefab/stagehand';
import { STAGEHAND_CONFIG } from '../packages/prefab/src/generated/stagehand.schema';
import { WOOD_CHAIR_ID } from '@dontstarve-web/prefab/furniture_chairs';
import { SEWING_MANNEQUIN_ID } from '@dontstarve-web/prefab/sewing_mannequin';
import { PUNCHINGBAG_ID } from '@dontstarve-web/prefab/punchingbag';
import { BIRDCAGE_CONFIG } from '../packages/prefab/src/generated/birdcage.schema';
import { RABBITHOUSE_ID } from '@dontstarve-web/prefab/rabbithouse';
import { LUA_EQUIPSLOTS } from '../packages/inventory/src/creatureInventory';
import { RESEARCH_LAB_IDS } from '@dontstarve-web/prefab/scienceprototyper';
import { SCULPTING_TABLE_ID } from '@dontstarve-web/prefab/sculptingtable';
import { BIRDCAGE_ID } from '@dontstarve-web/prefab/birdcage';
import { MOONBASE_ID } from '@dontstarve-web/prefab/moonbase';
import { LIGHTNING_ROD_ID } from '@dontstarve-web/prefab/lightning_rod';
import { FIRE_PIT_ID } from '@dontstarve-web/prefab/firepit';
import { MAGICIAN_CHEST_ID } from '@dontstarve-web/prefab/magician_chest';
import { NIGHT_LIGHT_FUEL_MAX, NIGHT_LIGHT_ID } from '@dontstarve-web/prefab/nightlight';

/** The fields of a saved entity that choose its art, read while the save is scanned before restore. */
export interface ArchiveSaveRecord {
  readonly skinname?: string;
  readonly components?: {
    readonly stack?: { readonly skinId?: string; readonly variant?: string };
    readonly amorphous?: { readonly form: string };
    readonly ChesterState?: import('@dontstarve-web/prefab/chester').ChesterState;
    readonly rock_type?: import('@dontstarve-web/prefab/rocks').MoonglassRockType;
    readonly treeSize?: number;
  };
}

/** Pure definitions are available before loading a save or constructing a scene. */
export interface PrefabDefinition<Id extends string = string> extends PrefabIds<Id> {
  readonly parseComponents: PrefabComponentParser;
  /**
   * Archives a saved instance needs, so a scan of the save can warm the decoders before restore. Method-typed, so a
   * definition of particular IDs is still a definition of strings.
   */
  archives(prefabId: Id, records: readonly ArchiveSaveRecord[]): readonly AnimationArchiveSpec[];
  /** The skins a saved instance's record.skinname may name, as SpawnPrefab(prefab, skinname) applies them. */
  skins(prefabId: Id): readonly string[];
}

/** A family's table of one value per prefab ID: the IDs a family lists, each to what that prefab declares. */
export type PerPrefab<Id extends string, T> = { readonly [K in Id]: T };

/** A table for every ID of a family: each ID's own entry, else the family's shared one. */
export function perPrefab<const Id extends string, T>(
  prefabIds: readonly Id[],
  shared: T,
  own: Partial<PerPrefab<Id, T>>,
): PerPrefab<Id, T> {
  return mapPrefabs(prefabIds, id => own[id] ?? shared);
}

/** A table for every ID of a family, each declared from its ID's own data. */
export function mapPrefabs<const Id extends string, T>(
  prefabIds: readonly Id[],
  declare: (prefabId: Id) => T,
): PerPrefab<Id, T> {
  return Object.fromEntries(prefabIds.map(id => [id, declare(id)])) as PerPrefab<Id, T>;
}

/**
 * A family's save schema and art. The component schema and the archives are either the family's for every ID or a
 * `PerPrefab` table, so a save record is read by its prefab's own declaration and never by a branch on its prefab ID.
 */
export function definePrefabs<const Id extends string, const SpawnId extends string = Id>(
  prefabIds: readonly Id[],
  parseComponents: PrefabComponentParser | PerPrefab<Id, PrefabComponentParser>,
  debugSpawn: readonly SpawnId[] | true = [],
  archives:
    | readonly AnimationArchiveSpec[]
    | PerPrefab<Id, readonly AnimationArchiveSpec[]>
    | ((prefabId: Id, records: readonly ArchiveSaveRecord[]) => readonly AnimationArchiveSpec[]) = [],
  skins: (prefabId: Id) => readonly string[] = () => [],
): PrefabDefinition<Id | SpawnId> {
  return describePrefabs(definePrefabIds(prefabIds, debugSpawn), parseComponents, archives, skins);
}

function describePrefabs<const Id extends string, const SpawnId extends string>(
  { prefabIds, debugSpawnIds }: PrefabIds<Id, SpawnId>,
  parseComponents: PrefabComponentParser | PerPrefab<Id, PrefabComponentParser>,
  archives:
    | readonly AnimationArchiveSpec[]
    | PerPrefab<Id, readonly AnimationArchiveSpec[]>
    | ((prefabId: Id, records: readonly ArchiveSaveRecord[]) => readonly AnimationArchiveSpec[]) = [],
  skins: (prefabId: Id) => readonly string[] = () => [],
): PrefabDefinition<Id | SpawnId> {
  if (new Set(prefabIds).size !== prefabIds.length || new Set(debugSpawnIds).size !== debugSpawnIds.length) {
    throw new Error('Duplicate prefab ID in definition');
  }
  const parsers: Readonly<Record<string, PrefabComponentParser>> =
    typeof parseComponents === 'function'
      ? Object.fromEntries(prefabIds.map(id => [id, parseComponents]))
      : parseComponents;
  const archivesOf =
    typeof archives === 'function'
      ? archives
      : Array.isArray(archives)
        ? () => archives
        : (prefabId: Id) => (archives as PerPrefab<Id, readonly AnimationArchiveSpec[]>)[prefabId];
  return Object.freeze({
    prefabIds: Object.freeze([...prefabIds]),
    debugSpawnIds: Object.freeze([...debugSpawnIds]),
    parseComponents:
      typeof parseComponents === 'function'
        ? parseComponents
        : (value, path, context) =>
            (Object.hasOwn(parsers, context.prefab)
              ? parsers[context.prefab]
              : fail(path, `${context.prefab} is not in this family`))(value, path, context),
    archives: archivesOf,
    skins,
  });
}

/** The skins a placed building's record may name: a wall's or the fence's, else its own in definitions.json. */
function buildingSkins(prefab: string): readonly string[] {
  const own: Readonly<Partial<Record<string, { archive: string; skinArchives?: Readonly<Record<string, string>> }>>> =
    definitions.animatedBuildings;
  return Object.keys(
    WALL_SKIN_ARCHIVES[prefab] ?? (prefab === FENCE_ID ? FENCE_SKIN_ARCHIVES : own[prefab]?.skinArchives) ?? {},
  );
}

/** definitions.json's building and wall archives, by the prefab a save names. */
const ARCHIVED_BUILDINGS: Readonly<
  Partial<Record<string, { archive: string; buildArchive?: string; skinArchives?: Readonly<Record<string, string>> }>>
> = definitions.animatedBuildings;
const WHOLE_SKINS: Readonly<Partial<Record<string, readonly string[]>>> = wholeSkins;
const ARCHIVED_WALLS: Readonly<Partial<Record<string, { archive: string; buildArchive?: string }>>> = definitions.walls;
/**
 * The builds the records are drawn with: their skins' and the base build, which a skin with every base symbol does not
 * use. A wall's skins load when applied. definitions.json supplies each archive's bank and build.
 */
function buildingArchives(prefab: string, records: readonly ArchiveSaveRecord[]): readonly AnimationArchiveSpec[] {
  const building = ARCHIVED_BUILDINGS[prefab];
  const spec = building ?? ARCHIVED_WALLS[prefab];
  if (!spec) {
    return [];
  }
  const builds = new Set<string>();
  for (const { skinname } of records) {
    const skin = skinname === undefined ? undefined : building?.skinArchives?.[skinname];
    if (skin) {
      builds.add(skin);
    }
    if (!skin || !WHOLE_SKINS[prefab]?.includes(skinname!)) {
      builds.add(spec.buildArchive ?? spec.archive);
    }
  }
  return [...builds].map(build => ({ animation: spec.archive, build }));
}

/** An item record's art: its prefab's ground art, for the variant and skin its stack names. */
function groundItemArchives(prefab: string, records: readonly ArchiveSaveRecord[]): readonly AnimationArchiveSpec[] {
  const specs: AnimationArchiveSpec[] = [];
  for (const record of records) {
    const stack = record.components?.stack;
    const item = Object.hasOwn(GROUND_ART_DEFINITIONS, prefab)
      ? { ...GROUND_ART_DEFINITIONS[prefab], ...GROUND_ART_VARIANTS[prefab]?.[stack?.variant ?? ''] }
      : undefined;
    if (!item) {
      continue;
    }
    for (const build of item.buildArchives) {
      specs.push({ animation: item.animationArchive, build });
    }
    for (const { archive } of Object.values(item.symbolOverrides)) {
      specs.push({ animation: item.animationArchive, build: archive });
    }
    const skin =
      stack?.skinId !== undefined && Object.hasOwn(item.skinArchives, stack.skinId)
        ? item.skinArchives[stack.skinId]
        : undefined;
    if (skin) {
      specs.push(skin);
    }
  }
  return specs;
}

const empty = componentParser({ keys: [] });
/** statueruins.lua onsave/onload for gem() statues: data.gem, saved under the mage's original field name. */
const ruinsStatueGem: PrefabComponentParser = (value, path) => {
  const data = object(value, path, ['ruinsStatueMage']);
  const state = object(data.ruinsStatueMage, `${path}.ruinsStatueMage`, ['gem']);
  if (!RUINS_STATUE_GEMS.includes(state.gem as (typeof RUINS_STATUE_GEMS)[number])) {
    fail(`${path}.ruinsStatueMage.gem`, 'unsupported ruins statue gem');
  }
  return { ruinsStatueMage: { gem: state.gem as (typeof RUINS_STATUE_GEMS)[number] } };
};
/** archive_pillar.lua OnSave: data.broken. */
const archivePillar: PrefabComponentParser = (value, path) => {
  const { broken } = object(value, path, ['broken']);
  if (broken !== undefined && typeof broken !== 'boolean') {
    fail(`${path}.broken`, 'expected boolean');
  }
  return broken === undefined ? {} : { broken };
};
/** vault_pillar.lua OnSave: data.capped or data.broken, and world generation's data.random. */
const vaultPillar: PrefabComponentParser = (value, path) => {
  const { capped, broken, random } = object(value, path, ['capped', 'broken', 'random']);
  const cap = capped === undefined || capped === 1 || capped === 2 ? capped : fail(`${path}.capped`, 'expected 1 or 2');
  if (broken !== undefined && broken !== 1) {
    fail(`${path}.broken`, 'expected 1');
  }
  if (random !== undefined && random !== true) {
    fail(`${path}.random`, 'expected true');
  }
  return {
    ...(cap ? { capped: cap } : {}),
    ...(broken ? { broken: 1 as const } : {}),
    ...(random ? { random: true as const } : {}),
  };
};
/** monkeypillar.lua OnSave: data.pillar_id. */
const monkeyPillar: PrefabComponentParser = (value, path) => {
  const { pillar_id } = object(value, path, ['pillar_id']);
  if (pillar_id === undefined) {
    return {};
  }
  const id =
    MONKEY_PILLAR_IDS.find(known => known === pillar_id) ?? fail(`${path}.pillar_id`, 'unsupported monkey pillar');
  return { pillar_id: id };
};
/** tentacle_pillar.lua OnSave: data.overtaken, with health.lua's OnSave under `health`. */
const tentaclePillar: PrefabComponentParser = (value, path) => {
  const data = object(value, path, ['overtaken', 'health']);
  const components: EntityPersistData = {};
  if (data.overtaken !== undefined) {
    if (data.overtaken !== true) {
      fail(`${path}.overtaken`, 'expected true');
    }
    components.overtaken = true;
  }
  if (data.health !== undefined) {
    const h = object(data.health, `${path}.health`, ['health', 'maxhealth', 'penalty']);
    const maxhealth = number(h.maxhealth, `${path}.health.maxhealth`, Number.MIN_VALUE);
    components.health = {
      health: number(h.health, `${path}.health.health`, 0, maxhealth),
      maxhealth,
      ...(h.penalty === undefined ? {} : { penalty: number(h.penalty, `${path}.health.penalty`, 0, 1) }),
    };
  }
  return components;
};
/** tuning.lua OCEANTREENUT_REGENERATE_TIME + _VARIANCE and OCEANVINE_COCOON_REGEN_BASE + _RAND, by the timer they bound. */
const WATERTREE_PILLAR_TIMERS: Readonly<Record<string, number>> = {
  regrow_oceantreenut: 480 * 1.5,
  cocoon_regrow_check: 480 * 5,
};
/** watertree_pillar.lua OnSave: num_oceantreenuts, last_ram_time and cocoons_to_regrow, with its childspawner and timer. */
const watertreePillar: PrefabComponentParser = (value, path) => {
  const { watertreePillar: state } = object(value, path, ['watertreePillar']);
  if (state === undefined) {
    return {};
  }
  const p = `${path}.watertreePillar`;
  const data = object(state, p, ['num_oceantreenuts', 'last_ram_time', 'cocoons_to_regrow', 'childspawner', 'timer']);
  const child = object(data.childspawner, `${p}.childspawner`, ['childreninside', 'childrenoutside']);
  // NUM_OCEANTREENUTS_MAX is 2; the grassgator children are not ported, so none is outside.
  const saved: WatertreePillarSaveState = {
    num_oceantreenuts: integer(data.num_oceantreenuts, `${p}.num_oceantreenuts`, 0, 2),
    childspawner: {
      childreninside: integer(child.childreninside, `${p}.childspawner.childreninside`, 0, 1),
      childrenoutside: array(child.childrenoutside, `${p}.childspawner.childrenoutside`, 0).map((id, i) =>
        string(id, `${p}.childspawner.childrenoutside[${i}]`),
      ),
    },
  };
  if (data.last_ram_time !== undefined) {
    saved.last_ram_time = number(data.last_ram_time, `${p}.last_ram_time`, 0);
  }
  if (data.cocoons_to_regrow !== undefined) {
    saved.cocoons_to_regrow = integer(data.cocoons_to_regrow, `${p}.cocoons_to_regrow`, 0, 1000);
  }
  if (data.timer !== undefined) {
    const timers = object(
      object(data.timer, `${p}.timer`, ['timers']).timers,
      `${p}.timer.timers`,
      Object.keys(WATERTREE_PILLAR_TIMERS),
    );
    saved.timer = {
      timers: Object.fromEntries(
        Object.entries(timers)
          .filter(([, timer]) => timer !== undefined)
          .map(([name, timer]) => {
            const tp = `${p}.timer.timers.${name}`,
              t = object(timer, tp, ['timeleft', 'paused', 'initial_time']);
            const limit = WATERTREE_PILLAR_TIMERS[name]!;
            if (typeof t.paused !== 'boolean') {
              fail(`${tp}.paused`, 'expected boolean');
            }
            return [
              name,
              {
                timeleft: number(t.timeleft, `${tp}.timeleft`, 0, limit),
                paused: t.paused,
                initial_time: number(t.initial_time, `${tp}.initial_time`, 0, limit),
              },
            ];
          }),
      ),
    };
  }
  return { watertreePillar: saved };
};
const oceanTreeGrowable = componentParser({ keys: ['growable'], growthStages: 3 });
/** oceantree.lua's growable and onsave. Its stump, burnt and enriched (timer) states and the pillar it grows into are not ported. */
const oceanTree: PrefabComponentParser = (value, path, context) => {
  const { growable, oceantree: state } = object(value, path, ['growable', 'oceantree']);
  const components = oceanTreeGrowable(growable === undefined ? {} : { growable }, path, context);
  if (state === undefined) {
    return components;
  }
  const p = `${path}.oceantree`;
  const data = object(state, p, ['no_grow', 'buds', 'buds_used', 'supertall_growth_progress']);
  const buds = (key: 'buds' | 'buds_used') =>
    array(data[key], `${p}.${key}`, 7).map((bud, i) => integer(bud, `${p}.${key}[${i}]`, 1, 7));
  const saved: OceanTreeSaveState = {
    supertall_growth_progress: integer(
      data.supertall_growth_progress,
      `${p}.supertall_growth_progress`,
      0,
      STAGES_TO_SUPERTALL - 1,
    ),
  };
  if (data.no_grow !== undefined) {
    if (typeof data.no_grow !== 'boolean') {
      fail(`${p}.no_grow`, 'expected boolean');
    }
    saved.no_grow = data.no_grow;
  }
  if (data.buds !== undefined) {
    saved.buds = buds('buds');
  }
  if (data.buds_used !== undefined) {
    saved.buds_used = buds('buds_used');
  }
  return { ...components, oceantree: saved };
};
/** oceantree_pillar.lua OnSave: data.droppedvines. */
const oceanTreePillar: PrefabComponentParser = (value, path) => {
  const { oceantreePillar: state } = object(value, path, ['oceantreePillar']);
  if (state === undefined) {
    return {};
  }
  const { droppedvines } = object(state, `${path}.oceantreePillar`, ['droppedvines']);
  if (droppedvines !== true) {
    fail(`${path}.oceantreePillar.droppedvines`, 'expected true');
  }
  return { oceantreePillar: { droppedvines: true } };
};
/** oceanvine_deco.lua onsave: data.animnum, 1..6. */
const oceanVineDeco: PrefabComponentParser = (value, path) => {
  const { animnum } = object(value, path, ['animnum']);
  if (animnum === undefined) {
    return {};
  }
  return { animnum: OCEANVINE_DECO_ANIMNUMS.find(n => n === animnum) ?? fail(`${path}.animnum`, 'expected 1..6') };
};
/** atrium_overgrowth.lua rune_onsave: data.storyprogress, 1..NUM_STORY_LINES once assigned. */
const atriumOvergrowth: PrefabComponentParser = (value, path) => {
  const { atriumOvergrowth: state } = object(value, path, ['atriumOvergrowth']);
  if (state === undefined) {
    return {};
  }
  const { storyprogress } = object(state, `${path}.atriumOvergrowth`, ['storyprogress']);
  if (storyprogress === undefined) {
    return {};
  }
  if (
    typeof storyprogress !== 'number' ||
    !Number.isInteger(storyprogress) ||
    storyprogress < 1 ||
    storyprogress > ATRIUM_OVERGROWTH_STORY_LINES
  ) {
    fail(`${path}.atriumOvergrowth.storyprogress`, `expected 1..${ATRIUM_OVERGROWTH_STORY_LINES}`);
  }
  return { atriumOvergrowth: { storyprogress } };
};
/** atrium_rubble.lua OnSave: data.animid (1..2) always, data.storyprogress (1..NUM_STORY_LINES) once assigned. */
/** trap_starfish.lua: mine:OnSave, sprung or inactive (an armed mine saves nothing), and on_save's reset time. */
const trapStarfish: PrefabComponentParser = (value, path) => {
  const { mine, reset_task_time_remaining } = object(value, path, ['mine', 'reset_task_time_remaining']);
  const components: ReturnType<PrefabComponentParser> = {};
  if (mine !== undefined) {
    const at = `${path}.mine`;
    const { sprung, inactive } = object(mine, at, ['sprung', 'inactive']);
    if (sprung === true && inactive === undefined) {
      components.mine = { sprung: true };
    } else if (inactive === true && sprung === undefined) {
      components.mine = { inactive: true };
    } else {
      fail(at, 'expected { sprung: true } or { inactive: true }');
    }
  }
  if (reset_task_time_remaining !== undefined) {
    components.reset_task_time_remaining = number(
      reset_task_time_remaining,
      `${path}.reset_task_time_remaining`,
      0,
      TRAP_STARFISH_RESET_MAX,
    );
  }
  return components;
};
/**
 * boat.lua wood_fn: health.lua's and savedrotation.lua's records, boatring.lua's rotation direction,
 * walkableplatform.lua's UID and boatphysics.lua's rudder and velocity. hull.lua saves only a plank skin and
 * hullhealth.lua only leaks, neither of which is ported, so either is rejected.
 */
const boatHealthAndRotation = componentParser({ keys: ['health', 'savedrotation'], componentHealth: true });
const boat: PrefabComponentParser = (value, path, context) => {
  const { health, savedrotation, boatring, walkableplatform, boatphysics, hull } = object(value, path, [
    'health',
    'savedrotation',
    'boatring',
    'walkableplatform',
    'boatphysics',
    'hull',
  ]);
  const components = boatHealthAndRotation({ health, savedrotation }, path, context);
  if (components.health && 'maxhealth' in components.health && components.health.maxhealth !== BOAT_MAX_HEALTH) {
    fail(`${path}.health.maxhealth`, `expected ${BOAT_MAX_HEALTH}`);
  }
  if (boatring !== undefined) {
    const { rotationdirection } = object(boatring, `${path}.boatring`, ['rotationdirection']);
    components.boatring = {
      rotationdirection: integer(rotationdirection, `${path}.boatring.rotationdirection`, -1, 1),
    };
  }
  if (walkableplatform !== undefined) {
    const { uid } = object(walkableplatform, `${path}.walkableplatform`, ['uid']);
    components.walkableplatform = { uid: integer(uid, `${path}.walkableplatform.uid`) };
  }
  if (boatphysics !== undefined) {
    const p = `${path}.boatphysics`;
    const saved = object(boatphysics, p, [
      'target_rudder_direction_x',
      'target_rudder_direction_z',
      'boat_rotation_offset',
      'velocity_x',
      'velocity_z',
    ]);
    const field = (key: string, min: number, max: number) => number(saved[key], `${p}.${key}`, min, max);
    components.boatphysics = {
      target_rudder_direction_x: field('target_rudder_direction_x', -1, 1),
      target_rudder_direction_z: field('target_rudder_direction_z', -1, 1),
      boat_rotation_offset: field('boat_rotation_offset', -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
      velocity_x: field('velocity_x', -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
      velocity_z: field('velocity_z', -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
    };
  }
  if (hull !== undefined) {
    const { plank_skinname } = object(hull, `${path}.hull`, ['plank_skinname']);
    const skin = string(plank_skinname, `${path}.hull.plank_skinname`);
    if (!(BOAT_PLANK_SKINS as readonly string[]).includes(skin)) {
      fail(`${path}.hull.plank_skinname`, `unsupported walkingplank skin ${skin}`);
    }
    components.hull = { plank_skinname: skin };
  }
  return components;
};
/** fossil_mound.lua saves its size and form separately from workable's component record. */
const fossilStalker: PrefabComponentParser = (value, path) => {
  const { fossilStalker: state, workable } = object(value, path, ['fossilStalker', 'workable']);
  const result: EntityPersistData = {};
  const { min, max } = FOSSIL_STALKER_CONFIG.size;
  if (workable !== undefined) {
    const at = `${path}.workable`;
    const work = object(workable, at, ['maxwork', 'workleft']);
    result.workable = {
      workleft: number(work.workleft, `${at}.workleft`, 0, max),
      maxwork: number(work.maxwork, `${at}.maxwork`, max, max),
    };
  }
  if (state !== undefined) {
    const at = `${path}.fossilStalker`;
    const { moundsize, form, wrong } = object(state, at, ['moundsize', 'form', 'wrong']);
    if (wrong !== undefined && typeof wrong !== 'boolean') {
      fail(`${at}.wrong`, 'expected boolean');
    }
    result.fossilStalker = {
      ...(moundsize === undefined ? {} : { moundsize: integer(moundsize, `${at}.moundsize`, min, max) }),
      ...(form === undefined
        ? {}
        : { form: integer(form, `${at}.form`, FOSSIL_STALKER_CONFIG.initialForm, FOSSIL_STALKER_CONFIG.maxForm) }),
      ...(wrong === undefined ? {} : { wrong }),
    };
  }
  return result;
};

const atriumRubble: PrefabComponentParser = (value, path) => {
  const { atriumRubble: state } = object(value, path, ['atriumRubble']);
  if (state === undefined) {
    return {};
  }
  const at = `${path}.atriumRubble`;
  const { animid, storyprogress } = object(state, at, ['animid', 'storyprogress']);
  const id =
    ATRIUM_RUBBLE_ANIM_IDS.find(n => n === animid) ??
    fail(`${at}.animid`, `expected ${ATRIUM_RUBBLE_ANIM_IDS.join(' or ')}`);
  if (storyprogress === undefined) {
    return { atriumRubble: { animid: id } };
  }
  if (
    typeof storyprogress !== 'number' ||
    !Number.isInteger(storyprogress) ||
    storyprogress < 1 ||
    storyprogress > ATRIUM_RUBBLE_STORY_LINES
  ) {
    fail(`${at}.storyprogress`, `expected 1..${ATRIUM_RUBBLE_STORY_LINES}`);
  }
  return { atriumRubble: { animid: id, storyprogress } };
};
/** workable.lua OnSave of a statue that saves its state: maxwork as `maxwork` gives it (-1 when never set) and workleft. */
const statueWorkable = (value: unknown, path: string, maxwork: number): EntityPersistData['workable'] => {
  const state = object(value, path, ['maxwork', 'workleft']);
  // The port's Workable:OnSave leaves out the unset maxwork (-1) that the source writes.
  if (state.maxwork !== maxwork && !(maxwork < 0 && state.maxwork === undefined)) {
    fail(`${path}.maxwork`, `expected ${maxwork}`);
  }
  return {
    maxwork,
    workleft: number(state.workleft, `${path}.workleft`, 0, Math.max(maxwork, STATUE_MARBLE_CONFIG.workLeft)),
  };
};
/** statue_marble.lua OnSave (typeid) and the workable's state. */
const statueMarble: PrefabComponentParser = (value, path) => {
  const { typeid, workable } = object(value, path, ['typeid', 'workable']);
  const result: EntityPersistData = {};
  if (typeid !== undefined) {
    result.typeid =
      STATUE_MARBLE_CONFIG.typeIds.find(id => id === typeid) ??
      fail(`${path}.typeid`, `expected ${STATUE_MARBLE_CONFIG.typeIds.join(', ')}`);
  }
  if (workable !== undefined) {
    result.workable = statueWorkable(workable, `${path}.workable`, -1);
  }
  return result;
};
/** statuemaxwell.lua OnSave: charlies_work and charlie_test, each only when true. Its workable saves nothing. */
const statueMaxwell: PrefabComponentParser = (value, path) => {
  const { statueMaxwell: state } = object(value, path, ['statueMaxwell']);
  if (state === undefined) {
    return {};
  }
  const at = `${path}.statueMaxwell`;
  const { charlies_work, charlie_test } = object(state, at, ['charlies_work', 'charlie_test']);
  for (const [key, flag] of [
    ['charlies_work', charlies_work],
    ['charlie_test', charlie_test],
  ] as const) {
    if (flag !== undefined && flag !== true) {
      fail(`${at}.${key}`, 'expected true');
    }
  }
  return {
    statueMaxwell: {
      ...(charlies_work ? { charlies_work: true } : {}),
      ...(charlie_test ? { charlie_test: true } : {}),
    },
  };
};
/** sculptures.lua saves only the workable: SCULPTURE_COMPLETE_WORK and the work left. */
const sculpture: PrefabComponentParser = (value, path) => {
  const { workable } = object(value, path, ['workable']);
  return workable === undefined
    ? {}
    : { workable: statueWorkable(workable, `${path}.workable`, SCULPTURE_KNIGHTBODY_CONFIG.maxWork) };
};
/** mast.lua onsave of a mast off any boat (burnt, rotation, is_sail_raised), and upgradeable:OnSave. */
const mastMalbatross: PrefabComponentParser = (value, path) => {
  const { mastMalbatross: state, upgradeable } = object(value, path, ['mastMalbatross', 'upgradeable']);
  const result: ReturnType<PrefabComponentParser> = {};
  if (state !== undefined) {
    const at = `${path}.mastMalbatross`;
    const { burnt, rotation, is_sail_raised } = object(state, at, ['burnt', 'rotation', 'is_sail_raised']);
    if (burnt !== undefined && burnt !== true) {
      fail(`${at}.burnt`, 'expected true');
    }
    if (is_sail_raised !== undefined && typeof is_sail_raised !== 'boolean') {
      fail(`${at}.is_sail_raised`, 'expected a boolean');
    }
    result.mastMalbatross = {
      ...(burnt ? { burnt: true } : {}),
      ...(rotation === undefined ? {} : { rotation: number(rotation, `${at}.rotation`, -360, 360) }),
      ...(is_sail_raised === undefined ? {} : { is_sail_raised }),
    };
  }
  if (upgradeable !== undefined) {
    const at = `${path}.upgradeable`;
    const { numupgrades, stage } = object(upgradeable, at, ['numupgrades', 'stage']);
    result.upgradeable = {
      numupgrades: integer(numupgrades, `${at}.numupgrades`),
      ...(stage === undefined ? {} : { stage: integer(stage, `${at}.stage`, 1) }),
    };
  }
  return result;
};
/** support_pillar.lua OnSave's data.reinforced (1..SUPPORT_PILLAR_REINFORCED_LEVELS), and constructionsite:OnSave's rocks. */
const supportPillar: PrefabComponentParser = (value, path) => {
  const { supportPillar: state, constructionsite } = object(value, path, ['supportPillar', 'constructionsite']);
  const result: ReturnType<PrefabComponentParser> = {};
  if (state !== undefined) {
    const { reinforced } = object(state, `${path}.supportPillar`, ['reinforced']);
    if (reinforced !== undefined) {
      result.supportPillar = {
        reinforced: integer(reinforced, `${path}.supportPillar.reinforced`, 1, SUPPORT_PILLAR_REINFORCED_LEVELS),
      };
    }
  }
  if (constructionsite !== undefined) {
    const at = `${path}.constructionsite`;
    const { materials } = object(constructionsite, at, ['materials']);
    const { rocks } = object(materials, `${at}.materials`, ['rocks']);
    result.constructionsite = { materials: { rocks: integer(rocks, `${at}.materials.rocks`, 1, 40) } };
  }
  return result;
};
/** oasislake.lua OnSave's data.regrowth (only false), and fishable:OnSave's fish below OASISLAKE_MAX_FISH. */
const oasislake: PrefabComponentParser = (value, path) => {
  const { oasislake: state, fishable } = object(value, path, ['oasislake', 'fishable']);
  const result: ReturnType<PrefabComponentParser> = {};
  if (state !== undefined) {
    const { regrowth } = object(state, `${path}.oasislake`, ['regrowth']);
    if (regrowth !== false) {
      throw new Error(`${path}.oasislake.regrowth must be false`);
    }
    result.oasislake = { regrowth };
  }
  if (fishable !== undefined) {
    const { fish } = object(fishable, `${path}.fishable`, ['fish']);
    result.fishable = { fish: integer(fish, `${path}.fishable.fish`, 0, OASISLAKE_MAX_FISH - 1) };
  }
  return result;
};
/** rocks.lua rock_petrified_tree OnSave: the saved size, and MakeSnowCovered's lunar hail buildup. */
const petrifiedTree: PrefabComponentParser = (value, path) => {
  const { treeSize, lunarhailbuildup } = object(value, path, ['treeSize', 'lunarhailbuildup']);
  const result: ReturnType<PrefabComponentParser> = {};
  if (treeSize !== undefined) {
    result.treeSize = integer(treeSize, `${path}.treeSize`, 1, 4);
  }
  if (lunarhailbuildup !== undefined) {
    const p = `${path}.lunarhailbuildup`,
      hail = object(lunarhailbuildup, p, ['workleft', 'buildupcurrent']);
    result.lunarhailbuildup = {
      ...(hail.workleft === undefined ? {} : { workleft: number(hail.workleft, `${p}.workleft`, 0, 4) }),
      ...(hail.buildupcurrent === undefined
        ? {}
        : { buildupcurrent: number(hail.buildupcurrent, `${p}.buildupcurrent`, 0, 1) }),
    };
  }
  return result;
};
/** resurrectionstone.lua OnSave: the touch stone id, and cooldown.lua's charged or remaining time. */
const resurrectionStone: PrefabComponentParser = (value, path) => {
  const { touchstoneid, cooldown } = object(value, path, ['touchstoneid', 'cooldown']);
  const result: ReturnType<PrefabComponentParser> = {};
  if (touchstoneid !== undefined) {
    result.touchstoneid = integer(touchstoneid, `${path}.touchstoneid`, 1, 63);
  }
  if (cooldown !== undefined) {
    const p = `${path}.cooldown`,
      saved = object(cooldown, p, ['charged', 'time_to_charge']);
    const state: NonNullable<typeof result.cooldown> = {};
    if (saved.charged !== undefined) {
      if (saved.charged !== true) {
        fail(`${p}.charged`, 'expected true');
      }
      state.charged = true;
    }
    if (saved.time_to_charge !== undefined) {
      state.time_to_charge = number(saved.time_to_charge, `${p}.time_to_charge`, 0);
    }
    result.cooldown = state;
  }
  return result;
};
/** Read the components of bee hives and the legacy static dropper web records. */
const hive =
  (maxChildren: number, maxHealth: number, hailWork?: number): PrefabComponentParser =>
  (value, path) => {
    const keys = [
      'health',
      'childspawner',
      ...(hailWork === undefined ? [] : ['worldsettingstimer', 'lunarhailbuildup']),
      ...(hailWork === BEEHIVE_CONFIG.lunarHail.work ? ['freezable'] : []),
    ];
    const { health, childspawner, worldsettingstimer, lunarhailbuildup, freezable } = object(value, path, keys);
    const result: ReturnType<PrefabComponentParser> = {};
    if (health !== undefined) {
      const h = object(health, `${path}.health`, ['current', 'maximum']);
      const maximum = number(h.maximum, `${path}.health.maximum`, maxHealth, maxHealth);
      result.health = { current: number(h.current, `${path}.health.current`, 0, maximum), maximum };
    }
    if (childspawner !== undefined) {
      const p = `${path}.childspawner`;
      const states = ['spawning', 'regening', 'queued_spawn'] as const;
      const delays = ['timetonextspawn', 'timetonextregen'] as const;
      const child = object(childspawner, p, [
        'childreninside',
        'childrenoutside',
        'emergencychildreninside',
        ...(hailWork === undefined ? [] : [...states, ...delays, 'emergencychildrenoutside']),
      ]);
      const children = array(child.childrenoutside, `${p}.childrenoutside`, hailWork === undefined ? 0 : maxChildren);
      const state = {
        childreninside: integer(child.childreninside, `${p}.childreninside`, 0, maxChildren),
        childrenoutside: children.map((id, index) => string(id, `${p}.childrenoutside[${index}]`)),
        ...(child.emergencychildreninside === undefined
          ? {}
          : { emergencychildreninside: integer(child.emergencychildreninside, `${p}.emergencychildreninside`, 0, 8) }),
      };
      result.childspawner = state;
      for (const key of states) {
        const flag = child[key];
        if (flag !== undefined) {
          if (typeof flag !== 'boolean') {
            fail(`${p}.${key}`, 'expected boolean');
          }
          result.childspawner[key] = flag;
        }
      }
      for (const key of delays) {
        if (child[key] !== undefined) {
          result.childspawner[key] = integer(child[key], `${p}.${key}`, 0);
        }
      }
      if (child.emergencychildrenoutside !== undefined) {
        const field = `${p}.emergencychildrenoutside`;
        result.childspawner.emergencychildrenoutside = array(child.emergencychildrenoutside, field, 8).map(
          (id, index) => string(id, `${field}[${index}]`),
        );
      }
    }
    if (worldsettingstimer !== undefined) {
      const p = `${path}.worldsettingstimer`;
      const timer = object(worldsettingstimer, p, ['timers']);
      const names = [CHILD_SPAWN_TIMER, CHILD_REGEN_TIMER] as const;
      const entries = object(timer.timers, `${p}.timers`, names);
      const timers: NonNullable<typeof result.worldsettingstimer>['timers'] = {};
      for (const name of names) {
        if (entries[name] === undefined) {
          continue;
        }
        const field = `${p}.timers.${name}`;
        const entry = object(entries[name], field, ['timeleft', 'paused', 'initial_time', 'blocklongupdate']);
        if (
          typeof entry.paused !== 'boolean' ||
          (entry.blocklongupdate !== undefined && typeof entry.blocklongupdate !== 'boolean')
        ) {
          fail(field, 'expected boolean timer flags');
        }
        timers[name] = {
          timeleft: number(entry.timeleft, `${field}.timeleft`, 0),
          paused: entry.paused,
          ...(entry.initial_time === undefined
            ? {}
            : { initial_time: number(entry.initial_time, `${field}.initial_time`, 0) }),
          ...(entry.blocklongupdate === undefined ? {} : { blocklongupdate: entry.blocklongupdate }),
        };
      }
      result.worldsettingstimer = { timers };
    }
    if (freezable !== undefined) {
      const p = `${path}.freezable`;
      const freeze = object(freezable, p, ['extraresist']);
      result.freezable = { extraresist: number(freeze.extraresist, `${p}.extraresist`, 0) };
    }
    if (lunarhailbuildup !== undefined) {
      const p = `${path}.lunarhailbuildup`;
      const hail = object(lunarhailbuildup, p, ['workleft', 'buildupcurrent']);
      result.lunarhailbuildup = {
        ...(hail.workleft === undefined ? {} : { workleft: number(hail.workleft, `${p}.workleft`, 0, hailWork) }),
        ...(hail.buildupcurrent === undefined
          ? {}
          : { buildupcurrent: number(hail.buildupcurrent, `${p}.buildupcurrent`, 0, 1) }),
      };
    }
    return result;
  };
/**
 * catcoonden.lua onsave/onload: lives_left, or the repair delay when empty, the cached slot ages, and the
 * childspawner, world-settings timers and cached inventory that save themselves. lunarhailbuildup is not ported.
 */
const catcoonden: PrefabComponentParser = (value, path, context) => {
  const { lives_left, delay_remaining, _inv_age, childspawner, worldsettingstimer, inventory } = object(value, path, [
    'lives_left',
    'delay_remaining',
    '_inv_age',
    'childspawner',
    'worldsettingstimer',
    'inventory',
  ]);
  const result: ReturnType<PrefabComponentParser> = {};
  if (lives_left !== undefined) {
    result.lives_left = integer(lives_left, `${path}.lives_left`, 1, CATCOONDEN_CONFIG.maxLives);
  }
  if (delay_remaining !== undefined) {
    result.delay_remaining = number(delay_remaining, `${path}.delay_remaining`, 0);
  }
  if (_inv_age !== undefined) {
    const p = `${path}._inv_age`;
    const slots = Array.from({ length: CATCOONDEN_CONFIG.childspawn.inventorySlots }, (_, index) => String(index + 1));
    const ages = object(_inv_age, p, slots);
    result._inv_age = Object.fromEntries(
      slots.map(slot => [slot, number(ages[slot], `${p}.${slot}`, 0)]),
    ) as NonNullable<typeof result._inv_age>;
  }
  if (childspawner !== undefined) {
    const p = `${path}.childspawner`;
    const states = ['spawning', 'regening', 'queued_spawn'] as const;
    const delays = ['timetonextspawn', 'timetonextregen'] as const;
    const child = object(childspawner, p, [
      'childreninside',
      'childrenoutside',
      'emergencychildreninside',
      ...states,
      ...delays,
    ]);
    const children = array(child.childrenoutside, `${p}.childrenoutside`, 0);
    const state: NonNullable<typeof result.childspawner> = {
      childreninside: integer(child.childreninside, `${p}.childreninside`, 0, CATCOONDEN_CONFIG.childspawn.maxChildren),
      childrenoutside: children.map((id, index) => string(id, `${p}.childrenoutside[${index}]`)),
      ...(child.emergencychildreninside === undefined
        ? {}
        : { emergencychildreninside: integer(child.emergencychildreninside, `${p}.emergencychildreninside`, 0, 0) }),
    };
    for (const key of states) {
      const flag = child[key];
      if (flag !== undefined) {
        if (typeof flag !== 'boolean') {
          fail(`${p}.${key}`, 'expected boolean');
        }
        state[key] = flag;
      }
    }
    for (const key of delays) {
      if (child[key] !== undefined) {
        state[key] = integer(child[key], `${p}.${key}`, 0);
      }
    }
    result.childspawner = state;
  }
  if (worldsettingstimer !== undefined) {
    const p = `${path}.worldsettingstimer`;
    const timer = object(worldsettingstimer, p, ['timers']);
    const names = [CHILD_SPAWN_TIMER, CHILD_REGEN_TIMER] as const;
    const entries = object(timer.timers, `${p}.timers`, names);
    const timers: NonNullable<typeof result.worldsettingstimer>['timers'] = {};
    for (const name of names) {
      if (entries[name] === undefined) {
        continue;
      }
      const field = `${p}.timers.${name}`;
      const entry = object(entries[name], field, ['timeleft', 'paused', 'initial_time', 'blocklongupdate']);
      if (
        typeof entry.paused !== 'boolean' ||
        (entry.blocklongupdate !== undefined && typeof entry.blocklongupdate !== 'boolean')
      ) {
        fail(field, 'expected boolean timer flags');
      }
      timers[name] = {
        timeleft: number(entry.timeleft, `${field}.timeleft`, 0),
        paused: entry.paused,
        ...(entry.initial_time === undefined
          ? {}
          : { initial_time: number(entry.initial_time, `${field}.initial_time`, 0) }),
        ...(entry.blocklongupdate === undefined ? {} : { blocklongupdate: entry.blocklongupdate }),
      };
    }
    result.worldsettingstimer = { timers };
  }
  if (inventory !== undefined) {
    result.inventory = context.slotItems(inventory, `${path}.inventory`, CATCOONDEN_CONFIG.childspawn.inventorySlots);
  }
  return result;
};
/**
 * The pond family's saved components: the fishable, child spawner, world settings timers, workable, acid level and
 * marsh plant offsets. `maxChildren` and `maxWork` are the recorded prefab's limits.
 */
function pondComponents({ maxChildren, maxWork }: { maxChildren: number; maxWork?: number }): PrefabComponentParser {
  return (value, path) => {
    const { fishable, childspawner, worldsettingstimer, workable, acidlevel, nitreformations, plants } = object(
      value,
      path,
      ['fishable', 'childspawner', 'worldsettingstimer', 'workable', 'acidlevel', 'nitreformations', 'plants'],
    );
    const result: ReturnType<PrefabComponentParser> = {};
    if (fishable !== undefined) {
      const p = `${path}.fishable`,
        fish = object(fishable, p, ['fish']);
      result.fishable = { fish: integer(fish.fish, `${p}.fish`, 0, 9) };
    }
    if (plants !== undefined) {
      result.plants = array(plants, `${path}.plants`, 16).map((plant, index) => {
        const p = `${path}.plants[${index}]`,
          offset = array(object(plant, p, ['offset']).offset, `${p}.offset`, 3);
        const [x, y, z] = offset.map((axis, i) => number(axis, `${p}.offset[${i}]`, -16, 16));
        return { offset: [x, y, z] };
      });
    }
    if (childspawner !== undefined) {
      const p = `${path}.childspawner`;
      const states = ['spawning', 'regening', 'queued_spawn'] as const;
      const delays = ['timetonextspawn', 'timetonextregen'] as const;
      const child = object(childspawner, p, [
        'childreninside',
        'childrenoutside',
        'emergencychildreninside',
        ...states,
        ...delays,
      ]);
      const children = array(child.childrenoutside, `${p}.childrenoutside`, 0);
      const state: NonNullable<typeof result.childspawner> = {
        childreninside: integer(child.childreninside, `${p}.childreninside`, 0, maxChildren),
        childrenoutside: children.map((id, index) => string(id, `${p}.childrenoutside[${index}]`)),
        ...(child.emergencychildreninside === undefined
          ? {}
          : { emergencychildreninside: integer(child.emergencychildreninside, `${p}.emergencychildreninside`, 0, 0) }),
      };
      for (const key of states) {
        const flag = child[key];
        if (flag !== undefined) {
          if (typeof flag !== 'boolean') {
            fail(`${p}.${key}`, 'expected boolean');
          }
          state[key] = flag;
        }
      }
      for (const key of delays) {
        if (child[key] !== undefined) {
          state[key] = integer(child[key], `${p}.${key}`, 0);
        }
      }
      result.childspawner = state;
    }
    if (worldsettingstimer !== undefined) {
      const p = `${path}.worldsettingstimer`;
      const timer = object(worldsettingstimer, p, ['timers']);
      const names = [CHILD_SPAWN_TIMER, CHILD_REGEN_TIMER] as const;
      const entries = object(timer.timers, `${p}.timers`, names);
      const timers: NonNullable<typeof result.worldsettingstimer>['timers'] = {};
      for (const name of names) {
        if (entries[name] === undefined) {
          continue;
        }
        const field = `${p}.timers.${name}`;
        const entry = object(entries[name], field, ['timeleft', 'paused', 'initial_time', 'blocklongupdate']);
        if (
          typeof entry.paused !== 'boolean' ||
          (entry.blocklongupdate !== undefined && typeof entry.blocklongupdate !== 'boolean')
        ) {
          fail(field, 'expected boolean timer flags');
        }
        timers[name] = {
          timeleft: number(entry.timeleft, `${field}.timeleft`, 0),
          paused: entry.paused,
          ...(entry.initial_time === undefined
            ? {}
            : { initial_time: number(entry.initial_time, `${field}.initial_time`, 0) }),
          ...(entry.blocklongupdate === undefined ? {} : { blocklongupdate: entry.blocklongupdate }),
        };
      }
      result.worldsettingstimer = { timers };
    }
    if (workable !== undefined) {
      const p = `${path}.workable`,
        work = object(workable, p, ['maxwork', 'workleft']);
      if (maxWork === undefined) {
        fail(p, 'this pond has no saved workable');
      }
      result.workable = {
        maxwork: integer(work.maxwork, `${p}.maxwork`, maxWork, maxWork),
        workleft: integer(work.workleft, `${p}.workleft`, 0, maxWork),
      };
    }
    if (acidlevel !== undefined) {
      const p = `${path}.acidlevel`,
        acid = object(acidlevel, p, ['current']);
      result.acidlevel = { current: number(acid.current, `${p}.current`, 0, 100) };
    }
    if (nitreformations !== undefined) {
      result.nitreformations = array(nitreformations, `${path}.nitreformations`, 4).map(
        (entry, index): [number, number, number, number] => {
          const p = `${path}.nitreformations[${index}]`;
          const values = array(entry, p, 4);
          const [x, y, z] = values.slice(0, 3).map((axis, i) => number(axis, `${p}[${i}]`, -16, 16));
          return [x!, y!, z!, integer(values[3], `${p}[3]`, 1, 3)];
        },
      );
    }
    return result;
  };
}
/**
 * spiderden.lua has no OnSave: health:OnSave is kept as the record's `{ current, maximum }`, and growable,
 * childspawner and upgradeable save their own records. The spiders outside are not ported, so none is kept outside.
 * shaveable saves its prize count.
 */
const spiderDen: PrefabComponentParser = (value, path) => {
  const { health, childspawner, growable, upgradeable, shaveable } = object(value, path, [
    'shaveable',
    'health',
    'childspawner',
    'growable',
    'upgradeable',
  ]);
  const components: ReturnType<PrefabComponentParser> = {};
  if (shaveable !== undefined) {
    const p = `${path}.shaveable`;
    const prize = object(shaveable, p, ['prize_count']);
    components.shaveable = { prize_count: integer(prize.prize_count, `${p}.prize_count`) };
  }
  let stage: number | undefined;
  if (growable !== undefined) {
    const p = `${path}.growable`;
    const growth = object(growable, p, ['stage', 'time', 'sleeptime']);
    // AttemptMakeQueen's stage 4 is not ported.
    stage = integer(growth.stage, `${p}.stage`, 1, 3);
    components.growable = {
      stage,
      ...(growth.time === undefined ? {} : { time: number(growth.time, `${p}.time`, 0, 19200) }),
      ...(growth.sleeptime === undefined ? {} : { sleeptime: number(growth.sleeptime, `${p}.sleeptime`, 0) }),
    };
  }
  if (health !== undefined) {
    const p = `${path}.health`;
    const h = object(health, p, ['current', 'maximum']);
    const maximum = number(h.maximum, `${p}.maximum`, 1);
    if (!SPIDERDEN_HEALTH.some(known => known === maximum)) {
      fail(`${p}.maximum`, 'expected a spider den stage maximum');
    }
    if (stage !== undefined && maximum !== SPIDERDEN_HEALTH[stage - 1]) {
      fail(`${p}.maximum`, 'must match the growable stage');
    }
    components.health = { current: number(h.current, `${p}.current`, 0, maximum), maximum };
  }
  if (childspawner !== undefined) {
    const p = `${path}.childspawner`;
    const child = object(childspawner, p, ['childreninside', 'childrenoutside', 'emergencychildreninside']);
    array(child.childrenoutside, `${p}.childrenoutside`, 0);
    components.childspawner = {
      // 9 spiders in spring, floor(9 * 1.33); a runtime den clamps to its own max.
      childreninside: integer(child.childreninside, `${p}.childreninside`, 0, 11),
      childrenoutside: [],
      ...(child.emergencychildreninside === undefined
        ? {}
        : { emergencychildreninside: integer(child.emergencychildreninside, `${p}.emergencychildreninside`, 0, 8) }),
    };
  }
  if (upgradeable !== undefined) {
    const p = `${path}.upgradeable`;
    const upgrade = object(upgradeable, p, ['numupgrades', 'stage']);
    components.upgradeable = {
      numupgrades: integer(upgrade.numupgrades, `${p}.numupgrades`, 0),
      ...(upgrade.stage === undefined ? {} : { stage: integer(upgrade.stage, `${p}.stage`, 1, 3) }),
    };
  }
  return components;
};
/**
 * seastack.lua OnSave writes the stack shape and tint; workable.savestate writes its work, and upgradeable saves its own
 * record. The spawner prefabs in the same file are not ported.
 */
const seastack: PrefabComponentParser = (value, path) => {
  const { stackid, tinted, workable, upgradeable } = object(value, path, [
    'stackid',
    'tinted',
    'workable',
    'upgradeable',
  ]);
  const components: ReturnType<PrefabComponentParser> = {};
  if (stackid !== undefined) {
    components.stackid = integer(stackid, `${path}.stackid`, 1, SEASTACK_STACK_TYPES);
  }
  if (tinted !== undefined) {
    if (typeof tinted !== 'boolean') {
      fail(`${path}.tinted`, 'expected boolean');
    }
    components.tinted = tinted;
  }
  if (workable !== undefined) {
    const p = `${path}.workable`;
    const work = object(workable, p, ['workleft', 'maxwork']);
    if (work.maxwork !== undefined && work.maxwork !== -1) {
      fail(`${p}.maxwork`, 'expected -1');
    }
    components.workable = {
      workleft: number(work.workleft, `${p}.workleft`, 0, SEASTACK_MINE),
      ...(work.maxwork === undefined ? {} : { maxwork: -1 }),
    };
  }
  if (upgradeable !== undefined) {
    const p = `${path}.upgradeable`;
    const upgrade = object(upgradeable, p, ['numupgrades', 'stage']);
    components.upgradeable = {
      numupgrades: integer(upgrade.numupgrades, `${p}.numupgrades`, 0),
      ...(upgrade.stage === undefined ? {} : { stage: integer(upgrade.stage, `${p}.stage`, 1, 3) }),
    };
  }
  return components;
};
/** childspawner:OnSave of nightmarelight.lua and nightmarefissure.lua: the nightmares are not ported, so none is outside. */
/**
 * childspawner.lua OnSave for nightmarelight / nightmarefissure: the children inside, the ids of the crawlingnightmares
 * outside, and the spawning state a light that releases children writes.
 */
const nightmareChildren = (value: unknown, p: string, maxChildren: number) => {
  const flags = ['spawning', 'regening', 'queued_spawn'] as const;
  const delays = ['timetonextspawn', 'timetonextregen', 'emergencychildreninside'] as const;
  const child = object(value, p, ['childreninside', 'childrenoutside', ...flags, ...delays]);
  const outside =
    child.childrenoutside === undefined ? [] : array(child.childrenoutside, `${p}.childrenoutside`, maxChildren);
  const state: ChildSpawnerSave = {
    childreninside: integer(child.childreninside, `${p}.childreninside`, 0, maxChildren),
    childrenoutside: outside.map((id, index) => string(id, `${p}.childrenoutside[${index}]`)),
  };
  for (const key of flags) {
    const flag = child[key];
    if (flag !== undefined) {
      if (typeof flag !== 'boolean') {
        fail(`${p}.${key}`, 'expected boolean');
      }
      state[key] = flag;
    }
  }
  for (const key of delays) {
    if (child[key] !== undefined) {
      state[key] = number(child[key], `${p}.${key}`, 0);
    }
  }
  return state;
};
const nightmareLight: PrefabComponentParser = (value, path) => {
  const { childspawner } = object(value, path, ['childspawner']);
  return childspawner === undefined
    ? {}
    : { childspawner: nightmareChildren(childspawner, `${path}.childspawner`, NIGHTMARELIGHT_MAXCHILDREN) };
};
/**
 * slurtlehole.lua saves health, childspawner and worldsettingstimer. The spawner's external timers write the same
 * childspawner flags and delays as the nightmare spawners; the mound has no emergency children.
 */
const slurtlehole: PrefabComponentParser = (value, path) => {
  const { health, childspawner, worldsettingstimer } = object(value, path, [
    'health',
    'childspawner',
    'worldsettingstimer',
  ]);
  const components: ReturnType<PrefabComponentParser> = {};
  if (health !== undefined) {
    const p = `${path}.health`;
    const h = object(health, p, ['current', 'maximum']);
    const maximum = number(h.maximum, `${p}.maximum`, SLURTLEHOLE_HEALTH, SLURTLEHOLE_HEALTH);
    components.health = { current: number(h.current, `${p}.current`, 0, maximum), maximum };
  }
  if (childspawner !== undefined) {
    components.childspawner = nightmareChildren(childspawner, `${path}.childspawner`, SLURTLEHOLE_MAX_CHILDREN);
  }
  if (worldsettingstimer !== undefined) {
    const p = `${path}.worldsettingstimer`;
    const timer = object(worldsettingstimer, p, ['timers']);
    const names = [CHILD_SPAWN_TIMER, CHILD_REGEN_TIMER] as const;
    const entries = object(timer.timers, `${p}.timers`, names);
    const timers: NonNullable<ReturnType<PrefabComponentParser>['worldsettingstimer']>['timers'] = {};
    for (const name of names) {
      if (entries[name] === undefined) {
        continue;
      }
      const field = `${p}.timers.${name}`;
      const entry = object(entries[name], field, ['timeleft', 'paused', 'initial_time', 'blocklongupdate']);
      if (
        typeof entry.paused !== 'boolean' ||
        (entry.blocklongupdate !== undefined && typeof entry.blocklongupdate !== 'boolean')
      ) {
        fail(field, 'expected boolean timer flags');
      }
      timers[name] = {
        timeleft: number(entry.timeleft, `${field}.timeleft`, 0),
        paused: entry.paused,
        ...(entry.initial_time === undefined
          ? {}
          : { initial_time: number(entry.initial_time, `${field}.initial_time`, 0) }),
        ...(entry.blocklongupdate === undefined ? {} : { blocklongupdate: entry.blocklongupdate }),
      };
    }
    components.worldsettingstimer = { timers };
  }
  return components;
};
/** nightmarefissure.lua: childspawner, and the dreadstone work workable.savestate writes. */
const fissure: PrefabComponentParser = (value, path) => {
  const { childspawner, workable } = object(value, path, ['childspawner', 'workable']);
  const components: ReturnType<PrefabComponentParser> = {};
  if (childspawner !== undefined) {
    components.childspawner = nightmareChildren(childspawner, `${path}.childspawner`, NIGHTMAREFISSURE_MAXCHILDREN);
  }
  if (workable !== undefined) {
    const p = `${path}.workable`;
    const work = object(workable, p, ['workleft', 'maxwork']);
    components.workable = {
      workleft: number(work.workleft, `${p}.workleft`, 0, FISSURE_DREADSTONE_WORK),
      maxwork: number(work.maxwork, `${p}.maxwork`, FISSURE_DREADSTONE_WORK, FISSURE_DREADSTONE_WORK),
    };
  }
  return components;
};
/** worldmigrator:OnSave of the cave entrances and exits: the portal id and the portal id it receives from. */
const worldMigrator: PrefabComponentParser = (value, path) => {
  const { worldmigrator } = object(value, path, ['worldmigrator']);
  if (worldmigrator === undefined) {
    return {};
  }
  const p = `${path}.worldmigrator`;
  const { id, receivedPortal } = object(worldmigrator, p, ['id', 'receivedPortal']);
  return {
    worldmigrator: {
      ...(id === undefined ? {} : { id: integer(id, `${p}.id`, 1) }),
      ...(receivedPortal === undefined ? {} : { receivedPortal: integer(receivedPortal, `${p}.receivedPortal`, 1) }),
    },
  };
};
/** wormhole.lua: teleporter:OnSave's linked target, by its saved entity ID. */
const wormhole: PrefabComponentParser = (value, path) => {
  const { teleporter } = object(value, path, ['teleporter']);
  if (teleporter === undefined) {
    return {};
  }
  const p = `${path}.teleporter`;
  const { target } = object(teleporter, p, ['target']);
  return { teleporter: target === undefined ? {} : { target: string(target, `${p}.target`) } };
};
const archiveStatue = componentParser({ keys: ['archiveProp'], archivePropVariants: 4 });
const archiveRune = componentParser({ keys: ['archiveProp'], archivePropVariants: 3, archiveStoryLines: 5 });
const farmSoil = componentParser({ keys: ['farmSoil'] });
const farmDebris = componentParser({ keys: ['farmDebris'] });
const building = componentParser({ keys: ['building'] });
const storage = componentParser({ keys: ['building', 'container'] });
const burntBuilding = componentParser({ keys: ['building'], burntStructure: true });
const burntStorage = componentParser({ keys: ['building', 'container'], burntStructure: true });
const sculptingTable = componentParser({ keys: ['building', 'sculptingtable'] });
const birdcage = componentParser({
  keys: ['building', 'CAGE_STATE', 'bird_type', 'occupiable', 'inventory', 'lunarhailbuildup'],
  lunarHailWork: BIRDCAGE_CONFIG.lunarHail.totalWork,
});
const lightningRod = componentParser({ keys: ['building', 'lightningrod'] });
const firepit = componentParser({ keys: ['building', 'firepit'] });
/** nightlight.lua has no OnSave; fueled.lua saves a level other than full. */
const nightlight = componentParser({ keys: ['building', 'fueled'], maxFuel: NIGHT_LIGHT_FUEL_MAX });
const moonbase = componentParser({ keys: ['building', 'workable', 'moonbase'] });
/** furniture_chairs.lua OnSave writes only burnt (as building.burnt); savedrotation saves its own record. */
const woodChair = componentParser({ keys: ['building', 'savedrotation'], burntStructure: true });
/**
 * An equipmentmodel structure: its prefab OnSave writes only burnt (as building.burnt), `buildingKeys` their own records,
 * and inventory.lua OnSave the items it wears, by EQUIPSLOTS name. It has no item slots (maxslots 0), and its onburnt
 * drops everything, so a burnt one wears nothing.
 */
function equipmentModel(
  buildingKeys: readonly (keyof EntityPersistData)[],
  name: string,
  componentHealth = false,
): PrefabComponentParser {
  const building = componentParser({
    keys: buildingKeys,
    burntStructure: true,
    ...(componentHealth ? { componentHealth: true } : {}),
  });
  return (value, path, context) => {
    const { inventory, ...rest } = object(value, path, [...buildingKeys, 'inventory']);
    const components = building(rest, path, context);
    if (inventory === undefined) {
      return components;
    }
    const p = `${path}.inventory`;
    const saved = object(inventory, p, ['items', 'equip']);
    object(saved.items ?? {}, `${p}.items`, []);
    const equipped = object(saved.equip ?? {}, `${p}.equip`, Object.values(LUA_EQUIPSLOTS));
    if (components.building?.burnt && Object.keys(equipped).length) {
      fail(`${p}.equip`, `a burnt ${name} wears nothing`);
    }
    components.inventory = {
      items: {},
      equip: Object.fromEntries(
        Object.entries(equipped).map(([equipslot, record]) => [
          equipslot,
          context.held(record, `${p}.equip.${equipslot}`, prefab => {
            const kind = context.catalog.items[prefab].equippable;
            return kind !== undefined && LUA_EQUIPSLOTS[kind] === equipslot
              ? undefined
              : `item cannot be equipped in ${equipslot}`;
          }),
        ]),
      ),
    };
    return components;
  };
}
/** sewing_mannequin.lua; savedrotation saves its own record. */
const sewingMannequin = equipmentModel(['building', 'savedrotation'], 'mannequin');
/** punchingbag.lua on_save; health.lua saves its own record. */
const punchingBag = equipmentModel(['building', 'health'], 'punching bag', true);
const tent = componentParser({ keys: ['building', 'finiteuses'], finiteUses: TENT_USES });
const cookPot = componentParser({ keys: ['building', 'container', 'stewer'], burntStructure: true });
const wall = componentParser({ keys: ['health'] });
const fence = componentParser({ keys: ['fence'] });
const bulbSingle = componentParser({ keys: ['bulbPlant'], bulbVariants: ['single', 'springy'] });
const bulbDouble = componentParser({ keys: ['bulbPlant'], bulbVariants: ['double'] });
const bulbTriple = componentParser({ keys: ['bulbPlant'], bulbVariants: ['triple'] });
const caveinBoulder = componentParser({ keys: ['caveinBoulder'] });
/** A placed building without its own OnSave: the catalog says whether it is a container, or a wall. */
const catalogBuilding =
  (burntStructure: boolean): PrefabComponentParser =>
  (value, path, context) => {
    if (Object.hasOwn(context.catalog.buildings, context.prefab)) {
      const container = context.catalog.buildings[context.prefab].container;
      return (burntStructure ? (container ? burntStorage : burntBuilding) : container ? storage : building)(
        value,
        path,
        context,
      );
    }
    if (context.catalog.walls.includes(context.prefab)) {
      return wall(value, path, context);
    }
    return fail(path, `missing building definition for ${context.prefab}`);
  };
/** The catalog buildings whose prefab makes them a burnable structure: MakeXBurnable(inst, nil, nil, true). */
const BURNABLE_CATALOG_BUILDINGS = [
  TREASURE_CHEST_ID,
  WINTEROMETER_ID,
  BOOKSTATION_ID,
  PIG_HEAD_ID,
  MERM_HEAD_ID,
  ...RESEARCH_LAB_IDS,
] as const;
const beeQueenHiveComponents: PrefabComponentParser = (value, path) => {
  const data = object(value, path, ['workable', 'beeQueenHiveTimer']);
  const components: ReturnType<PrefabComponentParser> = {};
  if (data.workable !== undefined) {
    const work = object(data.workable, `${path}.workable`, ['maxwork', 'workleft']);
    const maximum = number(work.maxwork, `${path}.workable.maxwork`, BEEQUEEN_HIVE_MAX_WORK, BEEQUEEN_HIVE_MAX_WORK);
    components.workable = {
      maxwork: maximum,
      workleft: number(work.workleft, `${path}.workable.workleft`, 0, maximum),
    };
  }
  if (data.beeQueenHiveTimer !== undefined) {
    const timer = object(data.beeQueenHiveTimer, `${path}.beeQueenHiveTimer`, ['timers']);
    const timers = object(timer.timers, `${path}.beeQueenHiveTimer.timers`, ['hiveregen']);
    const regen = object(timers.hiveregen, `${path}.beeQueenHiveTimer.timers.hiveregen`, [
      'timeleft',
      'paused',
      'initial_time',
    ]);
    if (typeof regen.paused !== 'boolean') {
      fail(`${path}.beeQueenHiveTimer.timers.hiveregen.paused`, 'expected boolean');
    }
    const duration = number(regen.initial_time, `${path}.beeQueenHiveTimer.timers.hiveregen.initial_time`, 0, 120);
    components.beeQueenHiveTimer = {
      timers: {
        hiveregen: {
          timeleft: number(regen.timeleft, `${path}.beeQueenHiveTimer.timers.hiveregen.timeleft`, 0, duration),
          paused: regen.paused,
          initial_time: duration,
        },
      },
    };
  }
  return components;
};

function inventoryItemMoisture(value: unknown, path: string): EntityPersistData['inventoryitemmoisture'] {
  const { moisture, wet } = object(value, path, ['moisture', 'wet']);
  if (wet !== undefined && wet !== true) {
    fail(`${path}.wet`, 'expected true');
  }
  return {
    ...(moisture === undefined ? {} : { moisture: number(moisture, `${path}.moisture`, 0, 100) }),
    ...(wet === true ? { wet } : {}),
  };
}

/** oar.lua supplies its defaults. Its inventoryitemmoisture and finiteuses components save state. */
const oarUses = componentParser({ keys: ['finiteuses'], finiteUses: OAR_MAX_USES });
const oar: PrefabComponentParser = (value, path, context) => {
  const { inventoryitemmoisture, finiteuses } = object(value, path, ['inventoryitemmoisture', 'finiteuses']);
  return {
    ...(inventoryitemmoisture === undefined
      ? {}
      : { inventoryitemmoisture: inventoryItemMoisture(inventoryitemmoisture, `${path}.inventoryitemmoisture`) }),
    ...oarUses({ finiteuses }, path, context),
  };
};

/** ruinsrelic.lua's decor replicas save moisture; smashables.lua's relics save rubble and health. */
function ruinsRelicParser(id: RuinsRelicId): PrefabComponentParser {
  const replica = isRelicReplica(id),
    decor = isRelicItem(id);
  return (value, path) => {
    const data = object(value, path, [
      'ruinsRelic',
      ...(replica ? (decor ? ['inventoryitemmoisture'] : []) : ['health']),
    ]);
    const components: EntityPersistData = {};
    if (data.ruinsRelic !== undefined) {
      const state = object(data.ruinsRelic, `${path}.ruinsRelic`, replica ? [] : ['rubble']);
      if (state.rubble !== undefined && state.rubble !== true) {
        fail(`${path}.ruinsRelic.rubble`, 'expected true');
      }
      components.ruinsRelic = state as import('@dontstarve-web/prefab/ruinsrelic').RuinsRelicSaveState;
    }
    if (data.health !== undefined) {
      const health = object(data.health, `${path}.health`, ['current', 'maximum']);
      const maximum = number(health.maximum, `${path}.health.maximum`, Number.MIN_VALUE);
      components.health = { maximum, current: number(health.current, `${path}.health.current`, 0, maximum) };
    }
    if (data.inventoryitemmoisture !== undefined) {
      components.inventoryitemmoisture = inventoryItemMoisture(
        data.inventoryitemmoisture,
        `${path}.inventoryitemmoisture`,
      );
    }
    return components;
  };
}

/** An item's GetPersistData: its components' records as its spec allows, and the `extra` records its prefab's OnSave writes. */
function itemRecord(extra: readonly (keyof EntityPersistData)[] = []): PrefabComponentParser {
  return (value, path, context) => context.item(value, path, context.prefab, extra);
}

/** daywalker_pillar.lua: the savestate workable, and the prisoner links the unported Daywalker would resolve. */
const daywalkerPillar: PrefabComponentParser = (value, path) => {
  const { workable, entitytracker } = object(value, path, ['workable', 'entitytracker']);
  const result: ReturnType<PrefabComponentParser> = {};
  if (workable !== undefined) {
    const p = `${path}.workable`,
      saved = object(workable, p, ['maxwork', 'workleft']);
    if (saved.maxwork !== undefined && saved.maxwork !== -1) {
      fail(`${p}.maxwork`, 'expected -1');
    }
    result.workable = {
      workleft: integer(saved.workleft, `${p}.workleft`, 0, 10),
      ...(saved.maxwork === undefined ? {} : { maxwork: saved.maxwork }),
    };
  }
  if (entitytracker !== undefined) {
    // The Daywalker is not ported: validate the saved links and drop them.
    const p = `${path}.entitytracker`,
      saved = object(entitytracker, p, ['entities']);
    for (const [index, entry] of array(saved.entities, `${p}.entities`, 8).entries()) {
      const link = object(entry, `${p}.entities[${index}]`, ['name', 'GUID']);
      string(link.name, `${p}.entities[${index}].name`);
      if (typeof link.GUID !== 'number' && typeof link.GUID !== 'string') {
        fail(`${p}.entities[${index}].GUID`, 'expected a GUID');
      }
    }
  }
  return result;
};
/** chester_eyebone.lua OnSave: the eyebone state and the remaining Chester respawn. */
const eyebone: PrefabComponentParser = (value, path, context) => {
  const components = context.item(value, path, context.prefab, ['EyeboneState', 'respawntimeremaining']);
  const state = field(value, 'EyeboneState');
  if (state !== undefined) {
    components.EyeboneState = choice(state, `${path}.EyeboneState`, ['NORMAL', 'SNOW', 'SHADOW'] as const);
  }
  const remaining = field(value, 'respawntimeremaining');
  if (remaining !== undefined) {
    components.respawntimeremaining = number(remaining, `${path}.respawntimeremaining`, 0);
  }
  return components;
};
// trap.lua saves the caught prefab(s), a reference to the bait entity and the remaining foodspoil timer.
const trapTimer = componentParser({ keys: ['timer'], timers: { foodspoil: Infinity } });
const trap: PrefabComponentParser = (value, path, context) => {
  const components = context.item(value, path, context.prefab, ['trap', 'timer']);
  const saved = field(value, 'trap');
  const timer = field(value, 'timer');
  if (timer !== undefined) {
    components.timer = trapTimer({ timer }, path, context).timer;
  }
  if (saved !== undefined) {
    const p = `${path}.trap`;
    const data = object(saved, p, [
      'sprung',
      'isset',
      'bait',
      'loot',
      'souls',
      'starvedsouls',
      'starvedloot',
      'lootdata',
    ]);
    const result: NonNullable<EntityPersistData['trap']> = {};
    for (const key of ['sprung', 'isset'] as const) {
      if (data[key] !== undefined) {
        if (data[key] !== true) {
          fail(`${p}.${key}`, 'expected true');
        }
        result[key] = true;
      }
    }
    for (const key of ['loot', 'starvedloot'] as const) {
      const names = data[key];
      if (names !== undefined) {
        const q = `${p}.${key}`;
        result[key] =
          typeof names === 'string' ? string(names, q) : array(names, q).map((name, i) => string(name, `${q}[${i}]`));
      }
    }
    for (const key of ['souls', 'starvedsouls'] as const) {
      if (data[key] !== undefined) {
        result[key] = integer(data[key], `${p}.${key}`, 0);
      }
    }
    if (data.bait !== undefined) {
      result.bait = string(data.bait, `${p}.bait`);
    }
    if (data.lootdata !== undefined) {
      const q = `${p}.lootdata`;
      const { beardlingtime } = object(data.lootdata, q, ['beardlingtime']);
      result.lootdata =
        beardlingtime === undefined ? {} : { beardlingtime: number(beardlingtime, `${q}.beardlingtime`, 0) };
    }
    components.trap = result;
  }
  return components;
};

/** One declaration supplies saved IDs, debug aliases and component schemas to both consumers. */
/** stagehand.lua's workable uses the default savestate=false. Lunar hail is its only persistent component. */
const parseStagehandComponents: PrefabComponentParser = (value, path) => {
  const { lunarhailbuildup } = object(value, path, ['lunarhailbuildup']);
  if (lunarhailbuildup === undefined) {
    return {};
  }
  const p = `${path}.lunarhailbuildup`;
  const { workleft, buildupcurrent } = object(lunarhailbuildup, p, ['workleft', 'buildupcurrent']);
  return {
    lunarhailbuildup: {
      ...(workleft === undefined
        ? {}
        : { workleft: number(workleft, `${p}.workleft`, 0, STAGEHAND_CONFIG.lunarHail.totalWork) }),
      ...(buildupcurrent === undefined ? {} : { buildupcurrent: number(buildupcurrent, `${p}.buildupcurrent`, 0, 1) }),
    },
  };
};

const moonAltarHail = componentParser({
  keys: ['lunarhailbuildup'],
  lunarHailWork: LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_MEDIUM,
});

const moonAltar: PrefabComponentParser = (value, path, context) => {
  const {
    moonAltar: saved,
    lunarhailbuildup,
    workable,
  } = object(value, path, ['moonAltar', 'lunarhailbuildup', 'workable']);
  const components = moonAltarHail(lunarhailbuildup === undefined ? {} : { lunarhailbuildup }, path, context);
  const { maxWork } = MOON_ALTAR_CONFIG.workable;
  if (workable !== undefined) {
    const p = `${path}.workable`;
    const work = object(workable, p, ['maxwork', 'workleft']);
    components.workable = {
      maxwork: number(work.maxwork, `${p}.maxwork`, maxWork, maxWork),
      workleft: number(work.workleft, `${p}.workleft`, 0, maxWork),
    };
  }
  if (saved !== undefined) {
    const p = `${path}.moonAltar`;
    const { stage, force_on } = object(saved, p, ['stage', 'force_on']);
    if (force_on !== undefined && typeof force_on !== 'boolean') {
      fail(`${p}.force_on`, 'expected boolean');
    }
    components.moonAltar = {
      ...(stage === undefined
        ? {}
        : { stage: integer(stage, `${p}.stage`, MOON_ALTAR_CONFIG.initialStage, MOON_ALTAR_CONFIG.stages.length) }),
      ...(force_on === undefined ? {} : { force_on }),
    };
  }
  return components;
};

const parseLivingTreeComponents: PrefabComponentParser = (value, path) => {
  const { livingtree, lunarhailbuildup } = object(value, path, ['livingtree', 'lunarhailbuildup']);
  const components: EntityPersistData = {};
  if (livingtree !== undefined) {
    const p = `${path}.livingtree`;
    const { stump, burnt } = object(livingtree, p, ['stump', 'burnt']);
    if ((stump !== undefined && stump !== true) || (burnt !== undefined && burnt !== true)) {
      fail(p, 'expected true stump and burnt flags');
    }
    components.livingtree = { ...(stump ? { stump: true } : {}), ...(burnt ? { burnt: true } : {}) };
  }
  if (lunarhailbuildup !== undefined) {
    const p = `${path}.lunarhailbuildup`;
    const { workleft, buildupcurrent } = object(lunarhailbuildup, p, ['workleft', 'buildupcurrent']);
    components.lunarhailbuildup = {
      ...(workleft === undefined
        ? {}
        : { workleft: number(workleft, `${p}.workleft`, 0, LIVINGTREE_CONFIG.lunarHail.work) }),
      ...(buildupcurrent === undefined ? {} : { buildupcurrent: number(buildupcurrent, `${p}.buildupcurrent`, 0, 1) }),
    };
  }
  return components;
};

const WORLD_PREFAB_DEFINITIONS = {
  farmPlow: describePrefabs(farmRegistration.families.farmPlow, componentParser({ keys: ['farmPlow'] })),
  plantedSeeds: describePrefabs(farmRegistration.families.plantedSeeds, empty),
  farmDecor: describePrefabs(farmRegistration.families.farmDecor, {
    farm_soil: farmSoil,
    farm_soil_debris: farmDebris,
  }),
  moonTrees: describePrefabs(
    moonTreeRegistration.families.moonTrees,
    componentParser({ keys: ['moonTree', 'growable', 'moonTreeTimer'] }),
    [definitions.moonTree.archive, 'tree_petal_fx.zip', 'baby_moon_tree.zip', 'snow.zip'],
  ),
  moonTreeSaplings: describePrefabs(
    moonTreeRegistration.families.moonTreeSaplings,
    componentParser({ keys: ['saplingTimer'] }),
    ['baby_moon_tree.zip'],
  ),
  deciduousTrees: describePrefabs(
    deciduousRegistration.families.deciduousTrees,
    componentParser({ keys: ['deciduoustree', 'growable', 'deciduousTimer'] }),
    [
      { animation: 'tree_leaf_trunk_build.zip', build: 'tree_leaf_trunk_build.zip' },
      ...['short', 'normal', 'tall'].map(stage => ({
        animation: `tree_leaf_${stage}.zip`,
        build: 'tree_leaf_trunk_build.zip',
      })),
      ...['green', 'red', 'orange', 'yellow'].flatMap(color => [
        `tree_leaf_${color}_build.zip`,
        `tree_leaf_fx_${color}.zip`,
      ]),
      'snow.zip',
    ],
  ),
  livingtree: describePrefabs(
    livingTreeRegistration.families.livingtree,
    parseLivingTreeComponents,
    LIVINGTREE_ART.buildArchives.map(build => ({ animation: LIVINGTREE_ART.animationArchive, build })),
  ),
  evergreens: describePrefabs(
    evergreenRegistration.families.evergreens,
    componentParser({
      keys: ['evergreen', 'growable', 'evergreenTimer', 'lunarhailbuildup'],
      growthStages: 4,
      lunarHailWork: LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_LARGE,
    }),
    evergreenArchives,
  ),
  pigKings: describePrefabs(pigKingRegistration.families.pigKings, empty, [definitions.pigKing.archive]),
  // bernie_active.lua / bernie_big.lua: the reanimated forms the item becomes near a crazy player.
  bernies: describePrefabs(
    bernieRegistration.families.bernies,
    componentParser({ keys: ['health'] }),
    [
      { animation: 'bernie.zip', build: 'bernie_build.zip' },
      { animation: 'bernie_big.zip', build: 'bernie_build.zip' },
    ],
    bernieFormSkins,
  ),
  glommerStatues: describePrefabs(
    statueGlommerRegistration.families.glommerStatues,
    (value, path) => {
      const data = object(value, path, ['statueglommer', 'pickable', 'workable']);
      const components: EntityPersistData = {};
      if (data.statueglommer !== undefined) {
        const state = object(data.statueglommer, `${path}.statueglommer`, ['worked', 'spawned']);
        for (const key of ['worked', 'spawned'] as const) {
          if (state[key] !== undefined && state[key] !== true) {
            fail(`${path}.statueglommer.${key}`, 'expected true');
          }
        }
        components.statueglommer = {
          ...(state.worked ? { worked: true } : {}),
          ...(state.spawned ? { spawned: true } : {}),
        };
      }
      if (data.pickable !== undefined) {
        const state = object(data.pickable, `${path}.pickable`, ['picked', 'caninteractwith']);
        if (state.picked !== undefined && state.picked !== true) {
          fail(`${path}.pickable.picked`, 'expected true');
        }
        if (state.caninteractwith !== undefined && state.caninteractwith !== true) {
          fail(`${path}.pickable.caninteractwith`, 'expected true');
        }
        components.pickable = {
          ...(state.picked ? { picked: true } : {}),
          ...(state.caninteractwith ? { caninteractwith: true } : {}),
        };
      }
      if (data.workable !== undefined) {
        const state = object(data.workable, `${path}.workable`, ['maxwork', 'workleft']);
        if (state.maxwork !== -1) {
          fail(`${path}.workable.maxwork`, 'expected -1');
        }
        components.workable = {
          maxwork: -1,
          workleft: number(state.workleft, `${path}.workable.workleft`, 0, STATUEGLOMMER_WORK),
        };
      }
      return components;
    },
    ['glommer_statue.zip', 'glommer_swap_flower.zip'],
  ),
  atriumFences: describePrefabs(
    atriumFenceRegistration.families.atriumFences,
    (value, path) => {
      const { fenceid } = object(value, path, ['fenceid']);
      return fenceid === undefined
        ? {}
        : { fenceid: integer(fenceid, `${path}.fenceid`, ATRIUM_FENCE_SHAPE_ID.min, ATRIUM_FENCE_SHAPE_ID.max) };
    },
    [ATRIUM_FENCE_ARCHIVE],
  ),
  atriumGates: describePrefabs(
    atriumGateRegistration.families.atriumGates,
    (value, path) => {
      const data = object(value, path, [
        'atriumGate',
        'pickable',
        'charliecutscene',
        'worldsettingstimer',
        'entitytracker',
      ]);
      const components: EntityPersistData = {};
      const flags = (value: unknown, field: string, keys: readonly string[]) => {
        const record = object(value, field, keys);
        for (const [key, flag] of Object.entries(record)) {
          if (flag !== true) {
            fail(`${field}.${key}`, 'expected true');
          }
        }
        return record;
      };
      if (data.atriumGate !== undefined) {
        components.atriumGate = flags(data.atriumGate, `${path}.atriumGate`, [
          'vault_key_socketed',
          'can_spawn_charlie_hand_keystone',
          'launch_key',
        ]) as typeof components.atriumGate;
      }
      if (data.pickable !== undefined) {
        components.pickable = flags(data.pickable, `${path}.pickable`, [
          'picked',
          'paused',
          'caninteractwith',
        ]) as typeof components.pickable;
      }
      if (data.charliecutscene !== undefined) {
        components.charliecutscene = flags(data.charliecutscene, `${path}.charliecutscene`, [
          'running',
          'gatefixed',
        ]) as typeof components.charliecutscene;
      }
      if (data.worldsettingstimer !== undefined) {
        const timer = object(data.worldsettingstimer, `${path}.worldsettingstimer`, ['timers']);
        const entries = object(timer.timers, `${path}.worldsettingstimer.timers`, ATRIUM_GATE_TIMER_NAMES);
        const timers: NonNullable<typeof components.worldsettingstimer>['timers'] = {};
        for (const name of ATRIUM_GATE_TIMER_NAMES) {
          if (entries[name] !== undefined) {
            const field = `${path}.worldsettingstimer.timers.${name}`;
            const item = object(entries[name], field, ['timeleft', 'paused', 'blocklongupdate', 'initial_time']);
            if (
              typeof item.paused !== 'boolean' ||
              (item.blocklongupdate !== undefined && typeof item.blocklongupdate !== 'boolean')
            ) {
              fail(field, 'expected boolean timer flags');
            }
            timers[name] = {
              timeleft: number(item.timeleft, `${field}.timeleft`, 0, 1),
              paused: item.paused,
              ...(item.blocklongupdate === undefined ? {} : { blocklongupdate: item.blocklongupdate }),
              ...(item.initial_time === undefined
                ? {}
                : { initial_time: number(item.initial_time, `${field}.initial_time`, 0, 9600) }),
            };
          }
        }
        components.worldsettingstimer = { timers };
      }
      if (data.entitytracker !== undefined) {
        const tracker = object(data.entitytracker, `${path}.entitytracker`, ['entities']);
        if (!Array.isArray(tracker.entities)) {
          fail(`${path}.entitytracker.entities`, 'expected array');
        }
        components.entitytracker = {
          entities: tracker.entities.map((entry: unknown, index: number) => {
            const field = `${path}.entitytracker.entities.${index}`,
              item = object(entry, field, ['name', 'GUID']);
            if (item.name !== 'stalker' && item.name !== 'charlie_hand') {
              fail(`${field}.name`, 'unsupported target');
            }
            return {
              name: item.name,
              GUID:
                typeof item.GUID === 'string'
                  ? string(item.GUID, `${field}.GUID`)
                  : integer(item.GUID, `${field}.GUID`),
            };
          }),
        };
      }
      return components;
    },
    ['atrium_gate.zip', 'atrium_gate_build.zip', 'atrium_floor.zip', 'atrium_gate_overload_fx.zip'],
  ),
  ruinsStatueMages: describePrefabs(ruinsStatueRegistration.families.ruinsStatueMages, ruinsStatueGem, [
    'statue_ruins.zip',
    'statue_ruins_gem.zip',
  ]),
  ruinsStatueHeads: describePrefabs(ruinsStatueRegistration.families.ruinsStatueHeads, ruinsStatueGem, [
    'statue_ruins_small.zip',
    'statue_ruins_small_gem.zip',
  ]),
  // statueruins.lua nogem(): onsave writes gem = nil.
  ruinsStatueMagesNoGem: describePrefabs(ruinsStatueRegistration.families.ruinsStatueMagesNoGem, empty, [
    'statue_ruins.zip',
  ]),
  ruinsStatueHeadsNoGem: describePrefabs(ruinsStatueRegistration.families.ruinsStatueHeadsNoGem, empty, [
    'statue_ruins_small.zip',
  ]),
  ruinsRelics: describePrefabs(
    ruinsRelicRegistration.families.ruinsRelics,
    mapPrefabs(RUINS_RELIC_IDS, ruinsRelicParser),
    id => [`ruins_${relicName(id)}.zip`],
    id => Object.keys(relicSkins(id) ?? {}),
  ),
  nightmareLights: describePrefabs(
    nightmareLightRegistration.families.nightmareLights,
    nightmareLight,
    NIGHTMARELIGHT_ARCHIVES,
  ),
  fissures: describePrefabs(fissureRegistration.families.fissures, fissure, FISSURE_ARCHIVES),
  // atrium_statue.lua has no OnSave data.
  atriumStatues: describePrefabs(atriumStatueRegistration.families.atriumStatues, empty, ['atrium_statue.zip']),
  atriumOvergrowths: describePrefabs(
    atriumOvergrowthRegistration.families.atriumOvergrowths,
    atriumOvergrowth,
    ATRIUM_OVERGROWTH_ARCHIVES,
  ),
  fossilStalkers: describePrefabs(fossilStalkerRegistration.families.fossilStalkers, fossilStalker, [
    FOSSIL_STALKER_CONFIG.archive,
  ]),
  atriumRubbles: describePrefabs(atriumRubbleRegistration.families.atriumRubbles, atriumRubble, ATRIUM_RUBBLE_ARCHIVES),
  statueMarbles: describePrefabs(statueMarbleRegistration.families.statueMarbles, statueMarble, [
    STATUE_MARBLE_CONFIG.archive,
    ...STATUE_MARBLE_CONFIG.typeIds.map(typeid => STATUE_MARBLE_CONFIG.typeBuilds[typeid]),
  ]),
  statueMaxwells: describePrefabs(statueMaxwellRegistration.families.statueMaxwells, statueMaxwell, [
    STATUEMAXWELL_CONFIG.archive,
    STATUEMAXWELL_CONFIG.build,
    STATUEMAXWELL_CONFIG.vineBuild,
  ]),
  sculptures: describePrefabs(sculptureRegistration.families.sculptures, sculpture, [
    SCULPTURE_KNIGHTBODY_CONFIG.archive,
  ]),
  chessJunk: describePrefabs(
    chessJunkRegistration.families.chessJunk,
    (value, path) => {
      const data = object(value, path, ['chessJunk']);
      if (data.chessJunk === undefined) {
        return {};
      }
      const state = object(data.chessJunk, `${path}.chessJunk`, ['repaired', 'repairerid', 'repairerchar']);
      if (state.repaired !== true) {
        fail(`${path}.chessJunk.repaired`, 'expected true');
      }
      for (const field of ['repairerid', 'repairerchar'] as const) {
        if (state[field] !== undefined && typeof state[field] !== 'string') {
          fail(`${path}.chessJunk.${field}`, 'expected string');
        }
      }
      return {
        chessJunk: {
          repaired: true,
          ...(state.repairerid === undefined ? {} : { repairerid: state.repairerid as string }),
          ...(state.repairerchar === undefined ? {} : { repairerchar: state.repairerchar as string }),
        },
      };
    },
    ['chessmonster_ruins.zip'],
  ),
  // chesspieces.lua onsave writes materialid and submersible:OnSave its flag; this prefab is only ever marble.
  chesspieces: describePrefabs(
    chesspieceRegistration.families.chesspieces,
    (value, path) => {
      const data = object(value, path, ['chesspiece', 'submersible']);
      const components: EntityPersistData = {};
      if (data.chesspiece !== undefined) {
        if (
          object(data.chesspiece, `${path}.chesspiece`, ['materialid']).materialid !== CHESSPIECE_MARBLE_MATERIAL_ID
        ) {
          fail(`${path}.chesspiece.materialid`, 'expected marble');
        }
        components.chesspiece = { materialid: CHESSPIECE_MARBLE_MATERIAL_ID };
      }
      if (data.submersible !== undefined) {
        const flag = object(data.submersible, `${path}.submersible`, ['force_no_repositioning']).force_no_repositioning;
        if (typeof flag !== 'boolean') {
          fail(`${path}.submersible.force_no_repositioning`, 'expected boolean');
        }
        components.submersible = { force_no_repositioning: flag };
      }
      return components;
    },
    [{ animation: 'chesspiece.zip', build: 'swap_chesspiece_malbatross_marble.zip' }],
  ),
  // archive_centipede.lua huskfn has no OnSave; health:OnSave writes the current health.
  archiveCentipedeHusks: describePrefabs(
    archiveCentipedeHuskRegistration.families.archiveCentipedeHusks,
    componentParser({ keys: ['health'] }),
    [{ animation: 'archive_centipede.zip', build: 'archive_centipede_build.zip' }],
  ),
  buildings: describePrefabs(
    BUILDING_PREFAB_IDS,
    perPrefab(BUILDING_PREFAB_IDS.prefabIds, catalogBuilding(false), {
      ...mapPrefabs(BURNABLE_CATALOG_BUILDINGS, () => catalogBuilding(true)),
      [COOK_POT_ID]: cookPot,
      [SCULPTING_TABLE_ID]: sculptingTable,
      [BIRDCAGE_ID]: birdcage,
      [TENT_ID]: tent,
      [MOONBASE_ID]: moonbase,
      [WOOD_CHAIR_ID]: woodChair,
      [SEWING_MANNEQUIN_ID]: sewingMannequin,
      [PUNCHINGBAG_ID]: punchingBag,
      // rabbithouse.lua OnSave writes only burnt (as building.burnt). spawner.lua's child (bunnyman) is not ported, so a
      // project record never carries spawner state.
      [RABBITHOUSE_ID]: burntBuilding,
      [LIGHTNING_ROD_ID]: lightningRod,
      [FIRE_PIT_ID]: firepit,
      [NIGHT_LIGHT_ID]: nightlight,
      [MAGICIAN_CHEST_ID]: componentParser({
        keys: ['building', 'lunarhailbuildup'],
        burntStructure: true,
        lunarHailWork: LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_MEDIUM,
      }),
      [FENCE_ID]: fence,
    }),
    (prefab, records) =>
      prefab === FENCE_ID
        ? [
            { animation: 'fence.zip', build: 'fence.zip' },
            { animation: 'fence_thin.zip', build: 'fence.zip' },
          ]
        : buildingArchives(prefab, records),
    buildingSkins,
  ),
  flowers: describePrefabs(flowerRegistration.families.flowers, componentParser({ keys: ['flower'] }), ['flowers.zip']),
  staffLights: describePrefabs(staffLightRegistration.families.staffLights, componentParser({ keys: ['timer'] })),
  bulbPlants: describePrefabs(
    bulbPlantRegistration.families.bulbPlants,
    { flower_cave: bulbSingle, flower_cave_double: bulbDouble, flower_cave_triple: bulbTriple },
    BULB_PLANT_VARIANTS.map(variant => `bulb_plant_${variant}.zip`),
  ),
  lightflierFlowers: describePrefabs(
    lightflierFlowerRegistration.families.lightflierFlowers,
    componentParser({ keys: ['lightflierFlower'] }),
    ['bulb_plant_single.zip', 'bulb_plant_springy.zip', 'lightflier.zip'],
  ),
  molehills: describePrefabs(
    molehillRegistration.families.molehills,
    componentParser({ keys: ['inventory', 'spawner'], inventorySlots: 50 }),
  ),
  chesters: describePrefabs(
    chesterRegistration.families.chesters,
    {
      [CHESTER_ID]: componentParser({
        keys: ['ChesterState', 'health', 'knownlocations', 'container'],
        containerSlots: {
          NORMAL: CHESTER_CONFIG.containers.normalSlots,
          SNOW: CHESTER_CONFIG.containers.normalSlots,
          SHADOW: CHESTER_CONFIG.containers.shadowSlots,
        },
        componentHealth: true,
      }),
      [SHADOW_CONTAINER_ID]: componentParser({
        keys: ['container'],
        containerSlots: CHESTER_CONFIG.containers.shadowSlots,
      }),
    },
    (prefab, records) =>
      prefab === CHESTER_ID
        ? records.flatMap(record => {
            const build = CHESTER_CONFIG.variants[record.components?.ChesterState ?? 'NORMAL'].build;
            const skin = record.skinname && CHESTER_CONFIG.skins[record.skinname as keyof typeof CHESTER_CONFIG.skins];
            return [
              { animation: CHESTER_CONFIG.archive, build },
              ...(skin ? [{ animation: CHESTER_CONFIG.archive, build: skin }] : []),
            ];
          })
        : [],
    prefab => (prefab === CHESTER_ID ? CHESTER_SKINS : []),
  ),
  hutches: describePrefabs(
    hutchRegistration.families.hutches,
    componentParser({
      keys: ['amorphous', 'container', 'health', 'knownlocations'],
      containerSlots: 9,
      componentHealth: true,
    }),
    (_prefab, records) =>
      records.flatMap(record => {
        const form = record.components?.amorphous?.form;
        const build =
          form === 'FUGU' || form === 'MUSIC' ? HUTCH_CONFIG.forms[form].build : HUTCH_CONFIG.forms.NORMAL.build;
        const skin = record.skinname && HUTCH_CONFIG.skins[record.skinname as keyof typeof HUTCH_CONFIG.skins];
        return [
          { animation: HUTCH_CONFIG.archive, build },
          ...(skin ? [{ animation: HUTCH_CONFIG.archive, build: skin }] : []),
        ];
      }),
    () => HUTCH_SKINS,
  ),
  beefalos: describePrefabs(
    beefaloRegistration.families.beefalos,
    componentParser({
      keys: ['health', 'knownlocations', 'periodicspawner', 'beard', 'beefalo'],
      componentHealth: true,
    }),
  ),
  stagehand: describePrefabs(
    stagehandRegistration.families.stagehand,
    parseStagehandComponents,
    STAGEHAND_ART.buildArchives.map(build => ({ animation: STAGEHAND_ART.animationArchive, build })),
    buildingSkins,
  ),
  lightningGoats: describePrefabs(
    lightningGoatRegistration.families.lightningGoats,
    componentParser({ keys: ['health', 'knownlocations', 'lightninggoat'], componentHealth: true }),
  ),
  herds: describePrefabs(herdRegistration.families.herds, componentParser({ keys: ['herd'] })),
  pigmen: describePrefabs(
    pigmanRegistration.families.pigmen,
    componentParser({
      keys: [
        'build',
        'health',
        'inventory',
        'named',
        'knownlocations',
        'eater',
        '_pigtokeninitialized',
        'werebeast',
        '_frankeninitialized',
        'franken',
      ],
      builds: PIGMAN_CONFIG.builds,
      componentHealth: true,
      inventorySlots: 15,
      headEquipment: true,
    }),
    [...PIGMAN_CONFIG.buildArchives, PIGMAN_CONFIG.wereArchive].map(build => ({
      animation: PIGMAN_CONFIG.animations[0],
      build,
    })),
  ),
  monkeys: describePrefabs(
    monkeyRegistration.families.monkeys,
    componentParser({
      keys: ['health', 'timer', 'knownlocations', 'inventory', 'eater', 'nightmare', 'periodicspawner'],
      componentHealth: true,
      inventorySlots: 15,
      headEquipment: true,
      timers: { forcenightmare: Number.MAX_SAFE_INTEGER },
      periodicMax: MONKEY_CONFIG.spawn.times[0] + MONKEY_CONFIG.spawn.times[1],
    }),
    MONKEY_CONFIG.archives.map(build => ({ animation: MONKEY_CONFIG.archives[0], build })),
  ),
  grassGekkos: describePrefabs(
    grassGekkoRegistration.families.grassGekkos,
    componentParser({
      keys: ['health', 'knownlocations', 'timer'],
      componentHealth: true,
      timers: { growTail: GRASSGEKKO_CONFIG.tailRegrowTime },
    }),
    [{ animation: GRASSGEKKO_ART.animationArchive, build: GRASSGEKKO_ART.buildArchives[0] }],
  ),
  // mandrake_active.lua has no OnSave of its own: its health is the saved component.
  mandrakes: describePrefabs(
    mandrakeActiveRegistration.families.mandrakes,
    componentParser({ keys: ['health'], componentHealth: true }),
    [{ animation: MANDRAKE_ACTIVE_ART.animationArchive, build: MANDRAKE_ACTIVE_ART.buildArchives[0] }],
  ),
  // fruitdragon.lua: health, its panic and fire cooldown timers, the tracked home heater, and OnSave's _is_ripe.
  fruitDragons: describePrefabs(
    fruitDragonRegistration.families.fruitDragons,
    (value, path, context) => {
      const { _is_ripe, entitytracker, ...rest } = object(value, path, [
        'health',
        'timer',
        'entitytracker',
        '_is_ripe',
      ]);
      const components = componentParser({
        keys: ['health', 'timer'],
        componentHealth: true,
        timers: {
          panicing: FRUITDRAGON_CONFIG.tuning.CHALLENGE_LOST_PANIC_TIME,
          fire_cd: FRUITDRAGON_CONFIG.tuning.FIREATTACK_COOLDOWN,
        },
      })(rest, path, context);
      if (_is_ripe !== undefined) {
        if (typeof _is_ripe !== 'boolean') {
          fail(`${path}._is_ripe`, 'expected a boolean');
        }
        components._is_ripe = _is_ripe;
      }
      if (entitytracker !== undefined) {
        const entities = array(
          object(entitytracker, `${path}.entitytracker`, ['entities']).entities,
          `${path}.entitytracker.entities`,
        );
        components.entitytracker = {
          entities: entities.map((entry, index) => {
            const field = `${path}.entitytracker.entities.${index}`,
              item = object(entry, field, ['name', 'GUID']);
            if (item.name !== 'home') {
              fail(`${field}.name`, 'unsupported target');
            }
            return {
              name: item.name,
              GUID:
                typeof item.GUID === 'string'
                  ? string(item.GUID, `${field}.GUID`)
                  : integer(item.GUID, `${field}.GUID`),
            };
          }),
        };
      }
      return components;
    },
    FRUITDRAGON_ART.buildArchives
      .filter(build => build !== 'frozen.zip')
      .map(build => ({ animation: FRUITDRAGON_ART.animationArchive, build })),
  ),
  // nightmarecreature.lua: they persist, with health and the home knownlocations remembers; the light owns them by id.
  nightmareCreatures: describePrefabs(
    nightmareCreatureRegistration.families.nightmareCreatures,
    componentParser({ keys: ['health', 'knownlocations'], componentHealth: true }),
    Object.values(NIGHTMARECREATURE_ART).map(art => art.animationArchive),
  ),
  // shadowcreature.lua: inst.persists = false, so c_spawn makes them and no save holds them.
  shadowCreatures: describePrefabs(
    shadowCreatureRegistration.families.shadowCreatures,
    empty,
    Object.values(SHADOWCREATURE_ART).map(art => art.animationArchive),
  ),
  stalagmites: describePrefabs(stalagmiteRegistration.families.stalagmites, empty, id => [`${stalagmiteBank(id)}.zip`]),
  rocks: describePrefabs(rockRegistration.families.rocks, empty, mapPrefabs(ROCK_PREFABS, rockArchives)),
  // rock_petrified_tree saves its size and lunar hail; the size selects the drawn build.
  petrifiedTrees: describePrefabs(
    petrifiedTreeRegistration.families.petrifiedTrees,
    petrifiedTree,
    (_prefab, records) => petrifiedTreeArchives(records),
  ),
  caveinBoulders: describePrefabs(caveinBoulderRegistration.families.caveinBoulders, caveinBoulder, [
    { animation: 'cavein_boulder.zip', build: 'swap_cavein_boulder.zip' },
  ]),
  moonrockSeeds: describePrefabs(moonrockseedRegistration.families.moonrockSeeds, empty, [
    { animation: 'moonrock_seed.zip', build: 'moonrock_seed.zip' },
  ]),
  moonglassRocks: describePrefabs(
    moonglassRockRegistration.families.moonglassRocks,
    componentParser({ keys: ['rock_type'] }),
    (_prefab, records) => moonglassRockArchives(records),
  ),
  caveHoles: describePrefabs(
    caveHoleRegistration.families.caveHoles,
    (value, path, prefab) => {
      const data = object(value, path, ['allowspawn', 'objectspawner']);
      const components = componentParser({ keys: ['allowspawn'] })(
        data.allowspawn === undefined ? {} : { allowspawn: data.allowspawn },
        path,
        prefab,
      );
      if (data.objectspawner !== undefined) {
        const p = `${path}.objectspawner`;
        const saved = object(data.objectspawner, p, ['objects']);
        components.objectspawner = {
          objects: array(saved.objects, `${p}.objects`).map((id, index) => {
            const field = `${p}.objects.${index}`;
            return typeof id === 'string' ? string(id, field) : integer(id, field);
          }),
        };
      }
      return components;
    },
    ['cave_hole.zip'],
  ),
  pillarRuins: describePrefabs(pillarRegistration.families.pillarRuins, empty, ['pillar_ruins.zip']),
  cavePillars: describePrefabs(pillarRegistration.families.cavePillars, empty, prefab => [`${prefab}.zip`]),
  atriumPillars: describePrefabs(atriumPillarRegistration.families.atriumPillars, empty, ['pillar_atrium.zip']),
  // moon_fissure_fx is persists = false: c_spawn creates it, and no save holds it.
  moonFissures: describePrefabs(moonFissureRegistration.families.moonFissures, empty, [
    'moon_fissure.zip',
    'moon_fissure_fx.zip',
  ]),
  moonAltars: describePrefabs(moonAltarRegistration.families.moonAltars, moonAltar, [
    ...MOON_ALTAR_CONFIG.archives,
    'snow.zip',
  ]),
  watertreePillars: describePrefabs(
    watertreePillarRegistration.families.watertreePillars,
    watertreePillar,
    WATERTREE_PILLAR_ARCHIVES,
  ),
  oceanTrees: describePrefabs(oceanTreeRegistration.families.oceanTrees, oceanTree, [
    ...OCEANTREE_ARCHIVES,
    'snow.zip',
  ]),
  // The ripples, roots and leaves are persists = false: c_spawn creates them, and no save holds them.
  oceanTreePillars: describePrefabs(
    oceanTreePillarRegistration.families.oceanTreePillars,
    oceanTreePillar,
    OCEANTREE_PILLAR_ARCHIVES,
  ),
  bullkelpPlants: describePrefabs(
    bullkelpPlantRegistration.families.bullkelpPlants,
    componentParser({ keys: ['pickable'], regrowTime: BULLKELP_PLANT_REGROW_TIME, savesPickableInteraction: true }),
    BULLKELP_PLANT_ARCHIVES,
  ),
  // oceanvine.lua has no OnSave of its own; pickable's record is its whole save.
  oceanVines: describePrefabs(
    oceanVineRegistration.families.oceanVines,
    componentParser({ keys: ['pickable'], regrowTime: OCEANVINE_REGROW_TIME }),
    ['oceanvine.zip'],
  ),
  oceanVineDecos: describePrefabs(oceanVineDecoRegistration.families.oceanVineDecos, oceanVineDeco, [
    'waterforest_vines.zip',
  ]),
  archivePillars: describePrefabs(
    archivePillarRegistration.families.archivePillars,
    archivePillar,
    ARCHIVE_PILLAR_ARCHIVES,
  ),
  vaultPillars: describePrefabs(vaultPillarRegistration.families.vaultPillars, vaultPillar, ['pillar_vault_deep.zip']),
  monkeyPillars: describePrefabs(monkeyPillarRegistration.families.monkeyPillars, monkeyPillar, [
    'pillar_monkey.zip',
    'snow.zip',
  ]),
  tentaclePillars: describePrefabs(tentaclePillarRegistration.families.tentaclePillars, tentaclePillar, [
    'tentacle_pillar.zip',
  ]),
  tentacles: describePrefabs(
    tentacleRegistration.families.tentacles,
    componentParser({ keys: ['health'], componentHealth: true }),
    [TENTACLE_ANIMATION_ARCHIVE],
  ),
  catcoonDens: describePrefabs(catcoondenRegistration.families.catcoonDens, catcoonden, [CATCOONDEN_ARCHIVE]),
  caveEntrances: describePrefabs(caveEntranceRegistration.families.caveEntrances, worldMigrator, ['cave_entrance.zip']),
  mushroomPlants: describePrefabs(
    mushroomPlantRegistration.families.mushroomPlants,
    componentParser({ keys: ['pickable', 'mushroom'] }),
    ['mushrooms.zip', 'fire.zip'],
  ),
  mushtrees: describePrefabs(
    mushtreeRegistration.families.mushtrees,
    componentParser({
      keys: ['mushtree', 'growable'],
      growthStages: MUSHTREE_GROWTH_STAGES,
      growthTime: Math.max(...MUSHTREE_GROWTH_TIME.map(({ base, random }) => base + random)),
    }),
    [
      'mushroom_tree_tall.zip',
      'mushroom_tree_tall_bloom.zip',
      'mutatedmushroom_tree_build.zip',
      'mushroom_tree_med.zip',
      'mushroom_tree_med_bloom.zip',
      'fire.zip',
    ],
  ),
  caveExits: describePrefabs(caveExitRegistration.families.caveExits, worldMigrator, ['cave_exit.zip']),
  grottoPools: describePrefabs(
    grottoPoolRegistration.families.grottoPools,
    componentParser({ keys: ['grottoPool', 'grottoGlass'], grottoChildren: 5 }),
    ['moonglasspool_tile.zip', 'moonglass_bigwaterfall.zip', 'moonglass_bigwaterfall_steam.zip', 'moon_tea_fx.zip'],
  ),
  archiveProps: describePrefabs(
    archivePropsRegistration.families.archiveProps,
    perPrefab(ARCHIVE_PROP_IDS, empty, {
      [ARCHIVE_MOON_STATUE_ID]: archiveStatue,
      [ARCHIVE_RUNE_STATUE_ID]: archiveRune,
    }),
    perPrefab(ARCHIVE_PROP_IDS, [], {
      [ARCHIVE_MOON_STATUE_ID]: [
        { animation: 'archive_moon_statue.zip', build: 'archive_moon_statue.zip' },
        'structure_collapse_fx.zip',
      ],
      [ARCHIVE_RUNE_STATUE_ID]: ['archive_runes.zip'],
      [ARCHIVE_PORTAL_ID]: ['archive_portal.zip', 'archive_portal_base.zip'],
      [ARCHIVE_SWITCH_BASE_ID]: ['archive_switch_ground.zip'],
    }),
  ),
  // skeleton.lua: each prefab's animnum range; only skeleton_player saves a description.
  skeletons: describePrefabs(
    skeletonRegistration.families.skeletons,
    mapPrefabs(SKELETON_IDS, id =>
      componentParser({
        keys: ['skeleton'],
        skeletonAnims: SKELETON_ANIMS[id],
        skeletonDescribed: id === SKELETON_PLAYER_ID,
      }),
    ),
    ['skeletons.zip', 'structure_collapse_fx.zip'],
  ),
  houndbones: describePrefabs(houndboneRegistration.families.houndbones, componentParser({ keys: ['houndbone'] }), [
    'hound_base.zip',
    'structure_collapse_fx.zip',
  ]),
  beeQueenHives: describePrefabs(beeQueenHiveRegistration.families.beeQueenHives, beeQueenHiveComponents, [
    'bee_queen_hive.zip',
  ]),
  dragonflies: describePrefabs(
    dragonflyRegistration.families.dragonflies,
    (value, path) => {
      const data = object(value, path, ['dragonfly']);
      return { dragonfly: parseDragonflyState(data.dragonfly, `${path}.dragonfly`) };
    },
    [
      { animation: 'dragonfly_basic.zip', build: 'dragonfly_build.zip' },
      { animation: 'dragonfly_actions.zip', build: 'dragonfly_build.zip' },
    ],
  ),
  dragonflySpawners: describePrefabs(dragonflySpawnerRegistration.families.dragonflySpawners, (value, path) => {
    const data = object(value, path, ['dragonflySpawner']);
    const state = object(data.dragonflySpawner, `${path}.dragonflySpawner`, ['childspawner', 'worldsettingstimer']);
    const child = object(state.childspawner, `${path}.dragonflySpawner.childspawner`, [
      'childreninside',
      'childrenoutside',
      'spawning',
      'regening',
      'queued_spawn',
      'timetonextspawn',
      'timetonextregen',
      'emergencychildreninside',
    ]);
    const childspawner = {
      childreninside: integer(child.childreninside, `${path}.dragonflySpawner.childspawner.childreninside`, 0, 1),
      childrenoutside:
        child.childrenoutside === undefined
          ? []
          : array(child.childrenoutside, `${path}.dragonflySpawner.childspawner.childrenoutside`, 1).map((id, i) =>
              string(id, `${path}.dragonflySpawner.childspawner.childrenoutside[${i}]`),
            ),
      ...Object.fromEntries(
        (['timetonextspawn', 'timetonextregen', 'emergencychildreninside'] as const)
          .filter(key => child[key] !== undefined)
          .map(key => [key, number(child[key], `${path}.dragonflySpawner.childspawner.${key}`, 0)]),
      ),
      ...Object.fromEntries(
        (['spawning', 'regening', 'queued_spawn'] as const)
          .filter(key => child[key] !== undefined)
          .map(key => {
            if (typeof child[key] !== 'boolean') {
              fail(`${path}.dragonflySpawner.childspawner.${key}`, 'expected boolean');
            }
            return [key, child[key]];
          }),
      ),
    };
    let worldsettingstimer: import('@dontstarve-web/prefab/dragonfly_spawner').DragonflySpawnerSaveState['worldsettingstimer'];
    if (state.worldsettingstimer !== undefined) {
      const timer = object(state.worldsettingstimer, `${path}.dragonflySpawner.worldsettingstimer`, ['timers']);
      const timers = object(timer.timers, `${path}.dragonflySpawner.worldsettingstimer.timers`, ['regen_dragonfly']);
      const value = object(
        timers.regen_dragonfly,
        `${path}.dragonflySpawner.worldsettingstimer.timers.regen_dragonfly`,
        ['timeleft', 'paused', 'initial_time'],
      );
      // worldsettingstimer.lua OnSave writes v.paused, which is nil for a timer that was never paused.
      if (value.paused !== undefined && typeof value.paused !== 'boolean') {
        fail(`${path}.dragonflySpawner.worldsettingstimer.paused`, 'expected boolean');
      }
      worldsettingstimer = {
        timers: {
          regen_dragonfly: {
            timeleft: number(value.timeleft, `${path}.dragonflySpawner.worldsettingstimer.timeleft`, 0),
            paused: value.paused === true,
            initial_time: number(value.initial_time, `${path}.dragonflySpawner.worldsettingstimer.initial_time`, 0),
          },
        },
      };
    }
    return { dragonflySpawner: { childspawner, ...(worldsettingstimer ? { worldsettingstimer } : {}) } };
  }),
  marbleBeanSaplings: describePrefabs(
    marbleBeanSaplingRegistration.families.marbleBeanSaplings,
    componentParser({ keys: ['saplingTimer'] }),
    ['marblebean.zip'],
  ),
  pineconeSaplings: describePrefabs(
    pineconeSaplingRegistration.families.pineconeSaplings,
    componentParser({
      keys: ['saplingTimer'],
      timerDuration: PINECONE_SAPLING_GROWTH.base + PINECONE_SAPLING_GROWTH.random,
      minimumTimerDuration: PINECONE_SAPLING_GROWTH.base - PINECONE_SAPLING_GROWTH.random,
    }),
    PINECONE_SAPLING_ARCHIVES,
  ),
  marbleShrubs: describePrefabs(
    marbleShrubRegistration.families.marbleShrubs,
    componentParser({ keys: ['growable', 'marbleShrub'], growthTime: MARBLESHRUB_MAX_GROW_TIME }),
    ['marbleshrub.zip', 'marbleshrub_build.zip'],
  ),
  rockAvocadoSaplings: describePrefabs(
    rockAvocadoSaplingRegistration.families.rockAvocadoSaplings,
    componentParser({ keys: ['saplingTimer'], timerDuration: ROCK_AVOCADO_SPROUT_GROW_TIME }),
  ),
  rockAvocadoBushes: describePrefabs(
    rockAvocadoBushRegistration.families.rockAvocadoBushes,
    componentParser({
      keys: ['pickable', 'witherable', 'growable', 'burning'],
      regrowTime: 0,
      pickCycles: 3,
      minimumPickCycles: 3,
      growthStages: 4,
    }),
  ),
  berrybushes: describePrefabs(
    berrybushRegistration.families.berrybushes,
    componentParser({
      keys: ['pickable', 'witherable'],
      regrowTime: BERRYBUSH_MAX_REGROW_TIME,
      pickCycles: 5,
      minimumPickCycles: 4,
    }),
    [{ animation: BERRYBUSH_ARCHIVE, build: BERRYBUSH_ARCHIVE }],
    () => BERRYBUSH_SKINS,
  ),
  monkeytails: describePrefabs(
    monkeytailRegistration.families.monkeytails,
    componentParser({ keys: ['pickable', 'witherable'], regrowTime: MONKEYTAIL_REGROW_TIME, pickCycles: 7 }),
  ),
  grasses: describePrefabs(
    grassRegistration.families.grasses,
    componentParser({
      keys: ['pickable', 'witherable'],
      regrowTime: GRASS_REGROW_TIME,
      pickCycles: GRASS_CYCLES,
      minimumPickCycles: GRASS_CYCLES,
    }),
    [{ animation: GRASS_ANIM_ARCHIVE, build: GRASS_BUILD_ARCHIVE }],
  ),
  // lichen.lua: only pickable saves state.
  lichens: describePrefabs(
    lichenRegistration.families.lichens,
    componentParser({ keys: ['pickable'], regrowTime: LICHEN_REGROW_TIME }),
    [{ animation: LICHEN_ARCHIVE, build: LICHEN_ARCHIVE }],
  ),
  supportPillars: describePrefabs(
    supportPillarRegistration.families.supportPillars,
    supportPillar,
    SUPPORT_PILLAR_ARCHIVES,
  ),
  oasislakes: describePrefabs(oasislakeRegistration.families.oasislakes, oasislake, OASISLAKE_ARCHIVES),
  beehives: describePrefabs(
    beehiveRegistration.families.beehives,
    hive(BEEHIVE_MAX_BEES, BEEHIVE_HEALTH, BEEHIVE_CONFIG.lunarHail.work),
    BEEHIVE_ARCHIVES,
  ),
  slurtleholes: describePrefabs(slurtleholeRegistration.families.slurtleholes, slurtlehole, SLURTLEHOLE_ARCHIVES),
  // shadow_forge.lua has no OnSave, and its workable sets no savestate: the record is identity and position only.
  shadowForges: describePrefabs(shadowForgeRegistration.families.shadowForges, empty, SHADOW_FORGE_ARCHIVES),
  // spiderden.lua makes spiderden, spiderden_2 and spiderden_3; SetPrefabName saves every level as `spiderden`, so
  // only that ID is registered. Its stage comes from growable.
  spiderDens: describePrefabs(
    spiderdenRegistration.families.spiderDens,
    spiderDen,
    SPIDERDEN_ARCHIVES.map(archive => ({ animation: archive, build: archive })),
  ),
  // dropperweb.lua has no OnSave and no art: health:OnSave as `{ current, maximum }` and childspawner:OnSave.
  dropperwebs: describePrefabs(
    dropperwebRegistration.families.dropperwebs,
    hive(DROPPERWEB_MAX_CHILDREN, DROPPERWEB_HEALTH),
  ),
  seastacks: describePrefabs(
    seastackRegistration.families.seastacks,
    seastack,
    SEASTACK_ARCHIVES.map(archive => ({ animation: archive, build: archive })),
  ),
  wasphives: describePrefabs(
    wasphiveRegistration.families.wasphives,
    hive(WASPHIVE_WASPS, WASPHIVE_HEALTH, LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_MEDIUM),
    WASPHIVE_ARCHIVES,
  ),
  mastMalbatross: describePrefabs(
    mastMalbatrossRegistration.families.mastMalbatross,
    mastMalbatross,
    MAST_MALBATROSS_ANIMATION_ARCHIVES.map(animation => ({ animation, build: MAST_MALBATROSS_BUILD_ARCHIVE })),
    () => MAST_MALBATROSS_SKINS,
  ),
  // farmplot.lua onsave writes data.burnt; grower saves its crops, savedrotation the plot's rotation. The decor
  // pieces are the plot's children, drawn from farm_decor.
  farmPlots: describePrefabs(
    farmPlotRegistration.families.farmPlots,
    componentParser({ keys: ['burnt', 'grower', 'savedrotation'] }),
    // A plot's crops are drawn with it.
    [...FARMPLOT_ARCHIVES, { animation: PLANT_NORMAL_ARCHIVE, build: PLANT_NORMAL_ARCHIVE }],
  ),
  // A plant_normal spawned alone saves itself; a farm plot's crops are saved in its grower record.
  plantNormal: describePrefabs(plantNormalRegistration.families.plantNormal, PLANT_NORMAL_COMPONENTS, [
    { animation: PLANT_NORMAL_ARCHIVE, build: PLANT_NORMAL_ARCHIVE },
  ]),
  plantDugFx: describePrefabs(plantNormalRegistration.families.plantDugFx, empty, [PLANT_DUG_FX_ARCHIVE]),
  // reeds.lua has no OnSave of its own: only pickable saves state.
  reeds: describePrefabs(
    reedsRegistration.families.reeds,
    componentParser({ keys: ['pickable'], regrowTime: REEDS_REGROW_TIME }),
    [{ animation: REEDS_ANIM_ARCHIVE, build: REEDS_BUILD_ARCHIVE }],
  ),
  wormlightPlants: describePrefabs(
    wormlightPlantRegistration.families.wormlightPlants,
    componentParser({ keys: ['pickable'], regrowTime: WORMLIGHT_PLANT_REGROW_TIME }),
    [{ animation: WORMLIGHT_PLANT_ANIMATION_ARCHIVE, build: WORMLIGHT_PLANT_BUILD_ARCHIVE }],
  ),
  caveFerns: describePrefabs(
    caveFernRegistration.families.caveFerns,
    componentParser({ keys: ['pickable', 'variant'], plantVariants: CAVE_FERN_ANIMATIONS }),
    prefab => [{ animation: CAVE_FERN_ANIM_ARCHIVE, build: CAVE_FERN_BUILD_ARCHIVES[prefab] }],
  ),
  // carrot.lua has no OnSave of its own: only pickable saves state.
  carrotPlants: describePrefabs(
    carrotPlantedRegistration.families.carrotPlants,
    componentParser({ keys: ['pickable'], regrowTime: CARROT_PLANTED_REGROW_TIME }),
    [{ animation: CARROT_PLANTED_ARCHIVE, build: CARROT_PLANTED_ARCHIVE }],
  ),
  cacti: describePrefabs(
    cactusRegistration.families.cacti,
    componentParser({ keys: ['pickable'], regrowTime: CACTUS_REGROW_TIME }),
    prefab => [{ animation: `${prefab}.zip`, build: `${prefab}.zip` }],
  ),
  /** cave_banana_tree.lua: the tree saves pickable and, while burning, burnt / no_banana; the stump burnt; the burnt tree no_banana. */
  caveBananaTrees: describePrefabs(
    caveBananaTreeRegistration.families.caveBananaTrees,
    componentParser({ keys: ['pickable', 'burnt', 'no_banana'], regrowTime: CAVE_BANANA_GROW_TIME }),
    [CAVE_BANANA_TREE_ARCHIVE],
  ),
  saplings: describePrefabs(
    saplingRegistration.families.saplings,
    componentParser({ keys: ['pickable', 'witherable'], regrowTime: SAPLING_REGROW_TIME }),
  ),
  // monkeybarrel.lua has no own OnSave: the monkey child spawner and the world settings timers save.
  daywalkerPillars: describePrefabs(daywalkerPillarRegistration.families.daywalkerPillars, daywalkerPillar, [
    'daywalker_pillar.zip',
  ]),
  resurrectionStones: describePrefabs(resurrectionStoneRegistration.families.resurrectionStones, resurrectionStone, [
    'resurrection_stone.zip',
  ]),
  monkeybarrels: describePrefabs(monkeybarrelRegistration.families.monkeybarrels, pondComponents({ maxChildren: 4 }), [
    { animation: MONKEYBARREL_ANIMATION_ARCHIVE, build: MONKEYBARREL_ANIMATION_ARCHIVE },
  ]),
  ponds: describePrefabs(
    pondRegistration.families.ponds,
    {
      pond: componentParser({ keys: ['fishable', 'plants'] }),
      // pond_mos keeps its mosquito spawner and the two world settings timers.
      pond_mos: pondComponents({ maxChildren: 4 }),
      // pond_cave keeps its workable, acid level and the child spawner the acid toggles.
      pond_cave: pondComponents({ maxChildren: 1, maxWork: POND_CAVE_CONFIG.workable.maxWork }),
    },
    ['marsh_tile.zip'],
  ),
  marshPlants: describePrefabs(marshPlantRegistration.families.marshPlants, empty, ['marsh_plant.zip']),
  lavaPonds: describePrefabs(lavaPondRegistration.families.lavaPonds, componentParser({ keys: ['lavaPond'] }), [
    'lava_tile.zip',
    'scorched_rock.zip',
  ]),
  lavaPondRocks: describePrefabs(lavaPondRegistration.families.lavaPondRocks, empty, ['scorched_rock.zip']),
  tumbleweeds: describePrefabs(tumbleweedRegistration.families.tumbleweeds, empty),
  hotsprings: describePrefabs(
    hotspringRegistration.families.hotsprings,
    componentParser({ keys: ['hotspring', 'workable'], workLeft: HOTSPRING_WORK }),
    ['crater_pool.zip', 'crater_steam.zip', 'slow_steam.zip'],
  ),
  nightmareGrowths: describePrefabs(
    nightmareGrowthRegistration.families.nightmareGrowths,
    componentParser({ keys: ['nightmareGrowth'] }),
    ['nightmaregrowth.zip'],
  ),
  nightmareRocks: describePrefabs(nightmareRockRegistration.families.nightmareRocks, empty),
  wormholes: describePrefabs(wormholeRegistration.families.wormholes, wormhole, [], () => WORMHOLE_SKINS),
  trapStarfish: describePrefabs(trapStarfishRegistration.families.trapStarfish, trapStarfish, TRAP_STARFISH_ARCHIVES),
  boats: describePrefabs(boatRegistration.families.boats, boat, BOAT_ARCHIVES, () => BOAT_SKINS),
  // telebase.lua: savedrotation saves its own record; objectspawner's gemsocket GUIDs have no ported owner.
  telebases: describePrefabs(
    telebaseRegistration.families.telebases,
    componentParser({ keys: ['savedrotation'] }),
    ['staff_purple_base_ground.zip'],
    () => TELEBASE_SKINS,
  ),
  portals: describePrefabs(portalRegistration.families.portals, portalComponents, [
    'portal_moonrock.zip',
    'portal_stone.zip',
  ]),
  reskinEffects: definePrefabs([], empty),
  rain: definePrefabs([], empty),
  snow: definePrefabs([], empty),
  worldFx: describePrefabs(worldFxRegistration.families.worldFx, empty),
  staffProjectiles: describePrefabs(staffProjectileRegistration.families.staffProjectiles, empty),
  staffCastingLights: describePrefabs(staffCastingLightRegistration.families.staffCastingLights, empty),
  oceanWaves: definePrefabs([], empty),
} as const;

export const ITEM_PREFAB_REGISTRATION = groundItemRegistration(
  Object.keys(INVENTORY_ITEM_SPECS),
  new Set(Object.values(WORLD_PREFAB_DEFINITIONS).flatMap((definition: PrefabDefinition) => definition.prefabIds)),
);
export const ITEM_PREFAB_IDS = ITEM_PREFAB_REGISTRATION.families.groundItems.prefabIds;

export const PREFAB_DEFINITIONS = {
  ...WORLD_PREFAB_DEFINITIONS,
  // An item record is its stack, and the record of a machine its prefab's OnSave also writes.
  groundItems: describePrefabs(
    ITEM_PREFAB_REGISTRATION.families.groundItems,
    perPrefab(ITEM_PREFAB_IDS, itemRecord(), {
      [OAR_ID]: oar,
      [TRAP_ID]: trap,
      [CHESTER_EYEBONE_ID]: eyebone,
      [TORCH_ID]: itemRecord(['torch']),
      [LANTERN_ID]: itemRecord(['machine']),
      [PHONOGRAPH_ID]: itemRecord(['phonograph']),
    }),
    groundItemArchives,
  ),
} as const;

export function prefabSaveParsers(
  definitions: readonly PrefabDefinition[],
): ReadonlyMap<string, PrefabComponentParser> {
  const parsers = new Map<string, PrefabComponentParser>();
  for (const definition of definitions) {
    for (const id of definition.prefabIds) {
      if (parsers.has(id)) {
        throw new Error(`Duplicate saved prefab definition: ${id}`);
      }
      parsers.set(id, definition.parseComponents);
    }
  }
  return parsers;
}

/** Each saved prefab's skins, which its record.skinname may name. */
export function prefabSaveSkins(definitions: readonly PrefabDefinition[]): ReadonlyMap<string, readonly string[]> {
  return new Map(
    definitions.flatMap(definition => definition.prefabIds.map(id => [id, definition.skins(id)] as const)),
  );
}

/** Archives needed by the selected save records. Prefabs can still load art on demand. */
export function savedPrefabArchives<RecordType extends ArchiveSaveRecord>(
  definitions: readonly PrefabDefinition[],
  entities: Readonly<Record<string, readonly RecordType[]>>,
  includeRecord?: (record: RecordType) => boolean,
): AnimationArchiveSpec[] {
  const archives = new Map<string, AnimationArchiveSpec>();
  for (const definition of definitions) {
    for (const id of definition.prefabIds) {
      const records = includeRecord ? entities[id]?.filter(includeRecord) : entities[id];
      if (!records?.length) {
        continue;
      }
      for (const spec of definition.archives(id, records)) {
        archives.set(typeof spec === 'string' ? spec : `${spec.animation}\n${spec.build}`, spec);
      }
    }
  }
  return [...archives.values()];
}
