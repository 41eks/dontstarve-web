import { defineScene, pigmanAnimations } from './scene-definition.mjs';

/**
 * Wickerbottom as far as the book and the tentacles ask: a player who can read, with sanity. `character` lets a tentacle
 * take the reader for a target; `spawnprotection` keeps sanity:OnUpdate from asking for a player's stategraph.
 */
const reader = {
  id: 'reader',
  player: true,
  tags: ['character', 'spawnprotection'],
  health: 150,
  damage: 10,
  radius: 0.5,
  inventory: true,
  components: ['sanity', 'reader'],
};
const book = { id: 'book', prefab: 'book_tentacles' };
/** Six pigmen in a ring of 5 around the reader: the tentacles rise 3 to 8 away. */
const pigmen = [0, 1, 2, 3, 4, 5].map(index => ({
  id: `pig${index + 1}`,
  prefab: 'pigman',
  position: [5 * Math.cos((index * Math.PI) / 3), 0, 5 * Math.sin((index * Math.PI) / 3)],
}));

const scene = (name, seed, { entities, steps }) =>
  defineScene(name, seed, {
    entities,
    steps,
    positions: true,
    extraModules: ['ocean_util', 'recipe', 'components/lootdropper'],
    prefabFiles: [
      'prefabs/books.lua',
      'prefabs/tentacle.lua',
      'prefabs/fx.lua',
      'prefabs/pigman.lua',
      'prefabs/meats.lua',
      'prefabs/pigskin.lua',
      'prefabs/tentaclespike.lua',
      'prefabs/tentaclespots.lua',
    ],
    animations: {
      tentacle: ['tentacle.zip'],
      splash_ocean: ['splash_ocean.zip'],
      meat: ['meat.zip'],
      pigskin: ['pigskin.zip'],
      ...pigmanAnimations,
    },
    calls: { finiteuses: ['Use'] },
  });

export const tentacleBookScenes = [
  // Read among pigmen: three tentacles, 0.33 s apart, which strike the pigmen, who fight back.
  scene('tentacles-pigmen', 42, {
    entities: [reader, book, ...pigmen],
    steps: [{ carry: ['book', 'reader'] }, { read: ['book', 'reader'] }, { advance: 450 }],
  }),
  // Without a target they play one round of strikes where they rise and sink back.
  scene('tentacles-alone', 42, {
    entities: [reader, book],
    steps: [
      { carry: ['book', 'reader'] },
      { read: ['book', 'reader'] },
      { moveTo: ['reader', 40, 0, 0] },
      { advance: 150 },
    ],
  }),
];
