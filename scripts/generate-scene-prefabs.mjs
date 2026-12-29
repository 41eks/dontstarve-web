import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';

const step = (module, name, { args = 'target, services', result } = {}) => ({
  from: `./scenePrefabs/${module}`,
  name,
  source: `${result ? `const ${result} = ` : ''}${name}(${args});`,
});

const family = (module, name, args) => ({
  from: `@dontstarve-web/prefab/${module}`,
  name,
  source: `registerPrefabFamily(target, ${name}${args ? `, ${args}` : ''});`,
});

// Construction order. The registry separately controls frame callbacks and disposal order.
const steps = [
  step('buildings', 'registerBuildings', { result: 'buildingPlacement' }),
  step('presentation', 'registerReskinEffects', { result: 'reskinEffects' }),
  step('plants', 'registerFlowers'),
  family('world_fx', 'worldFxRegistration', '{ AllPlayers: () => [services.playerInstance] }'),
  family('staff_projectile', 'staffProjectileRegistration', '{ fx: services.worldFx }'),
  family('spider_web_spit', 'spiderWebSpitRegistration', '{ fx: services.worldFx }'),
  family('moonspider_spike', 'moonspiderSpikeRegistration'),
  family('ruinsnightmare_horn_attack', 'ruinsNightmareHornAttackRegistration'),
  step('creatures', 'registerMolehills', { result: 'moleWorld' }),
  step('creatures', 'registerLightFlierFlowers', { args: 'target, services, retain', result: 'lightflierWorld' }),
  step('creatures', 'createRabbitWorld', { args: 'services', result: 'rabbitWorld' }),
  // The item factories use these habitats and share BernieWorld with the active forms.
  step('items', 'createBernieWorld', { result: 'bernieWorld' }),
  step('plants', 'prepareFarmMap', { args: 'target, services, retain', result: 'farmMap' }),
  step('items', 'registerItems', {
    args: 'target, services, { moleWorld, lightflierWorld, rabbitWorld, birdWorld: rabbitWorld, bernieWorld }, farmMap, reskinEffects',
  }),
  step('items', 'registerBundleContainer'),
  step('presentation', 'registerStaffLights'),
  step('presentation', 'registerStaffCastingLights', { args: 'target' }),
  family('staffcastfx', 'staffCastFxRegistration'),
  family('pocketwatch_marker', 'pocketWatchMarkerRegistration'),
  family(
    'pocketwatch_portal',
    'pocketWatchPortalRegistration',
    '{ shard: services.shardLink, spawnPrefab: (prefab, position) => target.prefabs.spawn(prefab, position) }',
  ),
  step('plants', 'registerBulbPlants'),
  step('terrain', 'registerStalagmites'),
  step('terrain', 'registerFossilStalkers'),
  step('terrain', 'registerStatues'),
  step('terrain', 'registerRocks'),
  step('terrain', 'registerRockIces'),
  step('terrain', 'registerMoonglassRocks'),
  step('terrain', 'registerCaveHoles'),
  family('pillar', 'pillarRegistration'),
  family('atrium_pillar', 'atriumPillarRegistration'),
  family('archive_pillar', 'archivePillarRegistration'),
  step('terrain', 'registerVaultPillars', { args: 'target' }),
  family('monkeypillar', 'monkeyPillarRegistration'),
  family(
    'tentacle_pillar',
    'tentaclePillarRegistration',
    '{ getWatchWorldContent: services.worldState.getWatchWorldContent }',
  ),
  step('terrain', 'registerCaveEntrances'),
  step('terrain', 'registerCaveExits'),
  family('cavelight', 'cavelightRegistration', '{ getWatchWorldContent: services.worldState.getWatchWorldContent }'),
  family(
    'cavelightmoon',
    'cavelightmoonRegistration',
    '{ getWatchWorldContent: services.worldState.getWatchWorldContent }',
  ),
  step('terrain', 'registerGrottoPools'),
  step('plants', 'registerMushtrees'),
  step('plants', 'registerMushroomPlants'),
  step('plants', 'registerMarbleShrubs'),
  step('buildings', 'registerArchiveProps'),
  step('buildings', 'registerSkeletons'),
  step('buildings', 'registerHoundbones'),
  step('creatures', 'registerBeeQueenHives'),
  step('creatures', 'registerBeeQueens'),
  step('creatures', 'registerDragonflies'),
  step('creatures', 'registerDragonflySpawners'),
  step('plants', 'registerMarbleBeanSaplings'),
  step('plants', 'registerRockAvocadoBushes'),
  step('plants', 'registerRockAvocadoSaplings'),
  step('plants', 'registerBerrybushes'),
  step('plants', 'registerMonkeytails'),
  step('plants', 'registerGrasses'),
  step('plants', 'registerSaplings'),
  step('plants', 'registerCaveBananaTrees'),
  step('plants', 'registerCaveFerns'),
  step('plants', 'registerCarrotPlants'),
  step('plants', 'registerEvilFlowers'),
  step('plants', 'registerMonkeyBarrels'),
  step('plants', 'registerLichens'),
  step('plants', 'registerCacti'),
  step('plants', 'registerPlantNormal'),
  step('plants', 'registerFarmPlots'),
  step('terrain', 'registerLavaPonds', { args: 'target' }),
  step('plants', 'registerTumbleweeds'),
  step('terrain', 'registerHotsprings'),
  step('terrain', 'registerWormholes'),
  family('telebase', 'telebaseRegistration', '{ spawnGroundItem: services.groundItems.spawnGroundItem }'),
  family('trap_starfish', 'trapStarfishRegistration', '{ spawnGroundItem: services.groundItems.spawnGroundItem }'),
  family(
    'boat',
    'boatRegistration',
    '{ spawnGroundItem: services.groundItems.spawnGroundItem, walkableplatformmanager: services.walkableplatformmanager, followCamera: services.followCamera }',
  ),
  step('terrain', 'registerPortals'),
  step('terrain', 'registerResurrectionStones'),
  step('terrain', 'registerDaywalkerPillars'),
  step('terrain', 'registerKlausSacks'),
  step('terrain', 'registerNightmareGrowths'),
  family('book_horticulture_spell', 'bookHorticultureSpellRegistration'),
  step('creatures', 'registerHerds'),
  step('creatures', 'registerBeefalos'),
  step('creatures', 'registerChestCompanions'),
  step('creatures', 'registerLightningGoats'),
  step('creatures', 'registerStagehand'),
  step('creatures', 'registerPigmen'),
  step('creatures', 'registerBunnymen'),
  step('creatures', 'registerRockies'),
  step('creatures', 'registerSlurtles'),
  step('creatures', 'registerWorms'),
  step('creatures', 'registerMonkeys'),
  step('creatures', 'registerGrassGekkos'),
  step('creatures', 'registerMandrakes'),
  step('creatures', 'registerFruitDragons'),
  step('creatures', 'registerDeer'),
  step('creatures', 'registerRooks'),
  step('creatures', 'registerBishops'),
  step('creatures', 'registerLavaes'),
  step('creatures', 'registerFruitFlies'),
  step('creatures', 'registerGlommers'),
  step('creatures', 'registerLunarThrallPlants'),
  step('creatures', 'registerShadowtentacles'),
  step('creatures', 'registerTornadoes'),
  step('creatures', 'registerKnights'),
  step('creatures', 'registerShadowThrallHorns'),
  step('creatures', 'registerShadowThrallHands'),
  step('creatures', 'registerShadowLeeches'),
  step('creatures', 'registerLeifs'),
  step('creatures', 'registerHounds'),
  step('creatures', 'registerShadowCreatures'),
  step('plants', 'registerLivingTrees'),
  step('plants', 'registerEvergreens'),
  step('plants', 'registerPineconeSaplings'),
  step('plants', 'registerDeciduousTrees'),
  step('plants', 'registerFarm', { args: 'target, services, farmMap' }),
  step('plants', 'registerFarmPlants'),
  step('plants', 'registerWeeds', { args: 'target, services, farmMap' }),
  step('plants', 'registerMoonTrees'),
  step('buildings', 'registerPigKings'),
  family('bernie', 'bernieRegistration', 'bernieWorld'),
  family('statueglommer', 'statueGlommerRegistration', '{ spawnGroundItem: services.groundItems.spawnGroundItem }'),
  step('terrain', 'registerMoonFissures'),
  step('terrain', 'registerMoonAltars'),
  step('terrain', 'registerWatertreePillars'),
  step('plants', 'registerOceanTrees'),
  step('terrain', 'registerOceanTreePillars'),
  family(
    'bullkelp_plant',
    'bullkelpPlantRegistration',
    '{ fire: services.prefabFire, getWatchWorldContent: services.worldState.getWatchWorldContent, map: services.turfMap, spawnGroundItem: services.groundItems.spawnGroundItem }',
  ),
  family(
    'oceanvine',
    'oceanVineRegistration',
    '{ getWatchWorldContent: services.worldState.getWatchWorldContent, spawnGroundItem: services.groundItems.spawnGroundItem }',
  ),
  family(
    'reeds',
    'reedsRegistration',
    '{ getWatchWorldContent: services.worldState.getWatchWorldContent, fire: services.prefabFire, spawnGroundItem: services.groundItems.spawnGroundItem }',
  ),
  family(
    'wormlight_plant',
    'wormlightPlantRegistration',
    '{ fire: services.prefabFire, getWatchWorldContent: services.worldState.getWatchWorldContent, spawnGroundItem: services.groundItems.spawnGroundItem, cameraHeading: services.view.cameraHeading }',
  ),
  family(
    'catcoonden',
    'catcoondenRegistration',
    '{ fire: services.prefabFire, spawnGroundItem: services.groundItems.spawnGroundItem, restoreItem: record => services.inventory.entities.restore(record) }',
  ),
  family(
    'tentacle',
    'tentacleRegistration',
    '{ fx: services.worldFx, spawnGroundItem: services.groundItems.spawnGroundItem }',
  ),
  step('terrain', 'registerMastMalbatross'),
  step('terrain', 'registerSupportPillars'),
  family('oasislake', 'oasislakeRegistration'),
  family(
    'beehive',
    'beehiveRegistration',
    '{ getWatchWorldContent: services.worldState.getWatchWorldContent, fx: services.worldFx, fire: services.prefabFire, spawnGroundItem: services.groundItems.spawnGroundItem, isOcean: position => services.turfMap.IsOceanTileAtPoint(position.x, position.y, position.z), spawnChild: (prefab, position) => target.prefabs.spawn(prefab, position), isWalkable: position => services.turfMap.IsLandTileAtPoint(position.x, position.y, position.z) }',
  ),
  step('creatures', 'registerSlurtleholes'),
  family('shadow_forge', 'shadowForgeRegistration'),
  step('creatures', 'registerSpiderDens'),
  family('dropperweb', 'dropperwebRegistration', '{ groundCreep: services.groundCreep }'),
  family('seastack', 'seastackRegistration'),
  family(
    'wasphive',
    'wasphiveRegistration',
    '{ getWatchWorldContent: services.worldState.getWatchWorldContent, fire: services.prefabFire, spawnGroundItem: services.groundItems.spawnGroundItem, isOcean: position => services.turfMap.IsOceanTileAtPoint(position.x, position.y, position.z), spawnChild: (prefab, position) => target.prefabs.spawn(prefab, position), isWalkable: position => services.turfMap.IsLandTileAtPoint(position.x, position.y, position.z) }',
  ),
  family('oceanvine_deco', 'oceanVineDecoRegistration'),
  step('buildings', 'registerAtriumFence'),
  step('buildings', 'registerAtriumGate'),
  family(
    'ruins_statue_mage',
    'ruinsStatueRegistration',
    '{ getWatchWorldContent: services.worldState.getWatchWorldContent, fx: services.worldFx }',
  ),
  step('buildings', 'registerRuinsRelics'),
  family(
    'atrium_statue',
    'atriumStatueRegistration',
    '{ getWatchWorldContent: services.worldState.getWatchWorldContent, fx: services.worldFx }',
  ),
  step('creatures', 'registerNightmareLights'),
  family('atrium_overgrowth', 'atriumOvergrowthRegistration'),
  family('atrium_rubble', 'atriumRubbleRegistration'),
  step('buildings', 'registerChessJunk'),
  step('buildings', 'registerChesspieces'),
  family('archive_centipede', 'archiveCentipedeHuskRegistration'),
  step('plants', 'registerMarshPlants'),
  step('terrain', 'registerPonds'),
  step('terrain', 'registerNightmareRocks'),
  step('presentation', 'registerRain'),
  step('presentation', 'registerSnow'),
  step('presentation', 'registerOceanWaves', { args: 'target, services, retain' }),
];

