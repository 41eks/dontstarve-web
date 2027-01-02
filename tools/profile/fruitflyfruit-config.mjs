import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { floatingEffects, launchHaunt } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'FruitFlyFruitInstance';
const fly = 'FriendlyFruitFlyInstance';
const tuning = [
  'PERISH_FAST',
  'MED_LARGE_FUEL',
  'SMALL_BURNTIME',
  'LAUNCH_SPEED_SMALL',
  'HAUNT_CHANCE_ALWAYS',
  'HAUNT_TINY',
];
const master = (name, options = {}) => ({ name, prefab: 'fruitflyfruit', master: true, seed: 42, tuning, ...options });
/** leader.lua RemoveFollower calls onremovefollower(inst, follower): the friendly fruit fly is gone. */
const loseChild = { field: ['leader', 'onremovefollower', 'self', 'tagged:friendlyfruitfly'] };
/** A world friendlyfruitfly or the one SpawnPrefab answers: a recorded entity with the components OnInit reads. */
const flyComponents = { friendlyfruitfly: ['health', 'follower'] };

/**
 * prefabs/fruitfly.lua fruitfn: the Friendly Fruit Fly's fruit, an inventory item with a leader and no SG or brain. The
 * other prefabs of the file (lordfruitfly, fruitfly, friendlyfruitfly) have their own profiles; fruitfn shares no
 * function with them. The MasterSim scenarios lose the follower on the ground and in an inventory (OnLoseChild: the
 * fruit dies, perishes and burns), load a dead fruit (OnPreLoad), and run the 0 s OnInit with a friendlyfruitfly in the
 * world, without one (SpawnFriendlyFruitFly) and for a dead fruit.
 */
const profile = {
  file: 'prefabs/fruitfly.lua',
  scenes: standardScenes('fruitflyfruit', {
    chains: ['fire', 'sinking'],
    prefabFiles: ['prefabs/fruitfly.lua', 'prefabs/ash.lua'],
    animations: { fruitflyfruit: ['fruitflyfruit.zip'], fruitfly: ['fruitfly.zip'], ashes: ['ash.zip'] },
    extraModules: ['components/lootdropper'],
    // Its fruit fly is dead, which is when it can burn.
    prepare: [{ load: ['subject', { deadchild: true }] }],
  }),
  scenarios: [
    { name: 'client', prefab: 'fruitflyfruit', master: false, seed: 42 },
    master('master', {
      steps: [
        { field: ['inspectable', 'getstatus', 'self'] },
        { save: {} },
        loseChild,
        { field: ['inspectable', 'getstatus', 'self'] },
        { save: {} },
        // A dead fruit stays dead: OnLoseChild returns at once.
        loseChild,
      ],
    }),
    // Held in an inventory: OnLoseChild takes the fruit from its owner and gives it back, quietly, to refresh the tile.
    // A second seed for MakeSmallPropagator's draw.
    master('master-held', {
      seed: 43,
      queries: { inventoryitem: { IsHeld: true } },
      steps: [{ set: ['inventoryitem', 'owner', 'catcher'] }, loseChild],
    }),
    master('master-load', {
      steps: [
        { call: ['OnPreLoad', {}] },
        { call: ['OnPreLoad'] },
        { save: {} },
        { call: ['OnPreLoad', { deadchild: true }] },
        { save: {} },
      ],
    }),
    // OnInit without a friendlyfruitfly: SpawnFriendlyFruitFly places one 35 units away (FindWalkableOffset answers nil,
    // so at the fruit) facing the fruit, and the fruit leads it.
    master('master-init-spawn', {
      taskHandles: true,
      spawnStubs: ['friendlyfruitfly'],
      spawnStubPhysics: true,
      spawnStubMethods: ['FacePoint'],
      spawnComponents: flyComponents,
      steps: [{ taskAt: 0 }],
    }),
    // OnInit with a friendlyfruitfly in the world: TheSim:FindFirstEntityWithTag finds it and the fruit leads it.
    master('master-init-rebind', {
      taskHandles: true,
      worldTags: ['friendlyfruitfly'],
      worldTagComponents: flyComponents,
      steps: [{ taskAt: 0 }],
    }),
    // A dead fruit's OnInit binds nothing.
    master('master-init-dead', {
      taskHandles: true,
      steps: [{ call: ['OnPreLoad', { deadchild: true }] }, { taskAt: 0 }],
    }),
    // MakeInventoryFloatable(inst, "med", nil, 0.7) on water.
    master('master-ocean', { seed: 44, floating: true }),
  ],
  typeImports: [
    [instance, '../fruitflyfruit'],
    [fly, '../friendlyfruitfly'],
    ['EntityPersistData', '../saveRecord'],
  ],
};

