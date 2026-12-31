import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  EVENTS,
  luaTold,
  recorded,
  replay,
  stubSceneAssets,
  type RecordedScene,
  type Told,
} from '../../../tests/fixtures/combatSceneReplay';

/** The scenes of tools/profile/gem-deer-scenes.mjs. klaus-dead is not among them: klaus.lua is not ported. */
beforeEach(stubSceneAssets);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type Entered = readonly (readonly [tick: number, state: string])[];
type Run = Awaited<ReturnType<typeof replay>>;
const events = [...EVENTS, 'droppedtarget', 'unshackle', 'gotcommander'];
const GEMS = [
  ['deer_red', 'fire', 'redgem', 'onignite'],
  ['deer_blue', 'ice', 'bluegem', 'freeze'],
] as const;

const luaStates = ({ operations }: RecordedScene, entity: string): Entered =>
  operations.filter(op => op.entity === entity && op.kind === 'state').map(({ tick, name }) => [tick, name] as const);
/** What is spawned but the bursts, whose number is drawn. */
const luaSpawned = ({ operations }: RecordedScene) =>
  operations
    .filter(op => op.name === 'SpawnPrefab')
    .map(({ tick, entity }) => [tick, entity.split('#')[0]] as const)
    .filter(([, prefab]) => !prefab.endsWith('_burst'));
const spawnedBy = ({ spawned }: Run) => spawned.filter(([, prefab]) => !prefab.endsWith('_burst'));

/** The first cast, from its magic_pre to the idle after it: its states and all it spawns, by the ticks since it began. */
function cast(states: Entered, spawned: readonly (readonly [number, string])[]) {
  const from = states.findIndex(([, state]) => state === 'magic_pre');
  const [begun] = states[from];
  const to = states.findIndex(([, state], i) => i > from && state === 'idle');
  const [ended] = states[to];
  const since = (list: readonly (readonly [number, string])[]) =>
    list.filter(([tick]) => tick >= begun && tick <= ended).map(([tick, name]) => [tick - begun, name] as const);
  // What comes on the same tick comes in no set order.
  const sorted = (list: ReturnType<typeof since>) =>
    list.sort(([tick, name], [other, second]) => tick - other || name.localeCompare(second));
  return { begun, states: since(states), spawned: sorted(since(spawned)) };
}

/** The same in the same order; the blue deer's three loops each end a tick apart (deer.test.ts), and a sum of them. */
function expectNear(actual: Entered, expected: Entered) {
  expect(actual.map(([, name]) => name)).toEqual(expected.map(([, name]) => name));
  actual.forEach(([tick, name], i) =>
    expect(Math.abs(tick - expected[i][0]), `${name} at ${tick}, Lua ${expected[i][0]}`).toBeLessThanOrEqual(5),
  );
}

const named = (told: Told[], ...names: string[]) => told.filter(([, event]) => names.includes(event));
const untimed = (told: Told[]) => told.map(([, ...rest]) => rest);

/** Its chains break: the gem, a deer in its place, and the fx. */
function expectUnshackled(run: Run, gem: string) {
  expect(run.valid).toBe(false);
  expect(run.entered.subject.at(-1)![1]).toBe('unshackle');
  expect(
    run.spawned
      .slice(-3)
      .map(([, prefab]) => prefab)
      .sort(),
  ).toEqual([gem, 'deer', 'deer_unshackle_fx'].sort());
  expect(new Set(run.spawned.slice(-3).map(([tick]) => tick)).size).toBe(1);
}

