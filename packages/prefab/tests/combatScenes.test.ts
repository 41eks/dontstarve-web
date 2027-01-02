import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  burns,
  EVENTS,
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
  'moonpig',
  'moonhound',
  'mutatedhound',
  'spider_dropper',
  'spider_healer',
  'spider_hider',
  'spider_moon',
  'spider_spitter',
  'spider_water',
  'rocky',
  'knight_nightmare',
  'rook_nightmare',
  'bishop_nightmare',
  'deer_red',
  'deer_blue',
  'carrat',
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
  'slurtlehole',
  'houndmound',
  'lavae',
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
  'tentacle',
  'worm',
  'tentacle_pillar',
  'shadowtentacle',
  'dragonfly',
  'beequeen',
  'crawlinghorror',
  'terrorbeak',
  'crawlingnightmare',
  'ruinsnightmare',
  'shadow_leech',
  'shadowthrall_hands',
  'shadowthrall_horns',
  'chester',
  'hutch',
  'lunarthrall_plant',
  'canary',
])('a struck %s fights and dies as the recorded one', async prefab => {
  const scene = await recorded(prefab, 'standard-combat');
  // The recorded beefalo dropped its horn, a chance of 0.33, and the recorded deer no second meat, one of 0.5;
  // the pillar dropped its rocks alone, and the warg six of its loot.
  const lootRoll = (
    {
      beefalo: 0.1,
      deer: 0.9,
      tentacle_pillar: 0.9,
      warg: 0.6,
      dragonfly: 0.99,
      beequeen: 0.99,
      shadowthrall_hands: 0.99,
      shadowthrall_horns: 0.99,
    } as Record<string, number>
  )[prefab];
  // When they first look for a target is drawn: the lavae, without its mother, then goes home.
  const seed = ({ lavae: 1, lordfruitfly: 7 } as Record<string, number>)[prefab];
  const { told, valid } = await replay(scene, { lootRoll, seed });
  // Which random loot falls is only drawn as recorded for the beefalo.
  const comparable = (events: Told[]) =>
    firstTargets(events).map(event =>
      event[1] === 'loot_prefab_spawned' && prefab !== 'beefalo' ? event.slice(0, 2) : event,
    );
  const lua = luaTold(scene, 'subject');
  const isHoarder = ['dragonfly', 'beequeen', 'shadowthrall_hands', 'shadowthrall_horns'].includes(prefab);
  // Glommer's wings have no port. Whether a grass gekko is scared out of its tail turns on when its brain first looks, which
  // is drawn: what it drops alive is left out.
  const drawnLoot = (events: Told[], entity: string) => {
    const death = events.find(([, event]) => event === 'death')?.[0] ?? Infinity;
    return events.filter(([tick, event, item]) => {
      if (event !== 'loot_prefab_spawned') {
        return true;
      }
      return prefab === 'grassgekko'
        ? entity === 'subject' && tick >= death
        : !isHoarder && !String(item).startsWith('glommerwings');
    });
  };
  // The deer drops its gem on frame 23 of its death, which the recorder's float sum of dt reaches a tick later.
  const gem = told.subject.at(-1)!;
  if (prefab.startsWith('deer_') && gem[2] === lua.at(-1)![2]) {
    expect(lua.at(-1)![0] - gem[0]).toBeLessThanOrEqual(1);
    told.subject.splice(-1, 1, lua.at(-1)!);
  }
  // These drop theirs some frames into their death, which the recorder reaches a tick later as well. The roll leaves what is
  // sure to fall; the recorded one has all of that, and some of the rest.
  if (isHoarder) {
    const fallen = (events: Told[]) => events.filter(([, event]) => event === 'loot_prefab_spawned');
    const extra = fallen(lua).map(([, , item]) => item);
    for (const [tick, , item] of fallen(told.subject)) {
      // A blueprint and a sketch are told here by their shared prefab.
      const at = extra.findIndex(id => String(id).endsWith(String(item)));
      expect(at, String(item)).toBeGreaterThanOrEqual(0);
      extra.splice(at, 1);
      expect(fallen(lua)[0][0] - tick).toBeLessThanOrEqual(1);
    }
    expect(fallen(told.subject).length).toBeGreaterThan(5);
  }
  for (const entity of ['subject', 'near', 'far']) {
    expect(comparable(drawnLoot(told[entity], entity)), entity).toEqual(
      comparable(drawnLoot(luaTold(scene, entity), entity)),
    );
  }
  // `near` came to its aid: the recorded spider warrior's is still about to strike at the end.
  const end = scene.states.at(-1)!.tick;
  const ts = blows(told.attacker.filter(([tick]) => tick <= end));
  // These, slower to come, have not struck by then in either; a carrat never does, nor a goat without a charge.
  expect(ts.has('near')).toBe(
    ![
      'knight',
      'knight_nightmare',
      'deer',
      'glommer',
      'grassgekko',
      'rabbit',
      'fruitdragon',
      'monkey',
      'slurtle',
      'snurtle',
      'mandrake_active',
      'slurtlehole',
      'houndmound',
      'lavae',
      'friendlyfruitfly',
      'leif',
      'leif_sparse',
      'beehive',
      'wasphive',
      'spiderden',
      'tentacle',
      'tentacle_pillar',
      'shadowtentacle',
      'shadow_leech',
      'chester',
      'hutch',
      'lunarthrall_plant',
      'canary',
      'spider_healer',
      'spider_spitter',
      'carrat',
      'lightninggoat',
    ].includes(prefab),
  );
  for (const [by, damage] of blows(luaTold(scene, 'attacker'))) {
    expect(ts.get(by) ?? damage, by).toBe(damage);
  }
  // What the death does to the attacker: an icehound's freezes it.
  const frozen = (events: Told[]) => events.filter(([, event]) => event === 'freeze');
  expect(frozen(told.attacker)).toEqual(frozen(luaTold(scene, 'attacker')));
  // The dragonfly and the bee queen fade 5 s into their death, after the end; the shadow creatures wait for their sounds.
  // The pillar's SwapToHole (Lua 174-224) has no port: the recorded one gives way to its hole, this one stays retracted.
  expect(valid).toBe(['dragonfly', 'beequeen', 'tentacle_pillar', 'crawlinghorror', 'terrorbeak'].includes(prefab));
});

