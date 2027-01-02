import { clipCatalog } from './clip-scan.mjs';
import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  firstArgs,
  ops,
  persistRegistrations,
  prefabContract,
  tags,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'PrefabInstance';
const tuning = ['FRUITDRAGON', 'HAUNT_PANIC_TIME_SMALL'];
const master = (name, seed, options = {}) => ({ name, master: true, seed, stategraph: true, tuning, ...options });
/** A MasterSim replay on open ground at tick 90, with math.random() fixed at .5 and no entities unless given. */
const replay = (name, seed, { declarations, ...options }) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    state: { isday: true, isnight: false },
    queries: {
      freezable: { IsFrozen: false, IsThawing: false },
      sleeper: { IsAsleep: false },
      drownable: { GetFallingReason: 'nil' },
      combat: { ValidateTarget: false },
      entitytracker: { GetEntity: 'nil' },
      timer: { TimerExists: false },
    },
    spawnStubs: ['electrocute_fx'],
    // brains/fruitdragonbrain.lua calls ChaseAndAttack and Follow without requiring them; in the game another brain
    // has loaded them first.
    replay: {
      world: true,
      random: 0.5,
      startTick: 90,
      requires: ['componentutil', 'behaviours/chaseandattack', 'behaviours/follow'],
      entities: [],
      ...options,
    },
  });

/**
 * prefabs/fruitdragon.lua fn. The client returns at the pristine boundary. The MasterSim scenarios draw sleep_variance
 * from two seeds and run OnLoad of a ripe save, which forces MakeRipe.
 */
const profile = {
  file: 'prefabs/fruitdragon.lua',
  scenes: standardScenes('fruitdragon', {
    chains: ['combat', 'freeze', 'sinking'],
    // Until it has been washed ashore.
    sinkFor: 400,
    prefabFiles: ['prefabs/fruitdragon.lua', 'prefabs/meats.lua', 'prefabs/veggies.lua'],
    animations: {
      fruit_dragon: ['fruit_dragon.zip'],
      plant_meat: ['plant_meat.zip'],
      dragonfruit: ['dragonfruit.zip'],
    },
    extraModules: [
      'components/lootdropper',
      'behaviours/chaseandattack',
      'behaviours/follow',
      'behaviours/wander',
      'behaviours/faceentity',
      'behaviours/runaway',
      'behaviours/leash',
    ],
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util', 'worldtiledefs'],
  // brains/fruitdragonbrain.lua: the lost challenge's RunAway distances, the chase and follow distances.
  // MAX_HOME_WANDER_DIST is TUNING.FRUITDRAGON.NAP_DIST_FROM_HOME * 2, not a literal: config derives it.
  brainConstants: [
    'CHALLENGE_LOST_RUN_AWAY_DIST',
    'CHALLENGE_LOST_STOP_RUN_AWAY_DIST',
    'MAX_CHASE_DIST',
    'TARGET_FOLLOW_DIST',
    'MAX_FOLLOW_DIST',
  ],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', 42),
    // A second seed draws a different sleep_variance.
    master('master-seed', 43),
    // A save of a ripe dragon: OnLoad forces MakeRipe, which swaps the build, loot table and damage.
    master('master-load-ripe', 44, { steps: [{ call: ['OnLoad', { _is_ripe: true }] }] }),
    // The idle loop restarts on animover; the graph and brain declarations come from this replay.
    replay('replay-idle', 45, {
      declarations: true,
      steps: [{ advance: 40 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
  ],
  typeImports: [
    [instance, '../prefabInstance'],
    ['EntityPersistData', '../saveRecord'],
  ],
};

function config(snapshot) {
  const [client, master, seed, loadRipe] = snapshot.recordings;
  const { FRUITDRAGON, HAUNT_PANIC_TIME_SMALL } = master.tuning;
  const distances = snapshot.declarations.brainConstants;
  const root = snapshot.declarations.brains.modules.find(module => module.file === 'brains/fruitdragonbrain.lua')
    .trees[0].root;
  const period = Number(root.arguments[1].expression);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, initialLoop] = args(client, 'AnimState', 'PlayAnimation');
  const [animation] = animAssets(client);
  const variances = [master, seed].map(recording => written(recording, 'inst', 'sleep_variance'));
  const [lootTable] = firstArgs(ops(master, 'components.lootdropper', 'SetChanceLootTable'));
  // The constructor's SetBuild, then MakeRipe's.
  const ripeBuild = ops(loadRipe, 'AnimState', 'SetBuild').at(-1)?.args[0];
  if (
    root.call !== 'PriorityNode' ||
    !(period > 0) ||
    archiveName(animation) !== 'fruit_dragon.zip' ||
    initialLoop !== undefined ||
    facings(client) !== 4 ||
    args(master, 'inst', 'SetStateGraph')[0] !== 'SGfruitdragon' ||
    variances.some(value => !(value >= 0 && value < 1)) ||
    variances[0] === variances[1] ||
    lootTable !== 'fruit_dragon' ||
    ripeBuild !== 'fruit_dragon_ripe_build' ||
    written(master, 'components.health', 'fire_damage_scale') !== 0
  ) {
    throw new Error('Unsupported fruitdragon configuration');
  }
  const bank_clips = bankClips(animation, bank);
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build: `${build}.zip`,
    ripeBuild: `${ripeBuild}.zip`,
    initialClip,
    facings: 4,
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: bank_clips, facings: 4 }),
    clipSeconds: clipSeconds(new Map([...bank_clips].sort(([a], [b]) => a.localeCompare(b))), snapshot.prefab),
    tags: tags(client),
    physics: { mass: args(client, 'Physics', 'SetMass')[0], radius: args(client, 'Physics', 'SetCapsule')[0] },
    shadow: args(client, 'DynamicShadow', 'SetSize'),
    light: {
      radius: args(client, 'Light', 'SetRadius')[0],
      falloff: args(client, 'Light', 'SetFalloff')[0],
      intensity: args(client, 'Light', 'SetIntensity')[0],
      colour: args(client, 'Light', 'SetColour'),
    },
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    hurtSound: args(master, 'components.combat', 'SetHurtSound')[0],
    hitEffectSymbol: written(master, 'components.combat', 'hiteffectsymbol'),
    sounds: written(master, 'inst', 'sounds'),
    tuning: FRUITDRAGON,
    hauntPanicTime: HAUNT_PANIC_TIME_SMALL,
    sleeperTestPeriod: written(master, 'components.sleeper', 'testperiod'),
    hauntable: {
      panicable: written(master, 'components.hauntable', 'panicable'),
      cooldown: written(master, 'components.hauntable', 'cooldown'),
    },
    freezable: { shatterFxLevel: args(master, 'components.freezable', 'SetShatterFXLevel')[0] },
    brain: {
      period,
      lostChallenge: { see: distances.CHALLENGE_LOST_RUN_AWAY_DIST, safe: distances.CHALLENGE_LOST_STOP_RUN_AWAY_DIST },
      maxHomeWanderDist: FRUITDRAGON.NAP_DIST_FROM_HOME * 2,
      maxChaseDist: distances.MAX_CHASE_DIST,
      follow: { target: distances.TARGET_FOLLOW_DIST, max: distances.MAX_FOLLOW_DIST },
    },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: persistRegistrations(instance, ['OnSave', 'OnLoad']),
    localContracts: { fn: { parameters: [], returnType: instance } },
  });
}

export default { prefab: 'fruitdragon', profile, config, signatures };
