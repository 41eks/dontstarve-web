import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  luaTold,
  recorded,
  replay,
  stubSceneAssets,
  type Fighter,
  type Operation,
  type RecordedScene,
  type Told,
} from '../../../tests/fixtures/combatSceneReplay';
import type { LightningGoatInstance } from '../src/lightninggoat';
import { TheWorld } from '../src/TheWorld';

beforeEach(stubSceneAssets);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** What a goat is told and does of the fight. */
const EVENTS = ['attacked', 'newcombattarget', 'droppedtarget', 'losttarget', 'giveuptarget'];
/** The states that are the charge's and the fight's; when it walks, bleats or sleeps is drawn. */
const STATES = ['shocked', 'hit', 'attack', 'discharge'];

interface GoatState {
  entity: string;
  health: number;
  target?: string;
  fields?: { charged?: boolean; chargeleft?: number; 'Light.IsEnabled': boolean };
}
const goats = (scene: RecordedScene) => scene.entities.filter(({ prefab }) => prefab === 'lightninggoat');
const goatStates = (scene: RecordedScene, index: number) =>
  scene.states[index].entities.filter(({ entity }) =>
    goats(scene).some(({ id }) => id === entity),
  ) as unknown as GoatState[];
/** A goat's fields as the recording names them. */
const fieldsOf = (inst: Fighter | undefined) => {
  const goat = inst as unknown as LightningGoatInstance;
  return { charged: goat.charged, chargeleft: goat.chargeleft, lit: goat.light.peek() !== undefined };
};
const luaFields = ({ fields }: GoatState) => ({
  charged: fields!.charged ?? false,
  chargeleft: fields!.chargeleft,
  lit: fields!['Light.IsEnabled'],
});

/** Plays the scene, holding the goats' charge to the recorded one after each step. */
async function play(name: string) {
  const scene = await recorded('lightninggoat', name);
  const result = await replay(scene, {
    events: EVENTS,
    onStep(index, insts) {
      for (const state of goatStates(scene, index)) {
        expect(fieldsOf(insts.get(state.entity)), `${state.entity} after step ${index}`).toEqual(luaFields(state));
      }
    },
  });
  return { ...result, scene, until: scene.states.at(-1)!.tick };
}

/** The same in the same order, each within `slack` ticks: the brain's 0.25 s rounds and how far they walked move them. */
function expectNear<T extends readonly [tick: number, ...unknown[]]>(
  ts: T[],
  lua: T[],
  slack: number,
  until: number,
  of: string,
) {
  // What falls within `slack` of the end may be on one side only.
  const length = Math.max(
    ts.filter(([tick]) => tick <= until - slack).length,
    lua.filter(([tick]) => tick <= until - slack).length,
  );
  const shown = (rows: T[]) => rows.slice(0, length).map(([, ...rest]) => rest);
  expect(shown(ts), of).toEqual(shown(lua));
  ts.slice(0, length).forEach(([tick, what], i) =>
    expect(Math.abs(tick - lua[i][0]), `${of}: ${what} at ${tick}, Lua ${lua[i][0]}`).toBeLessThanOrEqual(slack),
  );
}

const closely = (told: Told[]) =>
  told.map(
    ([tick, event, by, damage]) => [tick, event, by, typeof damage === 'number' ? +damage.toFixed(4) : damage] as const,
  );

it.each([
  // A blow of the morning star charges it, another only angers it.
  { name: 'goat-struck', slack: 8 },
  // Charged, it gives each blow back: more to the wet, nothing to the insulated.
  { name: 'goat-retaliates', slack: 0 },
  // Only the charged within 20 join.
  { name: 'goat-herd', slack: 12 },
  // Charged it goes for players before walls; uncharged it has no target.
  { name: 'goat-hunts', slack: 12 },
])('plays the recorded $name', async ({ name, slack }) => {
  const { told, entered, scene, until } = await play(name);
  const states = (operations: Operation[], id: string) =>
    operations
      .filter(({ entity, kind, name }) => entity === id && kind === 'state' && STATES.includes(name))
      .map(({ tick, name }) => [tick, name] as const);
  for (const { id, prefab } of scene.entities) {
    if (prefab !== undefined && prefab !== 'lightninggoat') {
      continue;
    }
    expectNear(closely(told[id]), closely(luaTold(scene, id, EVENTS)), slack, until, id);
    if (prefab) {
      const fought = entered[id].filter(([, state]) => STATES.includes(state));
      expectNear(fought, states(scene.operations, id), slack, until, `${id}'s states`);
    }
  }
});

it('loses its charge as the recorded ones do, a day at a time for each strike, and saves it until then', async () => {
  const { scene, entered, saves } = await play('goat-discharges');
  const lua = scene.operations.filter(({ kind }) => kind === 'save') as unknown as { value: object }[];
  expect(saves.map(({ lightninggoat }) => lightninggoat)).toEqual(
    lua.map(({ value }) =>
      'charged' in value ? expect.objectContaining({ charged: true, chargeleft: 3 }) : undefined,
    ),
  );
  for (const { id } of goats(scene)) {
    const ticks = (rows: (readonly [number, string])[]) => rows.filter(([, state]) => state === 'discharge');
    expect(ticks(entered[id]), id).toEqual(
      ticks(scene.operations.filter(op => op.entity === id && op.kind === 'state').map(op => [op.tick, op.name])),
    );
  }
});

it('calls the lightning on itself where a hunt ends', async () => {
  const scene = await recorded('lightninggoat', 'goat-hunted');
  const struck: number[][] = [];
  const PushEvent = vi.spyOn(TheWorld, 'PushEvent');
  await replay(scene);
  PushEvent.mock.calls
    .filter(([event]) => event === 'ms_sendlightningstrike')
    .forEach(([, at]) => struck.push((at as unknown as { toArray(): number[] }).toArray()));
  expect(struck).toEqual(
    scene.operations
      .filter(({ name }) => name === 'ms_sendlightningstrike')
      .map(({ args }) => Object.values(args![0] as Record<string, number>)),
  );
  expect(struck).toHaveLength(1);
});
