import assert from 'node:assert/strict';
import test from 'node:test';

import { emitPrefabScaffold } from './prefab-scaffold.mjs';

/** A scaffold of an unported prefab, an item unless `item` is false. */
const scaffold = (body, { item = true, before = '' } = {}) =>
  emitPrefabScaffold(
    `${before}
    local function fn()
      local inst = CreateEntity()
      ${item ? 'inst:AddComponent("inventoryitem")' : ''}
      ${body}
      return inst
    end
    return Prefab("newthing", fn)`,
    'prefabs/newthing.lua',
  );
const code = (...args) => scaffold(...args).replace(/^\s*\/\/.*\n/gm, '');

test('a public function with a same-name port is called and imported', () => {
  const output = code(`MakeInventoryPhysics(inst) MakeObstaclePhysics(inst, .5)
    MakeInventoryFloatable(inst, "med", nil, {1.1, .9, 1.1})
    MakeMediumBurnable(inst, nil, nil, true) MakeHauntableLaunch(inst) MakeSnowCovered(inst)`);
  for (const line of [
    'MakeInventoryPhysics(inst);',
    'MakeObstaclePhysics(inst, 0.5);',
    'MakeInventoryFloatable(inst, "med", undefined, [1.1, 0.9, 1.1]);',
    'MakeMediumBurnable(inst, undefined, undefined, true);',
    'MakeHauntableLaunch(inst);',
    'MakeSnowCovered(inst);',
  ]) {
    assert.ok(output.includes(`\n${line}\n`), `${line}\n${output}`);
  }
  const [imports, ...others] = output.match(/^import [^;]* from '\.\/standardcomponents';$/gm);
  assert.match(imports, /^import \{.*MakeInventoryPhysics,[^]*MakeSnowCovered,? \}/);
  assert.deepEqual(others, []);
});

test('an argument that is not known is a hole of its type', () => {
  const output = code(`MakeSmallBurnable(inst, TUNING.SMALL_BURNTIME)
    MakeObstaclePhysics(inst, TUNING.ROCK_RADIUS)
    MakeInventoryFloatable(inst, Size(), nil, Scale())
    MakeSmallBurnable(inst, 10, Vector3(0, 1, 0))`);
  assert.match(output, /MakeSmallBurnable\(inst, TODO<number>\(5\)\);/);
  assert.match(output, /MakeObstaclePhysics\(inst, TODO<number>\(6\)\);/);
  assert.match(
    output,
    /MakeInventoryFloatable\(inst, TODO<Parameters<typeof MakeInventoryFloatable>\[1\]>\(7\), undefined, TODO<Parameters<typeof MakeInventoryFloatable>\[3\]>\(7\)\);/,
  );
  assert.match(output, /MakeSmallBurnable\(inst, 10, TODO<Parameters<typeof MakeSmallBurnable>\[2\]>\(8\)\);/);
  // The collider of the port takes DST units.
  assert.doesNotMatch(scaffold('MakeObstaclePhysics(inst, TUNING.ROCK_RADIUS)'), /Units:|dstUnitsToWorld/);
});

test('a call that the TS signature does not take stays a hole', () => {
  // Only an item can be launched, and only a known entity is one.
  assert.doesNotMatch(code('MakeHauntableLaunch(inst)', { item: false }), /MakeHauntableLaunch/);
  assert.doesNotMatch(code('MakeSnowCovered(Other())'), /MakeSnowCovered/);
  // TS needs the height that the Lua leaves out.
  assert.doesNotMatch(code('MakeWaterObstaclePhysics(inst, 1)'), /MakeWaterObstaclePhysics/);
  // No port, and a function of the file itself.
  assert.doesNotMatch(code('MakeProjectilePhysics(inst)'), /MakeProjectilePhysics/);
  const own = code('MakeSnowCovered(inst)', { before: 'local function MakeSnowCovered(inst) end' });
  assert.doesNotMatch(own, /standardcomponents/);
});

test('a helper that adds a component finds the world, which an entity without one has to be given first', () => {
  const output = scaffold('MakeHauntableLaunch(inst)');
  assert.match(output, /let inst = TODO<NewthingInstance>\(\d+\);\n\s*inst\.BindWorld\(world\);/);
  assert.doesNotMatch(output, /The helpers/);
  assert.match(
    scaffold('local world = TheWorld MakeHauntableLaunch(inst)'),
    /\/\/ The helpers [^]*inst\.BindWorld\(world\)/,
  );
  assert.doesNotMatch(scaffold('MakeInventoryPhysics(inst) MakeSnowCoveredPristine(inst)'), /The helpers/);
});
