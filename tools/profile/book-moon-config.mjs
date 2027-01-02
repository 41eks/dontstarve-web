import { bookMoonScenes } from './book-moon-scenes.mjs';
import { standardScenes } from './standard-scenes.mjs';

/**
 * prefabs/books.lua, for `book_moon`. moondial.ts and pigman.ts, which answer the full moon, are ported with schemas of
 * their own, so the profile has no `config` and only its snapshot is written: the scenes to compare them with.
 */
const profile = {
  file: 'prefabs/books.lua',
  scenes: [
    ...bookMoonScenes,
    ...standardScenes('book_moon', {
      chains: ['fire', 'sinking'],
      prefabFiles: ['prefabs/books.lua', 'prefabs/ash.lua'],
      animations: { books: ['books.zip'], ashes: ['ash.zip'] },
    }),
  ],
  scenarios: [],
};

export default { prefab: 'book_moon', profile };
