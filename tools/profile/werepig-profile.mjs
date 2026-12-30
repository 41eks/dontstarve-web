import { bankClips } from './config-helpers.mjs';

/** What pigman.lua's SetWerePig (SGwerepig, werepigbrain) and its moonpig (SGmoonpig, moonbeastbrain) share. */

/** The archives of pigman.lua's assets that hold clips of the pigman bank. */
export const archives = [
  'ds_pig_basic',
  'ds_pig_actions',
  'ds_pig_attacks',
  'ds_pig_elite',
  'ds_pig_boat_jump',
  'werepig_basic',
  'werepig_actions',
  'ds_pig_parasite_death',
  'merm_actions',
  'pigman_yotb',
];
export const pigClips = () => new Map(archives.flatMap(name => [...bankClips(`anim/${name}.zip`, 'pigman')]));

/** A character a werepig can target. */
export const player = {
  id: 'player',
  tags: ['_combat', '_health', 'character', 'player'],
  health: { dead: false },
};

/** What a replay of either werepig graph takes: open ground by day, math.random() at .5, no other entities. */
export const werepigReplay = ({
  state,
  spawn = [],
  freezable,
  asleep = false,
  players = [],
  queries,
  spawnComponents,
  ...options
}) => ({
  players,
  uiStrings: true, // componentutil.lua reads UI labels
  instanceMethods: ['GetCurrentTileType'], // worldtiledefs.lua PlayFootstep
  state: { isday: true, isspring: false, time: 0.5, ...state },
  queries: {
    freezable: freezable ?? { IsFrozen: false, IsThawing: false },
    sleeper: { IsAsleep: asleep, IsInDeepSleep: false },
    drownable: { GetFallingReason: 'nil' },
    inventory: { IsInsulated: false, EquipHasTag: false },
    locomotor: { TempGroundTile: 'nil' },
    ...queries,
  },
  componentFields: { combat: { lastwasattackedtime: 0 } }, // combat.lua 73
  engineObjects: { AnimState: ['Resume'] },
  spawnStubs: ['electrocute_fx', ...spawn],
  ...(spawnComponents ? { spawnComponents } : {}),
  animationFrames: Object.fromEntries([...pigClips()].map(([clip, { entries }]) => [clip, entries[0].frames])),
  replay: {
    world: true,
    scheduler: true,
    combat: true,
    hitRange: 3,
    locomotorUpdates: true,
    random: 0.5,
    startTick: 300,
    requires: ['componentutil', 'physics', 'mathutil', 'components/combat_replica'],
    entities: [],
    ...options,
  },
});

export const over = (name = 'animover') => ({ animationDone: name });
export const attacked = (attacker = 'player') => ({
  event: 'attacked',
  data: { attacker, damage: 10 },
  dataTargets: ['attacker'],
});
export const doattack = { event: 'doattack', data: { target: 'player' }, dataTargets: ['target'] };
/** combat.lua GetAttacked stamps it; the replay's events reach only the graph and the prefab. */
export const attackedNow = { componentField: ['combat', 'lastwasattackedtime', 'now'] };

/** The states both graphs have, driven without a brain. `settle` brings the graph to idle. */
export const sharedStates = (replay, seed, settle) => [
  replay('replay-run', seed, {
    stategraphOnly: true,
    steps: [
      ...settle,
      { locomotor: ['RunInDirection', 0] },
      { advance: 3 },
      over(),
      { advance: 32 },
      { locomotor: ['Stop'] },
      { advance: 8 },
      over(),
      { advance: 2 },
    ],
  }),
  replay('replay-attack', seed + 1, {
    stategraphOnly: true,
    entities: [{ ...player, position: [2, 0, 0] }],
    steps: [...settle, doattack, { advance: 30 }, over('animqueueover'), { advance: 5 }],
  }),
  replay('replay-attack-howl', seed + 2, {
    stategraphOnly: true,
    entities: [{ ...player, position: [2, 0, 0] }],
    steps: [
      ...settle,
      { random: 0.8 },
      doattack,
      { advance: 30 },
      over('animqueueover'),
      { advance: 25 },
      over(),
      { advance: 2 },
    ],
  }),
  replay('replay-target-howl', seed + 3, {
    stategraphOnly: true,
    entities: [{ ...player, position: [5, 0, 0] }],
    steps: [
      ...settle,
      { target: 'player' },
      { advance: 1 },
      { target: false },
      { random: 0.2 },
      { target: 'player' },
      { advance: 25 },
      over(),
      { advance: 2 },
      { event: 'giveuptarget', data: { target: 'player' }, dataTargets: ['target'] },
      { advance: 2 },
    ],
  }),
  replay('replay-hit', seed + 4, {
    stategraphOnly: true,
    entities: [{ ...player, position: [2, 0, 1] }],
    steps: [...settle, attacked(), { advance: 13 }, over(), { advance: 2 }],
  }),
  replay('replay-sleep', seed + 5, {
    stategraphOnly: true,
    steps: [
      ...settle,
      { event: 'gotosleep' },
      { advance: 17 },
      over(),
      { advance: 47 },
      { event: 'onwakeup' },
      { advance: 27 },
      over(),
      { advance: 2 },
    ],
  }),
  replay('replay-freeze', seed + 6, {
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
      over(),
      { advance: 2 },
    ],
  }),
  replay('replay-electrocute', seed + 7, {
    stategraphOnly: true,
    steps: [...settle, { event: 'electrocute', data: {} }, { advance: 45 }, over(), { advance: 2 }],
  }),
  replay('replay-knockback', seed + 9, {
    stategraphOnly: true,
    entities: [{ ...player, position: [2, 0, 0] }],
    steps: [
      ...settle,
      { event: 'knockback', data: { knocker: 'player', radius: 3 }, dataTargets: ['knocker'] },
      { advance: 20 },
      over(),
      { advance: 2 },
    ],
  }),
  // attack's onexit stops the lunge while the state is still jumping.
  replay('replay-attack-interrupted', seed + 10, {
    stategraphOnly: true,
    entities: [{ ...player, position: [2, 0, 0] }],
    steps: [...settle, doattack, { advance: 10 }, { event: 'death', data: { cause: 'unknown' } }, { advance: 5 }],
  }),
  replay('replay-death', seed + 8, {
    stategraphOnly: true,
    steps: [...settle, { event: 'death', data: { cause: 'unknown' } }, { advance: 26 }],
  }),
];
