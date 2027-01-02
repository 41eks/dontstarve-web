import { readFile } from 'node:fs/promises';
import { scheduler } from '@dontstarve-web/signals';
import type { Vector3 } from 'three';
import { vi } from 'vitest';
import { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { TheSim } from '../../packages/prefab/src/TheSim';
import { StateGraphInstance } from '../../packages/stategraphs/src/stategraph';

// What the tests that run a recorded scene of several entities (the `scenes` of tools/profile/snapshots) compare it with.

export interface SceneOperation {
  tick: number;
  entity?: string;
  kind: string;
  name: string;
  args?: unknown[];
  data?: unknown;
  value?: unknown;
}
export interface RecordedScene {
  name: string;
  steps: Record<string, unknown>[];
  operations: SceneOperation[];
  /** After each step, what the scene's `fields` ask of each entity while it is valid. */
  states?: { tick: number; entities: { entity: string; fields?: Record<string, unknown> }[] }[];
}
export async function recordedScene(profile: string, name: string): Promise<RecordedScene> {
  const file = new URL(`../../tools/profile/snapshots/${profile}.json`, import.meta.url);
  const { scenes } = JSON.parse(await readFile(file, 'utf8')) as { scenes: RecordedScene[] };
  const scene = scenes.find(candidate => candidate.name === name);
  if (!scene) {
    throw new Error(`No scene ${profile}/${name}`);
  }
  return scene;
}

/** A call both sides tell of: its recorded name, and the method of the port with what it belongs to on an entity. */
export type Watched = readonly [
  name: string,
  type: { prototype: object },
  method: string,
  owns: (inst: PrefabInstance) => unknown,
];
export type Line = [line: string, tick: number];
const line = (entity: string, name: string, args: unknown[] = []) =>
  [
    entity,
    name,
    ...args
      .filter(arg => typeof arg === 'string' || typeof arg === 'boolean' || arg instanceof PrefabInstance)
      .map(arg => (arg instanceof PrefabInstance ? arg.entityId : arg)),
  ].join(' ');

/** The recorded spawns, states and watched calls of the entities and ticks that `keeps` wants. */
export const sceneLines = (
  { operations }: RecordedScene,
  watched: readonly Watched[],
  keeps: (entity: string, tick: number) => boolean,
): Line[] =>
  operations
    .filter(
      ({ entity, kind, name, tick }) =>
        entity &&
        keeps(entity, tick) &&
        (kind === 'state' || name === 'SpawnPrefab' || watched.some(([watch]) => watch === name)),
    )
    .map(({ entity, kind, name, args, tick }) => [
      kind === 'state'
        ? line(entity!, 'state', [name])
        : line(
            entity!,
            name,
            args?.map(arg => (arg as { entity?: string } | null)?.entity ?? arg),
          ),
      tick,
    ]);

/**
 * The same of the port, from now on, once the test has its SpawnPrefab mock. What a constructor does is in neither: its
 * entity has no name yet.
 */
export function traceScene(watched: readonly Watched[], named: [string, PrefabInstance][]) {
  const lines: Line[] = [];
  const names = new Map(named.map(([name, inst]) => [inst, name]));
  const counts = new Map<string, number>();
  /** Which way each entity was turned when it entered its first state. */
  const turned = new Map<PrefabInstance, number>();
  const clock = { tick: 0 };
  const tell = (inst: PrefabInstance | undefined, name: string, args: unknown[] = []) => {
    const entity = inst && names.get(inst);
    if (entity) {
      if (name === 'state' && !turned.has(inst)) {
        turned.set(inst, inst.rotation);
      }
      lines.push([
        line(
          entity,
          name,
          args.map(arg => (arg instanceof PrefabInstance ? names.get(arg) : arg)),
        ),
        clock.tick,
      ]);
    }
  };
  const states: Watched = ['state', StateGraphInstance, 'goToState', inst => inst.sg];
  for (const [name, type, method, owns] of [...watched, states]) {
    const original = Reflect.get(type.prototype, method) as (...args: unknown[]) => unknown;
    vi.spyOn(type.prototype as Record<string, () => unknown>, method).mockImplementation(function (
      this: unknown,
      ...args: unknown[]
    ) {
      tell(
        [...names.keys()].find(inst => owns(inst) === this),
        name,
        // A state's own data is no part of the line.
        name === 'state' ? args.slice(0, 1) : args,
      );
      return original.apply(this, args);
    } as never);
  }
  const spawner = vi.mocked(TheSim.SpawnPrefab);
  const spawn = spawner.getMockImplementation()!;
  spawner.mockImplementation(((prefab: string, at: Vector3, skin?: string) => {
    const inst = spawn(prefab, at, skin) as PrefabInstance | undefined;
    if (inst) {
      const count = (counts.get(prefab) ?? 0) + 1;
      counts.set(prefab, count);
      names.set(inst, `${prefab}#${count}`);
      tell(inst, 'SpawnPrefab');
    }
    return inst;
  }) as never);
  return {
    lines,
    turned,
    advance(ticks: number) {
      for (let i = 0; i < ticks; i++) {
        clock.tick += 1;
        scheduler.advance(1 / 30);
      }
    },
    spawned: (name: string) => [...names].find(([, id]) => id === name)?.[0],
  };
}
