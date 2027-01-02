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
  prefabContract,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'FriendlyFruitFlyInstance';
const clips = () => bankClips('anim/fruitfly.zip', 'fruitfly');
const tuning = ['SANITYAURA_TINY', 'PLANTMOB_FIRE_DAMAGE_SCALE', 'PLANTMOB_BURNTIME_MULT', 'HAUNT_PANIC_TIME_SMALL'];
const master = (name, seed, options = {}) => ({
  name,
  prefab: 'friendlyfruitfly',
  master: true,
  seed,
  stategraph: true,
  tuning,
  ...options,
});
const awake = { freezable: { IsFrozen: false }, burnable: { IsBurning: false } };
const sleepTests = [{ run: ['sleeper', 'SetSleepTest', 'self'] }, { run: ['sleeper', 'SetWakeTest', 'self'] }];
/**
 * A MasterSim replay on open ground at tick 90, by day, with math.random() fixed at .5 unless given, no leader and no
 * other entities. It starts in taunt, SGfruitfly's initial state.
 */
const replay = (
  name,
  seed,
  { declarations, setup, random = 0.5, freezable = { IsFrozen: false, IsThawing: false }, ...options },
) =>
  master(name, seed, {
    ...(declarations ? { declarations } : {}),
    ...(setup ? { steps: setup } : {}),
    state: { isday: true },
    queries: { freezable, sleeper: { IsAsleep: false } },
    // commonstates.lua spawn_electrocute_fx: the FX prefab is a bare entity.
    spawnStubs: ['electrocute_fx'],
    replay: {
      world: true,
      scheduler: true,
      random,
      startTick: 90,
      requires: ['componentutil', 'physics'],
      // SGfruitfly's death, sleep and frozen states call LandFlyingCreature and RaiseFlyingCreature directly.
      sources: ['ocean_util.lua'],
      entities: [],
      ...options,
    },
  });
/** taunt's plant_dance_pre 16, plant_dance_loop 33 and plant_dance_pst 11 frames, then idle a tick later. */
const taunt = [{ advance: 60 }, { animationDone: 'animqueueover' }, { advance: 2 }];
const done = { animationDone: 'animover' };
/** An unhappy crop in a tendable stage. */
const crop = (id, position, farmplant = { happiness: true, tendable: true }, extra = []) => ({
  id,
  position,
  tags: ['farmplantstress', 'farm_plant', ...extra],
  farmplant,
});
const fruit = position => ({ id: 'fruit', position, tags: ['fruitflyfruit'] });

/**
 * prefabs/fruitfly.lua friendlyfn, with common and common_server. The other prefabs of the file (lordfruitfly, fruitfly,
 * fruitflyfruit) are out of scope. The MasterSim scenarios draw the sleeper's test period from two seeds, run the follow
 * listeners with and without a fruitflyfruit leader, and FriendlyShouldSleep / FriendlyShouldWakeUp on each guard.
 */
