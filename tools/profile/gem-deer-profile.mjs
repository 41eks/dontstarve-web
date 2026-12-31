import { clipCatalog } from './clip-scan.mjs';
import {
  args,
  bankClips,
  clipSeconds,
  facings,
  firstArgs,
  ops,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { gemDeerScenes } from './gem-deer-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const instance = 'DeerInstance';
/** deer.lua assets, as in deer-config.mjs. */
const archives = ['deer_basic', 'deer_action'];
const clips = () => new Map(archives.flatMap(archive => [...bankClips(`anim/${archive}.zip`, 'deer')]));

/** common_fn(gem): the two differ in what the gem resists, its symbol, and the circle it casts. */
const GEMS = {
  red: { circle: 'deer_fire_circle', charge: 'deer_fire_charge', cooldown: 'DEER_FIRE_CAST_CD' },
  blue: { circle: 'deer_ice_circle', charge: 'deer_ice_charge', cooldown: 'DEER_ICE_CAST_CD' },
};

const tuning = [
  'DEER_GEMMED_DAMAGE',
  'DEER_GEMMED_HEALTH',
  'DEER_GEMMED_FIRST_CAST_CD',
  'DEER_GEMMED_CAST_RANGE',
  'DEER_GEMMED_CAST_MAX_RANGE',
  'DEER_GEMMED_MAX_SPELLS',
  'DEER_FIRE_CAST_CD',
  'DEER_ICE_CAST_CD',
  'DEER_ATTACK_RANGE',
  'DEER_ATTACK_PERIOD',
  'DEER_ATTACKER_REMEMBER_DIST',
  'DEER_WALK_SPEED',
  'DEER_RUN_SPEED',
  'DEER_HIT_RECOVERY',
  'DEER_MAX_STUN_LOCKS',
  'DEER_ICE_BURN_PANIC_TIME',
  'DEER_FIRE_FREEZE_WEAR_OFF_TIME',
];

const player = {
  id: 'player',
  tags: ['_combat', '_health', 'character', 'player'],
  health: { dead: false },
  combat: {},
};
/** A foe that fights the keeper's side: FindCastTargets takes it for its target, which resists the circles. */
const keeper = (options = {}) => ({
  id: 'keeper',
  prefab: 'klaus',
  position: [4, 0, 0],
  tags: ['_combat', '_health', 'epic', 'deergemresistance'],
  health: { dead: false },
  combat: {},
  ...options,
});
const gotcommander = () => ({ event: 'gotcommander', data: { commander: 'keeper' }, dataTargets: ['commander'] });
const lostcommander = () => ({ event: 'lostcommander', data: { commander: 'keeper' }, dataTargets: ['commander'] });
const doattack = target => ({ event: 'doattack', data: { target }, dataTargets: ['target'] });

/**
 * The profile of deer_red or deer_blue of prefabs/deer.lua, whose graph SGdeer.lua deer's profile replays without a gem.
 * This one replays what a gem adds: the cast, the keeper, the unshackling and deergemmedbrain.lua.
 */
export function gemDeerProfile(gem) {
  const prefab = `deer_${gem}`;
  const { circle, charge, cooldown } = GEMS[gem];
  const master = (name, seed, options = {}) => ({
    name,
    prefab,
    master: true,
    seed,
    tuning,
    stategraph: true,
    taskHandles: true,
    worldComponents: {},
    componentMethods: { freezable: ['SetDefaultWearOffTime'], spawnfader: [] },
    sourceComponents: ['knownlocations', 'timer', 'entitytracker'],
    ...options,
  });
  const replay = (name, seed, { declarations, feast, setup = [], ...options }) =>
    master(name, seed, {
      ...(declarations ? { declarations } : {}),
      ...(feast ? { specialEvent: 'winters_feast' } : {}),
      steps: setup,
      queries: {
        ...(gem === 'red' ? { freezable: { IsFrozen: false, IsThawing: false } } : {}),
        sleeper: { IsAsleep: false, IsInDeepSleep: false },
        drownable: { GetFallingReason: 'nil' },
      },
      spawnStubs: [circle, charge, `${gem}gem`, 'deer_unshackle_fx', 'electrocute_fx', 'deer'],
      creatureStubs: ['deer'],
      spawnStubMethods: ['KillFX', 'TriggerFX'],
      replay: {
        world: true,
        scheduler: true,
        combat: true,
        locomotorUpdates: true,
        oldTarget: true,
        encounter: true,
        targetDistance: true,
        random: 0.5,
        startTick: 90,
        requires: ['componentutil', 'behaviours/panic'],
        locations: 'source',
        entities: [],
        ...options,
      },
    });

  const cast = [
    // atk_magic_pre is 28 frames, atk_magic_loop 18 and atk_magic_pst 52.
    { advance: 29 },
    { animationDone: 'animover' },
    { advance: gem === 'red' ? 53 : 3 * 18 + 56 },
    { animationDone: 'animover' },
    { advance: 3 },
  ];
  const profile = {
    file: 'prefabs/deer.lua',
    scenes: gemDeerScenes(gem),
    requires: ['class', 'brain', 'behaviourtree', 'util', 'simutil'],
    brainConstants: {
      'brains/deergemmedbrain.lua': [
        'RESET_COMBAT_DELAY',
        'LOST_KEEPER_MIN_DELAY',
        'LOST_KEEPER_MAX_DELAY',
        'MAX_CHASE_TIME',
      ],
    },
    prefabConstants: ['SPELL_OVERLAP_MIN', 'SPELL_OVERLAP_MAX', 'SPELL_MAX_TARGETS'],
    replayAnimationSeconds: () => clipSeconds(clips(), prefab),
    scenarios: [
      { name: 'client', prefab, master: false, seed: 42, componentMethods: { spawnfader: [] } },
      {
        name: 'client-winters-feast',
        prefab,
        master: false,
        seed: 42,
        specialEvent: 'winters_feast',
        componentMethods: { spawnfader: [] },
      },
      master('master', 42, {
        spawnStubs: ['klaus'],
        spawnComponents: { klaus: ['commander'] },
        componentMethods: { freezable: ['SetDefaultWearOffTime'], spawnfader: [], commander: ['AddSoldier'] },
        steps: [
          // Loaded without a keeper, and with the one entitytracker found again.
          { call: ['OnLoadPostPass'] },
          { fixture: 'local inst = ... inst.components.entitytracker:TrackEntity("keeper", SpawnPrefab("klaus"))' },
          { call: ['OnLoadPostPass'] },
        ],
      }),
      master('master-winters-feast', 43, { specialEvent: 'winters_feast' }),
      // What SGdeer.lua's unshackle leaves behind: it is the same for either gem.
      { name: 'unshackle-fx-client', prefab: 'deer_unshackle_fx', master: false, seed: 42 },
      { name: 'unshackle-fx', prefab: 'deer_unshackle_fx', master: true, seed: 42, taskHandles: true },
      {
        name: 'unshackle-fx-winters-feast',
        prefab: 'deer_unshackle_fx',
        master: true,
        seed: 42,
        taskHandles: true,
        specialEvent: 'winters_feast',
      },
      // On its own: the brain waits LOST_KEEPER_MIN_DELAY to LOST_KEEPER_MAX_DELAY, and it breaks its chains.
      replay('replay-unshackle', 60, {
        declarations: true,
        nearestPlayer: 'player',
        entities: [{ ...player, position: [6, 0, 0] }],
        steps: [
          { advance: 32 },
          { animationDone: 'animover' },
          { advance: 32 },
          { animationDone: 'animover' },
          { advance: 2 },
        ],
      }),
      // unshackle while it is busy waits in sg.mem for the next idle; a fight that has begun calls it off.
      replay('replay-unshackle-busy', 61, {
        stategraphOnly: true,
        entities: [{ ...player, position: [6, 0, 0] }],
        steps: [
          { advance: 1 },
          // GemmedShouldSleep, GemmedShouldWake and KeepTargetFn.
          { run: ['sleeper', 'SetSleepTest', 'self'], capture: true },
          { run: ['sleeper', 'SetWakeTest', 'self'], capture: true },
          { run: ['combat', 'SetKeepTargetFunction', 'self', 'target:player'], capture: true },
          { event: 'attacked', data: { damage: 10 } },
          { advance: 3 },
          { event: 'unshackle' },
          { advance: 27 },
          { animationDone: 'animover' },
          { advance: 3 },
        ],
      }),
      replay('replay-unshackle-engaged', 62, {
        stategraphOnly: true,
        entities: [{ ...player, position: [6, 0, 0] }],
        steps: [
          { advance: 1 },
          { event: 'attacked', data: { damage: 10 } },
          { advance: 3 },
          { event: 'unshackle' },
          { target: 'player' },
          { event: 'unshackle' },
          { advance: 27 },
          { animationDone: 'animover' },
          { advance: 3 },
        ],
      }),
      // Without a keeper doattack casts at the target alone once deercast_cd has run out, DEER_GEMMED_FIRST_CAST_CD after
      // the fight began, and attacks while it runs.
      replay('replay-cast', 63, {
        stategraphOnly: true,
        entities: [{ ...player, position: [2, 0, 0] }],
        steps: [
          { advance: 1 },
          { target: 'player' },
          doattack('player'),
          { advance: 35 },
          { animationDone: 'animover' },
          { advance: 90 },
          doattack('player'),
          ...cast,
        ],
      }),
      // Too close to another circle there is no cast, only the attack.
      replay('replay-cast-overlap', 64, {
        stategraphOnly: true,
        entities: [
          { ...player, position: [2, 0, 0] },
          { id: 'circle', position: [3, 0, 0], tags: [circle], noncombat: true },
        ],
        steps: [{ advance: 1 }, doattack('player'), { advance: 5 }],
      }),
      // The target is gone too far as the spell would appear. SpawnSpells returns an empty table, not nil: DoCast starts
      // castcd and the charge ends with its blast, although there is no circle.
      replay('replay-cast-miss', 65, {
        stategraphOnly: true,
        entities: [{ ...player, position: [2, 0, 0] }],
        steps: [
          { advance: 1 },
          doattack('player'),
          { advance: 5 },
          { moveTarget: ['player', 40, 0, 0] },
          { advance: 24 },
          { animationDone: 'animover' },
          { advance: 60 },
        ],
      }),
      // A circle has come too close by then: SpawnSpells returns nil, for DEER_GEMMED_FIRST_CAST_CD.
      replay('replay-cast-blocked', 78, {
        stategraphOnly: true,
        entities: [
          { ...player, position: [2, 0, 0] },
          { id: 'circle', position: [40, 0, 0], tags: [circle], noncombat: true },
        ],
        steps: [
          { advance: 1 },
          doattack('player'),
          { advance: 5 },
          { moveTarget: ['circle', 3, 0, 0] },
          { advance: 24 },
          { animationDone: 'animover' },
          { advance: 60 },
        ],
      }),
      // Frozen or killed while it charges: magic_pre and magic_pst put the charge out.
      replay('replay-cast-interrupted', 66, {
        stategraphOnly: true,
        entities: [{ ...player, position: [2, 0, 0] }],
        steps: [{ advance: 1 }, doattack('player'), { advance: 5 }, { goToState: 'hit' }, { advance: 5 }],
      }),
      replay('replay-cast-interrupted-late', 67, {
        stategraphOnly: true,
        entities: [{ ...player, position: [2, 0, 0] }],
        steps: [
          { advance: 1 },
          doattack('player'),
          { advance: 29 },
          { animationDone: 'animover' },
          { advance: 10 },
          { goToState: 'hit' },
          { advance: 5 },
        ],
      }),
      // On its keeper's command it casts at every player around, and at those who fight its side. `near` is within
      // SPELL_OVERLAP_MAX of a circle, so its spell waits for a later pass. The replay's own circles stand in nobody's way:
      // the scene `commanded` has those.
      replay('replay-deercast', 68, {
        stategraphOnly: true,
        entities: [
          keeper(),
          { ...player, position: [6, 0, 0] },
          { ...player, id: 'near', position: [6, 0, 4.5] },
          { id: 'circle', position: [6, 0, 9], tags: [circle], noncombat: true },
          {
            id: 'ally',
            position: [-8, 0, 0],
            tags: ['_combat', '_health'],
            health: { dead: false },
            combat: { target: 'keeper' },
          },
          { id: 'neutral', position: [0, 0, 8], tags: ['_combat', '_health'], health: { dead: false }, combat: {} },
          { id: 'corpse', position: [0, 0, -8], tags: ['_combat', '_health'], health: { dead: true }, combat: {} },
        ],
        steps: [{ advance: 1 }, gotcommander(), { event: 'deercast' }, ...cast],
      }),
      // DEER_GEMMED_MAX_SPELLS of seven players.
      replay('replay-deercast-many', 81, {
        stategraphOnly: true,
        entities: [
          keeper({ position: [1, 0, 0] }),
          ...Array.from({ length: 7 }, (_, i) => ({
            ...player,
            id: `player${i}`,
            position: [
              Math.round(11 * Math.cos((i * 2 * Math.PI) / 7)),
              0,
              Math.round(11 * Math.sin((i * 2 * Math.PI) / 7)),
            ],
          })),
        ],
        steps: [{ advance: 1 }, gotcommander(), { event: 'deercast' }, ...cast.slice(0, 3)],
      }),
      // Asleep and awake at the Winter's Feast, when its bell rings as well.
      replay('replay-sleep-winters-feast', 82, {
        feast: true,
        stategraphOnly: true,
        steps: [
          { event: 'gotosleep' },
          { advance: 22 },
          { animationDone: 'animover' },
          { advance: 47 },
          { event: 'onwakeup' },
          { advance: 37 },
          { animationDone: 'animover' },
          { advance: 26 },
        ],
      }),
      // deercast while busy waits in sg.mem for the next idle, and is forgotten there without anyone to cast at.
      replay('replay-deercast-busy', 69, {
        stategraphOnly: true,
        entities: [keeper(), { ...player, position: [6, 0, 0] }],
        steps: [
          { advance: 1 },
          gotcommander(),
          { event: 'attacked', data: { damage: 10 } },
          { advance: 3 },
          { event: 'deercast' },
          { advance: 27 },
          { animationDone: 'animover' },
          { advance: 3 },
        ],
      }),
      replay('replay-deercast-nobody', 70, {
        stategraphOnly: true,
        entities: [keeper()],
        steps: [
          { advance: 1 },
          gotcommander(),
          { event: 'deercast' },
          { event: 'attacked', data: { damage: 10 } },
          { advance: 3 },
          { event: 'deercast' },
          { advance: 27 },
          { animationDone: 'animover' },
          { advance: 3 },
        ],
      }),
      // Its keeper's target is its own, which it attacks when that comes close, and leaves alone from afar.
      replay('replay-keeper', 71, {
        entities: [{ ...player, position: [2, 0, 0] }, keeper({ position: [3, 0, 1], combat: { target: 'player' } })],
        steps: [
          { advance: 1 },
          gotcommander(),
          { advance: 90 },
          { animationDone: 'animover' },
          { moveTarget: ['player', 25, 0, 0] },
          { advance: 60 },
        ],
      }),
      // RESET_COMBAT_DELAY without a target beside its keeper: it is no longer engaged, and deercast_cd stops.
      replay('replay-keeper-calm', 79, {
        entities: [{ ...player, position: [25, 0, 0] }, keeper()],
        steps: [{ advance: 1 }, gotcommander(), { target: 'player' }, { advance: 340 }],
      }),
      // The keeper walks off: the deer walks after it to its place beside it, and runs once that is FAR_DIST_SQ away.
      replay('replay-keeper-walks', 72, {
        entities: [keeper()],
        steps: [
          { advance: 1 },
          gotcommander(),
          { advance: 3 },
          { moveTarget: ['keeper', 7, 0, 0] },
          { advance: 25 },
          { animationDone: 'animover' },
          { advance: 5 },
        ],
      }),
      replay('replay-keeper-runs', 80, {
        entities: [keeper()],
        steps: [
          { advance: 1 },
          gotcommander(),
          { advance: 3 },
          { moveTarget: ['keeper', 14, 0, 0] },
          { advance: 26 },
          { animationDone: 'animover' },
          { advance: 20 },
          { animationDone: 'animover' },
          { advance: 10 },
        ],
      }),
      // Another commander is not its own; its own lets it go, and it breaks its chains.
      replay('replay-keeper-lost', 73, {
        nearestPlayer: 'player',
        entities: [
          keeper(),
          { id: 'other', position: [0, 0, 9], tags: [], noncombat: true },
          { ...player, position: [30, 0, 0] },
        ],
        steps: [
          { advance: 1 },
          gotcommander(),
          gotcommander(),
          { instanceCall: 'OnUpdateOffset', args: [{ vector: [-2, 0, 0] }] },
          { event: 'lostcommander', data: { commander: 'other' }, dataTargets: ['commander'] },
          { advance: 20 },
          lostcommander(),
          { advance: 70 },
        ],
      }),
      // GemmedOnAttacked: it goes for whoever strikes it unless its keeper is dead, and chases for MAX_CHASE_TIME.
      replay('replay-attacked', 74, {
        entities: [{ ...player, position: [8, 0, 0] }],
        steps: [
          { advance: 1 },
          { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
          { advance: 30 },
          { animationDone: 'animover' },
          { advance: 12 },
          { animationDone: 'animover' },
          { advance: 186 },
        ],
      }),
      replay('replay-attacked-keeper-dead', 75, {
        stategraphOnly: true,
        entities: [{ ...player, position: [8, 0, 0] }, keeper({ health: { dead: true } })],
        steps: [
          { advance: 1 },
          gotcommander(),
          { event: 'attacked', data: { attacker: 'player', damage: 10 }, dataTargets: ['attacker'] },
          { advance: 5 },
        ],
      }),
      replay('replay-death', 76, {
        stategraphOnly: true,
        steps: [
          { advance: 1 },
          { event: 'death', data: { cause: 'unknown' } },
          { advance: 34 },
          { animationDone: 'animover' },
          { advance: 2 },
        ],
      }),
      // shouldavoidmagic, which the other gem's circle sets: Panic for one look of the brain.
      replay('replay-avoid-magic', 77, {
        setup: [{ fixture: 'local inst = ... inst.shouldavoidmagic = true' }],
        steps: [{ advance: 20 }],
      }),
    ],
    typeImports: [
      [instance, '../deer'],
      ['PrefabInstance', '../prefabInstance'],
      ['DeerFxInstance', '../deer_fx'],
      ['ReadonlyVector3', '../transform'],
    ],
  };

  function config(snapshot) {
    const recording = name => snapshot.recordings.find(({ scenario }) => scenario.name === name);
    const [client, feastClient, first, second] = [
      'client',
      'client-winters-feast',
      'master',
      'master-winters-feast',
    ].map(recording);
    const { tuning: values } = first;
    const distances = snapshot.declarations.brainConstants['brains/deergemmedbrain.lua'];
    const overrides = of => ops(of, 'AnimState', 'OverrideSymbol').map(op => op.args);
    const symbols = overrides(client);
    const [bank] = args(client, 'AnimState', 'SetBank');
    const [initialClip, initialLoop] = args(client, 'AnimState', 'PlayAnimation');
    const fx = recording('unshackle-fx-client');
    const fxFeast = recording('unshackle-fx-winters-feast');
    const [fxBank] = args(fx, 'AnimState', 'SetBank');
    const [, shareRange, shareMax] = args(recording('replay-attacked').replay, 'components.combat', 'ShareTarget', {
      entity: null,
    });
    const has = component => firstArgs(ops(first, 'inst', 'AddComponent')).includes(component);
    if (
      facings(client) !== 6 ||
      facings(fx) !== 6 ||
      initialLoop !== true ||
      bank !== 'deer' ||
      has('burnable') !== (gem === 'blue') ||
      has('freezable') !== (gem === 'red') ||
      args(first, 'inst', 'SetStateGraph')[0] !== 'SGdeer' ||
      written(first, 'inst', 'castfx') !== circle ||
      written(first, 'inst', 'castcd') !== values[cooldown]
    ) {
      throw new Error(`Unsupported ${prefab} configuration`);
    }
    return {
      prefab,
      gem,
      initialClip,
      facings: 6,
      ...clipCatalog({
        plays: snapshot.clipPlays.filter(({ within }) => !['unshackle_fn', 'growantler_fn'].includes(within)),
        bankClips: clips(),
        facings: 6,
      }),
      tags: tags(client, profile.file),
      nameOverride: args(client, 'inst', 'SetPrefabNameOverride')[0],
      symbols,
      wintersFeastSymbols: overrides(feastClient).slice(symbols.length),
      health: args(first, 'components.health', 'SetMaxHealth')[0],
      fireDamageScale: written(first, 'components.health', 'fire_damage_scale'),
      damage: args(first, 'components.combat', 'SetDefaultDamage')[0],
      retargetPeriod: args(first, 'components.combat', 'SetRetargetFunction')[0],
      shareTarget: { range: shareRange, max: shareMax },
      sleeper: {
        diminishingreturns: written(first, 'components.sleeper', 'diminishingreturns'),
        testperiod: written(first, 'components.sleeper', 'testperiod'),
      },
      components: firstArgs(ops(first, 'inst', 'AddComponent')),
      ...(gem === 'blue' ? { propagator: propagator([first, second], 'small') } : {}),
      cast: {
        fx: written(first, 'inst', 'castfx'),
        charge,
        duration: written(first, 'inst', 'castduration'),
        cooldown: written(first, 'inst', 'castcd'),
        firstCooldown: values.DEER_GEMMED_FIRST_CAST_CD,
        range: values.DEER_GEMMED_CAST_RANGE,
        maxRange: values.DEER_GEMMED_CAST_MAX_RANGE,
        maxSpells: values.DEER_GEMMED_MAX_SPELLS,
      },
      brain: {
        period: 0.5,
        resetCombatDelay: distances.RESET_COMBAT_DELAY,
        lostKeeperDelay: [distances.LOST_KEEPER_MIN_DELAY, distances.LOST_KEEPER_MAX_DELAY],
        maxChaseTime: distances.MAX_CHASE_TIME,
        attackRange: values.DEER_ATTACK_RANGE,
      },
      unshackleFx: {
        prefab: 'deer_unshackle_fx',
        archive: 'deer_unshackle.zip',
        bank: fxBank,
        build: args(fx, 'AnimState', 'SetBuild')[0],
        ...snapshotClips(
          { clipPlays: snapshot.clipPlays.filter(({ within }) => within === 'unshackle_fn') },
          'anim/deer_unshackle.zip',
          fxBank,
          6,
        ),
        initialClip: args(fx, 'AnimState', 'PlayAnimation')[0],
        facings: 6,
        tags: tags(fx, profile.file),
        hidden: firstArgs(ops(fx, 'AnimState', 'Hide')),
        wintersFeastSymbols: overrides(fxFeast),
        finalOffset: args(fx, 'AnimState', 'SetFinalOffset')[0],
        tasks: ops(recording('unshackle-fx'), 'inst', 'DoTaskInTime').map(op => op.args[0]),
        wintersFeastTasks: ops(fxFeast, 'inst', 'DoTaskInTime').map(op => op.args[0]),
      },
    };
  }

  function signatures(snapshot) {
    const contract = (parameters, returnType = 'void') => ({ parameters, returnType });
    const spells = 'DeerFxInstance[] | undefined';
    const commander = contract([instance, '{ readonly commander: PrefabInstance }']);
    const sound = contract([instance, 'number | undefined']);
    return emitPrefabSignatures([snapshot], {
      typeImports: profile.typeImports,
      staticContracts: prefabContract(instance),
      registrations: [],
      localContracts: {
        GemmedShouldSleep: contract([instance], 'boolean'),
        GemmedShouldWake: contract([instance], 'boolean'),
        NoSpellOverlap: contract(['number', 'number', 'number', 'number | undefined'], 'boolean'),
        FindCastTargets: contract([instance, 'PrefabInstance | undefined'], 'PrefabInstance[] | undefined'),
        SpawnSpell: contract([instance, 'number', 'number'], 'DeerFxInstance'),
        SpawnSpells: contract([instance, 'readonly PrefabInstance[]'], spells),
        DoCast: contract([instance, 'readonly PrefabInstance[] | undefined'], spells),
        OnNewTarget: contract([instance, '{ readonly target?: unknown }']),
        IsDeadKeeper: contract(['PrefabInstance'], 'boolean'),
        GemmedRetargetFn: contract([instance], 'PrefabInstance | undefined'),
        GemmedOnAttacked: contract([instance, "EventData<'attacked'>"]),
        SetEngaged: contract([instance, 'boolean']),
        OnGotCommander: commander,
        OnLostCommander: commander,
        GemmedOnLoadPostPass: contract([instance]),
        OnUpdateOffset: contract([instance, 'ReadonlyVector3']),
        DoChainIdleSound: sound,
        DoBellIdleSound: sound,
        DoChainSound: sound,
        DoBellSound: sound,
      },
    });
  }

  return { prefab, profile, config, signatures };
}
