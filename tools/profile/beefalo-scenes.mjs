import { defineScene } from './scene-definition.mjs';
import { standardScenes } from './standard-scenes.mjs';

/** beefalo.lua's fight and what it needs: its loot, its herd, and the components and behaviours only it loads. */
const beefalo = {
  noEvent: true,
  prefabFiles: [
    'prefabs/beefalo.lua',
    'prefabs/writeable_classified.lua',
    'prefabs/beefaloherd.lua',
    // beefaloherd.lua's periodicspawner only takes a prefab that exists.
    'prefabs/babybeefalo.lua',
    'prefabs/meats.lua',
    'prefabs/beefalowool.lua',
    'prefabs/horn.lua',
    'prefabs/poop.lua',
    'prefabs/flies.lua',
    'prefabs/fx.lua',
  ],
  animations: {
    beefalo: ['beefalo_basic.zip', 'beefalo_actions.zip', 'beefalo_actions_domestic.zip', 'beefalo_actions_quirky.zip'],
    meat: ['meat.zip'],
    beefalo_wool: ['beefalo_wool.zip'],
    horn: ['horn.zip'],
    poop: ['poop.zip'],
    flies: ['flies.zip'],
  },
  extraModules: [
    'behaviours/follow',
    'behaviours/faceentity',
    'behaviours/standstill',
    'behaviours/doaction',
    'behaviours/attackwall',
    'behaviours/chaseandattack',
    'components/lootdropper',
  ],
  // uniqueid.lua numbers each beefalo by it.
  worldComponents: ['uniqueprefabids'],
};

const calls = { combat: ['DoAttack', 'GetAttacked_Internal', 'ShareTarget', 'DropTarget', 'GiveUp'] };
const passerby = {
  id: 'passerby',
  player: true,
  tags: ['character'],
  health: 1000,
  damage: 34,
  radius: 0.5,
  position: [30, 0, 0],
  inventory: true,
};
/** Two of a herd, and `far` in a herd of its own that nobody comes near. */
const herd = [
  { id: 'subject', prefab: 'beefalo', position: [0, 0, 0] },
  { id: 'near', prefab: 'beefalo', position: [-6, 0, 0] },
  { id: 'far', prefab: 'beefalo', position: [90, 0, 0] },
];
// herdmember.lua makes the herd after 5 s; Retarget (beefalo.lua 315) runs each second.
const approach = [{ advance: 170 }, { moveTo: ['passerby', 1.5, 0, 0] }, { advance: 50 }];

export const beefaloScenes = [
  ...standardScenes('beefalo', {
    chains: ['combat', 'freeze'],
    ...beefalo,
    calls: { domesticatable: ['DeltaDomestication', 'DeltaObedience'] },
  }),
  /** The mating season: they go for who comes within 5, and let go once the chase is 30 from the herd (Lua 332). */
  defineScene('herd-mood', 42, {
    ...beefalo,
    season: 'spring',
    positions: true,
    entities: [...herd, passerby],
    steps: [...approach, { moveTo: ['passerby', 60, 0, 0] }, { advance: 240 }],
    calls,
  }),
  /** Out of season nobody is a target until they strike, and the chase ends only by the 6 s of beefalobrain.lua 24. */
  defineScene('herd-calm', 42, {
    ...beefalo,
    positions: true,
    entities: [...herd, passerby],
    steps: [
      ...approach,
      { attack: ['passerby', 'subject'] },
      { advance: 60 },
      { moveTo: ['passerby', 80, 0, 0] },
      { advance: 240 },
    ],
    calls,
  }),
  /**
   * The chain `fire` of a creature: MakeLargeBurnableCharacter takes no heat, so no dwarf star lights it, but the blow of
   * a torch does. It panics until the fire is out.
   */
  defineScene('torch-burns', 42, {
    ...beefalo,
    prefabFiles: [
      ...beefalo.prefabFiles,
      'prefabs/torch.lua',
      'prefabs/torchfire.lua',
      'prefabs/fire.lua',
      'prefabs/firefx_light.lua',
      'prefabs/character_fire.lua',
    ],
    animations: { ...beefalo.animations, fire_large_character: ['fire_large_character.zip'] },
    entities: [...herd, { ...passerby, position: [1.5, 0, 0] }, { id: 'torch', prefab: 'torch' }],
    steps: [{ equip: ['torch', 'passerby'] }, { advance: 5 }, { attack: ['passerby', 'subject'] }, { advance: 330 }],
    calls: { ...calls, burnable: ['Ignite', 'Extinguish'], health: ['DoFireDamage'] },
  }),
];
