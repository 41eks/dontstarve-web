import { beefaloScenes } from './beefalo-scenes.mjs';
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
  uiStrings: true, // componentutil.lua reads UI labels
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

/** The clips of the adult's bank, over the archives that hold any. */
const CLIP_ARCHIVES = ['beefalo_basic', 'beefalo_actions', 'beefalo_actions_domestic', 'beefalo_actions_quirky'].map(
  name => `anim/${name}.zip`,
);
/** The clips whose length SGBeefalo asks for, to time the loop. */
const LOOPS = ['walk_loop', 'run_loop', 'run2_loop'];
const player = {
  id: 'player',
  position: [3, 0, 0],
  tags: ['_combat', '_health', 'character', 'player'],
  health: { dead: false },
};
/** herdmember:GetHerd() answers a herd in the mating season, `near` the beefalo or not. */
const moody = near => ({
  fixture:
    'local inst, _, answer = ... ' +
    // Its method is behind a metatable, so that a record of what the prefab returns holds no function of this chunk.
    'local mood = setmetatable({}, { __index = { IsInMood = function() return true end } }) ' +
    'local herd = { components = { mood = mood } } ' +
    'answer(inst.components.herdmember, { GetHerd = function() return herd end }) ' +
    `answer(inst, { IsNear = function() return ${near} end })`,
});
/** A replay of the fight of a wild beefalo: SGBeefalo, its brain and combat.lua's queries, on open ground. */
const fight = (name, { setup = [], queries, spawn = [], entities = [player], instanceMethods, ...options }) =>
  master(name, setup, {
    ...(instanceMethods && { instanceMethods }),
    sourceComponents: ['knownlocations'],
    queries: {
      ...wild,
      rideable: { ...wild.rideable, IsSaddled: false },
      freezable: { IsFrozen: false, IsThawing: false },
      sleeper: { IsAsleep: false, IsInDeepSleep: false },
      drownable: { GetFallingReason: 'nil' },
      writeable: { IsBeingWritten: false },
      ...queries,
    },
    // Nobody else to face: FaceEntity is the brain's own, below the fight.
    players: [],
    spawnStubs: ['electrocute_fx', ...spawn],
    animationFrames: Object.fromEntries(
      [...mergedClips(CLIP_ARCHIVES, 'beefalo').clips].map(([clip, { entries }]) => [clip, entries[0].frames]),
    ),
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      hitRange: 3,
      locomotorUpdates: true,
      random: 0.5,
      startTick: 300,
      requires: ['componentutil', 'physics', 'mathutil', 'components/combat_replica'],
      entities,
      ...options,
    },
  });
const attackedBy = () => ({ event: 'attacked', data: { attacker: 'player', damage: 34 }, dataTargets: ['attacker'] });
const doattack = { event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] };

