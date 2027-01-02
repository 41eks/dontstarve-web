import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'StatueMaxwellInstance';
/** doCharlieTest's two math.random() < 0.5 rolls; the source literal, which the seeds below straddle. */
const CHARLIE_CHANCE = 0.5;
const full = { set: ['workable', 'workleft', 10] };
const charlieTask = { taskAt: 0 };
const work = workleft => ({ work: ['SetOnWorkCallback', workleft] });
/** OnWork's work left at a full, a medium and a low pose. */
const POSE_WORK = [8, 5, 2];

const master = (name, options = {}) => ({ name, master: true, seed: 42, ...options });

const profile = {
  file: 'prefabs/statuemaxwell.lua',
  scenes: standardScenes('statuemaxwell', {
    chains: ['blast'],
    prefabFiles: ['prefabs/statuemaxwell.lua'],
    animations: { statue_maxwell: ['statue_maxwell.zip'] },
    extraModules: ['components/lootdropper'],
  }),
  // componentutil.lua defines MakeRoseTarget_CreateFuel; it reads STRINGS while it loads.
  requires: ['strings', 'componentutil'],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    // doCharlieTest at 0 seconds: seed 40 rolls no vines; 47 vines on a statue it leaves whole; 49 and 51 vines and
    // WorkedBy(TheWorld, math.random(1, MARBLEPILLAR_MINE - 2)) on a full statue.
    ...[
      ['charlie-none', 40],
      ['charlie-vines', 47],
      ['charlie-worked', 49],
      ['charlie-worked-2', 51],
    ].map(([name, seed]) =>
      master(name, { seed, tuning: ['MARBLEPILLAR_MINE'], steps: [full, charlieTask, { save: true }] }),
    ),
    // The same draws as charlie-worked on a statue that is no longer full: no work.
    master('charlie-worn', { seed: 49, steps: [{ set: ['workable', 'workleft', 8] }, charlieTask] }),
    // OnLoad restores the vines; a saved charlie_test is not copied, so the test rolls again.
    master('load', {
      seed: 40,
      steps: [
        { call: ['OnLoad', { charlie_test: true, charlies_work: true }] },
        full,
        charlieTask,
        { save: true },
        { call: ['OnLoad', {}] },
      ],
    }),
    // OnWork's hit and idle poses, then the last strike.
    master('work', {
      spawnStubs: ['rock_break_fx'],
      steps: [...POSE_WORK.map(work), work(0)],
    }),
  ],
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    [instance, '../statuemaxwell'],
  ],
};

