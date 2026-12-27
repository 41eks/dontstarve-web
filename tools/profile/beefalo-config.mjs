import { clipCatalog } from './clip-scan.mjs';
import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  firstArgs,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'BeefaloInstance';
const wild = {
  domesticatable: { IsDomesticated: false, GetDomestication: 0 },
  rideable: { IsBeingRidden: false, GetRider: 'nil' },
  herdmember: { GetHerd: 'nil' },
  follower: { GetLeader: 'nil' },
  skinner_beefalo: { GetClothing: 'nil' },
  hunger: { GetPercent: 0, IsPaused: false },
  health: { IsDead: false },
};
const status = { returns: ['inspectable', 'getstatus'] };
const run = (component, setter, ...rest) => ({ run: [component, setter, 'self', ...rest] });
const call = (...rest) => ({ call: rest });
const master = (name, steps, options = {}) => ({
  name,
  master: true,
  seed: 42,
  stategraph: true,
  componentFields: { domesticatable: { tendencies: {} } },
  queries: wild,
  steps,
  ...options,
});

/** beef_bell.lua's bell as the beefalo's callbacks reach it: its leader component and the player who holds it. */
const BELL = 'entity:bell:leader,inventoryitem';
const HOLDER = 'entity:player';
const holdBell = {
  fixture:
    `local inst, argument = ... local bell = argument('${BELL}') ` +
    `bell.components.inventoryitem.GetGrandOwner = function() return argument('${HOLDER}') end ` +
    "bell.components.leader.AddFollower = function(_, follower) bell:PushEvent('AddFollower', { follower = follower }) end",
};
/** follower.leader, which GetBeefBellOwner and GetStatus read without GetLeader. */
const bonded = {
  fixture: `local inst, argument = ... inst.components.follower.leader = argument('${BELL}')`,
};
const bellMethods = {
  instanceMethods: ['PushEvent'],
  componentMethods: { writeable: ['BeginWriting', 'SetText'] },
};
/** SpawnPrefab of the fx.lua effect OnDespawnRequest leaves behind. */
const despawnFx = {
  fixture:
    "local inst = ... SpawnPrefab = function(prefab) inst:PushEvent('SpawnPrefab', { prefab = prefab }) " +
    'return { Transform = { SetPosition = function() end } } end',
};
const shave = shaver => ({ field: ['beard', 'canshavetest', 'self', shaver] });
const bondedQueries = near => ({ ...wild, follower: { GetLeader: true, IsNearLeader: near } });
const sleepTests = [{ field: ['sleeper', 'sleeptestfn', 'self'] }, { field: ['sleeper', 'waketestfn', 'self'] }];

