import { defineScene, pigmanAnimations } from './scene-definition.mjs';
import { standardScenes } from './standard-scenes.mjs';

const EFFECTS = {
  red: ['fire_circle', 'fire_burst', 'fire_flakes', 'fire_charge'],
  blue: ['ice_circle', 'ice_fx', 'ice_burst', 'ice_flakes', 'ice_charge'],
};
const other = { red: 'blue', blue: 'red' };
const circleOf = { red: 'deer_fire_circle', blue: 'deer_ice_circle' };

const shared = {
  noEvent: true,
  extraModules: [
    'tiledefs',
    'recipes',
    'ocean_util',
    'components/lootdropper',
    'behaviours/attackwall',
    'behaviours/follow',
    'behaviours/leash',
    'behaviours/faceentity',
    'behaviours/standstill',
  ],
  prefabFiles: [
    'prefabs/deer.lua',
    'prefabs/deer_fx.lua',
    'prefabs/gem.lua',
    'prefabs/meats.lua',
    'prefabs/pigman.lua',
    'prefabs/pigskin.lua',
    'prefabs/ash.lua',
    'prefabs/character_fire.lua',
    'prefabs/firefx_light.lua',
    'prefabs/shatter.lua',
    'prefabs/fx.lua',
  ],
  animations: {
    ...pigmanAnimations,
    ...Object.fromEntries(
      Object.values(EFFECTS).flatMap(names => names.map(name => [`deer_${name}`, [`deer_${name}.zip`]])),
    ),
    deer: ['deer_basic.zip', 'deer_action.zip'],
    deer_unshackle: ['deer_unshackle.zip'],
    gems: ['gems.zip'],
    meat: ['meat.zip'],
    pigskin: ['pigskin.zip'],
    ashes: ['ash.zip'],
    fire_large_character: ['fire_large_character.zip'],
    frozen_shatter: ['frozen_shatter.zip'],
  },
};

const player = (position, options = {}) => ({
  id: 'player',
  player: true,
  userid: 'KU_player',
  tags: ['character'],
  health: 10000,
  damage: 10,
  radius: 0.5,
  position,
  inventory: true,
  components: ['freezable'],
  ...options,
});

/** What stands in for Klaus: a commander that resists the circles, as he does, and does nothing by itself. */
const keeper = position => ({
  id: 'keeper',
  tags: ['epic', 'deergemresistance'],
  health: 10000,
  damage: 10,
  radius: 1,
  position,
  components: ['commander'],
});

/**
 * Klaus dies twice: the first time he breaks his chains (klaus.lua IsUnchained). Then his deer no longer keep their places
 * but chase whoever they fight, for as long as his body lies there (deergemmedbrain.lua ShouldChase).
 */
const klausDead = defineScene('klaus-dead', 42, {
  ...shared,
  entities: [{ id: 'klaus', prefab: 'klaus', position: [0, 0, 0] }, player([9, 0, 0])],
  steps: [
    { call: ['klaus', 'SpawnDeer'] },
    { target: ['klaus', 'player'] },
    { advance: 60 },
    { health: ['klaus', 1] },
    { hit: ['klaus', 'player', 10] },
    { advance: 300 },
    { health: ['klaus', 1] },
    { hit: ['klaus', 'player', 10] },
    { advance: 240 },
  ],
  prefabFiles: [
    ...shared.prefabFiles,
    'prefabs/klaus.lua',
    'prefabs/staff_castinglight.lua',
    'prefabs/charcoal.lua',
    'prefabs/deer_antler.lua',
    'prefabs/sketch.lua',
  ],
  animations: {
    ...shared.animations,
    klaus: ['klaus_basic.zip', 'klaus_actions.zip'],
    monstermeat: ['meat_monster.zip'],
    charcoal: ['charcoal.zip'],
    deer_antler: ['deer_antler.zip'],
    blueprint_sketch: ['blueprint_sketch.zip'],
  },
});

/** How deer_<gem> fights with and without a keeper, beside the scenes every creature has. Klaus's own are in deer-scenes.mjs. */
export function gemDeerScenes(gem) {
  const prefab = `deer_${gem}`;
  const { noEvent: _noEvent, ...standard } = shared;
  return [
    // The fire chain asks for whatever has a propagator, which the red deer has not; the blue one takes no heat.
    ...standardScenes(prefab, { chains: gem === 'blue' ? ['combat', 'setOnFire'] : ['combat'], ...standard }),
    /**
     * Struck once, it chases the player, hits them, and casts at them alone as soon as deercast_cd lets it (SGdeer.lua
     * doattack). `near` stands in the circle, `far` well out of it. Left alone, it gives up and breaks its chains.
     */
    defineScene('lone-cast', 42, {
      ...shared,
      entities: [
        { id: 'subject', prefab, position: [0, 0, 0] },
        player([4, 0, 0]),
        { id: 'near', prefab: 'pigman', position: [5, 0, 0] },
        { id: 'far', prefab: 'pigman', position: [120, 0, 0] },
      ],
      steps: [
        { advance: 5 },
        { hit: ['subject', 'player', 10] },
        { advance: 420 },
        { moveTo: ['player', 200, 0, 0] },
        { advance: 360 },
      ],
    }),
    /**
     * On its keeper's command it casts at all who fight them: a circle for each that stands apart, one for the two that do
     * not. `far` is out of DEER_GEMMED_CAST_RANGE. Without the keeper it breaks its chains: the gem, a deer and the fx.
     */
    defineScene('commanded', 42, {
      ...shared,
      entities: [
        keeper([0, 0, 0]),
        { id: 'subject', prefab, position: [2, 0, 0] },
        player([8, 0, 0]),
        player([8, 0, 1], { id: 'beside', userid: 'KU_beside' }),
        player([0, 0, 8], { id: 'apart', userid: 'KU_apart' }),
        player([40, 0, 0], { id: 'far', userid: 'KU_far' }),
      ],
      steps: [
        { enlist: ['keeper', 'subject'] },
        { advance: 30 },
        { target: ['keeper', 'player'] },
        { push: ['subject', 'deercast'] },
        { advance: 300 },
        { remove: 'keeper' },
        { advance: 150 },
      ],
      calls: { commander: ['AddSoldier'] },
    }),
    /** `subject` is put into the circle of the other gem and runs out of it, `own` into one of its own and stays (deer_fx.lua shouldavoidmagic). */
    defineScene('avoids-magic', 42, {
      ...shared,
      positions: true,
      entities: [
        keeper([0, 0, 0]),
        { id: 'circle', prefab: circleOf[other[gem]], position: [0, 0, 6] },
        { id: 'owncircle', prefab: circleOf[gem], position: [0, 0, -6] },
        { id: 'subject', prefab, position: [2, 0, 0] },
        { id: 'own', prefab, position: [-2, 0, 0] },
      ],
      steps: [
        { enlist: ['keeper', 'subject'] },
        { enlist: ['keeper', 'own'] },
        { advance: 60 },
        { moveTo: ['subject', 0, 0, 6] },
        { moveTo: ['own', 0, 0, -6] },
        { advance: 60 },
      ],
      calls: { commander: ['AddSoldier'] },
    }),
    ...(gem === 'red' ? [klausDead] : []),
  ];
}
