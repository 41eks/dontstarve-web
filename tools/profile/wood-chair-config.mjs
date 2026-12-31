import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  hammerWorkable,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  snapshotClips,
  workableRegistrations,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'WoodChairInstance';
const back = 'WoodChairBackInstance';

/**
 * furniture_chairs.lua AddChair("wood_chair", ...). The client stops at SetPristine; MasterSim spawns the back child and
 * adds the components. Two MasterSim seeds expose MakeSmallPropagator's random values.
 */
const profile = {
  file: 'prefabs/furniture_chairs.lua',
  // util.lua's shallowcopy and prefabutil.lua's MakePlacer / MakeDeployableKitItem run while the file builds its list.
  requires: ['util', 'prefabutil'],
  scenes: standardScenes('wood_chair', {
    chains: ['blast', 'fire', 'sinking'],
    prefabFiles: ['prefabs/furniture_chairs.lua', 'prefabs/ash.lua', 'prefabs/veggies.lua'],
    animations: { wood_chair: ['wood_chair.zip'], ashes: ['ash.zip'], farm_plant_seeds: ['farm_plant_seeds.zip'] },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    { name: 'master', master: true, seed: 42, skins: true },
    { name: 'master-seed-43', master: true, seed: 43 },
  ],
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
    [instance, '../furniture_chairs'],
    [back, '../furniture_chairs'],
  ],
};

function look(recording, entity) {
  const on = { entity };
  const [bank] = args(recording, 'AnimState', 'SetBank', on);
  const [build] = args(recording, 'AnimState', 'SetBuild', on);
  const play = args(recording, 'AnimState', 'PlayAnimation', on);
  if (play.length !== 1) {
    throw new Error(`Expected a non-looping PlayAnimation on entity ${entity}`);
  }
  if (facings(recording, entity) !== 4) {
    throw new Error(`Expected Transform:SetFourFaced on entity ${entity}`);
  }
  return {
    bank,
    build,
    idleAnimation: play[0],
    facings: 4,
    finalOffset: args(recording, 'AnimState', 'SetFinalOffset', on)[0],
    hiddenLayers: firstArgs(ops(recording, 'AnimState', 'Hide', on)),
    tags: firstArgs(ops(recording, 'inst', 'AddTag', on)),
  };
}

/**
 * skinprefabs.lua's wood_chair skins, from each recorded init_fn (prefabskin.lua wood_chair_init_fn):
 * basic_init_fn's AnimState:SetSkin(skin build, base build) on the chair, and OverrideItemSkinSymbol of the back's
 * symbols from the same skin build, keyed by the chair's GUID. A skin's build is mirrored as anim/dynamic/<build>.zip.
 * Any other init_fn operation is unsupported.
 */
function recordedSkins(recording, { build: baseBuild, backPrefab }) {
  if (!recording.skins?.length) {
    throw new Error(`Expected the recorded wood_chair skins in ${recording.scenario.name}`);
  }
  let backSymbols;
  const skins = recording.skins.map(({ name, entity, spawned, operations }) => {
    const back = spawned.filter(({ prefab }) => prefab === backPrefab);
    if (back.length !== 1) {
      throw new Error(`Expected the ${name} chair to spawn one ${backPrefab}`);
    }
    const [setSkin, ...overrides] = operations;
    if (
      setSkin?.entity !== entity ||
      setSkin.target !== 'AnimState' ||
      setSkin.name !== 'SetSkin' ||
      setSkin.args.length !== 2 ||
      setSkin.args[1] !== baseBuild
    ) {
      throw new Error(`Expected ${name}'s init_fn to SetSkin the chair over ${baseBuild}`);
    }
    const [skinBuild] = setSkin.args;
    const symbols = overrides.map(({ entity: target, target: object, name: method, args }) => {
      const [symbol, build, sourceSymbol, guid, defaultBuild] = args;
      if (
        target !== back[0].entity ||
        object !== 'AnimState' ||
        method !== 'OverrideItemSkinSymbol' ||
        build !== skinBuild ||
        sourceSymbol !== symbol ||
        guid !== entity ||
        defaultBuild !== baseBuild
      ) {
        throw new Error(`Unsupported ${name} init_fn operation: ${object}.${method}`);
      }
      return symbol;
    });
    if (backSymbols && JSON.stringify(backSymbols) !== JSON.stringify(symbols)) {
      throw new Error(`Expected every wood_chair skin to override the same back symbols, not ${symbols} in ${name}`);
    }
    backSymbols = symbols;
    return [name, `dynamic/${skinBuild}.zip`];
  });
  return { skins: Object.fromEntries(skins), backSkinSymbols: backSymbols };
}

