import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import bishop from './bishop_nightmare-config.mjs';
import knight from './knight_nightmare-config.mjs';
import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import rook from './rook_nightmare-config.mjs';
import { hasSceneSource } from './scene-definition.mjs';

const sourceRoot = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
/** Each with how long it burns: MakeMediumBurnableCharacter 8 s, MakeLargeBurnableCharacter 10 s. */
for (const [piece, seconds] of [
  [knight, 8],
  [rook, 10],
  [bishop, 8],
]) {
  const { prefab, profile } = piece;
  const { scenes } = JSON.parse(readFileSync(profileSnapshotFile(prefab), 'utf8'));
  const { operations, states } = scenes.find(({ name }) => name === 'firestaff-burns');
  const of = (entity, name) => operations.filter(op => op.entity === entity && op.name === name);

  test(`a fire staff lights ${prefab}, whose kin comes to its aid, and it outlives the fire`, () => {
    const [lit] = of('subject', 'onignite');
    assert.deepEqual(lit.data.source, { entity: 'attacker' });
    assert.deepEqual(
      of('subject', 'onburnt').map(({ tick }) => tick - lit.tick),
      [seconds * 30],
    );
    for (const entity of ['subject', 'near']) {
      assert.deepEqual(of(entity, 'newcombattarget')[0].data, { target: { entity: 'attacker' } }, entity);
    }
    assert.deepEqual([...of('near', 'onignite'), ...of('far', 'onignite'), ...of('far', 'newcombattarget')], []);
    const last = Object.fromEntries(states.at(-1).entities.map(row => [row.entity, row]));
    assert.ok(last.subject.valid && last.subject.health > 800 && last.subject.health < 900);
    assert.deepEqual([last.far.valid, last.far.health], [true, 900]);
  });

  test(
    `the checked-in scenes of ${prefab} are what the Lua source records`,
    { skip: !hasSceneSource(sourceRoot) },
    async () => {
      const snapshot = await recordPrefab(sourceRoot, profile.file, prefab, { ...profile, scenarios: [] });
      assert.deepEqual(JSON.parse(JSON.stringify(snapshot.scenes)), scenes);
    },
  );
}