const profile = {
  file: 'prefabs/beefalo.lua',
  scenes: beefaloScenes,
  brainConstants: { 'brains/beefalobrain.lua': ['MAX_CHASE_TIME'] },
  requires: [
    'class',
    'componentutil',
    'brain',
    'behaviourtree',
    'util',
    'simutil',
    'worldtiledefs',
    'behaviours/follow',
    'behaviours/faceentity',
    'behaviours/standstill',
    'behaviours/doaction',
    'behaviours/attackwall',
    'behaviours/chaseandattack',
  ],
  stubs: {
    beefalo_globals:
      'net_string = function() return {} end DefaultSleepTest = function() return true end DefaultWakeTest = function() return false end TheWorld.components = {}',
  },
  scenarios: [
    { name: 'client', master: false, seed: 42, uiStrings: true },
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
    // The callbacks of combat, by a player: OnAttacked, Retarget and KeepTarget without a herd, OnNewTarget, OnHealthDelta
    // and OnDeath.
    master(
      'master-combat',
      [
        { event: ['attacked', { attacker: 'tagged:player' }] },
        { event: ['attacked', { attacker: 'doer' }] },
        { event: ['newcombattarget', { target: 'tagged:player' }] },
        run('combat', 'SetKeepTargetFunction', 'tagged:player'),
        { event: ['healthdelta', { oldpercent: 0.5, newpercent: 0.1 }] },
        { event: ['death', { cause: 'player' }] },
      ],
      {
        tuning: [
          'BEEFALO_TARGET_DIST',
          'BEEFALO_CHASE_DIST',
          'BEEFALO_DOMESTICATION_ATTACKED_BY_PLAYER_DOMESTICATION',
          'BEEFALO_DOMESTICATION_ATTACKED_BY_PLAYER_OBEDIENCE',
          // beefaloherd.lua's mood.
          'BEEFALO_MATING_SEASON_LENGTH',
          'BEEFALO_MATING_SEASON_WAIT',
          'BEEFALO_MATING_ENABLED',
        ],
      },
    ),
    // The fight. SGBeefalo 45-68, 602-656, 878-951, 1001-1004: struck, it hits, and goes for its attacker.
    fight('replay-attacked', {
      steps: [
        { advance: 2 },
        { componentField: ['combat', 'lastwasattackedtime', 'now'] },
        attackedBy(),
        { advance: 1 },
        // An attack is not interrupted by a blow.
        { animationDone: 'animover' },
        { advance: 60 },
        attackedBy(),
        { advance: 20 },
        { animationDone: 'animqueueover' },
        { advance: 5 },
      ],
    }),
    fight('replay-attack', {
      stategraphOnly: true,
      steps: [{ advance: 2 }, doattack, { advance: 16 }, { animationDone: 'animqueueover' }, { advance: 2 }],
    }),
    fight('replay-chase', {
      entities: [{ ...player, position: [12, 0, 0] }],
      steps: [
        { advance: 2 },
        attackedBy(),
        { advance: 1 },
        { animationDone: 'animover' },
        { advance: 6 },
        { animationDone: 'animover' },
        { advance: 40 },
        { moveTarget: ['player', 2, 0, 0] },
        { advance: 40 },
        { animationDone: 'animqueueover' },
        { moveTarget: ['player', 60, 0, 0] },
        // MAX_CHASE_TIME, 6 s.
        { advance: 200 },
      ],
    }),
    // SGBeefalo 156-161, beefalo.lua 315-335: in the mating season it calls, goes for who is near, and lets go when the
    // chase leaves the herd.
    fight('replay-mood', {
      stategraphOnly: true,
      entities: [{ ...player, position: [40, 0, 0] }],
      steps: [
        moody(true),
        { advance: 60 },
        { animationDone: 'animover' },
        { advance: 2 },
        { moveTarget: ['player', 4, 0, 0] },
        { advance: 40 },
        moody(false),
        { advance: 40 },
      ],
    }),
    fight('replay-death', {
      instanceMethods: ['StartThread'],
      stategraphOnly: true,
      steps: [{ advance: 2 }, { event: 'death', data: { cause: 'player' } }, { advance: 62 }],
    }),
    fight('replay-panic', {
      steps: [{ advance: 2 }, { componentField: ['health', 'takingfiredamage', true] }, { advance: 40 }],
    }),
    fight('replay-electrocute', {
      stategraphOnly: true,
      queries: { freezable: { IsFrozen: false, IsThawing: false }, burnable: { IsBurning: false } },
      steps: [
        { advance: 2 },
        { event: 'electrocute', data: { attacker: 'player' }, dataTargets: ['attacker'] },
        { advance: 40 },
      ],
    }),
    fight('replay-frozen', {
      stategraphOnly: true,
      steps: [
        { advance: 2 },
        { event: 'freeze' },
        { advance: 3 },
        { event: 'onthaw' },
        { advance: 3 },
        { event: 'unfreeze' },
        { advance: 2 },
      ],
      queries: { freezable: { IsFrozen: true, IsThawing: false } },
    }),
  ],
  replayAnimationSeconds: () =>
    clipSeconds(new Map(LOOPS.map(loop => [loop, mergedClips(CLIP_ARCHIVES, 'beefalo').clips.get(loop)])), 'beefalo'),
  clipDomains: () => ({}),
  typeImports: [
    ['EntityPersistData', '../saveRecord'],
    [instance, '../beefalo'],
    ['CombatInst', '../../../componets/src/combat'],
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
  const fight = snapshot.recordings.find(({ scenario }) => (scenario.name ?? scenario) === 'master-combat');
  const [, shareRange, , shareMax] = ops(fight, 'components.combat', 'ShareTarget')[0].args;
  const [lootName] = args(master, 'components.lootdropper', 'SetChanceLootTable');
  const burnFX = args(master, 'components.burnable', 'AddBurnFX');
  const shatterFX = args(master, 'components.freezable', 'AddShatterFX');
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
    brain: args(master, 'inst', 'SetBrain')[0],
    brainConstants: snapshot.declarations.brainConstants['brains/beefalobrain.lua'],
    clipSeconds: clipSeconds(new Map(LOOPS.map(loop => [loop, banked.get(loop)])), snapshot.prefab),
    combat: {
      damage: ops(master, 'components.combat', 'SetDefaultDamage').at(-1).args[0],
      hitEffectSymbol: written(master, 'components.combat', 'hiteffectsymbol'),
      retargetPeriod: args(master, 'components.combat', 'SetRetargetFunction')[0],
      shareTarget: { range: shareRange, max: shareMax },
      targetDistance: fight.tuning.BEEFALO_TARGET_DIST,
      chaseDistance: fight.tuning.BEEFALO_CHASE_DIST,
    },
    matingSeason: {
      length: fight.tuning.BEEFALO_MATING_SEASON_LENGTH,
      wait: fight.tuning.BEEFALO_MATING_SEASON_WAIT,
      enabled: fight.tuning.BEEFALO_MATING_ENABLED,
    },
    lootTable: ops(master, 'global', 'SetSharedLootTable', { entity: 0 }).find(op => op.args[0] === lootName).args[1],
    burnable: {
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(master, 'components.burnable', 'SetBurnTime')[0],
      fxSymbol: burnFX[2],
      fxOffset: burnFX[1],
    },
    freezable: {
      shatterFxLevel: args(master, 'components.freezable', 'SetShatterFXLevel')[0],
      resistance: args(master, 'components.freezable', 'SetResistance')[0],
      shatterSymbol: shatterFX[2],
      shatterOffset: shatterFX[1],
    },
  };
}

const callback = { parameters: [instance], returnType: 'void' };
const targeting = { parameters: [instance], returnType: 'CombatInst | undefined' };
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
      { target: 'components.combat', name: 'SetRetargetFunction', kind: 'call', ...targeting },
      {
        target: 'components.combat',
        name: 'SetKeepTargetFunction',
        kind: 'call',
        parameters: [instance, 'CombatInst'],
        returnType: 'boolean',
      },
      ...persistRegistrations(instance),
      { target: 'inst', name: 'OnLoadPostPass', kind: 'write', ...callback },
    ],
  });
}

export default { prefab: 'beefalo', profile, config, signatures };
