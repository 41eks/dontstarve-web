import { defineScene, pigmanAnimations } from './scene-definition.mjs';

const pigman = (id, x, z = 0) => ({ id, prefab: 'pigman', position: [x, 0, z] });
const banks = names => Object.fromEntries(names.map(name => [`deer_${name}`, [`deer_${name}.zip`]]));

/**
 * What the circles do to each other's victims (deer_fx.lua), beside the standard-freeze and standard-ignite of each creature.
 * First each circle alone: the fire one lights `subject`, the ice one, before TriggerFX, chills `chilled` without freezing
 * it. Then `subject` is put into the ice, which puts it out at once, and TriggerFX freezes both. `chilled`, put into the
 * fire while frozen, thaws at once and is lit after a second. `both` stands where the circles overlap: the ice keeps the
 * fire off it until KillFX, and it is lit a second later. `far` stays out of both.
 */
export const deerCircleScenes = [
  defineScene('fire-and-ice', 42, {
    noEvent: true,
    positions: true,
    entities: [
      { id: 'ice', prefab: 'deer_ice_circle', position: [0, 0, 0] },
      { id: 'fire', prefab: 'deer_fire_circle', position: [5, 0, 0] },
      pigman('subject', 30),
      pigman('chilled', 30, 6),
      pigman('both', 30, 12),
      pigman('far', 60),
    ],
    steps: [
      // The ice grows by 2% of what is left to its 3 each tick. Left longer, the pigmen walk off.
      { advance: 60 },
      { moveTo: ['subject', 6, 0, 0] },
      { moveTo: ['chilled', -1, 0, 0] },
      { advance: 40 },
      { moveTo: ['subject', -2, 0, 0] },
      { advance: 2 },
      { call: ['ice', 'TriggerFX'] },
      { advance: 10 },
      { moveTo: ['both', 2, 0, 0] },
      { moveTo: ['chilled', 6, 0, 0] },
      { advance: 40 },
      { call: ['ice', 'KillFX'] },
      { advance: 45 },
      // Away from `subject`, which their fires would warm.
      { moveTo: ['chilled', 30, 0, 6] },
      { moveTo: ['both', 30, 0, 12] },
      { call: ['fire', 'KillFX'] },
      { advance: 90 },
    ],
    extraModules: ['tiledefs', 'recipes', 'ocean_util', 'components/lootdropper'],
    prefabFiles: [
      'prefabs/deer_fx.lua',
      'prefabs/pigman.lua',
      'prefabs/character_fire.lua',
      'prefabs/firefx_light.lua',
      'prefabs/shatter.lua',
      'prefabs/fx.lua',
    ],
    animations: {
      ...pigmanAnimations,
      ...banks(['ice_circle', 'ice_fx', 'ice_burst', 'ice_flakes', 'fire_circle', 'fire_burst', 'fire_flakes']),
      fire_large_character: ['fire_large_character.zip'],
      frozen_shatter: ['frozen_shatter.zip'],
    },
    calls: { health: ['DoFireDamage'] },
  }),
];
