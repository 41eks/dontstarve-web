import assert from 'node:assert/strict';
import test from 'node:test';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';

const scaffold = (source, options) => emitPrefabScaffold(source, 'prefabs/newthing.lua', options);
const code = text => text.replace(/^\s*\/\/.*\n/gm, '');
const MODES = [{}, { stateDrafts: true }];

test('a spawned local stays known to the statements after it', () => {
  const source = `local function OnHit(inst, name)
    local fx = SpawnPrefab("vex_hit")
    if name == "shadow" then fx.AnimState:SetMultColour(0, 0, 0, 1) end
    fx.Transform:SetPosition(inst.Transform:GetWorldPosition())
    fx.Transform:SetRotation(inst.Transform:GetRotation())
  end`;
  for (const options of MODES) {
    assert.match(code(scaffold(source, options)), /\nfx!\.copyPosition\(inst\.getPosition\(\)\);/);
  }
  assert.match(scaffold(source, MODES[1]), /JS draft: fx!\.setRotation\(inst\.rotation\);/);
});

test('SpawnPrefab(id).Transform:SetPosition(x, y, z) keeps its chain', () => {
  const source = `local function OnHit(inst, id)
    local x, y, z = inst.Transform:GetWorldPosition()
    SpawnPrefab("vex_hit").Transform:SetPosition(x, y, z)
    SpawnPrefab("vex_hit").Transform:SetPosition(x, 0, z)
    SpawnPrefab("vex_hit").Transform:SetPosition(x + 1, 0, z)
    SpawnPrefab("vex_hit").Transform:SetPosition(inst.Transform:GetWorldPosition())
  end`;
  for (const options of MODES) {
    const output = code(scaffold(source, options));
    const spawn = String.raw`inst\.worldServices\?\.spawnPrefab\?\.\("vex_hit", `;
    assert.match(output, /\nlet \{ x, y, z \} = inst\.getPosition\(\);/);
    assert.match(output, new RegExp(`\n${spawn}inst\\.getPosition\\(\\)\\)\\?\\.setPosition\\(x, y, z\\);`));
    assert.match(output, new RegExp(`\n${spawn}TODO<Vector3>\\(4\\)\\)\\?\\.setPosition\\(x, 0, z\\);`));
    // A DST length beside a world coordinate is left to the port.
    assert.match(
      output,
      new RegExp(`\n${spawn}TODO<Vector3>\\(5\\)\\)\\?\\.setPosition\\(TODO<number>\\(5\\), 0, z\\);`),
    );
    assert.match(output, new RegExp(`\n${spawn}inst\\.getPosition\\(\\)\\);`));
  }
});

test('without an entity that leads to the world the chain is a draft', () => {
  const source = `local function Puff(x, z) SpawnPrefab("vex_hit").Transform:SetPosition(x, 0, z) end`;
  assert.match(scaffold(source), /JS draft: SpawnPrefab\("vex_hit"\)\.setPosition\(x, 0, z\);\nTODO<void>\(1\);/);
  // Nothing says that x and z are world units.
  assert.doesNotMatch(scaffold(source, { stateDrafts: true }), /JS draft/);
});

test('coordinates are declared once, and marked as used when only holes read them', () => {
  const output = code(
    scaffold(`local function fn(inst, other)
      local x, _, z = inst.Transform:GetWorldPosition()
      local x2, y2 = other.Transform:GetWorldPosition()
      do local x, y, z = other.Transform:GetWorldPosition() end
      inst.Transform:SetPosition(x2, 0, z)
    end`),
  );
  assert.match(
    output,
    /let \{ x, y: _, z \} = inst\.getPosition\(\);\nvoid \[x, _, z\];|let \{ x, y: _, z \} = inst\.getPosition\(\);\nvoid \[x, _\];/,
  );
  assert.match(output, /let \{ x: x2, y: y2 \} = other\.getPosition\(\);\nvoid \[y2\];/);
  assert.match(output, /\ninst\.setPosition\(x2, 0, z\);/);
});

test('a position v:Get() makes v a vector, and a field of unknown type has a draft', () => {
  const source = `local function plant(pt, data)
    local sapling = SpawnPrefab("acorn_sapling")
    sapling.Transform:SetPosition(pt:Get())
    sapling.Transform:SetPosition(data.pos:Get())
  end
  local function onhit(inst, pos, offset)
    local x, y, z = pos:Get()
    inst.Transform:SetPosition(pos:Get())
    inst.Transform:SetPosition((pos + offset):Get())
    SpawnPrefab("vex_hit").Transform:SetPosition(pos:Get())
    SpawnPrefab("vex_hit").Transform:SetPosition(x, 0, z)
  end`;
  for (const options of MODES) {
    const output = scaffold(source, options);
    assert.match(output, /function plant<DataTypeUnknown>\(pt: Vector3, data: DataTypeUnknown\)/);
    assert.match(output, /JS draft: (?:let|const) sapling = SpawnPrefab\("acorn_sapling"\);/);
    assert.match(output, /JS draft: sapling\.copyPosition\(pt\);/);
    assert.match(output, /function onhit\(inst: PrefabInstance, pos: Vector3, offset: Vector3\)/);
    assert.match(output, /\nlet \{ x, y, z \} = pos;/);
    assert.match(output, /\ninst\.copyPosition\(pos\);/);
    assert.match(output, /\ninst\.copyPosition\(pos\.clone\(\)\.add\(offset\)\);/);
    assert.match(output, /spawnPrefab\?\.\("vex_hit", pos\);/);
    assert.match(output, /JS draft: sapling\.copyPosition\(data\.pos\);/);
  }
});

test('state drafts place an entity by name at a vector by name, but not at a constant of DST lengths', () => {
  const output = scaffold(
    `local OFFSET = Vector3(1, 0, 2)
    local function grow(inst, data)
      local plant = makeplant()
      local at = findspot()
      plant.Transform:SetPosition(at:Get())
      plant.Transform:SetPosition(OFFSET:Get())
      plant:Grow(at)
    end`,
    { stateDrafts: true },
  );
  const notes = output.split('\n').filter(line => line.includes('// JS draft:'));
  assert.deepEqual(
    notes.map(line => line.trim()),
    ['// JS draft: plant.copyPosition(at);'],
  );
});

test('a Get with one value does not make its owner a vector', () => {
  const output = scaffold(`local function take(stack, owner)
    local item = stack:Get()
    owner:GiveItem(stack:Get())
  end`);
  assert.doesNotMatch(output, /Vector3/);
});
