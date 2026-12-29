import assert from 'node:assert/strict';
import test from 'node:test';

import { emitComponentScaffold } from './component-scaffold.mjs';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';
import { emitStateScaffold } from './state-scaffold.mjs';

/** pigman.lua in small: one ported prefab and two without a TS class, built by the same `common(moonbeast)`. */
const PIGMAN = `local function OnItemGet(inst) end
local function OnAttacked(inst) end
local function OnMoonPetrify(inst) end
local function OnIgnite(inst) inst:AddComponent("burnable") inst:RemoveComponent("sleeper") end
local function common(moonbeast)
  local inst = CreateEntity()
  if not TheWorld.ismastersim then return inst end
  if not moonbeast then
    inst:AddComponent("trader")
    inst:ListenForEvent("itemget", OnItemGet)
  end
  inst:AddComponent("health")
  inst:AddComponent("sleeper")
  inst:AddComponent("notported")
  if math.random() < 0.5 then inst:AddComponent("named") else inst:AddComponent("combat") return inst end
  inst:ListenForEvent("attacked", OnAttacked)
  inst:ListenForEvent("onignite", OnIgnite)
  return inst
end
local function normal() local inst = common(false) return inst end
local function guard() local inst = common(false) return inst end
local function moon()
  local inst = common(true)
  inst:ListenForEvent("moonpetrify", OnMoonPetrify)
  return inst
end
return Prefab("pigman", normal), Prefab("pigguard", guard), Prefab("moonpig", moon)`;

const emit = source => emitPrefabScaffold(source, 'prefabs/pigman.lua');
const typeOf = (name, output) => new RegExp(`function ${name}\\(inst: ([^)]+)\\)`).exec(output)?.[1];
const interfaceOf = (name, output) => new RegExp(`interface ${name} [\\s\\S]*?\\n};\\n}`).exec(output)?.[0];

test('a callback of several prefabs takes the union of those whose construction registers it', () => {
  const output = emit(PIGMAN);
  // moonpig passes moonbeast = true, so it never gets to the registration.
  assert.equal(typeOf('OnItemGet', output), 'PigmanInstance | PigguardInstance');
  assert.equal(typeOf('OnAttacked', output), 'PigmanInstance | PigguardInstance | MoonpigInstance');
  assert.equal(typeOf('OnMoonPetrify', output), 'MoonpigInstance');
  assert.match(output, /import type \{ PigmanInstance \} from '\.\/pigman';/);
});

test('a prefab without a TS class gets an interface of the components its construction adds', () => {
  const output = emit(PIGMAN);
  assert.equal(interfaceOf('PigmanInstance', output), undefined);
  assert.match(interfaceOf('PigguardInstance', output), /\n\s*trader: Trader;/);
  const moonpig = interfaceOf('MoonpigInstance', output);
  assert.doesNotMatch(moonpig, /trader/);
  assert.match(moonpig, /\n\s*health: Health;/);
  // Added on one path, added or removed by a callback, and not ported.
  assert.match(moonpig, /\n\s*named\?: Named;/);
  assert.match(moonpig, /\n\s*combat\?: Combat;/);
  assert.match(moonpig, /\n\s*burnable\?: Burnable;/);
  assert.match(moonpig, /\n\s*sleeper\?: Sleeper;/);
  assert.match(moonpig, /\/\/ notported: no TS class of that name\./);
  assert.match(output, /import \{ Health \} from '\.\.\/\.\.\/componets\/src\/health';/);
  // Not exported: an exported class of the same name is then an error, not a silent merge.
  assert.doesNotMatch(output, /export interface/);
});

