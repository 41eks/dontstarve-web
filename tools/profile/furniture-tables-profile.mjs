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
  propagator,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const file = 'prefabs/furniture_tables.lua';
const instance = 'FurnitureTableInstance';

/** A decor item with what the table reaches of it: physics, a follower, and the components AcceptDecor calls. */
const ITEM = 'entity:furnituredecor:inventoryitem,furnituredecor,burnable';
const accept = {
  fixture: `local inst, argument = ...
local item = argument("${ITEM}")
if item.Follower == nil then item.entity:AddPhysics() item.entity:AddFollower() end
inst.components.furnituredecortaker:AcceptDecor(item)`,
};
const status = { field: ['inspectable', 'getstatus', 'self'] };
const able = item => ({ field: ['furnituredecortaker', 'abletoaccepttest', 'self', ...(item ? [item] : [])] });
const ignite = (...sources) => ({ run: ['burnable', 'SetOnIgniteFn', 'self', ...sources] });
const extinguish = { run: ['burnable', 'SetOnExtinguishFn', 'self'] };
const save = { save: true };
const BURNER = 'entity:controlled_burner:';
const OTHER = 'entity:player:';

function tableScenarios(prefab, burnable) {
  const master = (name, options = {}) => ({
    name,
    prefab,
    master: true,
    seed: 42,
    sourceComponents: ['furnituredecortaker'],
    componentMethods: {
      inventoryitem: ['RemoveFromOwner'],
      furnituredecor: ['PutOnFurniture', 'TakeOffFurniture'],
      burnable: ['Ignite'],
      lootdropper: ['DropLoot', 'FlingItem'],
    },
    queries: { burnable: { IsBurning: false } },
    ...options,
  });
  return [
    { name: 'client', prefab, master: false, seed: 42 },
    master('master', { skins: true }),
    // A second draw of MakeMediumPropagator's random ranges.
    ...(burnable ? [master('master-seed-43', { seed: 43 })] : []),
    // Set down, picked up again, set down, removed with its item, set down and tossed by a deconstruction.
    master('master-decor', {
      steps: [
        status,
        able(),
        able(ITEM),
        accept,
        status,
        { event: ['onpickup'] },
        status,
        accept,
        { event: ['onremove'] },
        accept,
        { event: ['ondeconstructstructure'] },
        { event: ['ondeconstructstructure'] },
        save,
      ],
    }),
    master('master-work', {
      spawnStubs: ['collapse_small'],
      steps: [
        { event: ['onbuilt'] },
        accept,
        { work: ['SetOnWorkCallback', 4] },
        { work: ['SetOnFinishCallback', 0] },
        { call: ['OnLoad'] },
        { call: ['OnLoadPostPass'] },
      ],
    }),
    ...(burnable
      ? [
          // The fire takes the item off and lights it.
          master('master-burning', {
            queries: { burnable: { IsBurning: true } },
            steps: [ignite('self', OTHER), save, accept, { event: ['onburnt'] }, status],
          }),
          // A controlled burner's fire, as doer and as source, leaves the item unlit.
          master('master-controlled', {
            steps: [ignite('self', BURNER), save, extinguish, save, ignite(BURNER), accept, { event: ['onburnt'] }],
          }),
          master('master-load-burnt', {
            steps: [
              { call: ['OnLoad', { burnt: true, controlled_burn: true }] },
              { call: ['OnLoadPostPass', {}, { burnt: true }] },
              status,
              save,
            ],
          }),
        ]
      : []),
  ];
}

const byName = snapshot => Object.fromEntries(snapshot.recordings.map(r => [r.scenario.name, r]));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function expect(condition, what) {
  if (!condition) {
    throw new Error(`Unexpected ${what}`);
  }
}

/**
 * prefabskin.lua: basic_init_fn's SetSkin over the base build, then for a round table _set_round_furniture_facings.
 * A skin with the base facings lists only its archive in `skins`; the others are also in `skinFacings`.
 */
