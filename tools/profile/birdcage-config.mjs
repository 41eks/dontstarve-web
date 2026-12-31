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

const instance = 'BirdcageInstance';
const SOUNDS = { chirp: 'chirp', death: 'death' };
const field = (name, ...rest) => ({ field: [name, ...rest] });
const occupy = [{ occupied: true }, field('occupiable', 'onoccupied', 'self', 'occupant')];
const empty = [{ occupied: false }, field('occupiable', 'onemptied', 'self', 'occupant')];
const status = { returns: ['inspectable', 'getstatus'] };
const accepts = item => ({ run: ['trader', 'SetAcceptTest', 'self', item] });
const feed = (item, random = 0) => [field('trader', 'onaccept', 'self', 'giver', item), { task: true, random }];
const idle = random => ({ periodic: true, random });
const hammer = { work: ['SetOnFinishCallback', 0] };
const master = (name, steps, options = {}) => ({
  name,
  master: true,
  seed: 42,
  worldComponents: {},
  lootEntities: true,
  spawnStubs: ['collapse_small', 'smallmeat', 'canary_poisoned'],
  occupant: { prefab: 'canary', percent: 1, sleeper: true, sounds: SOUNDS },
  steps,
  ...options,
});
const hungry = percent => ({ occupant: { prefab: 'canary', percent, sleeper: true, sounds: SOUNDS } });

