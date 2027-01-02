import { rockIceProfile } from './rock-ice-profile.mjs';
import { standardScenes } from './standard-scenes.mjs';

const day = 480;

export default rockIceProfile({
  init: { taskAt: [0, 1] },
  prefab: 'rock_ice',
  scenes: standardScenes('rock_ice', {
    chains: ['blast'],
    prefabFiles: ['prefabs/rock_ice.lua', 'prefabs/inv_rocks_ice.lua'],
    animations: { ice_boulder: ['ice_boulder.zip'], ice: ['ice.zip'] },
    // Out of autumn, when it starts melted.
    season: 'winter',
  }),
  instance: 'RockIceInstance',
  timer: 'rock_ice_change',
  puddle: true,
  tuning: ['TOTAL_DAY_TIME'],
  scenarios: ({ master, timerdone, init, load, save, status, event, season }) => {
    /** The thresholds lie in .4-.6, .65-.85 and .9-1.1, so .3, .62, .87 and 1.2 fall between them. */
    const change = (name, stage, progress) =>
      master(`master-${name}-${progress}`, { state: season(name, progress), steps: [load(stage), init, ...timerdone] });
    return [
      ...[0.3, 0.62, 0.87, 1.2].map(progress => change('spring', 'tall', progress)),
      ...[0.3, 0.62, 0.87, 1.2].map(progress => change('autumn', 'empty', progress)),
      // Already smaller than spring asks for, or larger than autumn does: nothing changes.
      change('spring', 'dryup', 0.95),
      change('autumn', 'tall', 0.35),
      // One stage per timer: winter grows it to the top, summer melts it to nothing.
      master('master-winter-grow', {
        steps: [
          load('empty'),
          init,
          ...timerdone,
          ...timerdone,
          ...timerdone,
          ...timerdone,
          event('timerdone', { name: 'other' }),
        ],
      }),
      master('master-summer-melt', {
        state: season('summer'),
        steps: [load('tall'), init, ...timerdone, ...timerdone, ...timerdone, ...timerdone, ...timerdone, status, save],
      }),
      // Worked in the last 10 seconds: the change waits for a 30 second timer.
      master('master-recently-worked', {
        steps: [
          init,
          { set: ['workable', 'lastworktime', 0] },
          { time: 5, ...timerdone[0] },
          timerdone[1],
          { task: true },
          { time: 15, ...timerdone[0] },
          timerdone[1],
        ],
      }),
      master('master-cycles', { steps: [init, { watch: ['cycles', 1] }, { watch: ['cycles', 2] }] }),
      // Growing out of dryup needs nothing standing on it.
      master('master-dryup-blocked', {
        findEntitiesCalls: [[{}], []],
        steps: [load('dryup'), init, ...timerdone, ...timerdone],
      }),
      // penguinspawner.lua sets remove_on_dryup, which goes with the save.
      master('master-remove-on-dryup', {
        state: season('summer'),
        steps: [load('empty', { remove_on_dryup: true }), init, save, ...timerdone, { taskAt: 2 }],
      }),
      master('master-remove-on-dryup-asleep', {
        asleep: true,
        state: season('summer'),
        steps: [load('empty', { remove_on_dryup: true }), init, ...timerdone],
      }),
      master('master-melt-asleep', {
        asleep: true,
        state: season('summer'),
        steps: [load('tall'), init, ...timerdone],
      }),
      master('master-sink', { steps: [init, event('abandon_ship')] }),
      master('master-sink-empty', { steps: [load('empty'), init, event('abandon_ship')] }),
    ];
  },
  extraConfig(recordings, { ops, expect }) {
    const { master, 'master-cycles': cycles, 'master-recently-worked': recent } = recordings;
    const thresholds = ['threshold1', 'threshold2', 'threshold3'].map(
      name => ops(master, 'inst', name, { kind: 'write' })[0].args[0],
    );
    const ranges = [
      [0.4, 0.6],
      [0.65, 0.85],
      [0.9, 1.1],
    ];
    expect(
      thresholds.every((value, i) => value >= ranges[i][0] && value <= ranges[i][1]),
      'rock_ice thresholds',
    );
    const started = recording => ops(recording, 'components.timer', 'StartTimer').map(op => op.args[1]);
    const [delay, ...more] = started(cycles);
    expect(!more.length && delay >= day && delay <= day * 3 && master.tuning.TOTAL_DAY_TIME === day, 'rock_ice DayEnd');
    return {
      thresholds: ranges,
      changeDelay: { min: day, max: day * 3 },
      reschedule: { recentWork: 10, delay: started(recent)[0] },
      dryupClearRadius: ops(recordings['master-dryup-blocked'], 'global', 'FindEntities', { entity: 0 })[0].args[3],
    };
  },
  contracts: ({ instance, self }) => ({
    SetLoot: { parameters: [instance, 'RockIceStage'], returnType: 'void' },
    RescheduleTimer: self,
    TryStageChange: self,
    DayEnd: self,
    Sink: self,
    ontimerdone: { parameters: [instance, '{ name: string }'], returnType: 'void' },
  }),
});