it.each(GEMS)(
  '%s without a keeper casts at who strikes it, and breaks its chains once they are gone',
  async (prefab, magic, gem, does) => {
    const scene = await recorded(prefab, 'lone-cast');
    const run = await replay(scene, { events });
    const [ts, lua] = [cast(run.entered.subject, spawnedBy(run)), cast(luaStates(scene, 'subject'), luaSpawned(scene))];
    expectNear(ts.states, lua.states);
    expectNear(ts.spawned, lua.spawned);
    expect(ts.spawned.map(([, name]) => name)).toContain(`deer_${magic}_circle`);
    // The first cast waits for deercast_cd, 4 s of the fight.
    expect(Math.min(ts.begun, lua.begun)).toBeGreaterThanOrEqual(5 + 120);
    // What the circle does to the player, and to none who stands clear of it.
    for (const entity of ['player', 'far']) {
      const effect = (told: Told[]) => new Set(untimed(named(told, does)).map(([event]) => event));
      expect(effect(run.told[entity]), entity).toEqual(effect(luaTold(scene, entity, events)));
    }
    const blows = (told: Told[]) =>
      new Set(untimed(named(told, 'attacked')).map(([, by, damage]) => `${by} ${damage}`));
    expect(blows(run.told.player)).toEqual(blows(luaTold(scene, 'player', events)));
    expect(untimed(named(run.told.subject, 'droppedtarget')).at(-1)).toEqual(['droppedtarget', 'player']);
    expect(run.health).toBe(scene.states.at(-1)!.entities.find(({ entity }) => entity === 'subject')!.health);
    expectUnshackled(run, gem);
  },
);

it.each(GEMS)(
  '%s casts at all in range on command, and breaks its chains without its keeper',
  async (prefab, _magic, gem, does) => {
    const scene = await recorded(prefab, 'commanded');
    const run = await replay(scene, { events });
    const [ts, lua] = [cast(run.entered.subject, spawnedBy(run)), cast(luaStates(scene, 'subject'), luaSpawned(scene))];
    expect(ts.begun).toBe(lua.begun);
    expectNear(ts.states, lua.states);
    expectNear(ts.spawned, lua.spawned);
    // `beside` stands in the first's circle, and `far` out of range.
    for (const entity of ['player', 'beside', 'apart', 'far']) {
      const told = (list: Told[]) => named(list, does).map(([tick, event]) => [tick, event] as const);
      expectNear(told(run.told[entity]), told(luaTold(scene, entity, events)));
    }
    expect(named(run.told.subject, 'gotcommander')).toEqual(named(luaTold(scene, 'subject', events), 'gotcommander'));
    expect(run.health).toBe(1500);
    expectUnshackled(run, gem);
  },
);

it.each(GEMS)("%s runs out of the other gem's circle, and walks out of its own", async prefab => {
  const scene = await recorded(prefab, 'avoids-magic');
  const run = await replay(scene, { events });
  const moved = scene.steps.findIndex(step => 'moveTo' in step);
  expect(moved).toBeGreaterThan(0);
  for (const entity of ['subject', 'own']) {
    const gaits = (states: Entered) =>
      new Set(states.map(([, state]) => state).filter(state => state === 'run' || state === 'walk_start'));
    expect([entity, gaits(run.entered[entity]).has('run')]).toEqual([
      entity,
      gaits(luaStates(scene, entity)).has('run'),
    ]);
  }
  expect(run.entered.own.map(([, state]) => state)).toContain('walk');
  expect(run.at.subject.distanceTo(run.at.circle)).toBeGreaterThan(1);
});

/** standard-set-on-fire of tools/profile/standard-scenes.mjs; the red deer has no burnable. */
it('a burning deer_blue runs until its chains break, and each breaks its own', async () => {
  const scene = await recorded('deer_blue', 'standard-set-on-fire');
  const run = await replay(scene, { events, seed: 3 });
  const fire = (told: Told[]) => untimed(named(told, 'onignite', 'onburnt', 'onextinguish', 'unshackle'));
  const distinct = (told: Told[]) => [...new Map(fire(told).map(event => [String(event), event])).values()];
  const gaits = (states: Entered) => states.map(([, state]) => state).filter((state, i, all) => state !== all[i - 1]);
  for (const entity of ['subject', 'near', 'far']) {
    expect(distinct(run.told[entity]), entity).toEqual(distinct(luaTold(scene, entity, events)));
    expect(gaits(run.entered[entity]).at(-1), entity).toBe(gaits(luaStates(scene, entity)).at(-1));
  }
  // Whether `near` runs from the fire it is hurt by before its chains break is drawn.
  expect(gaits(run.entered.subject)).toContain('run');
  expect(gaits(luaStates(scene, 'subject'))).toContain('run');
  expect(run.valid).toBe(false);
  expect(run.spawned.filter(([, prefab]) => prefab === 'bluegem')).toHaveLength(3);
  expect(run.health).toBeLessThan(1500);
});