const profile = {
  file: 'prefabs/fruitfly.lua',
  scenes: standardScenes('friendlyfruitfly', {
    chains: ['combat', 'freeze', 'ignite'],
    prefabFiles: ['prefabs/fruitfly.lua', 'prefabs/veggies.lua'],
    animations: { fruitfly: ['fruitfly.zip'], fruitflyfruit: ['fruitflyfruit.zip'], seeds: ['seeds.zip'] },
    extraModules: [
      'components/lootdropper',
      'behaviours/follow',
      'behaviours/wander',
      'behaviours/faceentity',
      'behaviours/findfarmplant',
      'behaviours/chaseandattack',
      'behaviours/runaway',
      'behaviours/doaction',
      'behaviours/leash',
      'behaviours/panic',
      'behaviours/standstill',
    ],
  }),
  requires: ['class', 'brain', 'behaviourtree', 'util', 'ocean_util', 'components/sleeper'],
  replayAnimationSeconds: () => clipSeconds(clips(), 'fruitfly'),
  brainConstants: ['MIN_FOLLOW_DIST', 'TARGET_FOLLOW_DIST', 'MAX_FOLLOW_DIST', 'MAX_WANDER_DIST'],
  prefabConstants: ['WAKE_TO_FOLLOW_DISTANCE', 'SLEEP_NEAR_LEADER_DISTANCE'],
  scenarios: [
    { name: 'client', prefab: 'friendlyfruitfly', master: false, seed: 42 },
    master('master', 42, {
      steps: [
        // fruitflyfruit leads: companion; stopfollowing removes it; another leader adds nothing.
        { set: ['follower', 'leader', 'tagged:fruitflyfruit'] },
        { event: ['startfollowing', {}] },
        { event: ['stopfollowing', {}] },
        { set: ['follower', 'leader', 'tagged:player'] },
        { event: ['startfollowing', {}] },
        { run: ['combat', 'SetKeepTargetFunction', 'self', 'tagged:player'] },
      ],
    }),
    master('master-seed', 43),
    master('master-night-near', 44, {
      state: { isnight: true, isday: false },
      queries: { follower: { IsNearLeader: true }, ...awake },
      steps: sleepTests,
    }),
    master('master-night-far', 45, {
      state: { isnight: true, isday: false },
      queries: { follower: { IsNearLeader: false }, ...awake },
      steps: sleepTests,
    }),
    master('master-day', 46, {
      state: { isday: true, isnight: false },
      queries: { follower: { IsNearLeader: true }, ...awake },
      steps: sleepTests,
    }),
    // No crop and no leader: taunt, then Wander around its own position; walk times out into itself.
    replay('replay-wander', 60, {
      declarations: true,
      steps: [...taunt, { advance: 22 }, done, { advance: 100 }],
    }),
    // math.random() below .05 at idle's animover: bored spins once.
    replay('replay-bored', 61, {
      stategraphOnly: true,
      steps: [
        ...taunt,
        { advance: 37 },
        { random: 0.01 },
        done,
        { advance: 22 },
        { random: 0.5 },
        done,
        { advance: 37 },
        done,
        { advance: 2 },
      ],
    }),
    // A crop at hand: FindFarmPlant pushes INTERACT_WITH, plant_dance tends it at frame 77 and plant_dance_pst idles.
    replay('replay-tend', 62, {
      actions: ['INTERACT_WITH'],
      actionResults: true,
      entities: [crop('crop', [0.05, 0, 0])],
      steps: [{ advance: 85 }, { advance: 11 }, done, { advance: 10 }],
    }),
    // Without growable (a weed-like plant) the stage is not asked.
    replay('replay-tend-no-growable', 63, {
      actions: ['INTERACT_WITH'],
      actionResults: true,
      entities: [crop('crop', [0.05, 0, 0], { happiness: true })],
      steps: [{ advance: 85 }],
    }),
    // Happy, not tendable, killjoy and out of sight: none is chosen.
    replay('replay-no-crop', 64, {
      actions: ['INTERACT_WITH'],
      entities: [
        crop('happy', [1, 0, 0], { happiness: false, tendable: true }),
        crop('seed', [2, 0, 0], { happiness: true, tendable: false }),
        crop('weed', [3, 0, 0], { happiness: true }, ['farm_plant_killjoy']),
        crop('far', [21, 0, 0]),
      ],
      steps: [{ advance: 40 }],
    }),
    // The crop goes during the dance: the behaviour fails and the action at frame 77 is refused.
    replay('replay-tend-removed', 65, {
      actions: ['INTERACT_WITH'],
      actionResults: true,
      entities: [crop('crop', [0.05, 0, 0])],
      steps: [{ advance: 30 }, { removeTarget: 'crop' }, { advance: 55 }],
    }),
    // A crop near the fly but over 20 from its leader is left alone: it follows.
    replay('replay-crop-far-from-leader', 66, {
      actions: ['INTERACT_WITH'],
      leader: 'fruit',
      entities: [crop('crop', [-8, 0, 0]), fruit([14, 0, 0])],
      steps: [...taunt, { advance: 6 }, done, { advance: 20 }],
    }),
    // A leader beyond MAX_FOLLOW_DIST: walk to it; once within TARGET_FOLLOW_DIST, stop and face it.
    replay('replay-follow', 67, {
      leader: 'fruit',
      entities: [fruit([12, 0, 0])],
      steps: [
        ...taunt,
        { advance: 6 },
        done,
        { advance: 10 },
        { moveTarget: ['fruit', 3, 0, 0] },
        { advance: 16 },
        done,
        { advance: 20 },
      ],
    }),
    // The leader goes: FaceEntity ends and it wanders.
    replay('replay-face', 68, {
      leader: 'fruit',
      entities: [fruit([5, 0, 0])],
      steps: [...taunt, { advance: 20 }, { removeTarget: 'fruit' }, { advance: 20 }],
    }),
    replay('replay-haunt-panic', 69, {
      setup: [{ run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'] }],
      steps: [...taunt, { advance: 6 }, done, { advance: 20 }],
    }),
    // gotosleep lands on sleeping, whose frame 35 snores; onwakeup rises.
    replay('replay-sleep', 70, {
      stategraphOnly: true,
      steps: [
        ...taunt,
        { event: 'gotosleep' },
        { advance: 31 },
        done,
        { advance: 54 },
        done,
        { advance: 5 },
        { event: 'onwakeup' },
        { advance: 38 },
        done,
        { advance: 2 },
      ],
    }),
    replay('replay-freeze', 71, {
      stategraphOnly: true,
      freezable: { IsFrozen: true, IsThawing: false },
      steps: [
        ...taunt,
        { event: 'freeze' },
        { advance: 3 },
        { event: 'onthaw' },
        { advance: 3 },
        { event: 'unfreeze' },
        { advance: 16 },
        done,
        { advance: 2 },
      ],
    }),
    replay('replay-hit-electrocute', 72, {
      stategraphOnly: true,
      steps: [
        ...taunt,
        { event: 'attacked', data: { damage: 10 } },
        { advance: 16 },
        done,
        { advance: 2 },
        { event: 'electrocute', data: {} },
        { advance: 23 },
        done,
        { advance: 2 },
      ],
    }),
    // Frame 10 stops the flap and lands it, frame 18 hits the ground.
    replay('replay-death', 73, {
      stategraphOnly: true,
      steps: [...taunt, { event: 'death', data: { cause: 'unknown' } }, { advance: 25 }, done, { advance: 2 }],
    }),
  ],
  typeImports: [
    [instance, '../friendlyfruitfly'],
    ['PrefabInstance', '../prefabInstance'],
  ],
};

const byName = snapshot =>
  Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));
