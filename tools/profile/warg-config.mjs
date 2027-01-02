import { clipCatalog } from './clip-scan.mjs';
import {
  args,
  bankClips,
  clipSeconds,
  facings,
  firstArgs,
  ops,
  prefabContract,
  tags,
  written,
} from './config-helpers.mjs';
import { assertChecks, attacked, attackedNow, doattack, houndRequires, player, reader } from './hound-profile.mjs';
import { defineScene } from './scene-definition.mjs';
import { entered } from './spider-profile.mjs';
import { standardScenes } from './standard-scenes.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';

const wargClips = () => bankClips('anim/warg_actions.zip', 'warg');
const typeImports = [
  ['WargInstance', '../warg'],
  ['WargHuntData', '../warg'],
  ['WargSaveData', '../warg'],
  ['PrefabInstance', '../prefabInstance'],
  ['HoundInstance', '../hound'],
  ['CombatInst', '../../../componets/src/combat'],
];
const componentMethods = {
  burnable: ['SetBurnTime', 'ExtendBurning', 'IsBurning'],
  combat: ['ResetCooldown', 'DropTarget', 'SuggestTarget'],
  freezable: ['SetDefaultWearOffTime', 'SpawnShatterFX'],
  leader: ['CountFollowers'],
  locomotor: ['SetShouldRun'],
  lootdropper: ['FlingItem'],
  prophider: ['SetPropCreationFn', 'SetOnVisibleFn', 'SetWillUnhideFn', 'SetOnUnhideFn', 'HideWithProp'],
  sleeper: ['AddSleepiness'],
};
/** constants.lua: how the hunt that hunter.lua ends at a warg went. */
const HUNT_ACTIONS = { SUCCESS: 0, PROP: 1, SLEEP: 2 };
const hurtsound = { combat: { hurtsound: 'dontstarve_DLC001/creatures/vargr/hit' } };

const master = (name, seed, options = {}) => ({
  name,
  prefab: 'warg',
  master: true,
  seed,
  stategraph: true,
  componentMethods,
  uiStrings: true, // componentutil.lua reads UI labels
  state: { isday: true },
  ...options,
});
/** A replay of SGwarg and wargbrain at tick 300 on open ground. `followers` answers leader:CountFollowers(). */
const replay = (
  name,
  seed,
  { declarations, state, spawn = [], freezable, asleep = false, burning = false, followers = 0, ...options } = {},
) =>
  master(name, seed, {
    players: [],
    ...(declarations ? { declarations } : {}),
    state: { isday: true, ...state },
    queries: {
      burnable: { IsBurning: burning },
      freezable: freezable ?? { IsFrozen: false, IsThawing: false },
      sleeper: { IsAsleep: asleep, IsInDeepSleep: false },
      leader: { CountFollowers: followers },
    },
    componentFields: hurtsound,
    engineObjects: { AnimState: ['Resume'] },
    spawnStubs: ['electrocute_fx', ...spawn],
    animationFrames: Object.fromEntries([...wargClips()].map(([clip, { entries }]) => [clip, entries[0].frames])),
    replay: {
      world: true,
      scheduler: true,
      combat: true,
      hitRange: 4,
      random: 0.5,
      startTick: 300,
      timeAlive: 10,
      hounded: true,
      requires: ['componentutil', 'physics', 'mathutil', 'components/combat_replica'],
      entities: [],
      ...options,
    },
  });

const settle = [{ advance: 2 }];
const over = { animationDone: 'animover' };
const summoner = (at, options = {}) => ({ ...player, position: [at, 0, 0], ageInDays: 0, ...options });
const carcass = (at = 1.5) => ({
  id: 'carcass',
  position: [at, 0, 0],
  tags: ['creaturecorpse'],
  noncombat: true,
  corpse: {},
  burning: false,
});
const dohowl = { event: 'dohowl' };
const whistle = () => ({ event: 'heardwhistle', data: { musician: 'player' }, dataTargets: ['musician'] });