const profile = {
  file: 'prefabs/birdcage.lua',
  requires: ['prefabutil', 'util'],
  stubs: {
    // Prefabs with one vegetable's seeds; the default sleep and wake tests pass; a luck roll without luck.
    birdcage_globals:
      'Prefabs = { carrot_seeds = true } DefaultSleepTest = function() return true end DefaultWakeTest = function() return false end TryLuckRoll = function(_, chance) return math.random() <= chance end',
  },
  scenes: standardScenes('birdcage', {
    chains: ['blast', 'sinking'],
    prefabFiles: ['prefabs/birdcage.lua', 'prefabs/papyrus.lua', 'prefabs/goldnugget.lua', 'prefabs/seeds.lua'],
    animations: {
      birdcage: ['bird_cage.zip'],
      papyrus: ['papyrus.zip'],
      goldnugget: ['gold_nugget.zip'],
      seeds: ['seeds.zip'],
    },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master(
      'master',
      [status, { save: true }, { call: ['OnLoadPostPass'] }, { event: ['onbuilt'] }, { observer: 'near' }],
      {
        skins: true,
        tuning: ['FEED_BIRD_POOP_CHANCE'],
      },
    ),
    master('master-occupied', [
      ...occupy,
      status,
      { save: true },
      ...[
        'item:carrot:VEGGIE',
        'item:seeds:SEEDS',
        'item:carrot_seeds:SEEDS',
        'item:meat:MEAT',
        'item:berries:VEGGIE',
        'item:bird_egg:MEAT',
        'item:log:',
      ].map(accepts),
      ...feed('item:carrot:VEGGIE'),
      ...feed('item:meat:MEAT'),
      ...feed('item:seeds:SEEDS', 0),
      ...feed('item:seeds:SEEDS', 0.9),
      field('trader', 'onrefuse', 'self', 'item:log:'),
      ...[0.25, 0.55, 0.75].map(idle),
      { run: ['sleeper', 'SetSleepTest', 'self'] },
      { run: ['sleeper', 'SetWakeTest', 'self'] },
      { event: ['gotosleep'] },
      { event: ['onwakeup'] },
      { work: ['SetOnWorkCallback', 1] },
      { observer: 'near' },
      ...empty,
      { work: ['SetOnWorkCallback', 1] },
      hammer,
    ]),
    master('master-asleep', [...occupy, status, ...feed('item:meat:MEAT'), { occupied: true }, hammer], {
      asleep: true,
    }),
    master('master-hungry', [...occupy, status, idle(0.25), idle(0.75)], hungry(0.5)),
    master('master-starving', [...occupy, status, idle(0.25), idle(0.8)], hungry(0.2)),
    // occupiable: the bird leaves before onperishfn; its meat rots on the shelf, is taken and the cage takes birds again.
    master('master-starved', [
      ...occupy,
      ...empty,
      field('occupiable', 'onperishfn', 'self', 'occupant'),
      status,
      { save: true },
      { run: ['shelf', 'SetOnShelfItem', 'self', 'item:smallmeat:MEAT'] },
      { event: ['perished'] },
      { task: true },
      status,
      { call: ['OnLoadPostPass'] },
      { run: ['shelf', 'SetOnTakeItem', 'self', 'taker', 'item:smallmeat:MEAT'] },
      { occupied: true },
      { run: ['shelf', 'SetOnShelfItem', 'self', 'item:smallmeat:MEAT'] },
      { run: ['shelf', 'SetOnTakeItem', 'self', 'taker', 'item:smallmeat:MEAT'] },
    ]),
    master(
      'master-load',
      [
        { call: ['OnLoad', { CAGE_STATE: '_skeleton', bird_type: 'crow' }] },
        { call: ['OnLoad', { CAGE_STATE: '_sick', bird_type: 'canary' }] },
        { task: true, random: 0.25 },
        { task: true, random: 0.75 },
      ],
      { animationLength: 2 },
    ),
    master(
      'master-poisoned',
      [...occupy, { event: ['birdpoisoned', { bird: 'occupant', poisoned_prefab: 'canary_poisoned' }] }, status],
      { worldComponents: { toadstoolspawner: {} } },
    ),
    master(
      'master-mutant',
      [...occupy, ...feed('item:meat:MEAT'), ...feed('item:carrot:VEGGIE'), { observer: 'near' }],
      {
        occupant: {
          prefab: 'bird_mutant',
          tags: ['bird_mutant'],
          percent: 1,
          sleeper: true,
          sounds: SOUNDS,
          aura: -0.5,
        },
      },
    ),
    ...[false, true].map(cooldown =>
      master(
        `master-rift${cooldown ? '-cooldown' : ''}`,
        [
          ...occupy,
          accepts('item:moonglass_charged:LUNAR_SHARDS'),
          accepts('item:meat:MEAT'),
          ...feed('item:moonglass_charged:LUNAR_SHARDS'),
          ...feed('item:moonglass:LUNAR_SHARDS'),
        ],
        {
          occupant: { prefab: 'mutatedbird', tags: ['bird_mutant_rift'], percent: 1, infused: 50, cooldown },
        },
      ),
    ),
  ],
  // PlayStateAnim / PushStateAnim: "Only use for hit and idle anims".
  clipDomains: () => ({
    'anim..inst.CAGE_STATE': ['idle', 'hit'].flatMap(anim =>
      ['_death', '_skeleton', '_empty', '_bird', '_sick'].map(state => anim + state),
    ),
  }),
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['TradeItem', '../../../componets/src/trader'],
    [instance, '../birdcage'],
    ['BirdcageStatus', '../birdcage'],
  ],
};

