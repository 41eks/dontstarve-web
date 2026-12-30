import { bookMoonScenes } from './book-moon-scenes.mjs';

/**
 * prefabs/books.lua, for `book_moon`. moondial.ts and pigman.ts, which answer the full moon, are ported with schemas of
 * their own, so the profile has no `config` and only its snapshot is written: the scenes to compare them with.
 */
const profile = {
  file: 'prefabs/books.lua',
  scenes: bookMoonScenes,
  scenarios: [],
};

export default { prefab: 'book_moon', profile };
