import type { SaveCatalog } from './deserialize';
import type { PrefabComponentParser } from './prefabComponents';
import { array, fail, number, object, string } from './validation';
import type { AgeSave } from '../../packages/componets/src/age';
import type { RerollData } from '@dontstarve-web/prefab/player_common';

export function readAge(value: unknown, path: string): AgeSave {
  const data = object(value, path, ['age', 'ispaused']);
  if (data.ispaused !== undefined && data.ispaused !== true) {
    fail(path + '.ispaused', 'expected true');
  }
  return { age: number(data.age, path + '.age'), ...(data.ispaused ? { ispaused: true } : {}) };
}
export function readBufferedBuilds(value: unknown, at: string, catalog: SaveCatalog) {
  const bufferedIds = new Set<string>();
  return array(value, at, 1000).map((value, i) => {
    const path = `${at}[${i}]`;
    const o = object(value, path, ['recipeId', 'skinId']);
    const recipeId = string(o.recipeId, `${path}.recipeId`);
    if (!Object.hasOwn(catalog.recipes, recipeId) || !catalog.recipes[recipeId].buffered || bufferedIds.has(recipeId)) {
      fail(`${path}.recipeId`, 'unknown, unbuffered or duplicate recipe');
    }
    bufferedIds.add(recipeId);
    const skinId = o.skinId === undefined ? undefined : string(o.skinId, `${path}.skinId`);
    if (skinId !== undefined && !catalog.recipeSkins[recipeId]?.includes(skinId)) {
      fail(`${path}.skinId`, 'invalid recipe skin');
    }
    return { recipeId, ...(skinId === undefined ? {} : { skinId }) };
  });
}

// multiplayer_portal.lua 391-397. Validate pending players as strictly as the current Session player.
export const portalComponents: PrefabComponentParser = (value, path, { catalog }) => {
  const data = object(value, path, ['players']);
  if (data.players === undefined) {
    return {};
  }
  const entries = object(data.players, path + '.players', Object.keys(data.players ?? {}));
  const players: Record<string, RerollData> = Object.create(null);
  for (const [userid, entry] of Object.entries(entries)) {
    const at = path + '.players.' + userid;
    string(userid, at);
    const saved = object(entry, at, ['age', 'builder', 'curses']);
    object(saved.curses, at + '.curses', []);
    const builder =
      saved.builder === undefined ? undefined : object(saved.builder, at + '.builder', ['buffered_builds']);
    players[userid] = {
      ...(saved.age === undefined ? {} : { age: readAge(saved.age, at + '.age') }),
      ...(builder
        ? {
            builder: {
              buffered_builds: readBufferedBuilds(builder.buffered_builds, at + '.builder.buffered_builds', catalog),
            },
          }
        : {}),
      curses: {},
    };
  }
  return { players };
};