const hunter = (position, options = {}) => ({
  id: 'hunter',
  player: true,
  tags: ['character'],
  health: 1000,
  damage: 34,
  radius: 0.5,
  position,
  inventory: true,
  ...options,
});
const subject = { id: 'subject', prefab: 'warg', position: [0, 0, 0] };
const files = ['prefabs/warg.lua', 'prefabs/hound.lua', 'prefabs/meats.lua', 'prefabs/houndstooth.lua'];
const animations = {
  warg: ['warg_actions.zip'],
  hound: ['hound_basic.zip'],
  monstermeat: ['meat_monster.zip'],
  houndstooth: ['hounds_tooth.zip'],
};
const extraModules = ['behaviours/follow', 'behaviours/minperiod', 'behaviours/standstill', 'components/lootdropper'];
/** A warg with the world's own `hounded`, whose hounds are real. */
const scene = (name, seed, { entities, steps, ...options }) =>
  defineScene(name, seed, {
    entities,
    steps,
    positions: true,
    noEvent: true,
    worldComponents: ['hounded'],
    extraModules: ['tiledefs', 'recipes', ...extraModules],
    prefabFiles: files,
    animations,
    calls: {
      prophider: ['HideWithProp', 'ShowFromProp'],
      sleeper: ['AddSleepiness'],
      follower: ['SetLeader'],
      lootdropper: ['DropLoot'],
      combat: ['DoAttack', 'GetAttacked_Internal', 'ShareTarget', 'SetTarget'],
    },
    fields: {
      warg: ['numfollowercorpses', 'components.prophider.hiding', 'components.prophider.counter'],
      koalefantcorpse: ['meat'],
    },
    ...options,
  });

/** The end of a hunt (hunter.lua 435), with the original carcass and prop of koalefant_corpse.lua. */
const hunted = (name, seed, data, steps, options = {}) =>
  scene(name, seed, {
    // One of AllPlayers, whom GetNearestPlayer finds.
    entities: [subject, hunter([40, 0, 0], { userid: 'KU_hunter' })],
    steps: [{ advance: 5 }, { push: ['subject', 'spawnedforhunt', data] }, ...steps],
    prefabFiles: [...files, 'prefabs/corpses.lua', 'prefabs/koalefant.lua', 'prefabs/trunk.lua'],
    animations: {
      ...animations,
      koalefant: ['koalefant_basic.zip', 'koalefant_actions.zip'],
      meat: ['meat.zip'],
      trunk: ['koalephant_trunk.zip'],
    },
    ...options,
  });

