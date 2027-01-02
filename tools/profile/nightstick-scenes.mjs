import { defineScene, pigmanAnimations } from './scene-definition.mjs';
import { standardScenes } from './standard-scenes.mjs';

const sources = {
  prefabFiles: ['prefabs/nightstick.lua', 'prefabs/nightstickfire.lua', 'prefabs/sparks.lua'],
  animations: { nightstick: ['nightstick.zip'], hits_sparks: ['lavaarena_hit_sparks_fx.zip'] },
};
const scene = (name, seed, { prefabFiles = [], animations = {}, ...rest }) =>
  defineScene(name, seed, {
    ...rest,
    // What lies on the ground asks whether it sinks.
    extraModules: ['ocean_util'],
    prefabFiles: [...sources.prefabFiles, ...prefabFiles],
    animations: { ...sources.animations, ...animations },
    fields: {
      nightstick: [
        'components.fueled.currentfuel',
        'components.fueled.consuming',
        'components.burnable.burning',
        'fire.Light.GetRadius',
      ],
    },
  });
const star = { id: 'star', prefab: 'nightstick', position: [1, 0, 0] };
/** A player who hits as hard as what they hold. */
const wearer = { id: 'wearer', player: true, health: 150, damage: 10, radius: 0.5, inventory: true };
const body = (id, x, rest = {}) => ({ id, health: 300, damage: 10, radius: 0.5, position: [x, 0, 0], ...rest });

/** prefabs/nightstick.lua in the hand of a player, over the original fueled, burnable, equippable, weapon and combat. */
export const nightstickScenes = [
  // Held it burns and lights the wearer; put away it keeps what is left. Taken up again it pays for the turning on.
  scene('star-held', 42, {
    entities: [star, wearer],
    steps: [
      { advance: 30 },
      { equip: ['star', 'wearer'] },
      { advance: 90 },
      { unequip: ['wearer', 'HANDS'] },
      { advance: 60 },
      { equip: ['star', 'wearer'] },
      { advance: 30 },
      { component: ['wearer', 'inventory', 'DropItem', 'star'] },
      { advance: 30 },
      { carry: ['star', 'wearer'] },
      { advance: 5 },
    ],
  }),
  // 28.9 times 1.5, or 2.5 if the target is wet; one in a raincoat takes 28.9 and the other sparks.
  scene('star-strikes', 42, {
    prefabFiles: ['prefabs/pigman.lua', 'prefabs/electrocute_fx.lua', 'prefabs/raincoat.lua'],
    animations: { ...pigmanAnimations, shock_fx: ['shock_fx.zip'], torso_rain: ['torso_rain.zip'] },
    entities: [
      star,
      wearer,
      body('dry', 1.5),
      body('wet', -1.5, { tags: ['wet'] }),
      body('insulated', 0, { position: [0, 0, 1.5], inventory: true }),
      { id: 'coat', prefab: 'raincoat' },
      { id: 'pig', prefab: 'pigman', position: [0, 0, -1.5] },
    ],
    steps: [
      { equip: ['star', 'wearer'] },
      { equip: ['coat', 'insulated'] },
      { attack: ['wearer', 'dry'] },
      { advance: 15 },
      { attack: ['wearer', 'wet'] },
      { advance: 15 },
      { attack: ['wearer', 'insulated'] },
      { advance: 15 },
      { attack: ['wearer', 'pig'] },
      { advance: 60 },
    ],
  }),
  // Used up in the hand it is gone, and its wearer hears of it.
  scene('star-runs-out', 42, {
    entities: [star, wearer],
    steps: [
      { equip: ['star', 'wearer'] },
      { advance: 5 },
      { component: ['star', 'fueled', 'SetPercent', 0.002] },
      { advance: 60 },
    ],
  }),
  // So is one that lies on the ground.
  scene('star-emptied', 42, {
    entities: [star],
    steps: [{ advance: 5 }, { component: ['star', 'fueled', 'MakeEmpty'] }, { advance: 5 }],
  }),
  ...standardScenes('nightstick', { chains: ['sinking'], ...sources }),
];
