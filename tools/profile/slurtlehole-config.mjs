import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  ops,
  persistRegistrations,
  prefabContract,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'SlurtleholeInstance';
const call = (...values) => ({ call: values });
const run = (component, method, ...values) => ({ run: [component, method, 'self', ...values] });
const event = (name, data) => ({ event: [name, ...(data === undefined ? [] : [data])] });
const tuning = [
  'SLURTLEHOLE_REGEN_PERIOD',
  'SLURTLEHOLE_SPAWN_PERIOD',
  'SLURTLEHOLE_CHILDREN',
  'SLURTLEHOLE_ENABLED',
  'SLURTLEHOLE_RARECHILD_CHANCE',
  'HAUNT_COOLDOWN_MEDIUM',
  'HAUNT_MEDLARGE',
];

/**
 * prefabs/slurtlehole.lua fn. The client stops at SetPristine; MasterSim adds the child spawner, health, combat, loot,
 * burnable, explosive and hauntable components. Two seeds expose the random maximum child count, and the callback
 * scenarios run the mound's hit, wake/sleep, quake, ignition, death and explosion paths.
 */
const profile = {
  file: 'prefabs/slurtlehole.lua',
  scenes: standardScenes('slurtlehole', {
    chains: ['combat', 'ignite', 'sinking'],
    // MakeLargeBurnable burns for 30 s.
    burnFor: 960,
    prefabFiles: [
      'prefabs/slurtlehole.lua',
      'prefabs/slurtle.lua',
      'prefabs/slurtleslime.lua',
      'prefabs/slurtle_shellpieces.lua',
      'prefabs/hats.lua',
      'prefabs/armor_snurtleshell.lua',
      'prefabs/explode_small.lua',
      'prefabs/meats.lua',
      'prefabs/fx.lua',
    ],
    animations: {
      slurtle_mound: ['slurtle_mound.zip'],
      slurtle: ['slurtle.zip'],
      slurtle_slime: ['slurtle_slime.zip'],
      slurtle_shellpieces: ['slurtle_shellpieces.zip'],
      explode: ['explode.zip'],
    },
    extraModules: [
      'components/lootdropper',
      'behaviours/standstill',
      'behaviours/runaway',
      'behaviours/doaction',
      'behaviours/useshield',
      'behaviours/wander',
      'behaviours/chaseandattack',
    ],
  }),
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    {
      name: 'master',
      master: true,
      seed: 42,
      tuning,
      steps: [
        call('OnEntityWake'),
        call('OnEntitySleep'),
        event('endquake'),
        { taskAt: 15 },
        run('burnable', 'SetOnIgniteFn'),
        run('burnable', 'SetOnExtinguishFn'),
        run('combat', 'SetOnHit', 'item:attacker:', 10),
      ],
    },
    {
      name: 'master-seed-43',
      master: true,
      seed: 43,
      tuning,
      steps: [
        call('OnPreLoad', {
          childspawner: {
            timetonextspawn: 99,
            timetonextregen: 5,
            spawning: true,
            regening: false,
          },
          worldsettingstimer: { timers: {} },
        }),
        run('combat', 'SetOnHit', 'item:attacker:', 10),
      ],
    },
    {
      name: 'master-death',
      master: true,
      seed: 44,
      tuning,
      steps: [event('death'), event('endquake'), { taskAt: 0.66 }, run('combat', 'SetOnHit', 'item:attacker:', 10)],
      queries: { health: { IsDead: true } },
      spawnStubs: ['explode_small_slurtlehole'],
    },
    {
      name: 'master-explode',
      master: true,
      seed: 45,
      tuning,
      spawnStubs: ['explode_small_slurtlehole'],
      steps: [run('explosive', 'SetOnExplodeFn')],
    },
    {
      name: 'master-disabled',
      master: true,
      seed: 46,
      tuningOverrides: {
        SLURTLEHOLE_CHILDREN: { min: 0, max: 0 },
        SLURTLEHOLE_ENABLED: false,
      },
    },
  ],
  typeImports: [
    [instance, '../slurtlehole'],
    ['EntityPersistData', '../saveRecord'],
    ['PrefabInstance', '../prefabInstance'],
  ],
};

