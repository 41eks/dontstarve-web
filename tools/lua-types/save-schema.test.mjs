import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { savedPrefabData, staticSaveData } from './save-data.mjs';
import { collectSaveData, pythonModule, saveSchema, tsModule } from './save-schema.mjs';
import { typeText } from './types.mjs';

const PREFAB = `
local function OnSave(inst, data)
  data.level = math.max(inst.level, 1)
  if inst.lit then
    data.lit = true
  end
  data.name = "stone"
end

local function OnLoad(inst, data)
  if data ~= nil and data.oldlevel then
    inst.level = data.level
  end
end

local function fn()
  local inst = CreateEntity()
  inst.level = 3
  inst.OnSave = OnSave
  inst.OnLoad = OnLoad
  return inst
end

return Prefab("rock_thing", fn)
`;

/** A DST scripts folder with one prefab file and one component, and a cluster with one snapshot. */
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'save-schema-'));
  const root = join(dir, 'scripts');
  mkdirSync(join(root, 'prefabs'), { recursive: true });
  mkdirSync(join(root, 'components'), { recursive: true });
  writeFileSync(join(root, 'prefabs', 'rock_thing.lua'), PREFAB);
  writeFileSync(join(root, 'components', 'health.lua'), 'return {}');
  const session = join(dir, 'cluster', 'Master', 'save', 'session', 'ABC');
  mkdirSync(session, { recursive: true });
  writeFileSync(
    join(session, '0000000001'),
    [
      'local savedata = {}',
      'local tablefunctions = {}',
      'tablefunctions["ents_rock_thing_fn"] = function()',
      'return {{x=1,z=2,data={health={health=10},level=2,name="stone",add_component_if_missing=true}},' +
        '{x=3,z=4,data={level=1,name="pebble",lit=true,tags={}}}}',
      'end',
      'return savedata',
    ].join('\n'),
  );
  return { root, cluster: join(dir, 'cluster'), snapshots: join(dir, 'snapshots') };
}

test('the Lua of a prefab gives the fields its OnSave writes and its OnLoad reads', () => {
  const { root } = fixture();
  const [save, load] = staticSaveData('prefabs/rock_thing.lua', PREFAB, root);
  assert.equal(save.slot, 'OnSave');
  assert.deepEqual(save.prefabs, ['rock_thing']);
  const written = Object.fromEntries(
    [...save.fields].map(([name, field]) => [name, [typeText(field.type), field.optional]]),
  );
  assert.deepEqual(written, { level: ['number', false], lit: ['boolean', true], name: ['string', false] });
  assert.equal(load.slot, 'OnLoad');
  assert.deepEqual([...load.fields.keys()].sort(), ['level', 'oldlevel']);
});

test('a snapshot is read as literals, without the components and the keys the engine adds', () => {
  const { cluster } = fixture();
  const found = savedPrefabData(cluster, new Set(['health']));
  assert.deepEqual(found.get('rock_thing'), [
    { level: 2, name: 'stone' },
    { level: 1, name: 'pebble', lit: true, tags: {} },
  ]);
});

test('the schema merges the evidence, and the TS and Python modules follow it', () => {
  const { root, cluster, snapshots } = fixture();
  const schema = saveSchema(collectSaveData(root, { cluster, snapshots }), new Set(['health']));
  const def = schema.$defs.rock_thing;
  assert.equal(def.title, 'RockThingSaveData');
  // The code writes level and name always; a snapshot without lit, and the code's condition, leave it out.
  assert.deepEqual(def.required, ['level', 'name']);
  assert.deepEqual(def.properties.name.examples, ['pebble', 'stone']);
  assert.deepEqual(def.properties.name['x-dst-sources'], ['save', 'static']);
  // Only OnLoad reads oldlevel: a save may lack it, and nothing gives its type.
  assert.deepEqual(def.properties.oldlevel['x-dst-sources'], ['static']);
  // An empty Lua table is a list or a record.
  assert.deepEqual(def.properties.tags.type, ['array', 'object']);
  const ts = tsModule(schema);
  assert.match(ts, /export interface RockThingSaveData \{[\s\S]*?\n {2}level: number;[\s\S]*?\n {2}lit\?: boolean;/);
  assert.match(ts, /\n {2}oldlevel\?: unknown;/);
  assert.match(ts, /export interface PrefabSaveData \{\n {2}rock_thing: RockThingSaveData;/);
  const python = pythonModule(schema);
  assert.match(
    python,
    /RockThingSaveData = with_config\(STRICT\)\(TypedDict\("RockThingSaveData", \{\n {4}"level": Number,/,
  );
  assert.match(python, /"lit": NotRequired\[StrictBool\],/);
  assert.match(python, /"add_component_if_missing",\n {4}"health",/);
  assert.match(python, /PREFAB_SAVE_DATA = \{\n {4}"rock_thing": RockThingSaveData,\n\}/);
});