function recordedSkins(recording, build, baseFacings) {
  const skins = {};
  const skinFacings = {};
  for (const { name, entity, operations } of recording.skins) {
    const [setSkin, ...rest] = operations;
    expect(
      setSkin?.name === 'SetSkin' && setSkin.args[1] === build && rest.every(op => op.target === 'Transform'),
      `${name} init_fn`,
    );
    skins[name] = `dynamic/${setSkin.args[0]}.zip`;
    if (rest.length) {
      const faced = facings({ entity, operations });
      if (faced !== baseFacings) {
        skinFacings[name] = faced;
      }
    }
  }
  return { skins, skinFacings };
}

function config(snapshot) {
  const recordings = byName(snapshot);
  const { client, master } = recordings;
  const { prefab } = snapshot;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const archives = animAssets(client);
  expect(same(archives, [`anim/${bank}.zip`, `anim/${build}.zip`]), `${prefab} art layout`);
  const baseFacings = facings(client);
  const { skins, skinFacings } = recordedSkins(master, build, baseFacings);
  const catalog = snapshotClips(snapshot, archives[0], bank, baseFacings);
  expect(!Object.keys(catalog.clipsNotInBank).length && !catalog.dynamicClips.length, `${prefab} clips`);
  const statuses = name =>
    ops(recordings[name], 'components.inspectable', 'getstatus', { kind: 'return' }).map(op =>
      op.args[0]?.kind === 'nil' ? null : op.args[0],
    );
  expect(same(statuses('master-decor'), [null, 'HAS_ITEM', null]), `${prefab} status`);
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  expect(loop === undefined, `${prefab} idle loop`);
  const burnable = written(master, 'inst', '_burnable');
  const saved = name =>
    ops(recordings[name], 'inst', 'OnSave', { kind: 'return' }).map(op =>
      Array.isArray(op.args[0]) ? {} : op.args[0],
    );
  if (burnable) {
    expect(
      same(saved('master-burning'), [{ burnt: true }]) &&
        same(saved('master-controlled'), [{ controlled_burn: true }, {}]) &&
        ops(recordings['master-burning'], 'components.burnable', 'Ignite', { entity: null }).length === 1 &&
        ops(recordings['master-controlled'], 'components.burnable', 'Ignite', { entity: null }).length === 0,
      `${prefab} fire`,
    );
  }
  const work = recordings['master-work'];
  const sound = name => firstArgs(ops(recordings[name], 'SoundEmitter', 'PlaySound'));
  return {
    prefab,
    archive: archiveName(archives[0]),
    buildArchive: archiveName(archives[1]),
    bank,
    build,
    facings: baseFacings,
    initialClip,
    finalOffset: args(client, 'AnimState', 'SetFinalOffset')[0],
    ...catalog,
    skins,
    skinFacings,
    tags: tags(client, file),
    deployRadius: args(client, 'inst', 'SetDeploySmartRadius')[0],
    physicsRadius: args(client, 'Physics', 'SetCapsule')[0],
    burnable,
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    inspectable: { nameoverride: written(master, 'components.inspectable', 'nameoverride') },
    savedrotation: { dodelayedpostpassapply: written(master, 'components.savedrotation', 'dodelayedpostpassapply') },
    workable: hammerWorkable(master, prefab),
    hauntable: { cooldown: written(master, 'components.hauntable', 'cooldown') },
    collapse: {
      prefab: one(work, 'global', 'SpawnPrefab', { entity: 0 }).args[0],
      material: one(work, 'inst', 'SetMaterial', { entity: null }).args[0],
    },
    decor: {
      symbol: ops(recordings['master-decor'], 'Follower', 'FollowSymbol', { entity: null })[0].args[1],
      sound: sound('master-decor')[0],
    },
    buildSound: sound('master-work')[0],
    ...(burnable
      ? {
          burnfx: {
            prefab: args(master, 'components.burnable', 'AddBurnFX')[0],
            level: args(master, 'components.burnable', 'SetFXLevel')[0],
            burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
          },
          propagator: propagator([master, recordings['master-seed-43']], 'medium'),
        }
      : {}),
    events: firstArgs(ops(master, 'inst', 'ListenForEvent').filter(op => op.source.file === file)),
  };
}