const returned = (recording, component, setter) =>
  args(recording, `components.${component}`, setter, { kind: 'return' })[0];
const replayOps = (recording, kind) => recording.replay.operations.filter(op => op.kind === kind);
const entered = recording =>
  replayOps(recording, 'transition')
    .map(op => op.name)
    .join();

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master } = recordings;
  const { tuning } = master;
  const brain = snapshot.declarations.brains.modules.find(module => module.file === 'brains/friendlyfruitflybrain.lua');
  const root = brain.trees[0].root;
  const graph = snapshot.declarations.stategraphs[0].graphs[0];
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, initialLoop] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client).map(archiveName);
  const periods = [master, recordings['master-seed']].map(r => written(r, 'components.sleeper', 'testperiod'));
  const tests = setter =>
    ['master-night-near', 'master-night-far', 'master-day'].map(name => returned(recordings[name], 'sleeper', setter));
  const results = name => replayOps(recordings[name], 'actionResult').map(op => op.args[0]);
  const tended = name => recordings[name].replay.operations.filter(op => op.name === 'TendTo').length;
  const checks = {
    art: bank === 'fruitfly' && build === 'fruitfly_good' && archives.join() === 'fruitfly.zip,fruitfly_good.zip',
    'idle once, four facings': initialClip === 'idle' && initialLoop === undefined && facings(client) === 4,
    'SGfruitfly from taunt':
      args(master, 'inst', 'SetStateGraph')[0] === 'SGfruitfly' && graph.initialState === 'taunt',
    'test period 4 to 8': periods.every(value => value >= 4 && value <= 8) && periods[0] !== periods[1],
    'sleeps at night near the leader': tests('SetSleepTest').join() === 'true,false,false',
    'wakes by day or away from it': tests('SetWakeTest').join() === 'false,true,true',
    'companion of the fruit only':
      firstArgs(ops(master, 'inst', 'AddTag').filter(op => op.args[0] === 'companion')).length === 1 &&
      firstArgs(ops(master, 'inst', 'RemoveTag')).join() === 'companion',
    'keeps no target': returned(master, 'combat', 'SetKeepTargetFunction') === false,
    'one tend per dance': results('replay-tend')[0] === true && tended('replay-tend') === 1,
    'plants without growable': tended('replay-tend-no-growable') === 1,
    'unsuitable crops': replayOps(recordings['replay-no-crop'], 'actionIntent').length === 0,
    'a removed crop is refused': tended('replay-tend-removed') === 0,
    'dance, pst, idle': entered(recordings['replay-tend']).includes('plant_dance,plant_dance_pst,idle'),
  };
  const failed = Object.keys(checks).filter(name => !checks[name]);
  if (failed.length > 0) {
    throw new Error(`Unsupported friendlyfruitfly configuration: ${failed.join('; ')}`);
  }
  const table = clips();
  const [shadowWidth, shadowHeight] = args(client, 'DynamicShadow', 'SetSize');
  const [, , shatterSymbol] = args(master, 'components.freezable', 'AddShatterFX');
  const distances = snapshot.declarations.brainConstants;
  return {
    prefab: snapshot.prefab,
    archives,
    bank,
    build,
    facings: 4,
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: table, facings: 4 }),
    clipSeconds: clipSeconds(new Map([...table].sort(([a], [b]) => a.localeCompare(b))), 'fruitfly'),
    initialClip,
    scale: args(client, 'Transform', 'SetScale')[0],
    tags: tags(client),
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      radius: args(client, 'Physics', 'SetCapsule')[0],
    },
    shadow: { width: shadowWidth, height: shadowHeight },
    minimap: {
      icon: args(client, 'MiniMapEntity', 'SetIcon')[0],
      priority: args(client, 'MiniMapEntity', 'SetPriority')[0],
    },
    floaterSize: args(client, 'components.floater', 'SetSize')[0],
    // friendlysounds, Lua 33-40.
    sounds: written(client, 'inst', 'sounds'),
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    brainModule: args(master, 'inst', 'SetBrain')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    fireDamageScale: tuning.PLANTMOB_FIRE_DAMAGE_SCALE,
    burnTime: args(master, 'components.burnable', 'SetBurnTime', { line: 91 })[0],
    hitSymbol: written(master, 'components.combat', 'hiteffectsymbol'),
    sleeper: {
      resistance: args(master, 'components.sleeper', 'SetResistance')[0],
      // GetRandomWithVariance(6, 2).
      testPeriod: { base: 6, variance: 2 },
      wakeToFollowDistance: snapshot.prefabConstants.WAKE_TO_FOLLOW_DISTANCE,
      sleepNearLeaderDistance: snapshot.prefabConstants.SLEEP_NEAR_LEADER_DISTANCE,
    },
    sanityAura: written(master, 'components.sanityaura', 'aura'),
    walkspeed: written(master, 'components.locomotor', 'walkspeed'),
    pathcaps: written(master, 'components.locomotor', 'pathcaps'),
    freezable: { shatterSymbol },
    brain: {
      period: Number(root.arguments[1].expression),
      follow: {
        min: distances.MIN_FOLLOW_DIST,
        target: distances.TARGET_FOLLOW_DIST,
        max: distances.MAX_FOLLOW_DIST,
      },
      wanderDistance: distances.MAX_WANDER_DIST,
    },
  };
}

function signatures(snapshot) {
  const test = { target: 'components.sleeper', kind: 'call', parameters: [instance], returnType: 'boolean' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      { ...test, name: 'SetSleepTest' },
      { ...test, name: 'SetWakeTest' },
    ],
    localContracts: {
      common: { parameters: [], returnType: instance },
      common_server: { parameters: [instance], returnType: instance },
      FriendlyShouldKeepTarget: { parameters: [], returnType: 'boolean' },
      OnStopFollowing: { parameters: [instance], returnType: 'void' },
      OnStartFollowing: { parameters: [instance], returnType: 'void' },
      friendlyfn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'friendlyfruitfly', profile, config, signatures };
