import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { OUTPUT, fxDefinitions, fxModule } from './fx-definitions.mjs';

const root = process.env.DST_LUA_ROOT;

test(
  'fx.lua entries become world_fx.ts definitions field by field, and the others are listed with the reason',
  { skip: !root },
  () => {
    const found = fxDefinitions(root);
    const entries = Object.fromEntries(found.entries);
    // Vector3(90/255, 66/255, 41/255) and a named sound.
    assert.deepEqual(entries.die_fx, {
      archive: 'die.zip',
      bank: 'die_fx',
      anim: 'small',
      sound: 'dontstarve/common/deathpoof',
      facings: 4,
      tint: [90 / 255, 66 / 255, 41 / 255],
    });
    // An inline fn that only calls AnimState:SetFinalOffset(2), tintalpha and a uniform transform.
    assert.deepEqual(entries.shadow_puff_solid_large, {
      archive: 'sand_puff.zip',
      bank: 'sand_puff',
      anim: 'forage_out',
      sound: 'dontstarve/common/deathpoof',
      facings: 4,
      tint: [0, 0, 0],
      scale: 1.5,
      finalOffset: 2,
    });
    // eightfaced, and nofaced (no facings); bloom has no renderer, so the entry is generated and listed.
    assert.equal(entries.shock_arc_fx.facings, 8);
    assert.equal(entries.honey_splash.facings, undefined);
    assert.ok(found.unrendered.includes('halloween_moonpuff'));
    // twofaced has no FxDefinition facing: the entry is listed, not generated without it.
    const twofaced = [...found.skipped].find(([reason]) => reason === 'sets twofaced');
    assert.ok(twofaced?.[1].length > 0);
    assert.ok(twofaced[1].every(name => !entries[name]));
  },
);

test('the generated module is current', { skip: !root }, () => {
  assert.equal(readFileSync(new URL(`../../${OUTPUT}`, import.meta.url), 'utf8'), fxModule(fxDefinitions(root)));
});
