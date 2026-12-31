import { animAssets, archiveName, args, facings, prefabContract, snapshotClips, tags } from './config-helpers.mjs';
import { floatingEffects } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'ItemEntity';
const tuning = ['PERISH_MED', 'STACK_SIZE_LARGEITEM', 'HEALING_SMALL', 'CALORIES_SMALL', 'SANITY_SMALL', 'MED_FUEL'];
const master = (name, seed, options = {}) => ({
  name,
  master: true,
  seed,
  prefab: 'wormlight_lesser',
  tuning,
  ...options,
});

/**
 * prefabs/wormlight.lua: one file registers the wormlight items, the spell lights and the light fx.
 * item_commonfn("worm_light_lesser", "worm_light_lesser", lesseritemfn) is the edible lesser wormlight; its on-eaten
 * callback spawns wormlight_light_lesser, whose spell system is not ported. A floating MasterSim runs the real floater.
 */
const profile = {
  file: 'prefabs/wormlight.lua',
  scenes: standardScenes('wormlight_lesser', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/wormlight.lua'],
    animations: { worm_light_lesser: ['worm_light_lesser.zip'] },
  }),
  requires: ['util'],
  scenarios: [
    { name: 'client', master: false, seed: 42, prefab: 'wormlight_lesser' },
    master('master', 42),
    master('master-floating', 43, { floating: true }),
  ],
  typeImports: [['ItemEntity', '@dontstarve-web/inventory']],
};

function config(snapshot) {
  const [client, masterRecording, floating] = snapshot.recordings;
  const [animation] = animAssets(client);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop = false] = args(client, 'AnimState', 'PlayAnimation');
  const [bloom] = args(client, 'AnimState', 'SetBloomEffectHandle');
  const [radius] = args(client, 'Light', 'SetRadius');
  const [intensity] = args(client, 'Light', 'SetIntensity');
  const [falloff] = args(client, 'Light', 'SetFalloff');
  const [r, g, b] = args(client, 'Light', 'SetColour');
  const [lightEnabled] = args(client, 'Light', 'Enable');
  const [floaterSize] = args(client, 'components.floater', 'SetSize');
  const [verticalOffset] = args(client, 'components.floater', 'SetVerticalOffset');
  const [floaterScale] = args(client, 'components.floater', 'SetScale');
  const [mass] = args(client, 'Physics', 'SetMass');
  const [friction] = args(client, 'Physics', 'SetFriction');
  const [damping] = args(client, 'Physics', 'SetDamping');
  const [restitution] = args(client, 'Physics', 'SetRestitution');
  const [physicsRadius] = args(client, 'Physics', 'SetSphere');
  const [foodtype] = args(masterRecording, 'components.edible', 'foodtype', { kind: 'write' });
  const [health] = args(masterRecording, 'components.edible', 'healthvalue', { kind: 'write' });
  const [hunger] = args(masterRecording, 'components.edible', 'hungervalue', { kind: 'write' });
  const [sanity] = args(masterRecording, 'components.edible', 'sanityvalue', { kind: 'write' });
  const [onEaten] = args(masterRecording, 'components.edible', 'SetOnEatenFn');
  const [perishTime] = args(masterRecording, 'components.perishable', 'SetPerishTime');
  const [onPerishReplacement] = args(masterRecording, 'components.perishable', 'onperishreplacement', {
    kind: 'write',
  });
  const [fueltype] = args(masterRecording, 'components.fuel', 'fueltype', { kind: 'write' });
  const [fuelvalue] = args(masterRecording, 'components.fuel', 'fuelvalue', { kind: 'write' });
  const [stackSize] = args(masterRecording, 'components.stackable', 'maxsize', { kind: 'write' });
  const { tuning: values } = masterRecording;
  if (
    loop !== false ||
    bloom !== 'shaders/anim.ksh' ||
    lightEnabled !== true ||
    perishTime !== values.PERISH_MED ||
    stackSize !== values.STACK_SIZE_LARGEITEM ||
    health !== values.HEALING_SMALL ||
    hunger !== values.CALORIES_SMALL ||
    sanity !== -values.SANITY_SMALL ||
    fuelvalue !== values.MED_FUEL ||
    onPerishReplacement !== 'spoiled_food' ||
    typeof onEaten !== 'object' ||
    onEaten?.kind !== 'callback'
  ) {
    throw new Error('Unexpected wormlight_lesser configuration');
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip,
    loop,
    facings: facings(client),
    ...snapshotClips(snapshot, animation, bank, facings(client)),
    tags: tags(client, snapshot.file),
    bloom,
    light: { radius, intensity, falloff, colour: [r, g, b], enabled: lightEnabled },
    floater: { size: floaterSize, verticalOffset, scale: floaterScale, effects: floatingEffects(floating) },
    physics: { mass, friction, damping, restitution, radius: physicsRadius },
    edible: { foodtype, health, hunger, sanity },
    perishable: { perishTime, onPerishReplacement },
    fuel: { fueltype, fuelvalue },
    stackSize,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      itemfn: { parameters: [], returnType: instance },
      lesseritemfn: { parameters: [], returnType: instance },
      item_oneaten: { parameters: [instance, 'unknown'], returnType: 'void' },
      lesseritem_oneaten: { parameters: [instance, 'unknown'], returnType: 'void' },
      create_light: { parameters: ['unknown', 'string'], returnType: 'void' },
    },
  });
}

export default { prefab: 'wormlight_lesser', profile, config, signatures };
