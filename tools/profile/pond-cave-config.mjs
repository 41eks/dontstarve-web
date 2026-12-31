import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  ops,
  prefabContract,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'PondInstance';

const tuning = ['ACIDRAIN_BOULDER_WORK', 'ACIDRAIN_BOULDER_WORK_STARTS_PERCENT', 'FISH_RESPAWN_TIME', 'HAUNT_TINY'];

const acidSteps = [
  // SpawnPlants, the time-0 task.
  { task: true },
  // An acid level event without data is ignored.
  { event: ['acidleveldelta'] },
  // Acid grows nitre: the acid level flips to the extreme and the acidic branch runs.
  { event: ['acidleveldelta', { oldpercent: 0, newpercent: 0.5 }] },
  // Between 0 and the work threshold while growing or dissolving, the pond only bubbles.
  { event: ['acidleveldelta', { oldpercent: 0.05, newpercent: 0.1 }] },
  { event: ['acidleveldelta', { oldpercent: 0.5, newpercent: 0.05 }] },
  // The acid drains away: the pond returns to normal and the nitre despawns.
  { event: ['acidleveldelta', { oldpercent: 0.05, newpercent: 0 }] },
  // Rain immunity while not infused returns it to normal again.
  { event: ['gainrainimmunity'] },
  // A miner finishes the work: nitre drops and the work and acid reset.
  { work: ['SetOnFinishCallback'] },
  // The display name reads the MINE_workable tag (absent here, so it short-circuits before STRINGS).
  { call: ['displaynamefn'] },
  // An old save's nitre layout arrives through OnPreLoad, and OnSave writes it back.
  { call: ['OnPreLoad', { nitreformations: [[0, 0, 0, 1]] }] },
  { call: ['OnLoad', {}] },
  { save: {} },
];

const master = (name, seed, options = {}) => ({
  name,
  master: true,
  seed,
  tuning,
  componentMethods: { acidlevel: ['SetPercent', 'SetOnStopIsAcidRainingFn', 'SetOnStopIsRainingFn'] },
  state: { isday: false, iswinter: false, snowlevel: 0, ...options.state },
  steps: options.steps ?? acidSteps,
});

/**
 * prefabs/pond.lua pondcave: the cave pond. It shares commonfn("_cave") with pond and pond_mos, then saves a
 * nitre-formation layout, mines nitre through a workable and follows the acid rain level. Two MasterSim seeds run the
 * acid grow, bubble, drain, rain-immunity and mined branches. The cave pond never watches the snow level, so the
 * shared freeze branch is not applicable here.
 */
