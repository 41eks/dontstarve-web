import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import { ComponentUpdates } from '../../componets/src/componentUpdates';
import type { CombatInst } from '../../componets/src/combat';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { PrefabEntityManager } from '../src/prefabInstance';
import { tentaclePrefabs, TENTACLE_ID, TentacleInstance } from '../src/tentacle';

interface ReplayStep {
  advance?: number;
  event?: string;
  data?: unknown;
  animationDone?: string;
  target?: string | false;
}
interface Operation {
  tick: number;
  target: string;
  kind: string;
  name: string;
  args?: unknown[];
}
interface Recording {
  scenario: {
    name: string;
    queries?: Record<string, Record<string, unknown>>;
    replay?: { startTick: number; steps: ReplayStep[] };
  };
  replay?: { operations: Operation[] };
}
interface Snapshot {
  recordings: Recording[];
}

/** The Lua replay of the checked-in tentacle snapshot, the reference this test replays through the TS port. */
const snapshot = JSON.parse(
  await readFile(new URL('../../../tools/lua-extractor/snapshots/tentacle.json', import.meta.url), 'utf8'),
) as Snapshot;

/** The tentacle spawns at the replay's start tick, so GetTime() and combat's cooldown start where the Lua clock did. */
function setup(startTick: number) {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  const scene = new THREE.Scene();
  const scheduler = new GameTimeScheduler();
  scheduler.advance(startTick * dt);
  const updates = new ComponentUpdates();
  const displays = new PrefabDisplayGroup(scene);
  const prefabs = new PrefabEntityManager<string, TentacleInstance>(displays, '/dst/data/anim', { scheduler });
  prefabs.register(tentaclePrefabs({ scheduler, spawnGroundItem: () => undefined, componentUpdates: updates }));
  const inst = prefabs.spawn(TENTACLE_ID, new THREE.Vector3());
  const dispose = () => {
    prefabs.dispose();
    displays.dispose();
    updates.dispose();
    scheduler.dispose();
  };
  return { inst, scheduler, updates, dispose };
}

/** The replay's `player` target: a valid combat target at one unit, as the Lua fixture's tagged entity. */
const target = (): CombatInst =>
  ({
    getPosition: () => new THREE.Vector3(1, 0, 0),
    getPhysicsRadius: () => 0.25,
    IsNear: (other: { getPosition(): THREE.Vector3 }, dist: number) =>
      other.getPosition().distanceTo(new THREE.Vector3(1, 0, 0)) < dist,
    hasTag: (tag: string) => ['_combat', '_health', 'character'].includes(tag),
    components: {
      health: { IsDead: () => false, DoDelta: () => undefined },
      combat: { CanBeAttacked: () => true, GetAttacked: () => true },
    },
  }) as unknown as CombatInst;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const dt = 1 / 30;

/**
 * Replays one recorded scenario through the real TS prefab and SGtentacle, and returns the Lua reference and the TS
 * result of each traced category: state transitions, Play/Push calls and DoAttack commits.
 */
