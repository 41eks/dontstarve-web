import { Vector3 } from 'three';
import { expect } from 'vitest';
import { WORLD_SCALE } from '../../packages/animation/src/units';
import type { PrefabInstance } from '../../packages/prefab/src/prefabInstance';

// What the tests that replay a Lua recording (tools/profile/snapshots) compare it with: recorded operations and values,
// and the port's values in the same form.

export interface Operation {
  kind: string;
  entity?: number;
  target?: string;
  name: string;
  tick: number;
  args: unknown[];
  returns?: unknown[];
  function?: { file: string; name?: string; startLine: number };
}
export interface DeclaredFunction {
  file: string;
  name: string;
  startLine: number;
}
export interface FunctionCall {
  name: string;
  args: unknown[];
  returns: unknown;
  /** The transitions and clips before the call. */
  states: number;
  animations: number;
  tick: number;
  brain: boolean;
}
export const isBrain = ({ function: fn }: Operation) => fn!.file.startsWith('brains/');
export const trimmed = (values: unknown[]) => values.slice(0, values.findLastIndex(value => value !== null) + 1);
const rounded = (value: number) => Number(value.toFixed(4));

/** A recorded value: entities by id, positions in DST units, nil and false alike, other objects only by being there. */
export function luaValue(value: unknown): unknown {
  if (value === undefined || value === false) {
    return null;
  }
  if (typeof value === 'number') {
    return rounded(value);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(luaValue);
  }
  const { kind, id, x, y, z } = value as Record<string, unknown>;
  switch (kind) {
    case 'nil':
      return null;
    case 'reference':
      return 'inst';
    case 'entity':
      return id;
    case 'Vector3':
      return [x, y, z].map(luaValue);
    case undefined:
      // SGManager adds the current state's name to an event's data.
      return plainTable(value, luaValue, 'state');
    default:
      return 'object';
  }
}
function plainTable(value: object, map: (value: unknown) => unknown, without?: string): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== without)
      .map(([key, field]) => [key, map(field)] as const)
      .filter(([, field]) => field !== null),
  );
}
/** The same of a value of the port. */
export function plainValue(
  value: unknown,
  inst: PrefabInstance,
  idOf: (value: unknown) => string | undefined,
  origin: Vector3,
): unknown {
  const plain = (inner: unknown) => plainValue(inner, inst, idOf, origin);
  if (typeof value !== 'object' || value === null) {
    return luaValue(value);
  }
  if (value === inst) {
    return 'inst';
  }
  if (value instanceof Vector3) {
    return value
      .clone()
      .sub(origin)
      .divideScalar(WORLD_SCALE)
      .toArray()
      .map(at => luaValue(at));
  }
  if (Array.isArray(value)) {
    return value.map(plain);
  }
  return idOf(value) ?? (Object.getPrototypeOf(value) === Object.prototype ? plainTable(value, plain) : 'object');
}

export type Visit = [path: string, status: string, tick: number];

/**
 * The same values in the same order, each within two ticks of Lua's: a state entered a tick apart and its own frame a
 * tick apart add up.
 */
export function expectNear(actual: readonly [unknown, number][], expected: readonly [unknown, number][], within = 2) {
  expect(actual.map(([value]) => value)).toEqual(expected.map(([value]) => value));
  actual.forEach(([value, at], i) =>
    expect(
      Math.abs(at - expected[i][1]),
      `${JSON.stringify(value)} at ${at}, Lua ${expected[i][1]}`,
    ).toBeLessThanOrEqual(within),
  );
}

/**
 * Each node's results in order, without the repeats of a node that goes on giving the same one. READY is no result: a
 * priority node that is visited before its period is due has chosen no child, which depends on the tick it starts on.
 */
export function results(visits: readonly Visit[], last: number): Record<string, string[]> {
  const nodes: Record<string, string[]> = {};
  for (const [path, status, tick] of visits) {
    if (tick <= last && status !== 'READY' && nodes[path]?.at(-1) !== status) {
      (nodes[path] ??= []).push(status);
    }
  }
  return nodes;
}