test('a helper that also runs outside construction keeps every branch', () => {
  const source = PIGMAN.replace(
    'local function normal()',
    'OnLater = function() common(false) end\nlocal function normal()',
  );
  assert.equal(typeOf('OnItemGet', emit(source)), 'PrefabInstance');
  const setup = `local function Cb(inst) end
  local function Setup(inst, moon) if not moon then inst:ListenForEvent("a", Cb) end end
  --define
  local function fn()
    local inst = CreateEntity()
    inst:AddComponent("health")
    Setup(inst, true)
    --later
    return inst
  end
  return Prefab("moonpig", fn)`;
  assert.equal(typeOf('Cb', emit(setup)), 'PrefabInstance');
  const later = setup
    .replace('--define', 'local function Later(inst) Setup(inst, false) end')
    .replace('--later', 'inst:DoTaskInTime(1, Later)');
  assert.equal(typeOf('Cb', emit(later)), 'MoonpigInstance');
});

test('a long union gets a name, and an entity without components stays a PrefabInstance', () => {
  const prefabs = ids => ids.map(id => `Prefab("${id}", fn)`).join(', ');
  const source = `local function Cb(inst) end
  local function fn()
    local inst = CreateEntity()
    inst:AddComponent("health")
    inst:ListenForEvent("attacked", Cb)
    return inst
  end
  return `;
  const output = emit(source + prefabs(['zz_a', 'zz_b', 'zz_c', 'zz_d']));
  assert.equal(typeOf('Cb', output), 'PigmanPrefabs');
  assert.match(output, /type PigmanPrefabs = ZzAInstance \| ZzBInstance \| ZzCInstance \| ZzDInstance;/);
  assert.equal(
    typeOf('Cb', emit(source.replace('inst:AddComponent("health")', '') + prefabs(['zz_a']))),
    'PrefabInstance',
  );
});

