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
import { floatingEffects, launchHaunt } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const file = 'prefabs/fossil_piece.lua';
const instance = 'FossilPieceInstance';
// NUM_FOSSIL_TYPES and SetFossilType's naming in fossil_piece.lua.
const types = [1, 2, 3, 4];
const clipNames = types.map(type => `f${type}`);

const profile = {
  file,
  scenes: standardScenes('fossil_piece', {
    chains: ['sinking'],
    prefabFiles: [file],
    animations: { fossil_piece: ['fossil_piece.zip'] },
  }),
  requires: ['util', 'mathutil'],
  prefabFiles: ['prefabs/fossil_mound.lua'],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    ...[42, 50, 4, 9].map(seed => ({
      name: `master-${seed}`,
      master: true,
      seed,
      tuning: ['LAUNCH_SPEED_SMALL', 'HAUNT_CHANCE_ALWAYS', 'HAUNT_TINY'],
    })),
    {
      name: 'master-load',
      master: true,
      seed: 42,
      steps: [{ call: ['OnLoad', { fossiltype: 4 }] }, { call: ['OnLoad', { fossiltype: 5 }] }, { save: true }],
    },
    { name: 'master-floating', master: true, seed: 42, floating: true },
    {
      name: 'master-deploy',
      master: true,
      seed: 42,
      taskHandles: true,
      steps: [{ field: ['deployable', 'ondeploy', 'self', 'point:3,0,7'] }],
    },
  ],
  clipDomains: () => ({ 'tostring(fossiltype)': types.map(String) }),
  typeImports: [
    ['Vector3', 'three'],
    ['EntityPersistData', '../saveRecord'],
    ['FossilType', '../fossil_piece'],
    [instance, '../fossil_piece'],
  ],
};

function config(snapshot) {
  const [client, master, seed50, seed4, seed9, load, floating, deploy] = snapshot.recordings;
  const [animation] = animAssets(client);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop = false] = args(client, 'AnimState', 'PlayAnimation');
  const typeWrites = recording => firstArgs(ops(recording, 'inst', 'fossiltype', { kind: 'write' }));
  const plays = recording => firstArgs(ops(recording, 'AnimState', 'PlayAnimation'));
  const draws = [master, seed50, seed4, seed9].map(recording => {
    const draw = typeWrites(recording).at(-1);
    if (!types.includes(draw) || plays(recording).at(-1) !== clipNames[draw - 1]) {
      throw new Error(`Unexpected fossil type in ${recording.scenario.name}`);
    }
    return draw;
  });
  if (new Set(draws).size !== types.length || plays(load).at(-1) !== clipNames.at(-1)) {
    throw new Error('Expected distinct fossil type draws and the loaded fossil type 4');
  }
  const clipTable = snapshotClips(
    { clipPlays: snapshot.clipPlays.filter(play => play.file === file || !play.file) },
    animation,
    bank,
    facings(client),
  );
  if (clipNames.some(clip => !clipTable.clips[clip])) {
    throw new Error('Fossil types disagree with the bank');
  }
  const [deployPrefab, { entity }] = args(deploy, 'global', 'SpawnPrefab', { entity: 0 });
  const [deploySound] = args(deploy, 'SoundEmitter', 'PlaySound', { entity });
  const [deployRadius] = args(deploy, 'inst', 'SetDeploySmartRadius', { entity });
  const [placerBank] = args(deploy, 'AnimState', 'SetBank', { entity });
  const [placerBuild] = args(deploy, 'AnimState', 'SetBuild', { entity });
  const [placerClip] = ops(deploy, 'AnimState', 'PlayAnimation', { entity })[0].args;
  const [size] = args(client, 'components.floater', 'SetSize');
  const [verticalOffset] = args(client, 'components.floater', 'SetVerticalOffset');
  const [scale] = args(client, 'components.floater', 'SetScale');
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip,
    loop,
    initialType: typeWrites(client)[0],
    types,
    typeClips: clipNames,
    tags: tags(client),
    pickupSound: written(client, 'inst', 'pickupsound'),
    floater: { size, verticalOffset, scale },
    effects: floatingEffects(floating),
    stackSize: written(master, 'components.stackable', 'maxsize'),
    haunt: launchHaunt(master),
    deploy: {
      prefab: deployPrefab,
      sound: deploySound,
      spacing: deployRadius * 2,
      placer: { bank: placerBank, build: placerBuild, clip: placerClip },
    },
    repairer: {
      material: written(master, 'components.repairer', 'repairmaterial'),
      work: written(master, 'components.repairer', 'workrepairvalue'),
    },
    ...clipTable,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      ...persistRegistrations(instance),
      {
        target: 'components.deployable',
        name: 'ondeploy',
        kind: 'write',
        parameters: [instance, 'Vector3'],
        returnType: 'boolean',
      },
    ],
    localContracts: { SetFossilType: { parameters: [instance, 'FossilType'], returnType: 'void' } },
  });
}

export default { prefab: 'fossil_piece', profile, config, signatures };
