import {
  animAssets,
  archiveName,
  args,
  facings,
  ops,
  prefabContract,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'WormlightPlantInstance';

/**
 * prefabs/wormlight_plant.lua fn. The client returns at the pristine boundary, after the light is declared. The
 * MasterSim scenario rotates by math.random()*360 and runs the three pickable callbacks (the regrow task included) so
 * their light toggles are recorded; the second seed checks the rotation range.
 */
const profile = {
  file: 'prefabs/wormlight_plant.lua',
  scenes: standardScenes('wormlight_plant', {
    chains: ['fire'],
    prefabFiles: ['prefabs/wormlight_plant.lua', 'prefabs/ash.lua'],
    animations: { worm: ['worm.zip'], ashes: ['ash.zip'] },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      tuning: ['WORMLIGHT_PLANT_REGROW_TIME'],
      steps: [
        { field: ['pickable', 'onregenfn', 'self'] },
        // onregenfn's DoTaskInTime(8*FRAMES, Light:Enable(true)).
        { task: true },
        { field: ['pickable', 'onpickedfn', 'self'] },
        { field: ['pickable', 'makeemptyfn', 'self'] },
      ],
    },
    { name: 'master-seed-43', master: true, seed: 43, tuning: ['WORMLIGHT_PLANT_REGROW_TIME'] },
  ],
  typeImports: [[instance, '../wormlight_plant']],
};

function config(snapshot) {
  const [client, master, otherSeed] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client);
  const [animation] = archives;
  if (
    archives.length !== 1 ||
    animation !== `anim/${bank}.zip` ||
    animation !== `anim/${build}.zip` ||
    loop !== true ||
    facings(client) !== 2
  ) {
    throw new Error('Unsupported wormlight_plant art layout');
  }
  const [radius] = args(client, 'Light', 'SetRadius');
  const [intensity] = args(client, 'Light', 'SetIntensity');
  const [falloff] = args(client, 'Light', 'SetFalloff');
  const [r, g, b] = args(client, 'Light', 'SetColour');
  const [enabled] = args(client, 'Light', 'Enable');
  if (enabled !== true) {
    throw new Error('Expected the wormlight plant light declared on the client');
  }
  // Transform:SetRotation(math.random()*360): check every seed against the preset, then keep the preset.
  for (const recording of [master, otherSeed]) {
    const [rotation] = args(recording, 'Transform', 'SetRotation');
    if (typeof rotation !== 'number' || rotation < 0 || rotation >= 360) {
      throw new Error(`Unexpected wormlight_plant rotation in ${recording.scenario.name}`);
    }
  }
  const [rotations] = [
    new Set([args(master, 'Transform', 'SetRotation')[0], args(otherSeed, 'Transform', 'SetRotation')[0]]),
  ];
  if (rotations.size < 2) {
    throw new Error('Expected the two MasterSim seeds to rotate differently');
  }
  const [product, regrowTime] = args(master, 'components.pickable', 'SetUp');
  const [picksound] = args(master, 'components.pickable', 'picksound', { kind: 'write' });
  if (regrowTime !== master.tuning.WORMLIGHT_PLANT_REGROW_TIME) {
    throw new Error('Unexpected wormlight_plant regrow time');
  }
  // The callbacks: onregen's delayed light enable (the task) and both picked handlers disabling it.
  const lightWrites = [master, otherSeed].map(recording => ops(recording, 'Light', 'Enable').map(op => op.args[0]));
  const [masterLight, otherLight] = lightWrites;
  if (
    JSON.stringify(otherLight) !== JSON.stringify([true]) ||
    JSON.stringify(masterLight) !== JSON.stringify([true, true, false, false])
  ) {
    throw new Error(`Unexpected wormlight_plant light toggles: ${JSON.stringify(lightWrites)}`);
  }
  const [fxLevel] = args(master, 'components.burnable', 'SetFXLevel');
  const [burnTime] = args(master, 'components.burnable', 'SetBurnTime');
  const [hauntCooldown] = args(master, 'components.hauntable', 'cooldown', { kind: 'write' });
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip,
    loop,
    facings: 2,
    ...snapshotClips(snapshot, animation, bank, 2),
    tags: tags(client, snapshot.file),
    scrapbookAnim: written(client, 'inst', 'scrapbook_anim'),
    light: { radius, intensity, falloff, colour: [r, g, b], enabled },
    rotation: { base: 0, span: 360 },
    regrowTime,
    pickable: { product, picksound },
    burnable: { fxLevel, burnTime },
    propagator: 'small',
    hauntable: { cooldown: hauntCooldown },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      fn: { parameters: [], returnType: instance },
      onregenfn: { parameters: [instance], returnType: 'void' },
      onpickedfn: { parameters: [instance], returnType: 'void' },
      makeemptyfn: { parameters: [instance], returnType: 'void' },
    },
  });
}

export default { prefab: 'wormlight_plant', profile, config, signatures };
