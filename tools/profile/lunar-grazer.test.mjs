import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import lunarGrazer from './lunar-grazer-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

const record = async names => {
  const { profile } = lunarGrazer;
  const { recordings } = await recordPrefab(sourceRoot, profile.file, 'lunar_grazer', {
    ...profile,
    replayAnimationSeconds: profile.replayAnimationSeconds(),
    scenarios: profile.scenarios.filter(({ name }) => names.includes(name)),
  });
  return Object.fromEntries(recordings.map(recording => [recording.scenario.name, recording]));
};
const replayed = (recording, predicate) => recording.replay.operations.filter(predicate);
const entered = recording => replayed(recording, op => op.kind === 'transition').map(op => [op.tick, op.name]);

test(
  'GetNearestPlayer answers the distance squared too, so RetargetFn wakes the debris for a player in range',
  { skip: !sourceRoot },
  async () => {
    const { 'replay-spawn': spawn } = await record(['replay-spawn']);
    const targets = replayed(spawn, op => op.target === 'components.combat' && op.name === 'SetTarget');
    assert.deepEqual(
      targets.map(op => [op.tick, op.args[0]]),
      [[45, 'player']],
    );
    assert.deepEqual(entered(spawn).slice(0, 6), [
      [0, 'idle'],
      [0, 'spawndelay'],
      [16, 'dissipated'],
      [50, 'spawn'],
      [80, 'spawn_actual'],
      [192, 'idle'],
    ]);
    // KeepTargetFn, from the replay callback step, measures from the spawn point OnSpawnedBy remembered.
    assert.deepEqual(
      replayed(spawn, op => op.kind === 'return' && op.name === 'keeptargetfn').map(op => op.args[0]),
      [true],
    );
  },
);

test(
  'a replay target with grogginess is a sleeper: CanHitTarget, knockback and its DoTaskInTime are recorded',
  { skip: !sourceRoot },
  async () => {
    const { 'replay-sleeper': sleeper } = await record(['replay-sleeper']);
    // AttackSleeper waits 2 s (tick 33 to 93) before ChaseAndAttack pushes doattack.
    const waits = replayed(sleeper, op => op.kind === 'visit' && op.name === 'Wait').map(op => [
      op.tick,
      op.args[0].after,
    ]);
    assert.deepEqual(waits[0], [33, 'RUNNING']);
    assert.deepEqual(waits.at(-1), [93, 'SUCCESS']);
    const hit = replayed(sleeper, op =>
      ['CanHitTarget', 'DoAttack', 'knockback', 'DoTaskInTime'].includes(op.name),
    ).map(op => [op.tick, op.target, op.name, op.args[op.target === 'target' ? 1 : 0] ?? null]);
    assert.deepEqual(hit, [
      [127, 'components.combat', 'CanHitTarget', 'player'],
      [127, 'components.combat', 'DoAttack', 'player'],
      [127, 'target', 'knockback', null],
      [127, 'target', 'DoTaskInTime', 1.5],
    ]);
  },
);

test(
  'construction: found entities answer GetPhysicsRadius and record DoTaskInTime; a `point:` query is a Vector3',
  { skip: !sourceRoot },
  async () => {
    const { master, 'master-portal': portal } = await record(['master', 'master-portal']);
    // DoCloudTask: AddGrogginess on the groggy entity, AddSleepiness on the sleeper, each protected for .5 s; the dead
    // sleeper is skipped.
    const cloud = master.operations
      .filter(op => ['AddGrogginess', 'AddSleepiness', 'DoTaskInTime'].includes(op.name) && op.entity !== 1)
      .map(op => [op.name, op.args[0]]);
    assert.deepEqual(cloud, [
      ['AddGrogginess', 1],
      ['DoTaskInTime', 0.5],
      ['AddSleepiness', 1],
      ['DoTaskInTime', 0.5],
    ]);
    // OnLoadPostPass with a tracked portal and a remembered spawn point leaves the grazer where it is.
    assert.equal(portal.operations.filter(op => op.name === 'RememberLocation').length, 1);
  },
);

test(
  'force_despawn erodes the debris in threads (TheSim:GetTickTime) and removes the grazer 1 s later',
  { skip: !sourceRoot },
  async () => {
    const { 'replay-captured': captured } = await record(['replay-captured']);
    assert.deepEqual(entered(captured), [
      [0, 'idle'],
      [1, 'hit'],
      [3, 'captured_despawn'],
      [34, 'dissipated'],
    ]);
    const threads = replayed(captured, op => op.name === 'StartThread');
    assert.equal(threads.length, 6);
    assert.ok(threads.every(op => op.args[0].file === 'simutil.lua'));
    assert.deepEqual(
      replayed(captured, op => op.name === 'Remove' && op.target === 'inst').map(op => op.tick),
      [64],
    );
  },
);
