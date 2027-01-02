import { animAssets, archiveName, args, bankClips, facings, firstArgs, ops, tags, written } from './config-helpers.mjs';
import { clipCatalog } from './clip-scan.mjs';
import { boatScenes } from './boat-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'BoatInstance';
const LIP_FILE = 'prefabs/boatlip.lua';
const PLANK_FILE = 'prefabs/walkingplank.lua';
const CONSTANTS = [
  'LAYER_BACKGROUND',
  'LAYER_BELOW_GROUND',
  'LAYER_WORLD_BACKGROUND',
  'ANIM_ORIENTATION',
  'ANIM_SORT_ORDER',
  'ANIM_SORT_ORDER_BELOW_GROUND',
];
/** What wood_fn spawns outside the profile's prefab files, recorded as plain entities. */
const STUBS = ['burnable_locator_medium', 'boards', 'fx_boat_pop'];
const master = (name, seed, options = {}) => ({
  name,
  master: true,
  seed,
  spawnStubs: STUBS,
  constants: CONSTANTS,
  ...options,
});

/**
 * prefabs/boat.lua wood_fn ("boat"), with boatlip.lua's boatlip and walkingplank.lua's walkingplank, which
 * create_master_pst spawns, run from their own files. The client stops at SetPristine. Two MasterSim seeds run the
 * wood boat's sinkloot, whose fragment placement is random; the first also runs postsinkfn and records the skins of
 * the boat and of its walkingplank, which the boat kit's ondeploy and hull:LoadPostPass reskin the plank to.
 */
const profile = {
  file: 'prefabs/boat.lua',
  requires: ['util', 'prefabutil'],
  prefabFiles: [LIP_FILE, PLANK_FILE],
  scenes: boatScenes,
  scenarios: [
    { name: 'client', master: false, seed: 42, constants: CONSTANTS },
    master('master', 42, {
      skins: true,
      childSkins: ['walkingplank'],
      steps: [{ call: ['OnLoadPostPass'] }, { call: ['sinkloot'] }, { call: ['postsinkfn'] }],
    }),
    master('master-seed-43', 43, { steps: [{ call: ['sinkloot'] }] }),
    // prefabutil.lua MakePlacer("boat_item_placer", ...) with wood_placer_postinit: the kit's deploy preview.
    { name: 'placer', prefab: 'boat_item_placer', master: false, seed: 42, constants: CONSTANTS },
  ],
  typeImports: [[instance, '../boat']],
};

const on = entity => ({ entity });

/** AnimState orientation, layer, sort order and final offset of `entity`, by their constants' names. */
function layering(recording, entity, constants) {
  const call = name => args(recording, 'AnimState', name, on(entity));
  const [orientation] = call('SetOrientation');
  const [layer] = call('SetLayer');
  const orientations = Object.fromEntries(Object.entries(constants.ANIM_ORIENTATION).map(([k, v]) => [v, k]));
  const layers = Object.fromEntries(
    ['LAYER_BACKGROUND', 'LAYER_BELOW_GROUND', 'LAYER_WORLD_BACKGROUND'].map(name => [constants[name], name]),
  );
  if (!orientations[orientation] || !layers[layer]) {
    throw new Error(`Unexpected orientation ${orientation} or layer ${layer} on entity ${entity}`);
  }
  return {
    orientation: orientations[orientation],
    layer: layers[layer],
    sortOrder: call('SetSortOrder')[0],
    finalOffset: call('SetFinalOffset')[0],
  };
}

/** The bank's clip table against the selected plays. */
const catalog = (snapshot, path, bank, select) =>
  clipCatalog({ plays: snapshot.clipPlays.filter(select), bankClips: bankClips(path, bank), facings: 1 });

/** The entity of the one `prefab` the recording spawned. */
function spawned(recording, prefab) {
  const found = ops(recording, 'global', 'SpawnPrefab', { entity: 0 }).filter(op => op.args[0] === prefab);
  if (found.length !== 1) {
    throw new Error(`${recording.scenario.name} spawned ${found.length} ${prefab}`);
  }
  return found[0].args[1].entity;
}

