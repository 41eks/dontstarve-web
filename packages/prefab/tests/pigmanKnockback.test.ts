import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import { Scene, Vector3 } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { pigmanPrefabs, type PigmanInstance } from '../src/pigman';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import { Update } from '../src/update';

interface Operation {
  tick: number;
  entity?: string;
  kind: string;
  name: string;
  args?: unknown[];
}
/** The original pigmen beside a pumpkin_bomb that goes off (tools/profile/pumpkin-bomb-scenes.mjs). */
const scene = (
  JSON.parse(
    await readFile(new URL('../../../tools/profile/snapshots/pumpkin_bomb.json', import.meta.url), 'utf8'),
  ) as {
    scenes: {
      name: string;
      operations: Operation[];
      states: { tick: number; entities: { entity: string; x: number; rotation: number }[] }[];
    }[];
  }
).scenes.find(({ name }) => name === 'bomb-knockback')!;

const dt = 1 / 30;
let sources: ReturnType<typeof bindTestWorld>;
let prefabs: PrefabEntityManager<string, PrefabInstance>;
let displays: PrefabDisplayGroup;
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  // No pigman draws a pig token (PIG_TOKEN_CHANCE), which this test does not register.
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  sources = bindTestWorld();
  displays = new PrefabDisplayGroup(new Scene());
  prefabs = new PrefabEntityManager(displays, '/dst/data/anim', { physics: new World() });
  prefabs.register(pigmanPrefabs({ isInLight: () => true }));
});
afterEach(() => {
  prefabs.dispose();
  displays.dispose();
  sources.unbind();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A pigman `x` DST units from the bomb at the origin, turned to `rotation`, without its brain. */
function pigman(x: number, rotation: number) {
  const pig = prefabs.spawn('pigman', new Vector3(dstUnitsToWorld(x), 0, 0)) as PigmanInstance;
  pig.SetBrain(undefined);
  pig.setRotation(rotation);
  return pig;
}
const knocker = { getPosition: () => new Vector3(), isValid: () => true } as unknown as PrefabInstance;
const knockback = { knocker, radius: 3.5, strengthmult: 1, forcelanded: false };

it.each([
  ['facing', 2, 180],
  ['turned', -1, 150],
] as const)('knocks the %s pigman away at the recorded speed, screaming', (entity, x, rotation) => {
  const pig = pigman(x, rotation);
  let tick = 0;
  const calls: [tick: number, name: string, value?: unknown][] = [];
  const record =
    (name: string) =>
    (value?: unknown): void => {
      calls.push([tick, name, value]);
    };
  const drive = pig.physics.SetMotorVelOverride.bind(pig.physics);
  vi.spyOn(pig.physics, 'SetMotorVelOverride').mockImplementation((...args) => {
    record('speed')(args[0]);
    drive(...args);
  });
  vi.spyOn(pig.SoundEmitter, 'PlaySound').mockImplementation(record('sound') as never);
  pig.components.combat.GetAttacked(undefined, 50);
  pig.PushEvent('knockback', knockback);
  pig.sg.handleEvents();
  expect(pig.sg.stateName).toBe('knockback');
  expect(pig.AnimState.IsCurrentAnimation('smacked')).toBe(true);
  const states = scene.states.at(-2)!.entities.find(state => state.entity === entity)!;
  expect(Math.abs(pig.transform.rotation)).toBeCloseTo(Math.abs(states.rotation), 6);

  let idle: number | undefined;
  while (idle === undefined && tick < 60) {
    tick += 1;
    scheduler.advance(dt);
    Update(dt);
    if (pig.sg.stateName !== 'knockback') {
      idle = tick;
    }
  }
  const lua = scene.operations.filter(operation => operation.entity === entity);
  const speeds = calls.filter(([, name]) => name === 'speed').map(([, , value]) => (value as number) / WORLD_SCALE);
  const recorded = lua.filter(({ name }) => name === 'Physics:SetMotorVelOverride').map(({ args }) => args![0]);
  expect(speeds).toEqual(recorded.map(speed => expect.closeTo(speed as number, 6)));
  const scream = lua.find(({ args }) => args?.[0] === 'dontstarve/pig/scream')!.tick;
  expect(calls.filter(([, , value]) => value === 'dontstarve/pig/scream').map(([at]) => at)).toEqual([scream]);
  // The graph may leave a state one tick before the Lua, which steps it from the next update on.
  const recordedIdle = lua.find(({ kind, name }) => kind === 'state' && name === 'idle')!.tick;
  expect(recordedIdle - idle!).toBeGreaterThanOrEqual(0);
  expect(recordedIdle - idle!).toBeLessThanOrEqual(1);
  expect(pig.sg.stateName).toBe('idle');
  expect(pig.physics.hasMotorVelOverride).toBe(false);
});

it('is not knocked back once dead, and reacts to the next hit at once after a knockback', () => {
  const pig = pigman(2, 180);
  pig.components.combat.GetAttacked(undefined, 1);
  pig.sg.handleEvents();
  expect(pig.sg.stateName).toBe('hit');
  expect(pig).toHaveProperty('_last_hitreact_time', expect.any(Number));
  pig.PushEvent('knockback', knockback);
  expect(pig).toHaveProperty('_last_hitreact_time', undefined);

  const dead = pigman(-1, 0);
  dead.components.health.Kill();
  dead.PushEvent('knockback', knockback);
  dead.sg.handleEvents();
  expect(dead.sg.stateName).toBe('death');
});