function config(snapshot) {
  const [client, master, occupied] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [animation, ...birdBuilds] = animAssets(client);
  const [initialClip, ...loop] = args(client, 'AnimState', 'PlayAnimation');
  if (animation !== `anim/${build}.zip` || facings(client) !== 1 || loop.length) {
    throw new Error('Unsupported birdcage art layout');
  }
  const skins = Object.fromEntries(
    master.skins.map(({ name, operations }) => {
      const [setSkin, ...rest] = operations.filter(op => op.name !== 'HasTag');
      if (setSkin?.name !== 'SetSkin' || setSkin.args[1] !== build || rest.length) {
        throw new Error(`Unsupported ${name} init_fn`);
      }
      return [name, `dynamic/${setSkin.args[0]}.zip`];
    }),
  );
  const [snowSymbol, snowBuild, snowSource] = args(client, 'AnimState', 'OverrideSymbol');
  const period = new Set(firstArgs(ops(occupied, 'inst', 'DoPeriodicTask')));
  if (period.size !== 1) {
    throw new Error('Expected one birdcage animation period');
  }
  const own = tags(client, 'prefabs/birdcage.lua');
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    birdBuilds: birdBuilds.map(archiveName),
    facings: 1,
    initialClip,
    ...snapshotClips(snapshot, animation, bank, 1),
    skins,
    tags: own,
    snow: {
      tag: tags(client).at(-1),
      symbol: snowSymbol,
      build: snowBuild,
      source: snowSource,
      layer: args(client, 'AnimState', 'Hide')[0],
    },
    lunarHail: {
      totalWork: args(master, 'components.lunarhailbuildup', 'SetTotalWorkAmount')[0],
      moonGlass: args(master, 'components.lunarhailbuildup', 'SetMoonGlassAmount')[0],
    },
    physicsRadius: args(client, 'Physics', 'SetCapsule')[0],
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    workable: hammerWorkable(master, snapshot.prefab),
    inventorySlots: written(master, 'components.inventory', 'maxslots'),
    occupantType: written(master, 'components.occupiable', 'occupanttype'),
    collapseMaterial: one(occupied, 'inst', 'SetMaterial', { entity: null }).args[0],
    animationPeriod: [...period][0],
    digestDelay: ops(occupied, 'inst', 'DoTaskInTime').find(op => op.source.file === 'prefabs/birdcage.lua').args[0],
    poopChance: master.tuning.FEED_BIRD_POOP_CHANCE,
  };
}

const callback = { parameters: [instance], returnType: 'void' };
function signatures(snapshot) {
  const write = (component, name, parameters, returnType = 'void') => ({
    target: `components.${component}`,
    name,
    kind: 'write',
    parameters,
    returnType,
  });
  const setter = (...rest) => ({ ...write(...rest), kind: 'call' });
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {
      GetBird: { parameters: [instance], returnType: 'ItemEntity | undefined' },
      SetBirdType: { parameters: [instance, 'string | undefined'], returnType: 'void' },
      GetHunger: { parameters: ['ItemEntity | undefined'], returnType: 'number' },
      ...Object.fromEntries(
        [
          'StartAnimationTask',
          'StopAnimationTask',
          'DoAnimationTask',
          'OnBirdRot',
          'DoSickAnimationTask',
          'StartSickAnimationTask',
        ].map(name => [name, callback]),
      ),
    },
    registrations: [
      ...workableRegistrations(instance),
      write('inspectable', 'getstatus', [instance], 'BirdcageStatus'),
      write('occupiable', 'onoccupied', [instance, 'ItemEntity']),
      write('occupiable', 'onemptied', [instance, 'ItemEntity | undefined']),
      write('occupiable', 'onperishfn', [instance, 'ItemEntity']),
      setter('trader', 'SetAcceptTest', [instance, 'TradeItem'], 'boolean'),
      write('trader', 'onaccept', [instance, 'unknown', 'TradeItem']),
      write('trader', 'onrefuse', [instance, 'TradeItem']),
      write('sanityaura', 'aurafn', [instance, 'unknown'], 'number'),
      setter('shelf', 'SetOnShelfItem', [instance, 'ItemEntity']),
      setter('shelf', 'SetOnTakeItem', [instance, 'unknown', 'ItemEntity']),
      setter('sleeper', 'SetSleepTest', [instance], 'boolean'),
      setter('sleeper', 'SetWakeTest', [instance], 'boolean'),
      ...persistRegistrations(instance),
      { target: 'inst', name: 'OnLoadPostPass', kind: 'write', ...callback },
    ],
  });
}

export default {
  prefab: 'birdcage',
  profile,
  config,
  signatures,
  // The skin import, save converter and building placer read the catalog's row: its art and recorded skins.
  catalog: config => ({
    birdcage: {
      archive: config.archive,
      idleAnimation: config.initialClip,
      skinArchives: Object.fromEntries(Object.entries(config.skins).sort(([a], [b]) => (a < b ? -1 : 1))),
    },
  }),
};
