import { clipSeconds, firstArgs, ops, tags } from './config-helpers.mjs';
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

const { master, replay } = houndScenarios('icehound', ['amphibiouscreature', 'embarker']);
const meat = { id: 'meat', position: [2, 0, 0], tags: ['edible_MEAT'], food: true, noncombat: true };
const haunt = ['hauntable', 'SetOnHauntFn', 'self', 'tagged:playerghost'];
/** hound.lua 689: what a haunt changes it into, one of them at random. */
const HAUNT_PREFABS = ['firehound', 'hound'];

const profile = {
  file: 'prefabs/hound.lua',
  scenes: standardScenes('icehound', {
    chains: ['combat', 'ignite'],
    prefabFiles: [
      'prefabs/hound.lua',
      'prefabs/meats.lua',
      'prefabs/houndstooth.lua',
      'prefabs/gem.lua',
      'prefabs/shatter.lua',
    ],
    animations: {
      hound: ['hound_basic.zip'],
      monstermeat: ['meat_monster.zip'],
      houndstooth: ['hounds_tooth.zip'],
      gems: ['gems.zip'],
      frozen_shatter: ['frozen_shatter.zip'],
    },
    // Its death chills whoever is within 4.
    attackerComponents: ['freezable'],
    calls: { freezable: ['AddColdness', 'Freeze'] },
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
    ...clipSeconds(waterClips(), 'icehound'),
    ...clipSeconds(landClips(), 'icehound'),
  }),
  scenarios: [
    { name: 'client', prefab: 'icehound', master: false, seed: 42, componentMethods, uiStrings: true },
    master('master', 42, {
      tuning: [
        ...commonTuning,
        'ICEHOUND_HEALTH',
        'ICEHOUND_DAMAGE',
        'ICEHOUND_ATTACK_PERIOD',
        'ICEHOUND_SPEED',
        'HAUNT_CHANCE_HALF',
        'HAUNT_SMALL',
      ],
      spawnStubs: ['small_puff'],
      queries: { follower: { GetLeader: 'nil' }, sleeper: { IsAsleep: true } },
      steps: [
        { save: true },
        { event: ['newcombattarget', {}] },
        { event: ['spawnedfromhaunt', {}] },
        // health.lua OnLoad of a dead one: DoIceExplosion leaves at once.
        { event: ['death', { cause: 'file_load' }] },
        // MakeHauntableChangePrefab: above HAUNT_CHANCE_HALF the haunt fails, below it DoChangePrefab picks a prefab.
        { run: haunt, random: 0.9 },
        { run: haunt, random: 0.1 },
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
      // DoIceExplosion chills what stands within 4: not the one further off, nor an FX.
      entities: [
        { ...player, position: [3, 0, 0], tags: [...player.tags, 'freezable'], freezable: true },
        { id: 'far', position: [5, 0, 0], tags: ['freezable'], freezable: true, noncombat: true },
        { id: 'fx', position: [1, 0, 0], tags: ['freezable', 'FX'], freezable: true, noncombat: true },
      ],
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
  const death = replay('death').replay.operations;
  const [explosion] = death.filter(op => op.name === 'PlaySound' && op.args[0].endsWith('_explo'));
  const [query] = death.filter(op => op.name === 'FindEntities' && op.source.file === 'prefabs/hound.lua');
  const chilled = death.filter(op => op.name === 'AddColdness');
  const [, , shatterSymbol] = calls('death', 'components.freezable', 'AddShatterFX')[0];
  const haunts = ops(master, 'global', 'SpawnPrefab', { entity: 0 }).map(op => op.args[0]);
  assertChecks('icehound', {
    'it cannot be frozen': [
      !firstArgs(ops(master, 'inst', 'AddComponent')).includes('freezable'),
      !tags(client).includes('freezable'),
    ],
    'the graph and brain are the hound’s': [
      states('idle').startsWith('taunt,idle,run_start'),
      states('chase').startsWith('taunt,idle,taunt,idle,run_start,attack,idle'),
      states('attacked').startsWith('taunt,idle,hit,attack'),
      states('eat').startsWith('taunt,idle,eat,eat_timeline_from_frame6,eat_chewing,eat_pst,taunt'),
      states('attack') === 'taunt,idle,attack,idle',
      states('electrocute') === 'taunt,idle,electrocute,electrocute_pst,idle',
    ],
    'death shatters once and chills what is near, unless it was loaded dead': [
      states('death') === 'taunt,idle,death',
      calls('death', 'components.freezable', 'SpawnShatterFX').length === 1,
      calls('death', 'inst', 'RemoveComponent').join() === 'freezable',
      chilled.map(op => op.target).join() === 'target.player.freezable',
      ops(master, 'components.freezable', 'SpawnShatterFX').length === 0,
    ],
    'one of the two haunts changes it, with a puff': [
      haunts[0] === 'small_puff',
      haunts.length === 2,
      HAUNT_PREFABS.includes(haunts[1]),
    ],
  });
  return {
    ...houndConfig(snapshot),
    hauntPrefabs: HAUNT_PREFABS,
    explosion: {
      sound: explosion.args[0],
      shatterSymbol,
      shatterFxLevel: calls('death', 'components.freezable', 'SetShatterFXLevel')[0][0],
      radius: query.args[0].radius,
      mustTags: query.args[0].must,
      cantTags: query.args[0].cant,
      coldness: chilled[0].args[0],
    },
  };
}

export default { prefab: 'icehound', profile, config, signatures: houndSignatures };
