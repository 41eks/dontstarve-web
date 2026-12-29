import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { recordPrefab } from './record.mjs';
import hornsPrefab from './shadowthrall-horns-config.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

const recordingOf = async scenario => {
  const { profile } = hornsPrefab;
  const snapshot = await recordPrefab(sourceRoot, profile.file, 'shadowthrall_horns', {
    ...profile,
    replayAnimationSeconds: profile.replayAnimationSeconds(),
    scenarios: profile.scenarios.filter(({ name }) => name === scenario),
  });
  return snapshot.recordings[0];
};
const replayOf = async scenario => (await recordingOf(scenario)).replay.operations;
const named = (operations, target, name) => operations.filter(op => op.target === target && op.name === name);

test(
  'a devourable target is held by the devoured event until its state handles spitout',
  { skip: !sourceRoot },
  async () => {
    const operations = await replayOf('replay-devour');
    const attack = operations.find(o => o.kind === 'functionCall' && o.function?.name === 'DoAOEAttack');
    assert.deepEqual(attack.returns, [{ kind: 'entity', id: 'player' }]);
    assert.equal(named(operations, 'target.player.combat', 'GetAttacked').length, 4);
    assert.deepEqual(
      named(operations, 'target.player.sg.currentstate', 'HandleEvent').map(({ args }) => args[0]),
      ['spitout'],
    );
  },
);

test(
  'teammates answer lastattack and record their cooldown and target by replay id',
  { skip: !sourceRoot },
  async () => {
    const operations = await replayOf('replay-team');
    assert.deepEqual(named(operations, 'target.thrall_hands.combat', 'SuggestTarget')[0].args, ['player']);
    assert.deepEqual(named(operations, 'target.thrall_hands.combat', 'OverrideCooldown')[0].args, [1]);
    // GetFormationPos moves the vector GetPosition returned: each call gets its own, so the point stays put.
    const points = named(operations, 'components.locomotor', 'GoToPoint').map(({ args }) => args[0].x);
    assert.ok(points.length > 1 && points.every(x => x === points[0]));
  },
);

test('replay ACTIONS answer their id, and a "none" workable has no action', { skip: !sourceRoot }, async () => {
  const operations = await replayOf('replay-spawn');
  assert.ok(named(operations, 'target.tree.workable', 'Destroy').length > 0);
  assert.ok(named(operations, 'target.campfire.workable', 'Destroy').length > 0);
  assert.equal(named(operations, 'target.stump.workable', 'Destroy').length, 0);
});

test('a call step captures what the instance function returned', { skip: !sourceRoot }, async () => {
  const { operations } = await recordingOf('client');
  const returned = operations.find(o => o.kind === 'return' && o.name === 'displaynamefn');
  assert.deepEqual(returned.args, ['SHADOWTHRALL_HORNS_ALLEGIANCE']);
  assert.equal(operations.filter(o => o.target === 'AnimState' && o.name === 'SetAddColour').length, 5);
});
