import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { recordPrefab } from './record.mjs';
import woodie from './woodie-config.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test(
  'a player turns through the original wereness, on the banks and clip lengths of each form',
  { skip: !sourceRoot },
  async () => {
    const { profile } = woodie;
    const names = ['replay-turn-goose', 'replay-gnaw-chop', 'replay-callbacks-beaver'];
    const { recordings } = await recordPrefab(sourceRoot, profile.file, 'woodie', {
      ...profile,
      replayAnimationSeconds: profile.replayAnimationSeconds(),
      scenarios: profile.scenarios.filter(({ name }) => names.includes(name)),
    });
    const [turn, gnaw, callbacks] = names.map(
      name => recordings.find(({ scenario }) => scenario.name === name).replay.operations,
    );
    const find = (operations, kind, name) => operations.filter(op => op.kind === kind && op.name === name);

    // The totem fills his wereness, and an empty meter turns him back, each with its own bank and skin mode.
    assert.deepEqual(
      turn.filter(op => op.kind === 'transition').map(op => op.name),
      ['init', 'idle', 'transform_wereplayer', 'transform_weregoose', 'idle', 'transform_goose_person', 'idle'],
    );
    assert.deepEqual(
      find(turn, 'call', 'SetSkinMode').map(op => op.args[0]),
      ['weregoose_skin', 'normal_skin'],
    );
    // GetCurrentAnimationLength reads `<bank>/<clip>`: transform_pre is a frame shorter on werebeaver than on wilson.
    const seconds = profile.replayAnimationSeconds();
    assert.equal(seconds.transform_pre, seconds['wilson/transform_pre']);
    assert.ok(seconds['werebeaver/transform_pre'] < seconds['wilson/transform_pre']);

    // DoToolWork, a local of actions.lua, hands the worker's effectiveness to the tree at the commit.
    const [commit] = find(gnaw, 'actionCommit', 'ACTIONS.CHOP');
    const [work] = find(gnaw, 'call', 'WorkedBy_Internal');
    assert.equal(work.tick, commit.tick);
    assert.equal(work.args[1], 4);

    // The callbacks drownable and frostybreather take are kept, and drowning empties the meter.
    assert.deepEqual(find(callbacks, 'return', 'SetCustomTuningsFn')[0].args[0], { WERENESS: 100, WETNESS: 100 });
    assert.equal(find(callbacks, 'transition', 'transform_beaver_person').length, 1);
  },
);
