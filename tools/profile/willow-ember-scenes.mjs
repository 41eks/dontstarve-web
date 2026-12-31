import { defineScene, pigmanAnimations } from './scene-definition.mjs';
import { standardScenes } from './standard-scenes.mjs';

/**
 * Willow as far as the ember asks: a player who channels and has the skill, with what its `onactivate` adds
 * (skilltree_willow.lua): the tag and the bonus of TUNING.SKILLS.WILLOW_ALLEGIANCE_VS_SHADOW_BONUS.
 */
const willow = {
  id: 'willow',
  player: true,
  tags: ['character', 'ember_master', 'player_lunar_aligned'],
  health: 120,
  damage: 10,
  radius: 0.5,
  inventory: true,
  components: ['channelcaster', 'spellbookcooldowns'],
  skills: ['willow_allegiance_lunar_fire'],
  damageBonus: { shadow_aligned: 1.1 },
};
const ember = { id: 'ember', prefab: 'willow_ember' };
const pigman = (id, x, z) => ({ id, prefab: 'pigman', position: [x, 0, z] });
/** The only spell of the wheel with that skill alone, straight ahead: 5 of the 8 embers. */
const cast = [{ stackSize: ['ember', 8] }, { carry: ['ember', 'willow'] }, { cast: ['ember', 'willow', 1, 6, 0] }];

const scene = (name, seed, { entities, steps }) =>
  defineScene(name, seed, {
    entities,
    steps,
    positions: true,
    extraModules: ['ocean_util', 'recipe', 'components/lootdropper'],
    prefabFiles: [
      'prefabs/willow_ember.lua',
      'prefabs/flamethrower_fx.lua',
      'prefabs/warg_mutated_fx.lua',
      'prefabs/spellbookcooldown.lua',
      'prefabs/fx.lua',
      'prefabs/pigman.lua',
      'prefabs/meats.lua',
      'prefabs/pigskin.lua',
      'prefabs/punchingbag.lua',
    ],
    animations: {
      willow_embers: ['willow_embers.zip'],
      warg_mutated_breath_fx: ['warg_mutated_breath_fx.zip'],
      planar_resist_fx: ['planar_resist_fx.zip'],
      punchingbag: ['punchingbag.zip'],
      meat: ['meat.zip'],
      pigskin: ['pigskin.zip'],
      ...pigmanAnimations,
    },
  });

export const lunarFlameScenes = [
  ...standardScenes('willow_ember', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/willow_ember.lua'],
    animations: { willow_embers: ['willow_embers.zip'] },
  }),
  // Pigmen in front of the flame, beside it and behind Willow, for the 5 s it lasts.
  scene('flame-pigmen', 42, {
    entities: [
      willow,
      ember,
      pigman('near', 3, 0),
      pigman('middle', 6, 1),
      pigman('end', 9, -1),
      pigman('beside', 5, 6),
      pigman('behind', -4, 0),
    ],
    steps: [...cast, { advance: 200 }],
  }),
  // The three bags in a row: neither aligned nor planar, lunar and shadow.
  scene('flame-bags', 42, {
    entities: [
      willow,
      ember,
      { id: 'bag', prefab: 'punchingbag', position: [3, 0, 0] },
      { id: 'lunar', prefab: 'punchingbag_lunar', position: [5, 0, 0] },
      { id: 'shadow', prefab: 'punchingbag_shadow', position: [7, 0, 0] },
    ],
    steps: [...cast, { advance: 45 }],
  }),
  // Interrupted after 1 s: the flame stops, its cooldown of 13 s does not.
  scene('flame-interrupted', 42, {
    entities: [willow, ember, { id: 'bag', prefab: 'punchingbag', position: [3, 0, 0] }],
    steps: [...cast, { advance: 30 }, { stopChannel: 'willow' }, { advance: 380 }],
  }),
];
