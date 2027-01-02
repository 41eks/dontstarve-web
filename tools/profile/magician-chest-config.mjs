import { clipCatalog } from './clip-scan.mjs';
import {
  args,
  bankClips,
  facings,
  firstArgs,
  hammerWorkable,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  tags,
  workableRegistrations,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const prefab = 'magician_chest';
const instance = 'MagicianChestInstance';
const archive = 'anim/magician_chest.zip';
const open = { run: ['container_proxy', 'SetOnOpenFn', 'self'] };
const close = { run: ['container_proxy', 'SetOnCloseFn', 'self'] };
const save = { save: true };
const hit = { work: ['SetOnWorkCallback', 1, 1] };
const hammer = { work: ['SetOnFinishCallback'] };
const ignite = { component: ['burnable', 'Ignite'] };
const master = (name, seed, steps, extra = {}) => ({
  name,
  seed,
  steps,
  master: true,
  pocketDimensions: { shadow: 'shadow_container' },
  tuning: ['HAUNT_TINY'],
  spawnStubs: ['collapse_small'],
  ...extra,
});
const profile = {
  file: 'prefabs/magician_chest.lua',
  requires: ['util'],
  scenes: standardScenes('magician_chest', {
    chains: ['blast', 'fire', 'sinking'],
    prefabFiles: [
      'prefabs/magician_chest.lua',
      'prefabs/silk.lua',
      'prefabs/nightmarefuel.lua',
      'prefabs/ash.lua',
      'prefabs/pocketdimensioncontainers.lua',
    ],
    animations: {
      magician_chest: ['magician_chest.zip'],
      silk: ['silk.zip'],
      nightmarefuel: ['nightmarefuel.zip'],
      ashes: ['ash.zip'],
    },
  }),
  scenarios: [
    { name: 'client', seed: 42, master: false },
    master('master', 42, [save, { event: ['onbuilt'] }, open, close, open, hit, hammer], { skins: true }),
    master(
      'load-burnt',
      43,
      [
        { call: ['OnLoad'] },
        { call: ['OnLoad', {}] },
        { call: ['OnLoad', { burnt: true }] },
        { call: ['OnLoad', { burnt: true }] },
        { call: ['OnLoadPostPass'] },
        open,
        close,
        hit,
        save,
      ],
      { populating: true },
    ),
    master('burning-save-hammer', 44, [ignite, save, hammer]),
    master('snow', 45, [], { state: { issnowcovered: true }, lunarHailWorkable: true }),
    master('hail', 46, [], { lunarHailWorkable: true }),
  ],
};

function config(snapshot) {
  const [client, normal, burnt, burning, snow, hail] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [idleAnimation] = args(client, 'AnimState', 'PlayAnimation');
  const faceCount = facings(client);
  const clips = clipCatalog({ plays: snapshot.clipPlays, bankClips: bankClips(archive, bank), facings: faceCount });
  if (Object.keys(clips.clipsNotInBank).length || clips.dynamicClips.length) {
    throw new Error('Expected only resolved magician_chest clips');
  }
  const skins = Object.fromEntries(
    normal.skins.map(({ name, spawned, operations }) => {
      const [op] = operations;
      if (spawned.length || operations.length !== 1 || op.name !== 'SetSkin' || op.args[1] !== build) {
        throw new Error(`Unexpected skin initialization for ${name}`);
      }
      return [name, `dynamic/${op.args[0]}.zip`];
    }),
  );
  const [symbol, snowBuild, source] = args(client, 'AnimState', 'OverrideSymbol');
  const [radius, height] = args(client, 'Physics', 'SetCapsule');
  const playSounds = name =>
    ops(normal, 'SoundEmitter', 'PlaySound')
      .filter(op => op.source.line === name)
      .map(op => op.args);
  return {
    prefab,
    archive: 'magician_chest.zip',
    build,
    bank,
    facings: faceCount,
    idleAnimation,
    ...clips,
    skins,
    tags: tags(client),
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    physics: { radius, height },
    snow: {
      symbol,
      build: snowBuild,
      source,
      layer: args(client, 'AnimState', 'Hide')[0],
      snowyHail: ops(snow, 'AnimState', 'OverrideSymbol').at(-1).args[2],
      bareHail: ops(hail, 'AnimState', 'OverrideSymbol').at(-1).args[2],
    },
    components: firstArgs(ops(normal, 'inst', 'AddComponent')),
    workable: hammerWorkable(normal, prefab),
    burntWorkLeft: args(burnt, 'components.workable', 'SetWorkLeft', { line: 69 })[0],
    propagator: propagator([normal, burnt, burning], 'medium'),
    burnable: {
      fxLevel: args(normal, 'components.burnable', 'SetFXLevel')[0],
      time: args(normal, 'components.burnable', 'SetBurnTime')[0],
    },
    hauntValue: args(normal, 'components.hauntable', 'SetHauntValue')[0],
    collapseFx: args(normal, 'global', 'SpawnPrefab', { entity: 0 })[0],
    collapseMaterial: normal.operations.find(op => op.name === 'SetMaterial').args[0],
    masterContainer: args(normal, 'components.container_proxy', 'SetMaster')[0],
    sounds: {
      open: playSounds(54)[0][0],
      void: playSounds(55)[0],
      curtain: playSounds(56)[0],
      close: playSounds(65)[0][0],
      place: playSounds(104)[0][0],
    },
  };
}

export default {
  prefab,
  profile,
  config,
  signatures: snapshot =>
    emitPrefabSignatures([snapshot], {
      typeImports: [
        [instance, '../magician_chest'],
        ['EntityPersistData', '../saveRecord'],
        ['WorkableOnFinishFn', '../../../componets/src/workable'],
        ['WorkableOnWorkFn', '../../../componets/src/workable'],
      ],
      staticContracts: prefabContract(instance),
      registrations: [
        ...persistRegistrations(instance),
        ...workableRegistrations(instance),
        ...['SetOnOpenFn', 'SetOnCloseFn'].map(name => ({
          target: 'components.container_proxy',
          name,
          kind: 'call',
          parameters: [instance],
          returnType: 'void',
        })),
      ],
      localContracts: {
        OnBuilt: { parameters: [instance], returnType: 'void' },
        AttachShadowContainer: { parameters: [instance], returnType: 'void' },
      },
    }),
  catalog: config => ({
    [prefab]: {
      name: '魔术师箱子',
      buildLabel: '建造魔术师箱子',
      archive: config.archive,
      idleAnimation: config.idleAnimation,
      radius: config.physics.radius,
      skinArchives: config.skins,
      burntAnimation: config.clips.burnt.name,
    },
  }),
};
