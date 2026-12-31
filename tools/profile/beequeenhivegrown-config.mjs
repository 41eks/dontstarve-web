import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  firstArgs,
  hammerWorkable,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'BeeQueenHiveInstance';
/** What SetHoneyLevel shows the honey of: the hive, or the base while it grows. */
const either = `${instance} | BeeQueenHiveBaseInstance`;
const PREFAB = { prefab: 'beequeenhivegrown' };
/** The hammering player: alive, so OnWorked rolls for the queen and the loot. */
const PLAYER = 'entity:player:health';
/** One HAMMER work through the original workable; `random` is every roll the hit makes. */
const hit = (random, numworks = 1, worker = PLAYER) => ({
  component: ['workable', 'WorkedBy', worker, numworks],
  random,
});
/** The timer component's task after `seconds`, then the timerdone it pushed. */
const regen = seconds => [{ taskAt: seconds }, { event: ['timerdone', { name: 'hiveregen' }] }];
const master = (name, steps = [], options = {}) => ({
  name,
  ...PREFAB,
  master: true,
  seed: 42,
  taskHandles: true,
  animationLength: 0.8,
  queries: { health: { IsDead: false } },
  // LaunchAt's direction: the player faces the hive.
  instanceQueries: { GetAngleToPoint: 0 },
  spawnStubs: ['honey_splash', 'honey', 'honeycomb', 'beequeen'],
  spawnStubPhysics: true,
  spawnStubMethods: ['ForceFacePoint'],
  // The queen's sg and combat, for DoSpawnQueen.
  creatureStubs: ['beequeen'],
  spawnComponents: { beequeen: ['combat'] },
  steps,
  ...options,
});
const real = (name, steps, options = {}) =>
  master(name, steps, { sourceComponents: ['workable', 'timer'], ...options });

