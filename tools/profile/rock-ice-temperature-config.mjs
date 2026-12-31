import { rockIceProfile } from './rock-ice-profile.mjs';
import { standardScenes } from './standard-scenes.mjs';

export default rockIceProfile({
  // fn sets no stage: deerclopseyeball_sentryward.lua OnRockIceSpawned calls SetStage on the boulder it spawns.
  init: { call: ['SetStage', 'tall'] },
  prefab: 'rock_ice_temperature',
  scenes: standardScenes('rock_ice_temperature', {
    chains: ['blast'],
    prefabFiles: ['prefabs/rock_ice_temperature.lua'],
    animations: {},
  }),
  instance: 'RockIceTemperatureInstance',
  timer: 'updatestage',
  puddle: true,
  tuning: ['ROCK_ICE_TEMPERATURE_GROW_MELT_TIME'],
  scenarios: ({ master, timerdone, init, load, save, status, event, season }) => [
    // At 0 or below it grows, up to tall; above, it melts until it dries up for good.
    master('master-cold', {
      steps: [load('short'), ...timerdone, ...timerdone, ...timerdone, event('timerdone', { name: 'other' })],
    }),
    master('master-warm', {
      state: { ...season('winter'), temperature: 1 },
      steps: [load('tall'), ...timerdone, ...timerdone, ...timerdone, status, ...timerdone, save, { taskAt: 2 }],
    }),
    master('master-warm-asleep', {
      asleep: true,
      state: { ...season('winter'), temperature: 1 },
      steps: [load('empty'), ...timerdone],
    }),
    // SetStage's other callers: the same stage, a melt that is already below, a growth already above, and the rock again
    // after the puddle, which gets its hail back.
    master('master-set-stage', {
      steps: [
        load('empty'),
        { call: ['SetStage', 'empty'] },
        { call: ['SetStage', 'tall', 'melt'] },
        { call: ['SetStage', 'dryup', 'grow'] },
        { call: ['SetStage', 'tall', 'grow', true] },
      ],
    }),
    master('master-dryup-blocked', {
      findEntitiesCalls: [[{}], []],
      steps: [load('dryup'), ...timerdone, ...timerdone],
    }),
  ],
  extraConfig(recordings, { ops }) {
    const { master } = recordings;
    return {
      changeTime: ops(master, 'components.timer', 'StartTimer')[0].args[1],
      nameOverride: ops(master, 'inst', 'SetPrefabNameOverride')[0].args[0],
      dryupClearRadius: ops(recordings['master-dryup-blocked'], 'global', 'FindEntities', { entity: 0 })[0].args[3],
    };
  },
  contracts: ({ instance }) => ({
    OnTimerDone: { parameters: [instance, '{ name: string } | undefined'], returnType: 'void' },
  }),
});
