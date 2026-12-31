import { defineScene } from './scene-definition.mjs';
import { standardScenes } from './standard-scenes.mjs';

const scene = (name, seed, rest) =>
  defineScene(name, seed, {
    ...rest,
    prefabFiles: ['prefabs/armor_lunarplant.lua', 'prefabs/bramblefx.lua', 'prefabs/hitsparks_fx.lua'],
    animations: { armor_lunarplant: ['armor_lunarplant.zip'], bramblefx: ['bramblefx.zip'] },
  });

/** Wormwood as far as the armor asks: a player with its tag, health and an inventory. */
const wormwood = {
  id: 'wormwood',
  player: true,
  tags: ['plantkin'],
  health: 150,
  damage: 34,
  radius: 0.5,
  inventory: true,
};
const husk = { id: 'husk', prefab: 'armor_lunarplant_husk', position: [1, 0, 0] };
const foe = { id: 'foe', tags: ['character'], health: 500, damage: 34, radius: 0.5, position: [1.5, 0, 0] };
const wear = { equip: ['husk', 'wormwood'] };
const hit = { attack: ['foe', 'wormwood'] };
const strike = { attack: ['wormwood', 'foe'] };

export const huskScenes = [
  ...standardScenes('armor_lunarplant_husk', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/armor_lunarplant.lua'],
    animations: { armor_lunarplant: ['armor_lunarplant.zip'] },
  }),
  // Every hit reflects planar damage at once; the thorns follow only outside their cooldown of 0.3 s, so not the second.
  scene('husk-reflect', 42, {
    entities: [wormwood, husk, foe],
    steps: [wear, hit, { advance: 5 }, hit, { advance: 15 }, hit, { advance: 20 }],
  }),
  // With the skill the third attack in a row releases thorns. One within the cooldown sets the count back to 0, so it
  // takes three more.
  scene('husk-third-attack', 42, {
    entities: [{ ...wormwood, skills: ['wormwood_armor_bramble'] }, husk, foe],
    steps: [wear, ...[15, 15, 5, 15, 15, 15, 15].flatMap(ticks => [strike, { advance: ticks }])],
  }),
];