/** Each state's play in a stategraph file: its clip and whether it loops. */
const statePlays = (snapshot, file) =>
  Object.fromEntries(
    snapshot.clipPlays
      .filter(play => play.file === file)
      .map(play => [play.within.split('.')[0], { clip: play.clip, loop: play.loop === true }]),
  );

function config(snapshot) {
  const [client, first, second, placer] = snapshot.recordings;
  const constants = first.constants;
  const [path, ...otherAssets] = animAssets(client);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  if (otherAssets.length || path !== `anim/${build}.zip` || facings(client) !== 1) {
    throw new Error('Unsupported boat art layout');
  }
  // wood_fn plays nothing itself: SetStateGraph("SGboat") enters idle. Only SGboat plays the boat's clips; the other
  // plays in boat.lua are the otterden boat's and the kits'.
  const [stategraph] = args(first, 'inst', 'SetStateGraph');
  const sgFile = `stategraphs/${stategraph}.lua`;
  const boatClips = catalog(snapshot, path, bank, play => play.file === sgFile);
  if (Object.keys(boatClips.clipsNotInBank).length || boatClips.dynamicClips.length) {
    throw new Error(`Expected every ${stategraph} clip in the ${bank} bank`);
  }

  // boatlip: hull:SetBoatLip(SpawnPrefab(data.boatlip_prefab), scale) places it on the boat at the next frame.
  const lip = spawned(first, 'boatlip');
  const [lipArg, lipScale] = args(first, 'components.hull', 'SetBoatLip');
  const [lipBank] = args(first, 'AnimState', 'SetBank', on(lip));
  const [lipBuild] = args(first, 'AnimState', 'SetBuild', on(lip));
  const [lipClip, lipLoop] = args(first, 'AnimState', 'PlayAnimation', on(lip));
  const lipClips = catalog(snapshot, path, lipBank, play => play.file === LIP_FILE);
  if (lipArg.entity !== lip || lipBank !== bank || lipBuild !== build || lipClips.dynamicClips.length) {
    throw new Error('Unexpected boatlip art');
  }

  // walkingplank: parented to the boat at (0, radius + PLANK_EDGE_OFFSET); its stategraph starts retracted.
  const plank = spawned(first, 'walkingplank');
  const attached = ops(first, 'components.hull', 'AttachEntityToBoat');
  const [, plankX, plankZ, plankParented] = attached.find(op => op.args[0].entity === plank).args;
  const [plankBank] = args(first, 'AnimState', 'SetBank', on(plank));
  const [plankBuild] = args(first, 'AnimState', 'SetBuild', on(plank));
  const [plankStategraph] = args(first, 'inst', 'SetStateGraph', on(plank));
  const plankFile = `stategraphs/${plankStategraph}.lua`;
  const plankPath = 'anim/boat_plank.zip';
  const plankClips = catalog(snapshot, plankPath, plankBank, play => play.file === plankFile);
  if (
    plankParented !== true ||
    args(first, 'components.hull', 'SetPlank')[0].entity !== plank ||
    Object.keys(plankClips.clipsNotInBank).length ||
    plankClips.dynamicClips.length
  ) {
    throw new Error('Unexpected walkingplank attachment or art');
  }

  // burnable_locator_medium: five locators parented at fixed offsets, for the boat's fires.
  const spawns = ops(first, 'global', 'SpawnPrefab', { entity: 0 });
  const locators = spawns.filter(op => op.args[0] === 'burnable_locator_medium').map(op => op.args[1].entity);
  const burnableLocators = attached
    .filter(op => locators.includes(op.args[0].entity))
    .map(op => {
      if (op.args[3] !== true) {
        throw new Error('Expected parented burnable locators');
      }
      return [op.args[1], op.args[2]];
    });

  // sinkloot: three boards at r = sqrt(random) * (radius - 2) + 1.5 around the boat; the seeds draw differently.
  const radius = written(first, 'components.walkableplatform', 'platform_radius');
  const sink = { prefab: 'boards', count: 3, inner: 1.5, span: radius - 2 };
  const draws = [first, second].map(recording => {
    const boards = new Set(
      ops(recording, 'global', 'SpawnPrefab', { entity: 0 })
        .filter(op => op.args[0] === sink.prefab)
        .map(op => op.args[1].entity),
    );
    const positions = ops(recording, 'Transform', 'SetPosition', { entity: null }).filter(op => boards.has(op.entity));
    if (positions.length !== sink.count) {
      throw new Error(`Expected ${sink.count} boards in ${recording.scenario.name}`);
    }
    return positions.map(({ args: [x, , z] }) => {
      const distance = Math.hypot(x, z);
      if (distance < sink.inner - 1e-9 || distance > sink.inner + sink.span + 1e-9) {
        throw new Error(`Board out of range in ${recording.scenario.name}`);
      }
      return distance;
    });
  });
  if (JSON.stringify(draws[0]) === JSON.stringify(draws[1])) {
    throw new Error('Expected different sinkloot draws');
  }
  const popFx = spawns.map(op => op.args[0]).find(prefab => prefab === 'fx_boat_pop');

  const skins = Object.fromEntries(
    first.skins.map(({ name, operations }) => {
      const [setSkin, ...rest] = operations.filter(op => op.name !== 'HasTag');
      if (setSkin?.name !== 'SetSkin' || setSkin.args[1] !== build || rest.length) {
        throw new Error(`Unsupported ${name} init_fn`);
      }
      return [name, `dynamic/${setSkin.args[0]}.zip`];
    }),
  );
  // prefabskin.lua walkingplank_init_fn: SetSkin(build_name, "boat_plank_build").
  const plankSkins = Object.fromEntries(
    (first.childSkins?.walkingplank ?? []).map(({ name, operations }) => {
      const [setSkin, ...rest] = operations.filter(op => op.name !== 'HasTag');
      if (setSkin?.name !== 'SetSkin' || setSkin.args[1] !== plankBuild || rest.length) {
        throw new Error(`Unsupported ${name} init_fn`);
      }
      return [name, `dynamic/${setSkin.args[0]}.zip`];
    }),
  );
  // ondeploy's plank_skinname: "walkingplank" .. string.sub(boat.skinname, 5) of each boat skin.
  for (const boatSkin of Object.keys(skins)) {
    if (!Object.hasOwn(plankSkins, `walkingplank${boatSkin.slice(4)}`)) {
      throw new Error(`No walkingplank skin for ${boatSkin}`);
    }
  }
  const [cylinderRadius, cylinderHeight] = args(client, 'Physics', 'SetCylinder');
  return {
    prefab: snapshot.prefab,
    archive: archiveName(path),
    bank,
    build,
    facings: 1,
    ...layering(client, client.entity, constants),
    ...boatClips,
    states: statePlays(snapshot, sgFile),
    skins,
    tags: tags(client),
    minimap: {
      icon: args(client, 'MiniMapEntity', 'SetIcon')[0],
      priority: args(client, 'MiniMapEntity', 'SetPriority')[0],
    },
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      friction: args(client, 'Physics', 'SetFriction')[0],
      damping: args(client, 'Physics', 'SetDamping')[0],
      group: args(client, 'Physics', 'SetCollisionGroup')[0],
      mask: args(client, 'Physics', 'SetCollisionMask'),
      radius: cylinderRadius,
      height: cylinderHeight,
    },
    scrapbookAnim: written(client, 'inst', 'scrapbook_anim'),
    radius,
    maxHealth: args(first, 'components.health', 'SetMaxHealth')[0],
    nofadeout: written(first, 'components.health', 'nofadeout'),
    repairMaterial: written(first, 'components.repairable', 'repairmaterial'),
    walksound: written(client, 'inst', 'walksound'),
    playerCollisionPrefab: written(client, 'components.walkableplatform', 'player_collision_prefab'),
    itemCollisionPrefab: written(first, 'inst', 'item_collision_prefab'),
    boatRingData: {
      radius: args(client, 'components.boatringdata', 'SetRadius')[0],
      segments: args(client, 'components.boatringdata', 'SetNumSegments')[0],
    },
    wakeTestTime: args(first, 'PhysicsWaker', 'SetTimeBetweenWakeTests')[0],
    components: firstArgs(ops(first, 'inst', 'AddComponent')),
    sounds: written(first, 'inst', 'sounds'),
    crackle: written(first, 'inst', 'boat_crackle'),
    sink: { ...sink, popFx },
    lip: {
      prefab: 'boatlip',
      clip: lipClip,
      loop: lipLoop,
      scale: lipScale,
      rotation: args(first, 'Transform', 'SetRotation', on(lip))[0],
      oceanBlend: args(first, 'AnimState', 'SetOceanBlendParams', on(lip))[0],
      ...layering(first, lip, constants),
      tags: firstArgs(ops(first, 'inst', 'AddTag', on(lip))),
      persists: written(first, 'inst', 'persists', on(lip)),
      ...lipClips,
    },
    plank: {
      prefab: 'walkingplank',
      archive: archiveName(plankPath),
      buildArchive: `${plankBuild}.zip`,
      skins: plankSkins,
      bank: plankBank,
      build: plankBuild,
      offset: [plankX, plankZ],
      ...layering(first, plank, constants),
      tags: firstArgs(ops(first, 'inst', 'AddTag', on(plank))),
      persists: written(first, 'inst', 'persists', on(plank)),
      components: firstArgs(ops(first, 'inst', 'AddComponent', on(plank))),
      hauntValue: args(first, 'components.hauntable', 'SetHauntValue', on(plank))[0],
      states: statePlays(snapshot, plankFile),
      ...plankClips,
    },
    burnableLocators,
    placer: placerArt(placer, constants, { bank, build, clips: boatClips.clips }),
  };
}

