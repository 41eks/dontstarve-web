import { vi } from 'vitest';
import { TheWorld } from '../../packages/prefab/src/TheWorld';
import { TurfMap } from '../../packages/prefab/src/turfMap';

type MapRules = {
  -readonly [K in keyof TurfMap as TurfMap[K] extends (...args: never[]) => unknown ? K : never]?: TurfMap[K];
};

/** Binds a map of plain land as TheWorld.Map for the current test, with `rules` in place of the methods they name. */
export function worldMap(rules: MapRules = {}): TurfMap {
  const map = new TurfMap(8192);
  for (const [name, rule] of Object.entries(rules)) {
    vi.spyOn(map as unknown as Record<string, () => unknown>, name).mockImplementation(rule as never);
  }
  TheWorld.BindMap(map);
  return map;
}