function config(snapshot) {
  const [client, master, otherSeed, death, explode] = snapshot.recordings;
  const [animation] = animAssets(client);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const [radius, height] = args(client, 'Physics', 'SetCapsule');
  const clipFacings = facings(client);
  const catalog = snapshotClips(snapshot, animation, bank, clipFacings);
  if (loop !== true || animation !== `anim/${bank}.zip` || bank !== build) {
    throw new Error('Unsupported slurtlehole art layout or initial animation');
  }
  if (Object.keys(catalog.clipsNotInBank).length || catalog.dynamicClips.length) {
    throw new Error('Expected every slurtlehole clip in its bank');
  }
  const read = (target, name) => args(master, target, name)[0];
  const value = (target, name) => written(master, target, name);
  const child = 'components.childspawner';
  const [rareChild, rareChance] = args(master, child, 'SetRareChild');
  const maxChildren = [master, otherSeed].map(recording => args(recording, child, 'SetMaxChildren')[0]);
  const { min: minChildren, max: maxAllowed } = master.tuning.SLURTLEHOLE_CHILDREN;
  if (
    maxChildren.some(count => !Number.isInteger(count) || count < minChildren || count > maxAllowed) ||
    maxChildren[0] === maxChildren[1] ||
    rareChance !== master.tuning.SLURTLEHOLE_RARECHILD_CHANCE
  ) {
    throw new Error('Unexpected slurtlehole child spawner draws');
  }
  const timers = Object.fromEntries(
    ops(master, 'components.worldsettingstimer', 'AddTimer').map(({ args: [name, duration, enabled] }) => [
      name,
      { duration, enabled },
    ]),
  );
  const sounds = Object.fromEntries(
    [...ops(master, 'SoundEmitter', 'PlaySound'), ...ops(death, 'SoundEmitter', 'PlaySound')].map(
      ({ args: [event, handle] }) => [event.split('/').at(-1), { event, ...(handle ? { handle } : {}) }],
    ),
  );
  const [lootTable] = args(master, 'components.lootdropper', 'SetChanceLootTable');
  const [fxPrefab, fxOffset] = args(master, 'components.burnable', 'AddBurnFX');
  const explosive = ['explosivedamage', 'buildingdamage', 'lightonexplode'].map(name =>
    value('components.explosive', name),
  );
  return {
    prefab: snapshot.prefab,
    archive: archiveName(animation),
    bank,
    build,
    initialClip,
    loop,
    facings: clipFacings,
    ...catalog,
    physics: { radius, height },
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    tags: tags(client),
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: read('components.health', 'SetMaxHealth'),
    childSpawner: {
      child: value(child, 'childname'),
      rareChild,
      rareChance,
      maxChildren: maxChildren[0],
      spawnPeriod: read(child, 'SetSpawnPeriod'),
      regenPeriod: read(child, 'SetRegenPeriod'),
    },
    timers,
    tuning: master.tuning,
    loot: { chanceLootTable: lootTable },
    burnable: {
      time: read('components.burnable', 'SetBurnTime'),
      level: read('components.burnable', 'SetFXLevel'),
      fxPrefab,
      fxOffset: [fxOffset.x, fxOffset.y, fxOffset.z],
    },
    explosive: {
      explosivedamage: explosive[0],
      buildingdamage: explosive[1],
      lightonexplode: explosive[2],
    },
    hauntable: { cooldown: value('components.hauntable', 'cooldown') },
    sounds,
    explodeSound: args(explode, 'global', 'SpawnPrefab', { entity: 0 })[0],
  };
}

function signatures(snapshot) {
  const voidCallback = { parameters: [instance], returnType: 'void' };
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance, [['DoTaskInTime', voidCallback]]),
    localContracts: {
      OnEntityWake: voidCallback,
      OnEntitySleep: voidCallback,
      OnHit: { parameters: [instance, 'PrefabInstance | undefined', 'number'], returnType: 'void' },
      OnDoKilled: voidCallback,
      OnKilled: voidCallback,
      OnPostEndQuake: voidCallback,
      OnIgniteFn: voidCallback,
      OnExtinguishFn: voidCallback,
      OnExplodeFn: voidCallback,
      OnPreLoad: { parameters: [instance, 'EntityPersistData'], returnType: 'void' },
      fn: { parameters: [], returnType: instance },
    },
    registrations: [
      ...persistRegistrations(instance, ['OnPreLoad']),
      ...['OnEntityWake', 'OnEntitySleep'].map(name => ({ target: 'inst', name, kind: 'write', ...voidCallback })),
      {
        target: 'components.combat',
        name: 'SetOnHit',
        kind: 'call',
        parameters: [instance, 'PrefabInstance | undefined', 'number'],
        returnType: 'void',
      },
      { target: 'components.burnable', name: 'SetOnIgniteFn', kind: 'call', ...voidCallback },
      { target: 'components.burnable', name: 'SetOnExtinguishFn', kind: 'call', ...voidCallback },
      { target: 'components.explosive', name: 'SetOnExplodeFn', kind: 'call', ...voidCallback },
    ],
  });
}

export default { prefab: 'slurtlehole', profile, config, signatures };
