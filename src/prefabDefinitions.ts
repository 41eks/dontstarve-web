import { bunnymanRegistration } from '@dontstarve-web/prefab/bunnyman';
import { LUNARTHRALL_PLANT_CONFIG } from '../packages/prefab/src/generated/lunarthrall_plant.schema';
import { HOUNDCORPSE_CONFIG } from '../packages/prefab/src/generated/houndcorpse.schema';
import { MERM_CONFIG } from '../packages/prefab/src/generated/merm.schema';
import { ROCKY_CONFIG } from '../packages/prefab/src/generated/rocky.schema';
import { BEEQUEENHIVEGROWN_CONFIG } from '../packages/prefab/src/generated/beequeenhivegrown.schema';
import { BEEQUEENHIVE_CONFIG } from '../packages/prefab/src/generated/beequeenhive.schema';
import { mermRegistration } from '@dontstarve-web/prefab/merm';
import { ROCKY_ART, rockyRegistration } from '@dontstarve-web/prefab/rocky';
import { BUNNYMAN_CONFIG } from '../packages/prefab/src/generated/bunnyman.schema';
import { pigmanRegistration } from '@dontstarve-web/prefab/pigman';
import { PIGMAN_CONFIG } from '../packages/prefab/src/generated/pigman.schema';
import { MOONPIG_CONFIG } from '../packages/prefab/src/generated/moonpig.schema';
import { monkeyRegistration } from '@dontstarve-web/prefab/monkey';
import { SLURTLE_ART, slurtleRegistration } from '@dontstarve-web/prefab/slurtle';
import { WORM_ART, wormRegistration } from '@dontstarve-web/prefab/worm';
import { SLURTLE_CONFIG } from '../packages/prefab/src/generated/slurtle.schema';
import { MONKEY_CONFIG } from '../packages/prefab/src/generated/monkey.schema';
import { TRAP_ID } from '../packages/prefab/src/trap';
import { hutchRegistration, HUTCH_SKINS } from '@dontstarve-web/prefab/hutch';
import { HUTCH_CONFIG } from '../packages/prefab/src/generated/hutch.schema';
import { chesterRegistration, CHESTER_ID, CHESTER_SKINS, SHADOW_CONTAINER_ID } from '@dontstarve-web/prefab/chester';
import { BEEF_BELL_ID } from '@dontstarve-web/prefab/beef_bell';
import { CHESTER_EYEBONE_ID } from '@dontstarve-web/prefab/chester_eyebone';
import { HUTCH_FISHBOWL_ID } from '@dontstarve-web/prefab/hutch_fishbowl';
import { FRUITFLYFRUIT_CONFIG, FRUITFLYFRUIT_ID } from '@dontstarve-web/prefab/fruitflyfruit';
import { CHESTER_CONFIG } from '../packages/prefab/src/generated/chester.schema';
import { statueMarbleRegistration, STATUE_MARBLE_CONFIG } from '@dontstarve-web/prefab/statue_marble';
import { statueMaxwellRegistration, STATUEMAXWELL_CONFIG } from '@dontstarve-web/prefab/statuemaxwell';
import { sculptureRegistration, SCULPTURE_KNIGHTBODY_CONFIG } from '@dontstarve-web/prefab/sculptures';
import { GARGOYLE_CONFIGS, gargoyleRegistration, type GargoyleId } from '@dontstarve-web/prefab/gargoyles';
import { fossilStalkerRegistration, FOSSIL_STALKER_CONFIG } from '@dontstarve-web/prefab/fossil_stalker';
import { groundItemRegistration } from '@dontstarve-web/prefab/itemPrefabs';
import type { WorldSettingsTimerSave } from '../packages/componets/src/worldsettingstimer';
import { definePrefabIds, type PrefabIds } from '@dontstarve-web/prefab/prefabRegistration';
import { moonTreeRegistration } from '@dontstarve-web/prefab/moontree';
import { deciduousRegistration } from '@dontstarve-web/prefab/deciduoustrees';
import { evergreenArchives, evergreenRegistration } from '@dontstarve-web/prefab/evergreens';
import { LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_LARGE } from '../packages/componets/src/lunarhailbuildup';
import { pigKingRegistration } from '@dontstarve-web/prefab/pigking';
import { flowerRegistration } from '@dontstarve-web/prefab/flower';
import { WEED_FORGETMELOTS_ART, WEED_FORGETMELOTS_ID, weedPlantRegistration } from '@dontstarve-web/prefab/weed_plants';
import { FORGETMELOTS_RESPAWNER_MAX, forgetmelotsRegistration } from '@dontstarve-web/prefab/forgetmelots';
import { WEED_FORGETMELOTS_CONFIG } from '../packages/prefab/src/generated/weed_forgetmelots.schema';
import {
  flowerEvilRegistration,
  FLOWER_EVIL_ANIMATIONS,
  FLOWER_EVIL_ARCHIVE,
  FLOWER_EVIL_REGROW_TIME,
} from '@dontstarve-web/prefab/flower_evil';
import { lightflierFlowerRegistration } from '@dontstarve-web/prefab/lightflier_flower';
import { molehillRegistration } from '@dontstarve-web/prefab/molehill';
import { beefaloRegistration } from '@dontstarve-web/prefab/beefalo';
import { BEEFALO_CONFIG } from '../packages/prefab/src/generated/beefalo.schema';
import { lightningGoatRegistration } from '@dontstarve-web/prefab/lightninggoat';
import { herdRegistration } from '@dontstarve-web/prefab/herds';
import {
  BOOK_GARDENING_UPGRADED_MAX_TARGETS,
  bookHorticultureSpellRegistration,
} from '@dontstarve-web/prefab/book_horticulture_spell';
import { grassGekkoRegistration, GRASSGEKKO_ART } from '@dontstarve-web/prefab/grassgekko';
import { mandrakeActiveRegistration, MANDRAKE_ACTIVE_ART } from '@dontstarve-web/prefab/mandrake_active';
import { fruitDragonRegistration, FRUITDRAGON_ART } from '@dontstarve-web/prefab/fruitdragon';
import { corpseRegistration } from '@dontstarve-web/prefab/corpses';
import { houndRegistration, HOUND_ART } from '@dontstarve-web/prefab/hound';
import { LEIF_ART, leifRegistration } from '@dontstarve-web/prefab/leif';
import { wargRegistration, WARG_ART } from '@dontstarve-web/prefab/warg';
import { wargletRegistration, WARGLET_ART } from '@dontstarve-web/prefab/warglet';
import { bishopRegistration, BISHOP_ART, BISHOP_NIGHTMARE_ART } from '@dontstarve-web/prefab/bishop';
import { friendlyFruitFlyRegistration, FRIENDLYFRUITFLY_ART } from '@dontstarve-web/prefab/friendlyfruitfly';
import { lunarThrallPlantRegistration, LUNARTHRALL_PLANT_ART } from '@dontstarve-web/prefab/lunarthrall_plant';
import { glommerRegistration, GLOMMER_ART, GLOMMER_FUEL_MAX_SECONDS } from '@dontstarve-web/prefab/glommer';
import {
  FRUITFLY_ART,
  LORDFRUITFLY_ART,
  LORDFRUITFLY_ID,
  lordFruitFlyRegistration,
} from '@dontstarve-web/prefab/lordfruitfly';
import { lavaeRegistration, LAVAE_ART } from '@dontstarve-web/prefab/lavae';
import { lunarThrallVineRegistration, LUNARTHRALL_PLANT_VINE_ART } from '@dontstarve-web/prefab/lunarthrall_plant_vine';
import { shadowtentacleRegistration, SHADOWTENTACLE_ART } from '@dontstarve-web/prefab/shadowtentacle';
import { tornadoRegistration, TORNADO_ART } from '@dontstarve-web/prefab/tornado';
import { knightRegistration, KNIGHT_ART, KNIGHT_NIGHTMARE_ART } from '@dontstarve-web/prefab/knight';
import { shadowThrallHandsRegistration, SHADOWTHRALL_HANDS_ART } from '@dontstarve-web/prefab/shadowthrall_hands';
import { shadowThrallHornsRegistration, SHADOWTHRALL_HORNS_ART } from '@dontstarve-web/prefab/shadowthrall_horns';
import { shadowLeechRegistration, SHADOW_LEECH_ART } from '@dontstarve-web/prefab/shadow_leech';
import { rookRegistration, ROOK_ART, ROOK_NIGHTMARE_ART } from '@dontstarve-web/prefab/rook';
import { deerRegistration, DEER_ART } from '@dontstarve-web/prefab/deer';
import { DEER_CONFIG } from '../packages/prefab/src/generated/deer.schema';
import { DEER_BLUE_CONFIG } from '../packages/prefab/src/generated/deer_blue.schema';
import { FRUITDRAGON_CONFIG } from '../packages/prefab/src/generated/fruitdragon.schema';
import { shadowCreatureRegistration, SHADOWCREATURE_ART } from '@dontstarve-web/prefab/shadowcreature';
import type { ChildSpawnerSave } from '../packages/componets/src/childspawner';
import { nightmareCreatureRegistration, NIGHTMARECREATURE_ART } from '@dontstarve-web/prefab/nightmarecreature';
import { GRASSGEKKO_CONFIG } from '../packages/prefab/src/generated/grassgekko.schema';
import { burnFxRegistration } from '@dontstarve-web/prefab/burnFx';
import { worldFxRegistration } from '@dontstarve-web/prefab/world_fx';
import { staffProjectileRegistration } from '@dontstarve-web/prefab/staff_projectile';
import { spiderWebSpitRegistration } from '@dontstarve-web/prefab/spider_web_spit';
import { moonspiderSpikeRegistration } from '@dontstarve-web/prefab/moonspider_spike';
import { ruinsNightmareHornAttackRegistration } from '@dontstarve-web/prefab/ruinsnightmare_horn_attack';
import { spellbookcooldownRegistration } from '@dontstarve-web/prefab/spellbookcooldown';
import { deerFxRegistration } from '@dontstarve-web/prefab/deer_fx';
import { waterProjectileRegistration } from '@dontstarve-web/prefab/waterprojectiles';
import { flamethrowerFxRegistration } from '@dontstarve-web/prefab/flamethrower_fx';
import { brambleFxRegistration } from '@dontstarve-web/prefab/bramblefx';
import { wargMutatedFxRegistration } from '@dontstarve-web/prefab/warg_mutated_fx';
import { SPIDER_WATER_CONFIG } from '../packages/prefab/src/generated/spider_water.schema';
import { staffCastingLightRegistration } from '@dontstarve-web/prefab/staff_castinglight';
import { staffCastFxRegistration } from '@dontstarve-web/prefab/staffcastfx';
import { pocketWatchPortalRegistration, PORTAL_ENTRANCE_TIMERS } from '@dontstarve-web/prefab/pocketwatch_portal';
import { pocketWatchMarkerRegistration } from '@dontstarve-web/prefab/pocketwatch_marker';
import { waveShimmerRegistration } from '@dontstarve-web/prefab/wave_shimmer';
import { waveShoreRegistration } from '@dontstarve-web/prefab/wave_shore';
import { stalagmiteRegistration, stalagmiteBank } from '@dontstarve-web/prefab/stalagmite';
import {
  ruinsRelicRegistration,
  RUINS_RELIC_IDS,
  relicName,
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
import { VOIDCLOTH_UMBRELLA_ID } from '@dontstarve-web/prefab/voidcloth_umbrella';
import { GROUND_ART_DEFINITIONS, GROUND_ART_VARIANTS } from '@dontstarve-web/prefab/groundItems';
import { FARM_PLANT_IDS, FARM_PLANT_RANDOMSEED_ID, farmPlantRegistration } from '@dontstarve-web/prefab/farm_plants';
import { farmRegistration } from '@dontstarve-web/prefab/farm_plow';
import { staffLightRegistration } from '@dontstarve-web/prefab/stafflight';
import { bulbPlantRegistration, BULB_PLANT_VARIANTS } from '@dontstarve-web/prefab/bulb_plant';
import { caveHoleRegistration } from '@dontstarve-web/prefab/cave_hole';
import { pillarRegistration } from '@dontstarve-web/prefab/pillar';
import { atriumPillarRegistration } from '@dontstarve-web/prefab/atrium_pillar';
import { tentaclePillarRegistration } from '@dontstarve-web/prefab/tentacle_pillar';
import { tentacleRegistration, TENTACLE_ANIMATION_ARCHIVE } from '@dontstarve-web/prefab/tentacle';
import { catcoondenRegistration, CATCOONDEN_ARCHIVE, CATCOONDEN_CONFIG } from '@dontstarve-web/prefab/catcoonden';
import { FISSURE_ARCHIVES, FISSURE_CONFIG, fissureRegistration } from '@dontstarve-web/prefab/nightmarefissure';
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
import { HOUNDMOUND_ARCHIVES, HOUNDMOUND_HEALTH, houndmoundRegistration } from '@dontstarve-web/prefab/houndmound';
import { HOUNDMOUND_CONFIG } from '../packages/prefab/src/generated/houndmound.schema';
import { beeQueenHiveRegistration } from '@dontstarve-web/prefab/beequeenhivegrown';
import { beeQueenRegistration } from '@dontstarve-web/prefab/beequeen';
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
import { parseBeeGuardComponents, parseBeeQueenComponents, parseBeeQueenHiveBaseComponents } from './save/beequeen';
import { parseDragonflyComponents } from './save/dragonfly';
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
import {
  spiderdenRegistration,
  SPIDERDEN_ARCHIVES,
  SPIDERDEN_HEALTH,
  SPIDERDEN_MAX_EMERGENCY_WARRIORS,
  SPIDERDEN_MAX_SPIDERS,
} from '@dontstarve-web/prefab/spiderden';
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
import { klausSackRegistration } from '@dontstarve-web/prefab/klaus_sack';
import { rockIceRegistration } from '@dontstarve-web/prefab/rock_ice';
import { STAGES as ROCK_ICE_STAGES } from '../packages/prefab/src/rock_ice_stages';
import { rockIceTemperatureRegistration } from '@dontstarve-web/prefab/rock_ice_temperature';
import { sharkboiIceHazardRegistration } from '@dontstarve-web/prefab/sharkboi_ice_hazard';
import { ROCK_ICE_CONFIG } from '../packages/prefab/src/generated/rock_ice.schema';
import { ROCK_ICE_TEMPERATURE_CONFIG } from '../packages/prefab/src/generated/rock_ice_temperature.schema';
import { SHARKBOI_ICE_HAZARD_CONFIG } from '../packages/prefab/src/generated/sharkboi_ice_hazard.schema';
import { KLAUS_SACK_CONFIG } from '../packages/prefab/src/generated/klaus_sack.schema';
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
import { cavelightRegistration } from '@dontstarve-web/prefab/cavelight';
import { cavelightmoonRegistration } from '@dontstarve-web/prefab/cavelightmoon';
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
import { SIESTA_CANOPY_USES, SIESTAHUT_ID, TENT_ID, TENT_USES } from '@dontstarve-web/prefab/tent';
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
import { OCEAN_TRAWLER_ID } from '../packages/prefab/src/ocean_trawler';
import { MUSHROOM_LIGHT_IDS } from '@dontstarve-web/prefab/mushroom_light';
import { ICE_BOX_ID } from '@dontstarve-web/prefab/icebox';
import { SALT_BOX_ID } from '@dontstarve-web/prefab/saltbox';
import { BOOKSTATION_ID } from '@dontstarve-web/prefab/bookstation';
import { WARDROBE_ID } from '@dontstarve-web/prefab/wardrobe';
import { WINTEROMETER_ID } from '@dontstarve-web/prefab/winterometer';
import { PIG_HEAD_ID, MERM_HEAD_ID } from '@dontstarve-web/prefab/stickheads';
import { livingTreeRegistration, LIVINGTREE_ART } from '@dontstarve-web/prefab/livingtree';
import { LIVINGTREE_CONFIG } from '../packages/prefab/src/generated/livingtree.schema';
import { stagehandRegistration, STAGEHAND_ART } from '@dontstarve-web/prefab/stagehand';
import { STAGEHAND_CONFIG } from '../packages/prefab/src/generated/stagehand.schema';
import { WOOD_CHAIR_ID } from '@dontstarve-web/prefab/furniture_chairs';
import { BURNABLE_TABLE_IDS, FURNITURE_TABLE_IDS } from '@dontstarve-web/prefab/furniture_tables';
import { SEWING_MANNEQUIN_ID } from '@dontstarve-web/prefab/sewing_mannequin';
import { PUNCHINGBAG_IDS } from '@dontstarve-web/prefab/punchingbag';
import { BIRDCAGE_CONFIG } from '../packages/prefab/src/generated/birdcage.schema';
import { COOKPOT_CONFIG } from '../packages/prefab/src/generated/cookpot.schema';
import { SALTBOX_CONFIG } from '../packages/prefab/src/generated/saltbox.schema';
import { RABBITHOUSE_ID } from '@dontstarve-web/prefab/rabbithouse';
import { LUA_EQUIPSLOTS } from '../packages/inventory/src/creatureInventory';
import { RESEARCH_LAB_IDS } from '@dontstarve-web/prefab/scienceprototyper';
import { SCULPTING_TABLE_ID } from '@dontstarve-web/prefab/sculptingtable';
import { BIRDCAGE_ID } from '@dontstarve-web/prefab/birdcage';
import { MOONBASE_ID } from '@dontstarve-web/prefab/moonbase';
import { LIGHTNING_ROD_ID } from '@dontstarve-web/prefab/lightning_rod';
import { CAMPFIRE_CONFIG } from '../packages/prefab/src/generated/campfire.schema';
import { CAMPFIRE_ID } from '@dontstarve-web/prefab/campfire';
import { FIRE_PIT_ID } from '@dontstarve-web/prefab/firepit';
import { WINONA_BATTERY_LOW_FUEL_MAX, WINONA_BATTERY_LOW_ID } from '@dontstarve-web/prefab/winona_battery_low';
import { winonaBatterySparksRegistration } from '@dontstarve-web/prefab/winona_battery_sparks';
import { WINONA_SPOTLIGHT_ID } from '@dontstarve-web/prefab/winona_spotlight';
import { FIRESUPPRESSOR_FUEL_MAX, FIRESUPPRESSOR_ID } from '@dontstarve-web/prefab/firesuppressor';
import { MAGICIAN_CHEST_ID } from '@dontstarve-web/prefab/magician_chest';
import { NIGHT_LIGHT_FUEL_MAX, NIGHT_LIGHT_ID } from '@dontstarve-web/prefab/nightlight';
import { RESURRECTIONSTATUE_ID } from '@dontstarve-web/prefab/resurrectionstatue';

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

/** shadowthrall_horns.lua and shadowthrall_hands.lua: health, the spawn point and the teammates entitytracker names. */
const shadowThrallComponents =
  (...teammates: readonly string[]): PrefabComponentParser =>
  (value, path, context) => {
    const { entitytracker, ...rest } = object(value, path, ['health', 'knownlocations', 'entitytracker']);
    const components = componentParser({ keys: ['health', 'knownlocations'], componentHealth: true })(
      rest,
      path,
      context,
    );
    if (entitytracker !== undefined) {
      const tracker = object(entitytracker, `${path}.entitytracker`, ['entities']);
      if (!Array.isArray(tracker.entities)) {
        fail(`${path}.entitytracker.entities`, 'expected array');
      }
      components.entitytracker = {
        entities: tracker.entities.map((entry: unknown, index: number) => {
          const field = `${path}.entitytracker.entities.${index}`,
            item = object(entry, field, ['name', 'GUID']);
          if (typeof item.name !== 'string' || !teammates.includes(item.name)) {
            fail(`${field}.name`, 'unsupported teammate');
          }
          return {
            name: item.name,
            GUID:
              typeof item.GUID === 'string' ? string(item.GUID, `${field}.GUID`) : integer(item.GUID, `${field}.GUID`),
          };
        }),
      };
    }
    return components;
  };

/** The saves of a clockwork (rook.lua, bishop.lua): health, its home, and the player followermemory remembers. */
const clockworkComponents: PrefabComponentParser = (value, path, context) => {
  const { followermemory, ...rest } = object(value, path, ['health', 'knownlocations', 'followermemory']);
  const components = componentParser({ keys: ['health', 'knownlocations'], componentHealth: true })(
    rest,
    path,
    context,
  );
  if (followermemory !== undefined) {
    const field = `${path}.followermemory`,
      saved = object(followermemory, field, ['id', 'char', 'lost']);
    if (saved.lost !== undefined && saved.lost !== true) {
      fail(`${field}.lost`, 'expected true');
    }
    components.followermemory = {
      id: string(saved.id, `${field}.id`),
      ...(saved.char === undefined ? {} : { char: string(saved.char, `${field}.char`) }),
      ...(saved.lost === undefined ? {} : { lost: true as const }),
    };
  }
  return components;
};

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
/** gargoyles.lua has no OnSave: the workable, whose maxwork is unset (-1), savedrotation, and a pig's name save. */
const gargoyle: PrefabComponentParser = (value, path, context) => {
  const { named } = GARGOYLE_CONFIGS[context.prefab as GargoyleId];
  const { workable, ...rest } = object(value, path, ['workable', 'savedrotation', ...(named ? ['named'] : [])]);
  const components = componentParser({ keys: ['savedrotation', 'named'] })(rest, path, context);
  if (workable !== undefined) {
    components.workable = statueWorkable(workable, `${path}.workable`, -1);
  }
  return components;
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
type ChildSpawnerRecord = NonNullable<ReturnType<PrefabComponentParser>['childspawner']>;
type ChildSpawnerTimersRecord = NonNullable<ReturnType<PrefabComponentParser>['worldsettingstimer']>;
/** ChildSpawner:OnSave; `linked` records also name the children outside and keep the spawn and regen state. */
const childSpawnerState = (
  value: unknown,
  p: string,
  maxChildren: number,
  maxEmergency: number,
  linked: boolean,
): ChildSpawnerRecord => {
  const states = ['spawning', 'regening', 'queued_spawn'] as const;
  const delays = ['timetonextspawn', 'timetonextregen'] as const;
  const child = object(value, p, [
    'childreninside',
    'childrenoutside',
    'emergencychildreninside',
    ...(linked
      ? [...states, ...delays, 'emergencychildrenoutside', 'otherchildreninside', 'otheremergencychildreninside']
      : []),
  ]);
  const children = array(child.childrenoutside, `${p}.childrenoutside`, linked ? maxChildren : 0);
  const state: ChildSpawnerRecord = {
    childreninside: integer(child.childreninside, `${p}.childreninside`, 0, maxChildren),
    childrenoutside: children.map((id, index) => string(id, `${p}.childrenoutside[${index}]`)),
    ...(child.emergencychildreninside === undefined
      ? {}
      : {
          emergencychildreninside: integer(
            child.emergencychildreninside,
            `${p}.emergencychildreninside`,
            0,
            maxEmergency,
          ),
        }),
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
  for (const key of ['otherchildreninside', 'otheremergencychildreninside'] as const) {
    if (child[key] !== undefined) {
      state[key] = Object.fromEntries(
        Object.entries(child[key] as Record<string, unknown>).map(([prefab, count]) => [
          prefab,
          integer(count, `${p}.${key}.${prefab}`, 0),
        ]),
      );
    }
  }
  if (child.emergencychildrenoutside !== undefined) {
    const field = `${p}.emergencychildrenoutside`;
    state.emergencychildrenoutside = array(child.emergencychildrenoutside, field, maxEmergency).map((id, index) =>
      string(id, `${field}[${index}]`),
    );
  }
  return state;
};
/** WorldSettingsTimer:OnSave with the timers its entity makes. */
export const worldSettingsTimers = <Name extends string>(
  value: unknown,
  p: string,
  names: readonly Name[],
): WorldSettingsTimerSave<Name> => {
  const timer = object(value, p, ['timers']);
  const entries = object(timer.timers, `${p}.timers`, names);
  const timers: WorldSettingsTimerSave<Name>['timers'] = {};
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
  return { timers };
};
/** The two timers WorldSettings_ChildSpawner_* make. */
const childSpawnerTimers = (value: unknown, p: string): ChildSpawnerTimersRecord =>
  worldSettingsTimers(value, p, [CHILD_SPAWN_TIMER, CHILD_REGEN_TIMER]);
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
      result.childspawner = childSpawnerState(
        childspawner,
        `${path}.childspawner`,
        maxChildren,
        8,
        hailWork !== undefined,
      );
    }
    if (worldsettingstimer !== undefined) {
      result.worldsettingstimer = childSpawnerTimers(worldsettingstimer, `${path}.worldsettingstimer`);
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
 * spiderden.lua has no OnSave: health:OnSave is kept as the record's `{ current, maximum }`, and growable, childspawner,
 * worldsettingstimer, upgradeable, shaveable and bedazzlement save their own records.
 */
const spiderDen: PrefabComponentParser = (value, path) => {
  const { health, childspawner, worldsettingstimer, growable, upgradeable, shaveable, bedazzlement } = object(
    value,
    path,
    ['shaveable', 'health', 'childspawner', 'worldsettingstimer', 'growable', 'upgradeable', 'bedazzlement'],
  );
  const components: ReturnType<PrefabComponentParser> = {};
  if (shaveable !== undefined) {
    const p = `${path}.shaveable`;
    const prize = object(shaveable, p, ['prize_count']);
    components.shaveable = { prize_count: integer(prize.prize_count, `${p}.prize_count`) };
  }
  let stage: number | undefined;
  if (growable !== undefined) {
    const p = `${path}.growable`;
    const growth = object(growable, p, ['stage', 'time', 'sleeptime', 'usetimemultiplier']);
    stage = integer(growth.stage, `${p}.stage`, 1, 4);
    if (growth.usetimemultiplier !== undefined && growth.usetimemultiplier !== true) {
      fail(`${p}.usetimemultiplier`, 'expected true');
    }
    components.growable = {
      stage,
      ...(growth.time === undefined ? {} : { time: number(growth.time, `${p}.time`, 0, 19200) }),
      ...(growth.sleeptime === undefined ? {} : { sleeptime: number(growth.sleeptime, `${p}.sleeptime`, 0) }),
      ...(growth.usetimemultiplier === undefined ? {} : { usetimemultiplier: true }),
    };
  }
  if (health !== undefined) {
    const p = `${path}.health`;
    const h = object(health, p, ['current', 'maximum']);
    const maximum = number(h.maximum, `${p}.maximum`, 1);
    if (!SPIDERDEN_HEALTH.some(known => known === maximum)) {
      fail(`${p}.maximum`, 'expected a spider den stage maximum');
    }
    if (stage !== undefined && maximum !== SPIDERDEN_HEALTH[Math.min(stage, 3) - 1]) {
      fail(`${p}.maximum`, 'must match the growable stage');
    }
    components.health = { current: number(h.current, `${p}.current`, 0, maximum), maximum };
  }
  if (childspawner !== undefined) {
    components.childspawner = childSpawnerState(
      childspawner,
      `${path}.childspawner`,
      SPIDERDEN_MAX_SPIDERS,
      SPIDERDEN_MAX_EMERGENCY_WARRIORS,
      true,
    );
  }
  if (worldsettingstimer !== undefined) {
    components.worldsettingstimer = childSpawnerTimers(worldsettingstimer, `${path}.worldsettingstimer`);
  }
  if (bedazzlement !== undefined) {
    const p = `${path}.bedazzlement`;
    if (object(bedazzlement, p, ['bedazzled']).bedazzled !== true) {
      fail(`${p}.bedazzled`, 'expected true');
    }
    components.bedazzlement = { bedazzled: true };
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
/**
 * rock_ice.lua, rock_ice_temperature.lua and sharkboi_ice_hazard.lua OnSave: the stage, the one named timer and the
 * hail buildup, with rock_ice's remove_on_dryup or the others' savedscale.
 */
const rockIce =
  (timerName: string, duration: number, field: 'remove_on_dryup' | 'savedscale'): PrefabComponentParser =>
  (value, path) => {
    const data = object(value, path, ['stage', 'timer', 'lunarhailbuildup', field]);
    const components: ReturnType<PrefabComponentParser> = {};
    if (data.stage !== undefined) {
      const stage = ROCK_ICE_STAGES.find(({ name }) => name === data.stage);
      components.stage = stage?.name ?? fail(`${path}.stage`, 'unknown ice stage');
    }
    if (data.timer !== undefined) {
      const p = `${path}.timer`;
      const timers = object(object(data.timer, p, ['timers']).timers, `${p}.timers`, [timerName]);
      components.timer = { timers: {} };
      if (timers[timerName] !== undefined) {
        const tp = `${p}.timers.${timerName}`;
        const timer = object(timers[timerName], tp, ['timeleft', 'paused', 'initial_time']);
        if (typeof timer.paused !== 'boolean') {
          fail(`${tp}.paused`, 'expected boolean');
        }
        components.timer.timers[timerName] = {
          timeleft: number(timer.timeleft, `${tp}.timeleft`, 0, duration),
          paused: timer.paused,
          initial_time: number(timer.initial_time, `${tp}.initial_time`, 0, duration),
        };
      }
    }
    if (data.lunarhailbuildup !== undefined) {
      const p = `${path}.lunarhailbuildup`;
      const hail = object(data.lunarhailbuildup, p, ['workleft', 'buildupcurrent']);
      components.lunarhailbuildup = {
        ...(hail.workleft === undefined
          ? {}
          : { workleft: number(hail.workleft, `${p}.workleft`, 0, LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_LARGE) }),
        ...(hail.buildupcurrent === undefined
          ? {}
          : { buildupcurrent: number(hail.buildupcurrent, `${p}.buildupcurrent`, 0, 1) }),
      };
    }
    if (data.remove_on_dryup !== undefined) {
      if (typeof data.remove_on_dryup !== 'boolean') {
        fail(`${path}.remove_on_dryup`, 'expected boolean');
      }
      components.remove_on_dryup = data.remove_on_dryup;
    }
    if (data.savedscale !== undefined) {
      const p = `${path}.savedscale`;
      const scale = object(data.savedscale, p, ['x', 'y', 'z']);
      components.savedscale = Object.fromEntries(
        Object.entries(scale)
          .filter(([, size]) => size !== undefined)
          .map(([axis, size]) => [axis, number(size, `${p}.${axis}`, 0)]),
      );
    }
    return components;
  };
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
  const { childspawner, worldsettingstimer } = object(value, path, ['childspawner', 'worldsettingstimer']);
  return {
    ...(childspawner === undefined
      ? {}
      : { childspawner: nightmareChildren(childspawner, `${path}.childspawner`, NIGHTMARELIGHT_MAXCHILDREN) }),
    ...(worldsettingstimer === undefined
      ? {}
      : { worldsettingstimer: childSpawnerTimers(worldsettingstimer, `${path}.worldsettingstimer`) }),
  };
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
    components.worldsettingstimer = childSpawnerTimers(worldsettingstimer, `${path}.worldsettingstimer`);
  }
  return components;
};
/**
 * nightmarefissure.lua: childspawner and its timers, the dreadstone work workable.savestate writes, OnSave's temp and
 * fissure_grottowar's war_home.
 */
const fissure: PrefabComponentParser = (value, path, context) => {
  const { childspawner, worldsettingstimer, workable, temp, ...rest } = object(value, path, [
    'childspawner',
    'worldsettingstimer',
    'workable',
    'temp',
    'knownlocations',
  ]);
  const components: EntityPersistData = componentParser({ keys: ['knownlocations'] })(rest, path, context);
  if (childspawner !== undefined) {
    components.childspawner = nightmareChildren(
      childspawner,
      `${path}.childspawner`,
      FISSURE_CONFIG.childSpawner.maxChildren,
    );
  }
  if (worldsettingstimer !== undefined) {
    components.worldsettingstimer = childSpawnerTimers(worldsettingstimer, `${path}.worldsettingstimer`);
  }
  if (temp !== undefined) {
    if (temp !== true) {
      fail(`${path}.temp`, 'expected true');
    }
    components.temp = true;
  }
  if (workable !== undefined) {
    const p = `${path}.workable`;
    const work = object(workable, p, ['workleft', 'maxwork']);
    components.workable = {
      workleft: number(work.workleft, `${p}.workleft`, 0, FISSURE_CONFIG.workable.maxWork),
      maxwork: number(work.maxwork, `${p}.maxwork`, FISSURE_CONFIG.workable.maxWork, FISSURE_CONFIG.workable.maxWork),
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
const pocketWatchPortalTimer = componentParser({ keys: ['timer'], timers: PORTAL_ENTRANCE_TIMERS });
/** pocketwatch_portal.lua portal_entrance_fn: its timers and teleporter. Its exit does not persist. */
const pocketWatchPortal: PrefabComponentParser = (value, path, context) => {
  const { teleporter, ...rest } = object(value, path, ['teleporter', 'timer']);
  return {
    ...pocketWatchPortalTimer(rest, path, context),
    ...(teleporter === undefined ? {} : wormhole({ teleporter }, path, context)),
  };
};
const archiveStatue = componentParser({ keys: ['archiveProp'], archivePropVariants: 4 });
const archiveRune = componentParser({ keys: ['archiveProp'], archivePropVariants: 3, archiveStoryLines: 5 });
/**
 * farm_plants.lua OnSave's own fields under `farmPlant`, and the records of growable, farmplantstress, farmsoildrinker
 * and farmplanttendable.
 */
const farmPlant: PrefabComponentParser = (value, path, context) => {
  const {
    growable,
    farmplantstress,
    farmsoildrinker,
    farmplanttendable,
    farmPlant: own,
    knownlocations,
  } = object(value, path, [
    'knownlocations',
    'growable',
    'farmplantstress',
    'farmsoildrinker',
    'farmplanttendable',
    'farmPlant',
  ]);
  const flag = (field: unknown, at: string): boolean => {
    if (field !== undefined && field !== true) {
      fail(at, 'expected true');
    }
    return field === true;
  };
  const optional = <Key extends string>(field: unknown, key: Key, at: string, min: number, max?: number) =>
    (field === undefined ? {} : { [key]: number(field, `${at}.${key}`, min, max) }) as Partial<Record<Key, number>>;
  // herdmember.lua's herd location.
  const components: EntityPersistData = componentParser({ keys: ['knownlocations'] })(
    knownlocations === undefined ? {} : { knownlocations },
    path,
    context,
  );
  if (growable !== undefined) {
    const p = `${path}.growable`;
    const { stage, time, sleeptime } = object(growable, p, ['stage', 'time', 'sleeptime']);
    components.growable = {
      stage: integer(stage, `${p}.stage`, 1, 6),
      ...optional(time, 'time', p, 0),
      ...optional(sleeptime, 'sleeptime', p, 0),
    };
  }
  if (farmplantstress !== undefined) {
    const p = `${path}.farmplantstress`;
    const { final_stress_state, stress_points, stressors } = object(farmplantstress, p, [
      'final_stress_state',
      'stress_points',
      'stressors',
    ]);
    const names = ['nutrients', 'moisture', 'killjoys', 'family', 'overcrowding', 'season', 'happiness'];
    const saved = object(stressors, `${p}.stressors`, names);
    components.farmplantstress = {
      ...(final_stress_state === undefined
        ? {}
        : { final_stress_state: integer(final_stress_state, `${p}.final_stress_state`, 1, 4) as 1 | 2 | 3 | 4 }),
      stress_points: integer(stress_points, `${p}.stress_points`),
      stressors: Object.fromEntries(
        Object.entries(saved).map(([name, stressed]) => [
          name,
          typeof stressed === 'boolean' ? stressed : fail(`${p}.stressors.${name}`, 'expected boolean'),
        ]),
      ),
    };
  }
  if (farmsoildrinker !== undefined) {
    const p = `${path}.farmsoildrinker`;
    const { time, timer_start_time } = object(farmsoildrinker, p, ['time', 'timer_start_time']);
    const { dry, wet } = object(time, `${p}.time`, ['dry', 'wet']);
    components.farmsoildrinker = {
      time: { ...optional(dry, 'dry', `${p}.time`, 0), ...optional(wet, 'wet', `${p}.time`, 0) },
      ...optional(timer_start_time, 'timer_start_time', p, 0),
    };
  }
  if (farmplanttendable !== undefined) {
    const p = `${path}.farmplanttendable`;
    const { tendable } = object(farmplanttendable, p, ['tendable']);
    if (tendable !== undefined && typeof tendable !== 'boolean') {
      fail(`${p}.tendable`, 'expected boolean');
    }
    components.farmplanttendable = { ...(tendable === undefined ? {} : { tendable: tendable as boolean }) };
  }
  if (own !== undefined) {
    const p = `${path}.farmPlant`;
    const { is_oversized, no_oversized, long_life, scale, identified_plant_type, magicgrowthtime, magic_tending } =
      object(own, p, [
        'is_oversized',
        'no_oversized',
        'long_life',
        'scale',
        'identified_plant_type',
        'magicgrowthtime',
        'magic_tending',
      ]);
    if (
      identified_plant_type !== undefined &&
      // pickfarmplant (farm_plants.lua:134-146) also draws from weed_defs.lua.
      identified_plant_type !== WEED_FORGETMELOTS_ID &&
      !FARM_PLANT_IDS.some(id => id === identified_plant_type && id !== FARM_PLANT_RANDOMSEED_ID)
    ) {
      fail(`${p}.identified_plant_type`, 'expected a farm plant or weed');
    }
    components.farmPlant = {
      ...(flag(is_oversized, `${p}.is_oversized`) ? { is_oversized: true } : {}),
      ...(flag(no_oversized, `${p}.no_oversized`) ? { no_oversized: true } : {}),
      ...(flag(long_life, `${p}.long_life`) ? { long_life: true } : {}),
      // MakeStressCheckpoint: 0.86 or 0.93, plus up to 0.07.
      ...optional(scale, 'scale', p, 0.86, 1),
      ...(identified_plant_type === undefined ? {} : { identified_plant_type: identified_plant_type as string }),
      ...optional(magicgrowthtime, 'magicgrowthtime', p, 0),
      ...(flag(magic_tending, `${p}.magic_tending`) ? { magic_tending: true } : {}),
    };
  }
  return components;
};
const farmSoil = componentParser({ keys: ['farmSoil'] });
const farmDebris = componentParser({ keys: ['farmDebris'] });
const building = componentParser({ keys: ['building'] });
const storage = componentParser({ keys: ['building', 'container'] });
const burntBuilding = componentParser({ keys: ['building'], burntStructure: true });
const burntStorage = componentParser({ keys: ['building', 'container'], burntStructure: true });
/** icebox.lua has no OnSave: the container and MakeSnowCovered's hail buildup save their own records. */
const iceBox = componentParser({
  keys: ['building', 'container', 'lunarhailbuildup'],
  lunarHailWork: LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_MEDIUM,
});
/** saltbox.lua has no OnSave: the container and MakeSnowCovered's hail buildup save their own records. */
const saltBox = componentParser({
  keys: ['building', 'container', 'lunarhailbuildup'],
  lunarHailWork: SALTBOX_CONFIG.lunarHail.totalWork,
});
/** mushroom_light.lua onsave writes burnt; MakeSnowCovered's hail buildup and the container save their own records. */
const mushroomLight = componentParser({
  keys: ['building', 'container', 'lunarhailbuildup'],
  burntStructure: true,
  lunarHailWork: LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_MEDIUM,
});
/** ocean_trawler.lua onsave writes burnt; oceantrawler.lua its own record, which a burnt one keeps. */
const oceanTrawler: PrefabComponentParser = (value, path, context) => {
  const { oceantrawler, ...rest } = object(value, path, ['building', 'container', 'lunarhailbuildup', 'oceantrawler']);
  const components = mushroomLight(rest, path, context);
  if (oceantrawler !== undefined) {
    const p = `${path}.oceantrawler`;
    const data = object(oceantrawler, p, ['lowered', 'elapsedsleeptime', 'overflowfish', 'fishescaped']);
    const { lowered, fishescaped } = data;
    if (typeof lowered !== 'boolean' || typeof fishescaped !== 'boolean') {
      return fail(p, 'expected boolean lowered and fishescaped');
    }
    components.oceantrawler = {
      lowered,
      elapsedsleeptime: number(data.elapsedsleeptime, `${p}.elapsedsleeptime`),
      overflowfish: array(data.overflowfish, `${p}.overflowfish`).map((v, i) => {
        const at = `${p}.overflowfish[${i}]`;
        const fish = string(v, at);
        // Raising the net spawns each of them.
        return Object.hasOwn(context.catalog.items, fish) ? fish : fail(at, `unsupported item ${fish}`);
      }),
      fishescaped,
    };
  }
  return components;
};
const sculptingTable = componentParser({ keys: ['building', 'sculptingtable', 'craftingstation'] });
const birdcage = componentParser({
  keys: ['building', 'CAGE_STATE', 'bird_type', 'occupiable', 'inventory', 'lunarhailbuildup'],
  lunarHailWork: BIRDCAGE_CONFIG.lunarHail.totalWork,
});
const lightningRod = componentParser({ keys: ['building', 'lightningrod'] });
const firepit = componentParser({ keys: ['building', 'firepit'] });
/** campfire.lua OnSave writes queued_charcoal; fueled.lua saves a level other than full. */
const campfire = componentParser({
  keys: ['building', 'fueled', 'queued_charcoal'],
  maxFuel: CAMPFIRE_CONFIG.fueled.maxfuel,
});
/** firesuppressor.lua onsave writes burnt, which it never is; machine.lua its switch and fueled.lua a level other than full. */
const firesuppressor = componentParser({ keys: ['building', 'fueled', 'machine'], maxFuel: FIRESUPPRESSOR_FUEL_MAX });
/** `{ [key]: number }` when saved, to spread into the parsed state. */
const optional = <Key extends string>(value: unknown, key: Key, path: string, min: number, max?: number) =>
  (value === undefined ? {} : { [key]: number(value, `${path}.${key}`, min, max) }) as { [K in Key]?: number };
/** A flag that Lua writes only when it is set. */
const flag = (value: unknown, path: string): boolean => {
  if (value !== undefined && value !== true) {
    fail(path, 'expected true');
  }
  return value === true;
};
/** winona_battery_low.lua OnSave: its fuel is fueled.lua's, which a burnt one no longer has. */
const winonaBatteryLow: PrefabComponentParser = (value, path, context) => {
  const { winonaBatteryLow: own, ...rest } = object(value, path, ['building', 'fueled', 'winonaBatteryLow']);
  const components = componentParser({
    keys: ['building', 'fueled'],
    burntStructure: true,
    maxFuel: WINONA_BATTERY_LOW_FUEL_MAX,
  })(rest, path, context);
  if (own !== undefined) {
    const p = `${path}.winonaBatteryLow`;
    if (components.building?.burnt) {
      fail(p, 'a burnt generator saves nothing else');
    }
    const saved = object(own, p, ['nightmare', 'horror', 'noidledrain', 'efficiency', 'engineerid']);
    components.winonaBatteryLow = {
      ...optional(saved.nightmare, 'nightmare', p, 0, WINONA_BATTERY_LOW_FUEL_MAX),
      ...optional(saved.horror, 'horror', p, 0, WINONA_BATTERY_LOW_FUEL_MAX),
      ...(flag(saved.noidledrain, `${p}.noidledrain`) ? { noidledrain: true } : {}),
      ...(saved.efficiency === undefined ? {} : { efficiency: integer(saved.efficiency, `${p}.efficiency`, 1, 3) }),
      ...(saved.engineerid === undefined ? {} : { engineerid: string(saved.engineerid, `${p}.engineerid`) }),
    };
  }
  return components;
};
/** winona_spotlight.lua OnSave: destroyed alone, a burnt one's heading, or where it points and its power and skills. */
const winonaSpotlight: PrefabComponentParser = (value, path, context) => {
  const { winonaSpotlight: own, ...rest } = object(value, path, ['building', 'winonaSpotlight']);
  const components = burntBuilding(rest, path, context);
  if (own !== undefined) {
    const p = `${path}.winonaSpotlight`;
    const saved = object(own, p, ['lightdist', 'lightdir', 'power', 'heated', 'ranged', 'engineerid', 'destroyed']);
    const keys = Object.keys(saved);
    if (saved.destroyed !== undefined && keys.length > 1) {
      fail(p, 'a destroyed spotlight saves nothing else');
    }
    if (components.building?.burnt && keys.some(key => key !== 'lightdir')) {
      fail(p, 'a burnt spotlight saves only its heading');
    }
    components.winonaSpotlight = {
      ...optional(saved.lightdist, 'lightdist', p, 0, 26),
      ...optional(saved.lightdir, 'lightdir', p, -180, 180),
      ...optional(saved.power, 'power', p, 0),
      ...(flag(saved.heated, `${p}.heated`) ? { heated: true } : {}),
      ...(flag(saved.ranged, `${p}.ranged`) ? { ranged: true } : {}),
      ...(saved.engineerid === undefined ? {} : { engineerid: string(saved.engineerid, `${p}.engineerid`) }),
      ...(flag(saved.destroyed, `${p}.destroyed`) ? { destroyed: true } : {}),
    };
  }
  return components;
};
/** nightlight.lua has no OnSave; fueled.lua saves a level other than full. */
const nightlight = componentParser({ keys: ['building', 'fueled'], maxFuel: NIGHT_LIGHT_FUEL_MAX });
/** resurrectionstatue.lua onsave writes burnt; attunable.lua the userids linked to it, which a burnt one has lost. */
const resurrectionStatue: PrefabComponentParser = (value, path, context) => {
  const { attunable, ...rest } = object(value, path, ['building', 'lunarhailbuildup', 'attunable']);
  const components = componentParser({
    keys: ['building', 'lunarhailbuildup'],
    burntStructure: true,
    lunarHailWork: LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_MEDIUM,
  })(rest, path, context);
  if (attunable !== undefined) {
    const field = `${path}.attunable`;
    const { links } = object(attunable, field, ['links']);
    if (!Array.isArray(links) || !links.length) {
      return fail(`${field}.links`, 'expected userids');
    }
    components.attunable = { links: links.map((userid, i) => string(userid, `${field}.links[${i}]`)) };
  }
  return components;
};
const moonbase = componentParser({ keys: ['building', 'workable', 'moonbase'] });
/** furniture_chairs.lua OnSave writes only burnt (as building.burnt); savedrotation saves its own record. */
const woodChair = componentParser({ keys: ['building', 'savedrotation'], burntStructure: true });
/**
 * furniture_tables.lua OnSave writes burnt (as building.burnt) and controlled_burn, which only a burnable table has;
 * furnituredecortaker saves the entity ID of the item on it.
 */
const furnitureTable =
  (burnable: boolean): PrefabComponentParser =>
  (value, path, context) => {
    const { furnituredecortaker, controlled_burn, ...rest } = object(value, path, [
      'building',
      'savedrotation',
      'furnituredecortaker',
      ...(burnable ? ['controlled_burn'] : []),
    ]);
    const components = componentParser({
      keys: ['building', 'savedrotation'],
      ...(burnable ? { burntStructure: true } : {}),
    })(rest, path, context);
    if (furnituredecortaker !== undefined) {
      const at = `${path}.furnituredecortaker`;
      const { item_guid } = object(furnituredecortaker, at, ['item_guid']);
      components.furnituredecortaker = { item_guid: string(item_guid, `${at}.item_guid`) };
    }
    if (controlled_burn !== undefined) {
      components.controlled_burn = controlled_burn === true || fail(`${path}.controlled_burn`, 'expected true');
    }
    return components;
  };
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
/** tent.lua's two prefabs, by their uses. */
const tent = (finiteUses: number) =>
  componentParser({
    keys: ['building', 'finiteuses', 'lunarhailbuildup'],
    finiteUses,
    burntStructure: true,
    lunarHailWork: LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_LARGE,
  });
/** cookpot.lua onsave writes burnt; the stewer, the container and MakeSnowCovered's hail save their own records. */
const cookPot = componentParser({
  keys: ['building', 'container', 'stewer', 'lunarhailbuildup'],
  burntStructure: true,
  lunarHailWork: COOKPOT_CONFIG.lunarHail.totalWork,
});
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
  WARDROBE_ID,
  PIG_HEAD_ID,
  MERM_HEAD_ID,
  ...RESEARCH_LAB_IDS,
] as const;
/** beequeenhive.lua: the workable's savestate and timer.lua's hiveregen task, there only while work comes back. */
const beeQueenHiveTimer = componentParser({
  keys: ['timer'],
  // A hive that grew back small waits longer for its first work (OnHiveGrowthTimer).
  timers: { [BEEQUEENHIVEGROWN_CONFIG.regen.timer]: BEEQUEENHIVE_CONFIG.shortHive.regen },
});
const beeQueenHiveComponents: PrefabComponentParser = (value, path, context) => {
  const { workable, ...rest } = object(value, path, ['workable', 'timer']);
  const components = beeQueenHiveTimer(rest, path, context);
  if (workable !== undefined) {
    components.workable = statueWorkable(workable, `${path}.workable`, BEEQUEENHIVEGROWN_CONFIG.maxWork);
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

/** ruinsrelic.lua's furniture saves nothing of its own; smashables.lua's relics save rubble and health. */
function ruinsRelicParser(id: RuinsRelicId): PrefabComponentParser {
  const replica = isRelicReplica(id);
  return (value, path) => {
    const data = object(value, path, ['ruinsRelic', ...(replica ? [] : ['health'])]);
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
/** chester_eyebone.lua OnSave: the eyebone state and the remaining Chester respawn; leader.lua's follower, Chester. */
const eyebone: PrefabComponentParser = (value, path, context) => {
  const components = context.item(value, path, context.prefab, ['EyeboneState', 'respawntimeremaining', 'leader']);
  const leader = field(value, 'leader');
  if (leader !== undefined) {
    components.leader = leaderFollowers(leader, `${path}.leader`);
  }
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
/** beefalo.lua OnSave: health.lua, knownlocations, periodicspawner, beard and the tendency and carrat. */
const beefalo = componentParser({
  keys: ['health', 'knownlocations', 'periodicspawner', 'beard', 'beefalo'],
  componentHealth: true,
});
/** beef_bell.lua OnSave: the bonded beefalo's GetSaveRecord, where it stands. */
const beefBell: PrefabComponentParser = (value, path, context) => {
  const components = context.item(value, path, context.prefab, ['beef_record']);
  const record = field(value, 'beef_record');
  if (record !== undefined) {
    const p = `${path}.beef_record`;
    const o = object(record, p, ['id', 'prefab', 'components', 'x', 'z']);
    const prefab = choice(o.prefab, `${p}.prefab`, [BEEFALO_CONFIG.prefab]);
    components.beef_record = {
      id: string(o.id, `${p}.id`),
      prefab,
      components: beefalo(o.components, `${p}.components`, { ...context, prefab }),
      x: number(o.x, `${p}.x`),
      z: number(o.z, `${p}.z`),
    };
  }
  return components;
};
/** hutch_fishbowl.lua OnSave: the remaining Hutch respawn (at most HUTCH_RESPAWN_TIME); leader.lua's follower, Hutch. */
const fishbowl: PrefabComponentParser = (value, path, context) => {
  const components = context.item(value, path, context.prefab, ['respawntimeremaining', 'leader']);
  const leader = field(value, 'leader');
  if (leader !== undefined) {
    components.leader = leaderFollowers(leader, `${path}.leader`);
  }
  const remaining = field(value, 'respawntimeremaining');
  if (remaining !== undefined) {
    components.respawntimeremaining = number(remaining, `${path}.respawntimeremaining`, 0, 480);
  }
  return components;
};
/**
 * fruitfly.lua fruitfn OnSave: deadchild of a fruit whose fly died, leader.lua's follower (the friendly fruit fly), and the
 * perishable OnLoseChild adds to a dead fruit: SetPerishTime(PERISH_FAST) without StartPerishing, so saved paused.
 */
const fruitflyfruit: PrefabComponentParser = (value, path, context) => {
  // The generic item record has no perishable for an item that does not perish from its spawn; context.item checks the
  // rest strictly.
  const perishable = field(value, 'perishable');
  const rest =
    perishable === undefined
      ? value
      : Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([key]) => key !== 'perishable'));
  const components = context.item(rest, path, context.prefab, ['deadchild', 'leader']);
  const leader = field(value, 'leader');
  if (leader !== undefined) {
    components.leader = leaderFollowers(leader, `${path}.leader`);
  }
  const deadchild = field(value, 'deadchild');
  if (deadchild !== undefined) {
    if (deadchild !== true) {
      fail(`${path}.deadchild`, 'expected true');
    }
    components.deadchild = true;
  }
  if (perishable !== undefined) {
    if (!components.deadchild) {
      fail(`${path}.perishable`, 'only a dead fruit is perishable');
    }
    const saved = object(perishable, `${path}.perishable`, ['time', 'paused']);
    if (saved.paused !== true) {
      fail(`${path}.perishable.paused`, 'expected true');
    }
    components.perishable = {
      time: number(saved.time, `${path}.perishable.time`, 0, FRUITFLYFRUIT_CONFIG.dead.perishTime),
      paused: true,
    };
  }
  return components;
};
// spider.lua create_water: create_common's item record, and timer.lua's eat_cooldown (SGspider_water's eat,
// SPIDER_WATER_EATCD) and investigating (oceanvine_cocoon.lua, SPIDER_WATER_INVESTIGATETIMEBASE + 5 * math.random()).
const spiderWaterTimer = componentParser({
  keys: ['timer'],
  timers: { eat_cooldown: SPIDER_WATER_CONFIG.eatCooldown, investigating: 15 + 5 },
});
const spiderWater: PrefabComponentParser = (value, path, context) => {
  const components = context.item(value, path, context.prefab, ['timer']);
  const timer = field(value, 'timer');
  if (timer !== undefined) {
    components.timer = spiderWaterTimer({ timer }, path, context).timer;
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

const { growTime: WEED_GROW_TIME, spread: WEED_SPREAD } = WEED_FORGETMELOTS_CONFIG.def;
/** growable.lua and timer.lua of a weed: OnTrySpread doubles the spread's minimum after a new weed (Lua 329-332). */
const weedGrowth = componentParser({
  keys: ['growable', 'timer'],
  growthStages: 4,
  growthTime: Math.max(...Object.values(WEED_GROW_TIME).map(([, max]) => max)),
  timers: { spread: WEED_SPREAD.time_min * 2 + WEED_SPREAD.time_var },
});
/** weed_plants.lua OnSave, with the growable, timer, farmsoildrinker and farmplanttendable records. */
const weedPlant: PrefabComponentParser = (value, path, context) => {
  const { from_seed, mature, magicgrowthtime, magic_tending, farmsoildrinker, farmplanttendable, ...growth } = object(
    value,
    path,
    [
      'growable',
      'timer',
      'from_seed',
      'mature',
      'magicgrowthtime',
      'magic_tending',
      'farmsoildrinker',
      'farmplanttendable',
    ],
  );
  const components = weedGrowth(growth, path, context);
  for (const [key, flag] of Object.entries({ from_seed, mature, magic_tending })) {
    if (flag !== undefined && typeof flag !== 'boolean') {
      fail(`${path}.${key}`, 'expected a boolean');
    }
  }
  if (from_seed !== undefined) {
    components.from_seed = from_seed === true;
  }
  if (mature !== undefined) {
    components.mature = mature === true;
  }
  if (magicgrowthtime !== undefined) {
    components.magicgrowthtime = number(magicgrowthtime, `${path}.magicgrowthtime`, 0);
  }
  if (magic_tending !== undefined) {
    components.magic_tending = magic_tending === true;
  }
  if (farmsoildrinker !== undefined) {
    const p = `${path}.farmsoildrinker`,
      drinker = object(farmsoildrinker, p, ['time', 'timer_start_time']),
      time = object(drinker.time, `${p}.time`, ['dry', 'wet']);
    components.farmsoildrinker = {
      time: {
        ...(time.dry === undefined ? {} : { dry: number(time.dry, `${p}.time.dry`, 0) }),
        ...(time.wet === undefined ? {} : { wet: number(time.wet, `${p}.time.wet`, 0) }),
      },
      ...(drinker.timer_start_time === undefined
        ? {}
        : { timer_start_time: number(drinker.timer_start_time, `${p}.timer_start_time`, 0) }),
    };
  }
  if (farmplanttendable !== undefined) {
    const p = `${path}.farmplanttendable`,
      { tendable } = object(farmplanttendable, p, ['tendable']);
    if (typeof tendable !== 'boolean') {
      fail(`${p}.tendable`, 'expected a boolean');
    }
    components.farmplanttendable = { tendable: tendable === true };
  }
  return components;
};

const WORLD_PREFAB_DEFINITIONS = {
  farmPlow: describePrefabs(farmRegistration.families.farmPlow, componentParser({ keys: ['farmPlow'] })),
  farmPlants: describePrefabs(farmPlantRegistration.families.farmPlants, farmPlant),
  farmDecor: describePrefabs(farmRegistration.families.farmDecor, {
    farm_soil: farmSoil,
    farm_soil_debris: farmDebris,
  }),
  weedPlants: describePrefabs(
    weedPlantRegistration.families.weedPlants,
    weedPlant,
    WEED_FORGETMELOTS_ART.buildArchives.map(build => ({ animation: WEED_FORGETMELOTS_ART.animationArchive, build })),
  ),
  // forgetmelots.lua's respawner has no art and only its timer saves.
  weedRespawners: describePrefabs(
    forgetmelotsRegistration.families.weedRespawners,
    componentParser({ keys: ['timer'], timers: { regenover: FORGETMELOTS_RESPAWNER_MAX } }),
  ),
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
  // atrium_statue.lua has no OnSave of its own; savedrotation saves the facing one's record.
  atriumStatues: describePrefabs(atriumStatueRegistration.families.atriumStatues, empty, ['atrium_statue.zip']),
  atriumStatuesFacing: describePrefabs(
    atriumStatueRegistration.families.atriumStatuesFacing,
    componentParser({ keys: ['savedrotation'] }),
    ['atrium_statue.zip'],
  ),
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
    ...STATUE_MARBLE_CONFIG.typeIds.map(typeid => `${STATUE_MARBLE_CONFIG.typeBuilds[typeid]}.zip`),
  ]),
  statueMaxwells: describePrefabs(statueMaxwellRegistration.families.statueMaxwells, statueMaxwell, [
    STATUEMAXWELL_CONFIG.archive,
    STATUEMAXWELL_CONFIG.build,
    STATUEMAXWELL_CONFIG.vineBuild,
  ]),
  sculptures: describePrefabs(sculptureRegistration.families.sculptures, sculpture, [
    SCULPTURE_KNIGHTBODY_CONFIG.archive,
  ]),
  gargoyles: describePrefabs(
    gargoyleRegistration.families.gargoyles,
    gargoyle,
    Object.fromEntries(
      Object.entries(GARGOYLE_CONFIGS).map(([id, { archives, build }]) => [
        id,
        [{ animation: archives[0], build: `${build}.zip` }],
      ]),
    ) as never,
  ),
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
      [ICE_BOX_ID]: iceBox,
      [SALT_BOX_ID]: saltBox,
      ...mapPrefabs(MUSHROOM_LIGHT_IDS, () => mushroomLight),
      [OCEAN_TRAWLER_ID]: oceanTrawler,
      [SCULPTING_TABLE_ID]: sculptingTable,
      [BIRDCAGE_ID]: birdcage,
      [TENT_ID]: tent(TENT_USES),
      [SIESTAHUT_ID]: tent(SIESTA_CANOPY_USES),
      [MOONBASE_ID]: moonbase,
      [WOOD_CHAIR_ID]: woodChair,
      ...mapPrefabs(FURNITURE_TABLE_IDS, id => furnitureTable(BURNABLE_TABLE_IDS.includes(id))),
      [SEWING_MANNEQUIN_ID]: sewingMannequin,
      ...mapPrefabs(PUNCHINGBAG_IDS, () => punchingBag),
      // rabbithouse.lua OnSave writes only burnt (as building.burnt). spawner.lua's child (bunnyman) is not ported, so a
      // project record never carries spawner state.
      [RABBITHOUSE_ID]: burntBuilding,
      [LIGHTNING_ROD_ID]: lightningRod,
      [FIRE_PIT_ID]: firepit,
      [FIRESUPPRESSOR_ID]: firesuppressor,
      [WINONA_BATTERY_LOW_ID]: winonaBatteryLow,
      [WINONA_SPOTLIGHT_ID]: winonaSpotlight,
      [CAMPFIRE_ID]: campfire,
      [NIGHT_LIGHT_ID]: nightlight,
      [RESURRECTIONSTATUE_ID]: resurrectionStatue,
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
  beefalos: describePrefabs(beefaloRegistration.families.beefalos, beefalo),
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
  herds: describePrefabs(
    herdRegistration.families.herds,
    componentParser({ keys: ['herd', 'mood', 'periodicspawner'], periodicMax: ROCKY_CONFIG.tuning.ROCKY_SPAWN_DELAY }),
  ),
  // books.lua book_horticulture_spell_OnSave: the plants' entity IDs, of which the ones gone by then are skipped.
  bookHorticultureSpells: describePrefabs(
    bookHorticultureSpellRegistration.families.bookHorticultureSpells,
    (value, path) => {
      const { targets, count } = object(value, path, ['targets', 'count']);
      return {
        targets: array(targets, `${path}.targets`).map((id, i) => string(id, `${path}.targets[${i}]`)),
        count: integer(count, `${path}.count`, 0, BOOK_GARDENING_UPGRADED_MAX_TARGETS),
      };
    },
  ),
  // rocky.lua onsave (its colour), scaler.lua, health, inventory, when it last ate, its herd's place and its boulder cooldown.
  rockies: describePrefabs(
    rockyRegistration.families.rockies,
    (value, path, context) => {
      const { colour, scaler, ...rest } = object(value, path, [
        'health',
        'inventory',
        'eater',
        'knownlocations',
        'timer',
        'colour',
        'scaler',
      ]);
      const components = componentParser({
        keys: [
          'health',
          'inventory',
          'eater',
          'knownlocations',
          ...(rest.timer === undefined ? [] : ['timer' as const]),
        ],
        // rocky.lua 553: 15 + math.random() * 15.
        timers: { bouldercd: 30 },
        componentHealth: true,
        inventorySlots: 15,
        headEquipment: true,
      })(rest, path, context);
      if (colour !== undefined) {
        components.colour = integer(colour, `${path}.colour`, 1, ROCKY_CONFIG.colours.length);
      }
      if (scaler !== undefined) {
        const { scale } = object(scaler, `${path}.scaler`, ['scale']);
        const { ROCKY_MIN_SCALE, ROCKY_MAX_SCALE } = ROCKY_CONFIG.tuning;
        components.scaler = { scale: number(scale, `${path}.scaler.scale`, ROCKY_MIN_SCALE, ROCKY_MAX_SCALE) };
      }
      return components;
    },
    [{ animation: ROCKY_ART.animationArchive, build: ROCKY_ART.buildArchives[0] }],
  ),
  // merm.lua OnSave (wantstoteleport, mummy), mermcandidate.lua and the other components' OnSaves.
  merms: describePrefabs(
    mermRegistration.families.merms,
    (value, path, context) => {
      const { wantstoteleport, mummy, mermcandidate, ...rest } = object(value, path, [
        'health',
        'inventory',
        'named',
        'knownlocations',
        'eater',
        'timer',
        'wantstoteleport',
        'mummy',
        'mermcandidate',
      ]);
      const components = componentParser({
        keys: ['health', 'inventory', 'named', 'knownlocations', 'eater', 'timer'],
        componentHealth: true,
        inventorySlots: 15,
        headEquipment: true,
        // mermbrain.lua's facetime, merm.lua's dontfacetime and yotb_stager.lua's contest_panic.
        timers: {
          facetime: MERM_CONFIG.brain.FACETIME_BASE + MERM_CONFIG.brain.FACETIME_RAND,
          dontfacetime: 10,
          contest_panic: 8,
        },
      })(rest, path, context);
      for (const [key, flag] of Object.entries({ wantstoteleport, mummy })) {
        if (flag !== undefined) {
          if (flag !== true) {
            fail(`${path}.${key}`, 'expected true');
          }
          components[key as 'wantstoteleport' | 'mummy'] = true;
        }
      }
      if (mermcandidate !== undefined) {
        const p = `${path}.mermcandidate`;
        const saved = object(mermcandidate, p, ['calories', 'transformation_calories']);
        components.mermcandidate = {
          calories: number(saved.calories, `${p}.calories`, -Number.MAX_SAFE_INTEGER),
          transformation_calories: number(saved.transformation_calories, `${p}.transformation_calories`, 0),
        };
      }
      return components;
    },
    MERM_CONFIG.buildArchives.map(build => ({ animation: MERM_CONFIG.animationArchives[0], build })),
  ),
  bunnymen: describePrefabs(
    bunnymanRegistration.families.bunnymen,
    componentParser({
      keys: ['health', 'inventory', 'named', 'knownlocations', 'eater', 'timer', '_vampireinitialized', 'vampire'],
      componentHealth: true,
      inventorySlots: 15,
      headEquipment: true,
      timers: { forcenightmare: Number.MAX_SAFE_INTEGER },
    }),
    [BUNNYMAN_CONFIG.build, BUNNYMAN_CONFIG.override[2]].map(build => ({
      animation: BUNNYMAN_CONFIG.animations[0],
      build: `${build}.zip`,
    })),
  ),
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
  // pigman.lua's moon has no OnSave: the components save, with the moon base entitytracker holds.
  moonpigs: describePrefabs(
    pigmanRegistration.families.moonpigs,
    (value, path, context) => {
      const { entitytracker, ...rest } = object(value, path, [
        'health',
        'inventory',
        'named',
        'knownlocations',
        'eater',
        'entitytracker',
      ]);
      const components = componentParser({
        keys: ['health', 'inventory', 'named', 'knownlocations', 'eater'],
        componentHealth: true,
        inventorySlots: 15,
        headEquipment: true,
      })(rest, path, context);
      if (entitytracker !== undefined) {
        components.entitytracker = trackedEntities(entitytracker, `${path}.entitytracker`, ['moonbase']);
      }
      return components;
    },
    [{ animation: MOONPIG_CONFIG.animations[0], build: MOONPIG_CONFIG.buildArchive }],
  ),
  // slurtle.lua has no OnSave of its own: the components save, and lastmeal and stomach do not.
  slurtles: describePrefabs(
    slurtleRegistration.families.slurtles,
    componentParser({
      keys: ['health', 'knownlocations', 'inventory', 'eater', 'periodicspawner'],
      componentHealth: true,
      inventorySlots: 15,
      headEquipment: true,
      periodicMax: SLURTLE_CONFIG.periodicspawner.basetime + SLURTLE_CONFIG.periodicspawner.randtime,
    }),
    SLURTLE_ART.buildArchives.slice(0, 2).map(build => ({ animation: SLURTLE_ART.animationArchive, build })),
  ),
  // worm.lua has no OnSave of its own: the components save, and lastluretime does not.
  worms: describePrefabs(
    wormRegistration.families.worms,
    componentParser({
      keys: ['health', 'knownlocations', 'inventory', 'eater', 'pickable'],
      componentHealth: true,
      inventorySlots: 15,
      headEquipment: true,
      savesPickableInteraction: true,
    }),
    [{ animation: WORM_ART.animationArchive, build: WORM_ART.buildArchives[0] }],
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
        components.entitytracker = trackedEntities(entitytracker, `${path}.entitytracker`, ['home']);
      }
      return components;
    },
    FRUITDRAGON_ART.buildArchives
      .filter(build => build !== 'frozen.zip')
      .map(build => ({ animation: FRUITDRAGON_ART.animationArchive, build })),
  ),
  // deer.lua: health, its place in the herd, the growantler timer, and onsave's hasantler and migrating.
  deer: describePrefabs(
    deerRegistration.families.deer,
    (value, path, context) => {
      const { hasantler, migrating, ...rest } = object(value, path, [
        'health',
        'knownlocations',
        'timer',
        'hasantler',
        'migrating',
      ]);
      const components = componentParser({
        keys: ['health', 'knownlocations', 'timer'],
        componentHealth: true,
        // deer.lua 129: at most (1 + math.random()) days.
        timers: { growantler: 2 * DEER_CONFIG.dayTime },
      })(rest, path, context);
      if (hasantler !== undefined) {
        components.hasantler = choice(hasantler, `${path}.hasantler`, [1, 2, 3]);
      }
      if (migrating !== undefined) {
        if (migrating !== true) {
          fail(`${path}.migrating`, 'expected true');
        }
        components.migrating = true;
      }
      return components;
    },
    [{ animation: DEER_ART.animationArchive, build: DEER_ART.buildArchives[0] }],
  ),
  // deer.lua redfn and bluefn have no OnSave: health, the keeper with the place beside it, and the cooldown of the cast.
  gemDeer: describePrefabs(
    deerRegistration.families.gemDeer,
    (value, path, context) => {
      const { entitytracker, ...rest } = object(value, path, ['health', 'knownlocations', 'timer', 'entitytracker']);
      const components = componentParser({
        keys: ['health', 'knownlocations', 'timer'],
        componentHealth: true,
        // The longer of the two casts' cooldowns.
        timers: { deercast_cd: DEER_BLUE_CONFIG.cast.cooldown },
      })(rest, path, context);
      if (entitytracker !== undefined) {
        components.entitytracker = trackedEntities(entitytracker, `${path}.entitytracker`, ['keeper']);
      }
      return components;
    },
    [{ animation: DEER_ART.animationArchive, build: DEER_ART.buildArchives[0] }],
  ),
  // rook.lua: health, the home knownlocations remembers, and the player followermemory remembers.
  rooks: describePrefabs(rookRegistration.families.rooks, clockworkComponents, {
    rook: [{ animation: ROOK_ART.animationArchive, build: ROOK_ART.buildArchives[0] }],
    rook_nightmare: [{ animation: ROOK_NIGHTMARE_ART.animationArchive, build: ROOK_NIGHTMARE_ART.buildArchives[0] }],
  }),
  // bishop.lua: the same component saves as rook.lua.
  bishops: describePrefabs(bishopRegistration.families.bishops, clockworkComponents, {
    bishop: [{ animation: BISHOP_ART.animationArchive, build: BISHOP_ART.buildArchives[0] }],
    bishop_nightmare: [
      { animation: BISHOP_NIGHTMARE_ART.animationArchive, build: BISHOP_NIGHTMARE_ART.buildArchives[0] },
    ],
  }),
  // lavae.lua: health, the selfdestruct timer and the mother entitytracker holds.
  lavaes: describePrefabs(
    lavaeRegistration.families.lavaes,
    (value, path, context) => {
      const { entitytracker, ...rest } = object(value, path, ['health', 'timer', 'entitytracker']);
      const components = componentParser({
        keys: ['health', 'timer'],
        componentHealth: true,
        timers: { selfdestruct: 30 },
      })(rest, path, context);
      if (entitytracker !== undefined) {
        components.entitytracker = trackedEntities(entitytracker, `${path}.entitytracker`, ['mother']);
      }
      return components;
    },
    [{ animation: LAVAE_ART.animationArchive, build: LAVAE_ART.buildArchives[0] }],
  ),
  // fruitfly.lua friendlyfn: health is the only component that saves; follower.lua saves only a player leader.
  friendlyFruitFlies: describePrefabs(
    friendlyFruitFlyRegistration.families.friendlyFruitFlies,
    componentParser({ keys: ['health'], componentHealth: true }),
    [{ animation: FRIENDLYFRUITFLY_ART.animationArchive, build: FRIENDLYFRUITFLY_ART.buildArchives[0] }],
  ),
  // glommer.lua: health, periodicspawner's next glommerfuel and OnSave's ShouldLeaveWorld; follower.lua saves only a
  // player leader.
  glommers: describePrefabs(
    glommerRegistration.families.glommers,
    componentParser({
      keys: ['health', 'periodicspawner', 'ShouldLeaveWorld'],
      componentHealth: true,
      periodicMax: GLOMMER_FUEL_MAX_SECONDS,
    }),
    [{ animation: GLOMMER_ART.animationArchive, build: GLOMMER_ART.buildArchives[0] }],
  ),
  // lunarthrall_plant.lua: health, OnAttacked's targetswitched timer, the resistance freezable gained from freezing and
  // the plant it infests, which OnLoadPostPass infests again.
  lunarThrallPlants: describePrefabs(
    lunarThrallPlantRegistration.families.lunarThrallPlants,
    (value, path, context) => {
      const { entitytracker, freezable, ...rest } = object(value, path, [
        'health',
        'timer',
        'freezable',
        'entitytracker',
      ]);
      const components = componentParser({
        keys: ['health', 'timer'],
        componentHealth: true,
        timers: { targetswitched: LUNARTHRALL_PLANT_CONFIG.combat.targetSwitchTime },
      })(rest, path, context);
      if (freezable !== undefined) {
        const { extraresist } = object(freezable, `${path}.freezable`, ['extraresist']);
        components.freezable = { extraresist: number(extraresist, `${path}.freezable.extraresist`, 0) };
      }
      if (entitytracker !== undefined) {
        components.entitytracker = trackedEntities(entitytracker, `${path}.entitytracker`, ['targetplant']);
      }
      return components;
    },
    [{ animation: LUNARTHRALL_PLANT_ART.animationArchive, build: LUNARTHRALL_PLANT_ART.buildArchives[0] }],
  ),
  // fruitfly.lua fn and minifn: the lord also saves its home and the fruitflies it leads.
  lordFruitFlies: describePrefabs(
    lordFruitFlyRegistration.families.lordFruitFlies,
    (value, path, context) => {
      if (context.prefab !== LORDFRUITFLY_ID) {
        return componentParser({ keys: ['health'], componentHealth: true })(value, path, context);
      }
      const { leader, ...rest } = object(value, path, ['health', 'knownlocations', 'leader']);
      const components = componentParser({
        keys: ['health', 'knownlocations'],
        componentHealth: true,
        airborneLocations: true,
      })(rest, path, context);
      if (leader !== undefined) {
        components.leader = leaderFollowers(leader, `${path}.leader`);
      }
      return components;
    },
    [
      { animation: LORDFRUITFLY_ART.animationArchive, build: LORDFRUITFLY_ART.buildArchives[0] },
      { animation: FRUITFLY_ART.animationArchive, build: FRUITFLY_ART.buildArchives[0] },
    ],
  ),
  // lunarthrall_plant.lua's vines: inst.persists = false, so the plant and c_spawn make them and no save holds them.
  lunarThrallVines: describePrefabs(lunarThrallVineRegistration.families.lunarThrallVines, empty, [
    { animation: LUNARTHRALL_PLANT_VINE_ART.animationArchive, build: LUNARTHRALL_PLANT_VINE_ART.buildArchives[0] },
  ]),
  // shadowtentacle.lua: inst.persists = false, so ruins_bat and c_spawn make it and no save holds it.
  shadowtentacles: describePrefabs(shadowtentacleRegistration.families.shadowtentacles, empty, [
    { animation: SHADOWTENTACLE_ART.animationArchive, build: SHADOWTENTACLE_ART.buildArchives[0] },
  ]),
  // staff_tornado.lua: inst.persists = false, so the staff and c_spawn make it and no save holds it.
  tornadoes: describePrefabs(tornadoRegistration.families.tornadoes, empty, [TORNADO_ART.animationArchive]),
  // shadowthrall_horns.lua and shadowthrall_hands.lua have no OnSave: health, knownlocations and the team in
  // entitytracker save themselves.
  shadowthralls: describePrefabs(
    shadowThrallHornsRegistration.families.shadowthralls,
    shadowThrallComponents('hands', 'wings'),
    [SHADOWTHRALL_HORNS_ART.animationArchive, 'shadow_thrall_wings.zip'],
  ),
  shadowthrallhands: describePrefabs(
    shadowThrallHandsRegistration.families.shadowthrallhands,
    shadowThrallComponents('horns', 'wings'),
    [SHADOWTHRALL_HANDS_ART.animationArchive, 'shadow_thrall_wings.zip'],
  ),
  // shadow_leech.lua has no OnSave: health and the daywalker entitytracker holds, which OnLoadPostPass hands back to it.
  shadowLeeches: describePrefabs(
    shadowLeechRegistration.families.shadowLeeches,
    (value, path, context) => {
      const { entitytracker, ...rest } = object(value, path, ['health', 'entitytracker']);
      const components = componentParser({ keys: ['health'], componentHealth: true })(rest, path, context);
      if (entitytracker !== undefined) {
        components.entitytracker = trackedEntities(entitytracker, `${path}.entitytracker`, ['daywalker']);
      }
      return components;
    },
    [{ animation: SHADOW_LEECH_ART.animationArchive, build: SHADOW_LEECH_ART.buildArchives[0] }],
  ),
  // knight.lua: the same component saves as rook.lua.
  knights: describePrefabs(knightRegistration.families.knights, clockworkComponents, {
    knight: [{ animation: KNIGHT_ART.animationArchive, build: KNIGHT_ART.buildArchives[0] }],
    knight_nightmare: [
      { animation: KNIGHT_NIGHTMARE_ART.animationArchive, build: KNIGHT_NIGHTMARE_ART.buildArchives[0] },
    ],
  }),
  // leif.lua onsavefn (its scale, houndfriend and sleep) and health.
  leifs: describePrefabs(
    leifRegistration.families.leifs,
    (value, path, context) => {
      const { leifscale, sleep_time, houndfriend, sleeping, hibernate, ...rest } = object(value, path, [
        'health',
        'leifscale',
        'houndfriend',
        'sleeping',
        'sleep_time',
        'hibernate',
      ]);
      const components = componentParser({ keys: ['health'], componentHealth: true })(rest, path, context);
      if (leifscale !== undefined) {
        components.leifscale = number(leifscale, `${path}.leifscale`, 0.1, 10);
      }
      if (sleep_time !== undefined) {
        components.sleep_time = number(sleep_time, `${path}.sleep_time`, 0, 10);
      }
      for (const [key, flag] of [
        ['houndfriend', houndfriend],
        ['sleeping', sleeping],
        ['hibernate', hibernate],
      ] as const) {
        if (flag !== undefined) {
          if (flag !== true) {
            fail(`${path}.${key}`, 'expected true');
          }
          components[key] = true;
        }
      }
      return components;
    },
    mapPrefabs(leifRegistration.families.leifs.prefabIds, id => [
      { animation: LEIF_ART[id].animationArchive, build: LEIF_ART[id].buildArchives[0] },
    ]),
  ),
  // hound.lua OnSave (ispet, hedgeitem), health, when it last ate, and the leader and moon base entitytracker holds.
  hounds: describePrefabs(
    houndRegistration.families.hounds,
    (value, path, context) => {
      const { ispet, hedgeitem, entitytracker, deathloothandler, ...rest } = object(value, path, [
        'health',
        'eater',
        'entitytracker',
        'deathloothandler',
        'ispet',
        'hedgeitem',
      ]);
      const components = componentParser({ keys: ['health', 'eater'], componentHealth: true })(rest, path, context);
      if (ispet !== undefined) {
        if (ispet !== true) {
          fail(`${path}.ispet`, 'expected true');
        }
        components.ispet = true;
      }
      if (hedgeitem !== undefined) {
        components.hedgeitem = string(hedgeitem, `${path}.hedgeitem`);
      }
      if (entitytracker !== undefined) {
        components.entitytracker = trackedEntities(entitytracker, `${path}.entitytracker`, ['leader', 'moonbase']);
      }
      if (deathloothandler !== undefined) {
        // A hound that dies to leave a corpse, until the corpse takes its loot.
        const p = `${path}.deathloothandler`;
        const handler = object(deathloothandler, p, ['level', 'loot', 'add_component_if_missing']);
        components.deathloothandler = {
          level: integer(handler.level, `${p}.level`, 0),
          loot: array(handler.loot, `${p}.loot`).map((item, index) => string(item, `${p}.loot.${index}`)),
          add_component_if_missing: true,
        };
      }
      return components;
    },
    mapPrefabs(houndRegistration.families.hounds.prefabIds, id => [
      { animation: HOUND_ART[id].animationArchive, build: HOUND_ART[id].buildArchives[0] },
    ]),
  ),
  // corpses.lua OnSave, the two timers, the den it goes back to and the scale it took.
  corpses: describePrefabs(
    corpseRegistration.families.corpses,
    (value, path, context) => {
      const flags = ['is_reviving', 'nolunarmutate', 'no_destroy_on_burn', 'noburn'] as const;
      const { build_hash, bank_hash, meat, corpse_loot, entitytracker, savedscale, ...rest } = object(value, path, [
        ...flags,
        'build_hash',
        'bank_hash',
        'meat',
        'corpse_loot',
        'timer',
        'entitytracker',
        'savedscale',
      ]);
      const components = componentParser({
        keys: ['timer'],
        timers: {
          // StartFadeTimer's time is its caller's.
          erode_timer: Infinity,
          revive_timer:
            HOUNDCORPSE_CONFIG.tuning.PRERIFT_MUTATION_SPAWN_DELAY_BASE +
            HOUNDCORPSE_CONFIG.tuning.PRERIFT_MUTATION_SPAWN_DELAY_VARIANCE,
        },
      })(rest.timer === undefined ? {} : { timer: rest.timer }, path, context);
      for (const flag of flags) {
        if (rest[flag] !== undefined) {
          if (rest[flag] !== true) {
            fail(`${path}.${flag}`, 'expected true');
          }
          components[flag] = true;
        }
      }
      for (const [key, saved, art] of [
        ['build_hash', build_hash, HOUNDCORPSE_CONFIG.build],
        ['bank_hash', bank_hash, HOUNDCORPSE_CONFIG.bank],
      ] as const) {
        if (saved !== undefined) {
          if (saved !== art) {
            fail(`${path}.${key}`, `expected ${art}`);
          }
          components[key] = art;
        }
      }
      if (meat !== undefined) {
        const { meatLevels, tuning } = HOUNDCORPSE_CONFIG;
        components.meat = number(meat, `${path}.meat`, 0, meatLevels * tuning.CREATURE_CARCASS_MEAT_PER_LEVEL.small);
      }
      if (corpse_loot !== undefined) {
        components.corpse_loot = array(corpse_loot, `${path}.corpse_loot`).map((item, index) =>
          string(item, `${path}.corpse_loot.${index}`),
        );
      }
      if (entitytracker !== undefined) {
        components.entitytracker = trackedEntities(entitytracker, `${path}.entitytracker`, ['hound_home']);
      }
      if (savedscale !== undefined) {
        const p = `${path}.savedscale`;
        components.savedscale = Object.fromEntries(
          Object.entries(object(savedscale, p, ['x', 'y', 'z']))
            .filter(([, size]) => size !== undefined)
            .map(([axis, size]) => [axis, number(size, `${p}.${axis}`, 0)]),
        );
      }
      return components;
    },
    [{ animation: HOUNDCORPSE_CONFIG.archives[0], build: HOUNDCORPSE_CONFIG.buildArchive }],
  ),
  // warg.lua OnLoad's looted, health, the followers it leads and prophider's ambush.
  wargs: describePrefabs(
    wargRegistration.families.wargs,
    (value, path, context) => {
      const { leader, looted, prophider, ...rest } = object(value, path, ['health', 'leader', 'looted', 'prophider']);
      const components = componentParser({ keys: ['health'], componentHealth: true })(rest, path, context);
      if (leader !== undefined) {
        components.leader = leaderFollowers(leader, `${path}.leader`);
      }
      if (flag(looted, `${path}.looted`)) {
        components.looted = true;
      }
      if (prophider !== undefined) {
        const p = `${path}.prophider`;
        const { hiding, counter } = object(prophider, p, ['hiding', 'counter']);
        if (!flag(hiding, `${p}.hiding`)) {
          fail(`${p}.hiding`, 'expected true');
        }
        components.prophider = { hiding: true };
        if (counter !== undefined) {
          components.prophider.counter = integer(counter, `${p}.counter`, 1);
        }
      }
      return components;
    },
    [{ animation: WARG_ART.animationArchive, build: WARG_ART.buildArchives[0] }],
  ),
  // warglet.lua OnSave (max_hound_spawns), health, when it last ate, its leader and the followers it leads.
  warglets: describePrefabs(
    wargletRegistration.families.warglets,
    (value, path, context) => {
      const { max_hound_spawns, entitytracker, leader, ...rest } = object(value, path, [
        'health',
        'eater',
        'entitytracker',
        'leader',
        'max_hound_spawns',
      ]);
      const components = componentParser({ keys: ['health', 'eater'], componentHealth: true })(rest, path, context);
      if (max_hound_spawns !== undefined) {
        components.max_hound_spawns = integer(max_hound_spawns, `${path}.max_hound_spawns`);
      }
      if (entitytracker !== undefined) {
        components.entitytracker = trackedEntities(entitytracker, `${path}.entitytracker`, ['leader']);
      }
      if (leader !== undefined) {
        components.leader = leaderFollowers(leader, `${path}.leader`);
      }
      return components;
    },
    [{ animation: WARGLET_ART.animationArchive, build: WARGLET_ART.buildArchives[0] }],
  ),
  // hound.lua fnfiredrop saves nothing of its fire: a loaded one starts to burn again.
  houndfires: describePrefabs(houndRegistration.families.houndfires, empty),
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
  cavelights: describePrefabs(cavelightRegistration.families.cavelights, empty, ['cave_exit_lightsource.zip']),
  cavelightmoons: describePrefabs(cavelightmoonRegistration.families.cavelightmoons, empty, [
    'cave_exit_lightsource.zip',
  ]),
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
  beeQueenHiveBases: describePrefabs(
    beeQueenHiveRegistration.families.beeQueenHiveBases,
    parseBeeQueenHiveBaseComponents,
    ['bee_queen_hive.zip'],
  ),
  beeQueens: describePrefabs(beeQueenRegistration.families.beeQueens, parseBeeQueenComponents, [
    { animation: 'bee_queen_basic.zip', build: 'bee_queen_build.zip' },
    { animation: 'bee_queen_actions.zip', build: 'bee_queen_build.zip' },
  ]),
  beeGuards: describePrefabs(beeQueenRegistration.families.beeGuards, parseBeeGuardComponents, [
    { animation: 'bee_guard.zip', build: 'bee_guard_build.zip' },
    { animation: 'bee_guard.zip', build: 'bee_guard_puffy_build.zip' },
  ]),
  dragonflies: describePrefabs(dragonflyRegistration.families.dragonflies, parseDragonflyComponents, [
    { animation: 'dragonfly_basic.zip', build: 'dragonfly_build.zip' },
    { animation: 'dragonfly_actions.zip', build: 'dragonfly_build.zip' },
  ]),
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
  houndmounds: describePrefabs(
    houndmoundRegistration.families.houndmounds,
    hive(HOUNDMOUND_CONFIG.tuning.HOUNDMOUND_HOUNDS_MAX, HOUNDMOUND_HEALTH, LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_MEDIUM),
    HOUNDMOUND_ARCHIVES,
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
  // flower_evil.lua onsave: data.anim, beside the pickable's record.
  evilFlowers: describePrefabs(
    flowerEvilRegistration.families.evilFlowers,
    componentParser({
      keys: ['pickable', 'variant'],
      plantVariants: FLOWER_EVIL_ANIMATIONS,
      regrowTime: FLOWER_EVIL_REGROW_TIME,
    }),
    [{ animation: FLOWER_EVIL_ARCHIVE, build: FLOWER_EVIL_ARCHIVE }],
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
  // klaus_sack.lua OnSave: the day it is taken away, and klaus and his key as entitytracker holds them.
  klausSacks: describePrefabs(
    klausSackRegistration.families.klausSacks,
    (value, path) => {
      const { despawnday, entitytracker } = object(value, path, ['despawnday', 'entitytracker']);
      const components: ReturnType<PrefabComponentParser> = {};
      if (despawnday !== undefined) {
        components.despawnday = integer(despawnday, `${path}.despawnday`);
      }
      if (entitytracker !== undefined) {
        components.entitytracker = trackedEntities(entitytracker, `${path}.entitytracker`, ['klaus', 'key']);
      }
      return components;
    },
    [KLAUS_SACK_CONFIG.archive],
  ),
  rockIces: describePrefabs(
    rockIceRegistration.families.rockIces,
    rockIce(ROCK_ICE_CONFIG.timer, ROCK_ICE_CONFIG.changeDelay.max, 'remove_on_dryup'),
    [ROCK_ICE_CONFIG.archive, ROCK_ICE_CONFIG.puddle.archive, ROCK_ICE_CONFIG.splash.archive],
  ),
  rockIceTemperatures: describePrefabs(
    rockIceTemperatureRegistration.families.rockIceTemperatures,
    rockIce(ROCK_ICE_TEMPERATURE_CONFIG.timer, ROCK_ICE_TEMPERATURE_CONFIG.changeTime, 'savedscale'),
    [ROCK_ICE_TEMPERATURE_CONFIG.archive, ROCK_ICE_TEMPERATURE_CONFIG.puddle.archive],
  ),
  sharkboiIceHazards: describePrefabs(
    sharkboiIceHazardRegistration.families.sharkboiIceHazards,
    rockIce(SHARKBOI_ICE_HAZARD_CONFIG.timer, SHARKBOI_ICE_HAZARD_CONFIG.growTime, 'savedscale'),
    [SHARKBOI_ICE_HAZARD_CONFIG.archive],
  ),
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
  burnFx: describePrefabs(burnFxRegistration.families.burnFx, empty),
  staffProjectiles: describePrefabs(staffProjectileRegistration.families.staffProjectiles, empty),
  spiderWebSpits: describePrefabs(spiderWebSpitRegistration.families.spiderWebSpits, empty),
  // moonspider_spike.lua: persists = false; only the moon spider's DoSpikeAttack spawns it.
  moonspiderSpikes: describePrefabs(moonspiderSpikeRegistration.families.moonspiderSpikes, empty),
  // spellbookcooldown.lua, flamethrower_fx.lua, warg_mutated_fx.lua: inst.persists = false; a cast spell spawns them.
  spellbookcooldowns: describePrefabs(spellbookcooldownRegistration.families.spellbookcooldowns, empty),
  flamethrowerFx: describePrefabs(flamethrowerFxRegistration.families.flamethrowerFx, empty),
  wargMutatedFx: describePrefabs(wargMutatedFxRegistration.families.wargMutatedFx, empty),
  // deer_fx.lua: inst.persists = false.
  deerFx: describePrefabs(deerFxRegistration.families.deerFx, empty),
  // waterprojectiles.lua snowball: inst.persists = false; the Ice Flingomatic launches it.
  waterProjectiles: describePrefabs(waterProjectileRegistration.families.waterProjectiles, empty),
  winonaBatterySparks: describePrefabs(winonaBatterySparksRegistration.families.winonaBatterySparks, empty),
  // bramblefx.lua: inst.persists = false.
  brambleFx: describePrefabs(brambleFxRegistration.families.brambleFx, empty),
  // ruinsnightmare_horn_attack.lua: inst.persists = false.
  ruinsNightmareHornAttacks: describePrefabs(
    ruinsNightmareHornAttackRegistration.families.ruinsNightmareHornAttacks,
    empty,
  ),
  staffCastingLights: describePrefabs(staffCastingLightRegistration.families.staffCastingLights, empty),
  // staffcastfx.lua and pocketwatch.lua's markers: inst.persists = false.
  staffCastFx: describePrefabs(staffCastFxRegistration.families.staffCastFx, empty),
  pocketWatchPortals: describePrefabs(pocketWatchPortalRegistration.families.pocketWatchPortals, pocketWatchPortal),
  pocketWatchMarkers: describePrefabs(pocketWatchMarkerRegistration.families.pocketWatchMarkers, empty),
  // wave_shimmer.lua and wave_shore.lua: inst.persists = false.
  waveShimmers: describePrefabs(waveShimmerRegistration.families.waveShimmers, empty),
  waveShores: describePrefabs(waveShoreRegistration.families.waveShores, empty),
} as const;

export const ITEM_PREFAB_REGISTRATION = groundItemRegistration(
  Object.keys(INVENTORY_ITEM_SPECS),
  new Set(Object.values(WORLD_PREFAB_DEFINITIONS).flatMap((definition: PrefabDefinition) => definition.prefabIds)),
);
export const ITEM_PREFAB_IDS = ITEM_PREFAB_REGISTRATION.families.groundItems.prefabIds;

/** entitytracker.lua OnSave: the named references a prefab keeps, under the names it may use. */
/** leader.lua OnSave: its followers' entity IDs. */
function leaderFollowers(value: unknown, path: string) {
  const followers = array(object(value, path, ['followers']).followers, `${path}.followers`);
  return {
    followers: followers.map((id, index) =>
      typeof id === 'string' ? string(id, `${path}.followers.${index}`) : integer(id, `${path}.followers.${index}`),
    ),
  };
}

function trackedEntities(value: unknown, path: string, names: readonly string[]) {
  const entities = array(object(value, path, ['entities']).entities, `${path}.entities`);
  return {
    entities: entities.map((entry, index) => {
      const field = `${path}.entities.${index}`,
        item = object(entry, field, ['name', 'GUID']);
      if (typeof item.name !== 'string' || !names.includes(item.name)) {
        fail(`${field}.name`, 'unsupported target');
      }
      return {
        name: item.name as string,
        GUID: typeof item.GUID === 'string' ? string(item.GUID, `${field}.GUID`) : integer(item.GUID, `${field}.GUID`),
      };
    }),
  };
}

export const PREFAB_DEFINITIONS = {
  ...WORLD_PREFAB_DEFINITIONS,
  // An item record is its stack, and the record of a machine its prefab's OnSave also writes.
  groundItems: describePrefabs(
    ITEM_PREFAB_REGISTRATION.families.groundItems,
    perPrefab(ITEM_PREFAB_IDS, itemRecord(), {
      [OAR_ID]: oar,
      [TRAP_ID]: trap,
      [SPIDER_WATER_CONFIG.prefab]: spiderWater,
      [CHESTER_EYEBONE_ID]: eyebone,
      [BEEF_BELL_ID]: beefBell,
      [FRUITFLYFRUIT_ID]: fruitflyfruit,
      [HUTCH_FISHBOWL_ID]: fishbowl,
      [TORCH_ID]: itemRecord(['torch']),
      [LANTERN_ID]: itemRecord(['machine']),
      [VOIDCLOTH_UMBRELLA_ID]: itemRecord(['machine']),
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
