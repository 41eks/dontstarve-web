import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  hammerWorkable,
  one,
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

const instance = 'SupportPillarInstance';
const PLAN = 40;
const add = num => ({ component: ['constructionsite', 'AddMaterial', 'rocks', num] });
const load = (reinforced, regen) => ({ call: ['OnLoad', { reinforced, regen }] });
const hit = (numworks = 1, locomotor = false) => ({ work: ['SetOnWorkCallback', 4, numworks], locomotor });
const animover = { event: ['animover'] };
const constructed = { run: ['constructionsite', 'SetOnConstructedFn', 'self'] };
const quake = [{ event: ['startquake', { debrisperiod: 0.5 }] }, { task: true }];
const master = (name, steps, options = {}) => ({
  name,
  master: true,
  seed: 42,
  planAmount: PLAN,
  lootEntities: true,
  spawnStubs: ['collapse_big', 'rocks'],
  tuning: ['SUPPORT_PILLAR_REINFORCED_LEVELS'],
  steps,
  ...options,
});

const profile = {
  file: 'prefabs/support_pillar.lua',
  requires: ['prefabutil'],
  stubs: {
    // recipes.lua CONSTRUCTION_PLANS and the scaffold's ingredients, which LootSetupFn reads.
    support_pillar_recipes:
      "CONSTRUCTION_PLANS = { support_pillar = { { type = 'rocks', amount = 40 } } } AllRecipes = { support_pillar_scaffold = { ingredients = { { type = 'cutstone', amount = 1 }, { type = 'boards', amount = 2 } } } }",
  },
  scenes: standardScenes('support_pillar', {
    chains: ['blast', 'sinking'],
    prefabFiles: ['prefabs/support_pillar.lua', 'prefabs/inv_rocks.lua', 'prefabs/constructionsite_classified.lua'],
    animations: { support_pillar: ['support_pillar.zip'], rocks: ['rocks.zip'] },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    // The last one-shot task is DoTaskInTime(0, RegisterPathFinding); the save is of a pillar without material.
    master('master', [
      { task: true },
      { save: true },
      { run: ['lootdropper', 'SetLootSetupFn', 'lootdropper'] },
      { call: ['OnRemoveEntity'] },
    ]),
    // Full and reinforced: the levels go first, then one material a hit down to the collapse and its wreck.
    master('master-hit', [
      add(PLAN),
      load(1),
      { save: true },
      hit(0),
      hit(),
      hit(1, true),
      hit(),
      animover,
      hit(1000),
      animover,
      hit(),
      animover,
      hit(),
      { work: ['SetOnFinishCallback', 0] },
    ]),
    master('master-levels', [load(), add(1), load(), add(9), load(), add(10), load(), add(20), load()]),
    master('master-constructed', [add(5), constructed, constructed, animover, add(35), constructed, animover]),
    master('master-reinforced', [{ call: ['MakeReinforced', 'build'] }, animover, { save: true }]),
    master('master-reinforced-anim', [{ call: ['MakeReinforced', 'idle_repair'] }, { call: ['MakeReinforced'] }], {
      currentBuild: 'support_pillar',
    }),
    master('master-quake', [add(12), load(), ...quake, animover, ...quake, ...quake, animover], { seed: 43 }),
    master('master-quake-collapse', [add(1), load(), ...quake, animover, animover]),
    master('master-quake-hit', [add(12), load(), ...quake, hit()], { currentFrame: 20 }),
    master('master-quake-interrupted', [
      add(12),
      load(),
      { call: ['OnEntitySleep'] },
      { call: ['OnEntityWake'] },
      quake[0],
      ...quake,
      hit(),
    ]),
    master('master-asleep', [add(12), load()], { asleep: true }),
  ],
  clipDomains: () => ({ 'inst.suffix': ['', '_1', '_2', '_3', '_4'], suffix: ['_1', '_2', '_3'], anim: [] }),
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
    ['LootDropper', '../../../componets/src/lootdropper'],
    [instance, '../support_pillar'],
  ],
};

