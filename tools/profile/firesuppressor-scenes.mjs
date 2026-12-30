import { defineBuildingScene, pot, star } from './cookpot-scenes.mjs';

const scene = (name, seed, rest) =>
  defineBuildingScene(name, seed, {
    ...rest,
    prefabFiles: ['prefabs/firesuppressor.lua', 'prefabs/waterprojectiles.lua', 'prefabs/fx.lua'],
    animations: { firefighter: ['firefighter.zip'] },
    calls: { complexprojectile: ['Launch', 'Hit'], wateryprotection: ['SpreadProtection'] },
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
];
