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
  assertChecks,
  houndConfig,
  houndSignatures,
  reader,
  typeImports,
} from './hound-profile.mjs';
import { standardScenes } from './standard-scenes.mjs';

const { master, replay } = houndScenarios('moonhound');
const tuning = [
  ...commonTuning,
  'MOONHOUND_HEALTH',
  'MOONHOUND_DAMAGE',
  'MOONHOUND_ATTACK_PERIOD',
  'MOONHOUND_SPEED',
  'MOONHOUND_AGGRO_DIST',
  'MOONHOUND_RETURN_DIST',
  'MOONHOUND_FREEZE_WEAR_OFF_TIME',
  'GARGOYLE_REANIMATE_DELAY',
];
/** A charging moonbase: moonbase.lua has a workable and a timer and no combat. */
const base = (position, charging = true) => ({
  id: 'base',
  position,
  tags: ['moonbase'],
  noncombat: true,
  workable: 'HAMMER',
  worked: true,
  timers: charging ? ['mooncharge'] : [],
});
/** moonbeastspawner.lua DoSpawn tracks the moonbase on what it spawns. */
const track = { componentCall: ['entitytracker', 'TrackEntity', 'moonbase', 'base'] };

const profile = {
  file: 'prefabs/hound.lua',
  scenes: standardScenes('moonhound', {
    chains: ['combat', 'freeze', 'ignite'],
    prefabFiles: ['prefabs/hound.lua', 'prefabs/meats.lua', 'prefabs/houndstooth.lua'],
    animations: { hound: ['hound_basic.zip'], monstermeat: ['meat_monster.zip'], houndstooth: ['hounds_tooth.zip'] },
    // Its brain uses behaviours that other brains load.
    extraModules: ['behaviours/follow', 'components/lootdropper'],
  }),
  requires: houndRequires,
  typeImports,
  brainConstants: {
    'brains/moonbeastbrain.lua': [
      'WORK_DIST',
      'LOST_DIST',
      'RETURN_DIST',
      'BASE_DIST',
      'LOST_TIME',
      'AGGRO_TIME',
      'PETRIFY_TIME',
      'PETRIFY_TIME_VAR',
    ],
  },
  replayAnimationSeconds: () => clipSeconds(landClips(), 'moonhound'),
  scenarios: [
    { name: 'client', prefab: 'moonhound', master: false, seed: 42, componentMethods, uiStrings: true },
    master('master', 42, {
      tuning,
      steps: [{ save: true }, { run: ['sleeper', 'SetSleepTest', 'self'] }],
      queries: { entitytracker: { GetEntity: 'nil' }, follower: { GetLeader: 'nil' } },
    }),
    replay('replay-charge', 60, {
      declarations: true,
      entities: [base([10, 0, 0])],
      spawn: ['mining_fx'],
      steps: [
        track,
        ...settle,
        { advance: 5 },
        { moveTarget: ['base', 2, 0, 0] },
        { advance: 32 },
        { animationDone: 'animqueueover' },
        { advance: 10 },
      ],
    }),
    replay('replay-charge-taunt', 61, {
      entities: [base([2, 0, 0])],
      spawn: ['mining_fx'],
      steps: [track, ...settle, { random: 0.2 }, { advance: 49 }, { animationDone: 'animqueueover' }, { advance: 5 }],
    }),
    replay('replay-chase', 62, {
      entities: [base([5, 0, 0]), { ...player, position: [8, 0, 0] }],
      steps: [
        track,
        ...settle,
        attackedNow,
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
    replay('replay-attacked', 63, {
      entities: [base([2, 0, 0]), { ...player, position: [2, 0, 1] }],
      spawn: ['mining_fx'],
      steps: [
        track,
        ...settle,
        attackedNow,
        attacked(),
        { advance: 13 },
        { animationDone: 'animover' },
        { advance: 40 },
      ],
    }),
    replay('replay-aggro-dist', 64, {
      entities: [base([16, 0, 0]), { ...player, position: [5, 0, 0] }],
      steps: [track, ...settle, { advance: 8 }],
    }),
    replay('replay-lost', 65, { steps: [...settle, { advance: 160 }] }),
    replay('replay-petrify', 66, {
      entities: [base([5, 0, 0], false)],
      spawn: ['gargoyle_'],
      steps: [track, ...settle, { advance: 60 }],
    }),
    replay('replay-force-petrify', 67, {
      entities: [base([5, 0, 0], false)],
      spawn: ['gargoyle_'],
      steps: [
        track,
        { advance: 1 },
        { brainCall: 'ForcePetrify' },
        { advance: 38 },
        { animationDone: 'animover' },
        { advance: 10 },
      ],
    }),
    replay('replay-wall', 68, {
      entities: [
        base([5, 0, 0]),
        { id: 'wall', position: [1, 0, 0], tags: ['wall', '_combat', '_health'], health: { dead: false } },
        {
          id: 'bones',
          position: [0, 0, 1],
          tags: ['playerskeleton', 'HAMMER_workable'],
          noncombat: true,
          workable: 'HAMMER',
          worked: true,
        },
      ],
      steps: [track, ...settle, { advance: 20 }],
    }),
    replay('replay-reanimate', 69, {
      stategraphOnly: true,
      steps: [
        { goToState: 'reanimate', data: { anim: 'atk_reanimate' } },
        { advance: 30 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    replay('replay-reanimate-dead', 70, {
      stategraphOnly: true,
      steps: [
        { goToState: 'reanimate', data: { anim: 'death', frame: 14, dead: true } },
        { event: 'death', data: {} },
        { advance: 30 },
      ],
    }),
    replay('replay-attack', 71, {
      stategraphOnly: true,
      entities: [{ ...player, position: [2, 0, 0] }],
      steps: [...settle, doattack, { advance: 24 }, { animationDone: 'animqueueover' }, { advance: 5 }],
    }),
    replay('replay-attack-taunt', 72, {
      stategraphOnly: true,
      entities: [{ ...player, position: [2, 0, 0] }],
      steps: [
        ...settle,
        { random: 0.2 },
        doattack,
        { advance: 24 },
        { animationDone: 'animqueueover' },
        { advance: 1 },
        { random: 0.5 },
        { advance: 39 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    replay('replay-run', 73, {
      stategraphOnly: true,
      steps: [
        ...settle,
        { locomotor: ['RunInDirection', 0] },
        { advance: 12 },
        { locomotor: ['Stop'] },
        { advance: 8 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    replay('replay-startle', 74, { stategraphOnly: true, steps: [...settle, { event: 'startle' }, { advance: 34 }] }),
    replay('replay-whistle', 75, {
      stategraphOnly: true,
      entities: [{ ...player, position: [5, 0, 0] }],
      steps: [
        ...settle,
        { event: 'heardwhistle', data: { musician: 'player' }, dataTargets: ['musician'] },
        { advance: 23 },
        { animationDone: 'animover' },
        { advance: 23 },
        { animationDone: 'animover' },
        { advance: 23 },
        { animationDone: 'animover' },
        { advance: 2 },
      ],
    }),
    replay('replay-sleep', 76, {
      stategraphOnly: true,
      steps: [
        ...settle,
        { event: 'gotosleep' },
        { advance: 17 },
        { animationDone: 'animover' },
        { advance: 47 },
        { event: 'onwakeup' },
        { advance: 27 },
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
    replay('replay-moontransformed', 80, {
      stategraphOnly: true,
      entities: [{ id: 'old', position: [0, 0, 0], tags: ['hound'], prefab: 'firehound' }],
      spawn: ['small_puff'],
      steps: [...settle, { event: 'moontransformed', data: { old: 'old' }, dataTargets: ['old'] }, { advance: 2 }],
    }),
    replay('replay-moontransformed-hound', 81, {
      stategraphOnly: true,
      entities: [{ id: 'old', position: [0, 0, 0], tags: ['hound'], prefab: 'hound' }],
      steps: [...settle, { event: 'moontransformed', data: { old: 'old' }, dataTargets: ['old'] }, { advance: 2 }],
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
  ],
};

function config(snapshot) {
  const { replay, calls, spawned } = reader(snapshot);
  const states = name => entered(replay(name)).join();
  assertChecks('moonhound', {
    'the raid leashes to the base and works it': [
      states('charge') === 'taunt,idle,run_start,workmoonbase,idle,workmoonbase',
      states('charge-taunt') === 'taunt,idle,workmoonbase,taunt',
      spawned('charge').includes('mining_fx'),
    ],
    'attacked hits, targets and shares': [
      states('attacked').startsWith('taunt,idle,hit,attack'),
      calls('attacked', 'components.combat', 'ShareTarget').length === 1,
    ],
    'a lost base kills it after five seconds': [calls('lost', 'components.health', 'Kill').length >= 1],
    'the end of the charge petrifies it': [
      spawned('petrify').some(name => name.startsWith('gargoyle_hound')),
      spawned('force-petrify').some(name => name.startsWith('gargoyle_hound')),
    ],
    'it attacks walls and destroys skeletons': [
      calls('wall', 'components.combat', 'DoAttack').length === 1,
      replay('wall').replay.operations.some(op => op.target === 'target.bones.workable'),
    ],
    'reanimate taunts, or dies with the dead pose': [
      states('reanimate') === 'taunt,reanimate,taunt',
      states('reanimate-dead') === 'taunt,reanimate,death',
    ],
    'attack, howl, startle, sleep, freeze, electrocute, death': [
      states('attack') === 'taunt,idle,attack,idle',
      states('attack-taunt') === 'taunt,idle,attack,taunt,idle',
      states('whistle') === 'taunt,idle,howl,howl,howl,idle',
      states('startle') === 'taunt,idle,startle,idle',
      states('sleep') === 'taunt,idle,sleep,sleeping,wake,idle',
      states('freeze') === 'taunt,idle,frozen,thaw,hit,idle',
      states('electrocute') === 'taunt,idle,electrocute,electrocute_pst,idle',
      states('death') === 'taunt,idle,death',
    ],
    'transforming taunts, puffing unless it was a hound': [
      spawned('moontransformed').join() === 'small_puff',
      spawned('moontransformed-hound').length === 0,
      states('moontransformed') === 'taunt,idle,taunt',
    ],
  });
  return { ...houndConfig(snapshot), gargoyles: ['gargoyle_houndatk', 'gargoyle_hounddeath'] };
}

export default { prefab: 'moonhound', profile, config, signatures: houndSignatures };
