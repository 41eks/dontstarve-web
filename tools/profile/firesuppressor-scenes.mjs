import { defineBuildingScene, pot, star } from './cookpot-scenes.mjs';
import { pigmanAnimations } from './scene-definition.mjs';

const scene = (name, seed, rest) =>
  defineBuildingScene(name, seed, {
    ...rest,
    prefabFiles: ['prefabs/firesuppressor.lua', 'prefabs/waterprojectiles.lua', 'prefabs/fx.lua'],
    animations: { firefighter: ['firefighter.zip'] },
    calls: { complexprojectile: ['Launch', 'Hit'], wateryprotection: ['SpreadProtection'] },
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
];
