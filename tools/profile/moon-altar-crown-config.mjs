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
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

// prefabs/moon_altar_pieces.lua makepiece("crown", "moon_altar_cosmic"): a heavy altar piece the player carries in
// the body slot. No stategraph or brain is set; the carrying states are SGwilson's.
const profile = {
  file: 'prefabs/moon_altar_pieces.lua',
  scenes: standardScenes('moon_altar_crown', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/moon_altar_pieces.lua', 'prefabs/underwater_salvageable.lua'],
    animations: { moon_altar_pieces: ['moon_altar_pieces.zip'], flotsam_heavy: ['flotsam.zip'] },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      tuning: ['HEAVY_SPEED_MULT', 'MOON_ALTAR_COMPLETE_WORK', 'HAUNT_TINY'],
      // onequip overrides the carrier's swap_body with the piece's swap build; onunequip clears it.
      equip: {},
    },
  ],
  typeImports: [
    ['ItemEntity', '@dontstarve-web/inventory'],
    ['EquipmentOwner', '@dontstarve-web/signals'],
  ],
};

function config(snapshot) {
  const [client, master] = snapshot.recordings;
  const [animation, swap] = animAssets(client);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [idle, loop = false] = args(client, 'AnimState', 'PlayAnimation');
  if (archiveName(swap) !== `${build}.zip`) {
    throw new Error('Expected the piece to draw its swap build on the ground');
  }
  const clips = snapshotClips(snapshot, animation, bank, facings(client));
  if (!Object.hasOwn(clips.clips, idle)) {
    throw new Error('The altar piece clip is not in its bank');
  }
  const owner = ops(master, 'AnimState', 'OverrideSymbol', { entity: null }).filter(op => op.entity !== master.entity);
  const cleared = ops(master, 'AnimState', 'ClearOverrideSymbol', { entity: null }).filter(
    op => op.entity !== master.entity,
  );
  if (owner.length !== 1 || cleared.length !== 1 || cleared[0].args[0] !== owner[0].args[0]) {
    throw new Error('Expected onequip and onunequip to override and clear one carrier symbol');
  }
  const [symbol, swapBuild, sourceSymbol] = owner[0].args;
  const [radius] = args(master, 'components.heavyobstaclephysics', 'SetRadius');
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    buildArchive: archiveName(swap),
    bank,
    build,
    idle,
    loop,
    tags: tags(client),
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    physicsRadius: args(client, 'inst', 'SetPhysicsRadiusOverride')[0],
    physics: {
      friction: args(client, 'Physics', 'SetFriction')[0],
      damping: args(client, 'Physics', 'SetDamping')[0],
      restitution: args(client, 'Physics', 'SetRestitution')[0],
      mass: args(client, 'Physics', 'SetMass')[0],
      capsule: args(client, 'Physics', 'SetCapsule'),
    },
    heavyobstaclephysics: {
      radius,
      small: ops(master, 'components.heavyobstaclephysics', 'MakeSmallObstacle').length === 1,
    },
    cangoincontainer: written(master, 'components.inventoryitem', 'cangoincontainer'),
    sinks: args(master, 'components.inventoryitem', 'SetSinks')[0],
    equipslot: written(master, 'components.equippable', 'equipslot'),
    walkspeedmult: written(master, 'components.equippable', 'walkspeedmult'),
    carrierSymbol: { symbol, build: swapBuild, sourceSymbol },
    repairer: {
      material: written(master, 'components.repairer', 'repairmaterial'),
      work: written(master, 'components.repairer', 'workrepairvalue'),
    },
    symbolSwapData: args(master, 'components.symbolswapdata', 'SetData'),
    hauntValue: args(master, 'components.hauntable', 'SetHauntValue')[0],
    ...clips,
    tuning: master.tuning,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    registrations: [],
    staticContracts: prefabContract('ItemEntity'),
    typeImports: profile.typeImports,
    localContracts: {
      onequip: { parameters: ['ItemEntity', 'EquipmentOwner'], returnType: 'void' },
      onunequip: { parameters: ['ItemEntity', 'EquipmentOwner'], returnType: 'void' },
    },
  });
}

export default { prefab: 'moon_altar_crown', profile, config, signatures };