/**
 * MakePlacer("boat_item_placer", "boat_01", "boat_test", "idle_full", true, ...) with wood_placer_postinit: the kit's
 * deploy preview on the boat's art, one of the boat's clips, laid on the ground by _set_placer_layer.
 */
function placerArt(recording, constants, boat) {
  const [bank] = args(recording, 'AnimState', 'SetBank');
  const [build] = args(recording, 'AnimState', 'SetBuild');
  const [clip] = args(recording, 'AnimState', 'PlayAnimation');
  if (
    bank !== boat.bank ||
    build !== boat.build ||
    !Object.hasOwn(boat.clips, clip) ||
    written(recording, 'components.placer', 'onground') !== true
  ) {
    throw new Error('Unexpected boat placer art');
  }
  return {
    prefab: recording.scenario.prefab,
    clip,
    ...layering(recording, recording.entity, constants),
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: new Map([['Prefab', { parameters: [], returnType: instance }]]),
    localContracts: {
      wood_fn: { parameters: [], returnType: instance },
      OnLoadPostPass: { parameters: [instance], returnType: 'void' },
      // Helpers the MakePlacer postinits call on their placer entity.
      _set_placer_layer: { parameters: ['PrefabInstance'], returnType: 'void' },
      _check_placer_offset: { parameters: ['PrefabInstance', 'number'], returnType: 'void' },
    },
    registrations: [],
  });
}

export default {
  prefab: 'boat',
  profile,
  config,
  signatures,
  // The skin import, save converter and record parser read the catalog's row: the boat's archive and skins, and the
  // plank skins hull.lua saves.
  catalog: config => ({
    boat: {
      archive: config.archive,
      idleAnimation: config.states.idle.clip,
      skinArchives: config.skins,
      plankSkinArchives: config.plank.skins,
    },
  }),
};
