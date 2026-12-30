import { tentacleBookScenes } from './book-tentacles-scenes.mjs';

/**
 * prefabs/books.lua, for `book_tentacles` (On Tentacles) and the tentacles of prefabs/tentacle.lua it calls. Both are ported
 * already, books.ts and tentacle.ts with schemas of their own, so the profile has no `config` and only its snapshot is
 * written: the scenes to compare them with.
 */
const profile = {
  file: 'prefabs/books.lua',
  scenes: tentacleBookScenes,
  scenarios: [],
};

export default { prefab: 'book_tentacles', profile };
