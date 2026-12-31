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

const instance = 'ChesterEyeboneInstance';
const STATES = ['NORMAL', 'SNOW', 'SHADOW'];

const tuning = ['CHESTER_RESPAWN_TIME'];

/**
 * prefabs/chester_eyebone.lua fn: the eyebone item that leads Chester. The states scenario morphs it through its
 * three forms, the load scenario drives OnLoad's open/closed and respawn branches, and the skinned one records the
 * skin initializers; the inventory scenario runs FixChester and the failed Chester spawn.
 */
const profile = {
  file: 'prefabs/chester_eyebone.lua',
  scenes: standardScenes('chester_eyebone', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/chester_eyebone.lua'],
    animations: { eyebone: ['chester_eyebone.zip'] },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    { name: 'master', master: true, seed: 42, tuning },
    { name: 'master-skinned', master: true, seed: 42, tuning, skins: true, skinNames: true },
    {
      name: 'master-states',
      master: true,
      seed: 42,
      tuning,
      steps: [
        { call: ['MorphShadowEyebone'] },
        { call: ['MorphSnowEyebone'] },
        { call: ['MorphNormalEyebone'] },
        { call: ['RefreshEye'] },
      ],
    },
    {
      name: 'master-load',
      master: true,
      seed: 42,
      tuning,
      steps: [
        { call: ['OnLoad', {}] },
        { call: ['OnLoad', { EyeboneState: 'SHADOW', respawntimeremaining: 5 }] },
        { save: {} },
        { call: ['OnLoad', { EyeboneState: 'SNOW' }] },
        { call: ['OnLoad'] },
      ],
    },
    {
      name: 'master-inventory',
      master: true,
      seed: 42,
      tuning,
      taskHandles: true,
      steps: [
        { call: ['OnLoad', {}] },
        { set: ['inventoryitem', 'owner', 'self'] },
        { taskAt: 1 },
        { save: {} },
        { taskAt: 0 },
        { field: ['inspectable', 'getstatus', 'self'] },
        { save: {} },
      ],
    },
  ],
  typeImports: [[instance, '../chester_eyebone']],
};

function config(snapshot) {
  const recordings = Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));
  const client = recordings.client;
  const master = recordings.master;
  const states = recordings['master-states'];
  const load = recordings['master-load'];
  const inventory = recordings['master-inventory'];
  const skinned = recordings['master-skinned'];

  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client);
  const [animation, ...buildArchives] = archives;
  if (
    !buildArchives.includes(`anim/${build}.zip`) ||
    buildArchives.length !== 3 ||
    loop !== true ||
    facings(client) !== 1
  ) {
    throw new Error('Unsupported chester_eyebone art layout');
  }
  const minimapIcon = args(client, 'MiniMapEntity', 'SetIcon')[0];
  const minimapPriority = args(client, 'MiniMapEntity', 'SetPriority')[0];
  const scrapbookAnim = written(client, 'inst', 'scrapbook_anim');
  const scrapbookSpecialInfo = written(client, 'inst', 'scrapbook_specialinfo');
  const [sphereRadius] = args(client, 'Physics', 'SetSphere');
  const [mass] = args(client, 'Physics', 'SetMass');
  const [friction] = args(client, 'Physics', 'SetFriction');
  const [restitution] = args(client, 'Physics', 'SetRestitution');
  const [damping] = args(client, 'Physics', 'SetDamping');
  const [sinks] = args(master, 'components.inventoryitem', 'SetSinks');
  const [initialImage] = args(master, 'components.inventoryitem', 'ChangeImageName');
  const hauntCooldown = written(master, 'components.hauntable', 'cooldown');

  // The three builds and eye images the morphs and OnLoad select.
  const stateOps = [...states.operations, ...load.operations];
  const builds = new Set(
    stateOps.filter(op => op.target === 'AnimState' && op.name === 'SetBuild').map(op => op.args[0]),
  );
  for (const variant of ['chester_eyebone_build', 'chester_eyebone_snow_build', 'chester_eyebone_shadow_build']) {
    if (!builds.has(variant)) {
      throw new Error(`Expected the eyebone to set ${variant}`);
    }
  }
  const images = new Set(
    stateOps
      .filter(op => op.target === 'components.inventoryitem' && op.name === 'ChangeImageName')
      .map(op => op.args[0]),
  );
  const eye = Object.fromEntries(STATES.map(state => [state, {}]));
  for (const image of images) {
    const state = image.includes('_shadow') ? 'SHADOW' : image.includes('_snow') ? 'SNOW' : 'NORMAL';
    const closed = image.includes('_closed');
    eye[state][closed ? 'closed' : 'open'] = image;
  }
  if (STATES.some(state => !eye[state].open || !eye[state].closed)) {
    throw new Error(`Incomplete eyebone eye images: ${JSON.stringify(eye)}`);
  }
  const plays = new Set(
    stateOps.filter(op => op.target === 'AnimState' && op.name === 'PlayAnimation').map(op => op.args[0]),
  );
  for (const clip of ['dead', 'idle_loop']) {
    if (!plays.has(clip)) {
      throw new Error(`Expected the eyebone to play ${clip}`);
    }
  }

  // SpawnChester: FindWalkableOffset(pt, theta, SPAWN_DIST, 12, true).
  const walkable = ops(inventory, 'global', 'FindWalkableOffset', { entity: 0 });
  if (walkable.length !== 1) {
    throw new Error(`Expected one FindWalkableOffset call, found ${walkable.length}`);
  }
  const [, , spawnDistance, spawnAttempts, requireWalkable] = walkable[0].args;
  if (spawnDistance !== 30 || spawnAttempts !== 12 || requireWalkable !== true) {
    throw new Error('Unexpected eyebone spawn offset arguments');
  }

  // The skin initializers: each names the Chester skin it links to and the build it overrides with.
  const skins = {};
  for (const skin of skinned.skins ?? []) {
    // The engine's GetBuildForItem returns the skin's build_name_override, which linked_skinname records; the
    // recorder's GetSkinBuild stand-in answers the skin name instead.
    const linked = skin.operations.find(op => op.target === 'inst' && op.name === 'linked_skinname')?.args[0];
    if (typeof linked !== 'string') {
      throw new Error(`Expected ${skin.name} to link a Chester skin`);
    }
    skins[skin.name] = { build: linked, linked };
  }
  if (Object.keys(skins).length === 0) {
    throw new Error('Expected recorded eyebone skins');
  }

  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    buildArchives: buildArchives.map(archiveName),
    bank,
    build,
    initialClip,
    loop,
    facings: 1,
    ...snapshotClips(snapshot, animation, bank, 1),
    tags: tags(client, snapshot.file),
    minimapIcon,
    minimapPriority,
    scrapbookAnim,
    scrapbookSpecialInfo,
    physics: { radius: sphereRadius, mass, friction, restitution, damping },
    inventoryitem: { sinks, initialImage },
    hauntable: { cooldown: hauntCooldown },
    respawnTime: master.tuning.CHESTER_RESPAWN_TIME,
    spawn: { distance: spawnDistance, attempts: spawnAttempts, requireWalkable },
    eye,
    skins,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'chester_eyebone', profile, config, signatures };
