import {
  animAssets,
  archiveName,
  args,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  tags as prefabTags,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'TentaclePillarInstance';

/**
 * prefabs/tentacle_pillar.lua fn. The file's atrium set piece (tentacle_pillar_atrium) requires map/object_layout at the
 * top level to build its layout; the recording stubs that module, since only tentacle_pillar's fn is recorded. One client
 * scenario records the pristine constructor and one MasterSim the components. The fn has no randomness, so one seed each.
 */
const profile = {
  file: 'prefabs/tentacle_pillar.lua',
  scenes: standardScenes('tentacle_pillar', {
    // Whose camera it shakes.
    attackerUserid: 'KU_attacker',
    chains: ['combat'],
    prefabFiles: [
      'prefabs/tentacle_arm.lua',
      'prefabs/tentacle_pillar.lua',
      'prefabs/tentacle_pillar_hole.lua',
      'prefabs/globalmapicon.lua',
      'prefabs/tentaclespike.lua',
      'prefabs/tentaclespots.lua',
      'prefabs/turfs.lua',
      'prefabs/inv_rocks.lua',
    ],
    animations: {
      tentacle_arm: ['tentacle_arm.zip'],
      tentaclepillar: ['tentacle_pillar.zip'],
      spike: ['tentacle_spike.zip'],
      tentaclespots: ['tentaclespots.zip'],
      turf: ['turf.zip'],
      rocks: ['rocks.zip'],
    },
    extraModules: ['components/lootdropper'],
  }),
  stubs: {
    // LayoutForDefinition("TentaclePillarToAtrium") at the file's top level; only tentacle_pillar's fn is recorded.
    'map/object_layout':
      'return { LayoutForDefinition = function() return nil end, ConvertLayoutToEntitylist = function() return {} end }',
  },
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    { name: 'master', master: true, seed: 42 },
  ],
  typeImports: [
    [instance, '../tentacle_pillar'],
    ['EntityPersistData', '../saveRecord'],
    ['Haunter', '../../../componets/src/hauntable'],
    ['CombatActor', '../../../componets/src/combat'],
  ],
};

function config(snapshot) {
  const [client, master] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const [animation] = animAssets(client);
  // One archive holds the tentaclepillar bank and the tentacle_pillar build: its name matches the build, not the bank.
  if (
    animation !== `anim/${build}.zip` ||
    loop !== true ||
    ops(client, 'Transform', 'SetFourFaced').length ||
    ops(client, 'Transform', 'SetEightFaced').length
  ) {
    throw new Error('Unsupported tentacle_pillar art layout');
  }
  const tags = prefabTags(client, snapshot.file);
  // MakeObstaclePhysics(inst, 2, 24) adds the `blocker` tag and the capsule; the prefab's own tags exclude it.
  if (tags.some(tag => tag === 'blocker')) {
    throw new Error('Expected the blocker tag from MakeObstaclePhysics, not the prefab');
  }
  const [radius, height] = args(client, 'Physics', 'SetCapsule');
  const [icon] = args(client, 'MiniMapEntity', 'SetIcon');
  const [maxHealth] = args(master, 'components.health', 'SetMaxHealth');
  const [near, far] = args(master, 'components.playerprox', 'SetDist');
  const [lootTable] = args(master, 'components.lootdropper', 'SetChanceLootTable');
  const [sharedTable, sharedEntries] = args(master, 'global', 'SetSharedLootTable', { entity: 0 });
  if (lootTable !== sharedTable) {
    throw new Error('Expected the lootdropper to use the file shared loot table');
  }
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip,
    facings: 1,
    ...snapshotClips(snapshot, animation, bank, 1),
    tags,
    physics: { radius, height },
    minimapIcon: icon,
    health: { maxHealth },
    playerprox: { near, far },
    loot: { table: lootTable, entries: sharedEntries },
  };
}

function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {
      CustomOnHaunt: { parameters: [instance, 'Haunter'], returnType: 'boolean' },
      DoRetract: { parameters: [instance, 'boolean | undefined'], returnType: 'void' },
      OnEmergeOver: { parameters: [instance], returnType: 'void' },
    },
    registrations: [
      {
        target: 'components.combat',
        name: 'SetOnHit',
        kind: 'call',
        parameters: [instance, 'CombatActor', 'number'],
        returnType: 'void',
      },
      {
        target: 'components.playerprox',
        name: 'SetOnPlayerFar',
        kind: 'call',
        parameters: [instance],
        returnType: 'void',
      },
      { target: 'inst', name: 'OnEmerge', kind: 'write', parameters: [instance], returnType: 'void' },
      { target: 'inst', name: 'Overtake', kind: 'write', parameters: [instance], returnType: 'unknown' },
      { target: 'inst', name: 'OnEntitySleep', kind: 'write', parameters: [instance], returnType: 'void' },
      { target: 'inst', name: 'OnEntityWake', kind: 'write', parameters: [instance], returnType: 'void' },
      ...persistRegistrations(instance, ['OnSave', 'OnPreLoad']),
      { target: 'inst', name: 'OnLoadPostPass', kind: 'write', parameters: [instance], returnType: 'void' },
    ],
  });
}

export default { prefab: 'tentacle_pillar', profile, config, signatures };