const profile = {
  file: 'prefabs/beefalo.lua',
  requires: ['util', 'worldtiledefs'],
  stubs: {
    'brains/beefalobrain': 'return {}',
    beefalo_globals:
      'net_string = function() return {} end DefaultSleepTest = function() return true end DefaultWakeTest = function() return false end TheWorld.components = {}',
  },
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    // The last one-shot task is DoTaskInTime(0, OnInit), which finds a wild beefalo.
    master('master', [{ task: true }, status, { save: true }, call('OnLoad', {}), call('OnLoadPostPass')], {
      tuning: [
        'BEEFALO_HEALTH',
        'BEEFALO_HEALTH_REGEN',
        'BEEFALO_HEALTH_REGEN_PERIOD',
        'BEEFALO_BEARD_BITS',
        'BEEFALO_HAIR_GROWTH_DAYS',
        'BEEFALO_WALK_SPEED',
        'SANITYAURA_TINY',
      ],
    }),
    master(
      'master-shaved',
      [
        { field: ['beard', 'canshavetest', 'self'] },
        { field: ['beard', 'onreset', 'self'] },
        run('beard', 'AddCallback0'),
        { set: ['beard', 'bits', 0] },
        run('beard', 'AddCallback3'),
        status,
        call('OnLoadPostPass'),
      ],
      { seed: 43 },
    ),
    master(
      'master-asleep',
      [
        { field: ['beard', 'canshavetest', 'self'] },
        { field: ['beard', 'onreset', 'self'] },
        { field: ['sleeper', 'sleeptestfn', 'self'] },
        { field: ['sleeper', 'waketestfn', 'self'] },
        run('periodicspawner', 'SetSpawnTestFn'),
      ],
      { asleep: true },
    ),
    master(
      'master-dead',
      [
        { field: ['beard', 'canshavetest', 'self'] },
        status,
        run('periodicspawner', 'SetSpawnTestFn'),
        { event: ['death', { cause: 'fire' }] },
      ],
      { queries: { ...wild, health: { IsDead: true } } },
    ),
    master('master-mood', [{ event: ['entermood'] }, { event: ['leavemood'] }]),
    master(
      'master-fed',
      [
        run('eater', 'SetOnEatFn'),
        run('hunger', 'SetOverrideStarveFn', 1),
        run('domesticatable', 'SetDomesticationTrigger'),
        { event: ['hungerdelta', { oldpercent: 0.6, delta: -1 }] },
        { event: ['obediencedelta', { old: 0, new: 1 }] },
        { event: ['domesticationdelta'] },
      ],
      { componentFields: { domesticatable: { tendencies: { ORNERY: 1 } } } },
    ),
    master('master-pudgy', [call('OnLoad', { tendency: 'PUDGY' }), { task: true }, status, { save: true }], {
      queries: { ...wild, domesticatable: { IsDomesticated: true, GetDomestication: 1 } },
    }),
    master('stategraph', [], {
      declarations: true,
      queries: {
        ...wild,
        rideable: { ...wild.rideable, IsSaddled: false },
        drownable: { GetFallingReason: 'nil' },
      },
      replay: {
        stategraphOnly: true,
        random: 0.1,
        steps: [
          { advance: 80 },
          { goToState: 'walk_start' },
          { animationDone: 'animover' },
          { advance: 43 },
          { goToState: 'walk_stop' },
          { animationDone: 'animqueueover' },
          { advance: 1 },
          { event: 'gotosleep' },
          { advance: 1 },
          { animationDone: 'animover' },
          { advance: 47 },
          { event: 'onwakeup' },
          { advance: 1 },
          { animationDone: 'animover' },
          { advance: 1 },
          { goToState: 'alert' },
        ],
      },
    }),
    // beef_bell.lua: a wild beefalo takes the bell, stays bonded until it stops following, and refuses a second bell.
    master(
      'master-bell',
      [
        holdBell,
        { call: ['SetBeefBellOwner', BELL, HOLDER], capture: true },
        bonded,
        { call: ['GetBeefBellOwner'], capture: true },
        status,
        { event: ['stopfollowing', {}] },
      ],
      bellMethods,
    ),
    master('master-bell-used', [{ call: ['SetBeefBellOwner', BELL, HOLDER], capture: true }], {
      ...bellMethods,
      queries: bondedQueries(true),
    }),
    // Asleep: only the bell's holder shaves it. It wakes up to follow a leader that is far away.
    master('master-bell-far', [holdBell, bonded, shave(HOLDER), shave('entity:stranger'), ...sleepTests], {
      asleep: true,
      queries: bondedQueries(false),
    }),
    master('master-bell-near', sleepTests, { queries: bondedQueries(true) }),
    // despawn: the beefalo that leaves with its player keeps its bond.
    master(
      'master-bell-despawn',
      [holdBell, bonded, despawnFx, { event: ['despawn'] }, { event: ['stopfollowing', {}] }],
      bellMethods,
    ),
  ],
  replayAnimationSeconds: () =>
    clipSeconds(new Map([['walk_loop', bankClips('anim/beefalo_basic.zip', 'beefalo').get('walk_loop')]]), 'beefalo'),
  clipDomains: () => ({}),
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    [instance, '../beefalo'],
  ],
};

/** The bank's clips over the prefab's ANIM archives that hold any; the first archive wins, as the sprites merge them. */
function mergedClips(archives, bank) {
  const clips = new Map();
  const sources = {};
  for (const archive of archives) {
    for (const [name, clip] of bankClips(archive, bank)) {
      if (clips.has(name)) {
        continue;
      }
      clips.set(name, clip);
      (sources[archiveName(archive)] ??= []).push(name);
    }
  }
  return { clips, archives: Object.keys(sources) };
}

/** The ANIM assets without an anim.bin: builds only. */
const BUILDS = /_build\.zip$|_domesticated\.zip$|_personality_|colour_swaps|poop_cloud|beefalo_fx/;

