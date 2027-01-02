import {
  animAssets,
  archiveName,
  args,
  hammerWorkable,
  ops,
  prefabContract,
  snapshotClips,
  tags,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'CatcoonDenInstance';
const tuning = [
  'CATCOONDEN_REPAIR_TIME',
  'CATCOONDEN_REPAIR_TIME_VAR',
  'CATCOONDEN_REGEN_TIME',
  'CATCOONDEN_RELEASE_TIME',
  'CATCOONDEN_MAXCHILDREN',
  'CATCOONDEN_ENABLED',
  'CATCOONDEN_INV_SIZE',
  'CATCOON_DEN_LEASH_MAX_DIST',
];

/**
 * prefabs/catcoonden.lua fn. The client returns at the pristine boundary; MasterSim adds the workable, childspawner,
 * inventory, lootdropper, activatable, burnable, propagator, inspectable and hauntable components, the world-settings
 * timers and the save/load callbacks.
 */
const profile = {
  file: 'prefabs/catcoonden.lua',
  requires: ['class', 'util'],
  scenes: standardScenes('catcoonden', {
    chains: ['blast', 'fire', 'sinking'],
    extraModules: [
      'components/lootdropper',
      'behaviours/doaction',
      'behaviours/leash',
      'behaviours/follow',
      'behaviours/faceentity',
      'behaviours/chaseandattack',
    ],
    prefabFiles: ['prefabs/catcoonden.lua', 'prefabs/log.lua', 'prefabs/ash.lua', 'prefabs/catcoon.lua'],
    animations: {
      catcoon_den: ['catcoon_den.zip'],
      log: ['log.zip'],
      ashes: ['ash.zip'],
      catcoon: ['catcoon_basic.zip', 'catcoon_actions.zip'],
    },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      tuning,
      // Wake and sleep, a hit, the save data, a dead den loaded and woken (before and after its repair delay) and the
      // activate verb. inspections runs getstatus.
      steps: [
        { call: ['OnEntityWake'] },
        { call: ['OnEntitySleep'] },
        { work: ['SetOnWorkCallback'], x: 0 },
        { save: true },
        { call: ['OnLoad', { lives_left: 0, delay_remaining: 100 }] },
        { save: true },
        { call: ['OnEntityWake'] },
        { call: ['OnEntitySleep'] },
        { time: 200, call: ['OnEntityWake'] },
        { call: ['GetActivateVerb'] },
        { call: ['OnLoad', { _inv_age: { 1: 5 } }] },
        { field: ['childspawner', 'canspawnfn'] },
        {
          call: [
            'OnPreLoad',
            { childspawner: { timetonextspawn: 5, timetonextregen: 50, spawning: true, regening: false } },
          ],
        },
        { field: ['activatable', 'OnActivate', 'self'] },
        { field: ['childspawner', 'onchildkilledfn', 'self'] },
        { call: ['CacheItemsAtHome', 'self'] },
        { work: ['SetOnFinishCallback'], x: 0 },
      ],
      inspections: 1,
      // onhammered spawns the collapse fx; the den removes itself at the end.
      spawnStubs: ['collapse_small'],
    },
    // CATCOONDEN_ENABLED off: the childspawner starts with no children inside. A false tuning value cannot be
    // recorded in `tuning` (each listed value must be truthy), so only the override carries it.
    {
      name: 'master-disabled',
      master: true,
      seed: 43,
      tuning: tuning.filter(name => name !== 'CATCOONDEN_ENABLED'),
      tuningOverrides: { CATCOONDEN_ENABLED: false },
    },
  ],
  typeImports: [
    [instance, '../catcoonden'],
    ['EntityPersistData', '../saveRecord'],
  ],
};

function config(snapshot) {
  const [client, master] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client);
  const [animation] = archives;
  if (archives.length !== 1 || animation !== `anim/${bank}.zip` || animation !== `anim/${build}.zip`) {
    throw new Error('Unsupported catcoonden art layout');
  }
  const [icon] = args(client, 'MiniMapEntity', 'SetIcon');
  const { tuning: values } = master;
  // The keys onsave wrote across the recorded saves, in order.
  const savedKeys = [
    ...new Set(ops(master, 'inst', 'OnSave', { kind: 'return' }).flatMap(op => Object.keys(op.args[0] ?? {}))),
  ];
  const [snowSymbol, snowBuild, snowSource] = args(client, 'AnimState', 'OverrideSymbol');
  const [snowLayer] = args(client, 'AnimState', 'Hide');
  const [lunarWork] = args(master, 'components.lunarhailbuildup', 'SetTotalWorkAmount');
  const [lunarGlass] = args(master, 'components.lunarhailbuildup', 'SetMoonGlassAmount');
  const [sharedLoot] = ops(master, 'global', 'SetSharedLootTable', { entity: 0 });
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip,
    facings: 1,
    ...snapshotClips(snapshot, animation, bank, 1),
    tags: tags(client, snapshot.file),
    minimapIcon: icon,
    loot: { table: sharedLoot.args[0], entries: sharedLoot.args[1] },
    workable: hammerWorkable(master, 'catcoonden'),
    // catcoonden.lua MAX_LIVES.
    maxLives: 9,
    repair: { time: values.CATCOONDEN_REPAIR_TIME, variance: values.CATCOONDEN_REPAIR_TIME_VAR },
    childspawn: {
      regenTime: values.CATCOONDEN_REGEN_TIME,
      releaseTime: values.CATCOONDEN_RELEASE_TIME,
      maxChildren: values.CATCOONDEN_MAXCHILDREN,
      enabled: values.CATCOONDEN_ENABLED,
      inventorySlots: values.CATCOONDEN_INV_SIZE,
      leash: values.CATCOON_DEN_LEASH_MAX_DIST,
    },
    snow: { symbol: snowSymbol, build: snowBuild, source: snowSource, layer: snowLayer },
    lunarHail: { work: lunarWork, moonGlass: lunarGlass },
    savedKeys,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      fn: { parameters: [], returnType: instance },
      onhammered: { parameters: [instance], returnType: 'void' },
      onhit: { parameters: [instance], returnType: 'void' },
      OnEntityWake: { parameters: [instance], returnType: 'void' },
      OnEntitySleep: { parameters: [instance], returnType: 'void' },
      OnChildKilled: { parameters: [instance, 'unknown'], returnType: 'void' },
      OnInventoryFull: { parameters: [instance, 'unknown'], returnType: 'void' },
      OnCachedItemAtHome: { parameters: [instance, 'unknown'], returnType: 'void' },
      CacheItemsAtHome: { parameters: [instance, 'unknown'], returnType: 'void' },
      OnRansacked: { parameters: [instance, 'unknown'], returnType: 'boolean | string' },
      onsave: { parameters: [instance, 'EntityPersistData'], returnType: 'void' },
      onload: { parameters: [instance, 'EntityPersistData'], returnType: 'void' },
      getstatus: { parameters: [instance, 'unknown'], returnType: 'string | undefined' },
      canspawn: { parameters: [instance], returnType: 'boolean' },
      OnPreLoad: { parameters: [instance, 'EntityPersistData'], returnType: 'void' },
      GetActivateVerb: { parameters: [instance], returnType: 'string' },
    },
  });
}

export default { prefab: 'catcoonden', profile, config, signatures };