const imports = new Map();
for (const { from, name } of steps) {
  const names = imports.get(from) ?? new Set();
  names.add(name);
  imports.set(from, names);
}

const output = fileURLToPath(new URL('../src/scenePrefabs.generated.ts', import.meta.url));
const source = await format(
  [
    '// Generated by scripts/generate-scene-prefabs.mjs.',
    "import { PREFAB_DEFINITIONS } from './prefabDefinitions';",
    "import { registerPrefabFamily, type ScenePrefabTarget } from './scenePrefabs/registry';",
    "import type { ScenePrefabServices } from './scenePrefabs/services';",
    ...Array.from(imports, ([from, names]) => `import { ${[...names].join(', ')} } from '${from}';`),
    '',
    'export function registerScenePrefabs(',
    '  target: ScenePrefabTarget,',
    '  services: ScenePrefabServices,',
    '  retain: (dispose: () => void) => void,',
    ') {',
    ...steps.map(({ source }) => `  ${source}`),
    '  target.registry.assertDefinitions(Object.values(PREFAB_DEFINITIONS));',
    '  return { buildingPlacement, reskinEffects, farmMap };',
    '}',
    '',
  ].join('\n'),
  { ...(await resolveConfig(output)), filepath: output },
);

if (process.argv.includes('--check')) {
  const current = await readFile(output, 'utf8').catch(error => {
    if (error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  });
  if (current !== source) {
    console.error('src/scenePrefabs.generated.ts is out of date. Run pnpm generate:scene-prefabs.');
    process.exitCode = 1;
  }
} else {
  await writeFile(output, source);
}
