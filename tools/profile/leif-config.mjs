import {
  assertChecks,
  attacked,
  done,
  leifConfig,
  leifScenarios,
  leifSource,
  near,
  reader,
  signatures,
  tuning,
} from './leif-profile.mjs';
import { standardScenes } from './standard-scenes.mjs';

const { master, replay } = leifScenarios('leif');

/**
 * prefabs/leif.lua normal_fn: the tree guard of the evergreens. It is slow and hits hard, chases whoever hit it, breaks
 * the walls in its way and turns back into a tree to sleep.
 */
const profile = {
  ...leifSource,
  scenes: standardScenes('leif', {
    chains: ['combat', 'freeze', 'ignite', 'sinking'],
    // Until it has been washed ashore.
    sinkFor: 400,
    // Its fire goes out 409 ticks after it was lit.
    burnFor: 480,
    prefabFiles: ['prefabs/leif.lua', 'prefabs/livinglog.lua', 'prefabs/meats.lua'],
    animations: {
      leif: ['leif_walking.zip', 'leif_actions.zip', 'leif_attacks.zip', 'leif_idles.zip'],
      livinglog: ['livinglog.zip'],
      monstermeat: ['meat_monster.zip'],
    },
    extraModules: [
      'components/lootdropper',
      'behaviours/chaseandattack',
      'behaviours/runaway',
      'behaviours/wander',
      'behaviours/doaction',
      'behaviours/attackwall',
    ],
  }),
  scenarios: [
    { name: 'client', prefab: 'leif', master: false, seed: 42, uiStrings: true },
    master('master', 42, {
      tuning,
      steps: [
        { save: true },
        { event: ['attacked', { attacker: 'tagged:player' }] },
        { field: ['sanityaura', 'aurafn', 'self'] },
        { run: ['burnable', 'SetOnBurntFn', 'self'] },
        { run: ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'] },
        // evergreens.lua spawn_leif's sizes.
        { call: ['SetLeifScale', 0.7] },
        { save: true },
        { call: ['SetLeifScale', 1] },
        { save: true },
        { call: ['OnPreLoad', { leifscale: 1.25 }] },
        { call: ['OnLoad', { houndfriend: true }] },
        { save: true },
      ],
    }),
    // color = .5 + math.random() * .5.
    master('master-2', 43),
    master('master-3', 44),
    // Asleep and hibernating, as one saved in a set piece.
    master('asleep', 45, {
      queries: { sleeper: { IsAsleep: true, IsHibernating: true } },
      steps: [{ call: ['OnLoad', { hibernate: true, sleep_time: 3.5, sleeping: true }] }, { save: true }],
    }),
    // Nobody hit it: it wanders, stepping forward only for frames 11 to 17 of walk_pre.
    replay('replay-wander', 60, {
      declarations: true,
      steps: [{ advance: 98 }, done('animover'), { advance: 106 }, done('animqueueover'), { advance: 3 }],
    }),
    // Hit by someone in reach: hit, then the attack its brain asks for, whose blow lands at frame 25.
    replay('replay-fight', 61, {
      entities: [near],
      steps: [{ advance: 2 }, attacked(), { advance: 80 }, done('animover'), { advance: 60 }],
    }),
    // A wall in front of it, out of combat.
    replay('replay-wall', 62, {
      entities: [
        {
          id: 'wall',
          prefab: 'wall_stone',
          position: [1.5, 0, 0],
          tags: ['wall', '_combat', '_health'],
          health: { dead: false },
        },
      ],
      steps: [{ advance: 80 }],
    }),
    // LEIF_HIT_RECOVERY: a second blow within 1.5 seconds does not stagger it.
    replay('replay-attacked', 63, {
      stategraphOnly: true,
      entities: [{ ...near, position: [20, 0, 0] }],
      steps: [
        { advance: 1 },
        attacked(),
        { advance: 18 },
        done('animover'),
        { advance: 3 },
        attacked(),
        { advance: 30 },
        attacked(),
        { advance: 18 },
        done('animover'),
        { advance: 2 },
      ],
    }),
    // It turns into a tree; a blow wakes it.
    replay('replay-sleep', 64, {
      stategraphOnly: true,
      entities: [{ ...near, position: [20, 0, 0] }],
      steps: [
        { advance: 1 },
        { event: 'gotosleep' },
        { advance: 45 },
        { event: 'onwakeup' },
        { advance: 50 },
        done('animover'),
        { advance: 2 },
        { event: 'gotosleep' },
        { advance: 10 },
        attacked(),
        { advance: 5 },
      ],
    }),
    // evergreens.lua spawn_leif.
    replay('replay-spawn', 65, {
      stategraphOnly: true,
      steps: [{ goToState: 'spawn' }, { advance: 45 }, done('animover'), { advance: 2 }],
    }),
    // winter_tree.lua's: no facing until it moves on.
    replay('replay-spawn-wintertree', 66, {
      stategraphOnly: true,
      steps: [
        { goToState: 'spawn_from_wintertree' },
        { advance: 45 },
        done('animover'),
        { advance: 5 },
        { goToState: 'spawn_from_wintertree' },
        { advance: 20 },
        { goToState: 'hit' },
        { advance: 2 },
      ],
    }),
    replay('replay-freeze', 67, {
      stategraphOnly: true,
      freezable: { IsFrozen: true, IsThawing: false },
      steps: [
        { advance: 1 },
        { event: 'freeze' },
        { advance: 10 },
        { event: 'onthaw' },
        { advance: 10 },
        { event: 'unfreeze' },
        { advance: 18 },
        done('animover'),
        { advance: 2 },
      ],
    }),
    // sg.mem.burn_on_electrocute.
    replay('replay-electrocute', 68, {
      stategraphOnly: true,
      entities: [{ ...near, position: [20, 0, 0], electricattacks: true }],
      steps: [{ advance: 1 }, attacked({ stimuli: 'electric' }), { advance: 22 }, done('animover'), { advance: 2 }],
    }),
    // No event of SGLeif enters panic; it ends once the fire is out.
    replay('replay-panic', 69, {
      stategraphOnly: true,
      steps: [{ advance: 1 }, { goToState: 'panic' }, { advance: 14 }],
    }),
    replay('replay-death', 70, {
      stategraphOnly: true,
      steps: [{ advance: 1 }, { event: 'death', data: { cause: 'unknown' } }, { advance: 40 }],
    }),
  ],
};

function config(snapshot) {
  const { states, plays, calls, ticks } = reader(snapshot);
  assertChecks(snapshot.prefab, {
    'wanders: walk_start, walk, walk_stop': [states('wander') === 'idle,idle,walk_start,walk,walk,walk_stop,idle'],
    'hit by someone, it targets them and strikes at frame 25': [
      states('fight') === 'idle,hit,attack,idle,attack',
      JSON.stringify(calls('fight', 'components.combat', 'DoAttack')) === JSON.stringify([['player']]),
      ticks('fight', 'components.combat', 'DoAttack')[0] === 59,
    ],
    'attacks a wall in front of it': [
      states('wall') === 'idle,attack',
      JSON.stringify(calls('wall', 'components.combat', 'DoAttack')) === JSON.stringify([['wall']]),
    ],
    'a blow within the hit recovery does not stagger it': [states('attacked') === 'idle,hit,idle,hit,idle'],
    'sleeps as a tree and wakes when hit': [
      states('sleep') === 'idle,sleeping,wake,idle,sleeping,wake',
      plays('sleep').includes('Play transform_tree'),
    ],
    'spawn, freeze, electrocute, panic, death': [
      states('spawn') === 'idle,spawn,idle',
      states('spawn-wintertree') === 'idle,spawn_from_wintertree,idle_nofaced,spawn_from_wintertree,hit',
      states('freeze') === 'idle,frozen,thaw,hit,idle',
      states('electrocute') === 'idle,electrocute,electrocute_pst,idle',
      states('panic') === 'idle,panic,idle',
      states('death') === 'idle,death',
    ],
  });
  return leifConfig(snapshot);
}

export default { prefab: 'leif', profile, config, signatures };
