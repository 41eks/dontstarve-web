import { defineBuildingScene } from './cookpot-scenes.mjs';
import { standardScenes } from './standard-scenes.mjs';

/** What every scene of a spotlight needs besides the usual of a building. */
export const spotlightSources = {
  prefabFiles: [
    'prefabs/winona_spotlight.lua',
    'prefabs/winona_battery_low.lua',
    'prefabs/winona_battery_sparks.lua',
    'prefabs/sewing_tape.lua',
    'prefabs/goldnugget.lua',
    'prefabs/fireflies.lua',
    'prefabs/log.lua',
    'prefabs/nitre.lua',
  ],
  animations: {
    winona_spotlight: ['winona_spotlight.zip'],
    winona_battery_low: ['winona_battery_low.zip'],
    sparks: ['sparks.zip'],
    tape: ['sewing_tape.zip'],
    goldnugget: ['gold_nugget.zip'],
    fireflies: ['fireflies.zip'],
    log: ['log.zip'],
    nitre: ['nitre.zip'],
  },
};

/** What the light is like, besides what a scene records: where it points and how far, as the net variables and the tween have it. */
const fields = {
  winona_spotlight: [
    '_lightdir',
    '_lightdist',
    '_curlightdir',
    '_curlightdist',
    '_target',
    '_heated',
    '_ranged',
    '_engineerid',
    '_wired',
    'RADIUS',
    '_lightinst.Light.IsEnabled',
    '_lightinst.Light.GetIntensity',
    '_lightinst.Light.GetRadius',
    '_lightinst.Transform.GetWorldPosition',
    '_lightinst.components.heater.heat',
    '_lightinst.components.heater.radius_cutoff',
    '_headinst._tilt',
    '_headinst.Transform.GetRotation',
    '_headinst.lightshaft.AnimState.GetCurrentClip',
    'components.powerload.load',
    'components.circuitnode.numnodes',
  ],
  winona: ['components.temperature.current'],
  cold: ['components.temperature.current'],
  winona_battery_low: ['components.fueled.rate', 'components.fueled.consuming', 'components.circuitnode.numnodes'],
};

const scene = (name, { prefabFiles = [], animations = {}, calls = {}, ...rest }) =>
  defineBuildingScene(name, 42, {
    noEvent: true,
    positions: true,
    frames: true,
    offsets: true,
    fields,
    quiet: ['temperaturedelta'],
    ...rest,
    prefabFiles: [...spotlightSources.prefabFiles, ...prefabFiles],
    animations: { ...spotlightSources.animations, ...animations },
    calls: {
      circuitnode: ['ConnectTo', 'Disconnect', 'AddNode', 'RemoveNode'],
      powerload: ['SetLoad'],
      ...calls,
    },
    engineCalls: {
      Light: ['Enable', 'SetRadius'],
      SoundEmitter: ['KillSound'],
    },
  });

const spotlight = (id, x, z = 0) => ({ id, prefab: 'winona_spotlight', position: [x, 0, z] });
const battery = (id, x, z = 0) => ({ id, prefab: 'winona_battery_low', position: [x, 0, z] });
const player = (id, x, z = 0, extra = {}) => ({
  id,
  position: [x, 0, z],
  health: 1000,
  damage: 10,
  radius: 0.5,
  tags: ['character'],
  player: true,
  userid: id,
  inventory: true,
  ...extra,
});
const winona = (id, x, z = 0, extra = {}) => player(id, x, z, { tags: ['character', 'handyperson'], ...extra });
const item = id => ({ id, prefab: 'winona_spotlight_item', position: [30, 0, 0] });
const SKILLS_CHANGED = 'winona_spotlightskillchanged';
const dusk = { clock: { phase: 'dusk' } };

/**
 * winona_spotlight.lua beside a real generator (winona_battery_low.lua), whose circuit reaches 6.6 less the footprint of
 * 1.6. Days pass, unless a scene says otherwise, from dusk on.
 */