function config(snapshot) {
  const [client, pillar, hits, levels] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [animation, ...others] = animAssets(client);
  const [initialClip, ...loop] = args(client, 'AnimState', 'PlayAnimation');
  if (animation !== `anim/${bank}.zip` || build !== bank || others.length || loop.length) {
    throw new Error('Unsupported support_pillar art layout');
  }
  const catalog = snapshotClips(snapshot, animation, bank, facings(client));
  const [, height] = args(client, 'Physics', 'SetCapsule');
  const played = firstArgs(ops(levels, 'AnimState', 'PlayAnimation')).slice(1);
  if (JSON.stringify(played) !== JSON.stringify(['idle_4', 'idle_3', 'idle_2', 'idle_1', 'idle'])) {
    throw new Error(`Unexpected support_pillar levels ${played}`);
  }
  const { SUPPORT_PILLAR_REINFORCED_LEVELS } = pillar.tuning;
  const wallOps = name => pillar.operations.filter(op => op.target === 'Pathfinder' && op.name === name);
  const walls = wallOps('AddWall');
  if (JSON.stringify(wallOps('RemoveWall').map(op => op.args)) !== JSON.stringify(walls.map(op => op.args))) {
    throw new Error('Unexpected support_pillar path finding walls');
  }
  const debris = hits.operations.filter(op => op.name === 'PlayAnimation' && op.entity !== hits.entity);
  const debrisClips = [...new Set(firstArgs(debris))];
  if (JSON.stringify(debrisClips) !== JSON.stringify(['hit_debris', 'collapse_top'])) {
    throw new Error(`Unexpected support_pillar debris ${debrisClips}`);
  }
  const erode = one(hits, 'global', 'ErodeAway', { entity: 0 });
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    facings: facings(client),
    initialClip,
    ...catalog,
    tags: tags(client),
    physics: { radius: args(client, 'Physics', 'SetCapsule')[0], height },
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    components: firstArgs(ops(pillar, 'inst', 'AddComponent')),
    constructionPrefab: args(pillar, 'components.constructionsite', 'SetConstructionPrefab')[0],
    workable: {
      ...hammerWorkable(pillar, snapshot.prefab),
      tough: args(pillar, 'components.workable', 'SetRequiresToughWork')[0],
    },
    loot: args(pillar, 'components.lootdropper', 'SetLoot')[0],
    lootSpeedY: written(pillar, 'components.lootdropper', 'y_speed'),
    collapseMaterial: one(hits, 'inst', 'SetMaterial', { entity: null }).args[0],
    reinforcedLevels: SUPPORT_PILLAR_REINFORCED_LEVELS,
    walls: walls.map(op => [op.args[0], op.args[2]]),
    debris: {
      hitClip: debrisClips[0],
      collapseClip: debrisClips[1],
      erodeDelay: erode.args[1],
      finalOffset: ops(hits, 'AnimState', 'SetFinalOffset', { entity: null })[0].args[0],
      tags: firstArgs(ops(hits, 'inst', 'AddTag', { entity: debris[0].entity })),
    },
    sounds: {
      collapse: ops(hits, 'SoundEmitter', 'PlaySound')[0].args[0],
      debris: ops(hits, 'SoundEmitter', 'PlaySound', { entity: debris[0].entity })[0].args[0],
    },
  };
}

const callback = { parameters: [instance], returnType: 'void' };
function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {
      ...Object.fromEntries(
        [
          'UnregisterPathFinding',
          'RegisterPathFinding',
          'OnDebrisFXDirty',
          'OnLevelDirty',
          'DoRegen',
          'DoQuake',
          'UpdateLevel',
        ].map(name => [name, callback]),
      ),
      PushDebrisFX: { parameters: [instance, 'number'], returnType: 'void' },
      ToggleOrRestartRegen: { parameters: [instance, 'number | undefined'], returnType: 'void' },
      SetEnableWatchQuake: { parameters: [instance, 'boolean', 'boolean | undefined'], returnType: 'void' },
      IsQuakeAnim: { parameters: [instance], returnType: 'boolean' },
      IsHitAnim: { parameters: [instance], returnType: 'boolean' },
      GetMaterial: { parameters: ['string'], returnType: 'string' },
    },
    registrations: [
      ...workableRegistrations(instance),
      {
        target: 'components.lootdropper',
        name: 'SetLootSetupFn',
        kind: 'call',
        parameters: ['LootDropper'],
        returnType: 'void',
      },
      { target: 'components.constructionsite', name: 'SetOnConstructedFn', kind: 'call', ...callback },
      ...['OnEntitySleep', 'OnEntityWake'].map(name => ({ target: 'inst', name, kind: 'write', ...callback })),
      {
        target: 'inst',
        name: 'MakeReinforced',
        kind: 'write',
        parameters: [instance, 'string | undefined'],
        returnType: 'void',
      },
      // A listener on TheWorld.net: its callback's first argument is that source, outside the shared API table.
      { target: 'inst', name: 'ListenForEvent', kind: 'call', state: 'startquake', ...callback },
      ...persistRegistrations(instance),
    ],
  });
}

export default { prefab: 'support_pillar', profile, config, signatures };
