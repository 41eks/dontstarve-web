import {
  animAssets,
  archiveName,
  args,
  facings,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'HutchFishbowlInstance';
const hutch = 'HutchInstance';

const tuning = ['HUTCH_RESPAWN_TIME'];
// The hutch SpawnPrefab builds is a stub with the Physics, FacePoint and follower RebindHutch uses.
const hutchStub = {
  spawnStubs: ['hutch'],
  spawnStubPhysics: true,
  spawnStubMethods: ['FacePoint'],
  spawnComponents: { hutch: ['follower'] },
};

/**
 * prefabs/hutch_fishbowl.lua fn: the Star-Sky item that leads Hutch. The load scenario drives OnLoad's respawn
 * branches; the inventory scenarios run FixHutch with an owner, through StartRespawn's 0 s task to a spawned Hutch
 * (walkableOffset lets GetSpawnPoint find a point) and its death's HUTCH_RESPAWN_TIME respawn, or a Hutch already in
 * the world; the ground scenario runs FixHutch without an owner while a respawn is pending, to its revive.
 */
const profile = {
  file: 'prefabs/hutch_fishbowl.lua',
  scenes: standardScenes('hutch_fishbowl', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/hutch_fishbowl.lua'],
    animations: { fishbowl: ['hutch_fishbowl.zip'] },
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    { name: 'master', master: true, seed: 42, tuning, skins: true, skinNames: true },
    {
      name: 'master-load',
      master: true,
      seed: 42,
      tuning,
      steps: [
        { call: ['OnLoad', {}] },
        { save: {} },
        { call: ['OnLoad', { respawntimeremaining: 5 }] },
        { field: ['inspectable', 'getstatus', 'self'] },
        { save: {} },
        { call: ['OnLoad'] },
      ],
    },
    {
      name: 'master-respawn',
      master: true,
      seed: 42,
      tuning,
      taskHandles: true,
      walkableOffset: [8, 0, 6],
      ...hutchStub,
      steps: [
        { set: ['inventoryitem', 'owner', 'self'] },
        // fixtask: FixHutch finds no Hutch; held, StartRespawn(0).
        { taskAt: 1 },
        // respawntask: RespawnHutch spawns Hutch at the offset and rebinds it.
        { taskAt: 0 },
        { field: ['inspectable', 'getstatus', 'self'] },
        { save: {} },
        // Hutch's death: StartRespawn(HUTCH_RESPAWN_TIME) kills the fish.
        { event: ['death'] },
        { field: ['inspectable', 'getstatus', 'self'] },
        { save: {} },
      ],
    },
    {
      name: 'master-rebind',
      master: true,
      seed: 42,
      tuning,
      taskHandles: true,
      worldTags: ['hutch'],
      worldTagComponents: { hutch: ['follower'] },
      steps: [{ taskAt: 1 }, { save: {} }],
    },
    {
      name: 'master-ground',
      master: true,
      seed: 42,
      tuning,
      taskHandles: true,
      steps: [
        { call: ['OnLoad', { respawntimeremaining: 5 }] },
        // fixtask on the ground: no owner and a pending respawn wait for the fish to revive.
        { taskAt: 1 },
        // fishalivetask, after the time left: the fish revives.
        { taskAt: 5 },
        { field: ['inspectable', 'getstatus', 'self'] },
      ],
    },
    {
      // Touched while the fish revives on the ground, then picked up: OnPutInInventory schedules FixHutch, which
      // cancels the pending fishalivetask, and once held StartRespawn's StopRespawn cancels it again.
      name: 'master-pickup',
      master: true,
      seed: 42,
      tuning,
      taskHandles: true,
      steps: [
        { call: ['OnLoad', { respawntimeremaining: 5 }] },
        // The 1 s tasks in order: fn's fixtask, then each OnPutInInventory's.
        { taskAt: [1, 1] },
        { run: ['inventoryitem', 'SetOnPutInInventoryFn', 'self'] },
        { taskAt: [1, 2] },
        { set: ['inventoryitem', 'owner', 'self'] },
        { run: ['inventoryitem', 'SetOnPutInInventoryFn', 'self'] },
        { taskAt: [1, 3] },
        { save: {} },
      ],
    },
    {
      name: 'master-nospawn',
      master: true,
      seed: 43,
      tuning,
      taskHandles: true,
      ...hutchStub,
      steps: [
        { set: ['inventoryitem', 'owner', 'self'] },
        { taskAt: 1 },
        // GetSpawnPoint finds no offset: no Hutch, the fish stays alive and FixHutch runs again on the next pickup.
        { taskAt: 0 },
        { field: ['inspectable', 'getstatus', 'self'] },
      ],
    },
  ],
  typeImports: [
    ['PrefabInstance', '../prefabInstance'],
    [instance, '../hutch_fishbowl'],
    [hutch, '../hutch'],
    ['Vector3', 'three'],
    ['EntityPersistData', '../saveRecord'],
  ],
};

function config(snapshot) {
  const recordings = Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));
  const client = recordings.client;
  const master = recordings.master;
  const load = recordings['master-load'];
  const respawn = recordings['master-respawn'];
  const rebind = recordings['master-rebind'];
  const ground = recordings['master-ground'];
  const nospawn = recordings['master-nospawn'];

  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const [animation, ...buildArchives] = animAssets(client);
  if (animation !== `anim/${build}.zip` || buildArchives.length !== 0 || loop !== true || facings(client) !== 1) {
    throw new Error('Unsupported hutch_fishbowl art layout');
  }
  const minimapIcon = args(client, 'MiniMapEntity', 'SetIcon')[0];
  const minimapPriority = args(client, 'MiniMapEntity', 'SetPriority')[0];
  const scrapbookSpecialInfo = written(client, 'inst', 'scrapbook_specialinfo');
  const [sphereRadius] = args(client, 'Physics', 'SetSphere');
  const [mass] = args(client, 'Physics', 'SetMass');
  const [friction] = args(client, 'Physics', 'SetFriction');
  const [restitution] = args(client, 'Physics', 'SetRestitution');
  const [damping] = args(client, 'Physics', 'SetDamping');
  const [sinks] = args(master, 'components.inventoryitem', 'SetSinks');
  const [initialImage] = args(master, 'components.inventoryitem', 'ChangeImageName');
  const hauntCooldown = written(master, 'components.hauntable', 'cooldown');
  const fish = { alive: written(master, 'inst', 'fishAlive'), dead: written(master, 'inst', 'fishDead') };
  if (initialImage !== fish.alive) {
    throw new Error('Expected the fishbowl to show the alive fish first');
  }

  // FishDead / FishAlive: the instant and queued clips and images the scenarios run.
  const plays = recording =>
    recording.operations
      .filter(op => op.target === 'AnimState' && (op.name === 'PlayAnimation' || op.name === 'PushAnimation'))
      .map(op => [op.name, ...op.args]);
  const expectPlays = (recording, expected) => {
    const actual = JSON.stringify(plays(recording));
    if (actual !== JSON.stringify(expected)) {
      throw new Error(`Unexpected ${recording.scenario.name} clips: ${actual}`);
    }
  };
  expectPlays(load, [
    ['PlayAnimation', 'idle_loop', true],
    ['PlayAnimation', 'dead', true],
  ]);
  expectPlays(respawn, [
    ['PlayAnimation', 'idle_loop', true],
    ['PlayAnimation', 'die'],
    ['PushAnimation', 'dead', true],
  ]);
  expectPlays(ground, [
    ['PlayAnimation', 'idle_loop', true],
    ['PlayAnimation', 'dead', true],
    ['PlayAnimation', 'revive'],
    ['PushAnimation', 'idle_loop', true],
  ]);
  const images = recording =>
    recording.operations
      .filter(op => op.target === 'components.inventoryitem' && op.name === 'ChangeImageName')
      .map(op => op.args[0]);
  if (!images(respawn).includes(fish.dead) || !images(ground).includes(fish.alive)) {
    throw new Error('Expected the fishbowl to change between its alive and dead images');
  }

  // GetSpawnPoint: FindWalkableOffset(pt, theta, SPAWN_DIST, 12, true, true, NoHoles).
  const walkable = ops(respawn, 'global', 'FindWalkableOffset', { entity: 0 });
  if (walkable.length !== 1) {
    throw new Error(`Expected one FindWalkableOffset call, found ${walkable.length}`);
  }
  const [, , spawnDistance, spawnAttempts, checkLos, ignoreWalls] = walkable[0].args;
  if (spawnDistance !== 30 || spawnAttempts !== 12 || checkLos !== true || ignoreWalls !== true) {
    throw new Error('Unexpected fishbowl spawn offset arguments');
  }
  const spawned = respawn.operations.filter(op => op.target === 'global' && op.name === 'SpawnPrefab');
  if (spawned.length !== 1 || spawned[0].args[0] !== 'hutch') {
    throw new Error('Expected RespawnHutch to spawn one hutch');
  }
  if (nospawn.operations.some(op => op.target === 'global' && op.name === 'SpawnPrefab')) {
    throw new Error('Expected no hutch without a spawn point');
  }
  // RebindHutch: the death listener on Hutch and SetLeader, in the respawn and the rebind scenarios.
  for (const recording of [respawn, rebind]) {
    const listens = recording.operations.filter(op => op.name === 'ListenForEvent' && op.args[0] === 'death');
    const leads = recording.operations.filter(op => op.name === 'SetLeader');
    if (listens.length !== 1 || leads.length !== 1) {
      throw new Error(`Expected ${recording.scenario.name} to rebind Hutch once`);
    }
  }

  // The getstatus answers: nil with the fish alive, WAITING while it is dead.
  const statuses = recording => recording.operations.filter(op => op.kind === 'return' && op.name === 'getstatus');
  const waiting = statuses(respawn).map(op => op.args[0]);
  if (waiting.length !== 2 || typeof waiting[1] !== 'string') {
    throw new Error(`Unexpected fishbowl statuses: ${JSON.stringify(waiting)}`);
  }

  const skins = {};
  for (const skin of master.skins ?? []) {
    const linked = skin.operations.find(op => op.target === 'inst' && op.name === 'linked_skinname')?.args[0];
    const image = skin.operations.find(op => op.target === 'components.inventoryitem' && op.name === 'ChangeImageName')
      ?.args[0];
    if (typeof linked !== 'string' || typeof image !== 'string') {
      throw new Error(`Expected ${skin.name} to link a Hutch skin and name its image`);
    }
    // basic_init_fn: SetSkin(build_name, "hutch_fishbowl"), the Hutch skin's build that SpawnHutch also links.
    const [build, defaultBuild] =
      skin.operations.find(op => op.target === 'AnimState' && op.name === 'SetSkin')?.args ?? [];
    if (build !== linked || defaultBuild !== snapshot.prefab) {
      throw new Error(`Expected ${skin.name} to set its linked Hutch build`);
    }
    skins[skin.name] = { build, linked, image };
  }
  if (Object.keys(skins).length === 0) {
    throw new Error('Expected recorded fishbowl skins');
  }

  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip,
    loop,
    facings: 1,
    ...snapshotClips(snapshot, animation, bank, 1),
    tags: tags(client, snapshot.file),
    minimapIcon,
    minimapPriority,
    scrapbookSpecialInfo,
    physics: { radius: sphereRadius, mass, friction, restitution, damping },
    inventoryitem: { sinks, initialImage },
    hauntable: { cooldown: hauntCooldown },
    fish,
    status: { waiting: waiting[1] },
    fixDelay: 1,
    respawnTime: master.tuning.HUTCH_RESPAWN_TIME,
    spawn: { distance: spawnDistance, attempts: spawnAttempts, checkLos, ignoreWalls },
    skins,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      ...persistRegistrations(instance, ['OnLoad', 'OnSave']),
      {
        target: 'components.inspectable',
        name: 'getstatus',
        kind: 'write',
        parameters: [instance],
        returnType: "'WAITING' | undefined",
      },
    ],
    localContracts: {
      RefreshFishBowlIcon: { parameters: [instance], returnType: 'void' },
      FishAlive: { parameters: [instance, 'boolean | undefined'], returnType: 'void' },
      FishDead: { parameters: [instance, 'boolean | undefined'], returnType: 'void' },
      NoHoles: { parameters: ['Vector3'], returnType: 'boolean' },
      GetSpawnPoint: { parameters: ['Vector3'], returnType: 'Vector3 | undefined' },
      SpawnHutch: { parameters: [instance], returnType: `${hutch} | undefined` },
      StopRespawn: { parameters: [instance], returnType: 'void' },
      RebindHutch: { parameters: [instance, `${hutch} | undefined`], returnType: 'true | undefined' },
      OnPutInInventory: { parameters: [instance], returnType: 'void' },
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'hutch_fishbowl', profile, config, signatures };
