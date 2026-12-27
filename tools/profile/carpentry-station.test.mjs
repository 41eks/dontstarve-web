import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import carpentryStation from './carpentry-station-config.mjs';
import { recordPrefab } from './record.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

/** Records one of the profile's scenarios with other steps. */
async function record(name, steps) {
  const { prefab, profile } = carpentryStation;
  const scenario = profile.scenarios.find(candidate => candidate.name === name);
  const { recordings } = await recordPrefab(sourceRoot, profile.file, prefab, {
    ...profile,
    scenarios: [{ ...scenario, steps }],
  });
  return recordings[0];
}

const calls = ({ operations }, name) => operations.filter(op => op.kind === 'call' && op.name === name);

test(
  "a `prefab:` argument is the entity that prefab's fn builds, the same one at each use, and the doer takes it",
  { skip: !sourceRoot },
  async () => {
    const blade = 'prefab:carpentry_blade_moonglass';
    const recording = await record('master-blade', [
      { component: ['inventoryitemholder', 'GiveItem', blade, 'doer'], capture: true },
      { component: ['inventoryitemholder', 'CanGive', blade, 'doer'], capture: true },
      { component: ['inventoryitemholder', 'TakeItem', 'doer'], capture: true },
    ]);
    const [added] = calls(recording, 'AddChild');
    const taken = recording.operations.find(op => op.target === 'components.inventory' && op.name === 'GiveItem');
    assert.equal(taken.args[0].entity, added.args[0].entity);
    assert.equal(recording.operations.filter(op => op.name === 'blade_tech_tree').length, 1);
    assert.deepEqual(
      recording.operations.filter(op => op.kind === 'return').map(op => [op.name, op.args[0]]),
      [
        ['GiveItem', true],
        ['CanGive', false],
        ['TakeItem', true],
      ],
    );
  },
);

test(
  'removing a source component runs its OnRemoveFromEntity once it has left inst.components',
  { skip: !sourceRoot },
  async () => {
    const recording = await record('master-burnt', [
      { component: ['prototyper', 'TurnOn', 'doer'] },
      { run: ['burnable', 'SetOnBurntFn', 'self'] },
    ]);
    const removed = calls(recording, 'RemoveTag').map(op => op.args[0]);
    assert.ok(removed.includes('prototyper') && removed.includes('inventoryitemholder_give'));
    // OnTurnOff returns at the burnt tag: DefaultBurntStructureFn stops "loop", and nothing stops "loop_sound".
    assert.deepEqual(
      calls(recording, 'KillSound').map(op => op.args[0]),
      ['idlesound', 'sound', 'loop', 'snd'],
    );
    assert.equal(calls(recording, 'PushAnimation').length, 0);
  },
);
