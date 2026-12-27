import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { recordPrefab } from './record.mjs';
import ruinsnightmare from './ruinsnightmare-config.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test(
  'created entities move by their motor, and world and child events reach the replay',
  { skip: !sourceRoot },
  async () => {
    const { profile } = ruinsnightmare;
    const names = ['replay-horn', 'replay-horn-rift', 'replay-rift', 'replay-reflected'];
    const { recordings } = await recordPrefab(sourceRoot, profile.file, 'ruinsnightmare', {
      ...profile,
      replayAnimationSeconds: profile.replayAnimationSeconds(),
      scenarios: profile.scenarios.filter(({ name }) => names.includes(name)),
    });
    const [horn, hornRift, rift, reflected] = names.map(
      name => recordings.find(({ scenario }) => scenario.name === name).replay.operations,
    );
    const calls = (operations, name, entity) =>
      operations.filter(op => op.kind === 'call' && op.name === name && (entity === undefined || op.entity === entity));

    // motorMoves: ten units at a speed that grows from 5.5 to 13.5 take the horns 28 ticks to the point where they meet.
    const [made] = calls(horn, 'SetPosition', 2);
    const [met] = calls(horn, 'Teleport', 2);
    assert.deepEqual(met.args.slice(0, 3), [2, 0, 0]);
    assert.equal(met.tick - made.tick, 28);
    // childEvent: animover removes the first horn, and entitysleep does too.
    assert.equal(calls(horn, 'Remove', 2).length, 1);
    assert.equal(calls(hornRift, 'Remove', 2).length, 1);
    // mount: the ridden beefalo is not hit again, and the rider is knocked back.
    assert.ok(hornRift.some(op => op.kind === 'event' && op.name === 'knockback'));

    // worldEvent with worldReturns: the first event of each answer changes the look, the second does not.
    assert.deepEqual(
      rift.filter(op => op.name === 'walkspeed' && op.kind === 'write').map(op => op.args[0]),
      [6.5, 5],
    );

    // reflects with looper: attacked during DoAttack sends it to hit.
    assert.deepEqual(
      reflected.filter(op => op.kind === 'transition').map(op => op.name),
      ['appear', 'idle', 'attack', 'hit'],
    );
  },
);
