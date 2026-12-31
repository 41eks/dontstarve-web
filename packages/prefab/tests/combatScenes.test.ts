import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  burns,
  luaTold,
  recorded,
  replay,
  stubSceneAssets,
  type Told,
} from '../../../tests/fixtures/combatSceneReplay';

beforeEach(stubSceneAssets);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** `told` without the targets it had before: a hound lets go of its own by chance after a bite (SGhound.lua 244). */
const firstTargets = (told: Told[]) =>
  told.filter(
    ([, event, target], i) =>
      event !== 'newcombattarget' ||
      told.findIndex(([, other, by]) => other === 'newcombattarget' && by === target) === i,
  );

/** How hard each entity struck the attacker. The ticks of the blows draw on random cooldowns. */
const blows = (told: Told[]) =>
  new Map(told.filter(([, event]) => event === 'attacked').map(([, , by, damage]) => [by, damage] as const));

/** standard-combat of tools/profile/standard-scenes.mjs, on each ported prefab that has recorded it. */
it.each([
  'pigman',
  'bunnyman',
  'spider',
  'hound',
  'spider_warrior',
  'firehound',
  'icehound',
  'merm',
  'beefalo',
  'knight_nightmare',
  'rook_nightmare',
  'bishop_nightmare',
])('a struck %s fights and dies as the recorded one', async prefab => {
  const scene = await recorded(prefab, 'standard-combat');
  // The recorded beefalo dropped its horn, a chance of 0.33.
  const { told, valid } = replay(scene, { lootRoll: prefab === 'beefalo' ? 0.1 : 0.5 });
  // Which random loot falls is only drawn as recorded for the beefalo.
  const comparable = (events: Told[]) =>
    firstTargets(events).map(event =>
      event[1] === 'loot_prefab_spawned' && prefab !== 'beefalo' ? event.slice(0, 2) : event,
    );
  for (const entity of ['subject', 'near', 'far']) {
    expect(comparable(told[entity]), entity).toEqual(comparable(luaTold(scene, entity)));
  }
  // `near` came to its aid: the recorded spider warrior's is still about to strike at the end.
  const ts = blows(told.attacker);
  // The nightmare knight, slower to come, has not struck by then in either.
  expect(ts.has('near')).toBe(prefab !== 'knight_nightmare');
  for (const [by, damage] of blows(luaTold(scene, 'attacker'))) {
    expect(ts.get(by) ?? damage, by).toBe(damage);
  }
  // What the death does to the attacker: an icehound's freezes it.
  const frozen = (events: Told[]) => events.filter(([, event]) => event === 'freeze');
  expect(frozen(told.attacker)).toEqual(frozen(luaTold(scene, 'attacker')));
  expect(valid).toBe(false);
});

/** firestaff-burns of tools/profile/nightmare-clockwork-profile.mjs. */
it.each(['knight_nightmare', 'rook_nightmare', 'bishop_nightmare'])(
  'a %s lit by a fire staff burns out as the recorded one, and lights no other',
  async prefab => {
    const scene = await recorded(prefab, 'firestaff-burns');
    const { told, valid, health, burnt } = replay(scene);
    for (const entity of ['subject', 'near', 'far']) {
      expect(told[entity], entity).toEqual(luaTold(scene, entity));
    }
    expect(valid).toBe(true);
    const lua = scene.states.at(-1)!.entities.find(({ entity }) => entity === 'subject')!;
    const amounts = burns(scene, 'subject');
    expect(burnt).toHaveLength(amounts.length);
    burnt.forEach((amount, index) => expect(amount).toBeCloseTo(amounts[index]));
    // The third burn falls fire_timestart (1 s) after the first, to the tick: whether it already hurts is rounding.
    expect(health).toBeLessThan(900);
    expect(Math.abs(health - lua.health)).toBeLessThan(amounts[0] * 1.01);
  },
);