export const winonaSpotlightScenes = [
  // Lit by night while a player is within its range of 24, it turns to them at a fifth of the way a tick and dims with the
  // distance; out of reach, and by day after 2 s, it goes out. `far` has no generator.
  scene('spotlight-night', {
    ...dusk,
    entities: [spotlight('spotlight', 0), battery('battery', 5), spotlight('far', 40), player('player', 0, 12)],
    steps: [
      { advance: 60 },
      { nextPhase: true },
      { advance: 1 },
      { advance: 4 },
      { advance: 55 },
      { moveTo: ['player', -20, 0, 0] },
      { advance: 3 },
      { advance: 57 },
      { moveTo: ['player', -60, 0, 0] },
      { advance: 60 },
      { moveTo: ['player', 0, 0, 3] },
      { advance: 60 },
      { nextPhase: true },
      { advance: 120 },
    ],
  }),
  // Each of two shares out the players (winona_spotlight.lua UpdateTarget): one nobody lights before one that is lit, and
  // the living before a ghost.
  scene('spotlight-players', {
    ...dusk,
    entities: [
      spotlight('left', -5),
      battery('battery', 0),
      spotlight('right', 5),
      player('one', 0, 8),
      player('two', 0, 16),
    ],
    steps: [
      { advance: 30 },
      { nextPhase: true },
      { advance: 60 },
      { moveTo: ['two', 0, 0, 90] },
      { advance: 60 },
      { moveTo: ['two', 4, 0, 10] },
      { advance: 60 },
      { health: ['one', 0] },
      { advance: 60 },
      // Only now is nobody else lighting `two`.
      { remove: 'right' },
      { advance: 60 },
      { remove: 'two' },
      { advance: 60 },
    ],
  }),
  // The power it was given lasts half a second and a few ticks after the generator ran out; the wire goes with the generator.
  scene('spotlight-power', {
    ...dusk,
    entities: [
      spotlight('spotlight', 0),
      battery('battery', 5),
      battery('distant', 0, 5.5),
      { id: 'fuel', prefab: 'nitre', position: [30, 0, 0] },
      player('player', 0, 12),
    ],
    steps: [
      { advance: 30 },
      { nextPhase: true },
      { advance: 60 },
      { component: ['battery', 'fueled', 'SetPercent', 0] },
      { advance: 60 },
      { component: ['battery', 'fueled', 'TakeFuelItem', 'fuel', 'player'] },
      { advance: 60 },
      { work: ['battery', 'player', 4] },
      { advance: 60 },
    ],
  }),
  // Asleep it lights nobody and keeps its power; awake it looks for its target again.
  scene('spotlight-asleep', {
    ...dusk,
    entities: [spotlight('spotlight', 0), battery('battery', 5), player('player', 0, 12)],
    steps: [
      { advance: 30 },
      { nextPhase: true },
      { advance: 60 },
      { sleep: 'spotlight' },
      { advance: 60 },
      { wake: 'spotlight' },
      { advance: 60 },
    ],
  }),
  // What Winona's skills make of one she puts up: it reaches 26 and warms those in its light, in winter by day as well, but
  // not in summer. `cold` stands out of its light. Whoever is no handyperson cannot put one up.
  scene('spotlight-skills', {
    ...dusk,
    entities: [
      battery('battery', 25),
      item('item'),
      winona('winona', 20, 8, {
        skills: ['winona_spotlight_heated', 'winona_spotlight_range'],
        components: ['temperature'],
      }),
      player('cold', 20, 60, { components: ['temperature'] }),
    ],
    steps: [
      { season: 'winter' },
      { deploy: ['item', 'cold', 20, 0] },
      { deploy: ['item', 'winona', 20, 0, 'spotlight'] },
      { advance: 14 },
      { advance: 76 },
      { advance: 300 },
      { season: 'summer' },
      { advance: 90 },
      { season: 'winter' },
      { advance: 30 },
      { save: 'spotlight' },
      { skills: ['winona', SKILLS_CHANGED, 'winona_spotlight_heated'] },
      { advance: 5 },
      { skills: ['winona', SKILLS_CHANGED] },
      { advance: 90 },
      { skills: ['winona', SKILLS_CHANGED, 'winona_spotlight_range'] },
      { advance: 5 },
    ],
  }),
  // Folded up it is an item again, which sparks if it was wired; hit, it shakes its light; hammered down, it falls apart.
  scene('spotlight-taken-down', {
    ...dusk,
    entities: [
      battery('battery', 5),
      spotlight('hammered', 0),
      spotlight('folded', 5, 5),
      spotlight('unwired', 60),
      player('player', 0, 12),
    ],
    steps: [
      { advance: 30 },
      { nextPhase: true },
      { advance: 60 },
      { component: ['folded', 'portablestructure', 'Dismantle', 'player'] },
      { component: ['unwired', 'portablestructure', 'Dismantle', 'player'] },
      { advance: 30 },
      { work: ['hammered', 'player', 1] },
      { advance: 1 },
      { advance: 2 },
      { advance: 57 },
      { save: 'hammered' },
      { work: ['hammered', 'player', 3] },
      { save: 'hammered' },
      { advance: 90 },
    ],
  }),
  // As a save restores them: where the light pointed, what power is left, what the engineer knew, and what was destroyed.
  scene('spotlight-load', {
    ...dusk,
    entities: [
      spotlight('lit', 0),
      spotlight('dark', 40),
      spotlight('burnt', 80),
      spotlight('destroyed', 120),
      player('player', 0, 12),
    ],
    steps: [
      { nextPhase: true },
      { load: ['lit', { lightdir: 90, lightdist: 14, power: 1500, heated: true, ranged: true, engineerid: 'winona' }] },
      { load: ['dark', { lightdir: -135 }] },
      { load: ['burnt', { burnt: true, lightdir: 45 }] },
      { load: ['destroyed', { destroyed: true }] },
      { save: 'lit' },
      { save: 'dark' },
      { save: 'burnt' },
      { save: 'destroyed' },
      { advance: 30 },
      { advance: 60 },
    ],
  }),
  ...standardScenes('winona_spotlight', {
    chains: ['blast', 'fire', 'sinking'],
    ...spotlightSources,
    frames: true,
    offsets: true,
  }),
];

