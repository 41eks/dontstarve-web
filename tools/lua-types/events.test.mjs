import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { eventReport, prefabSetup, scanEventFile, scanEvents } from './events.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

const scans = files => Object.entries(files).map(([file, source]) => scanEventFile(file, source));

test('a push is on the code own entity, one it keeps, or any entity it was handed', () => {
  const [combat, trap, spawner, sg] = scans({
    'components/combat.lua': `function Combat:GetAttacked(attacker, damage)
  self.inst:PushEvent("attacked", { attacker = attacker, damage = damage })
end`,
    'prefabs/trap.lua': `local function fn(inst)
  for _, v in ipairs(TheSim:FindEntities(0, 0, 0, 4)) do v:PushEvent("attacked", { attacker = nil, damage = 0 }) end
  inst.chunk.tail:PushEvent("attacked")
  TheWorld:PushEvent("trapped")
end
return Prefab("trap", fn)`,
    'components/spawner.lua': `local Spawner = Class(function(self, inst)
  self._ondeath = function(minion) minion:PushEvent("attacked") end
end)
function Spawner:Take(minion) self.inst:ListenForEvent("death", self._ondeath, minion) end`,
    'stategraphs/SGfish.lua': `local events = { EventHandler("hooked", function(inst) inst:PushEvent("attacked", { attacker = inst.fisher }) end) }`,
  });
  assert.deepEqual(
    [combat, trap, spawner, sg].flatMap(scan => scan.pushes.map(push => `${push.receiver} ${push.receiverText}`)),
    ['own self.inst', 'other v', 'held inst.chunk.tail', 'world TheWorld', 'held minion', 'own inst'],
  );
  assert.deepEqual([...trap.pushes[0].data.fields.keys()], ['attacker', 'damage']);
  assert.equal(trap.pushes[1].data.kind, 'none');
});

test('what reaches a prefab: its own code, the code of its components and stategraph, and pushes on any entity', () => {
  const files = scans({
    'prefabs/pig.lua': `local function OnAttacked(inst, data)
  local attacker = data.attacker
  if attacker ~= nil then inst.components.combat:SetTarget(attacker) end
end
local function fn()
  local inst = CreateEntity()
  inst:AddComponent("combat")
  inst:SetStateGraph("SGpig")
  inst:ListenForEvent("attacked", OnAttacked)
  return inst
end
return Prefab("pig", fn)`,
    'components/combat.lua': `function Combat:GetAttacked(attacker, damage)
  local data = { attacker = attacker, damage = damage }
  if self.weapon then data.weapon = self.weapon end
  data.redirected = false
  self.inst:PushEvent("attacked", data)
end`,
    'prefabs/trap.lua': `local function fn(inst, v) v:PushEvent("attacked", { attacker = nil, damage = 0 }) end`,
    'components/minions.lua': `function Minions:Lose() self.inst.minion:PushEvent("attacked") end`,
    'stategraphs/SGfish.lua': `local events = { EventHandler("hooked", function(inst) inst:PushEvent("attacked", { damage = 1 }) end) }`,
    'stategraphs/SGpig.lua': `local function onhit(inst, data) return data.numforks end
local events = { EventHandler("attacked", function(inst, data) onhit(inst, data) end) }`,
  });
  const setup = prefabSetup(files, 'pig');
  const report = eventReport(files, 'attacked', { setup });
  assert.deepEqual(
    report.pushes.map(push => push.at),
    ['components/combat.lua:5', 'prefabs/trap.lua:1'],
  );
  assert.deepEqual(
    report.excluded.map(push => push.at),
    ['components/minions.lua:1', 'stategraphs/SGfish.lua:1'],
  );
  // A field set beside the local table is always there; one set under a condition only sometimes.
  const combat = report.pushes[0].fields;
  assert.deepEqual(
    [...combat].map(([name, field]) => `${name}${field.always ? '' : '?'}`),
    ['attacker', 'damage', 'weapon?', 'redirected'],
  );
  // The stategraph's handler reads what the function it hands the data to reads.
  assert.deepEqual(
    report.listeners.map(listener => `${listener.at} ${[...listener.reads.keys()].join(',')}`),
    ['prefabs/pig.lua:9 attacker', 'stategraphs/SGpig.lua:2 numforks'],
  );
  // EntityEventData declares damage required and weapon optional, and no push here gives `numforks`.
  const attacker = report.fields.find(field => field.name === 'attacker');
  assert.deepEqual(attacker.nil, [{ at: 'prefabs/trap.lua:1', type: 'undefined' }]);
  assert.ok(report.issues.some(issue => issue.kind === 'read-not-pushed' && issue.field === 'numforks'));
});

test('a value the branch tests, or a statement before dereferences, is not nil', () => {
  const [combat] = scans({
    'components/combat.lua': `function Combat:DropTarget()
  if self.target then
    local oldtarget = self.target
    self.inst:PushEvent("droppedtarget", { target = oldtarget })
  end
end
function Combat:DoAttack(targ)
  if not self.inst then return end
  local health = targ.components.health
  self.inst:PushEvent("onattackother", { target = targ, weapon = self.weapon })
end`,
  });
  assert.deepEqual(
    combat.pushes.map(push => [...push.data.fields].map(([name, field]) => `${name}${field.proven ? '' : '?'}`)),
    [['target'], ['target', 'weapon?']],
  );
});

test(
  'pigman, spider and frog: the attacked, aggro and damage events agree with EntityEventData',
  { skip: !sourceRoot },
  () => {
    const all = scanEvents(sourceRoot);
    for (const prefab of ['pigman', 'spider', 'frog']) {
      const setup = prefabSetup(all, prefab);
      const attacked = eventReport(all, 'attacked', { setup, sourceRoot });
      // shadow_trap.lua pushes `attacker = nil` on whatever stands in it, so the attacker is optional; the pushes
      // without any data are on entities their code keeps (minions, worm parts, a player's parent).
      assert.ok(
        attacked.fields
          .find(field => field.name === 'attacker')
          .nil.some(nil => nil.at === 'prefabs/shadow_trap.lua:166'),
      );
      assert.ok(attacked.excluded.some(push => push.at === 'prefabs/worm_boss.lua:1253'));
      assert.ok(attacked.excluded.some(push => push.at === 'prefabs/player_classified.lua:328'));
      for (const event of ['attacked', 'newcombattarget', 'droppedtarget', 'onattackother', 'healthdelta', 'death']) {
        const report = event === 'attacked' ? attacked : eventReport(all, event, { setup, sourceRoot });
        const wrong = report.issues.filter(
          issue =>
            ['data-absent', 'required-absent'].includes(issue.kind) ||
            // combat.lua's spdamage and health.lua's corpsing are not ported.
            (issue.kind === 'undeclared-field' && !['spdamage', 'corpsing'].includes(issue.field)),
        );
        assert.deepEqual(wrong, [], `${event} on ${prefab}`);
      }
    }
  },
);
