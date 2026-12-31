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
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'StatueMarbleInstance';
const file = 'prefabs/statue_marble.lua';
const PREFABS = ['statue_marble', 'statue_marble_muse', 'statue_marble_pawn'];
/** SetStatueType(inst, math.random(4)): the preset each seed's draw must fall in. */
const TYPE_IDS = [1, 2, 3, 4];
/** Seeds whose draw is typeid 1, 2, 3 and 4. */
const TYPE_SEEDS = [53, 42, 50, 44];

const master = (prefab, name, options = {}) => ({
  name: `${prefab}-${name}`,
  prefab,
  master: true,
  seed: 42,
  ...options,
});
const status = { returns: ['inspectable', 'getstatus'] };
const lootSetup = { run: ['lootdropper', 'SetLootSetupFn', 'lootdropper'] };
const work = workleft => ({ work: ['SetOnWorkCallback', workleft] });
/** OnWorked's work left at a full, a medium and a low pose. */
const POSE_WORK = [9, 6, 3];

const profile = {
  file,
  scenes: standardScenes('statue_marble', {
    chains: ['blast'],
    prefabFiles: ['prefabs/statue_marble.lua'],
    animations: { statue_small: ['statue_small.zip'] },
    extraModules: ['components/lootdropper'],
  }),
  scenarios: [
    ...PREFABS.map(prefab => ({ name: `${prefab}-client`, prefab, master: false, seed: 42 })),
    // GenericFn's draw: each typeid, its status, LootSetFn's sketch and the saved typeid.
    ...TYPE_SEEDS.map((seed, index) =>
      master('statue_marble', `type${index + 1}`, { seed, steps: [status, lootSetup, { save: true }] }),
    ),
    // SpecificFn(1) and SpecificFn(4) override the draw.
    ...PREFABS.slice(1).map(prefab => master(prefab, 'master', { steps: [status, lootSetup, { save: true }] })),
    // OnWorked's three poses and the last strike (typeid 2 unlocks the muse).
    master('statue_marble', 'work', {
      tuning: ['MARBLEPILLAR_MINE'],
      spawnStubs: ['rock_break_fx'],
      steps: [...POSE_WORK.map(work), work(0)],
    }),
    // A pawn's last strike unlocks the pawn; typeid 3 (the urn) unlocks nothing.
    master('statue_marble_pawn', 'work', { spawnStubs: ['rock_break_fx'], steps: [work(0)] }),
    master('statue_marble', 'type3-work', { seed: 50, spawnStubs: ['rock_break_fx'], steps: [work(0)] }),
    // OnLoad: a specific typeid renames a generic statue; OnWorkLoad replays the saved work left's pose.
    master('statue_marble', 'load', {
      steps: [
        { call: ['OnLoad', { typeid: 1 }] },
        status,
        { save: true },
        { call: ['OnLoad', { typeid: 3 }] },
        { call: ['OnLoad', { typeid: 4 }] },
        { call: ['OnLoad', {}] },
        { set: ['workable', 'workleft', 2] },
        { work: ['SetOnLoadFn'] },
      ],
    }),
  ],
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
    ['LootDropper', '../../../componets/src/lootdropper'],
    ['StatueMarbleTypeId', '../statue_marble'],
    [instance, '../statue_marble'],
  ],
};

