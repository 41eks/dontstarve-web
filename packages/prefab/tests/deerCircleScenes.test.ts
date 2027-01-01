import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { burns, EVENTS, luaTold, recorded, replay, stubSceneAssets } from '../../../tests/fixtures/combatSceneReplay';

beforeEach(stubSceneAssets);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** What the circles do to a creature. Whom it targets meanwhile is standard-combat's. */
const CIRCLE_EVENTS = [
  'attacked',
  'freeze',
  'onthaw',
  'unfreeze',
  'onignite',
  'onburnt',
  'onextinguish',
  'death',
  'animover',
  'onremove',
] as const;
const events = [...new Set([...EVENTS, ...CIRCLE_EVENTS])];

async function compare(
  profile: string,
  name: string,
  entities: readonly string[],
  drawnEvents: readonly string[] = [],
) {
  const scene = await recorded(profile, name);
  const result = await replay(scene, { events, hold: true });
  for (const entity of entities) {
    // The creatures outlive the scene, and their clips are their stategraph's.
    const wanted = CIRCLE_EVENTS.filter(
      event =>
        !drawnEvents.includes(event) && (!['animover', 'onremove'].includes(event) || ['ice', 'fire'].includes(entity)),
    );
    const told = result.told[entity].filter(([, event]) => (wanted as readonly string[]).includes(event));
    expect(told, entity).toEqual(luaTold(scene, entity, wanted));
  }
  return { ...result, scene };
}

/** standard-freeze of tools/profile/standard-scenes.mjs, on each ported prefab that has recorded it. */
it.each([
  'pigman',
  'spider',
  'hound',
  'firehound',
  'knight_nightmare',
  'rook_nightmare',
  'bishop_nightmare',
  'carrat',
  'lightninggoat',
])('the ice circle freezes a %s until it thaws or is struck, as the recorded one', async prefab => {
  await compare(prefab, 'standard-freeze', ['subject', 'struck', 'far']);
});

/** standard-ignite of the same. */
it.each(['pigman', 'spider', 'hound', 'carrat', 'punchingbag', 'lightninggoat'])(
  'the fire circle lights a %s, which burns out as the recorded one',
  async prefab => {
    // The fire takes all but the last of a carrat's health: whether it dies of it turns on when the burns begin.
    const isCarrat = prefab === 'carrat';
    const { burnt, scene, valid } = await compare(
      prefab,
      'standard-ignite',
      ['subject', 'far'],
      isCarrat ? ['onburnt', 'onextinguish', 'death'] : [],
    );

    // The circle's own burns, and those of the fire it lit. When each begins within its half second is drawn.
    const amounts = (values: number[]) => [...new Set(values.map(value => value.toFixed(6)))].sort();
    const lua = burns(scene, 'subject');
    expect(amounts(burnt)).toEqual(amounts(lua));
    if (!isCarrat) {
      expect(valid).toBe(true);
      expect(Math.abs(burnt.length - lua.length)).toBeLessThanOrEqual(2);
    }
  },
);

/** fire-and-ice of tools/profile/deer-circle-scenes.mjs. */
it('ice puts out what the fire lit and shields it, and the fire thaws what the ice froze', async () => {
  await compare('deer_ice_circle', 'fire-and-ice', ['subject', 'chilled', 'both', 'far', 'ice', 'fire']);
});
