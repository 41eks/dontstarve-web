// The generated types of the prefabs' own save data (tools/lua-types/save-schema.mjs) for the scaffolds: the `data` of a
// prefab's OnSave, OnPreLoad and OnLoad is EntityPersistData with the fields of the prefabs that run it.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { schemaFields } from './event-types.mjs';
import { typeDeclaration } from './ts-components.mjs';

const root = new URL('../..', import.meta.url).pathname;
export const SAVE_DATA_SCHEMA = 'packages/prefab/src/generated/save-data.schema.json';
export const SAVE_DATA_MODULE = 'packages/prefab/src/generated/saveData.ts';

const PLAIN_KINDS = new Set(['number', 'string', 'boolean']);

let schema;
function saveSchema() {
  if (schema === undefined) {
    const path = join(root, SAVE_DATA_SCHEMA);
    schema = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
  }
  return schema;
}

/**
 * `{ type, names, fields }` for the `data` of a save callback that the entities of one prefab run: `type` is
 * `EntityPersistData & BeefaloSaveData`, `names` the generated types it reads, `fields` the field shapes
 * (event-types.mjs) of EntityPersistData's and the prefab's. Undefined when the callback is shared by several
 * prefabs, as their instance type is, or the prefab has no schema.
 */
export function saveDataType(prefabs, persistFields) {
  const def = prefabs?.length === 1 ? saveSchema()?.$defs[prefabs[0]] : undefined;
  if (!def) {
    return undefined;
  }
  const names = [def.title];
  const fields = new Map(persistFields);
  for (const name of names) {
    const declaration = typeDeclaration(SAVE_DATA_MODULE, name);
    for (const [key, field] of schemaFields(declaration?.node.members ?? [])) {
      // The prefab's own fields are plain values of a record it writes and reads back.
      fields.set(key, PLAIN_KINDS.has(field.kind) ? { ...field, writable: true } : field);
    }
  }
  return { type: ['EntityPersistData', ...names].join(' & '), names, fields };
}

let names;
/** The types the generated module exports, with the module a prefab scaffold imports them from. */
export function saveDataImports() {
  if (!names) {
    const path = join(root, SAVE_DATA_MODULE);
    const text = existsSync(path) ? readFileSync(path, 'utf8') : '';
    names = [...text.matchAll(/^export interface (\w+)/gm)].map(([, name]) => [name, './generated/saveData']);
  }
  return names;
}
