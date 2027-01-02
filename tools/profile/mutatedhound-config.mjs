import { clipSeconds, ops, tags } from './config-helpers.mjs';
import { entered } from './spider-profile.mjs';
import {
  assertChecks,
  attacked,
  attackedNow,
  commonTuning,
  componentMethods,
  doattack,
  houndConfig,
  houndRequires,
  houndScenarios,
  houndSignatures,
  landClips,
  player,
  reader,
  settle,
  typeImports,
  waterClips,
} from './hound-profile.mjs';
import { standardScenes } from './standard-scenes.mjs';

const { master, replay } = houndScenarios('mutatedhound', ['amphibiouscreature', 'embarker']);
const meat = { id: 'meat', position: [2, 0, 0], tags: ['edible_MEAT'], food: true, noncombat: true };
const carcass = { id: 'carcass', position: [3, 0, 0], tags: ['creaturecorpse'], corpse: {}, noncombat: true };
const haunt = ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'];

const profile = {
  file: 'prefabs/hound.lua',
  scenes: standardScenes('mutatedhound', {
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
  replayAnimationSeconds: () => ({
    ...clipSeconds(waterClips(), 'mutatedhound'),
    ...clipSeconds(landClips(), 'mutatedhound'),
  }),
  scenarios: [
    { name: 'client', prefab: 'mutatedhound', master: false, seed: 42, componentMethods, uiStrings: true },
    master('master', 42, {
      tuning: [
        ...commonTuning,
        'MUTATEDHOUND_HEALTH',
        'MUTATEDHOUND_DAMAGE',
        'MUTATEDHOUND_ATTACK_PERIOD',
        'HAUNT_COOLDOWN_MEDIUM',
        'HAUNT_PANIC_TIME_SMALL',
        'HAUNT_SMALL',
      ],
      queries: { follower: { GetLeader: 'nil' }, sleeper: { IsAsleep: true } },
      steps: [
        { save: true },
        { event: ['newcombattarget', {}] },
        // MakeHauntablePanic: no morphlist, so a haunt always panics it.
        { run: haunt },
        { call: ['OnLoad', { ispet: true }] },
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
      nearestPlayer: 'player',
      steps: [
        ...settle,
        { advance: 48 },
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
      nearestPlayer: 'player',
      steps: [...settle, attackedNow, attacked(), { advance: 13 }, { animationDone: 'animover' }, { advance: 5 }],
    }),
    // ismutated: neither the carcass nor the meat is of interest to its brain.
    replay('replay-food-ignored', 64, {
      actions: ['EAT'],
      actionResults: true,
      entities: [meat, carcass],
      steps: [...settle, { advance: 30 }],
    }),
    // IsValidTarget: the nearest is a mutantdominant (the crystal-crested buzzard), so the player is targeted.
    replay('replay-dominant', 65, {
      entities: [
        { id: 'buzzard', position: [3, 0, 0], tags: ['_combat', '_health', 'mutantdominant'], health: { dead: false } },
        { ...player, position: [8, 0, 0] },
      ],
      nearestPlayer: 'player',
      steps: [...settle, { advance: 48 }, { animationDone: 'animover' }, { advance: 5 }],
    }),
    // combat.hurtsound is the one fncommon set, before fnmutated took sounds_mutated.
    replay('replay-startle', 66, {
      stategraphOnly: true,
      steps: [...settle, { event: 'startle' }, { advance: 32 }, { animationDone: 'animover' }, { advance: 2 }],
    }),
    replay('replay-attack', 73, {
      stategraphOnly: true,
      entities: [{ ...player, position: [2, 0, 0] }],
      steps: [...settle, doattack, { advance: 24 }, { animationDone: 'animqueueover' }, { advance: 5 }],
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
  const { client, master, replay, calls } = reader(snapshot);
  const states = name => entered(replay(name)).join();
  const sounds = name => calls(name, 'SoundEmitter', 'PlaySound').map(([path]) => path);
  assertChecks('mutatedhound', {
    'it is lunar_aligned and soulless': [tags(client).includes('lunar_aligned'), tags(client).includes('soulless')],
    'the graph is the hound’s': [
      states('idle').startsWith('taunt,idle,run_start'),
      states('chase').startsWith('taunt,idle,taunt,idle,run_start,attack,idle'),
      states('attacked').startsWith('taunt,idle,hit,attack'),
      states('attack') === 'taunt,idle,attack,idle',
      states('freeze') === 'taunt,idle,frozen,thaw,hit,idle',
      states('electrocute') === 'taunt,idle,electrocute,electrocute_pst,idle',
      states('death') === 'taunt,idle,death',
    ],
    'it neither eats nor chomps': [!/eat|chomp/.test(states('food-ignored'))],
    'a mutantdominant is no target': [states('dominant').startsWith('taunt,idle,taunt')],
    'its voice is sounds_mutated, but the startle and sleep are the hound’s': [
      sounds('attack').some(path => path === 'turnoftides/creatures/together/mutated_hound/attack'),
      sounds('death').some(path => path === 'turnoftides/creatures/together/mutated_hound/death'),
      sounds('startle').some(path => path === 'dontstarve/creatures/hound/hurt'),
    ],
    'a haunt panics it': [
      ops(master, 'components.hauntable', 'panic', { kind: 'write' }).some(op => op.args[0] === true),
      ops(master, 'global', 'SpawnPrefab', { entity: 0 }).length === 0,
    ],
  });
  return houndConfig(snapshot);
}

export default { prefab: 'mutatedhound', profile, config, signatures: houndSignatures };