function compare(recording: Recording) {
  // The Lua replay fixes math.random at .5 for the graph; the prefab constructor's own draws (the retarget period)
  // are not part of the replay operations.
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const replay = recording.replay!;
  const lua = replay.operations.filter(op => op.tick > 0);
  const luaTransitions = lua
    .filter(op => op.target === 'sg' && op.kind === 'transition')
    .map(op => [op.tick, op.name] as [number, string]);
  const luaPlays = lua
    .filter(op => op.target === 'AnimState' && ['PlayAnimation', 'PushAnimation'].includes(op.name))
    .map(
      op =>
        [op.tick, op.name === 'PlayAnimation' ? 'play' : 'push', String(op.args?.[0]), op.args?.[1] === true] as [
          number,
          string,
          string,
          boolean,
        ],
    );
  const luaAttacks = lua.filter(op => op.target === 'components.combat' && op.name === 'DoAttack').map(op => op.tick);

  const { inst, scheduler, updates, dispose } = setup(recording.scenario.replay!.startTick);
  let tick = 0;
  const transitions: [number, string][] = [];
  const plays: [number, string, string, boolean][] = [];
  const attacks: number[] = [];
  inst.sg!.onNewState(({ name }) => transitions.push([tick, name]));
  // Recorded, then played: the clip's end on the game clock is the stategraph's animover.
  const play = inst.AnimState.PlayAnimation.bind(inst.AnimState),
    push = inst.AnimState.PushAnimation.bind(inst.AnimState);
  vi.spyOn(inst.AnimState, 'PlayAnimation').mockImplementation((name: string, loop?: boolean) => {
    plays.push([tick, 'play', name, loop === true]);
    play(name, loop);
  });
  vi.spyOn(inst.AnimState, 'PushAnimation').mockImplementation((name: string, loop?: boolean) => {
    plays.push([tick, 'push', name, loop === true]);
    push(name, loop);
  });
  // The Lua fixture answers these component queries with the scenario's fixed values (the frozen replay's freezable).
  for (const [component, answers] of Object.entries(recording.scenario.queries ?? {})) {
    const owner = inst.components[component as keyof typeof inst.components] as unknown as Record<
      string,
      () => unknown
    >;
    for (const [method, value] of Object.entries(answers)) {
      vi.spyOn(owner, method).mockReturnValue(value);
    }
  }
  vi.spyOn(inst.components.combat, 'DoAttack').mockImplementation(() => {
    attacks.push(tick);
    return true;
  });
  for (const step of recording.scenario.replay!.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick += 1;
        scheduler.advance(dt);
        // update.lua: SGManager:Update after the world clock advanced.
        updates.update(dt);
      }
    } else if (step.event) {
      inst.PushEvent(step.event as never, step.data as never);
    } else if (step.animationDone) {
      inst.PushEvent(step.animationDone as never, undefined as never);
    } else if (step.target !== undefined) {
      inst.components.combat.SetTarget(step.target ? target() : undefined);
    }
  }
  dispose();
  return { luaTransitions, transitions, luaPlays, plays, luaAttacks, attacks };
}

/**
 * Replays every recorded tentacle scenario. The state and Play/Push sequences must match the Lua execution exactly,
 * including the loop flags, and the DoAttack commits must keep their spacing. Ticks differ by at most two: DST's
 * update-boundary checks fire a timeout on the update after its deadline (strict `<`) and process a queued event on
 * the next update, while the TS graph runs the scheduler task at its exact deadline, so the lag can accumulate over
 * chained timeouts.
 */
it('replays the Lua snapshot through the TypeScript stategraph', () => {
  const replays = snapshot.recordings.filter(recording => recording.replay);
  expect(replays.length).toBeGreaterThan(0);
  for (const recording of replays) {
    const { luaTransitions, transitions, luaPlays, plays, luaAttacks, attacks } = compare(recording);
    expect(
      transitions.map(([, name]) => name),
      recording.scenario.name,
    ).toEqual(luaTransitions.map(([, name]) => name));
    expect(
      plays.map(([, kind, name, loop]) => [kind, name, loop]),
      recording.scenario.name,
    ).toEqual(luaPlays.map(([, kind, name, loop]) => [kind, name, loop]));
    expect(attacks.length, recording.scenario.name).toBe(luaAttacks.length);
    const deltas = (ticks: readonly number[]) => ticks.slice(1).map((value, index) => value - ticks[index]);
    for (const [index, delta] of deltas(attacks).entries()) {
      // The timeline frame fires on the same exact deadline in both; only the update boundary shifts it by a tick.
      expect(Math.abs(delta - deltas(luaAttacks)[index]!), recording.scenario.name).toBeLessThanOrEqual(1);
    }
    for (const [index, [luaTick]] of luaTransitions.entries()) {
      const tsTick = transitions[index]![0];
      expect(luaTick - tsTick, `${recording.scenario.name} transition ${index}`).toBeGreaterThanOrEqual(0);
      expect(luaTick - tsTick, `${recording.scenario.name} transition ${index}`).toBeLessThanOrEqual(2);
    }
  }
});