/** What a plant sent out at the player next to it, struck dead or set on fire; the plant rests and sends another. */
it.each(['vine-combat', 'vine-ignite'])('a vine of the lunar thrall plant goes through %s as recorded', async name => {
  const scene = await recorded('lunarthrall_plant_vine_end', name);
  const wanted = [...new Set([...EVENTS, 'onignite', 'onburnt', 'onextinguish', 'death'])];
  // On which side of the plant it comes up is drawn, near the player in both. So is how much longer than 5 s the plant rests
  // once the blow of step 4 has killed it, 0.43 s there.
  const draw = (value: number) => vi.spyOn(Math, 'random').mockReturnValue(value);
  const { told } = await replay(scene, {
    events: wanted,
    onStep: index => void draw(name === 'vine-combat' && index === 3 ? 0.43 : 0.1),
  });
  const end = scene.states.at(-1)!.tick;
  for (const entity of ['lunarthrall_plant_vine_end#1', 'subject', 'attacker']) {
    const lua = luaTold(scene, entity, wanted);
    const ts = told[entity].filter(([tick]) => tick <= end);
    // The recorded vine leaves each clip a tick after its last frame, and goes through two from one blow to the next.
    const late = (at: number) =>
      entity === 'attacker' && lua[at] !== undefined && Math.abs(lua[at][0] - ts[at][0]) <= 2 * (at + 1);
    expect(
      ts.map((event, at) => (late(at) ? [lua[at][0], ...event.slice(1)] : event)),
      entity,
    ).toEqual(lua);
  }
});

/** firestaff-burns of tools/profile/nightmare-clockwork-profile.mjs. */
it.each(['knight_nightmare', 'rook_nightmare', 'bishop_nightmare', 'knight', 'rook', 'bishop'])(
  'a %s lit by a fire staff burns out as the recorded one, and lights no other',
  async prefab => {
    const scene = await recorded(prefab, 'firestaff-burns');
    const { told, valid, health, burnt } = await replay(scene);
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

/** What a player is told by a scene's steps, and what its followers do for it, without the ticks drawn at random. */
const events = (told: Told[], ...names: string[]) => told.filter(([, event]) => names.includes(event));
const untimed = (told: Told[]) => told.map(([, ...rest]) => rest);

/** standard-hired-combat of tools/profile/standard-scenes.mjs, on each ported prefab that a gift wins over. */
it.each(['pigman', 'bunnyman', 'spider', 'merm', 'rocky'])(
  'a hired %s fights for its leader, and leaves when struck by them',
  async prefab => {
    const scene = await recorded(prefab, 'standard-hired-combat');
    // Drawn all alike, the steps of its wander lead `near` off in a line: it is put back before its call for help.
    const { position = [0, 0, 0] } = scene.entities.find(({ id }) => id === 'near')!;
    const steps = scene.steps.flatMap(step => ('hit' in step ? [{ moveTo: ['near', ...position] }, step] : [step]));
    const { told } = await replay({ ...scene, steps });
    const joins = ['startfollowing', 'stopfollowing', 'newcombattarget'];
    for (const entity of ['subject', 'near']) {
      expect(firstTargets(events(told[entity], ...joins)), entity).toEqual(
        firstTargets(events(luaTold(scene, entity), ...joins)),
      );
    }
    expect(events(told.leader, 'makefriend')).toEqual(events(luaTold(scene, 'leader'), 'makefriend'));
    for (const entity of ['foe', 'prey']) {
      expect(events(told[entity], 'death'), entity).toHaveLength(1);
      // Which of two bunnymen strikes it, or strikes last, is a matter of ticks; none strikes harder or softer.
      const lua = [...blows(luaTold(scene, entity)).values()];
      for (const damage of blows(told[entity]).values()) {
        expect(lua, entity).toContain(damage);
      }
    }
  },
);

/** standard-hired-work of tools/profile/standard-scenes.mjs. */
it('a hired pigman chops on once its leader has, and leaves the tree to follow them away', async () => {
  const scene = await recorded('pigman', 'standard-hired-work');
  const { told, x } = await replay(scene);
  for (const tree of ['tree', 'next']) {
    expect(untimed(events(told[tree], 'worked', 'workfinished')), tree).toEqual(
      untimed(events(luaTold(scene, tree), 'worked', 'workfinished')),
    );
  }
  expect(events(told.last, 'worked').length).toBeGreaterThan(0);
  expect(events(told.last, 'workfinished')).toEqual([]);
  expect(x).toBeLessThan(0);
});