function config(snapshot) {
  const [client, master, shaved, , , , , pudgy] = snapshot.recordings;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop] = args(client, 'AnimState', 'PlayAnimation');
  const { clips: banked, archives } = mergedClips(
    animAssets(client).filter(path => !BUILDS.test(path)),
    bank,
  );
  if (loop !== true || facings(client) !== 6) {
    throw new Error('Unsupported beefalo art layout');
  }
  const shavedBuilds = new Set(firstArgs(ops(shaved, 'AnimState', 'SetBuild')).filter(name => name !== build));
  if (shavedBuilds.size !== 1) {
    throw new Error(`Unexpected beefalo builds ${[...shavedBuilds]}`);
  }
  const aura = written(pudgy, 'components.sanityaura', 'aura');
  if (master.operations.some(op => op.target === 'components.sanityaura') || aura !== master.tuning.SANITYAURA_TINY) {
    throw new Error('Expected the sanity aura on a domesticated pudgy beefalo only');
  }
  const spawner = name => args(master, 'components.periodicspawner', name);
  const [mass] = args(client, 'Physics', 'SetMass');
  const [radius] = args(client, 'Physics', 'SetCapsule');
  const { tuning } = master;
  // beefalo_carry, the file's other prefab, is SetNoFaced.
  const plays = snapshot.clipPlays.filter(play => play.within !== 'beefalo_carry');
  return {
    prefab: snapshot.prefab,
    archives,
    bank,
    build: `${build}.zip`,
    shavedBuild: `${[...shavedBuilds][0]}.zip`,
    facings: 6,
    initialClip,
    ...clipCatalog({ plays, bankClips: banked, facings: 6 }),
    hiddenLayers: firstArgs(ops(client, 'AnimState', 'Hide')),
    overrideBuilds: firstArgs(ops(client, 'AnimState', 'AddOverrideBuild')),
    tags: tags(client),
    physics: { mass, radius },
    shadow: args(client, 'DynamicShadow', 'SetSize'),
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    initialState: snapshot.declarations.stategraphs[0].graphs[0].initialState,
    sounds: written(client, 'inst', 'sounds'),
    beard: {
      bits: written(master, 'components.beard', 'bits'),
      daysgrowth: written(master, 'components.beard', 'daysgrowth'),
      growthDays: tuning.BEEFALO_HAIR_GROWTH_DAYS,
      prize: written(master, 'components.beard', 'prize'),
    },
    health: {
      max: tuning.BEEFALO_HEALTH,
      regen: tuning.BEEFALO_HEALTH_REGEN,
      period: tuning.BEEFALO_HEALTH_REGEN_PERIOD,
    },
    follower: {
      maxfollowtime: written(master, 'components.follower', 'maxfollowtime'),
      canaccepttarget: written(master, 'components.follower', 'canaccepttarget'),
    },
    periodicspawner: {
      prefab: spawner('SetPrefab')[0],
      randomTimes: spawner('SetRandomTimes'),
      density: spawner('SetDensityInRange'),
      minimumSpacing: spawner('SetMinimumSpacing')[0],
    },
    walkspeed: written(master, 'components.locomotor', 'walkspeed'),
    runspeed: ops(master, 'components.locomotor', 'runspeed', { kind: 'write' })[0].args[0],
    sleepResistance: args(master, 'components.sleeper', 'SetResistance')[0],
    propagator: propagator([master, shaved], 'large'),
    pudgySanityAura: aura,
  };
}

const callback = { parameters: [instance], returnType: 'void' };
function signatures(snapshot) {
  const write = (component, name, parameters, returnType = 'void') => ({
    target: `components.${component}`,
    name,
    kind: 'write',
    parameters,
    returnType,
  });
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    localContracts: {},
    registrations: [
      write('beard', 'onreset', [instance]),
      write('beard', 'canshavetest', [instance, 'unknown'], '{ ok: true } | { ok: false; reason?: string }'),
      { target: 'components.beard', name: 'AddCallback', kind: 'call', ...callback },
      write('inspectable', 'getstatus', [instance, 'unknown'], 'string | undefined'),
      write('sleeper', 'sleeptestfn', [instance], 'boolean'),
      write('sleeper', 'waketestfn', [instance], 'boolean'),
      {
        target: 'components.periodicspawner',
        name: 'SetSpawnTestFn',
        kind: 'call',
        parameters: [instance],
        returnType: 'boolean',
      },
      ...persistRegistrations(instance),
      { target: 'inst', name: 'OnLoadPostPass', kind: 'write', ...callback },
    ],
  });
}

export default { prefab: 'beefalo', profile, config, signatures };
