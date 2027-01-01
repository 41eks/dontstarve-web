import { defineScene } from './scene-definition.mjs';
import { standardScenes } from './standard-scenes.mjs';

/** lightninggoat.lua, its loot and its herd, and the behaviours only its brain loads. */
const goat = {
  noEvent: true,
  prefabFiles: [
    'prefabs/lightninggoat.lua',
    'prefabs/lightninggoatherd.lua',
    'prefabs/meats.lua',
    'prefabs/lightninggoathorn.lua',
    'prefabs/goatmilk.lua',
    'prefabs/sparks.lua',
    'prefabs/electrocute_fx.lua',
  ],
  animations: {
    lightning_goat: ['lightning_goat_basic.zip', 'lightning_goat_actions.zip'],
    meat: ['meat.zip'],
    hits_sparks: ['lavaarena_hit_sparks_fx.zip'],
    shock_fx: ['shock_fx.zip'],
  },
  extraModules: [
    'behaviours/faceentity',
    'behaviours/attackwall',
    'behaviours/chaseandattack',
    'behaviours/minperiod',
    'components/lootdropper',
    'ocean_util',
    'worldsettingsutil',
  ],
  fields: { lightninggoat: ['charged', 'chargeleft', 'Light.IsEnabled'] },
};
const scene = (name, seed, { prefabFiles = [], animations = {}, calls, ...rest }) =>
  defineScene(name, seed, {
    ...goat,
    ...rest,
    prefabFiles: [...goat.prefabFiles, ...prefabFiles],
    animations: { ...goat.animations, ...animations },
    calls: { combat: ['DoAttack', 'GetAttacked_Internal', 'ShareTarget'], ...calls },
  });
/** As strong as what they hold, and too healthy to die of it. */
const fighter = (id, position, rest = {}) => ({
  id,
  player: true,
  tags: ['character'],
  health: 1000,
  damage: 10,
  radius: 0.5,
  inventory: true,
  position,
  ...rest,
});
const goatAt = (id, ...position) => ({ id, prefab: 'lightninggoat', position });
const wall = (id, x) => ({ id, health: 300, damage: 0, radius: 0.5, position: [x, 0, 0], tags: ['wall'] });
const charge = id => ({ push: [id, 'lightningstrike'] });

export const lightninggoatScenes = [
  /** OnAttacked (Lua 158-181): an electric weapon charges it, another does not, and both are its targets. */
  scene('goat-struck', 42, {
    prefabFiles: ['prefabs/nightstick.lua', 'prefabs/nightstickfire.lua'],
    animations: { nightstick: ['nightstick.zip'] },
    entities: [
      goatAt('subject', 0, 0, 0),
      goatAt('plain', 60, 0, 0),
      { id: 'star', prefab: 'nightstick' },
      fighter('wearer', [1.5, 0, 0]),
      fighter('puncher', [61.5, 0, 0]),
    ],
    steps: [
      { equip: ['star', 'wearer'] },
      { advance: 5 },
      { attack: ['wearer', 'subject'] },
      { attack: ['puncher', 'plain'] },
      { advance: 120 },
    ],
  }),
  /** Charged it gives each melee blow back, by how wet the attacker is; one in a raincoat is spared (Lua 161-172). */
  scene('goat-retaliates', 42, {
    prefabFiles: ['prefabs/raincoat.lua'],
    animations: { torso_rain: ['torso_rain.zip'] },
    entities: [
      goatAt('dryGoat', 0, 0, 0),
      goatAt('wetGoat', 60, 0, 0),
      goatAt('coatGoat', 120, 0, 0),
      fighter('dry', [1.5, 0, 0]),
      fighter('wet', [61.5, 0, 0], { tags: ['character', 'wet'] }),
      fighter('insulated', [121.5, 0, 0]),
      { id: 'coat', prefab: 'raincoat' },
    ],
    steps: [
      { equip: ['coat', 'insulated'] },
      charge('dryGoat'),
      charge('wetGoat'),
      charge('coatGoat'),
      { advance: 2 },
      { attack: ['dry', 'dryGoat'] },
      { attack: ['wet', 'wetGoat'] },
      { attack: ['insulated', 'coatGoat'] },
      { advance: 5 },
    ],
  }),
  /** Struck, a charged one is joined by the charged goats within 20 (IsChargedGoat), not by the others. */
  scene('goat-herd', 42, {
    positions: true,
    entities: [
      goatAt('subject', 0, 0, 0),
      goatAt('charged', -6, 0, 0),
      goatAt('plain', -6, 0, 3),
      goatAt('far', 90, 0, 0),
      fighter('attacker', [40, 0, 0]),
    ],
    steps: [
      charge('subject'),
      charge('charged'),
      charge('far'),
      // Past the shocked state, and before they stray from each other. The attacker is out of reach of RetargetFn's 8.
      { advance: 40 },
      { hit: ['subject', 'attacker', 10] },
      { advance: 5 },
      { moveTo: ['attacker', 1.5, 0, 0] },
      { advance: 150 },
    ],
  }),
  /**
   * Charged it goes for who is within 8 rather than for a wall (RetargetFn, Lua 44-71), and lets a wall go once somebody is
   * (KeepTargetFn, Lua 74-85). Uncharged it has no targets, and runs from a player.
   */
  scene('goat-hunts', 42, {
    positions: true,
    entities: [
      goatAt('subject', 0, 0, 0),
      wall('wall', 4),
      fighter('passerby', [-6, 0, 0], { userid: 'KU_passerby' }),
      goatAt('walled', 60, 0, 0),
      wall('lone', 64),
      fighter('late', [30, 0, 30], { userid: 'KU_late' }),
      goatAt('plain', 120, 0, 0),
      fighter('other', [124, 0, 0], { userid: 'KU_other' }),
    ],
    steps: [charge('subject'), charge('walled'), { advance: 120 }, { moveTo: ['late', 60, 0, 3] }, { advance: 90 }],
  }),
  /**
   * Three days later the charge is gone (ReduceCharges, Lua 115-122), and what is saved goes with it. Each strike watches
   * the days once more, and nothing stops watching, so `twice` loses two a day.
   */
  scene('goat-discharges', 42, {
    clock: { phase: 'day' },
    entities: [goatAt('subject', 0, 0, 0), goatAt('twice', 30, 0, 0), goatAt('plain', 60, 0, 0)],
    steps: [
      charge('subject'),
      charge('twice'),
      charge('twice'),
      { advance: 60 },
      { save: 'subject' },
      ...Array.from({ length: 9 }, () => [{ nextPhase: true }, { advance: 30 }]).flat(),
      { save: 'subject' },
    ],
  }),
  /** onspawnedforhunt (Lua 188): the one a hunt ends at calls the lightning on itself. */
  scene('goat-hunted', 42, {
    worldEvents: ['ms_sendlightningstrike'],
    entities: [goatAt('subject', 0, 0, 0)],
    steps: [{ push: ['subject', 'spawnedforhunt'] }, { advance: 5 }],
  }),
  ...standardScenes('lightninggoat', { chains: ['combat', 'freeze', 'ignite'], ...goat }),
];
