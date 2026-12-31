import { args, clipSeconds, ops } from './config-helpers.mjs';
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

const { master, replay } = houndScenarios('firehound', ['amphibiouscreature', 'embarker']);
const meat = { id: 'meat', position: [2, 0, 0], tags: ['edible_MEAT'], food: true, noncombat: true };
const haunt = ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'];
/** hound.lua 654: what a haunt changes it into, one of them at random. */
const HAUNT_PREFABS = ['hound', 'icehound'];

const profile = {
  file: 'prefabs/hound.lua',
  scenes: standardScenes('firehound', {
    chains: ['combat', 'freeze'],
    prefabFiles: [
      'prefabs/hound.lua',
      'prefabs/meats.lua',
      'prefabs/houndstooth.lua',
      'prefabs/gem.lua',
      'prefabs/fire.lua',
      'prefabs/firefx_light.lua',
    ],
    animations: {
      hound: ['hound_basic.zip'],
      monstermeat: ['meat_monster.zip'],
      houndstooth: ['hounds_tooth.zip'],
      gems: ['gems.zip'],
      fire: ['fire.zip'],
    },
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
    ...clipSeconds(waterClips(), 'firehound'),
    ...clipSeconds(landClips(), 'firehound'),
  }),
  scenarios: [
    { name: 'client', prefab: 'firehound', master: false, seed: 42, componentMethods, uiStrings: true },
    master('master', 42, {
      tuning: [
        ...commonTuning,
        'FIREHOUND_HEALTH',
        'FIREHOUND_DAMAGE',
        'FIREHOUND_ATTACK_PERIOD',
        'FIREHOUND_SPEED',
        'HAUNT_CHANCE_HALF',
        'HAUNT_SMALL',
      ],
      spawnStubs: ['small_puff'],
      queries: { follower: { GetLeader: 'nil' }, sleeper: { IsAsleep: true } },
      steps: [
        { save: true },
        { event: ['newcombattarget', {}] },
        { event: ['spawnedfromhaunt', {}] },
        // health.lua OnLoad of a dead one: DoFireExplosion leaves at once.
        { event: ['death', { cause: 'file_load' }] },
        // MakeHauntableChangePrefab: above HAUNT_CHANCE_HALF the haunt fails, below it DoChangePrefab picks a prefab.
        { run: haunt, random: 0.9 },
        { run: haunt, random: 0.1 },
        { call: ['OnLoad', { ispet: true }] },
        { save: true },
      ],
    }),
    // DoFireExplosion's drops, for the range of the random burn time and propagator.
    { name: 'houndfire-client', prefab: 'houndfire', master: false, seed: 42, uiStrings: true },
    ...[42, 43, 44].map(seed => ({
      name: `houndfire-${seed}`,
      prefab: 'houndfire',
      master: true,
      seed,
      uiStrings: true,
    })),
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
    replay('replay-eat', 64, {
      actions: ['EAT'],
      actionResults: true,
      entities: [meat],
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
      entities: [meat],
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
    replay('replay-attack', 73, {
      stategraphOnly: true,
      entities: [{ ...player, position: [2, 0, 0] }],
      steps: [...settle, doattack, { advance: 24 }, { animationDone: 'animqueueover' }, { advance: 5 }],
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
    // Neither burnable nor propagator: the shock cannot set it alight.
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
      spawn: ['houndfire'],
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

/** One value over the houndfire recordings, as [lowest, highest]. */
const range = values => [Math.min(...values), Math.max(...values)];

function config(snapshot) {
  const { client, master, replay, calls, spawned, ...recordings } = reader(snapshot);
  const states = name => entered(replay(name)).join();
  const fires = [42, 43, 44].map(seed => recordings[`houndfire-${seed}`]);
  const burnTimes = fires.map(fire => args(fire, 'components.burnable', 'SetBurnTime')[0]);
  const drops = calls('death', 'components.lootdropper', 'SpawnLootPrefab').map(([prefab]) => prefab);
  const explosion = replay('death').replay.operations.filter(
    op => op.name === 'PlaySound' && op.args[0].endsWith('_explo'),
  );
  const haunts = ops(master, 'global', 'SpawnPrefab', { entity: 0 }).map(op => op.args[0]);
  assertChecks('firehound', {
    'it has no fire of its own': [
      ops(master, 'components.burnable', 'SetBurnTime').length === 0,
      states('electrocute') === 'taunt,idle,electrocute,electrocute_pst,idle',
    ],
    'the graph and brain are the hound’s': [
      states('idle').startsWith('taunt,idle,run_start'),
      states('chase').startsWith('taunt,idle,taunt,idle,run_start,attack,idle'),
      states('attacked').startsWith('taunt,idle,hit,attack'),
      states('eat').startsWith('taunt,idle,eat,eat_timeline_from_frame6,eat_chewing,eat_pst,taunt'),
      states('attack') === 'taunt,idle,attack,idle',
      states('freeze') === 'taunt,idle,frozen,thaw,hit,idle',
    ],
    'death drops three fires, unless it was loaded dead': [
      states('death') === 'taunt,idle,death',
      drops.join() === 'houndfire,houndfire,houndfire',
      explosion.length === 1,
      ops(master, 'components.lootdropper', 'SpawnLootPrefab').length === 0,
    ],
    'one of the two haunts changes it, with a puff': [
      haunts[0] === 'small_puff',
      haunts.length === 2,
      HAUNT_PREFABS.includes(haunts[1]),
    ],
    'houndfire burns 6 to 12 seconds': [burnTimes.every(time => time >= 6 && time <= 12)],
  });
  const [fire] = fires;
  return {
    ...houndConfig(snapshot),
    hauntPrefabs: HAUNT_PREFABS,
    explosion: { sound: explosion[0].args[0], prefab: drops[0], count: drops.length },
    houndfire: {
      prefab: 'houndfire',
      // 6 + math.random() * 6 (hound.lua 858).
      burnTime: { base: 6, variance: 6 },
      recordedBurnTimes: range(burnTimes),
      fxLevel: args(fire, 'components.burnable', 'SetFXLevel')[0],
      physics: {
        mass: args(fire, 'Physics', 'SetMass')[0],
        radius: args(fire, 'Physics', 'SetSphere')[0],
      },
    },
  };
}

export default { prefab: 'firehound', profile, config, signatures: houndSignatures };
