import { clipSeconds } from './config-helpers.mjs';
import { entered } from './spider-profile.mjs';
import {
  attacked,
  attackedNow,
  commonTuning,
  componentMethods,
  doattack,
  houndRequires,
  houndScenarios,
  landClips,
  player,
  settle,
  waterClips,
  assertChecks,
  houndConfig,
  houndSignatures,
  reader,
  typeImports,
} from './hound-profile.mjs';
import { standardScenes } from './standard-scenes.mjs';

const { master, replay } = houndScenarios('hound', ['amphibiouscreature', 'embarker']);
const home = { id: 'home', position: [5, 0, 0], tags: ['houndmound'], noncombat: true };
const carcass = position => ({
  id: 'carcass',
  position,
  tags: ['creaturecorpse'],
  noncombat: true,
  corpse: {},
  burning: false,
});
const pet = { call: ['OnLoad', { ispet: true }] };

const profile = {
  file: 'prefabs/hound.lua',
  scenes: standardScenes('hound', {
    chains: ['combat', 'freeze', 'ignite'],
    prefabFiles: ['prefabs/hound.lua', 'prefabs/meats.lua', 'prefabs/houndstooth.lua'],
    animations: { hound: ['hound_basic.zip'], monstermeat: ['meat_monster.zip'], houndstooth: ['hounds_tooth.zip'] },
    // Its brain uses behaviours that other brains load.
    extraModules: ['behaviours/follow', 'components/lootdropper'],
  }),
  requires: houndRequires,
  typeImports,
  brainConstants: {
    'brains/houndbrain.lua': [
      'SEE_DIST',
      'MIN_FOLLOW_LEADER',
      'MAX_FOLLOW_LEADER',
      'HOUSE_MAX_DIST',
      'HOUSE_RETURN_DIST',
      'SIT_BOY_DIST',
    ],
  },
  replayAnimationSeconds: () => ({ ...clipSeconds(waterClips(), 'hound'), ...clipSeconds(landClips(), 'hound') }),
  scenarios: [
    { name: 'client', prefab: 'hound', master: false, seed: 42, componentMethods, uiStrings: true },
    master('master', 42, {
      tuning: commonTuning,
      queries: { follower: { GetLeader: 'nil' }, sleeper: { IsAsleep: true } },
      steps: [
        { save: true },
        { run: ['amphibiouscreature', 'SetEnterWaterFn', 'self'] },
        { run: ['amphibiouscreature', 'SetExitWaterFn', 'self'] },
        { event: ['newcombattarget', {}] },
        { event: ['spawnedfromhaunt', {}] },
        pet,
        { run: ['sleeper', 'SetSleepTest', 'self'] },
        { save: true },
      ],
    }),
    replay('replay-idle', 60, {
      declarations: true,
      entities: [{ ...player, position: [25, 0, 0] }],
      nearestPlayer: 'player',
      steps: [...settle, { advance: 12 }],
    }),
    replay('replay-chase', 61, {
      entities: [{ ...player, position: [8, 0, 0] }],
      steps: [
        ...settle,
        { advance: 10 },
        { advance: 38 },
        { animationDone: 'animover' },
        { advance: 5 },
        { moveTarget: ['player', 2, 0, 0] },
        { advance: 30 },
        { animationDone: 'animqueueover' },
        { advance: 10 },
      ],
    }),
    replay('replay-attacked', 62, {
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [...settle, attackedNow, attacked(), { advance: 13 }, { animationDone: 'animover' }, { advance: 5 }],
    }),
    replay('replay-attackother', 63, {
      stategraphOnly: true,
      entities: [{ ...player, position: [3, 0, 0] }],
      steps: [
        ...settle,
        { event: 'onattackother', data: { target: 'player' }, dataTargets: ['target'] },
        { advance: 1 },
      ],
    }),
    replay('replay-eat', 64, {
      actions: ['EAT'],
      actionResults: true,
      entities: [{ id: 'meat', position: [2, 0, 0], tags: ['edible_MEAT'], food: true, noncombat: true }],
      steps: [
        ...settle,
        { advance: 20 },
        { animationDone: 'animover' },
        { advance: 16 },
        { animationDone: 'animover' },
        { advance: 10 },
      ],
    }),
    replay('replay-eat-gone', 65, {
      actions: ['EAT'],
      actionResults: true,
      entities: [{ id: 'meat', position: [2, 0, 0], tags: ['edible_MEAT'], food: true, noncombat: true }],
      steps: [
        ...settle,
        { advance: 5 },
        { removeTarget: 'meat' },
        { advance: 18 },
        { animationDone: 'animover' },
        { advance: 12 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    replay('replay-chomp', 66, {
      entities: [carcass([8, 0, 0])],
      steps: [
        ...settle,
        { advance: 5 },
        { moveTarget: ['carcass', 1.5, 0, 0] },
        { advance: 25 },
        { animationDone: 'animover' },
        { advance: 80 },
        { animationDone: 'animover' },
        { advance: 5 },
      ],
    }),
    replay('replay-chomp-gone', 67, {
      stategraphOnly: true,
      entities: [carcass([1.5, 0, 0])],
      steps: [
        ...settle,
        { event: 'chomp', data: { target: 'carcass' }, dataTargets: ['target'] },
        { advance: 8 },
        { removeTarget: 'carcass' },
        { advance: 16 },
        { animationDone: 'animover' },
        { advance: 12 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    replay('replay-follow', 68, {
      leader: 'leader',
      entities: [{ id: 'leader', position: [15, 0, 0], tags: ['warg'], noncombat: true, combat: {} }],
      steps: [...settle, { advance: 10 }, { moveTarget: ['leader', 3, 0, 0] }, { advance: 20 }],
    }),
    replay('replay-leader-far', 69, {
      leader: 'leader',
      entities: [
        { id: 'leader', position: [15, 0, 0], tags: ['player'], noncombat: true, combat: {} },
        { ...player, position: [6, 0, 0] },
      ],
      steps: [...settle, { advance: 15 }],
    }),
    replay('replay-home', 70, {
      home: 'home',
      entities: [{ ...home, position: [45, 0, 0] }],
      steps: [...settle, { advance: 20 }],
    }),
    replay('replay-pet', 71, {
      setup: [pet],
      state: { isday: false },
      home: 'home',
      entities: [home],
      steps: [...settle, { run: ['sleeper', 'SetSleepTest', 'self'], capture: true }, { advance: 20 }],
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
        { advance: 2 },
      ],
    }),
    replay('replay-attack', 73, {
      stategraphOnly: true,
      entities: [{ ...player, position: [2, 0, 0] }],
      steps: [...settle, doattack, { advance: 24 }, { animationDone: 'animqueueover' }, { advance: 5 }],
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
  ],
};

function config(snapshot) {
  const { replay, calls } = reader(snapshot);
  const states = name => entered(replay(name)).join();
  assertChecks('hound', {
    'init taunts, then the brain wanders': [states('idle').startsWith('taunt,idle,run_start')],
    'a target is taunted, chased and bitten': [
      states('chase').startsWith('taunt,idle,taunt,idle,run_start,attack,idle'),
    ],
    'attacked hits, targets and shares': [
      states('attacked').startsWith('taunt,idle,hit,attack'),
      calls('attacked', 'components.combat', 'ShareTarget').length === 1,
      calls('attackother', 'components.combat', 'ShareTarget').length === 1,
    ],
    'eating commits on the bite frame': [
      states('eat').startsWith('taunt,idle,eat,eat_timeline_from_frame6,eat_chewing,eat_pst,taunt'),
      states('eat-gone') === 'taunt,idle,eat,eat_timeline_from_frame6,eat_pst,idle',
    ],
    'chomping a carcass loops': [
      states('chomp').startsWith('taunt,idle,run_start,chomp_pre,chomp_pre_timeline_from_frame6,chomp_loop,chomp_loop'),
      states('chomp-gone') === 'taunt,idle,chomp_pre,chomp_pre_timeline_from_frame6,chomp_pst,idle',
    ],
    'a lost leader is restored after .2 s': [calls('startfollowing', 'components.follower', 'SetLeader').length === 1],
  });
  return { ...houndConfig(snapshot), waterBank: 'hound_water', mutatedPrefab: 'mutatedhound' };
}

export default { prefab: 'hound', profile, config, signatures: houndSignatures };
