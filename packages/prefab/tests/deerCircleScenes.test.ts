import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  burns,
  EVENTS,
  luaStates,
  luaTold,
  recorded,
  replay,
  stubSceneAssets,
} from '../../../tests/fixtures/combatSceneReplay';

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

/**
 * What comes at a tick that nothing in the scene sets, by up to a quarter of a second. A moon beast without a moonbase
 * dies when its brain next looks, every 0.25 s; and the recorded merm, deer, chester and hutch run out of the circle, which feeds their fire, a
 * little before that is gone, where `hold` keeps it in. The burn the beehive dies of comes 2 ticks later here. The bee
 * queen cannot be frozen while she calls her guards, which she does when her brain first looks.
 */
const LOOSE: Readonly<Record<string, readonly string[]>> = {
  moonpig: ['death'],
  moonhound: ['death'],
  merm: ['onburnt', 'onextinguish'],
  deer: ['onburnt', 'onextinguish'],
  chester: ['onburnt', 'onextinguish'],
  hutch: ['onburnt', 'onextinguish'],
  beehive: ['death'],
  beequeen: ['freeze'],
};
const SLACK = 8;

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
    const lua = luaTold(scene, entity, wanted);
    const loose = (at: number) =>
      LOOSE[profile]?.includes(lua[at]?.[1]) &&
      told[at]?.[1] === lua[at][1] &&
      Math.abs(told[at][0] - lua[at][0]) <= SLACK;
    expect(
      told.map((event, at) => (loose(at) ? lua[at] : event)),
      entity,
    ).toEqual(lua);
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
  'bunnyman',
  'merm',
  'moonpig',
  'moonhound',
  'mutatedhound',
  'beefalo',
  'spider_dropper',
  'spider_healer',
  'spider_hider',
  'spider_moon',
  'spider_spitter',
  'spider_warrior',
  'spider_water',
  'lightninggoat',
  'knight',
  'rook',
  'bishop',
  'deer',
  'glommer',
  'grassgekko',
  'rabbit',
  'fruitdragon',
  'monkey',
  'slurtle',
  'snurtle',
  'mandrake_active',
  'lavae',
  'friendlyfruitfly',
  'lordfruitfly',
  'bee',
  'beeguard',
  'leif',
  'leif_sparse',
  'beehive',
  'spiderden',
  'warg',
  'warglet',
  'tentacle',
  'shadowtentacle',
  'dragonfly',
  'beequeen',
  'lunarthrall_plant',
  'canary',
])('the ice circle freezes a %s until it thaws or is struck, as the recorded one', async prefab => {
  if (prefab === 'lavae') {
    // The houndfire the struck one drops melts the other, which kills it unless that is the tick it thaws: where it lands is drawn.
    await compare(prefab, 'standard-freeze', ['subject'], ['unfreeze', 'death']);
    await compare(prefab, 'standard-freeze', ['struck', 'far']);
    return;
  }
  await compare(prefab, 'standard-freeze', ['subject', 'struck', 'far']);
});

/** standard-ignite of the same. */
it.each([
  'pigman',
  'spider',
  'hound',
  'carrat',
  'punchingbag',
  'bunnyman',
  'merm',
  'moonhound',
  'mutatedhound',
  'icehound',
  'lightninggoat',
  'deer',
  'grassgekko',
  'rabbit',
  'monkey',
  'slurtle',
  'snurtle',
  'mandrake_active',
  'slurtlehole',
  'friendlyfruitfly',
  'lordfruitfly',
  'bee',
  'beeguard',
  'leif',
  'leif_sparse',
  'beehive',
  'wasphive',
  'spiderden',
  'warg',
  'warglet',
  'beequeen',
  'chester',
  'hutch',
  'lunarthrall_plant',
])('the fire circle lights a %s, which burns out as the recorded one', async prefab => {
  // The fire takes about all of a carrat's or a rabbit's health: whether it dies of it turns on when the burns begin, as does
  // when the mandrake does.
  const isFrail = ['carrat', 'rabbit', 'mandrake_active'].includes(prefab);
  const { burnt, scene, valid } = await compare(
    prefab,
    'standard-ignite',
    ['subject', 'far'],
    isFrail ? ['onburnt', 'onextinguish', 'death'] : [],
  );

  // The circle's own burns, and those of the fire it lit. When each begins within its half second is drawn.
  const amounts = (values: number[]) => [...new Set(values.map(value => value.toFixed(6)))].sort();
  const lua = burns(scene, 'subject');
  // The recorded gekko ran from the tail it dropped, which burns beside the one that `hold` keeps.
  const ofTail = prefab === 'grassgekko' ? ['2.000000'] : [];
  expect(amounts(burnt).filter(amount => !ofTail.includes(amount))).toEqual(amounts(lua));
  if (!isFrail) {
    // The slurtles and their mound blow up, and the moonhound dies for want of a moonbase.
    expect(valid).toBe(scene.states.at(-1)!.entities.find(({ entity }) => entity === 'subject')!.valid);
    expect(Math.abs(burnt.length - lua.length)).toBeLessThanOrEqual(2);
  }
});

/** standard-set-on-fire of the same: the brain only panics while it burns, and lets it die after. */
it('a burning moonpig dies for want of a moonbase once the fire is out, as the recorded one', async () => {
  const { scene } = await compare('moonpig', 'standard-set-on-fire', ['subject', 'far']);
  expect(luaTold(scene, 'subject', ['onburnt', 'death']).map(([, event]) => event)).toEqual(['onburnt', 'death']);
});

/** The canary flaps its wings until the fire is out. The recorded one leaves each clip a tick late: how often it does is left out. */
it('a burning canary flaps until the fire is out, as the recorded one', async () => {
  const { scene, entered } = await compare('canary', 'standard-set-on-fire', ['subject']);
  const burning = (states: readonly (readonly [tick: number, state: string])[]) =>
    states
      .filter(([tick]) => tick >= 5 && tick <= 190)
      .map(([, state]) => state)
      .filter((state, i, all) => state !== all[i - 1]);
  expect(burning(entered.subject)).toEqual(burning(luaStates(scene, 'subject')));
  expect(burning(entered.subject)).toEqual(['distress_pre', 'distress', 'idle']);
});

/** fire-and-ice of tools/profile/deer-circle-scenes.mjs. */
it('ice puts out what the fire lit and shields it, and the fire thaws what the ice froze', async () => {
  await compare('deer_ice_circle', 'fire-and-ice', ['subject', 'chilled', 'both', 'far', 'ice', 'fire']);
});
