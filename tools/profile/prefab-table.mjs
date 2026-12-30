// The Prefab table each DST prefab file returns, as the engine loads it: every Prefab(name, fn, assets, prefabs) the
// file makes when it is loaded, with the `prefabs` it names as dependencies and the sound banks its assets declare
// (Asset("SOUND", "sound/<bank>.fsb")). A skin's Prefab (prefabskin.lua CreatePrefabSkin) also names the prefab it
// skins. Only the file's top level runs, as
// prefabs.lua's LoadPrefabFile does; no fn is called. The globals a top level reads that this sandbox does not
// provide are inert stand-ins, so a file that only builds tables and Prefabs loads.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LuaFactory } from 'wasmoon';

const SANDBOX = `
local read_source, files = ...
local made, current = {}, nil
-- An inert value: indexing, calling or doing arithmetic on it yields another; it concatenates as "".
local inert
local inert_meta = {}
inert_meta.__index = function() return inert end
inert_meta.__call = function() return inert end
inert_meta.__concat = function(a, b)
  return (type(a) == "string" and a or "") .. (type(b) == "string" and b or "")
end
for _, op in ipairs({ "__add", "__sub", "__mul", "__div", "__mod", "__pow", "__unm" }) do
  inert_meta[op] = function() return inert end
end
inert_meta.__lt = function() return false end
inert_meta.__le = function() return false end
inert = setmetatable({}, inert_meta)

local env = {
  assert = assert, error = error, ipairs = ipairs, next = next, pairs = pairs, pcall = pcall, select = select,
  tonumber = tonumber, tostring = tostring, type = type, getmetatable = getmetatable, setmetatable = setmetatable,
  rawget = rawget, rawset = rawset, rawequal = rawequal, unpack = table.unpack, print = function() end,
  math = math, string = string, table = table,
  -- The engine's own locale-independent string comparison, which util.lua's orderedPairs sorts by.
  stringidsorter = function(a, b) return a < b end,
  Asset = function(kind, path, parameter) return { type = kind, path = path, parameter = parameter } end,
  Prefab = function(name, fn, assets, dependencies)
    local prefab = { name = name, fn = fn, assets = assets, deps = dependencies }
    if type(name) == "string" then
      made[#made + 1] = prefab
      prefab.file = current
    end
    return prefab
  end,
}
-- prefabskin.lua CreatePrefabSkin: Prefab(name, nil, info.assets, info.prefabs) for the prefab info.base_prefab.
env.CreatePrefabSkin = function(name, info)
  local prefab = env.Prefab(name, nil, info.assets, info.prefabs)
  prefab.base_prefab = info.base_prefab
  return prefab
end
env._G = env
env.math.pow = function(base, exponent) return base ^ exponent end
env.math.clamp = function(value, low, high) return math.max(low, math.min(high, value)) end
setmetatable(env, { __index = function() return inert end })

-- Modules whose data no Prefab table needs and whose top level does not run here: map/object_layout pulls in world
-- generation (tentacle_pillar.lua), skilltree_defs sorts with comparators of the skill trees it loads (wx78_classified).
local loaded = {
  ["map/object_layout"] = { LayoutForDefinition = function() return {} end, ConvertLayoutToEntitylist = function() return {} end },
  ["prefabs/skilltree_defs"] = { SKILLTREE_DEFS = {} },
}
local function load_file(file)
  return assert(load(read_source(file), "@" .. file, "t", env))
end
-- A loop on an inert value never ends: each top level runs a bounded number of instructions.
local function bounded(run)
  debug.sethook(function() error("instruction limit", 2) end, "", 20000000)
  local ok, result = pcall(run)
  debug.sethook()
  return ok, result
end
env.require = function(name)
  if loaded[name] == nil then
    loaded[name] = true
    local ok, result = bounded(function() return load_file(name .. ".lua")() end)
    loaded[name] = ok and (result or true) or inert
  end
  return loaded[name]
end
env.math.atan2 = math.atan
env.table.getn = function(list) return #list end
-- The modules main.lua requires before it loads prefab files, those a top level reads.
for _, name in ipairs({ "class", "vector3", "tuning", "strings", "constants", "util", "vecutil", "tiledefs", "worldtiledefs",
  "tilegroups", "standardcomponents", "componentutil", "mathutil", "cooking", "prefabutil" }) do
  env.require(name)
end

local failed = {}
for _, file in ipairs(files) do
  current = file
  local ok, message = bounded(function() load_file(file)() end)
  if not ok then failed[#failed + 1] = file .. ": " .. tostring(message) end
end
-- An inert stand-in has every index: it lists nothing.
local function list(value)
  return type(value) == "table" and getmetatable(value) ~= inert_meta and value or {}
end
-- Plain arrays for the host: { file, name, deps, sound banks, base prefab }.
local out = {}
for i, prefab in ipairs(made) do
  local deps, banks = {}, {}
  for _, dep in ipairs(list(prefab.deps)) do
    if type(dep) == "string" then deps[#deps + 1] = dep end
  end
  for _, asset in ipairs(list(prefab.assets)) do
    local bank = type(asset) == "table" and asset.type == "SOUND" and type(asset.path) == "string"
      and asset.path:match("^sound/(.+)%.fsb$")
    if bank then banks[#banks + 1] = bank end
  end
  local base = type(prefab.base_prefab) == "string" and prefab.base_prefab or false
  out[i] = { prefab.file, prefab.name, deps, banks, base }
end
return { prefabs = out, failed = failed }
`;

/**
 * Loads the prefab files prefablist.lua's PREFABFILES names under `luaRoot`, in its order as gamelogic.lua's
 * LoadPrefabFile does, and returns, per prefab name, the file that makes it, its `prefabs` dependencies, the sound
 * banks its assets declare and, for a skin, the prefab it skins; `failed` lists the files whose top level could not run
 * here.
 */
export async function readPrefabTable(luaRoot) {
  const list = readFileSync(join(luaRoot, 'prefablist.lua'), 'utf8');
  const files = [...list.matchAll(/^\s*"([^"]+)",?\s*$/gm)].map(([, file]) => `prefabs/${file}.lua`);
  const lua = await new LuaFactory().createEngine({ enableProxy: false, injectObjects: false });
  try {
    lua.global.set('readSource', path => readFileSync(join(luaRoot, path), 'utf8'));
    lua.global.set('prefabFiles', files);
    const { prefabs: made, failed } = lua.doStringSync(
      `return assert(load(${JSON.stringify(SANDBOX)}, "@prefab-table"))(readSource, prefabFiles)`,
    );
    const prefabs = new Map();
    for (const [file, name, deps, banks, base] of Object.values(made ?? {})) {
      // A later file's Prefab of the same name replaces it, as RegisterPrefabs does.
      prefabs.set(name, {
        file,
        dependencies: Object.values(deps ?? {}),
        soundBanks: Object.values(banks ?? {}),
        ...(base ? { skins: base } : {}),
      });
    }
    return { prefabs, failed: Object.values(failed ?? {}) };
  } finally {
    lua.global.close();
  }
}
