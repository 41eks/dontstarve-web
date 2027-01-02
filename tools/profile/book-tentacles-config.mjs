import { tentacleBookScenes } from './book-tentacles-scenes.mjs';
import { standardScenes } from './standard-scenes.mjs';

/**
 * prefabs/books.lua, for `book_tentacles` (On Tentacles) and the tentacles of prefabs/tentacle.lua it calls, which
 * packages/prefab/tests/tentacleBookScenes.test.ts compares with books.ts, tentacle.ts and pigman.ts. The profile has no
 * `config`: books.ts keeps the book's definition by hand, so only the snapshot is written.
 */
const profile = {
  file: 'prefabs/books.lua',
  scenes: [
    ...tentacleBookScenes,
    ...standardScenes('book_tentacles', {
      chains: ['fire', 'sinking'],
      prefabFiles: ['prefabs/books.lua', 'prefabs/ash.lua'],
      animations: { books: ['books.zip'], ashes: ['ash.zip'] },
    }),
  ],
  scenarios: [],
};

export default { prefab: 'book_tentacles', profile };