const profile = {
  file: 'prefabs/pond.lua',
  scenes: standardScenes('pond_cave', {
    chains: ['blast'],
    prefabFiles: ['prefabs/pond.lua', 'prefabs/marsh_plant.lua', 'prefabs/nitre_formation.lua', 'prefabs/nitre.lua'],
    animations: {
      pond_rock: ['pond_plant_cave.zip', 'pond_nitrecrystal.zip'],
      marsh_tile: ['marsh_tile.zip'],
      nitre: ['nitre.zip'],
    },
    // Acid rain has grown the nitre, which is what can be mined.
    prepare: [{ load: ['subject', { acidlevel: { current: 100 } }] }, { advance: 30 }],
  }),
  prefabFiles: ['prefabs/marsh_plant.lua', 'prefabs/nitre_formation.lua'],
  scenarios: [{ name: 'client', master: false, seed: 42 }, master('master', 42), master('master-seed-43', 43)],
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
    throw new Error('Unsupported pond_cave art layout');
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
  const scrapbookSpecialInfo = written(master, 'inst', 'scrapbook_specialinfo');
  const noWetPrefix = written(master, 'inst', 'no_wet_prefix');
  const nameoverride = ops(master, 'components.inspectable', 'nameoverride', { kind: 'write' }).map(op => op.args[0]);
  if (!nameoverride.includes('pond') || !nameoverride.includes('nitre_formation')) {
    throw new Error('Expected the cave pond to rename itself for both states');
  }
  const [fish] = args(master, 'components.fishable', 'AddFish');
  const [respawnTime] = args(master, 'components.fishable', 'SetRespawnTime');
  const [hauntValue] = args(master, 'components.hauntable', 'SetHauntValue');
  const [workAction] = args(master, 'components.workable', 'SetWorkAction');
  const [maxWork] = args(master, 'components.workable', 'SetMaxWork');
  const workLefts = ops(master, 'components.workable', 'SetWorkLeft').map(op => op.args[0]);
  const workableToggles = ops(master, 'components.workable', 'SetWorkable').map(op => op.args[0]);
  const savestate = written(master, 'components.workable', 'savestate');
  if (
    respawnTime !== master.tuning.FISH_RESPAWN_TIME ||
    hauntValue !== master.tuning.HAUNT_TINY ||
    maxWork !== master.tuning.ACIDRAIN_BOULDER_WORK ||
    workLefts.length !== 2 ||
    workLefts.some(left => left !== master.tuning.ACIDRAIN_BOULDER_WORK) ||
    JSON.stringify(workableToggles) !== JSON.stringify([false, true, false, false]) ||
    savestate !== true
  ) {
    throw new Error('Unexpected pond_cave workable or tuning values');
  }
  if (workAction?.name !== 'ACTIONS.MINE') {
    throw new Error('Expected the cave pond to mine');
  }
  const events = firstArgs(ops(master, 'inst', 'ListenForEvent'));
  for (const name of ['acidleveldelta', 'gainrainimmunity']) {
    if (!events.includes(name)) {
      throw new Error(`Expected the cave pond to listen for ${name}`);
    }
  }
  // SpawnNitreFormations: 3 or 4 crystals, each at radius sqrt(random)*1.25+0.25 with an idle1..3 animation.
  const nitreAnimations = new Set();
  for (const recording of [master, otherSeed]) {
    // SpawnNitreFormations places each crystal at Lua 56 and plays its animation at Lua 57; the marsh plants use
    // SpawnPlants' own lines.
    const placed = recording.operations.filter(
      op => op.target === 'Transform' && op.name === 'SetPosition' && op.source.line === 56,
    );
    const positions = placed.map(op => op.args);
    if (
      positions.length < 3 ||
      positions.length > 4 ||
      positions.some(([x, y, z]) => y !== 0 || Math.hypot(x, z) < 0.25 || Math.hypot(x, z) > 1.5)
    ) {
      throw new Error(`Unexpected pond_cave nitre offsets in ${recording.scenario.name}`);
    }
    const crystals = new Set(placed.map(op => op.entity));
    for (const op of recording.operations) {
      if (crystals.has(op.entity) && op.target === 'AnimState' && op.name === 'PlayAnimation') {
        nitreAnimations.add(op.args[0]);
      }
    }
  }
  if (JSON.stringify([...nitreAnimations].sort()) !== JSON.stringify(['idle1', 'idle2', 'idle3'])) {
    throw new Error(`Unexpected nitre animations: ${JSON.stringify([...nitreAnimations])}`);
  }
  const plays = [
    ...ops(master, 'AnimState', 'PlayAnimation').map(op => op.args[0]),
    ...ops(master, 'AnimState', 'PushAnimation').map(op => op.args[0]),
  ];
  for (const clip of ['idle_cave', 'splash_cave', 'bubble_cave', 'idle_nitre']) {
    if (!plays.includes(clip)) {
      throw new Error(`Expected the cave pond to play ${clip}`);
    }
  }
  // OnPondCaveMinedFinished: 2 + math.random(2) nitre, the work left reset and the acid level cleared.
  const loot = ops(master, 'components.lootdropper', 'SpawnLootPrefab').map(op => op.args[0]);
  if (loot.length < 3 || loot.length > 4 || loot.some(prefab => prefab !== 'nitre')) {
    throw new Error(`Unexpected cave pond loot: ${JSON.stringify(loot)}`);
  }
  const acidResets = ops(master, 'components.acidlevel', 'SetPercent').map(op => op.args[0]);
  if (!acidResets.includes(1) || !acidResets.includes(0)) {
    throw new Error(`Unexpected acid level writes: ${JSON.stringify(acidResets)}`);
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
    scrapbookSpecialInfo,
    inspectable: { nameoverride: 'pond' },
    fish: { prefab: fish, respawnTime },
    hauntable: { hauntValue },
    physics: { radius: capsuleRadius, height: capsuleHeight, mass, collisionGroup, collisionMask },
    workable: {
      action: workAction.name.slice('ACTIONS.'.length),
      maxWork,
      savestate,
    },
    acid: {
      workStartsPercent: master.tuning.ACIDRAIN_BOULDER_WORK_STARTS_PERCENT,
      clips: { normal: 'idle_cave', acidic: 'idle_nitre', splash: 'splash_cave', bubble: 'bubble_cave' },
      nitre: { minCount: 3, maxCount: 4, minRadius: 0.25, maxRadius: 1.5, animations: ['idle1', 'idle2', 'idle3'] },
    },
    plantType: 'pond_algae',
    events,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      pondcave: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'pond_cave', profile, config, signatures };
