import assert from 'node:assert/strict';
import test from 'node:test';
import { emitComponentScaffold } from './component-scaffold.mjs';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';
import { emitSourceScaffold } from './stickhead-scaffold.mjs';

const code = text => text.replace(/^\s*\/\/.*\n/gm, '');

test('a prefab fn returns the type of its own prefab through the common fn it calls', () => {
  const output = code(
    emitPrefabScaffold(
      `local function commonfn(anim)
        local inst = CreateEntity()
        inst:AddComponent("fueled")
        if not TheWorld.ismastersim then return inst end
        return inst
      end
      local function red() local inst = commonfn("a") inst:AddTag("x") return inst end
      local function blue() return commonfn("b") end
      return Prefab("newred", red), Prefab("newblue", blue)`,
      'prefabs/newthings.lua',
    ),
  );
  assert.match(
    output,
    // `red` and `blue` pass strings.
    /function commonfn\(world: PrefabWorld, anim: string\): NewredInstance \| NewblueInstance \{/,
  );
  assert.match(
    output,
    /function red\(world: PrefabWorld\): NewredInstance \{\nlet inst = commonfn\(world, "a"\) as NewredInstance;[^]*?\nreturn inst;\n\}/,
  );
  assert.match(output, /function blue\(world: PrefabWorld\): NewredInstance \| NewblueInstance \{/);
  assert.doesNotMatch(output, /: unknown \{/);
});

test('an unknown return has a type of its own that the functions and locals after it name', () => {
  const output = code(
    emitPrefabScaffold(
      `local function getthing(inst) return inst.thing end
      local function maybe(inst) if inst.on then return getthing(inst) end end
      local function flag(inst) return getthing(inst) == nil end
      local function count(n) if n <= 0 then return 0 end return count(n - 1) end
      local function ping(n) return pong(n) end
      local function use(inst)
        local found = maybe(inst)
        if found ~= nil then inst:AddTag("x") end
        return found
      end
      local function typed(thing) return thing end`,
      'prefabs/newthings.lua',
    ),
  );
  assert.match(output, /export type GetthingTypeUnknown = unknown;/);
  assert.match(output, /export type MaybeTypeUnknown = GetthingTypeUnknown \| undefined;/);
  assert.match(output, /export type UseTypeUnknown = MaybeTypeUnknown;/);
  assert.match(output, /let found = TODO<MaybeTypeUnknown>\(7\);\nif \(\n?\s*found !== undefined/);
  assert.match(output, /function flag[^\n]*\): boolean \{/);
  // A recursive call returns what the other statements do.
  assert.match(output, /function count\(n: number\): number \{/);
  // A type parameter is known inside its function only.
  assert.match(
    output,
    /function typed<ThingTypeUnknown>\(thing: ThingTypeUnknown\): TypedTypeUnknown \{\nvoid \[thing\];\nreturn thing;/,
  );
});

test('types that only name each other are unknown', () => {
  const output = emitComponentScaffold(
    `local Pair = Class(function(self, inst) self.inst = inst end)
    function Pair:First() return self:Second() end
    function Pair:Second() return self:First() end
    function Pair:IsDone() return self.done == true end
    function Pair:Check() local done = self:IsDone() return done end
    Pair.Alias = Pair.First
    return Pair`,
    'components/pair.lua',
  );
  assert.match(output, /export type FirstTypeUnknown = unknown;\nexport type SecondTypeUnknown = unknown;/);
  assert.match(output, /Alias\(\): FirstTypeUnknown \{/);
  assert.match(code(output), /Check\(\): boolean \{\nlet done = TODO<boolean>\(5\);\nreturn done;/);
});

test('single functions and anonymous functions name their return type too', () => {
  const one = emitSourceScaffold('local function find(inst) return inst.target end', 'brains/example.lua', 'find');
  assert.match(one, /export type FindTypeUnknown = unknown;\ntype LuaSignature = .*\) => FindTypeUnknown;/);
  const inner = emitPrefabScaffold(
    `local function fn(inst)
      inst.getthing = function(i) return i.thing end
      inst.gettwo = function() return 2 end
    end`,
    'prefabs/newthings.lua',
  );
  assert.match(inner, /\ntype GetthingTypeUnknown = unknown;\nconst getthing = .*: GetthingTypeUnknown => \{/);
  assert.match(inner, /return TODO<GetthingTypeUnknown>\(2\);/);
  assert.match(inner, /const gettwo = \(\): number => \{\n[^\n]*\nreturn 2;/);
});

test('a component method that returns an entity is a PrefabInstance, as is an entity compared with nil', () => {
  const output = code(
    emitComponentScaffold(
      `local function Announce(inst, self)
        local mount = self:GetMount()
        if mount ~= nil then inst:PushEvent("mountwounded") end
      end
      local Rider = Class(function(self, inst)
        self.inst = inst
        self.mount = nil
        self.saddle = nil
      end)
      function Rider:Mount(target, saddle)
        target:AddTag("ridden")
        self.mount, self.saddle = target, saddle
      end
      function Rider:GetMount() return self.mount end
      function Rider:GetSaddle() return self.saddle end
      function Rider:IsMounted() return self.mount ~= nil end
      function Rider:IsFree() return nil == self.mount end
      function Rider:IsSaddled() return self.saddle ~= nil end
      function Rider:IsOn(other) return self.mount == other.mount end
      return Rider`,
      'components/newrider.lua',
    ),
  );
  assert.match(output, /GetMount\(\): PrefabInstance \| undefined \{\nreturn TODO<PrefabInstance \| undefined>\(14\);/);
  assert.match(output, /import type \{ PrefabInstance \}/);
  assert.doesNotMatch(output, /GetMountTypeUnknown/);
  assert.match(output, /return TODO<PrefabInstance \| undefined>\(16\) !== undefined;/);
  assert.match(output, /return undefined === TODO<PrefabInstance \| undefined>\(17\);/);
  // What the file does not tell stays open, and so does a comparison with anything but nil.
  assert.match(output, /GetSaddle\(\): GetSaddleTypeUnknown \{/);
  assert.match(output, /return TODO<unknown>\(18\) !== undefined;/);
  assert.match(output, /return TODO<unknown>\(19\) === TODO<unknown>\(19\);/);
});
