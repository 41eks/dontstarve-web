import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import shadowLeech from './shadow-leech-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

const record = async names => {
  const { profile } = shadowLeech;
  const { recordings } = await recordPrefab(sourceRoot, profile.file, 'shadow_leech', {
    ...profile,
    replayAnimationSeconds: profile.replayAnimationSeconds(),
    scenarios: profile.scenarios.filter(({ name }) => names.includes(name)),
  });
  return Object.fromEntries(recordings.map(recording => [recording.scenario.name, recording]));
};
const replayed = (recording, predicate) => recording.replay.operations.filter(predicate);

test(
  'a replay target with `methods` records them, is an EntityScript to is_instance and answers its rotation',
  { skip: !sourceRoot },
  async () => {
    const { 'replay-attach-fling': fling } = await record(['replay-attach-fling']);
    const methods = replayed(fling, op => op.target === 'target.daywalker1').map(op => [op.name, op.args[0].entity]);
    assert.deepEqual(methods, [
      ['StartTrackingLeech', 1],
      ['AttachLeech', 1],
      ['OnAttachmentInterrupted', 1],
    ]);
    // jump's EntityScript.is_instance branch measures the 1.5 units to the daywalker; OnFlungFrom flings backwards from
    // its rotation of 90°, and a 'nil' instanceCall argument leaves speedmult at 1.
    const velocities = replayed(fling, op => op.name === 'SetMotorVelOverride').map(op => op.args[0]);
    assert.equal(velocities[0], 1.5 / (11 / 30));
    assert.equal(velocities.at(-1), -10);
    assert.deepEqual(
      replayed(fling, op => op.name === 'SetRotation').map(op => op.args[0]),
      [270, 360],
    );
  },
);

test('a replay SetBrain is recorded at its caller and stops or restarts the brain', { skip: !sourceRoot }, async () => {
  const { 'replay-attach-fling': fling } = await record(['replay-attach-fling']);
  const brains = replayed(fling, op => op.name === 'SetBrain');
  assert.deepEqual(
    brains.map(op => [op.tick, op.args[0], `${op.source.file}:${op.source.line}`]),
    [
      [20, { kind: 'nil' }, 'prefabs/shadow_leech.lua:22'],
      [40, 'brains/shadow_leechbrain.lua', 'prefabs/shadow_leech.lua:22'],
    ],
  );
  // While attached the stopped brain pushes no jump; the restarted one does again.
  const jumps = replayed(fling, op => op.kind === 'event' && op.target === 'inst' && op.name === 'jump').map(
    op => op.tick,
  );
  assert.equal(jumps.filter(tick => tick > 20 && tick < 40).length, 0);
  assert.ok(jumps.some(tick => tick > 40));
});

test('IsNear of no entity is false, as entityscript.lua:1407', { skip: !sourceRoot }, async () => {
  const { 'replay-target-lost': lost } = await record(['replay-target-lost']);
  // The removed daywalker is forgotten on onremove: ShouldJump asks IsNear(nil) and Wander runs instead.
  const jumps = replayed(lost, op => op.kind === 'event' && op.target === 'inst' && op.name === 'jump').map(
    op => op.tick,
  );
  assert.deepEqual(jumps, [1, 97]);
});

test(
  'construction: a crazy `sanity-observer` has components.sanity, a `tagged:` entity stands at the origin',
  { skip: !sourceRoot },
  async () => {
    const { master, 'master-daywalker': daywalker } = await record(['master', 'master-daywalker']);
    const aura = recording => recording.operations.find(op => op.kind === 'return' && op.name === 'aurafn').args[0];
    assert.equal(aura(master), -master.tuning.SANITYAURA_MED);
    assert.equal(aura(daywalker), 0);
    // OnSpawnFor faces the daywalker's position; OnFlungFrom teleports 1.5 units out along its rotation.
    const facing = daywalker.operations.find(op => op.name === 'ForceFacePoint');
    assert.deepEqual(facing.args, [0, 0, 0]);
    assert.equal(daywalker.operations.filter(op => op.name === 'Teleport').length, 1);
  },
);
