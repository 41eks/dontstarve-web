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

const file = 'prefabs/klaus_sack.lua';
const prefab = 'klaus_sack';
const instance = 'KlausSackInstance';

const LOOT = [['amulet', 'goldnugget', 'charcoal'], [['winter_food1', 4]]];
/** `tracked`: what entitytracker:GetEntity answers for "klaus" and "key" in turn. */
const master = (name, options = {}) => ({
  name,
  master: true,
  seed: 42,
  taskHandles: true,
  state: { cycles: 30, winterlength: 15 },
  sourceComponents: ['klaussacklock', 'entitytracker'],
  componentMethods: {
    unwrappable: ['WrapItems'],
    lootdropper: ['FlingItem'],
    knownlocations: ['RememberLocation'],
    spawnfader: ['FadeIn'],
  },
  worldComponents: { klaussackloot: ['GetLoot'] },
  worldReturns: { GetLoot: LOOT },
  ...options,
});

const spawns = {
  spawnStubs: ['bundle', 'gift', 'boneshard', 'klaus', 'amulet', 'goldnugget', 'charcoal', 'winter_food1'],
  spawnStubMethods: ['SpawnDeer'],
  spawnComponents: {
    bundle: ['unwrappable'],
    gift: ['unwrappable'],
    winter_food1: ['stackable'],
    klaus: ['knownlocations', 'spawnfader'],
  },
};
/** components/klaussacklock.lua UseKey, with what it returns. */
const useKey = key => ({ component: ['klaussacklock', 'UseKey', key, 'doer'], capture: true });

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function config(snapshot) {
  const byName = Object.fromEntries(snapshot.recordings.map(r => [r.scenario.name.replace('master-', ''), r]));
  const { client, master: first } = byName;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [animation, ...others] = animAssets(client);
  if (animation !== `anim/${build}.zip` || others.length || facings(client) !== 1) {
    throw new Error('Unsupported klaus_sack art layout');
  }
  const catalog = snapshotClips(snapshot, animation, bank, 1);
  if (Object.keys(catalog.clipsNotInBank).length || catalog.dynamicClips.length) {
    throw new Error('Expected every klaus_sack clip in its bank');
  }
  const { state } = first.scenario;
  if (written(first, 'inst', 'despawnday') !== state.cycles + state.winterlength) {
    throw new Error('Expected klaus_sack to last a winter');
  }
  const sounds = recording => firstArgs(ops(recording, 'SoundEmitter', 'PlaySound'));
  const bundle = recording => ops(recording, 'global', 'SpawnPrefab', { entity: 0, line: 44 })[0].args[0];
  const used = recording => ops(recording, 'components.klaussacklock', 'UseKey', { kind: 'return' }).map(op => op.args);
  const [wrong, near] = [byName['wrong-key'], byName['wrong-key-near']];
  if (
    !same(used(byName['true-key']), [[true]]) ||
    !same(used(byName['true-key-klaus']), [[false, 'KLAUS']]) ||
    !same(used(wrong)[0], [false, 'WRONGKEY'])
  ) {
    throw new Error('Unexpected klaus_sack key results');
  }
  const search = (recording, i) => {
    const [, , radius, attempts, checkLos, ignoreWalls] = ops(recording, 'global', 'FindWalkableOffset', { entity: 0 })[
      i
    ].args;
    return { radius, attempts, checkLos, ignoreWalls };
  };
  const [, , , speedmult, startheight, startradius] = ops(wrong, 'global', 'LaunchAt', { entity: 0 })[0].args;
  return {
    prefab,
    archive: archiveName(animation),
    bank,
    build,
    facings: 1,
    initialClip: args(client, 'AnimState', 'PlayAnimation')[0],
    ...catalog,
    tags: tags(client, file),
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    physicsRadius: args(client, 'Physics', 'SetCapsule')[0],
    components: firstArgs(ops(first, 'inst', 'AddComponent')),
    /** OverrideSymbol(symbol, build, source) during Winter's Feast. */
    wintersFeastSymbols: Object.fromEntries(
      ops(byName['winters-feast'], 'AnimState', 'OverrideSymbol').map(({ args: [symbol, , source] }) => [
        symbol,
        source,
      ]),
    ),
    hauntCooldown: written(first, 'components.hauntable', 'cooldown'),
    bundle: { prefab: bundle(byName['true-key']), wintersFeast: bundle(byName['true-key-winters-feast']) },
    erodeDelay: ops(byName['true-key'], 'inst', 'DoTaskInTime').at(-1).args[0],
    shard: {
      prefab: ops(wrong, 'global', 'SpawnPrefab', { entity: 0 })[0].args[0],
      launch: { speedmult, startheight, startradius },
    },
    klaus: {
      prefab: ops(wrong, 'global', 'SpawnPrefab', { entity: 0, line: 115 })[0].args[0],
      far: search(wrong, 0),
      near: search(near, 1),
      playerRangeSq: ops(wrong, 'global', 'FindPlayersInRangeSq', { entity: 0 })[0].args[3],
    },
    sounds: { open: sounds(byName['true-key']), jiggle: sounds(wrong)[0] },
  };
}