const DEAD = ['perishable', 'fuel', 'burnable', 'propagator'];

function config(snapshot) {
  const recordings = Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));
  const { client, master: alive, 'master-held': held, 'master-load': load, 'master-ocean': ocean } = recordings;
  const spawn = recordings['master-init-spawn'];
  const rebind = recordings['master-init-rebind'];
  const dead = recordings['master-init-dead'];

  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop = false] = args(client, 'AnimState', 'PlayAnimation');
  const archives = animAssets(client);
  if (archives.length !== 1 || archives[0] !== `anim/${build}.zip` || bank !== build || facings(client) !== 1) {
    throw new Error('Unsupported fruitflyfruit art layout');
  }
  const [deadImage] = client.assets.filter(asset => asset.type === 'INV_IMAGE').map(asset => asset.path);

  // OnLoseChild: once, whatever the order of a second loss.
  const addedOf = recording => firstArgs(ops(recording, 'inst', 'AddComponent'));
  const lost = addedOf(alive).filter(name => DEAD.includes(name));
  if (JSON.stringify(lost) !== JSON.stringify(DEAD)) {
    throw new Error(`Expected OnLoseChild to add ${DEAD} once, found ${lost}`);
  }
  const plays = ops(alive, 'AnimState', 'PlayAnimation').map(op => op.args);
  const [deadClip, deadLoop = false] = plays[1] ?? [];
  const [image] = args(alive, 'components.inventoryitem', 'ChangeImageName');
  if (plays.length !== 2 || image !== deadImage) {
    throw new Error('Expected OnLoseChild to play one clip and show the dead inventory image');
  }
  const removed = firstArgs(ops(alive, 'inst', 'RemoveTag'));
  const added = firstArgs(ops(alive, 'inst', 'AddTag')).slice(tags(client, snapshot.file).length);
  const returns = (recording, target, name) =>
    recording.operations
      .filter(op => op.kind === 'return' && op.target === target && op.name === name)
      .map(op => op.args[0]);
  const status = returns(alive, 'components.inspectable', 'getstatus').map(value => value?.kind ?? value);
  const saves = recording => returns(recording, 'inst', 'OnSave');
  if (
    JSON.stringify(removed) !== '["fruitflyfruit"]' ||
    JSON.stringify(added) !== '["show_spoilage"]' ||
    JSON.stringify(status) !== '["nil","DEAD"]' ||
    JSON.stringify(saves(alive)) !== '[{},{"deadchild":true}]' ||
    JSON.stringify(saves(load)) !== '[{},{"deadchild":true}]'
  ) {
    throw new Error(
      `Unexpected fruitflyfruit death, status or save records ${JSON.stringify({ removed, added, status, alive: saves(alive), load: saves(load) })}`,
    );
  }

  // Held: RemoveFromOwner(true), then the owner's inventory takes it back with ignoresound set around GiveItem.
  const owner = held.operations.filter(op => op.target === 'components.inventory').map(op => `${op.kind} ${op.name}`);
  if (
    JSON.stringify(args(held, 'components.inventoryitem', 'RemoveFromOwner')) !== '[true]' ||
    JSON.stringify(owner) !== '["write ignoresound","call GiveItem","write ignoresound"]'
  ) {
    throw new Error(`Unexpected held refresh ${JSON.stringify(owner)}`);
  }

  // OnInit (DoTaskInTime 0): the found or spawned fly gets the fruit as its leader; a dead fruit binds nothing.
  const [delay] = args(alive, 'inst', 'DoTaskInTime');
  const leads = recording =>
    ops(recording, 'components.follower', 'SetLeader', { entity: null }).map(
      op => op.args[0]?.entity === recording.entity,
    );
  const walkable = ops(spawn, 'global', 'FindWalkableOffset', { entity: 0 });
  const spawned = ops(spawn, 'global', 'SpawnPrefab', { entity: 0 }).map(op => op.args[0]);
  if (
    delay !== 0 ||
    JSON.stringify(leads(spawn)) !== '[true]' ||
    JSON.stringify(leads(rebind)) !== '[true]' ||
    leads(dead).length ||
    ops(rebind, 'global', 'SpawnPrefab', { entity: 0 }).length ||
    JSON.stringify(spawned) !== '["friendlyfruitfly"]' ||
    walkable.length !== 1
  ) {
    throw new Error('Unexpected fruitflyfruit OnInit records');
  }
  const [, angle, spawnDistance, spawnAttempts, checkWalls] = walkable[0].args;
  if (!(angle >= 0 && angle < 2 * Math.PI) || spawnDistance !== 35 || spawnAttempts !== 12 || checkWalls !== true) {
    throw new Error('Unexpected SpawnFriendlyFruitFly offset arguments');
  }

  const [fire, offset] = args(alive, 'components.burnable', 'AddBurnFX');
  return {
    prefab: snapshot.prefab,
    archive: archiveName(archives[0]),
    bank,
    build,
    initialClip,
    loop,
    facings: 1,
    ...snapshotClips(snapshot, archives[0], bank, 1),
    tags: tags(client, snapshot.file),
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      friction: args(client, 'Physics', 'SetFriction')[0],
      damping: args(client, 'Physics', 'SetDamping')[0],
      restitution: args(client, 'Physics', 'SetRestitution')[0],
      radius: args(client, 'Physics', 'SetSphere')[0],
    },
    floater: {
      size: args(client, 'components.floater', 'SetSize')[0],
      scale: args(client, 'components.floater', 'SetScale')[0],
      floatParams: args(ocean, 'AnimState', 'SetFloatParams'),
      effects: floatingEffects(ocean),
    },
    haunt: launchHaunt(alive),
    init: { delay, spawn: { distance: spawnDistance, attempts: spawnAttempts, checkWalls } },
    // OnLoseChild (fruitfly.lua 471-504).
    dead: {
      clip: deadClip,
      loop: deadLoop,
      image: deadImage,
      tag: added[0],
      perishTime: args(alive, 'components.perishable', 'SetPerishTime')[0],
      fuel: written(alive, 'components.fuel', 'fuelvalue'),
      burnable: {
        prefab: fire,
        offset,
        fxLevel: args(alive, 'components.burnable', 'SetFXLevel')[0],
        burnTime: args(alive, 'components.burnable', 'SetBurnTime')[0],
      },
      propagator: propagator([alive, held], 'small'),
      status: 'DEAD',
    },
    tuning: alive.tuning,
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [
      ...persistRegistrations(instance, ['OnPreLoad', 'OnSave']),
      // leader.lua RemoveFollower: self.onremovefollower(self.inst, follower).
      {
        target: 'components.leader',
        name: 'onremovefollower',
        kind: 'write',
        parameters: [instance, fly],
        returnType: 'void',
      },
      {
        target: 'components.inspectable',
        name: 'getstatus',
        kind: 'write',
        parameters: [instance],
        returnType: "'DEAD' | undefined",
      },
    ],
    localContracts: {
      SpawnFriendlyFruitFly: { parameters: [instance], returnType: `${fly} | undefined` },
      fruitfn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab: 'fruitflyfruit', profile, config, signatures };
