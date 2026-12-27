import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import spiderWaterPrefab from './spider-water-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

const record = names => {
  const { profile } = spiderWaterPrefab;
  return recordPrefab(sourceRoot, profile.file, 'spider_water', {
    ...profile,
    scenarios: profile.scenarios.filter(({ name }) => names.includes(name)),
  });
};

test(
  'replays answer IsOceanAtPoint, an oceanfishable target, entity IDs in field writes and instanceField steps',
  { skip: !sourceRoot },
  async () => {
    const snapshot = await record(['replay-eat-fish', 'replay-mutate']);
    const ops = name => snapshot.recordings.find(({ scenario }) => scenario.name === name).replay.operations;
    const fish = ops('replay-eat-fish');
    // EatFishAction's IsFishValid found the fish in the ocean; entityIds writes it as its replay ID.
    assert.deepEqual(fish.find(op => op.kind === 'write' && op.name === '_fishtarget').args, [
      { kind: 'entity', id: 'fish' },
    ]);
    // The eat animover asks for the rod (none) and removes the fish instead of eating it.
    const rod = fish.findIndex(op => op.target === 'target.fish.oceanfishable' && op.name === 'GetRod');
    const removed = fish.findIndex(op => op.kind === 'remove' && op.name === 'fish');
    assert.ok(rod >= 0 && removed > rod);
    // instanceField wrote mutation_target, which do_mutate spawns.
    assert.ok(ops('replay-mutate').some(op => op.name === 'SpawnPrefab' && op.args[0] === 'spider_warrior'));
  },
);

test(
  'motorVel: GetMotorVel returns the speed RunForward and SetMotorVel last gave',
  { skip: !sourceRoot },
  async () => {
    const snapshot = await record(['replay-swim']);
    const ops = snapshot.recordings[0].replay.operations;
    const speeds = ops
      .filter(op => op.target === 'Physics' && op.name === 'GetMotorVel' && op.kind === 'return')
      .map(op => op.args[0]);
    // The float speed until the dash, then the dash speed, then what the eased SetMotorVel left.
    assert.equal(speeds[0], 1.5);
    assert.equal(
      speeds.find(speed => speed > 1.5),
      10,
    );
    // The first read after the onupdate's first SetMotorVel returns that speed.
    const set = ops.findIndex(op => op.target === 'Physics' && op.name === 'SetMotorVel');
    const next = ops.slice(set + 1).find(op => op.name === 'GetMotorVel');
    assert.equal(next.args[0], ops[set].args[0]);
  },
);
