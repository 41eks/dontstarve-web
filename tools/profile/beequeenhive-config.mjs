import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import {
  animAssets,
  archiveName,
  bankClips,
  clipSeconds,
  args,
  facings,
  firstArgs,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';

const instance = 'BeeQueenHiveBaseInstance';
const hive = 'BeeQueenHiveInstance';
const HIVE = 'beequeenhivegrown';
const PREFAB = { prefab: 'beequeenhive' };
/** BEEQUEEN_RESPAWN_TIME / 3. */
const THIRD = 3200;
/** The timer component's own task after `seconds`, then the timerdone it pushed. */
const grow = (name, seconds) => [{ taskAt: [seconds, 1] }, { event: ['timerdone', { name }] }];
const first = grow('firsthivegrowth', 10);
/** The hive's current clip ends. */
const animover = { on: HIVE, event: ['animover'] };
const remove = on => ({ on, call: ['Remove'] });
/** A living player's work on the grown hive, with every roll `random`. */
const hit = (random, numworks) => ({
  on: HIVE,
  component: ['workable', 'WorkedBy', 'entity:player:health', numworks],
  random,
});
const master = (name, steps = [], options = {}) => ({
  name,
  ...PREFAB,
  master: true,
  seed: 42,
  taskHandles: true,
  removeEvents: true,
  animationLength: 0.8,
  sourceComponents: ['workable', 'timer', 'entitytracker'],
  queries: { health: { IsDead: false } },
  instanceQueries: { GetAngleToPoint: 0 },
  // The hive runs its own constructor (fn, in the same file); the queen and what a hit drops are stand-ins.
  spawnStubs: ['honey_splash', 'honey', 'beequeen$'],
  spawnStubPhysics: true,
  spawnStubMethods: ['ForceFacePoint'],
  creatureStubs: ['beequeen'],
  spawnComponents: { beequeen: ['combat'] },
  steps,
  ...options,
});
const status = { returns: ['inspectable', 'getstatus'] };
const NAME = { call: ['displaynamefn'], capture: true };
/** beequeen.lua's death sets hivebase.queenkilled before she is removed. */
const queenKilled = { fixture: 'local inst = ... inst.queenkilled = true' };
/** What the save's entitytracker:LoadPostPass has tracked by the time OnLoadPostPass runs. */
const track = (name, prefab) => ({
  fixture: `local inst = ... inst.components.entitytracker:TrackEntity("${name}", SpawnPrefab("${prefab}"))`,
});
const timers = names => ({
  fixture: `local inst = ... ${names.map(name => `inst.components.timer:StartTimer("${name}", 100)`).join(' ')}`,
});
const call = [hit(0.5, 11), { on: HIVE, taskAt: 0.8 }];
const summon = [...first, animover, animover, animover, ...call];

const profile = {
  file: 'prefabs/beequeenhive.lua',
  // As beequeenhivegrown: componentutil.lua defines TryLuckRoll, physics.lua LaunchAt.
  requires: ['strings', 'componentutil', 'physics'],
  stubs: {
    beequeenhive_globals:
      'ACTIONS.HAMMER.id = "HAMMER" ACTIONS.CHOP.id = "CHOP" ' +
      'TheWorld.Map.IsLandTileAtPoint = function() return true end',
  },
  scenarios: [
    { name: 'client', ...PREFAB, master: false, seed: 42 },
    master('master', [status, NAME], { skins: true, tuning: ['BEEQUEEN_RESPAWN_TIME', 'SEG_TIME'] }),
    // firsthivegrowth: the hive grows from the hole through three clips, and can be worked when the last ends.
    master('grow-first', [...first, animover, animover, animover]),
    master('grow-first-asleep', first, { asleep: true }),
    // A hive that goes with no queen about brings the base back, which waits 10 s for a small one.
    master('hive-removed', [...first, remove(HIVE)]),
    master('grow-short', [
      ...first,
      remove(HIVE),
      { taskAt: [10, 2] },
      { event: ['timerdone', { name: 'shorthivegrowth' }] },
      animover,
      animover,
      animover,
    ]),
    master(
      'grow-short-asleep',
      [...first, remove(HIVE), { taskAt: [10, 2] }, { event: ['timerdone', { name: 'shorthivegrowth' }] }],
      { asleep: true },
    ),
    // The queen holds the base back; a base whose queen was killed takes three growths of a third of the time each.
    master('queen', summon),
    master('queen-fled', [...summon, remove('beequeen')]),
    master('queen-killed', [
      ...summon,
      queenKilled,
      { save: true },
      remove('beequeen'),
      { save: true },
      ...grow('hivegrowth1', THIRD),
      status,
      NAME,
      ...[{ taskAt: [THIRD, 2] }, { event: ['timerdone', { name: 'hivegrowth2' }] }],
      ...[{ taskAt: [THIRD, 3] }, { event: ['timerdone', { name: 'hivegrowth' }] }],
      animover,
    ]),
    master(
      'queen-killed-asleep',
      [
        ...first,
        ...call,
        queenKilled,
        remove('beequeen'),
        ...grow('hivegrowth1', THIRD),
        ...[{ taskAt: [THIRD, 2] }, { event: ['timerdone', { name: 'hivegrowth2' }] }],
        ...[{ taskAt: [THIRD, 3] }, { event: ['timerdone', { name: 'hivegrowth' }] }],
      ],
      { asleep: true },
    ),
    master('other-timer', [{ event: ['timerdone', { name: 'other' }] }]),
    // OnLoad after the timer component loaded what was running, and the post pass over what the tracker found.
    master('load', [{ call: ['OnLoad'] }]),
    master('load-queenkilled', [{ call: ['OnLoad', { queenkilled: true }] }]),
    ...['hivegrowth', 'hivegrowth2', 'hivegrowth1', 'shorthivegrowth'].map(name =>
      master(`load-${name}`, [timers([name]), { call: ['OnLoad'] }]),
    ),
    master('post-pass', [{ call: ['OnLoadPostPass'] }]),
    master('post-pass-hive', [track('hive', HIVE), { call: ['OnLoadPostPass'] }, remove(HIVE)]),
    master('post-pass-queen', [track('queen', 'beequeen'), { call: ['OnLoadPostPass'] }, remove('beequeen')]),
  ],
  typeImports: [
    [instance, '../beequeenhivegrown'],
    [hive, '../beequeenhivegrown'],
    ['BeeQueenInstance', '../beequeen'],
    ['EntityPersistData', '../saveRecord'],
    ['NewEnts', '../prefabInstance'],
  ],
};

const same = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected beequeenhive ${what}: ${JSON.stringify(actual)}`);
  }
};
const BASE = { entity: 1 };
const GROWN = { entity: 2 };
const plays = (recording, who) => firstArgs(ops(recording, 'AnimState', 'PlayAnimation', who));
const capsules = (recording, who) => firstArgs(ops(recording, 'Physics', 'SetCapsule', who));
const sounds = (recording, who) => firstArgs(ops(recording, 'SoundEmitter', 'PlaySound', who));
const shown = (recording, who) => firstArgs(ops(recording, 'AnimState', 'Show', who)).at(-1);
/** The delays of `who`'s DoTaskInTime calls to the named callback. */
const delays = (recording, callback, who) =>
  ops(recording, 'inst', 'DoTaskInTime', who)
    .filter(op => op.args[1]?.name === callback)
    .map(op => op.args[0]);

function config(snapshot) {
  const find = name => {
    const recording = snapshot.recordings.find(candidate => candidate.scenario.name === name);
    if (!recording) {
      throw new Error(`No beequeenhive scenario ${name}`);
    }
    return recording;
  };
  const client = find('client');
  const server = find('master');
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [animation, ...otherArt] = animAssets(client);
  same([animation, build, otherArt], [`anim/${bank}.zip`, bank, []], 'art layout');
  same([facings(client), ops(client, 'AnimState', 'SetFinalOffset').length], [1, 0], 'face mode or final offset');
  if (snapshot.skins?.length) {
    throw new Error('beequeenhive has no original skins; record their branches');
  }
  const [initialClip] = plays(client);
  const scales = args(client, 'Transform', 'SetScale');
  same(new Set(scales).size, 1, 'uniform scale');
  same(args(client, 'Physics', 'SetMass'), [0], 'mass');

  // The growing hive: hole, small, medium and large, each with its capsule, then the hammer.
  const growth = find('grow-first');
  const [spawnRadius, small, medium, large] = capsules(growth, GROWN);
  same(spawnRadius, large, 'grown radius');
  same(capsules(client), [small], 'base radius');
  const [, ...growClips] = plays(growth, GROWN);
  same(
    growClips,
    ['grow_hole_to_small', 'grow_small_to_medium', 'grow_medium_to_large', 'large'],
    'growing clips of the hive',
  );
  same(plays(find('grow-short'), { entity: 3 }).slice(1), growClips, 'growing clips of a short growth');
  const [growSound, ...moreSounds] = sounds(growth, GROWN);
  same(moreSounds, [growSound, growSound], 'growing sounds');
  const [mediumDelay, largeDelay] = delays(growth, 'OnHoneyTask', GROWN);
  same(shown(growth, GROWN), 'honey3', 'honey of a grown hive');
  const [firstSeconds] = delays(server, 'OnTimerDone', BASE);

  // The short growth leaves one work and a longer wait before it comes back.
  const [, shortSeconds] = delays(find('grow-short'), 'OnTimerDone', BASE);
  const [shortRegen] = delays(find('grow-short'), 'OnTimerDone', { entity: 3 });
  same(shortRegen, 8 * server.tuning.SEG_TIME, 'regeneration of a short growth');

  // A killed queen: three growths.
  const killed = find('queen-killed');
  // The hive she came out of went before she was tracked, which started a short growth that she stops.
  const [first, stopped, ...thirds] = delays(killed, 'OnTimerDone', BASE);
  same([first, stopped, thirds.length, new Set(thirds).size], [firstSeconds, shortSeconds, 3, 1], 'growth timers');
  same(thirds[0], server.tuning.BEEQUEEN_RESPAWN_TIME / 3, 'growth interval');
  const [growing, growingName] = killed.operations.filter(op => op.kind === 'return' && op.name !== 'OnSave');
  const [hole, holeName] = server.operations.filter(op => op.kind === 'return');
  same([growing.args, hole.args], [['GROWING'], [{ kind: 'nil' }]], 'status');

  const { clips, clipsNotInBank, dynamicClips } = snapshotClips(snapshot, animation, bank, 1);
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build: archiveName(animation),
    initialClip,
    clips,
    clipsNotInBank,
    dynamicClips,
    clipSeconds: clipSeconds(bankClips(animation, bank), 'beequeenhive'),
    tags: tags(client),
    scale: scales[0],
    radii: { small, medium, large },
    sortOrder: args(client, 'AnimState', 'SetSortOrder')[0],
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    hiddenLayers: firstArgs(ops(client, 'AnimState', 'Hide')),
    growSound,
    honeyDelays: { medium: mediumDelay, large: largeDelay },
    growth: { first: firstSeconds, short: shortSeconds, interval: thirds[0] },
    shortHive: { workLeft: 1, regen: shortRegen },
    names: { hole: holeName.args[0], growing: growingName.args[0] },
    status: growing.args[0],
    scrapbookProxy: written(client, 'inst', 'scrapbook_proxy'),
  };
}

function signatures(snapshot) {
  const base = { parameters: [instance], returnType: 'void' };
  const removed = type => ({ parameters: [type], returnType: 'void' });
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      ...persistRegistrations(instance, ['OnLoad', 'OnSave']),
      {
        kind: 'write',
        target: 'inst',
        name: 'OnLoadPostPass',
        parameters: [instance, 'NewEnts', 'EntityPersistData'],
        returnType: 'void',
      },
      {
        kind: 'write',
        target: 'inst',
        name: 'displaynamefn',
        parameters: [instance],
        returnType: 'string',
      },
    ],
    localContracts: {
      StopHiveGrowthTimer: base,
      StartHiveGrowthTimer: base,
      OnQueenRemoved: removed('BeeQueenInstance'),
      EnableBase: { parameters: [instance, 'boolean'], returnType: 'void' },
      OnHiveRemoved: removed(hive),
      OnHiveShortGrowAnimOver: removed(hive),
      OnHiveLongGrowAnimOver: removed(hive),
      BaseGetStatus: { parameters: [instance], returnType: 'string | undefined' },
      base_fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'beequeenhive', profile, config, signatures };
