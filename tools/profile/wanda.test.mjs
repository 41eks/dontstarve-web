import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { recordPrefab } from './record.mjs';
import wanda from './wanda-config.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);

test(
  'a player ages through the original oldager and talker, and casts a watch the replay spawned',
  { skip: !sourceRoot },
  async () => {
    const { profile } = wanda;
    const names = ['replay-age-older', 'replay-age-silent', 'replay-recall'];
    const { recordings } = await recordPrefab(sourceRoot, profile.file, 'wanda', {
      ...profile,
      replayAnimationSeconds: profile.replayAnimationSeconds(),
      scenarios: profile.scenarios.filter(({ name }) => names.includes(name)),
    });
    const [older, silent, recall] = names.map(
      name => recordings.find(({ scenario }) => scenario.name === name).replay.operations,
    );
    const find = (operations, kind, name) => operations.filter(op => op.kind === kind && op.name === name);
    const states = operations => operations.filter(op => op.kind === 'transition').map(op => op.name);

    // componentUpdates: oldager spreads the damage over its updates, a year at a time.
    const years = find(older, 'event', 'healthdelta').map(op => op.tick);
    assert.equal(years.length, 28);
    assert.ok(years.every((tick, i) => i === 0 || tick > years[i - 1]));
    // sg:PushEvent only buffers becomeolder_wanda. The line's thread pushes ontalk a tick later, and both are handled.
    const [aged] = find(older, 'write', 'age_state').slice(-1);
    const [line] = find(older, 'call', 'Talker');
    const [turned] = find(older, 'transition', 'becomeolder_wanda');
    assert.deepEqual([aged.args[0], line.args[0]], ['old', 'STRINGS.ANNOUNCE_WANDA_NORMALTOOLD']);
    assert.deepEqual([line.tick, turned.tick], [aged.tick + 1, aged.tick + 1]);

    // hidden: an unseen change skips the line, the effects and the state.
    assert.deepEqual(find(silent, 'call', 'Talker'), []);
    assert.deepEqual(states(silent), ['init', 'idle']);

    // fixture: the watch's owner is the player, so its marker is shown and the cast arrives at the mark.
    assert.ok(find(recall, 'call', 'SpawnPrefab').some(op => op.args[0] === 'pocketwatch_recall_marker'));
    assert.deepEqual(find(recall, 'call', 'Teleport')[0].args.slice(0, 3), [20, 0, 0]);
    assert.ok(states(recall).includes('pocketwatch_warpback_pst'));
  },
);
