import { defineScene, pigmanAnimations } from './scene-definition.mjs';
import { standardScenes } from './standard-scenes.mjs';

const scene = (name, seed, { entities, steps }) =>
  defineScene(name, seed, {
    entities,
    steps,
    positions: true,
    extraModules: ['ocean_util'],
    prefabFiles: ['prefabs/pumpkin_bomb.lua', 'prefabs/pigman.lua', 'prefabs/punchingbag.lua'],
    animations: {
      pumpkin_bomb: ['pumpkin_bomb.zip'],
      punchingbag: ['punchingbag.zip'],
      // `smacked`, the pigman's knockback.
      pigman: [...pigmanAnimations.pigman, 'ds_pig_elite.zip'],
    },
    calls: { workable: ['WorkedBy'] },
  });

const player = (id, x, z = 0) => ({
  id,
  player: true,
  health: 150,
  damage: 10,
  radius: 0.5,
  inventory: true,
  position: [x, 0, z],
});
const bomb = (x = 0) => ({ id: 'bomb', prefab: 'pumpkin_bomb', position: [x, 0, 0] });
const pigman = (id, x, z = 0) => ({ id, prefab: 'pigman', position: [x, 0, z] });
const bag = (x, z = 0) => ({ id: 'bag', prefab: 'punchingbag', position: [x, 0, z] });
/** ExplodeOnChew: explodes at once, without an attacker; around the bomb when it is given no target. */
const explode = { call: ['bomb', 'ExplodeOnChew'] };

export const pumpkinBombScenes = [
  ...standardScenes('pumpkin_bomb', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/pumpkin_bomb.lua'],
    animations: { pumpkin_bomb: ['pumpkin_bomb.zip'] },
  }),
  // Thrown 7 away, among a pigman, a player and a building within its 3.5, and a pigman at 5.
  scene('bomb-thrown', 42, {
    entities: [
      player('thrower', -7),
      bomb(-7),
      player('other', 2, 1),
      bag(-1.5),
      pigman('pig', 1),
      pigman('far', 0, 5),
    ],
    steps: [{ throw: ['bomb', 'thrower', 0, 0] }, { advance: 100 }],
  }),
  // The thrower stands within the blast: hurt as nobody else who plays.
  scene('bomb-self', 42, {
    entities: [player('thrower', -2), bomb(-2), player('other', 2)],
    steps: [{ throw: ['bomb', 'thrower', 0, 0] }, { advance: 40 }],
  }),
  // The damage of a stack is that of its size; a throw takes one off the stack, so this one is set off as a worm does.
  scene('bomb-stack', 42, {
    entities: [bomb(), pigman('pig', 2)],
    steps: [{ stackSize: ['bomb', 3] }, explode],
  }),
  // Both pigmen fly away from the bomb: the one that faces it backwards, the other forwards, turned to do so.
  scene('bomb-knockback', 42, {
    entities: [bomb(), pigman('facing', 2), pigman('turned', -1)],
    steps: [{ face: ['facing', 180] }, { face: ['turned', 150] }, explode, { advance: 60 }],
  }),
];
