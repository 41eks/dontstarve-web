import { defineScene, pigmanAnimations } from './scene-definition.mjs';
import { standardScenes } from './standard-scenes.mjs';

const player = (id, x, z = 0) => ({
  id,
  position: [x, 0, z],
  health: 10000,
  damage: 10,
  radius: 0.5,
  tags: ['character'],
  player: true,
  inventory: true,
  components: ['freezable'],
});

/**
 * Klaus and the two deer he brings (klaus.lua SpawnDeer) against a player and the pigman beside them. Every step after the
 * first target is the original's: SGklaus command_pre picks a deer whose spell is ready and pushes `deercast`, first at the
 * red one, whose fire circle lights the pigman (deer_fx.lua OnUpdateFireCircle), then at the blue one, whose ice circle
 * puts it out the tick after it appears and, from TriggerFX on, freezes it and the player (OnUpdateIceCircle). Klaus and
 * the deer resist the circles. The seed is one with which the pigman lives that long; the far one stays out of it.
 */
export const deerScenes = [
  defineScene('deer-circles', 54, {
    noEvent: true,
    entities: [
      { id: 'klaus', prefab: 'klaus', position: [0, 0, 0] },
      player('player', 8),
      { id: 'near', prefab: 'pigman', position: [8, 0, 2] },
      { id: 'far', prefab: 'pigman', position: [120, 0, 0] },
    ],
    steps: [{ call: ['klaus', 'SpawnDeer'] }, { target: ['klaus', 'player'] }, { advance: 1130 }],
    extraModules: [
      'tiledefs',
      'recipes',
      'ocean_util',
      'components/lootdropper',
      'behaviours/follow',
      'behaviours/leash',
      'behaviours/faceentity',
      'behaviours/standstill',
    ],
    prefabFiles: [
      'prefabs/klaus.lua',
      'prefabs/deer.lua',
      'prefabs/deer_fx.lua',
      'prefabs/pigman.lua',
      'prefabs/character_fire.lua',
      'prefabs/firefx_light.lua',
      'prefabs/shatter.lua',
      'prefabs/fx.lua',
      'prefabs/meats.lua',
      'prefabs/ash.lua',
      'prefabs/pigskin.lua',
    ],
    animations: {
      ...pigmanAnimations,
      klaus: ['klaus_basic.zip', 'klaus_actions.zip'],
      deer: ['deer_basic.zip', 'deer_action.zip'],
      deer_ice_circle: ['deer_ice_circle.zip'],
      deer_ice_fx: ['deer_ice_fx.zip'],
      deer_ice_burst: ['deer_ice_burst.zip'],
      deer_ice_flakes: ['deer_ice_flakes.zip'],
      deer_ice_charge: ['deer_ice_charge.zip'],
      deer_fire_circle: ['deer_fire_circle.zip'],
      deer_fire_burst: ['deer_fire_burst.zip'],
      deer_fire_flakes: ['deer_fire_flakes.zip'],
      deer_fire_charge: ['deer_fire_charge.zip'],
      ashes: ['ash.zip'],
      meat: ['meat.zip'],
      pigskin: ['pigskin.zip'],
      fire_large_character: ['fire_large_character.zip'],
      frozen_shatter: ['frozen_shatter.zip'],
    },
    calls: {
      burnable: ['Ignite'],
      commander: ['AddSoldier'],
    },
  }),
  // The deer without a gem, which the circles reach.
  ...standardScenes('deer', {
    chains: ['combat', 'freeze', 'ignite'],
    prefabFiles: ['prefabs/deer.lua', 'prefabs/meats.lua', 'prefabs/boneshard.lua', 'prefabs/deer_antler.lua'],
    animations: { deer: ['deer_basic.zip', 'deer_action.zip'], meat: ['meat.zip'] },
    extraModules: [
      'components/lootdropper',
      'behaviours/attackwall',
      'behaviours/follow',
      'behaviours/leash',
      'behaviours/faceentity',
      'behaviours/standstill',
    ],
  }),
];