const profile = {
  file: 'prefabs/warg.lua',
  scenes: [
    ...standardScenes('warg', {
      chains: ['combat', 'freeze', 'ignite'],
      prefabFiles: files,
      animations,
      extraModules,
    }),
    // A target for over five seconds: it howls, and the hounds come and fight for it.
    scene('warg-howls', 42, {
      entities: [subject, hunter([8, 0, 0])],
      steps: [{ advance: 260 }, { save: 'subject' }, { advance: 120 }],
    }),
    // The hunt took too long: it hides as a carcass until someone comes near.
    hunted('warg-ambushes', 42, { action: HUNT_ACTIONS.PROP }, [
      { advance: 60 },
      { save: 'subject' },
      { moveTo: ['hunter', 10, 0, 0] },
      { advance: 420 },
    ]),
    // Nobody comes: it shows itself once its counter runs out. The save of one that hides brings the prop back.
    hunted('warg-stays-hidden', 43, { action: HUNT_ACTIONS.PROP }, [
      { advance: 30 },
      { component: ['subject', 'prophider', 'ShowFromProp'] },
      { advance: 120 },
    ]),
    hunted('warg-asleep', 42, { action: HUNT_ACTIONS.SLEEP }, [{ advance: 60 }]),
    hunted('warg-feasts', 42, { action: HUNT_ACTIONS.SUCCESS, score: 0.9 }, [{ advance: 60 }]),
    hunted('warg-feasts-winter', 44, { action: HUNT_ACTIONS.SUCCESS, score: 0.5 }, [{ advance: 10 }], {
      season: 'winter',
    }),
    // A save of before the corpses: nothing is left to drop.
    scene('warg-looted', 42, {
      entities: [subject, hunter([60, 0, 0])],
      steps: [
        { load: ['subject', { looted: true }] },
        { advance: 5 },
        { hit: ['subject', 'hunter', 5000] },
        { advance: 90 },
      ],
    }),
    // A hound of its pack dies: it counts as one until it is gone.
    scene('warg-pack-dies', 42, {
      entities: [subject, { id: 'hound', prefab: 'hound', position: [-4, 0, 0] }, hunter([60, 0, 0])],
      steps: [
        { advance: 5 },
        { component: ['hound', 'follower', 'SetLeader', 'subject'] },
        { advance: 40 },
        { hit: ['hound', 'hunter', 1000] },
        { advance: 10 },
        { advance: 110 },
      ],
    }),
    // It dies while it burns: OnDead keeps the fire on it.
    scene('warg-dies-burning', 42, {
      entities: [subject, hunter([60, 0, 0])],
      steps: [
        { advance: 5 },
        { ignite: ['subject', 'hunter'] },
        { advance: 30 },
        { hit: ['subject', 'hunter', 5000] },
        { advance: 120 },
      ],
      prefabFiles: [
        ...files,
        'prefabs/ash.lua',
        'prefabs/character_fire.lua',
        'prefabs/fire.lua',
        'prefabs/firefx_light.lua',
      ],
      animations: { ...animations, ash: ['ash.zip'], fire_large_character: ['fire_large_character.zip'] },
      calls: {
        burnable: ['Ignite', 'Extinguish', 'SetBurnTime', 'ExtendBurning'],
        lootdropper: ['DropLoot'],
        combat: ['GetAttacked_Internal'],
      },
    }),
  ],
  // SGwarg and wargbrain.lua leave these requires to the brains loaded before them.
  requires: [...houndRequires, 'behaviours/minperiod'],
  typeImports,
  brainConstants: { 'brains/wargbrain.lua': ['SEE_DIST'] },
  replayAnimationSeconds: () => clipSeconds(wargClips(), 'warg'),
  scenarios: [
    { name: 'client', prefab: 'warg', master: false, seed: 42, componentMethods, uiStrings: true },
    master('master', 42, {
      tuning: [
        'WARG_RUNSPEED',
        'WARG_HEALTH',
        'WARG_DAMAGE',
        'WARG_ATTACKPERIOD',
        'WARG_ATTACKRANGE',
        'WARG_SUMMONPERIOD',
        'WARG_MAXHELPERS',
        'WARG_TARGETRANGE',
        'WARG_NEARBY_PLAYERS_DIST',
        'WARG_BASE_HOUND_AMOUNT',
        'HOUND_FIND_CARCASS_DELAY',
        'HUNT_SCORE_SLEEP_RATIO',
        'KOALEFANT_CARCASS_DECAY_TIME',
        'PANFLUTE_SLEEPTIME',
        'SANITYAURA_LARGE',
        'HAUNT_TINY',
      ],
      queries: { burnable: { IsBurning: true }, leader: { CountFollowers: 0 } },
      steps: [{ save: true }, { event: ['death', {}] }],
    }),
    // No target, so no howl: the brain wanders, without a home.
    replay('replay-idle', 60, {
      declarations: true,
      entities: [summoner(25)],
      nearestPlayer: 'player',
      steps: [...settle, { advance: 90 }],
    }),
    // It howls, which summons, then chases and bites.
    replay('replay-summon', 61, {
      entities: [summoner(8)],
      nearestPlayer: 'player',
      steps: [
        ...settle,
        { advance: 60 },
        over,
        { advance: 10 },
        { moveTarget: ['player', 3, 0, 0] },
        { advance: 50 },
        over,
        { advance: 10 },
      ],
    }),
    // Younger than five seconds it does not howl.
    replay('replay-young', 62, {
      timeAlive: 0,
      entities: [summoner(3)],
      nearestPlayer: 'player',
      steps: [...settle, { advance: 60 }],
    }),
    replay('replay-attacked', 63, {
      timeAlive: 0,
      entities: [summoner(3)],
      nearestPlayer: 'player',
      steps: [...settle, attackedNow, attacked(), { advance: 15 }, over, { advance: 5 }],
    }),
    // A doattack in the hit's first 9 frames waits for the ninth.
    replay('replay-hit-doattack', 64, {
      stategraphOnly: true,
      entities: [summoner(3)],
      steps: [...settle, attacked(), { advance: 4 }, doattack, { advance: 8 }, { advance: 34 }, over, { advance: 2 }],
    }),
    // Two old players near, a ghost does not count.
    replay('replay-howl', 65, {
      stategraphOnly: true,
      entities: [
        summoner(8, { ageInDays: 100 }),
        summoner(12, { id: 'other', ageInDays: 50 }),
        summoner(6, { id: 'ghost', tags: ['player', 'playerghost'], noncombat: true }),
      ],
      steps: [...settle, dohowl, { advance: 51 }, over, { advance: 2 }],
    }),
    replay('replay-howl-followers', 66, {
      stategraphOnly: true,
      followers: 2,
      entities: [summoner(8)],
      steps: [...settle, dohowl, { advance: 51 }, over, { advance: 2 }],
    }),
    // dohowl in a busy state is kept in sg.mem until a state can howl.
    replay('replay-howl-busy', 67, {
      stategraphOnly: true,
      entities: [summoner(2)],
      steps: [
        ...settle,
        doattack,
        { advance: 2 },
        dohowl,
        { advance: 32 },
        over,
        { advance: 53 },
        over,
        { advance: 2 },
      ],
    }),
    replay('replay-chomp', 68, {
      entities: [carcass()],
      steps: [...settle, { advance: 26 }, over, { advance: 85 }, over, { advance: 20 }, over, { advance: 30 }],
    }),
    replay('replay-chomp-gone', 69, {
      stategraphOnly: true,
      entities: [carcass()],
      steps: [
        ...settle,
        { event: 'chomp', data: { target: 'carcass' }, dataTargets: ['target'] },
        { advance: 5 },
        { removeTarget: 'carcass' },
        { advance: 20 },
        over,
        { advance: 16 },
        over,
        { advance: 2 },
      ],
    }),
    // Chewing, a second chomp starts at frame 1 of eat_pre; a howl asked for meanwhile ends the chewing.
    replay('replay-chomp-again', 70, {
      stategraphOnly: true,
      entities: [carcass()],
      steps: [
        ...settle,
        { event: 'chomp', data: { target: 'carcass' }, dataTargets: ['target'] },
        { advance: 25 },
        over,
        { advance: 10 },
        { event: 'chomp', data: { target: 'carcass' }, dataTargets: ['target'] },
        { advance: 24 },
        over,
        { advance: 2 },
        dohowl,
        { advance: 60 },
      ],
    }),
    // A whistle makes it howl twice and summon nobody.
    replay('replay-whistle', 71, {
      stategraphOnly: true,
      entities: [summoner(4)],
      steps: [
        ...settle,
        whistle(),
        { advance: 20 },
        whistle(),
        { advance: 31 },
        over,
        { advance: 51 },
        over,
        { advance: 2 },
      ],
    }),
    replay('replay-whistle-asleep', 72, {
      stategraphOnly: true,
      asleep: true,
      entities: [summoner(4)],
      steps: [...settle, whistle(), { advance: 2 }],
    }),
    replay('replay-spawn-shake', 74, {
      stategraphOnly: true,
      steps: [...settle, { goToState: 'spawn_shake' }, { advance: 60 }, over, { advance: 51 }, over, { advance: 2 }],
    }),
    replay('replay-sleep', 75, {
      stategraphOnly: true,
      asleep: true,
      steps: [
        ...settle,
        { event: 'gotosleep' },
        { advance: 34 },
        over,
        { advance: 72 },
        { event: 'onwakeup' },
        { advance: 33 },
        over,
        { advance: 2 },
      ],
    }),
    replay('replay-freeze', 77, {
      stategraphOnly: true,
      freezable: { IsFrozen: true, IsThawing: false },
      steps: [
        ...settle,
        { event: 'freeze' },
        { advance: 3 },
        { event: 'onthaw' },
        { advance: 3 },
        { event: 'unfreeze' },
        { advance: 15 },
        over,
        { advance: 2 },
      ],
    }),
    replay('replay-electrocute', 78, {
      stategraphOnly: true,
      steps: [...settle, { event: 'electrocute', data: {} }, { advance: 45 }, over, { advance: 2 }],
    }),
    replay('replay-death', 79, {
      stategraphOnly: true,
      steps: [...settle, { event: 'death', data: { cause: 'unknown' } }, { advance: 34 }, over, { advance: 1 }],
    }),
  ],
};

