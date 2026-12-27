import {
  animAssets,
  archiveName,
  args,
  facings,
  ops,
  prefabContract,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'PondInstance';

const tuning = [
  'MOSQUITO_POND_SPAWN_TIME',
  'MOSQUITO_POND_REGEN_TIME',
  'MOSQUITO_POND_CHILDREN',
  'MOSQUITO_POND_ENABLED',
  'FISH_RESPAWN_TIME',
  'HAUNT_TINY',
];

const master = (name, seed, options = {}) => ({
  name,
  master: true,
  seed,
  tuning,
  spawnStubs: ['marsh_plant'],
  state: { isday: false, iswinter: false, snowlevel: 0, ...options.state },
  // pondmos schedules OnInit at time 0.
  steps: [{ task: true }, ...(options.steps ?? [])],
});

/**
 * prefabs/pond.lua pondmos: the mosquito pond. It shares commonfn("_mos") with pond and pond_cave. The MasterSim
 * scenarios run OnInit in day, night, winter and frozen/thawed states so the day watcher, the snow watcher and the
 * plant/freeze branches run. Two seeds expose the max-children draw and the marsh plant offsets.
 */
const profile = {
  file: 'prefabs/pond.lua',
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', 42),
    master('master-seed-43', 43),
    master('master-day', 42, { state: { isday: true } }),
    master('master-winter-night', 42, { state: { isday: false, iswinter: true } }),
    master('master-frozen', 42, { state: { snowlevel: 0.5 } }),
    master('master-thaw', 42, {
      steps: [{ watch: ['snowlevel', 0.5] }, { watch: ['snowlevel', 0] }],
    }),
  ],
  typeImports: [[instance, '../pond']],
};

function config(snapshot) {
  const recordings = Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));
  const client = recordings.client;
  const master = recordings.master;
  const otherSeed = recordings['master-seed-43'];
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client);
  const [animation, splash] = archives;
  if (
    archives.length !== 2 ||
    animation !== `anim/${bank}.zip` ||
    animation !== `anim/${build}.zip` ||
    loop !== true ||
    facings(client) !== 1
  ) {
    throw new Error('Unsupported pond_mos art layout');
  }
  const [orientation] = args(client, 'AnimState', 'SetOrientation');
  const [layer] = args(client, 'AnimState', 'SetLayer');
  const [sortOrder] = args(client, 'AnimState', 'SetSortOrder');
  const [minimapIcon] = args(client, 'MiniMapEntity', 'SetIcon');
  const [deployRadius] = args(client, 'inst', 'SetDeploySmartRadius');
  const [mass] = args(client, 'Physics', 'SetMass');
  const [collisionGroup] = args(client, 'Physics', 'SetCollisionGroup');
  const collisionMask = args(client, 'Physics', 'SetCollisionMask');
  const [capsuleRadius, capsuleHeight] = args(client, 'Physics', 'SetCapsule');

  const pondType = written(master, 'inst', 'pondtype');
  const scrapbookAnim = written(master, 'inst', 'scrapbook_anim');
  const noWetPrefix = written(master, 'inst', 'no_wet_prefix');
  const nameoverride = written(master, 'components.inspectable', 'nameoverride');
  const [fish] = args(master, 'components.fishable', 'AddFish');
  const [respawnTime] = args(master, 'components.fishable', 'SetRespawnTime');
  const [hauntValue] = args(master, 'components.hauntable', 'SetHauntValue');
  const [spawnPeriod] = args(master, 'components.childspawner', 'SetSpawnPeriod');
  const [regenPeriod] = args(master, 'components.childspawner', 'SetRegenPeriod');
  const childname = written(master, 'components.childspawner', 'childname');
  const plantType = written(master, 'inst', 'planttype');
  const daySpawn = written(master, 'inst', 'dayspawn');
  const { min: childrenMin, max: childrenMax } = master.tuning.MOSQUITO_POND_CHILDREN;
  const maxChildren = [master, otherSeed].map(
    recording => args(recording, 'components.childspawner', 'SetMaxChildren')[0],
  );
  if (
    spawnPeriod !== master.tuning.MOSQUITO_POND_SPAWN_TIME ||
    regenPeriod !== master.tuning.MOSQUITO_POND_REGEN_TIME ||
    respawnTime !== master.tuning.FISH_RESPAWN_TIME ||
    hauntValue !== master.tuning.HAUNT_TINY ||
    childname !== 'mosquito' ||
    fish !== 'pondfish' ||
    maxChildren.some(value => !Number.isInteger(value) || value < childrenMin || value > childrenMax) ||
    maxChildren[0] === maxChildren[1]
  ) {
    throw new Error('Unexpected pond_mos child spawner or tuning values');
  }
  const timers = ops(master, 'components.worldsettingstimer', 'AddTimer').map(op => ({
    name: op.args[0],
    period: op.args[1],
    enabled: op.args[2],
  }));
  const timerStarts = ops(master, 'components.worldsettingstimer', 'StartTimer').map(op => op.args[1]);
  if (
    JSON.stringify(timers.map(timer => timer.name)) !==
      JSON.stringify(['ChildSpawner_SpawnPeriod', 'ChildSpawner_RegenPeriod']) ||
    JSON.stringify(timers.map(timer => timer.period)) !== JSON.stringify([spawnPeriod, regenPeriod]) ||
    timers.some(timer => timer.enabled !== master.tuning.MOSQUITO_POND_ENABLED) ||
    timerStarts.some((time, index) => typeof time !== 'number' || time < 0 || time > timers[index].period * 1.1)
  ) {
    throw new Error('Unexpected pond_mos world settings timers');
  }
  // SpawnPlants draws 2..4 offsets of sin(theta)*1.9+rand*.3 / cos(theta)*2.1+rand*.3: check every seed's draws
  // against those ranges, then keep the count range.
  const plantPositions = recording =>
    recording.operations
      .filter(op => op.entity !== recording.entity && op.target === 'Transform' && op.name === 'SetPosition')
      .map(op => op.args);
  for (const recording of [master, otherSeed]) {
    const positions = plantPositions(recording);
    if (
      positions.length < 2 ||
      positions.length > 4 ||
      positions.some(([x, y, z]) => Math.abs(x) > 2.2 || y !== 0 || Math.abs(z) > 2.4)
    ) {
      throw new Error(`Unexpected pond_mos plant offsets in ${recording.scenario.name}`);
    }
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    splashArchive: archiveName(splash),
    bank,
    build,
    initialClip,
    loop,
    facings: 1,
    ...snapshotClips(snapshot, animation, bank, 1),
    tags: tags(client, snapshot.file),
    minimapIcon,
    ground: { orientation, layer, sortOrder },
    deployRadius,
    noWetPrefix,
    pondType,
    scrapbookAnim,
    inspectable: { nameoverride },
    fish: { prefab: fish, respawnTime },
    hauntable: { hauntValue },
    physics: { radius: capsuleRadius, height: capsuleHeight, mass, collisionGroup, collisionMask },
    childspawner: {
      childname,
      minChildren: childrenMin,
      maxChildren: childrenMax,
      spawnPeriod,
      regenPeriod,
      enabled: master.tuning.MOSQUITO_POND_ENABLED,
    },
    plantType,
    daySpawn,
    plants: { minCount: 2, maxCount: 4 },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      pondmos: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'pond_mos', profile, config, signatures };
