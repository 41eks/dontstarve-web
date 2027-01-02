import { args, clipSeconds, ops, tags, written } from './config-helpers.mjs';
import { entered } from './spider-profile.mjs';
import {
  assertChecks,
  attacked,
  attackedNow,
  componentMethods as houndMethods,
  doattack,
  houndConfig,
  houndRequires,
  houndScenarios,
  houndSignatures,
  landClips,
  player,
  reader,
  settle,
  typeImports as houndImports,
  waterClips,
} from './hound-profile.mjs';
import { standardScenes } from './standard-scenes.mjs';

const componentMethods = { ...houndMethods, leader: ['CountFollowers'] };
const typeImports = [...houndImports, ['WargletInstance', '../warglet'], ['WargletSaveData', '../warglet']];
const scenarios = houndScenarios('warglet', ['amphibiouscreature', 'embarker']);
const master = (name, seed, options) => scenarios.master(name, seed, { ...options, componentMethods });
/** `followers` answers leader:CountFollowers(). */
const replay = (name, seed, { followers = 0, queries, ...options } = {}) => ({
  ...scenarios.replay(name, seed, {
    timeAlive: 10,
    queries: { leader: { CountFollowers: followers }, ...queries },
    ...options,
  }),
  componentMethods,
  // combat.lua 73: unlike fncommon of hound.lua, the warglet leaves it at the constructor's 0.
  componentFields: { combat: { hurtsound: 'dontstarve/creatures/hound/hurt', lastwasattackedtime: 0 } },
});
const haunt = ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'];
const carcass = {
  id: 'carcass',
  position: [1.5, 0, 0],
  tags: ['creaturecorpse'],
  noncombat: true,
  corpse: {},
  burning: false,
};
const summoner = (at, options = {}) => ({ ...player, position: [at, 0, 0], ageInDays: 0, ...options });
/** SGhound's dohowl, which wargbrain's "Summon Hound" sends with HandleEvent. */
const dohowl = { event: 'dohowl' };
const howled = [{ advance: 12 }, { advance: 50 }, { animationDone: 'animover' }, { advance: 2 }];

