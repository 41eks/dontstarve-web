import {
  animAssets,
  archiveName,
  args,
  firstArgs,
  ops,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'PlantNormalInstance';
const fx = 'PlantDugFxInstance';
const SIZES = ['small', 'medium', 'large'];

/** A matured carrot: onmatured swaps the product into swap_grown. */
const MATURED = [
  { set: ['crop', 'product_prefab', 'carrot'] },
  { populating: false },
  { run: ['crop', 'SetOnMatureFn', 'self'] },
];

/**
 * prefabs/plant_normal.lua MakePlant("plant_normal", "plant_normal", false) and MakeFX(size). plant_normal_ground is
 * not ported (veggies.lua's planting of it is commented out). The MasterSim scenarios mature a carrot crop and wither
 * it; two seeds expose MakeSmallPropagator's draws.
 */
// MakePlant's prefabs list adds each VEGGIES key by pairs(), whose order differs between Lua runs: record it sorted.
const PLANT = { prefab: 'plant_normal', sortDependencies: true };
const profile = {
  file: 'prefabs/plant_normal.lua',
  scenes: standardScenes('plant_normal', {
    chains: ['blast', 'fire'],
    prefabFiles: ['prefabs/plant_normal.lua', 'prefabs/ash.lua'],
    animations: {
      plant_normal: ['plant_normal.zip'],
      plant_normal_ground: ['plant_normal_ground.zip'],
      ashes: ['ash.zip'],
    },
  }),
  scenarios: [
    { name: 'client', ...PLANT, master: false, seed: 42 },
    { name: 'master', ...PLANT, master: true, seed: 42 },
    { name: 'master-seed-43', ...PLANT, master: true, seed: 43 },
    {
      name: 'matured',
      ...PLANT,
      master: true,
      seed: 42,
      steps: [...MATURED, { run: ['crop', 'SetOnWitheredFn', 'self'] }],
    },
    ...SIZES.map(size => ({ name: `dug-${size}`, prefab: `plant_dug_${size}_fx`, master: true, seed: 42 })),
  ],
  typeImports: [
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    [instance, '../plant_normal'],
    [fx, '../plant_normal'],
  ],
};

const recordingNamed = (snapshot, name) => snapshot.recordings.find(recording => recording.scenario.name === name);

function config(snapshot) {
  const client = recordingNamed(snapshot, 'client');
  const master = recordingNamed(snapshot, 'master');
  const matured = recordingNamed(snapshot, 'matured');
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client);
  const animation = `anim/${bank}.zip`;
  if (!archives.includes(animation) || build !== bank || loop !== undefined) {
    throw new Error('Unsupported plant_normal art layout');
  }
  // The products onmatured swaps into swap_grown, as the Asset list names them for the build swap.
  const productArchives = archives.filter(path => path !== animation).map(archiveName);
  const [swapSymbol, swapBuild, swapSourceSymbol] = args(matured, 'AnimState', 'OverrideSymbol');
  if (swapSymbol !== 'swap_grown' || swapBuild !== 'carrot' || swapSourceSymbol !== 'carrot01') {
    throw new Error('Expected onmatured to OverrideSymbol("swap_grown", product, product.."01")');
  }
  const [matureSound] = args(matured, 'SoundEmitter', 'PlaySound');
  const [fxLevel] = args(master, 'components.burnable', 'SetFXLevel');
  const [burnTime] = args(master, 'components.burnable', 'SetBurnTime');
  const burnFx = args(master, 'components.burnable', 'AddBurnFX');
  const [workAction] = args(master, 'components.workable', 'SetWorkAction');
  const [workLeft] = args(master, 'components.workable', 'SetWorkLeft');
  const dug = Object.fromEntries(
    SIZES.map(size => {
      const recording = recordingNamed(snapshot, `dug-${size}`);
      const [fxBank] = args(recording, 'AnimState', 'SetBank');
      const [fxBuild] = args(recording, 'AnimState', 'SetBuild');
      const [clip] = args(recording, 'AnimState', 'PlayAnimation');
      const [fxAnimation] = animAssets(recording);
      return [
        `plant_dug_${size}_fx`,
        {
          archive: archiveName(fxAnimation),
          bank: fxBank,
          build: fxBuild,
          animation: clip,
          tags: tags(recording, snapshot.file),
          persists: written(recording, 'inst', 'persists'),
          events: firstArgs(ops(recording, 'inst', 'ListenForEvent')),
        },
      ];
    }),
  );
  return {
    archive: archiveName(animation),
    buildArchive: archiveName(animation),
    bank,
    build,
    initialClip,
    ...snapshotClips(snapshot, animation, bank, 1),
    productArchives,
    finalOffset: args(client, 'AnimState', 'SetFinalOffset')[0],
    hiddenLayers: firstArgs(ops(client, 'AnimState', 'Hide')),
    tags: tags(client, snapshot.file),
    matureSound,
    swapSymbol,
    workable: { action: workAction.name.slice('ACTIONS.'.length), workLeft },
    hauntable: { hauntvalue: args(master, 'components.hauntable', 'SetHauntValue')[0] },
    burnfx: { prefab: burnFx[0], level: fxLevel, burnTime },
    propagator: propagator([master, recordingNamed(snapshot, 'master-seed-43')], 'small'),
    events: firstArgs(ops(master, 'inst', 'ListenForEvent')),
    dug,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(`${instance} | ${fx}`),
    localContracts: {
      SpawnDugFX: { parameters: [instance, "'small' | 'medium' | 'large'"], returnType: fx },
      CalcPerish: { parameters: [instance, 'unknown'], returnType: 'number' },
      MakePlant: { parameters: ['string', 'string', 'boolean'], returnType: 'unknown' },
      MakeFX: { parameters: ["'small' | 'medium' | 'large'"], returnType: 'unknown' },
    },
    registrations: [
      ...workableRegistrations(instance),
      ...['SetOnMatureFn', 'SetOnWitheredFn'].map(name => ({
        target: 'components.crop',
        name,
        kind: 'call',
        parameters: [instance],
        returnType: 'void',
      })),
      {
        target: 'components.burnable',
        name: 'SetOnBurntFn',
        kind: 'call',
        parameters: [instance],
        returnType: 'void',
      },
      {
        target: 'components.inspectable',
        name: 'getstatus',
        kind: 'write',
        parameters: [instance],
        returnType: 'string | undefined',
      },
      {
        target: 'components.hauntable',
        name: 'SetOnHauntFn',
        kind: 'call',
        parameters: [instance, 'unknown'],
        returnType: 'boolean',
      },
    ],
  });
}

export default { prefab: 'plant_normal', profile, config, signatures };