const same = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected statue_marble ${what}: ${JSON.stringify(actual)}`);
  }
};
/** The typeid writes after the constructor's default, which SetStatueType makes. */
const typeWrites = recording => firstArgs(ops(recording, 'inst', 'typeid', { kind: 'write' }));
const returned = (recording, target, name) => firstArgs(ops(recording, target, name, { kind: 'return' }));
const plays = recording => firstArgs(ops(recording, 'AnimState', 'PlayAnimation'));
const overrides = recording => ops(recording, 'AnimState', 'OverrideSymbol').map(op => op.args);
const unlocks = recording =>
  ops(recording, 'TheWorld', 'PushEvent', { entity: 0 })
    .filter(op => op.args[0] === 'ms_unlockchesspiece')
    .map(op => op.args[1]);

function config(snapshot) {
  const find = name => {
    const recording = snapshot.recordings.find(candidate => candidate.scenario.name === name);
    if (!recording) {
      throw new Error(`No statue_marble scenario ${name}`);
    }
    return recording;
  };
  const client = find('statue_marble-client');
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const animation = `anim/${bank}.zip`;
  same(build, bank, 'build');
  // The four swap builds in typeid order, then the bank archive.
  same(animAssets(client), [...TYPE_IDS.map(id => `anim/${bank}_type${id}_build.zip`), animation], 'archives');
  const [initialClip, ...initialLoop] = args(client, 'AnimState', 'PlayAnimation');
  same(initialLoop, [], 'initial loop argument');
  // GenericFn shows type 1 before the master draw replaces it.
  const [[swapSymbol, defaultBuild, sourceSymbol]] = overrides(client);
  same([swapSymbol, sourceSymbol], ['swap_statue', 'swap_statue'], 'swap symbol');
  const typeBuild = id => `${bank}_type${id}_build`;
  same(defaultBuild, typeBuild(1), 'default swap build');
  for (const prefab of PREFABS) {
    const recording = find(`${prefab}-client`);
    same(
      [tags(recording), args(recording, 'inst', 'SetPrefabNameOverride'), overrides(recording)],
      [tags(client), ['statue_marble'], [[swapSymbol, defaultBuild, sourceSymbol]]],
      `${prefab} client`,
    );
  }
  if (facings(client) !== 1 || ops(client, 'AnimState', 'SetFinalOffset').length) {
    throw new Error('Unexpected statue_marble face mode or final offset');
  }

  // Each seed's draw: typeid, its swap build, status, LootSetFn's sketch and save.
  const sketches = {};
  TYPE_IDS.forEach(id => {
    const recording = find(`statue_marble-type${id}`);
    const [defaultId, ...drawn] = typeWrites(recording);
    same([defaultId, drawn.at(-1) ?? defaultId], [1, id], `draw for type ${id}`);
    same(overrides(recording).at(-1), [swapSymbol, typeBuild(id), sourceSymbol], `type ${id} swap`);
    same(returned(recording, 'components.inspectable', 'getstatus'), [`TYPE${id}`], `type ${id} status`);
    same(returned(recording, 'inst', 'OnSave'), [{ typeid: id }], `type ${id} save`);
    const loot = ops(recording, 'components.lootdropper', 'SetLoot').map(op => op.args[0]);
    sketches[id] = loot.length ? loot[0][0].replace(/^chesspiece_(.*)_sketch$/, '$1') : '';
    if (loot.length > 1 || (loot.length && !loot[0][0].endsWith('_sketch'))) {
      throw new Error(`Unexpected statue_marble type ${id} loot: ${JSON.stringify(loot)}`);
    }
  });
  same(sketches, { 1: 'muse', 2: 'muse', 3: '', 4: 'pawn' }, 'sketches');

  // SpecificFn(id): the scrapbook fields, then SetStatueType(id) over GenericFn's draw.
  const prefabs = Object.fromEntries(
    PREFABS.map(prefab => {
      if (prefab === 'statue_marble') {
        return [prefab, { typeid: null }];
      }
      const recording = find(`${prefab}-master`);
      const typeid = typeWrites(recording).at(-1);
      same(written(recording, 'inst', 'scrapbook_build'), typeBuild(typeid), `${prefab} scrapbook build`);
      same(returned(recording, 'inst', 'OnSave'), [{ typeid }], `${prefab} save`);
      return [prefab, { typeid }];
    }),
  );
  same([prefabs.statue_marble_muse.typeid, prefabs.statue_marble_pawn.typeid], [1, 4], 'specific typeids');

  // OnWorked: the pose by the share of MARBLEPILLAR_MINE left, then the last strike.
  const workRecording = find('statue_marble-work');
  const workLeft = args(workRecording, 'components.workable', 'SetWorkLeft')[0];
  same(workRecording.tuning.MARBLEPILLAR_MINE, workLeft, 'work left');
  same(args(workRecording, 'components.workable', 'SetWorkAction')[0].name, 'ACTIONS.MINE', 'work action');
  const poses = { low: 1 / 3, med: 2 / 3 };
  const pose = left => (left < workLeft * poses.low ? 'low' : left < workLeft * poses.med ? 'med' : initialClip);
  same(plays(workRecording).slice(1), POSE_WORK.map(pose), 'work poses');
  const [breakFx] = args(workRecording, 'global', 'SpawnPrefab', { entity: 0 });
  same([breakFx, unlocks(workRecording)], ['rock_break_fx', ['muse']], 'muse break');
  same(unlocks(find('statue_marble_pawn-work')), ['pawn'], 'pawn break');
  same(unlocks(find('statue_marble-type3-work')), [], 'urn break');
  for (const name of ['statue_marble-work', 'statue_marble_pawn-work', 'statue_marble-type3-work']) {
    const recording = find(name);
    same(
      [ops(recording, 'components.lootdropper', 'DropLoot').length, ops(recording, 'inst', 'Remove').length],
      [1, 1],
      `${name} loot and removal`,
    );
  }

  // OnLoad: typeid 1 and 4 keep their specific prefab names; OnWorkLoad shows the saved work left's pose.
  const load = find('statue_marble-load');
  const specificStatues = Object.fromEntries(
    ops(load, 'inst', 'SetPrefabName').map((op, index) => [[1, 4][index], op.args[0]]),
  );
  same(specificStatues, { 1: 'statue_marble_muse', 4: 'statue_marble_pawn' }, 'specific statues');
  same(plays(load).at(-1), pose(2), 'loaded pose');

  const [[lootTableName, lootTable]] = ops(client, 'global', 'SetSharedLootTable', { entity: 0 }).map(op => op.args);
  const master1 = find('statue_marble-type1');
  same(args(master1, 'components.lootdropper', 'SetChanceLootTable'), [lootTableName], 'loot table');
  const { clips, clipsNotInBank, dynamicClips } = snapshotClips(snapshot, animation, bank, 1);
  for (const clip of [initialClip, 'med', 'low']) {
    if (!clips[clip]) {
      throw new Error(`statue_marble's bank has no ${clip}`);
    }
  }
  const [physicsRadius, physicsHeight] = args(client, 'Physics', 'SetCapsule');
  same(physicsHeight, 2, 'obstacle height');
  return {
    archive: archiveName(animation),
    bank,
    build: bank,
    initialClip,
    clips,
    clipsNotInBank,
    dynamicClips,
    tags: tags(client),
    physicsRadius,
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    prefabNameOverride: args(client, 'inst', 'SetPrefabNameOverride')[0],
    swapSymbol,
    typeIds: TYPE_IDS,
    defaultTypeId: 1,
    typeBuilds: Object.fromEntries(TYPE_IDS.map(id => [id, typeBuild(id)])),
    sketches,
    specificStatues,
    prefabs,
    workAction: 'MINE',
    workLeft,
    poseFractions: poses,
    breakFx,
    lootTable: lootTable.map(([prefab, chance]) => ({ prefab, chance })),
    hauntCooldown: written(master1, 'components.hauntable', 'cooldown'),
    scrapbook: { anim: written(find('statue_marble_muse-master'), 'inst', 'scrapbook_anim') },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      {
        target: 'components.workable',
        name: 'SetOnWorkCallback',
        kind: 'call',
        parameters: [
          instance,
          `Parameters<WorkableOnWorkFn<${instance}>>[1] | undefined`,
          `Parameters<WorkableOnWorkFn<${instance}>>[2]`,
        ],
        returnType: 'void',
      },
      { target: 'components.workable', name: 'SetOnLoadFn', kind: 'call', parameters: [instance], returnType: 'void' },
      {
        target: 'components.lootdropper',
        name: 'SetLootSetupFn',
        kind: 'call',
        parameters: ['LootDropper'],
        returnType: 'void',
      },
      {
        target: 'components.inspectable',
        name: 'getstatus',
        kind: 'write',
        parameters: [instance],
        returnType: 'string',
      },
      ...persistRegistrations(instance),
    ],
    localContracts: {
      SetStatueType: { parameters: [instance, 'StatueMarbleTypeId | undefined'], returnType: 'void' },
      GenericFn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'statue_marble', profile, config, signatures };
