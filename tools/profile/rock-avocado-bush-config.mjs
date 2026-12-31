import {
  animAssets,
  archiveName,
  args,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  snapshotClips,
  tags as prefabTags,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'RockAvocadoBushInstance';

/**
 * prefabs/rock_avocado_bush.lua rock_avocado_bush(). The fn draws the stage from math.random(1, 4) and MakeMediumBurnable
 * / MakeMediumPropagator draw their own values, so two MasterSim seeds expose those. The tuning rows give the four
 * regrow stage times; the clips are read from the bank's anim.bin. MakeWaxablePlant's waxable and the lunar hail buildup
 * are recorded but not ported.
 */
const profile = {
  file: 'prefabs/rock_avocado_bush.lua',
  scenes: standardScenes('rock_avocado_bush', {
    chains: ['blast', 'fire'],
    prefabFiles: [
      'prefabs/rock_avocado_bush.lua',
      'prefabs/rock_avocado_fruit.lua',
      'prefabs/plantables.lua',
      'prefabs/twigs.lua',
      'prefabs/ash.lua',
    ],
    animations: {
      rock_avocado: ['rock_avocado.zip'],
      rock_avo_fruit_master: ['rock_avocado_fruit.zip'],
      twigs: ['twigs.zip'],
      ashes: ['ash.zip'],
    },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      tuning: ['ROCK_FRUIT_REGROW', 'ROCK_FRUIT_PICKABLE_CYCLES'],
    },
    {
      name: 'master-seed-43',
      master: true,
      seed: 43,
      tuning: ['ROCK_FRUIT_REGROW', 'ROCK_FRUIT_PICKABLE_CYCLES'],
    },
  ],
  typeImports: [
    [instance, '../rock_avocado_bush'],
    ['EntityPersistData', '../saveRecord'],
  ],
};

function config(snapshot) {
  const [client, master, otherSeed] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client);
  const [diseased] = client.assets.filter(asset => asset.type === 'PKGREF').map(asset => asset.path);
  const [animation] = archives;
  const [buildArchive] = archives.slice(1);
  if (
    archives.length !== 2 ||
    animation !== `anim/${bank}.zip` ||
    buildArchive !== `anim/${build}.zip` ||
    ops(client, 'Transform', 'SetFourFaced').length ||
    ops(client, 'Transform', 'SetEightFaced').length
  ) {
    throw new Error('Unsupported rock_avocado_bush art layout');
  }
  const tags = prefabTags(client, snapshot.file);
  const [radius] = args(client, 'Physics', 'SetCapsule');
  const [deployRadius] = args(client, 'inst', 'SetDeploySmartRadius');
  const [icon] = args(client, 'MiniMapEntity', 'SetIcon');
  const [snowSymbol, snowBuild, snowSource] = args(client, 'AnimState', 'OverrideSymbol');
  const [snowLayer] = args(client, 'AnimState', 'Hide');
  const snowTag = client.operations.find(
    op => op.name === 'AddTag' && op.source.file === 'standardcomponents.lua' && op.args[0] !== 'blocker',
  ).args[0];
  const [fxLevel] = args(master, 'components.burnable', 'SetFXLevel');
  const [burnTime] = args(master, 'components.burnable', 'SetBurnTime');
  const [numToHarvest] = args(master, 'components.pickable', 'numtoharvest', { kind: 'write' });
  const [maxCycles] = args(master, 'components.pickable', 'max_cycles', { kind: 'write' });
  const [lastStage] = args(master, 'components.simplemagicgrower', 'SetLastStage');
  const [work] = args(master, 'components.lunarhailbuildup', 'SetTotalWorkAmount');
  const [moonGlass] = args(master, 'components.lunarhailbuildup', 'SetMoonGlassAmount');
  const [pickCycles] = [master.tuning.ROCK_FRUIT_PICKABLE_CYCLES];
  if (maxCycles !== pickCycles || maxCycles !== 3 || numToHarvest !== 3) {
    throw new Error('Unsupported rock_avocado_bush pickable configuration');
  }
  const stages = ['EMPTY', 'PREPICK', 'PICK', 'CRUMBLE'].map(name => {
    const { BASE, VAR } = master.tuning.ROCK_FRUIT_REGROW[name];
    if (!Number.isFinite(BASE) || !Number.isFinite(VAR) || VAR !== 60) {
      throw new Error(`Unexpected rock_avocado_bush ${name} regrow tuning`);
    }
    return { base: BASE, var: VAR };
  });
  if (
    JSON.stringify(stages) !==
    JSON.stringify([
      { base: 600, var: 60 },
      { base: 180, var: 60 },
      { base: 900, var: 60 },
      { base: 300, var: 60 },
    ])
  ) {
    throw new Error('Unexpected rock_avocado_bush regrow stages');
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    buildArchive: archiveName(buildArchive),
    diseasedBuild: diseased.slice('anim/'.length),
    bank,
    build,
    initialClip,
    facings: 1,
    ...snapshotClips(snapshot, animation, bank, 1),
    tags,
    physics: { radius },
    deployRadius,
    minimapIcon: icon,
    stages,
    pickable: { numToHarvest, maxCycles },
    burnable: { fxLevel, burnTime },
    propagator: propagator([master, otherSeed], 'medium'),
    snow: { tag: snowTag, symbol: snowSymbol, build: snowBuild, source: snowSource, layer: snowLayer },
    lunarHail: { work, moonGlass },
    grower: { lastStage },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {
      play_idle: { parameters: [instance, 'number'], returnType: 'void' },
      play_grow: { parameters: [instance, 'number'], returnType: 'void' },
      set_stage1: { parameters: [instance], returnType: 'void' },
      set_stage2: { parameters: [instance], returnType: 'void' },
      set_stage3: { parameters: [instance], returnType: 'void' },
      set_stage4: { parameters: [instance], returnType: 'void' },
      grow_to_stage1: { parameters: [instance], returnType: 'void' },
      grow_to_stage2: { parameters: [instance], returnType: 'void' },
      grow_to_stage3: { parameters: [instance], returnType: 'void' },
      grow_to_stage4: { parameters: [instance], returnType: 'void' },
      onregenfn: { parameters: [instance], returnType: 'void' },
      on_dug_up: { parameters: [instance], returnType: 'void' },
      onpickedfn: { parameters: [instance], returnType: 'void' },
      makeemptyfn: { parameters: [instance], returnType: 'void' },
      makebarrenfn: { parameters: [instance], returnType: 'void' },
      ontransplantfn: { parameters: [instance], returnType: 'void' },
      on_bush_burnt: { parameters: [instance], returnType: 'void' },
      on_ignite: { parameters: [], returnType: 'void' },
      on_save: { parameters: [instance, 'EntityPersistData'], returnType: 'void' },
      on_load: { parameters: [instance, 'EntityPersistData'], returnType: 'void' },
    },
    registrations: [
      {
        target: 'components.workable',
        name: 'SetOnFinishCallback',
        kind: 'call',
        parameters: [instance],
        returnType: 'void',
      },
      ...persistRegistrations(instance),
    ],
  });
}

export default { prefab: 'rock_avocado_bush', profile, config, signatures };