const self = { parameters: [instance], returnType: 'void' };
const taker = (fn, index) => `Parameters<${fn}<${instance}>>[${index}]`;
const signatures = snapshot =>
  emitPrefabSignatures([snapshot], {
    typeImports: [
      ['AbleToAcceptDecorResult', '../../../componets/src/furnituredecortaker'],
      ['AbleToAcceptDecorTest', '../../../componets/src/furnituredecortaker'],
      ['EntityPersistData', '../saveRecord'],
      [instance, '../furniture_tables'],
      ['IgniteSource', '../../../componets/src/burnable'],
      ['NewEnts', '../prefabInstance'],
      ['OnDecorGivenFn', '../../../componets/src/furnituredecortaker'],
      ['OnDecorTakenFn', '../../../componets/src/furnituredecortaker'],
      ['WorkableOnFinishFn', '../../../componets/src/workable'],
      ['WorkableOnWorkFn', '../../../componets/src/workable'],
    ],
    staticContracts: prefabContract(instance),
    localContracts: {
      GetStatus: { parameters: [instance], returnType: 'string | undefined' },
      AbleToAcceptDecor: {
        parameters: [instance, taker('AbleToAcceptDecorTest', 1), taker('AbleToAcceptDecorTest', 2)],
        returnType: 'AbleToAcceptDecorResult',
      },
      OnDecorGiven: {
        parameters: [instance, taker('OnDecorGivenFn', 1), taker('OnDecorGivenFn', 2)],
        returnType: 'void',
      },
      OnDecorTaken: { parameters: [instance, taker('OnDecorTakenFn', 1)], returnType: 'void' },
      TossDecorItem: self,
      OnBuilt: self,
      OnBurnt: self,
      on_ignite: {
        parameters: [instance, 'IgniteSource | undefined', 'IgniteSource | undefined'],
        returnType: 'void',
      },
      on_extinguish: self,
    },
    registrations: [
      ...workableRegistrations(instance),
      ...persistRegistrations(instance).filter(({ name }) => name !== 'OnLoadPostPass'),
      {
        target: 'inst',
        name: 'OnLoadPostPass',
        kind: 'write',
        parameters: [instance, 'NewEnts', 'EntityPersistData'],
        returnType: 'void',
      },
    ],
  });

/** One AddTable(results, name, data) row; `burnable` is data.burnable. */
export const furnitureTableProfile = (prefab, burnable) => ({
  prefab,
  // util.lua's helpers and prefabutil.lua's MakePlacer run while the file builds its list.
  profile: {
    file,
    requires: ['util', 'prefabutil'],
    scenes: standardScenes(prefab, {
      chains: burnable ? ['blast', 'fire', 'sinking'] : ['blast', 'sinking'],
      prefabFiles: [file, ...(burnable ? ['prefabs/ash.lua'] : ['prefabs/cutstone.lua']), 'prefabs/rope.lua'],
      animations: {
        wood_table: ['wood_table.zip'],
        ...(burnable ? { ashes: ['ash.zip'] } : { cutstone: ['cutstone.zip'] }),
        rope: ['rope.zip'],
      },
    }),
    scenarios: tableScenarios(prefab, burnable),
  },
  config,
  signatures,
  // The skin import, save converter and building placer read the catalog's row: its art and recorded skins.
  catalog: config => ({
    [prefab]: {
      archive: config.archive,
      buildArchive: config.buildArchive,
      idleAnimation: config.initialClip,
      skinArchives: config.skins,
    },
  }),
});