export default {
  prefab,
  profile: {
    file,
    requires: ['prefabutil'],
    scenarios: [
      { name: 'client', master: false, seed: 42 },
      master('master', { tuning: [] }),
      master('master-winters-feast', { specialEvent: 'winters_feast' }),
      // OnInit, awake and asleep: the wake and sleep checks remove a sack past its despawnday.
      master('master-init', {
        steps: [
          { taskAt: 0 },
          { call: ['OnEntityWake'] },
          { call: ['OnLoad', { despawnday: 31 }] },
          { call: ['OnEntitySleep'] },
          { call: ['OnLoad', { despawnday: 30 }] },
          { call: ['OnEntitySleep'] },
        ],
      }),
      master('master-tracked', {
        steps: [
          { taskAt: 0 },
          { call: ['OnLoad', {}] },
          { component: ['entitytracker', 'TrackEntity', 'klaus', 'tagged:klaus'] },
          { call: ['OnLoadPostPass'] },
          { call: ['OnEntityWake'] },
          { call: ['OnDropKey', 'key:klaussackkey:true'] },
          { component: ['entitytracker', 'ForgetEntity', 'klaus'] },
          { call: ['OnEntityWake'] },
        ],
      }),
      // Placed asleep and already past its despawnday.
      master('master-init-asleep', { asleep: true, steps: [{ call: ['OnLoad', { despawnday: 30 }] }, { taskAt: 0 }] }),
      // A second key, from klaus himself, replaces the first.
      master('master-second-key', {
        steps: [{ call: ['OnDropKey', 'key:klaussackkey:true'] }, { call: ['OnDropKey', 'key:klaussackkey:removed'] }],
      }),
      master('master-winters-feast-init', {
        specialEvent: 'winters_feast',
        steps: [{ taskAt: 0 }, { call: ['OnLoad', {}] }, { call: ['OnEntityWake'] }],
      }),
      master('master-true-key', { ...spawns, steps: [useKey('key:klaussackkey:true'), { save: true }] }),
      master('master-true-key-winters-feast', {
        ...spawns,
        specialEvent: 'winters_feast',
        steps: [useKey('key:klaussackkey:true')],
      }),
      master('master-true-key-klaus', {
        ...spawns,
        steps: [
          { component: ['entitytracker', 'TrackEntity', 'klaus', 'tagged:klaus'] },
          useKey('key:klaussackkey:true'),
        ],
      }),
      master('master-not-a-key', { steps: [useKey('key:log:none'), useKey('key:deer_antler1:removed')] }),
      // Two players near the first point, one near the second, none at the third.
      master('master-wrong-key', {
        ...spawns,
        walkablePoints: [
          [40, 0, 0],
          [0, 0, 40],
          [-40, 0, 0],
          [0, 0, -40],
        ],
        playersInRange: [2, 1, 0],
        steps: [useKey('key:deer_antler1:false'), useKey('key:deer_antler2:false')],
      }),
      master('master-wrong-key-near', {
        ...spawns,
        walkableOffset: [3, 0, 0],
        steps: [useKey('key:deer_antler1:false')],
      }),
      master('master-wrong-key-nowhere', { ...spawns, steps: [useKey('key:deer_antler1:false')] }),
      master('master-wrong-key-tracked-key', {
        ...spawns,
        steps: [
          { component: ['entitytracker', 'TrackEntity', 'key', 'key:klaussackkey:true'] },
          useKey('key:deer_antler1:false'),
        ],
      }),
      master('master-save', {
        steps: [
          { save: true },
          { call: ['OnLoad', { despawnday: 7 }] },
          { save: true },
          { call: ['OnLoad', {}] },
          { save: true },
        ],
      }),
    ],
  },
  config,
  signatures: snapshot =>
    emitPrefabSignatures([snapshot], {
      typeImports: [
        ['EntityPersistData', '../saveRecord'],
        ['KlausSackDoer', '../../../componets/src/klaussacklock'],
        ['KlausSackKeyItem', '../../../componets/src/klaussacklock'],
        ['KlausSackUseKeyResult', '../../../componets/src/klaussacklock'],
        ['PrefabInstance', '../prefabInstance'],
        ['KlausSackBundle', '../../../componets/src/klaussackloot'],
        [instance, '../klaus_sack'],
      ],
      staticContracts: prefabContract(instance),
      localContracts: {
        DropBundle: { parameters: [instance, 'KlausSackBundle'], returnType: 'void' },
        onuseklauskey: {
          parameters: [instance, 'KlausSackKeyItem', 'KlausSackDoer'],
          returnType: 'KlausSackUseKeyResult',
        },
        OnDropKey: {
          parameters: [instance, 'PrefabInstance', 'PrefabInstance | undefined'],
          returnType: 'void',
        },
        validatesack: { parameters: [instance], returnType: 'void' },
        OnInit: { parameters: [instance], returnType: 'void' },
      },
      registrations: persistRegistrations(instance, ['OnSave', 'OnLoad', 'OnLoadPostPass']),
    }),
  catalog: () => ({}),
};
