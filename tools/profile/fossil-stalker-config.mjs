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
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const file = 'prefabs/fossil_mound.lua';
const instance = 'FossilStalkerInstance';
// NUM_FORMS, MAX_MOUND_SIZE and MOUND_WRONG_START_SIZE in fossil_mound.lua.
const MAX_FORM = 3;
const MAX_SIZE = 8;
const WRONG_START_SIZE = 5;
const FORM_DRAW = [-1, MAX_FORM];
const poses = Array.from({ length: MAX_SIZE }, (_, i) => [
  `1_${i + 1}`,
  ...(i + 1 < WRONG_START_SIZE ? [] : [`2_${i + 1}`, `3_${i + 1}`]),
]);
const repair = { field: ['repairable', 'onrepaired', 'self'] };
const load = data => ({ call: ['OnLoad', data] });

const profile = {
  file,
  requires: ['util', 'mathutil'],
  scenes: standardScenes('fossil_stalker', {
    chains: ['blast', 'sinking'],
    prefabFiles: ['prefabs/fossil_mound.lua', 'prefabs/fossil_piece.lua'],
    animations: { fossil_stalker: ['fossil_stalker.zip'], fossil_piece: ['fossil_piece.zip'] },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    ...[42, 50, 11, 9].map(seed => ({
      name: `master-repair-${seed}`,
      master: true,
      seed,
      steps: [
        { returns: ['inspectable', 'getstatus'] },
        ...Array.from({ length: MAX_SIZE - 1 }, () => repair),
        { returns: ['inspectable', 'getstatus'] },
        { save: true },
      ],
    })),
    {
      name: 'master-load-and-hammer',
      master: true,
      seed: 42,
      spawnStubs: ['collapse_small'],
      steps: [
        load({ moundsize: 8, form: 1 }),
        { returns: ['inspectable', 'getstatus'] },
        load({ moundsize: 6, wrong: true }),
        { save: true },
        { run: ['lootdropper', 'SetLootSetupFn', 'lootdropper'] },
        { work: ['SetOnWorkCallback', 5, 1] },
      ],
    },
  ],
  clipDomains: () => ({ 'tostring(inst.form).."_"..tostring(inst.moundsize)': poses.flat() }),
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
    ['LootDropper', '../../../componets/src/lootdropper'],
    [instance, '../fossil_stalker'],
  ],
};

function config(snapshot) {
  const [client, ...masterScenarios] = snapshot.recordings;
  const [master] = masterScenarios;
  const load = masterScenarios.at(-1);
  const [animation] = animAssets(client);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop = false] = args(client, 'AnimState', 'PlayAnimation');
  const plays = recording => firstArgs(ops(recording, 'AnimState', 'PlayAnimation'));
  const draws = masterScenarios.slice(0, -1).map(recording => {
    const forms = firstArgs(ops(recording, 'inst', 'form', { kind: 'write' }));
    const initialForm = forms[0];
    const randomForm = forms.at(-1);
    if (
      initialForm !== 1 ||
      !Number.isInteger(randomForm) ||
      randomForm < Math.max(1, FORM_DRAW[0]) ||
      randomForm > FORM_DRAW[1] ||
      !plays(recording).includes(`${randomForm}_${WRONG_START_SIZE}`) ||
      !plays(recording).includes(`${randomForm}_${MAX_SIZE}`)
    ) {
      throw new Error(`Unexpected fossil mound form in ${recording.scenario.name}`);
    }
    return randomForm;
  });
  if (new Set(draws).size !== MAX_FORM || !plays(load).includes('2_6')) {
    throw new Error('Expected distinct repair forms and the legacy wrong-form load pose');
  }
  const [physicsRadius, physicsHeight] = args(client, 'Physics', 'SetCapsule');
  const [workAction] = args(master, 'components.workable', 'SetWorkAction');
  const [minSize] = ops(master, 'components.workable', 'SetWorkLeft')[0].args;
  const [maxSize] = args(master, 'components.workable', 'SetMaxWork');
  const [loot] = args(load, 'components.lootdropper', 'SetLoot');
  const [collapse] = args(load, 'global', 'SpawnPrefab', { entity: 0 });
  const [collapseMaterial] = args(load, 'inst', 'SetMaterial', { entity: null });
  const clipTable = snapshotClips(snapshot, animation, bank, facings(client));
  if (maxSize !== MAX_SIZE || minSize !== 1 || poses.flat().some(clip => !clipTable.clips[clip])) {
    throw new Error('Fossil mound ranges disagree with the recorded workable or bank');
  }
  if (loot.length !== 6 || new Set(loot).size !== 1 || collapse !== 'collapse_small') {
    throw new Error('Expected six fossil pieces and a small collapse from the loaded mound');
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip,
    loop,
    tags: tags(client),
    physicsRadius,
    physicsHeight,
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    initialForm: 1,
    wrongStartSize: WRONG_START_SIZE,
    maxForm: MAX_FORM,
    formDraw: FORM_DRAW,
    poses,
    size: { min: minSize, max: maxSize },
    workable: {
      action: workAction.name.slice('ACTIONS.'.length),
      saveState: written(master, 'components.workable', 'savestate'),
    },
    repairable: {
      material: written(master, 'components.repairable', 'repairmaterial'),
      noannounce: written(master, 'components.repairable', 'noannounce'),
    },
    repairSound: firstArgs(ops(master, 'SoundEmitter', 'PlaySound'))[0],
    hauntCooldown: written(master, 'components.hauntable', 'cooldown'),
    lootPrefab: loot[0],
    collapse: { size: collapse.slice('collapse_'.length), material: collapseMaterial },
    ...clipTable,
  };
}

function signatures(snapshot) {
  const callback = (target, name, kind, parameters, returnType = 'void') => ({
    target,
    name,
    kind,
    parameters,
    returnType,
  });
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      ...persistRegistrations(instance),
      ...workableRegistrations(instance),
      callback('components.lootdropper', 'SetLootSetupFn', 'call', ['LootDropper']),
      callback('components.repairable', 'onrepaired', 'write', [instance]),
      callback('components.inspectable', 'getstatus', 'write', [instance], 'string | undefined'),
    ],
    localContracts: {
      UpdateFossileMound: { parameters: [instance, 'number', 'boolean | undefined'], returnType: 'void' },
    },
  });
}

export default { prefab: 'fossil_stalker', profile, config, signatures };
