import assert from 'node:assert/strict';
import test from 'node:test';
import { emitComponentScaffold } from './component-scaffold.mjs';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';

/** The draft above each hole of a method of the component, by Lua line; the method's body starts at Lua 1. */
function writes(name, body) {
  const output = emitComponentScaffold(
    `local ${name} = Class(function(self, inst) end) function ${name}:Port(x)
${body.join('\n')}
end
return ${name}`,
    `components/${name.toLowerCase()}.lua`,
    { stateDrafts: true },
  );
  return body.map((_, i) => new RegExp(`(?:// JS draft: (.*);\\n)?TODO<void>\\(${i + 2}\\);`).exec(output)?.[1]);
}

test('a field that no port declares is assigned by its Lua name', () => {
  assert.deepEqual(
    writes('Thing', ['self.wet = true', 'self.lit = not self.wet', 'self.lit = nil', 'self.other = GetOther()']),
    ['this.wet = true', 'this.lit = !this.wet', 'this.lit = undefined', undefined],
  );
});

test('a length keeps the hole, but for 0 and nil, and a factor of one does not', () => {
  assert.deepEqual(
    writes('Thing', [
      'self.radius = 16',
      'self.radius = 0',
      'self.radius = nil',
      'self.speedmult = 2',
      'self.range = x',
    ]),
    [undefined, 'this.radius = 0', 'this.radius = undefined', 'this.speedmult = 2', undefined],
  );
});

test('a property setter has to run with the write, but for one that only copies to the replica', () => {
  const helpers = `local function ontag(self, v) if v then self.inst:AddTag("x") else self.inst:RemoveTag("x") end end
    local function oncopy(self, v) self.inst.replica.thing:SetCopy(v) end
    local function onwork(self, v) self.inst:PushEvent("x") end`;
  const body = ['self.tagged = true', 'self.copied = true', 'self.worked = true', 'self.free = true'];
  const output = emitComponentScaffold(
    `${helpers}
    local Thing = Class(function(self, inst) end, nil, { tagged = ontag, copied = oncopy, worked = onwork })
    function Thing:Port() ${body.join(' ')} end
    return Thing`,
    'components/thing.lua',
    { stateDrafts: true },
  );
  assert.deepEqual(
    [...output.matchAll(/JS draft: (this\.\w+ = .*);/g)].map(([, draft]) => draft),
    ['this.copied = true', 'this.free = true'],
  );
});

test('a ported field is written as its class declares it', () => {
  // `withered` is a private signal of Witherable, and `paused` a public field of Pickable.
  assert.deepEqual(writes('Witherable', ['self.withered = true']), ['this.withered.set(true)']);
  assert.deepEqual(writes('Pickable', ['self.paused = true']), ['this.paused = true']);
  assert.deepEqual(writes('InventoryItem', ['self.canbepickedup = "x"', 'self.canbepickedup = false']), [
    undefined,
    'this.canbepickedup = false',
  ]);
  // The class of Named only reads this one.
  assert.deepEqual(writes('Named', ['self.displayname = 5']), [undefined]);
});

test('an entity or another component needs a writable public field', () => {
  const output = emitPrefabScaffold(
    `local function f(inst, item)
      inst.persists = not item:HasTag("critter")
      inst.components.health.murdersound = "a/b"
      inst.components.health.nosuchfield = "a/b"
      inst.nosuchfield = true
    end`,
    'prefabs/newthing.lua',
    { stateDrafts: true },
  );
  assert.match(output, /persists = !item\.hasTag\("critter"\);/);
  assert.match(output, /inst\.components\.health!\.murdersound = "a\/b";/);
  assert.doesNotMatch(output, /JS draft: .*nosuchfield/);
});
