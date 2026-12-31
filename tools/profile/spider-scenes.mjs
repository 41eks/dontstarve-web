import { defineScene } from './scene-definition.mjs';

const player = { id: 'player', player: true, health: 1000, damage: 34, radius: 0.5, inventory: true };

/**
 * What a spider does by night with no one near: it eats what lies around, and walks into traps. `prefab` is the spider,
 * `prefabFiles` and `animations` what its other scenes load.
 */
export const spiderScenes = (prefab, { prefabFiles, animations }) => {
  const scene = (name, { seed = 42, entities, steps }) =>
    defineScene(name, seed, {
      clock: { phase: 'night' },
      // It cowers in the light.
      light: 0,
      noEvent: true,
      positions: true,
      // The brains of spiders use behaviours that other brains load.
      extraModules: ['tiledefs', 'recipes', 'ocean_util', 'behaviours/faceentity', 'behaviours/follow'],
      entities: [{ id: 'spider', prefab, position: [0, 0, 0] }, ...entities],
      steps,
      prefabFiles: [...prefabFiles, 'prefabs/trap.lua', 'prefabs/veggies.lua', 'prefabs/pumpkin_bomb.lua'],
      animations: {
        ...animations,
        meat: ['meat.zip'],
        trap: ['trap.zip'],
        carrot: ['carrot.zip'],
        pumpkin_bomb: ['pumpkin_bomb.zip'],
      },
      calls: { eater: ['Eat'], trap: ['DoTriggerOn', 'DoSpring', 'Harvest'], inventory: ['DropEverything'] },
    });
  const meat = position => ({ id: 'meat', prefab: 'meat', position });
  const trap = { id: 'trap', prefab: 'trap', position: [6, 0, 0] };
  return [
    // It passes the carrot by for the meat, once that has lain there for 1.5 s.
    scene('spider-eats', {
      entities: [{ id: 'carrot', prefab: 'carrot', position: [2, 0, 1] }, meat([6, 0, 0])],
      steps: [{ advance: 240 }],
    }),
    // Struck with its head down, it has eaten nothing, and goes for who struck it.
    scene('spider-eats-interrupted', {
      entities: [meat([6, 0, 0]), { ...player, position: [30, 0, 0] }],
      steps: [{ advance: 118 }, { hit: ['spider', 'player', 10] }, { advance: 60 }],
    }),
    // The bait draws it in. What it carries falls out, the bait is gone, and the player takes what the spider leaves.
    scene('spider-trapped', {
      entities: [trap, meat([6, 0, 0]), { id: 'silk', prefab: 'silk' }, { ...player, position: [40, 0, 0] }],
      steps: [
        { carry: ['silk', 'spider'] },
        { setTrap: ['trap', 'meat'] },
        { advance: 180 },
        { checkTrap: ['trap', 'player'] },
        { advance: 30 },
      ],
    }),
    // No bait: it runs across the trap after the player. The trap looks every 0.75 s, and with 42 just misses one of them.
    scene('spider-trapped-unbaited', {
      seed: 43,
      entities: [trap, { ...player, position: [14, 0, 0] }],
      steps: [{ setTrap: ['trap'] }, { target: ['spider', 'player'] }, { advance: 240 }],
    }),
    // It dies before the trap has closed, which then holds nothing; the bait is gone all the same.
    scene('spider-killed-in-trap', {
      entities: [trap, meat([6, 0, 0]), { ...player, position: [40, 0, 0] }],
      steps: [{ setTrap: ['trap', 'meat'] }, { advance: 115 }, { hit: ['spider', 'player', 1000] }, { advance: 60 }],
    }),
    // It stands on the trap. A pumpkin bomb goes off next to it before that has closed: hurt, but not knocked back.
    scene('spider-bombed-in-trap', {
      entities: [
        { ...trap, position: [1, 0, 0] },
        { id: 'bomb', prefab: 'pumpkin_bomb', position: [2, 0, 0] },
        { ...player, position: [40, 0, 0] },
      ],
      steps: [{ setTrap: ['trap'] }, { advance: 30 }, { call: ['bomb', 'ExplodeOnChew'] }, { advance: 60 }],
    }),
    // The same bomb where there is no trap: it is thrown back.
    scene('spider-bombed', {
      entities: [
        { id: 'bomb', prefab: 'pumpkin_bomb', position: [2, 0, 0] },
        { ...player, position: [40, 0, 0] },
      ],
      steps: [{ advance: 30 }, { call: ['bomb', 'ExplodeOnChew'] }, { advance: 60 }],
    }),
  ];
};