function config(snapshot) {
  const [client, master, otherSeed] = snapshot.recordings;
  const chair = master.entity;
  const archives = animAssets(client);
  const clientLook = look(client, client.entity);
  const chairLook = look(master, chair);
  if (JSON.stringify(clientLook) !== JSON.stringify(chairLook)) {
    throw new Error('Expected the client and MasterSim chair to declare the same look before SetPristine');
  }
  const [spawn] = ops(master, 'global', 'SpawnPrefab', { entity: 0 });
  const backEntity = spawn?.args[1]?.entity;
  if (!spawn || ops(master, 'entity', 'SetParent', { entity: backEntity })[0]?.args[0]?.entity !== chair) {
    throw new Error('Expected the chair to spawn and parent its back');
  }
  const backLook = look(master, backEntity);
  if (written(master, 'inst', 'persists', { entity: backEntity }) !== false) {
    throw new Error('Expected the chair back to be persists = false');
  }
  const animation = `anim/${chairLook.bank}.zip`;
  const buildArchive = `anim/${chairLook.build}.zip`;
  if (
    archives.length !== 2 ||
    !archives.includes(animation) ||
    !archives.includes(buildArchive) ||
    backLook.bank !== chairLook.bank ||
    backLook.build !== chairLook.build
  ) {
    throw new Error('Unsupported wood_chair animation archive layout');
  }
  const [physicsRadius, physicsHeight] = args(client, 'Physics', 'SetCapsule');
  const [deployRadius] = args(client, 'inst', 'SetDeploySmartRadius');
  const workable = hammerWorkable(master, 'wood_chair');
  const [fxLevel] = args(master, 'components.burnable', 'SetFXLevel');
  const [burnTime] = args(master, 'components.burnable', 'SetBurnTime');
  const burnFx = args(master, 'components.burnable', 'AddBurnFX');
  const burntFns = ops(master, 'components.burnable', 'SetOnBurntFn').map(op => op.args[0].name);
  if (JSON.stringify(burntFns) !== JSON.stringify(['DefaultBurntStructureFn', 'OnChairBurnt'])) {
    throw new Error('Expected MakeSmallBurnable(inst, nil, nil, true) followed by SetOnBurntFn(OnChairBurnt)');
  }
  const savedRotation = written(master, 'components.savedrotation', 'dodelayedpostpassapply');
  const events = firstArgs(ops(master, 'inst', 'ListenForEvent'));
  const { skins, backSkinSymbols } = recordedSkins(master, { build: chairLook.build, backPrefab: spawn.args[0] });
  // The chair and its back play every clip on the one bank: its anim.bin, as the game loads it from public/dst/data.
  const { clips, clipsNotInBank, dynamicClips } = snapshotClips(snapshot, animation, chairLook.bank, chairLook.facings);
  return {
    archive: archiveName(animation),
    buildArchive: archiveName(buildArchive),
    ...chairLook,
    skins,
    clips,
    clipsNotInBank,
    dynamicClips,
    physicsRadius,
    physicsHeight,
    deployRadius,
    burnable: written(master, 'inst', '_burnable'),
    // Prefab(name.."_back", backfn, assets): the back's archives are the chair's, checked above for its bank and build.
    back: {
      prefab: spawn.args[0],
      archive: archiveName(animation),
      buildArchive: archiveName(buildArchive),
      ...backLook,
      skinSymbols: backSkinSymbols,
      persists: false,
    },
    scrapbookFacing: written(master, 'inst', 'scrapbook_facing'),
    inspectable: { nameoverride: written(master, 'components.inspectable', 'nameoverride') },
    savedrotation: { dodelayedpostpassapply: savedRotation },
    workable,
    hauntable: { cooldown: written(master, 'components.hauntable', 'cooldown') },
    burnfx: { prefab: burnFx[0], level: fxLevel, burnTime },
    propagator: propagator([master, otherSeed], 'small'),
    events,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    // Every scenario records the chair; the back is its child entity.
    instance,
    staticContracts: prefabContract(`${instance} | ${back}`),
    // The animation helpers and the burnt handler's CancelSitterAnimOver are called from callbacks, not registered.
    localContracts: {
      _PlayAnimation: { parameters: [instance, 'string', 'boolean | undefined'], returnType: 'void' },
      _PushAnimation: { parameters: [instance, 'string', 'boolean | undefined'], returnType: 'void' },
      _AnimSetTime: { parameters: [instance, 'number'], returnType: 'void' },
      CancelSitterAnimOver: { parameters: [instance], returnType: 'void' },
      backfn: { parameters: [], returnType: back },
      fn: { parameters: [], returnType: instance },
    },
    registrations: [
      ...workableRegistrations(instance),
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
      ...persistRegistrations(instance),
    ],
  });
}

export default {
  prefab: 'wood_chair',
  profile,
  config,
  signatures,
  // The skin import, save converter and building placer read the catalog's skins: the recorded skins are written there.
  catalog: config => ({ wood_chair: { skinArchives: config.skins } }),
};