function config(snapshot) {
  const { client, master, replay, calls } = reader(snapshot);
  const states = name => entered(replay(name)).join();
  const summoned = name => calls(name, 'TheWorld.components.hounded', 'SummonSpawn').length;
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [shadowWidth, shadowHeight] = args(client, 'DynamicShadow', 'SetSize');
  const last = (target, name) => ops(master, target, name).at(-1).args;
  const lootName = last('components.lootdropper', 'SetChanceLootTable')[0];
  const [burnFX] = ops(master, 'components.burnable', 'AddBurnFX');
  const [shatterFX] = ops(master, 'components.freezable', 'AddShatterFX');
  const share = calls('attacked', 'components.combat', 'ShareTarget')[0];
  const sorted = new Map([...wargClips()].sort(([a], [b]) => a.localeCompare(b)));
  assertChecks('warg', {
    'the brain howls once it has lived five seconds': [
      states('summon').startsWith('idle,howl'),
      !states('young').includes('howl'),
      summoned('summon') > 0,
      summoned('young') === 0,
    ],
    'a whistled howl summons nobody': [states('whistle').startsWith('idle,howl,howl'), summoned('whistle') === 0],
  });
  return {
    prefab: 'warg',
    animationArchives: ['warg_actions.zip', `${build}.zip`],
    bank,
    build,
    facings: facings(client),
    ...clipCatalog({ plays: snapshot.clipPlays, bankClips: wargClips(), facings: facings(client) }),
    clipSeconds: clipSeconds(sorted, 'warg'),
    tags: tags(client),
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      radius: args(client, 'Physics', 'SetCapsule')[0],
      height: args(client, 'Physics', 'SetCapsule')[1],
      collisionGroup: args(client, 'Physics', 'SetCollisionGroup')[0],
      collisionMask: args(client, 'Physics', 'SetCollisionMask'),
    },
    shadow: { width: shadowWidth, height: shadowHeight },
    runspeed: written(master, 'components.locomotor', 'runspeed'),
    stategraph: args(master, 'inst', 'SetStateGraph')[0],
    brain: args(master, 'inst', 'SetBrain')[0],
    components: firstArgs(ops(master, 'inst', 'AddComponent')),
    health: last('components.health', 'SetMaxHealth')[0],
    sanityAura: written(master, 'components.sanityaura', 'aura'),
    hauntValue: last('components.hauntable', 'SetHauntValue')[0],
    combat: {
      damage: last('components.combat', 'SetDefaultDamage')[0],
      range: last('components.combat', 'SetRange')[0],
      attackPeriod: last('components.combat', 'SetAttackPeriod')[0],
      retargetPeriod: last('components.combat', 'SetRetargetFunction')[0],
      hurtSound: args(master, 'components.combat', 'SetHurtSound')[0],
      shareTarget: { range: share[1], max: share[2] },
    },
    lootTable: ops(master, 'global', 'SetSharedLootTable', { entity: 0 }).find(op => op.args[0] === lootName).args[1],
    burnable: {
      fxLevel: args(master, 'components.burnable', 'SetFXLevel')[0],
      // The second is OnDead's.
      burnTime: ops(master, 'components.burnable', 'SetBurnTime')[0].args[0],
      fxSymbol: burnFX.args[2],
      fxOffset: burnFX.args[1],
    },
    freezable: {
      shatterFxLevel: args(master, 'components.freezable', 'SetShatterFXLevel')[0],
      resistance: last('components.freezable', 'SetResistance')[0],
      shatterSymbol: shatterFX.args[2],
      shatterOffset: shatterFX.args[1],
    },
    tuning: master.tuning,
    brainConstants: Object.values(snapshot.declarations.brainConstants)[0],
  };
}

