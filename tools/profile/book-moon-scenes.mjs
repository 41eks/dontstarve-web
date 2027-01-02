import { defineScene, pigmanAnimations } from './scene-definition.mjs';

/** Wickerbottom as far as the book asks, by whose name GetString finds her line; `spawnprotection` keeps sanity:OnUpdate from asking for a player\x27s stategraph. */
const reader = {
  id: 'wickerbottom',
  player: true,
  tags: ['spawnprotection'],
  health: 150,
  damage: 10,
  radius: 0.5,
  inventory: true,
  position: [60, 0, 0],
  components: ['sanity', 'reader', 'talker'],
};
const book = { id: 'book', prefab: 'book_moon', position: [60, 0, 0] };
const moondial = { id: 'dial', prefab: 'moondial', position: [0, 0, 0] };
const pigman = { id: 'pig', prefab: 'pigman', position: [6, 0, 0] };
const read = { read: ['book', 'wickerbottom'] };

/** Under the original clock and worldstate, which carry the moon phase from the book to the moon dial and the pigman. */
const scene = (name, seed, { phase, steps }) =>
  defineScene(name, seed, {
    clock: { phase },
    // The reader stands far from the pigman, whom the werepig would go for.
    entities: [reader, book, moondial, pigman],
    steps: [{ carry: ['book', 'wickerbottom'] }, { advance: 30 }, ...steps],
    extraModules: ['ocean_util', 'recipe', 'components/lootdropper'],
    prefabFiles: [
      'prefabs/books.lua',
      'prefabs/moondial.lua',
      'prefabs/globalmapicon.lua',
      'prefabs/fx.lua',
      'prefabs/pigman.lua',
    ],
    animations: {
      moondial: ['moondial.zip'],
      pigman: [...pigmanAnimations.pigman, 'werepig_basic.zip', 'werepig_actions.zip'],
    },
    calls: { finiteuses: ['Use'], talker: ['Say'] },
    engineCalls: { Light: ['Enable', 'SetRadius'], AnimState: ['SetBuild', 'SetLightOverride'] },
  });

export const bookMoonScenes = [
  // The full moon shows a tick later; a second reading fails. The next phase is the day after: the pigman turns back.
  scene('moon-night', 42, {
    phase: 'night',
    steps: [
      read,
      { advance: 1 },
      { read: ['book', 'wickerbottom', 'ALREADYFULLMOON'] },
      { advance: 240 },
      { nextPhase: true },
      { advance: 240 },
    ],
  }),
  // By day the moon dial fills all the same, but there is no full moon for the pigman until night falls, after dusk.
  scene('moon-day', 42, {
    phase: 'day',
    steps: [read, { advance: 240 }, { nextPhase: true }, { advance: 60 }, { nextPhase: true }, { advance: 240 }],
  }),
];