const same = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected statuemaxwell ${what}: ${JSON.stringify(actual)}`);
  }
};
const plays = recording => ops(recording, 'AnimState', 'PlayAnimation').map(op => op.args);
const pushes = recording => ops(recording, 'AnimState', 'PushAnimation').map(op => op.args);
const returned = (recording, target, name) => firstArgs(ops(recording, target, name, { kind: 'return' }));
const vines = recording => firstArgs(ops(recording, 'AnimState', 'AddOverrideBuild'));
const worked = recording => ops(recording, 'components.workable', 'WorkedBy').map(op => op.args[1]);

function config(snapshot) {
  const find = name => {
    const recording = snapshot.recordings.find(candidate => candidate.scenario.name === name);
    if (!recording) {
      throw new Error(`No statuemaxwell scenario ${name}`);
    }
    return recording;
  };
  const client = find('client');
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [animation, buildArchive, vineArchive] = animAssets(client);
  same([animation, buildArchive], [`anim/${bank}.zip`, `anim/${build}.zip`], 'art layout');
  const [[initialClip, ...initialLoop]] = plays(client);
  same([initialLoop, written(client, 'inst', 'scrapbook_anim')], [[], initialClip], 'initial clip');
  if (facings(client) !== 1 || ops(client, 'AnimState', 'SetFinalOffset').length) {
    throw new Error('Unexpected statuemaxwell face mode or final offset');
  }

  // doCharlieTest: the vine build, and on a full statue the head start it works off.
  const none = find('charlie-none');
  const workLeft = none.tuning.MARBLEPILLAR_MINE;
  same(args(none, 'components.workable', 'SetWorkLeft'), [workLeft], 'work left');
  same(args(none, 'components.workable', 'SetWorkAction')[0].name, 'ACTIONS.MINE', 'work action');
  const workRange = [1, workLeft - 2];
  same([vines(none), worked(none), returned(none, 'inst', 'OnSave')], [[], [], [{ charlie_test: true }]], 'no vines');
  const vineBuild = archiveName(vineArchive).replace(/\.zip$/, '');
  const charlie = { charlie_test: true, charlies_work: true };
  same([vines(find('charlie-vines')), worked(find('charlie-vines'))], [[vineBuild], []], 'vines');
  for (const name of ['charlie-worked', 'charlie-worked-2']) {
    const recording = find(name);
    const [amount, ...more] = worked(recording);
    if (more.length || !Number.isSafeInteger(amount) || amount < workRange[0] || amount > workRange[1]) {
      throw new Error(`Unexpected statuemaxwell head start in ${name}: ${worked(recording)}`);
    }
    same([vines(recording), returned(recording, 'inst', 'OnSave')], [[vineBuild], [charlie]], name);
  }
  same(new Set(['charlie-worked', 'charlie-worked-2'].map(name => worked(find(name))[0])).size, 2, 'head start draws');
  same([vines(find('charlie-worn')), worked(find('charlie-worn'))], [[vineBuild], []], 'worn statue');

  // OnLoad applies the saved vines; the test rolls again because the saved charlie_test is dropped. Its
  // `not data.charlie_test` branch copies only a missing test: OnLoad({}) writes nil.
  const load = find('load');
  same(
    [vines(load), firstArgs(ops(load, 'inst', 'charlie_test', { kind: 'write' }))],
    [[vineBuild], [true, { kind: 'nil' }]],
    'load',
  );
  same(returned(load, 'inst', 'OnSave'), [charlie], 'loaded save');

  // OnWork: hit_<pose> then idle_<pose> by the share of work left, the last strike unlocking the formal sketch.
  const workRecording = find('work');
  const poseFractions = { low: 1 / 3, med: 2 / 3 };
  const pose = left =>
    left < workLeft * poseFractions.low ? 'low' : left < workLeft * poseFractions.med ? 'med' : 'full';
  same(
    [plays(workRecording).slice(1), pushes(workRecording)],
    [POSE_WORK.map(left => [`hit_${pose(left)}`]), POSE_WORK.map(left => [`idle_${pose(left)}`])],
    'work poses',
  );
  const [breakFx] = args(workRecording, 'global', 'SpawnPrefab', { entity: 0 });
  const unlocks = ops(workRecording, 'TheWorld', 'PushEvent', { entity: 0 }).map(op => op.args);
  same([breakFx, unlocks], ['rock_break_fx', [['ms_unlockchesspiece', 'formal']]], 'last strike');
  same(
    [ops(workRecording, 'components.lootdropper', 'DropLoot').length, ops(workRecording, 'inst', 'Remove').length],
    [1, 1],
    'loot and removal',
  );

  const [[lootTableName, lootTable]] = ops(client, 'global', 'SetSharedLootTable', { entity: 0 }).map(op => op.args);
  same(args(none, 'components.lootdropper', 'SetChanceLootTable'), [lootTableName], 'loot table');
  const { clips, clipsNotInBank, dynamicClips } = snapshotClips(snapshot, animation, bank, 1);
  for (const level of ['full', 'med', 'low']) {
    for (const clip of [`hit_${level}`, `idle_${level}`]) {
      if (!clips[clip]) {
        throw new Error(`statuemaxwell's bank has no ${clip}`);
      }
    }
  }
  const [physicsRadius, physicsHeight] = args(client, 'Physics', 'SetCapsule');
  same(physicsHeight, 2, 'obstacle height');
  return {
    archive: archiveName(animation),
    bank,
    build: archiveName(buildArchive),
    vineBuild: archiveName(vineArchive),
    initialClip,
    clips,
    clipsNotInBank,
    dynamicClips,
    tags: tags(client),
    physicsRadius,
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    workAction: 'MINE',
    workLeft,
    poseFractions,
    charlieChance: CHARLIE_CHANCE,
    charlieWorkRange: workRange,
    charlieDelay: 0,
    breakFx,
    unlock: unlocks[0][1],
    lootTable: lootTable.map(([prefab, chance]) => ({ prefab, chance })),
    hauntCooldown: written(none, 'components.hauntable', 'cooldown'),
    roseinspectable: {
      forcedInduceCooldownOnActivate: args(none, 'components.roseinspectable', 'SetForcedInduceCooldownOnActivate')[0],
    },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      ...workableRegistrations(instance),
      { target: 'inst', name: 'DoTaskInTime', kind: 'call', state: 0, parameters: [instance], returnType: 'void' },
      ...persistRegistrations(instance),
    ],
    localContracts: {
      invokecharliesanger: { parameters: [instance], returnType: 'void' },
      doCharlieTest: { parameters: [instance], returnType: 'void' },
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'statuemaxwell', profile, config, signatures };
