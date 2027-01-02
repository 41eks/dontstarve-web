import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { ops } from './config-helpers.mjs';
import firesuppressor from './firesuppressor-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test(
  'records the suppressor: a given skin, the detector callbacks and every state of its graph',
  { skip: !sourceRoot },
  async () => {
    const { profile } = firesuppressor;
    const snapshot = await recordPrefab(sourceRoot, profile.file, 'firesuppressor', {
      ...profile,
      scenes: undefined,
      replayAnimationSeconds: profile.replayAnimationSeconds(),
    });
    const recordings = Object.fromEntries(snapshot.recordings.map(recording => [recording.scenario.name, recording]));
    const { master } = recordings;

    // instanceQueries.GetSkinBuild answers for the entity: OnFuelSectionChange takes the skin's own meter.
    const [meter] = ops(recordings['master-skinned'], 'AnimState', 'OverrideItemSkinSymbol');
    assert.deepEqual(meter.args.slice(0, 3), ['swap_meter', 'firesuppressor_robot', '4']);

    // The detector's callbacks are recorded with their source, for the scaffold's signatures.
    const callbacks = ['SetOnFindFireFn', 'SetOnBeginEmergencyFn', 'SetOnEndEmergencyFn', 'SetOnBeginWarningFn'].map(
      name => ops(master, 'components.firedetector', name)[0].args[0].name,
    );
    assert.deepEqual(callbacks, ['OnFindFire', 'OnBeginEmergency', 'OnEndEmergency', 'OnBeginWarning']);
    assert.equal(ops(recordings['glow-client'], 'AnimState', 'OverrideMultColour').length, 1);

    const graph = recordings['master-graph'].replay;
    const entered = new Set(graph.operations.filter(op => op.kind === 'enter').map(op => op.name));
    const declared = snapshot.declarations.stategraphs[0].graphs[0].states.map(({ name }) => name);
    assert.deepEqual([...entered].sort(), [...declared].sort());
  },
);
