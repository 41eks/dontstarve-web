import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { recordPrefab } from './record.mjs';
import snurtlePrefab from './snurtle-config.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test(
  'a target holds items a thief takes, answers HasDebuff, and a spawned stand-in has the components the callback uses',
  { skip: !sourceRoot },
  async () => {
    const { profile } = snurtlePrefab;
    const names = new Set(['big-meal', 'replay-steal-player', 'replay-salve']);
    const snapshot = await recordPrefab(sourceRoot, profile.file, 'snurtle', {
      ...profile,
      replayAnimationSeconds: profile.replayAnimationSeconds(),
      scenarios: profile.scenarios.filter(({ name }) => names.has(name)),
    });
    const recording = name => snapshot.recordings.find(({ scenario }) => scenario.name === name);
    // spawnComponents and itemHunger: 12 hunger make a stack of two slimes.
    assert.deepEqual(recording('big-meal').operations.find(({ name }) => name === 'SetStackSize').args, [2]);
    // holds: thief.lua hits the victim, then takes the rock out of their slots.
    const { operations } = recording('replay-steal-player').replay;
    assert.deepEqual(
      operations.filter(({ name }) => ['DoAttack', 'DropItem'].includes(name)).map(({ name, args }) => [name, args[0]]),
      [
        ['DoAttack', 'player'],
        ['DropItem', 'held'],
      ],
    );
    // debuffs: slurtlesnailbrain.lua's HUNTER_PARAMS skips whoever has healingsalve_acidbuff.
    const entered = recording('replay-salve').replay.operations.filter(({ kind }) => kind === 'transition');
    assert.ok(!entered.some(({ name }) => name === 'walk_start'));
  },
);
