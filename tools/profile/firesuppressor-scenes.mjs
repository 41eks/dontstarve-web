import { defineBuildingScene, pot, star } from './cookpot-scenes.mjs';
import { pigmanAnimations } from './scene-definition.mjs';
import { standardScenes } from './standard-scenes.mjs';

const scene = (name, seed, { prefabFiles = [], animations = {}, calls = {}, ...rest }) =>
  defineBuildingScene(name, seed, {
    ...rest,
    prefabFiles: ['prefabs/firesuppressor.lua', 'prefabs/waterprojectiles.lua', 'prefabs/fx.lua', ...prefabFiles],
    animations: { firefighter: ['firefighter.zip'], ...animations },
    calls: { complexprojectile: ['Launch', 'Hit'], wateryprotection: ['SpreadProtection'], ...calls },
  });
/** With pigmen, a hound of fire and a player, and what the cold does to them. */
const creatureScene = (name, seed, { prefabFiles = [], animations = {}, ...rest }) =>
  defineBuildingScene(name, seed, {
    ...rest,
    prefabFiles: [
      'prefabs/firesuppressor.lua',
      'prefabs/waterprojectiles.lua',
      'prefabs/fx.lua',
      'prefabs/pigman.lua',
      'prefabs/shatter.lua',
      ...prefabFiles,
    ],
    animations: {
      firefighter: ['firefighter.zip'],
      frozen_shatter: ['frozen_shatter.zip'],
      ...pigmanAnimations,
      ...animations,
    },
    calls: {
      complexprojectile: ['Launch', 'Hit'],
      wateryprotection: ['SpreadProtection'],
      freezable: ['AddColdness', 'Freeze', 'Thaw', 'Unfreeze'],
    },
  });
const pigman = (id, x, z = 0) => ({ id, prefab: 'pigman', position: [x, 0, z] });
const player = (id, x) => ({
  id,
  position: [x, 0, 0],
  health: 1000,
  damage: 10,
  radius: 0.5,
  tags: ['character'],
  player: true,
  inventory: true,
  components: ['freezable'],
});
const suppressor = x => ({ id: 'suppressor', prefab: 'firesuppressor', position: [x, 0, 0] });