const instance = 'WargInstance';
const hunt = { parameters: [instance, 'WargHuntData | undefined'], returnType: 'void' };
const signatures = snapshot =>
  emitPrefabSignatures([snapshot], {
    typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      RetargetFn: { parameters: [instance], returnType: 'CombatInst | undefined' },
      KeepTargetFn: { parameters: [instance, 'CombatInst | undefined'], returnType: 'boolean' },
      OnAttacked: { parameters: [instance, '{ readonly attacker: CombatInst }'], returnType: 'void' },
      NumHoundsToSpawn: { parameters: [instance], returnType: 'number' },
      OnForceSleep_Normal: { parameters: [instance, 'readonly HoundInstance[]'], returnType: 'void' },
      OnVisibleFn_Normal: { parameters: [instance], returnType: 'void' },
      WillUnhideFn_Normal: { parameters: [instance], returnType: 'PrefabInstance | undefined' },
      OnUnhideFn_Normal: { parameters: [instance, 'PrefabInstance'], returnType: 'void' },
      PropCreationFn_Normal: { parameters: [instance], returnType: 'PrefabInstance' },
      CarcassCreationFn_Normal: { parameters: [instance, 'number'], returnType: 'PrefabInstance' },
      OnSpawnedForHunt_Normal: hunt,
      OnSave: { parameters: [instance, 'WargSaveData'], returnType: 'void' },
      OnLoad: { parameters: [instance, 'WargSaveData | undefined'], returnType: 'void' },
      GetStatus: { parameters: [instance], returnType: 'string | undefined' },
      OnDead: { parameters: [instance], returnType: 'void' },
      SpawnHounds: { parameters: [instance, 'number | undefined'], returnType: 'HoundInstance[] | undefined' },
      OnCorpseRemoved: { parameters: ['PrefabInstance'], returnType: 'void' },
      RememberFollowerCorpse: { parameters: [instance, 'PrefabInstance'], returnType: 'void' },
      ForgetFollowerCorpse: { parameters: [instance, 'PrefabInstance'], returnType: 'void' },
    },
  });

export default { prefab: 'warg', profile, config, signatures };
