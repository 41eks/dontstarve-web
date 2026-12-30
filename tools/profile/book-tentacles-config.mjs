import { tentacleBookScenes } from './book-tentacles-scenes.mjs';

/**
 * prefabs/books.lua, for `book_tentacles` (On Tentacles) and the tentacles of prefabs/tentacle.lua it calls. The tentacle
 * and the pigman are ported, and packages/prefab/tests/tentacleBookScenes.test.ts compares them with these scenes; the
 * book itself is not. The profile has no `config`, so only its snapshot is written.
 */
const profile = {
  file: 'prefabs/books.lua',
  scenes: tentacleBookScenes,
  scenarios: [],
};

export default { prefab: 'book_tentacles', profile };
