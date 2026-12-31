import { tentacleBookScenes } from './book-tentacles-scenes.mjs';

/**
 * prefabs/books.lua, for `book_tentacles` (On Tentacles) and the tentacles of prefabs/tentacle.lua it calls, which
 * packages/prefab/tests/tentacleBookScenes.test.ts compares with books.ts, tentacle.ts and pigman.ts. The profile has no
 * `config`: books.ts keeps the book's definition by hand, so only the snapshot is written.
 */
const profile = {
  file: 'prefabs/books.lua',
  scenes: tentacleBookScenes,
  scenarios: [],
};

export default { prefab: 'book_tentacles', profile };