/** An Ice Flingomatic, switched on as built, 8 from a crock pot that a dwarf star heats. */
export const firesuppressorScenes = [
  // It shoots a pot that only smolders, so that it never burns; the star heats the pot again, and it shoots again.
  scene('suppressor-smolder', 42, {
    entities: [star(-2), pot('pot', 0), suppressor(8)],
    steps: [{ advance: 400 }, { advance: 320 }],
  }),
  // Out of its range of 15 until the pot burns. The star goes out first, so that nothing heats the pot again.
  scene('suppressor-fire', 42, {
    entities: [star(-2), pot('pot', 0), suppressor(30)],
    steps: [
      { advance: 450 },
      { call: ['star', 'ForceExtinguish'] },
      { moveTo: ['suppressor', 8, 0, 0] },
      { advance: 600 },
    ],
  }),

  // The snowball chills what stands within 4 of the fire it puts out (wateryprotection.lua ApplyProtectionToEntity): the
  // pigman beside the pot freezes, the hound of fire resists (hound.lua 658), the player is spared (waterprojectiles.lua
  // 188), and the pigman 8 away is out of reach. They wait far off, step in while the snowball flies, and the hound leaves
  // again before anyone fights.
  creatureScene('suppressor-freezes', 42, {
    entities: [
      star(-2),
      pot('pot', 0),
      suppressor(30),
      pigman('near', 200),
      pigman('far', 240),
      { id: 'firehound', prefab: 'firehound', position: [300, 0, 0] },
      player('player', 340),
    ],
    steps: [
      { advance: 450 },
      { call: ['star', 'ForceExtinguish'] },
      { moveTo: ['suppressor', 8, 0, 0] },
      { advance: 80 },
      { moveTo: ['near', 0, 0, 3] },
      { moveTo: ['firehound', 0, 0, -3] },
      { moveTo: ['player', 3, 0, 0] },
      { moveTo: ['far', 0, 0, 8] },
      { advance: 15 },
      { moveTo: ['firehound', 300, 0, 0] },
      { advance: 700 },
    ],
    prefabFiles: ['prefabs/hound.lua'],
    animations: { hound: ['hound_basic.zip'] },
    extraModules: ['behaviours/follow', 'components/lootdropper'],
  }),
  // The burning creature is the target itself: a player's fire staff lights the pigman 6 away, and the snowball meant for
  // its fire freezes it too, although it runs.
  creatureScene('suppressor-burning-creature', 42, {
    entities: [
      suppressor(0),
      pigman('subject', 6),
      pigman('far', 80),
      { id: 'staff', prefab: 'firestaff' },
      player('attacker', 13),
    ],
    steps: [{ equip: ['staff', 'attacker'] }, { advance: 5 }, { attack: ['attacker', 'subject'] }, { advance: 800 }],
    prefabFiles: ['prefabs/staff.lua', 'prefabs/staff_projectile.lua', 'prefabs/character_fire.lua'],
    animations: {
      staffs: ['staffs.zip'],
      projectile: ['staff_projectile.zip'],
      fire_large_character: ['fire_large_character.zip'],
    },
  }),

  // Switched off, it watches what burns down within 15 (firedetector.lua OnDetectEmergencyTargets): the first pot burnt is a
  // warning, the second and a third on fire an emergency, for which it switches itself on. 30 s without a fire end it. The
  // pot 20 away burns down unnoticed.
  scene('suppressor-emergency', 42, {
    entities: [
      pot('first', -8),
      pot('second', 8),
      { ...pot('third', 0), position: [0, 0, 9] },
      pot('far', 40),
      suppressor(0),
    ],
    steps: [
      { advance: 5 },
      { component: ['suppressor', 'machine', 'TurnOff'] },
      { advance: 35 },
      { ignite: ['far'] },
      { ignite: ['first'] },
      { advance: 60 },
      { ignite: ['second'] },
      { advance: 500 },
      { ignite: ['third'] },
      { advance: 1250 },
    ],
  }),
  // Out of fuel it leaves the pot to the fire, without an emergency; fuel switches it on again, and it puts the next one out.
  scene('suppressor-fuel', 42, {
    entities: [
      pot('first', -8),
      pot('second', 8),
      suppressor(0),
      { id: 'nitre', prefab: 'nitre' },
      player('player', 3),
    ],
    steps: [
      { advance: 5 },
      { component: ['suppressor', 'fueled', 'SetPercent', 0.0005] },
      { advance: 60 },
      { ignite: ['first'] },
      { advance: 60 },
      { component: ['suppressor', 'fueled', 'TakeFuelItem', 'nitre', 'player'] },
      { advance: 5 },
      { advance: 200 },
    ],
    prefabFiles: ['prefabs/nitre.lua'],
    animations: { nitre: ['nitre.zip'] },
  }),
  // Asleep, it shoots nothing: a second or two after it found the fire, the fire is out (firesuppressor.lua OnFindFire).
  scene('suppressor-asleep', 42, {
    entities: [pot('pot', 8), suppressor(0)],
    steps: [
      { advance: 30 },
      { sleep: 'suppressor' },
      { ignite: ['pot'] },
      { advance: 150 },
      { wake: 'suppressor' },
      { advance: 60 },
    ],
  }),
  // It guards what can wither, for 60 s each, and what has withered: the grass out of its range is left alone.
  scene('suppressor-plants', 42, {
    entities: [
      { id: 'grass', prefab: 'grass', position: [6, 0, 0] },
      { id: 'withered', prefab: 'grass', position: [-6, 0, 0] },
      { id: 'far', prefab: 'grass', position: [30, 0, 0] },
      suppressor(0),
    ],
    steps: [{ component: ['withered', 'witherable', 'ForceWither'] }, { advance: 400 }],
    prefabFiles: ['prefabs/grass.lua'],
    animations: { grass: ['grass.zip'] },
    calls: { witherable: ['Protect', 'ForceWither', 'ForceRejuvenate'] },
  }),
  ...standardScenes('firesuppressor', {
    chains: ['blast', 'sinking'],
    contents: [],
    settle: 40,
    // Half of its recipe falls out of it.
    prefabFiles: [
      'prefabs/firesuppressor.lua',
      'prefabs/gears.lua',
      'prefabs/inv_rocks_ice.lua',
      'prefabs/transistor.lua',
      'prefabs/structure_collapse_fx.lua',
    ],
    animations: {
      firefighter: ['firefighter.zip'],
      gears: ['gears.zip'],
      ice: ['ice.zip'],
      transistor: ['transistor.zip'],
    },
  }),
];
