import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  one,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from './stickhead-signatures.mjs';

const instance = 'NightmareGrowthInstance';
const crack = 'NightmareGrowthCrackInstance';
const inspect = reader => [
  { returns: ['inspectable', 'getstatus'] },
  { returns: ['inspectable', 'descriptionfn'], reader },
];
const master = (name, seed, steps, options = {}) => ({
  name,
  master: true,
  seed,
  spawnStubs: ['collapse_small'],
  steps,
  ...options,
});

const profile = {
  file: 'prefabs/nightmaregrowth.lua',
  requires: ['strings'],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    // DoTaskInTime(0, SpawnCrack) with nothing near, both viewers, the saved fields and the crack's removal.
    master(
      'master',
      42,
      [{ save: true }, { task: true }, ...inspect(false), ...inspect(true), { save: true }, { event: ['onremove'] }],
      { tuning: ['SANITYAURA_SUPERHUGE'] },
    ),
    // Another crack rotation, with a workable neighbour to destroy and one that cannot be worked; then grow.
    master('master-grow', 43, [{ call: ['growfn'] }, { task: true }], {
      findEntities: [{ workable: true }, { workable: false }],
    }),
    master('master-load', 42, [
      { call: ['OnLoad', { crack_rotation: 123, storyprogress: 3 }] },
      { task: true },
      ...inspect(true),
      { save: true },
    ]),
    { name: 'master-story', master: true, seed: 42, inspections: 7 },
  ],
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    [instance, '../nightmaregrowth'],
    [crack, '../nightmaregrowth'],
    ['NightmareGrowthViewer', '../nightmaregrowth'],
  ],
};

const returned = (recording, target, name) => firstArgs(ops(recording, target, name, { kind: 'return' }));

function config(snapshot) {
  const [client, master_, grow, load, story] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [animation, ...others] = animAssets(client);
  if (bank !== build || animation !== `anim/${bank}.zip` || others.length || facings(client) !== 1) {
    throw new Error('Unsupported nightmaregrowth art layout');
  }
  const catalog = snapshotClips(snapshot, animation, bank, 1);
  if (Object.keys(catalog.clipsNotInBank).length || catalog.dynamicClips.length) {
    throw new Error('Expected every nightmaregrowth clip in its bank');
  }
  const [initialClip, ...initialLoop] = args(client, 'AnimState', 'PlayAnimation');
  if (initialLoop.length) {
    throw new Error('Expected PlayAnimation without a loop');
  }
  const spawn = recording => one(recording, 'global', 'SpawnPrefab', { entity: 0 }).args;
  const [crackPrefab, { entity: crackEntity }] = spawn(master_);
  const crackCall = (name, target = 'AnimState') => args(master_, target, name, { entity: crackEntity });
  const [crackClip, crackLoop] = crackCall('PlayAnimation');
  const [orientation, layer] = [crackCall('SetOrientation')[0], crackCall('SetLayer')[0]];
  if (crackLoop !== false || crackCall('SetBank')[0] !== bank || crackCall('SetBuild')[0] !== bank) {
    throw new Error('Unsupported nightmaregrowth crack art');
  }
  const rotation = (recording, entity) => firstArgs(ops(recording, 'Transform', 'SetRotation', { entity }));
  const growCrack = grow.operations.find(op => op.name === 'SpawnPrefab' && op.args[0] === crackPrefab).args[1].entity;
  const loadCrack = spawn(load)[1].entity;
  const [drawn] = rotation(master_, crackEntity),
    [drawnGrow] = rotation(grow, growCrack);
  if (
    [drawn, drawnGrow].some(value => !(value >= 0 && value < 360)) ||
    drawn === drawnGrow ||
    rotation(load, loadCrack).at(-1) !== 123
  ) {
    throw new Error('Unexpected nightmaregrowth crack rotations');
  }
  const saves = [master_, load].map(recording => returned(recording, 'inst', 'OnSave'));
  if (
    JSON.stringify(saves) !==
    JSON.stringify([
      [saves[0][0], { crack_rotation: drawn, storyprogress: 1 }],
      [{ crack_rotation: 123, storyprogress: 3 }],
    ])
  ) {
    throw new Error(`Unexpected nightmaregrowth saves ${JSON.stringify(saves)}`);
  }
  const destroyed = grow.operations.filter(op => op.name === 'Destroy');
  const collapses = grow.operations.filter(op => op.name === 'SpawnPrefab' && op.args[0] === 'collapse_small');
  if (destroyed.length !== 1 || collapses.length !== 1) {
    throw new Error('Expected grow to destroy the one workable neighbour');
  }
  const search = master_.operations.find(op => op.name === 'FindEntities').args;
  const [crackSound, growSound] = firstArgs(ops(grow, 'SoundEmitter', 'PlaySound'));
  const growDelay = ops(grow, 'inst', 'DoTaskInTime')
    .map(op => op.args[0])
    .find(seconds => seconds > 0);
  // rune_AdvanceStory counts up over fresh entities and starts again after the last line.
  const progress = firstArgs(ops(story, 'inst', 'storyprogress', { kind: 'write', entity: null }));
  const storyLines = Math.max(...progress);
  if (progress.some((line, index) => line !== (index % storyLines) + 1) || progress.length <= storyLines) {
    throw new Error(`Unexpected nightmaregrowth story lines ${progress}`);
  }
  const aura = written(master_, 'components.sanityaura', 'aura');
  if (aura !== -master_.tuning.SANITYAURA_SUPERHUGE) {
    throw new Error('Unexpected nightmaregrowth aura');
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    facings: 1,
    initialClip,
    ...catalog,
    tags: tags(client),
    physicsRadius: args(client, 'Physics', 'SetCapsule')[0],
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    aura,
    storyLines,
    destroy: { radius: search[3], oneOf: Object.values(search[6]) },
    growSoundDelay: growDelay,
    sounds: { crack: crackSound, grow: growSound },
    crack: {
      prefab: crackPrefab,
      initialClip: crackClip,
      orientation,
      layer,
      sortOrder: crackCall('SetSortOrder')[0],
      tags: firstArgs(ops(master_, 'inst', 'AddTag', { entity: crackEntity })),
      persists: written(master_, 'inst', 'persists', { entity: crackEntity }),
      rotation: { min: 0, maxExclusive: 360 },
    },
  };
}

const callback = { parameters: [instance], returnType: 'void' };
function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {
      rune_AdvanceStory: callback,
      grow: callback,
      SpawnCrack: callback,
      PlayGrowSound: callback,
      crackfn: { parameters: [], returnType: crack },
    },
    registrations: [
      {
        target: 'components.inspectable',
        name: 'getstatus',
        kind: 'write',
        parameters: [instance],
        returnType: 'undefined',
      },
      {
        target: 'components.inspectable',
        name: 'descriptionfn',
        kind: 'write',
        parameters: [instance, 'NightmareGrowthViewer'],
        returnType: 'string | undefined',
      },
      { target: 'inst', name: 'ListenForEvent', kind: 'call', state: 'onremove', ...callback },
      ...persistRegistrations(instance),
    ],
  });
}

export default { prefab: 'nightmaregrowth', profile, config, signatures };