const profile = {
  file: 'prefabs/beequeenhive.lua',
  scenes: standardScenes('beequeenhivegrown', {
    chains: ['blast'],
    prefabFiles: ['prefabs/beequeenhive.lua', 'prefabs/fx.lua'],
    animations: { bee_queen_hive: ['bee_queen_hive.zip'], honey_splash: ['honey_splash.zip'] },
  }),
  // componentutil.lua defines TryLuckRoll and reads STRINGS while it loads; physics.lua defines LaunchAt.
  requires: ['strings', 'componentutil', 'physics'],
  stubs: {
    // actions.lua gives each action its ID, which workable.lua's tag setters read.
    beequeenhive_globals:
      'ACTIONS.HAMMER.id = "HAMMER" ACTIONS.CHOP.id = "CHOP" ' +
      // The hive stands on land, for LaunchAt's teleport.
      'TheWorld.Map.IsLandTileAtPoint = function() return true end',
  },
  scenarios: [
    { name: 'client', ...PREFAB, master: false, seed: 42 },
    master('master', [], {
      skins: true,
      tuning: ['BEEQUEEN_SPAWN_MAX_WORK', 'BEEQUEEN_SPAWN_WORK_THRESHOLD', 'SEG_TIME'],
    }),
    // OnWorked by a player with every roll fixed: honey, honeycomb, nothing, and nothing from the last work.
    real('work-honey', [hit(0.3)]),
    real('work-honeycomb', [hit(0.005)]),
    real('work-no-loot', [hit(0.6)]),
    // Below the threshold of 12 the roll against min(.8, 1 - workleft / 12) comes first: 5 left fails .9 and passes .5.
    real('work-no-queen', [hit(0.9, 11)]),
    real('work-queen', [hit(0.5, 11), { taskAt: 0.8 }]),
    // The last work is put back to 1 before anything else, and OnWorked still sees 0.
    real('work-out', [hit(0.9, 16)]),
    // Hits that no living player made: no roll, no loot.
    real('work-other', [hit(0.3, 1, 'entity:monster:health')]),
    real('work-ghost', [hit(0.3, 1, 'entity:player,playerghost:health')]),
    // hiveregen: 14 → 15 turns level 2 into 3 after the transition's 10 frames; 15 → 16 changes nothing and ends it.
    real('regen', [hit(0.9, 2), ...regen(120), { taskAt: 10 / 30 }, ...regen(30)]),
    real('regen-asleep', [hit(0.9, 2), ...regen(120)], { asleep: true }),
    real('regen-other-timer', [hit(0.9, 2), { event: ['timerdone', { name: 'other' }] }]),
    // A hit cancels the honey level the transition was about to show.
    real('regen-hit', [hit(0.9, 2), ...regen(120), hit(0.9, 6)]),
    // OnLoad refreshes the honey from the work the component has loaded.
    ...[16, 14, 12, 9, 1].map(workleft =>
      real(`load-${workleft}`, [
        { component: ['workable', 'OnLoad', { maxwork: 16, workleft }] },
        { call: ['OnLoad', {}] },
      ]),
    ),
  ],
  typeImports: [
    [instance, '../beequeenhivegrown'],
    ['BeeQueenHiveBaseInstance', '../beequeenhivegrown'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['EntityPersistData', '../saveRecord'],
  ],
};

const same = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected beequeenhivegrown ${what}: ${JSON.stringify(actual)}`);
  }
};
const plays = recording => ops(recording, 'AnimState', 'PlayAnimation').map(op => op.args);
const pushes = recording => ops(recording, 'AnimState', 'PushAnimation').map(op => op.args);
const hidden = recording => firstArgs(ops(recording, 'AnimState', 'Hide'));
const shown = recording => firstArgs(ops(recording, 'AnimState', 'Show'));
const spawned = recording => firstArgs(ops(recording, 'global', 'SpawnPrefab', { entity: 0 }));
/** The delays of the recording's DoTaskInTime calls to the named callback. */
const delays = (recording, callback) =>
  ops(recording, 'inst', 'DoTaskInTime')
    .filter(op => op.args[1]?.name === callback)
    .map(op => op.args[0]);

function config(snapshot) {
  const find = name => {
    const recording = snapshot.recordings.find(candidate => candidate.scenario.name === name);
    if (!recording) {
      throw new Error(`No beequeenhivegrown scenario ${name}`);
    }
    return recording;
  };
  const client = find('client');
  const server = find('master');
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [animation, ...otherArt] = animAssets(client);
  same([animation, build, otherArt], [`anim/${bank}.zip`, bank, []], 'art layout');
  const [[initialClip]] = plays(client);
  same([plays(client), written(client, 'inst', 'scrapbook_anim')], [[[initialClip]], initialClip], 'initial clip');
  same([facings(client), ops(client, 'AnimState', 'SetFinalOffset').length], [1, 0], 'face mode or final offset');
  if (snapshot.skins?.length) {
    throw new Error('beequeenhivegrown has no original skins; record their branches');
  }

  const scales = args(client, 'Transform', 'SetScale');
  same(new Set(scales).size, 1, 'uniform scale');
  const [physicsRadius, physicsHeight] = args(client, 'Physics', 'SetCapsule');
  same(physicsHeight, 2, 'obstacle height');

  const work = hammerWorkable(server, 'beequeenhivegrown');
  const [maxWork] = args(server, 'components.workable', 'SetMaxWork');
  same([maxWork, work.workLeft], [server.tuning.BEEQUEEN_SPAWN_MAX_WORK, maxWork], 'work');
  same(written(server, 'components.workable', 'savestate'), true, 'savestate');

  // OnWorked: the sound, the hit clips, the splash, then one launched loot by the roll.
  const honey = find('work-honey');
  const [, [hitClip]] = plays(honey);
  const [hitSound] = args(honey, 'SoundEmitter', 'PlaySound');
  same(pushes(honey), [[initialClip, false]], 'hit queue');
  const [splashFx, honeyLoot] = spawned(honey);
  const [, combLoot] = spawned(find('work-honeycomb'));
  same([splashFx, honeyLoot, combLoot], ['honey_splash', 'honey', 'honeycomb'], 'splash and loot');
  for (const name of ['work-no-loot', 'work-no-queen', 'work-out', 'work-other', 'work-ghost']) {
    same(spawned(find(name)), [splashFx], `spawns in ${name}`);
  }
  const launch = ops(honey, 'Physics', 'Teleport', { entity: null }).map(op => op.args);
  const [[x, startheight, z]] = launch;
  const startradius = Number(Math.hypot(x, z).toFixed(6));

  // The queen: the hive goes, and she emerges.
  const queen = find('work-queen');
  same(spawned(queen), [splashFx, 'beequeen'], 'queen spawn');
  same(ops(queen, 'inst', 'Remove').length, 1, 'hive removal');
  const threshold = server.tuning.BEEQUEEN_SPAWN_WORK_THRESHOLD;
  // GetCurrentAnimationLength of the hit, which she waits for.
  const hitSeconds = clipSeconds(bankClips(animation, bank), 'beequeenhivegrown')[hitClip];

  // hiveregen: the wait after a hit, then one segment per work; the transition shows the old level for 10 frames.
  const regen = find('regen');
  const [regenDelay, regenInterval] = delays(regen, 'OnTimerDone');
  const { SEG_TIME } = server.tuning;
  same([regenDelay, regenInterval], [4 * SEG_TIME, SEG_TIME], 'regen timers');
  const [honeyDelay, ...moreDelays] = delays(regen, 'OnHoneyTask');
  same(moreDelays, [], 'honey tasks');
  const transitionClip = plays(regen)[2][0];
  same(delays(find('regen-asleep'), 'OnHoneyTask'), [], 'asleep honey tasks');

  // RefreshHoneyState on load, from full to the last work.
  const levels = [16, 14, 12, 9, 1].map(workleft => [workleft, shown(find(`load-${workleft}`)).at(-1)]);
  const honeyLayers = [0, 1, 2, 3].map(level => `honey${level}`);
  same(
    levels,
    [3, 2, 1, 0, 0].map((level, index) => [[16, 14, 12, 9, 1][index], honeyLayers[level]]),
    'honey levels',
  );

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
    tags: tags(client),
    scale: scales[0],
    physicsRadius,
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    pointOfInterestHeight: args(client, 'components.pointofinterest', 'SetHeight')[0],
    honeyLayers,
    hiddenLayers: hidden(client),
    workAction: work.action,
    workLeft: work.workLeft,
    maxWork,
    hitClip,
    hitSound,
    hitSeconds,
    queen: { prefab: spawned(queen)[1], threshold },
    splashFx,
    loot: { honeycomb: combLoot, honey: honeyLoot, launch: { startheight, startradius } },
    regen: { timer: 'hiveregen', delay: regenDelay, interval: regenInterval, transitionClip, honeyDelay },
    hauntCooldown: written(server, 'components.hauntable', 'cooldown'),
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [...workableRegistrations(instance), ...persistRegistrations(instance, ['OnLoad'])],
    localContracts: {
      OnHoneyTask: { parameters: [either, 'number'], returnType: 'void' },
      SetHoneyLevel: { parameters: [either, 'number', 'number | undefined'], returnType: 'void' },
      DoSpawnQueen: {
        parameters: [instance, 'Parameters<OnWorked>[1]', 'number', 'number', 'number'],
        returnType: 'void',
      },
      CalcHoneyLevel: { parameters: ['number'], returnType: 'number' },
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'beequeenhivegrown', profile, config, signatures };
