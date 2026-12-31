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
import { standardScenes } from './standard-scenes.mjs';

const instance = 'DaywalkerPillarInstance';

/**
 * prefabs/daywalker_pillar.lua fn. No SG or brain. The scenarios run the deferred ClearNearbyColliders, work the
 * pillar down through its three levels, finish it (fall, animover destroy) and save it; a load post pass without a
 * prisoner removes it. The chains and prisoner only exist with a Daywalker, which the project has not ported.
 */
const profile = {
  file: 'prefabs/daywalker_pillar.lua',
  scenes: standardScenes('daywalker_pillar', {
    chains: ['blast'],
    prefabFiles: ['prefabs/daywalker_pillar.lua', 'prefabs/inv_marble.lua'],
    animations: {
      daywalker_hole: ['daywalker_hole.zip'],
      daywalker_pillar: ['daywalker_pillar.zip'],
      marble: ['marble.zip'],
    },
    extraModules: ['components/lootdropper'],
  }),
  requires: ['util', 'componentutil'],
  // componentutil.lua reads the axis-alignment option labels at load.
  stubs: { strings: 'STRINGS = { UI = { OPTIONS = setmetatable({}, { __index = function() return "" end }) } }' },
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    { name: 'master', master: true, seed: 42, tuning: ['DAYWALKER_PILLAR_MINE'], steps: [{ task: true }] },
    {
      name: 'master-work',
      master: true,
      seed: 42,
      tuning: ['DAYWALKER_PILLAR_MINE'],
      spawnStubs: ['rock_break_fx'],
      steps: [
        { work: ['SetOnWorkCallback', 7] },
        { work: ['SetOnWorkCallback', 4] },
        { work: ['SetOnWorkCallback', 1] },
      ],
    },
    {
      name: 'master-finish',
      master: true,
      seed: 42,
      tuning: ['DAYWALKER_PILLAR_MINE'],
      steps: [{ work: ['SetOnFinishCallback'] }],
    },
    {
      name: 'master-load',
      master: true,
      seed: 42,
      tuning: ['DAYWALKER_PILLAR_MINE'],
      componentMethods: { entitytracker: ['GetEntity'] },
      steps: [{ call: ['OnLoadPostPass'] }],
    },
  ],
  typeImports: [[instance, '../daywalker_pillar']],
};

function config(snapshot) {
  const recordings = Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));
  const client = recordings.client;
  const master = recordings.master;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client);
  const [animation] = archives;
  if (archives.length !== 1 || animation !== `anim/${bank}.zip` || loop !== true || facings(client) !== 1) {
    throw new Error('Unsupported daywalker_pillar art layout');
  }
  const [minimapIcon] = args(client, 'MiniMapEntity', 'SetIcon');
  const [minimapPriority] = args(client, 'MiniMapEntity', 'SetPriority');
  const symbolLightOverrides = ops(client, 'AnimState', 'SetSymbolLightOverride').map(op => op.args[0]);
  const [workAction] = args(master, 'components.workable', 'SetWorkAction');
  const [workLeft] = args(master, 'components.workable', 'SetWorkLeft', { kind: 'call' });
  const [chanceLootTable] = args(master, 'components.lootdropper', 'SetChanceLootTable');
  const [lootTable, lootEntries] = ops(master, 'global', 'SetSharedLootTable', { entity: 0 })[0]?.args ?? [];
  const savestate = written(master, 'components.workable', 'savestate');
  const [scrapbookSpecialInfo] = [ops(master, 'inst', 'scrapbook_specialinfo', { kind: 'write' }).at(-1)?.args[0]];
  const taskDelays = ops(master, 'inst', 'DoTaskInTime').map(op => op.args[0]);
  if (
    workAction?.name !== 'ACTIONS.MINE' ||
    workLeft !== master.tuning.DAYWALKER_PILLAR_MINE ||
    chanceLootTable !== lootTable ||
    lootTable !== 'daywalker_pillar' ||
    savestate !== true ||
    taskDelays.some(delay => typeof delay !== 'number' || delay < 0.2 || delay > 0.4)
  ) {
    throw new Error('Unexpected daywalker_pillar workable or task values');
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip,
    loop,
    facings: 1,
    ...snapshotClips(snapshot, animation, bank, 1),
    tags: tags(client, snapshot.file),
    minimapIcon,
    minimapPriority,
    symbolLightOverrides,
    workable: { action: workAction.name.slice('ACTIONS.'.length), workLeft, savestate },
    loot: { table: lootTable, entries: lootEntries },
    scrapbookSpecialInfo,
    clearCollidersDelay: { base: 1, variance: 1, scale: 0.2 },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'daywalker_pillar', profile, config, signatures };