test('queries on the components, sg and sleep of a typed entity are code', () => {
  const source = condition => `local function Cb(inst, data, other)
    if ${condition} then return end
  end
  local function fn()
    local inst = CreateEntity()
    inst:AddComponent("health")
    inst:AddComponent("notported")
    if x then inst:AddComponent("sleeper") end
    inst:ListenForEvent("itemget", Cb)
    return inst
  end
  return Prefab("moonpig", fn)`;
  const written = condition => {
    const output = emit(source(condition)).replace(/^\s*\/\/.*$/gm, '');
    return /if \(([\s\S]*?)\n?\) \{\n/.exec(output)[1].replace(/\s+/g, ' ').trim();
  };
  assert.equal(written('inst.components.health:IsDead()'), 'inst.components.health.IsDead()');
  assert.equal(written('inst.components.sleeper:IsAsleep()'), 'inst.components.sleeper!.IsAsleep()');
  assert.equal(written('inst.sg:HasStateTag("busy")'), 'inst.sg!.hasStateTag("busy")');
  assert.equal(written('inst:IsAsleep()'), 'inst.IsAsleep()');
  assert.equal(written('data.item:HasTag("edible")'), 'data.item.hasTag("edible")');
  assert.equal(written('data.item ~= nil'), 'data.item !== undefined');
  assert.equal(written('data.item.prefab == "log"'), 'data.item.prefab === "log"');
  assert.equal(written('other.components.health:IsDead()'), 'other.components.health!.IsDead()');
  // PrefabComponents declares combat, which the prefab does not add: a query with known arguments is code all the same.
  assert.equal(written('inst.components.combat:HasTarget()'), 'inst.components.combat!.HasTarget()');
  // A component without a TS class, an unknown method and an unknown argument.
  for (const condition of [
    'inst.components.notported:IsReady()',
    'inst.components.health:NoSuchQuery()',
    'inst.sg:HasStateTag(tags[1])',
    'inst.components.health:IsDead(1, 2, 3)',
  ]) {
    assert.equal(written(condition), 'TODO<boolean>(2)', condition);
  }
});

test('a component tested for nil is code where it is ported, and else a hole', () => {
  const source = condition => `local function fn(inst, owner)
    owner:AddTag("x")
    if ${condition} then return end
  end`;
  const prefab = condition => emitPrefabScaffold(source(condition), 'prefabs/example.lua');
  const code = output => output.replace(/^\s*\/\/.*$/gm, '');
  // PrefabComponents declares sanity, and health through ActionComponents.
  assert.match(code(prefab('owner.components.sanity ~= nil')), /\n\s*owner\.components\.sanity !== undefined\n/);
  assert.match(code(prefab('owner.components.health')), /\n\s*owner\.components\.health !== undefined\n/);
  // It does not declare projectile, whose class is ported, so the type of owner does; notported has no class.
  const typed = prefab('owner.components.projectile ~= nil');
  assert.match(typed, /owner: PrefabInstance & \{ readonly components: \{ projectile\?: Projectile \} \}/);
  assert.match(code(typed), /\n\s*owner\.components\.projectile !== undefined\n/);
  assert.match(typed, /import type \{ Projectile \} from '\.\.\/\.\.\/componets\/src\/projectile';/);
  assert.match(code(prefab('owner.components.projectile')), /\n\s*owner\.components\.projectile !== undefined\n/);
  assert.match(prefab('owner.components.notported == nil'), /TODO<unknown>\(3\) === undefined/);
  // What it is compared with stays unknown.
  assert.match(
    prefab('owner.components.projectile == owner.foo'),
    /owner\.components\.projectile === TODO<unknown>\(3\)/,
  );

  const component = emitComponentScaffold(
    `local Combat = Class(function(self, inst) self.inst = inst end)
function Combat:Test(target)
  if target.components.health ~= nil and target.components.projectile ~= nil then return true end
  target.components.health:DoDelta(target.foo)
end
return Combat`,
    'components/combat.lua',
  );
  // An entity that a component is given is a PrefabInstance too, so what follows from it is code.
  assert.match(component, /Test\(target: PrefabInstance & \{ readonly components: \{ projectile\?: Projectile \} \}\)/);
  assert.match(component, /\n\s*target\.components\.health !== undefined &&/);
  assert.match(component, /\n\s*target\.components\.health!\.DoDelta\(TODO<number>\(4\)\);/);
  assert.match(component, /\n\s*target\.components\.projectile !== undefined\n/);
  assert.match(component, /import type \{ Projectile \} from '\.\/projectile';/);
});

test('a module string used by a function is a constant, and sg is tested for nil as code', () => {
  const source = `local TOKEN = "pig_token"
  local UNUSED = "unused"
  local CHANGED = "a"
  local COUNT = 5
  local function Cb(inst, data)
    CHANGED = "b"
    if data.item.prefab == TOKEN then return end
    if data.item:HasTag(TOKEN) then return end
    if data.item.prefab == CHANGED then return end
    if inst.sg ~= nil and inst.sg:HasStateTag(TOKEN) then return end
    if not inst.sg then return end
    local TOKEN = data.other
    if data.item.prefab == TOKEN then return end
  end
  local function fn()
    local inst = CreateEntity()
    inst:ListenForEvent("itemget", Cb)
    return inst
  end
  return Prefab("moonpig", fn)`;
  const output = emit(source);
  assert.match(output, /\nconst TOKEN: string = "pig_token";\n/);
  assert.doesNotMatch(output, /const (UNUSED|CHANGED|COUNT)/);
  // The constant is ported, and the others are still listed.
  assert.doesNotMatch(/to port by hand:[\s\S]*?\n\n/.exec(output)[0], /TOKEN/);
  assert.match(/to port by hand:[\s\S]*?\n\n/.exec(output)[0], /UNUSED[\s\S]*CHANGED[\s\S]*COUNT/);
  assert.match(output, /\ndata\.item\.prefab === TOKEN\n/);
  assert.match(output, /\ndata\.item\.hasTag\(TOKEN\)\n/);
  assert.match(output, /data\.item\.prefab === TODO<unknown>\(9\)/);
  assert.match(output, /inst\.sg !== undefined &&[\s\S]*?inst\.sg!\.hasStateTag\(TOKEN\)/);
  assert.match(output, /!\(\s*(?:\/\/.*\s*)*inst\.sg !== undefined\s*\)/);
  // A local of the same name is another value.
  assert.match(output, /\(data\.item\.prefab as unknown\) === _TOKEN\n/);
  const component = emitComponentScaffold(
    `local TAG = "wet"
    local C = Class(function(self, inst) self.inst = inst end)
    function C:CanUse(target) if target:HasTag(TAG) then return true end end
    return C`,
    'components/example.lua',
  );
  assert.match(component, /const TAG: string = "wet";[\s\S]*target\.hasTag\(TAG\)/);
});

test('a module-level number is a constant when every use says that it is no length', () => {
  const output = emitComponentScaffold(
    `local MAX_RECENT = 4
    local VARIATIONS = 7
    local PERIOD = .2
    local FIRST = -3
    local STEP = 2
    local REACH = 5
    local MIXED = 6
    local QUOTIENT = 8
    local MAX_RADIUS = 9
    local C = Class(function(self, inst) self.inst = inst self.list = {} end)
    function C:Run(x, speed)
      if #self.list > MAX_RECENT then return end
      if #self.list == MIXED or x > MIXED then return end
      for i = 1, VARIATIONS do self:Add(i) end
      for i = 1, MAX_RADIUS do self:Add(i) end
      for i = FIRST + 1, 10, STEP do self:Add(i) end
      self.inst.components.timer:StartTimer("a", PERIOD * 2 + math.random())
      self.inst.components.timer:StartTimer("b", QUOTIENT / speed)
      if x > REACH then return end
    end
    return C`,
    'components/example.lua',
    { stateDrafts: true },
  );
  assert.match(output, /\nconst MAX_RECENT: number = 4;\n/);
  assert.match(output, /\nconst VARIATIONS: number = 7;\n/);
  assert.match(output, /\nconst FIRST: number = -3;\n/);
  assert.match(output, /last = VARIATIONS;/);
  assert.match(output, /let i = FIRST \+ 1/);
  // A length, or a number that some use leaves open; distance / speed is a time.
  assert.doesNotMatch(output, /const (REACH|MIXED|QUOTIENT|MAX_RADIUS)\b/);
  assert.match(/to port by hand:[\s\S]*?\n\n/.exec(output)[0], /REACH[\s\S]*MIXED[\s\S]*QUOTIENT[\s\S]*MAX_RADIUS/);
});

test('a component file names its own class without arguments and no class that its own replica hides', () => {
  const source = `local Container = Class(function(self, inst) self.inst = inst end)
  function Container:Has(item)
    if item.foo.components.container ~= nil then return true end
    if item.components.werebeast ~= nil then return true end
  end
  return Container`;
  const own = emitComponentScaffold(source, 'components/container.lua');
  assert.match(own, /TODO<Container \| undefined>\(3\)/);
  assert.match(own, /item: PrefabInstance & \{ readonly components: \{ werebeast\?: WereBeast<PrefabInstance> \} \}/);
  assert.match(own, /\n\s*item\.components\.werebeast !== undefined\n/);
  assert.match(own, /import type \{ PrefabInstance \} from '\.\.\/\.\.\/prefab\/src\/prefabInstance';/);
  assert.match(emitComponentScaffold(source, 'components/container_replica.lua'), /TODO<unknown>\(3\) !== undefined/);
});

test('the entity a component is on has the ported components that its file reads, and its own stays a hole', () => {
  const output = emitComponentScaffold(
    `local Hull = Class(function(self, inst)
      self.inst = inst
      inst.components.rechargeable:SetChargeTime(3)
    end)
    function Hull:Mend()
      if self.inst.components.herdmember ~= nil then self.inst.components.herdmember:Enable(false) end
      if self.inst.components.hull ~= nil then return end
    end
    return Hull`,
    'components/hull.lua',
  );
  const declared = '{ rechargeable?: Rechargeable; herdmember?: HerdMember }';
  assert.ok(output.includes(`constructor(inst: PrefabInstance & { readonly components: ${declared} })`), output);
  assert.match(output, /\n\s*this\.inst\.components\.herdmember!\.Enable\(false\);/);
  assert.match(output, /import type \{ HerdMember \} from '\.\/herdmember';/);
  assert.match(output, /TODO<Hull \| undefined>\(7\) !== undefined/);
});

test('a callback that a prefab registers declares the ported components of its inst', () => {
  const output = emitPrefabScaffold(
    `local function OnLoad(inst, data)
      inst.components.herdmember:Enable(false)
    end
    local function fn()
      local inst = CreateEntity()
      inst.OnLoad = OnLoad
      return inst
    end
    return fn`,
    'prefabs/example.lua',
  );
  assert.match(output, /inst: PrefabInstance & \{ readonly components: \{ herdmember\?: HerdMember \} \}/);
  assert.match(output, /\n\s*inst\.components\.herdmember!\.Enable\(false\);/);
});

test('a local or returned read the API map knows is code, and its type reaches the conditions after it', () => {
  const code = (body, components) =>
    emit(`local function Cb(inst)
      ${body}
    end
    local function fn()
      local inst = CreateEntity()
      ${components.map(name => `inst:AddComponent("${name}")`).join(' ')}
      inst:ListenForEvent("itemget", Cb)
      return inst
    end
    return Prefab("newthing", fn)`).replace(/^\s*\/\/.*\n/gm, '');
  const skin = 'local build = inst:GetSkinBuild() if build ~= nil then Use(build) end';
  const item = code(skin, ['inventoryitem', 'fueled', 'notported']);
  assert.match(item, /let build = inst\.GetSkinBuild\?\.\(\);\n\s*if \(\n?\s*build !== undefined/);
  // An item prefab is an ItemEntity with the component types that declares.
  assert.match(item, /import type \{ ItemEntity \} from '@dontstarve-web\/inventory';/);
  assert.match(item, /interface NewthingInstance extends ItemEntity/);
  assert.match(item, /fueled: NonNullable<ItemEntity\['components'\]\['fueled'\]>;/);
  // Only ItemEntity has GetSkinBuild: not a structure, and not a heavy object that is carried.
  for (const components of [['fueled'], ['inventoryitem', 'heavyobstaclephysics']]) {
    const other = code(skin, components);
    assert.match(other, /interface NewthingInstance extends PrefabInstance/);
    assert.doesNotMatch(other, /GetSkinBuild/);
  }
  assert.match(
    code('local fueled = inst.components.fueled if fueled then Use(fueled) end', ['fueled']),
    /let fueled = inst\.components\.fueled;\n\s*if \(\n?\s*fueled !== undefined/,
  );
  assert.match(
    code('local asleep = inst:IsAsleep() if asleep then Use(asleep) end', ['fueled']),
    /let asleep = inst\.IsAsleep\(\);\n\s*if \(\n?\s*asleep\n/,
  );
  assert.match(code('return inst:GetSkinName()', ['fueled']), /return inst\.skinId;/);
  // A read with a unit stays a hole for the port to check.
  assert.match(code('local d = inst:GetDistanceSqToInst(inst)', ['fueled']), /TODO<\w+>\(2\)/);
});

test('an anonymous function in a body is a constant with its own statements, beside its statement', () => {
  const body = `inst.onitembuild = function(owner, data)
        --- keeps the comment
        if not (data ~= nil and data.discounted == false) then
          inst:AddTag("used")
        end
      end
      inst:ListenForEvent("itemget", function(inst) inst:AddTag("got") end)
      inst.task = inst:DoTaskInTime(1, function(i) return inst:IsAsleep() end)
      local check = function(asleep) return asleep end`;
  for (const options of [{}, { stateDrafts: true }]) {
    const output = emitPrefabScaffold(
      `local function Cb(inst)
      ${body}
    end
    local function fn()
      local inst = CreateEntity()
      inst:AddComponent("fueled")
      inst:ListenForEvent("itemget", Cb)
      return inst
    end
    return Prefab("newthing", fn)`,
      'prefabs/pigman.lua',
      options,
    );
    // The outer Lua keeps its comments and leaves the statements to the constant.
    assert.match(
      output,
      /Lua 2-7: inst\.onitembuild = function\(owner, data\)\n.*keeps the comment\n\s*\/\/ +\.\.\.\n/,
    );
    const start = output.indexOf('const onitembuild = ');
    const closure = output.slice(start, output.indexOf('inst.onitembuild = onitembuild;'));
    assert.match(closure, /\): void => \{\n\s*void \[owner, data\];/);
    assert.match(closure, /!\(\s*data !== undefined &&\s*(?:\/\/ JS draft: .*\n\s*)?TODO<unknown>\(4\) === false\s*\)/);
    assert.match(closure, /\/\/ Lua 5: inst:AddTag\("used"\)[^]*?\n\s*inst\.addTag\("used"\);/);
    assert.match(output, /\n\s*\};\n\s*inst\.onitembuild = onitembuild;/);
    // A listener and a task are typed by the entity that registers them, and the call is code with the constant.
    assert.match(output, /const (callback_L8C\d+) = \(inst: NewthingInstance\): void => \{/);
    assert.match(output, /\n\s*\};\n\s*inst\.ListenForEvent\("itemget", callback_L8C\d+\);/);
    assert.match(output, /const callback_L9C\d+ = \(i: NewthingInstance\): boolean => \{/);
    // It closes over the names around it.
    assert.match(output, /return inst\.IsAsleep\(\);/);
    // A local function needs no hole.
    assert.match(output, /const check = [^]*return asleep;\n\s*\};\n\s*void \[check\];\n\}/);
  }
});

test('a parameter of an inner function hides the state graph names around it', () => {
  const source = `local idle = State{name="idle", onenter=function(inst)
    inst:DoTaskInTime(1, function(inst) inst:AddTag("inner") end)
    inst:AddTag("outer")
  end}`;
  const text = emitStateScaffold(source, 'stategraphs/SGexample.lua', 'State:idle', [], {});
  assert.match(text, /JS draft: inst\.addTag\("inner"\);/);
  assert.match(text, /\ninst\.addTag\("outer"\);/);
});

test('a local that is only true or false is declared, with holes for the unknown parts of its value', () => {
  const output = emitComponentScaffold(
    `local C = Class(function(self, inst) self.inst = inst end)
    function C:Run(target, list)
      local isplant = target:HasTag("plant") and not (target.components.nosuch ~= nil and target.components.nosuch:IsSick())
      local many = #list > 3
      local maybe = target.components.nosuch and target:HasTag("plant")
      if isplant then self:Add(1) end
      if not many then self:Add(2) end
      if maybe then self:Add(3) end
    end
    return C`,
    'components/example.lua',
    { stateDrafts: true },
  );
  const code = output.replace(/^\s*\/\/.*\n/gm, '');
  assert.match(
    code,
    /let isplant =\s*\(?\s*target\.hasTag\("plant"\) &&\s*!\(\s*\(?\s*TODO<unknown>\(3\) !== undefined &&\s*TODO<boolean>\(3\)/,
  );
  assert.match(code, /if \(\s*isplant\s*\)/);
  assert.match(code, /let many = /);
  assert.match(code, /if \(\s*!\(\s*many\s*\)\s*\)/);
  // It may be nil, which is no false.
  assert.match(code, /let maybe = TODO<boolean \| undefined>\(5\);/);
});

test('every local is declared, whatever its value is, and an assignment to it is code', () => {
  const output = emitComponentScaffold(
    `local C = Class(function(self, inst) self.inst = inst end)
    function C:Run(target, data)
      local name = "pig"
      local found = false
      local late
      local first, second = nil, 2
      local _, extra = mystery(data)
      local item = data[1]
      local where = target
      local heavy = { weight = 3 }
      local combat = target ~= nil and target.components.combat or nil
      if data.x then
        local name = data.name
        local other = name
        late = data.y
        found = true
      end
      return found, late, first, second, extra, item, where, heavy, combat, name
    end
    return C`,
    'components/example.lua',
    { stateDrafts: true },
  );
  const code = output.replace(/^\s*\/\/.*\n/gm, '');
  assert.match(code, /\nlet name: string = "pig";/);
  assert.match(code, /\nlet found: boolean = false;/);
  assert.match(code, /\nlet late: unknown;/);
  assert.match(code, /\nlet first: unknown;\nlet second: number = 2;/);
  assert.match(code, /\nlet \[, extra\] = TODO<\[unknown, unknown\]>\(7\);/);
  assert.match(code, /\nlet item = TODO<unknown>\(8\);/);
  assert.match(code, /\nlet where = target;/);
  assert.match(code, /\nlet heavy = TODO<\{ weight: number \}>\(10\);/);
  assert.match(code, /\nlet combat = TODO<Combat[^\n]* \| undefined>\(11\);/);
  // A name of an outer block gets another.
  assert.match(code, /\nlet _name = TODO<unknown>\(13\);/);
  assert.match(code, /\nlet other = _name;/);
  assert.match(code, /\nlate = TODO<unknown>\(15\);\nfound = true;/);
});

test('a local has the type that the table, its component, its default or its keys tell', () => {
  const output = emitComponentScaffold(
    `local C = Class(function(self, inst) self.inst = inst end)
    function C:Run(target, data)
      local health = self.inst:AddComponent("health")
      local bank = data ~= nil and data.bank or "hammer"
      local count = data.count or 3
      local flag = data.flag or false
      local skin = target:GetSkinBuild()
      local act = BufferedAction(self.inst, target, ACTIONS.PICKUP)
      local task = self.inst:DoTaskInTime(1, print)
      local hit = {}
      hit[self.inst] = true
      local px, _, pz = mystery()
      local player = ThePlayer
      local named = {}
      named.first = data
      local bare = {}
      local thing = self.inst:AddComponent("nosuchcomponent")
      local dx, dz = data.x - 1, data.z
      return health, bank, count, flag, skin, act, task, hit, named, bare, thing, dx, dz, px, pz, player
    end
    return C`,
    'components/example.lua',
    { stateDrafts: true },
  );
  const type = name => new RegExp(`\\nlet ${name} = TODO<(.*)>\\(\\d+\\);`).exec(output)?.[1];
  assert.match(output, /let health = addComponent\(this\.inst, "health", Health\);/);
  assert.equal(type('bank'), 'string');
  assert.equal(type('count'), 'number');
  // `or false` says nothing of the value it stands in for.
  assert.equal(type('flag'), 'unknown');
  assert.equal(type('skin'), 'string | undefined');
  assert.equal(type('act'), 'BufferedAction');
  assert.match(output, /import type \{ BufferedAction \} from '\.\.\/\.\.\/stategraphs\/src\/bufferedaction';/);
  assert.equal(type('hit'), 'Map<PrefabInstance, unknown>');
  assert.match(output, /\nlet \[px, , pz\] = TODO<\[number, number, number\]>/);
  assert.equal(type('player'), 'PrefabInstance | undefined');
  assert.equal(type('named'), 'Record<string, unknown>');
  assert.equal(type('bare'), 'unknown');
  assert.equal(type('thing'), 'unknown');
  assert.match(output, /\nlet \[dx, dz\] = TODO<\[number, number\]>/);
});