/** Folded up, it burns and sinks like any item. */
export const winonaSpotlightItemScenes = standardScenes('winona_spotlight_item', {
  chains: ['fire', 'sinking'],
  prefabFiles: [...spotlightSources.prefabFiles, 'prefabs/ash.lua'],
  animations: { ...spotlightSources.animations, ashes: ['ash.zip'] },
  frames: true,
  offsets: true,
});

/** With the fuel that is left. */
const fuelled = {
  ...fields,
  winona_battery_low: [...fields.winona_battery_low, 'components.fueled.currentfuel'],
};

const levels = ['_chemical_level', '_nightmare_level', '_horror_level'];
const folded = {
  ...fuelled,
  winona_battery_low: [...fuelled.winona_battery_low, ...levels, '_engineerid'],
  winona_battery_low_item: ['components.fueled.currentfuel', ...levels],
};

/**
 * The generator by itself: put up, it powers its circuit once it has unfolded (winona_battery_low.lua DoBuiltOrDeployed),
 * unless it is empty; and it burns fuel at the load of what it powers, shared with the others that power it.
 */
export const winonaBatteryLowScenes = [
  scene('battery-built', {
    ...dusk,
    fields: fuelled,
    entities: [battery('battery', 5), battery('empty', 40), spotlight('spotlight', 0), player('player', 0, 12)],
    steps: [
      { component: ['empty', 'fueled', 'SetPercent', 0] },
      { nextPhase: true },
      { advance: 5 },
      { push: ['battery', 'onbuilt'] },
      { push: ['empty', 'onbuilt'] },
      { advance: 50 },
      { advance: 50 },
      { advance: 50 },
    ],
  }),
  scene('battery-load', {
    ...dusk,
    fields: fuelled,
    entities: [
      battery('battery', 0),
      battery('second', 4),
      battery('idle', 60),
      spotlight('one', 2, 2),
      spotlight('two', -4),
      player('player', 0, 12),
    ],
    steps: [
      { advance: 30 },
      { nextPhase: true },
      { advance: 60 },
      { component: ['battery', 'fueled', 'SetPercent', 0.5] },
      { advance: 60 },
      { component: ['second', 'fueled', 'SetPercent', 0] },
      { advance: 60 },
      { work: ['battery', 'player', 1] },
      { advance: 60 },
      { sleep: 'battery' },
      { advance: 30 },
      { wake: 'battery' },
      { save: 'battery' },
      { save: 'idle' },
    ],
  }),
  // Folded up it keeps its fuel, which nitre adds to; only a handyperson unfolds it, with what it had. `mixed` is an item
  // a save left with nightmare fuel in it. The generator of `one` is gone while it is folded.
  scene('battery-folded', {
    ...dusk,
    fields: folded,
    entities: [
      battery('battery', 10),
      battery('drained', 50),
      { id: 'mixed', prefab: 'winona_battery_low_item', position: [70, 0, 0] },
      { id: 'fuel', prefab: 'nitre', position: [30, 0, 0] },
      spotlight('one', 15),
      player('player', 10, 12),
      winona('winona', 10, 14),
    ],
    steps: [
      { advance: 30 },
      { nextPhase: true },
      { advance: 60 },
      { component: ['battery', 'fueled', 'SetPercent', 0.25] },
      { component: ['drained', 'fueled', 'SetPercent', 0] },
      { component: ['battery', 'portablestructure', 'Dismantle', 'winona'] },
      { component: ['drained', 'portablestructure', 'Dismantle', 'winona'] },
      { advance: 30 },
      { component: ['winona_battery_low_item#1', 'fueled', 'TakeFuelItem', 'fuel', 'player'] },
      { save: 'winona_battery_low_item#1' },
      { load: ['mixed', { fueled: { fuel: 100 }, nightmare: 40 }] },
      { save: 'mixed' },
      { deploy: ['winona_battery_low_item#1', 'player', 10, 0] },
      { deploy: ['winona_battery_low_item#1', 'winona', 10, 0, 'again'] },
      { deploy: ['winona_battery_low_item#2', 'winona', 50, 0, 'empty'] },
      { deploy: ['mixed', 'winona', 70, 0, 'shadow'] },
      { advance: 15 },
      { advance: 2 },
      { advance: 5 },
      { advance: 38 },
      { advance: 60 },
      { save: 'again' },
      { save: 'shadow' },
    ],
  }),
  // components/batteryuser.lua ChargeFrom: a morning star takes what it lacks, or what is left; a WX-78 (`wx`, a plain
  // batteryuser) takes a whole charge, as long as the bars look like one.
  scene('battery-charges', {
    ...dusk,
    fields: { ...fuelled, nightstick: ['components.fueled.currentfuel'] },
    returns: true,
    prefabFiles: ['prefabs/nightstick.lua', 'prefabs/sparks.lua'],
    animations: { nightstick: ['nightstick.zip'], hits_sparks: ['lavaarena_hit_sparks_fx.zip'] },
    calls: { battery: ['CanBeUsed', 'ResolvePartialChargeMult', 'OnUsed'], batteryuser: ['ChargeFrom'] },
    entities: [
      battery('battery', 0),
      battery('other', 40),
      { id: 'star', prefab: 'nightstick', position: [2, 0, 0] },
      player('wx', 0, 3, { components: ['batteryuser'] }),
    ],
    steps: [
      { advance: 30 },
      { component: ['star', 'batteryuser', 'ChargeFrom', 'battery'] },
      { component: ['star', 'fueled', 'SetPercent', 0.5] },
      { component: ['star', 'batteryuser', 'ChargeFrom', 'battery'] },
      { advance: 1 },
      { component: ['wx', 'batteryuser', 'ChargeFrom', 'battery'] },
      { component: ['wx', 'batteryuser', 'ChargeFrom', 'battery'] },
      // What is left is just below it.
      { component: ['wx', 'batteryuser', 'ChargeFrom', 'battery'] },
      { component: ['star', 'fueled', 'SetPercent', 0.01] },
      { component: ['star', 'batteryuser', 'ChargeFrom', 'battery'] },
      { component: ['star', 'batteryuser', 'ChargeFrom', 'battery'] },
      { component: ['wx', 'batteryuser', 'ChargeFrom', 'battery'] },
      // A period later its chemical fuel is what is left: a bar less than the cost is enough.
      { component: ['other', 'fueled', 'SetPercent', 0.2] },
      { advance: 30 },
      { component: ['wx', 'batteryuser', 'ChargeFrom', 'other'] },
      { advance: 30 },
    ],
  }),
  ...standardScenes('winona_battery_low', {
    chains: ['blast', 'fire', 'sinking'],
    ...spotlightSources,
    frames: true,
    offsets: true,
  }),
];

/** Folded up, it burns and sinks like any item. */
export const winonaBatteryLowItemScenes = standardScenes('winona_battery_low_item', {
  chains: ['fire', 'sinking'],
  prefabFiles: [...spotlightSources.prefabFiles, 'prefabs/ash.lua'],
  animations: { ...spotlightSources.animations, ashes: ['ash.zip'] },
  frames: true,
  offsets: true,
});
