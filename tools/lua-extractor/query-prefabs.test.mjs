import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { emitPrefabScaffold } from './prefab-scaffold.mjs';
import { queriedPrefabs } from './query-prefabs.mjs';

/** Runs `check` on a scripts directory of these files. */
function withScripts(files, check) {
  const root = mkdtempSync(join(tmpdir(), 'query-prefabs-'));
  try {
    for (const folder of ['prefabs', 'components', 'stategraphs', 'brains']) {
      mkdirSync(join(root, folder));
    }
    for (const [file, source] of Object.entries(files)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), source);
    }
    check((...tags) => queriedPrefabs(root, ...tags));
  } finally {
    rmSync(root, { recursive: true });
  }
}
const idsOf = found => found?.map(({ id, file }) => id ?? file);

test('a tag finds the prefabs whose construction, or later code, adds it', () => {
  const files = {
    'prefabs/ape.lua': `local function common(tagged)
      local inst = CreateEntity()
      if tagged then inst:AddTag("ape") end
      inst:AddComponent("health")
      return inst
    end
    local function big() local inst = common(true) inst:AddComponent("combat") return inst end
    local function small() return common(true) end
    local function hidden() local inst = common(true) Decorate(inst) return inst end
    local function fx() return common(false) end
    return Prefab("ape_big", big), Prefab("ape_small", small), Prefab("ape_hidden", hidden), Prefab("ape_fx", fx)`,
    'prefabs/late.lua': `local function Turn(inst) inst:AddTag("ape") end
    local function fn() local inst = CreateEntity() inst:ListenForEvent("turn", Turn) return inst end
    return Prefab("late", fn)`,
    'prefabs/hero.lua': `local MakePlayerCharacter = require("prefabs/player_common")
    local function common_postinit(inst) inst:AddTag("ape") end
    return MakePlayerCharacter("hero", {}, {}, common_postinit)`,
    'prefabs/many.lua': `local function make(name)
      return Prefab(name, function() local inst = CreateEntity() inst:AddTag("ape") return inst end)
    end
    return make("a"), make("b")`,
    'components/shiny.lua': `local Shiny = Class(function(self, inst) inst:AddTag("shiny") end) return Shiny`,
    'prefabs/gem.lua': `local function fn() local inst = CreateEntity() inst:AddTag("shiny") inst:AddTag("gem") return inst end
    return Prefab("gem", fn)`,
  };
  withScripts(files, query => {
    const found = query(['ape']);
    assert.deepEqual(idsOf(found), ['ape_big', 'ape_small', 'ape_hidden', 'hero', 'late', 'prefabs/many.lua']);
    // Decorate(inst) may add a component, as may what a character shares with the others.
    const without = found.filter(prefab => prefab.lacks('combat'));
    assert.deepEqual(idsOf(without), ['ape_small', 'late']);
    // A component adds the tag to any entity; another required tag still tells.
    assert.equal(query(['shiny']), undefined);
    assert.deepEqual(idsOf(query(['shiny', 'gem'])), ['gem']);
    assert.equal(query([], ['gem', 'shiny']), undefined);
    assert.equal(query(['_combat']), undefined);
    assert.equal(query(['nosuchtag']), undefined);
  });
});

const root = process.env.DST_LUA_ROOT;
test(
  'the entities of a query draft by the fields of the prefabs it may find',
  { skip: !root && 'needs DST_LUA_ROOT' },
  () => {
    const file = 'prefabs/monkey.lua';
    const text = emitPrefabScaffold(readFileSync(join(root, file), 'utf8'), file, { stateDrafts: true, luaRoot: root });
    assert.match(text, /State: query read TheSim\.FindEntities ← .*\bmonkey, .*powder_monkey, prime_mate, wonkey/);
    assert.match(text, /JS draft: \(monkey\.task !== undefined\)/);
    assert.match(text, /JS draft: monkey\.task!\.Cancel\(\);/);
    assert.match(text, /JS draft: monkey\.task = monkey\.DoTaskInTime\(.*, _ForgetTarget\);/);
    // The candidates are a hint: the code does not take them for MonkeyInstance.
    assert.match(text, /for \(let monkey of TODO<Iterable<PrefabInstance>>/);
  },
);
