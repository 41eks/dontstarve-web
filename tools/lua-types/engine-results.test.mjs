import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { worldStateType } from '../lua-extractor/lua-api-types.mjs';
import { methodOwners } from '../lua-extractor/method-owners.mjs';

import { indexDeclarations } from './declarations.mjs';
import { GLOBAL_PREDICATES, METHOD_PREDICATES } from './engine-results.mjs';
import { mergeTables } from './table.mjs';

const root = process.env.DST_LUA_ROOT;
const skip = !root && 'needs DST_LUA_ROOT';

/** The return types of the functions of a source, by name. */
const returnsOf = source =>
  Object.fromEntries(
    mergeTables(indexDeclarations('prefabs/example.lua', source).functions, []).map(fn => [fn.name, fn.returns]),
  );

test('a world state has its type, also through a local', () => {
  assert.deepEqual(
    returnsOf(`local _world = TheWorld
local function IsMoon() return TheWorld.state.isfullmoon end
local function Phase() return _world.state.moonphase end
local function Days() local state = TheWorld.state return state.cycles end
local function Other(inst) return inst.data.state.isfullmoon end
local function Unknown() return TheWorld.state.nosuchstate end`),
    { IsMoon: ['boolean'], Phase: ['string'], Days: ['number'], Other: ['unknown'], Unknown: ['unknown'] },
  );
});

test('a watcher of a state takes its value, and a call with the state itself agrees', () => {
  const [fn] = mergeTables(
    indexDeclarations(
      'prefabs/example.lua',
      `local function OnHail(inst, hailing) return hailing end
local function init(inst) inst:WatchWorldState("islunarhailing", OnHail) OnHail(inst, TheWorld.state.islunarhailing) end`,
    ).functions,
    [],
  );
  assert.equal(fn.params[1].type, 'boolean');
});

test('the predicates the engine and the world give are booleans', () => {
  assert.deepEqual(
    returnsOf(`local function Server() return TheNet:IsDedicated() end
local function Ocean(map, x, z) return map:IsOceanAtPoint(x, 0, z) end
local function Seen(inst, target) return target.entity:IsVisible() and CanEntitySeeTarget(inst, target) end
local function Valid(x) return x:IsValid() end
local function Room(room, x, y) return room:IsInvalidTile(x, y) end
local function Tile(tile) return TileGroupManager:IsInvalidTile(tile) end
local function Component(x) return x.components.nosuchcomponent:IsValid() end
local function Local(IsPaused) return IsPaused() end`),
    {
      Server: ['boolean'],
      Ocean: ['boolean'],
      Seen: ['boolean'],
      Valid: ['boolean'],
      // Rooms have a method of the name too, which gives anything.
      Room: ['unknown'],
      Tile: ['boolean'],
      Component: ['unknown'],
      Local: ['unknown'],
    },
  );
});

test('worldstate.lua sets each state the table types, and no other', { skip }, () => {
  const source = readFileSync(join(root, 'components/worldstate.lua'), 'utf8');
  const states = new Map(
    [...source.matchAll(/^self\.data\.(\w+) = (.*)$/gm)].map(([, name, value]) => [name, value.replace(/ *--.*$/, '')]),
  );
  assert.ok(states.size > 50);
  for (const [name, value] of states) {
    const literal = /^(?:true|false|not _iscave|_iscave)$/.test(value)
      ? 'boolean'
      : /"/.test(value)
        ? 'string'
        : /^[\d.(]|TUNING/.test(value)
          ? 'number'
          : undefined;
    assert.equal(worldStateType(name), literal, `${name} = ${value}`);
  }
  for (const [, name] of source.matchAll(/SetVariable\("(\w+)"/g)) {
    assert.ok(worldStateType(name), name);
  }
});

/** The other classes that define a method of METHOD_PREDICATES; each gives a boolean too. */
const OTHER_OWNERS = {
  IsValid: ['bufferedaction.lua BufferedAction', 'components/locomotor.lua Dest', 'shardindex.lua ShardIndex'],
  IsFarmableSoilAtPoint: ['components/quagmire_map.lua Map'],
  CanTillSoilAtPoint: ['components/quagmire_map.lua Map'],
  IsActivated: [
    'components/boatmagnet.lua BoatMagnet',
    'components/skilltreeupdater.lua SkillTreeUpdater',
    // prefabs/abysspillar_minion.lua inst.IsActivated.
    'field',
  ],
  HasDebuff: ['components/debuffable.lua Debuffable'],
};

test('only the listed classes define the methods typed by name', { skip }, () => {
  const owners = methodOwners(root);
  for (const [file, methods] of METHOD_PREDICATES) {
    for (const method of methods) {
      const others = [...(owners.get(method) ?? [])].filter(
        owner => owner !== 'engine' && !owner.startsWith(`${file} `),
      );
      assert.deepEqual(others.sort(), (OTHER_OWNERS[method] ?? []).sort(), method);
    }
  }
});

test('the scripts define each global predicate', { skip }, () => {
  const files = ['main.lua', 'mainfunctions.lua', 'simutil.lua', 'ocean_util.lua'];
  const source = files.map(file => readFileSync(join(root, file), 'utf8')).join('\n');
  for (const name of GLOBAL_PREDICATES) {
    assert.match(source, new RegExp(`^function ${name}\\(`, 'm'));
  }
});

test('the engine methods that give another value have its type, and a component keeps its own', () => {
  assert.deepEqual(
    returnsOf(`local function Skin(inst) return inst:GetSkinBuild() end
local function Tile(x, z) return TheWorld.Map:GetTileAtPoint(x, 0, z) end
local function Down() return TheCamera:GetDownVec() end
local function Phys(inst) return inst.entity:AddPhysics() end
local function Unit(x, z) return VecUtil_Normalize(x, z) end
local function Server() return TheWorld.ismastersim end
local function Component(x) return x.components.nosuchcomponent:GetSkinBuild() end`),
    {
      Skin: ['string | undefined'],
      Tile: ['number'],
      Down: ['Vector3'],
      Phys: ['PhysicsState'],
      Unit: ['number', 'number'],
      Server: ['boolean'],
      Component: ['unknown'],
    },
  );
});