const profile = {
  file: 'prefabs/warglet.lua',
  scenes: standardScenes('warglet', {
    chains: ['combat', 'freeze', 'ignite'],
    prefabFiles: ['prefabs/warglet.lua', 'prefabs/hound.lua', 'prefabs/meats.lua', 'prefabs/houndstooth.lua'],
    animations: { hound: ['hound_basic.zip'], monstermeat: ['meat_monster.zip'], houndstooth: ['hounds_tooth.zip'] },
    extraModules: ['behaviours/follow', 'behaviours/minperiod', 'behaviours/standstill', 'components/lootdropper'],
  }),
  // wargbrain.lua and SGhound leave these requires to the brains loaded before them.
  requires: [...houndRequires, 'behaviours/minperiod'],
  typeImports,
  brainConstants: { 'brains/wargbrain.lua': ['SEE_DIST'] },
  replayAnimationSeconds: () => ({ ...clipSeconds(waterClips(), 'warglet'), ...clipSeconds(landClips(), 'warglet') }),
  scenarios: [
    { name: 'client', prefab: 'warglet', master: false, seed: 42, componentMethods, uiStrings: true },
    master('master', 42, {
      tuning: [
        'HOUND_SPEED',
        'HOUND_SWIM_SPEED',
        'HOUND_DAMAGE',
        'HOUND_ATTACK_PERIOD',
        'HOUND_TARGET_DIST',
        'HOUND_FOLLOWER_TARGET_DIST',
        'HOUND_FOLLOWER_TARGET_KEEP',
        'HOUND_FOLLOWER_AGGRO_DIST',
        'HOUND_FOLLOWER_RETURN_DIST',
        'HOUND_FIND_CARCASS_DELAY',
        'HOUNDWHISTLE_EFFECTIVE_TIME',
        'SANITYAURA_MED',
        'WARG_SUMMONPERIOD',
        'WARG_NEARBY_PLAYERS_DIST',
        'WARGLET_HEALTH',
        'WARGLET_BASE_HOUND_AMOUNT',
        'WARGLET_MAX_HOUND_AMOUNT',
        'HAUNT_PANIC_TIME_SMALL',
      ],
      queries: { follower: { GetLeader: 'nil' }, sleeper: { IsAsleep: true }, leader: { CountFollowers: 0 } },
      steps: [
        { save: true },
        // The callbacks are fncommon's own closures over the locomotor.
        { run: ['amphibiouscreature', 'SetEnterWaterFn', 'self'] },
        { run: ['amphibiouscreature', 'SetExitWaterFn', 'self'] },
        { event: ['newcombattarget', {}] },
        { run: haunt },
        // Without `reanimated` the saved count is dropped; nothing writes that field, a claywarg's OnSave aside.
        { call: ['OnPreLoad', { max_hound_spawns: 1 }] },
        { save: true },
        { call: ['OnPreLoad', { max_hound_spawns: 1, reanimated: true }] },
        { save: true },
      ],
    }),
    // No target, so no howl: the brain wanders, without a home.
    replay('replay-idle', 60, {
      declarations: true,
      hounded: true,
      entities: [summoner(25)],
      nearestPlayer: 'player',
      steps: [...settle, { advance: 12 }],
    }),
    // The retarget's taunt, then the brain's howl, which summons; ChaseAndAttack bites.
    replay('replay-summon', 61, {
      hounded: true,
      entities: [summoner(8)],
      nearestPlayer: 'player',
      steps: [
        ...settle,
        { advance: 48 },
        ...howled,
        { advance: 5 },
        { moveTarget: ['player', 2, 0, 0] },
        { advance: 30 },
        { animationDone: 'animqueueover' },
        { advance: 10 },
      ],
    }),
    // Younger than five seconds it does not howl.
    replay('replay-young', 62, {
      hounded: true,
      timeAlive: 0,
      entities: [summoner(3)],
      nearestPlayer: 'player',
      steps: [...settle, { advance: 40 }],
    }),
    replay('replay-attacked', 63, {
      hounded: true,
      timeAlive: 0,
      entities: [summoner(3)],
      nearestPlayer: 'player',
      steps: [...settle, attackedNow, attacked(), { advance: 13 }, { animationDone: 'animover' }, { advance: 5 }],
    }),
    replay('replay-attackother', 64, {
      stategraphOnly: true,
      entities: [summoner(3)],
      steps: [
        ...settle,
        { event: 'onattackother', data: { target: 'player' }, dataTargets: ['target'] },
        { advance: 1 },
      ],
    }),
    // SGhound alone: an old player near doubles nothing for a warglet (spawn_fewer_hounds halves the four), a second one
    // counts, a ghost does not; max_hound_spawns caps the howl and pays for it, so the second howl summons none.
    replay('replay-howl', 65, {
      stategraphOnly: true,
      hounded: true,
      entities: [
        summoner(8, { ageInDays: 100 }),
        summoner(12, { id: 'other', ageInDays: 100 }),
        summoner(6, { id: 'ghost', tags: ['player', 'playerghost'], noncombat: true }),
      ],
      steps: [...settle, dohowl, ...howled, dohowl, ...howled],
    }),
    // One follower already: fewer to summon.
    replay('replay-howl-followers', 66, {
      stategraphOnly: true,
      hounded: true,
      followers: 1,
      entities: [summoner(8)],
      steps: [...settle, dohowl, ...howled],
    }),
    // dohowl in a busy state is kept in sg.mem until a howl clears it.
    replay('replay-howl-busy', 67, {
      stategraphOnly: true,
      hounded: true,
      entities: [summoner(2)],
      steps: [
        ...settle,
        doattack,
        { advance: 2 },
        dohowl,
        { advance: 22 },
        { animationDone: 'animqueueover' },
        { advance: 5 },
        dohowl,
        ...howled,
      ],
    }),
    // The bite sends chomp_power as the amount.
    replay('replay-chomp', 68, {
      entities: [carcass],
      steps: [
        ...settle,
        { advance: 25 },
        { animationDone: 'animover' },
        { advance: 80 },
        { animationDone: 'animover' },
        { advance: 5 },
      ],
    }),
    replay('replay-swim', 69, {
      timeAlive: 0,
      entities: [summoner(25)],
      nearestPlayer: 'player',
      steps: [
        ...settle,
        { ocean: true },
        { componentCall: ['amphibiouscreature', 'OnUpdate', 0] },
        { advance: 30 },
        { animationDone: 'animover' },
        { advance: 8 },
      ],
    }),
    replay('replay-hop', 72, {
      spawn: ['splash_green'],
      stategraphOnly: true,
      steps: [
        ...settle,
        { ocean: true },
        { componentCall: ['amphibiouscreature', 'OnUpdate', 0] },
        { advance: 2 },
        { goToState: 'hop_antic' },
        { ocean: false },
        { advance: 30 },
        { advance: 18 },
        { advance: 2 },
        { animationDone: 'animover' },
        { advance: 2 },
        { ocean: true },
        { goToState: 'hop_pst', data: true },
        { advance: 6 },
      ],
    }),
    replay('replay-startfollowing', 74, {
      stategraphOnly: true,
      entities: [{ id: 'warg', position: [3, 0, 0], tags: ['warg'], health: { dead: false } }],
      steps: [
        ...settle,
        { event: 'startfollowing', data: { leader: 'warg' }, dataTargets: ['leader'] },
        { event: 'stopfollowing', data: { leader: 'warg' }, dataTargets: ['leader'] },
        { advance: 8 },
      ],
    }),
    replay('replay-sleep', 75, {
      stategraphOnly: true,
      asleep: true,
      steps: [
        ...settle,
        { event: 'gotosleep' },
        { advance: 20 },
        { animationDone: 'animover' },
        { advance: 32 },
        { event: 'onwakeup' },
        { advance: 20 },
        { animationDone: 'animover' },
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
        { advance: 13 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    replay('replay-electrocute', 78, {
      stategraphOnly: true,
      steps: [
        ...settle,
        { event: 'electrocute', data: {} },
        { advance: 45 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    replay('replay-death', 79, {
      stategraphOnly: true,
      steps: [
        ...settle,
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 26 },
        { animationDone: 'animover' },
        { advance: 1 },
      ],
    }),
    // In the water death_idle is pushed after it, so no corpse state is entered on the first animover.
    replay('replay-death-water', 80, {
      stategraphOnly: true,
      steps: [
        ...settle,
        { ocean: true },
        { componentCall: ['amphibiouscreature', 'OnUpdate', 0] },
        { event: 'death', data: { cause: 'unknown' } },
        { advance: 26 },
        { animationDone: 'animover' },
        { advance: 1 },
      ],
    }),
  ],
};

function config(snapshot) {
  const { client, master, replay, calls } = reader(snapshot);
  const states = name => entered(replay(name)).join();
  const summoned = name => calls(name, 'TheWorld.components.hounded', 'SummonSpawn').length;
  const speeds = ops(master, 'components.locomotor', 'runspeed', { kind: 'write' }).map(op => op.args[0]);
  assertChecks('warglet', {
    'it is a hound that summons': [tags(client).includes('hound'), tags(client).includes('hound_summoner')],
    'the brain howls once it has lived five seconds': [
      states('summon').startsWith('taunt,idle,howl,idle'),
      !states('young').includes('howl'),
      summoned('summon') > 0,
      summoned('young') === 0,
    ],
    'a howl pays max_hound_spawns': [summoned('howl') === 3, summoned('howl-followers') < 3],
    'its graph is the hound’s': [
      states('attacked').startsWith('taunt,idle,hit,attack'),
      states('chomp').startsWith('taunt,idle,chomp_pre,chomp_pre_timeline_from_frame6,chomp_loop'),
      states('freeze') === 'taunt,idle,frozen,thaw,hit,idle',
      states('electrocute') === 'taunt,idle,electrocute,electrocute_pst,idle',
    ],
    'attacks are shared': [
      calls('attacked', 'components.combat', 'ShareTarget').length === 1,
      calls('attackother', 'components.combat', 'ShareTarget').length === 1,
    ],
    'the sea slows it and the land restores it': [speeds.length === 3, speeds[0] === speeds[2]],
  });
  return {
    ...houndConfig(snapshot),
    waterBank: 'hound_water',
    scale: args(client, 'Transform', 'SetScale')[0],
    runspeed: speeds[0],
    swimspeed: speeds[1],
    chompPower: written(master, 'inst', 'chomp_power'),
  };
}

const signatures = snapshot =>
  houndSignatures(snapshot, {
    instance: 'WargletInstance',
    imports: typeImports.filter(([name]) => !name.startsWith('Hound')),
    only: [
      'ShouldWakeUp',
      'ShouldSleep',
      'OnNewTarget',
      'retargetfn',
      'KeepTarget',
      'OnAttacked',
      'OnAttackOther',
      'GetReturnPos',
      'DoReturn',
      'OnEntitySleep',
      'OnStopDay',
      'OnSave',
      'OnPreLoad',
      'OnStartFollowing',
      'RestoreLeader',
      'OnStopFollowing',
      'NumHoundsToSpawn',
    ],
    contracts: {
      OnSave: { parameters: ['WargletInstance', 'WargletSaveData'], returnType: 'void' },
      OnPreLoad: { parameters: ['WargletInstance', 'WargletSaveData | undefined'], returnType: 'void' },
      OnStopFollowing: { parameters: ['WargletInstance'], returnType: 'void' },
      NumHoundsToSpawn: { parameters: ['WargletInstance'], returnType: 'number' },
    },
  });

export default { prefab: 'warglet', profile, config, signatures };
