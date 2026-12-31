import type { PrefabDisplayGroup } from '@dontstarve-web/display';
import type { TileStateQuery } from '@dontstarve-web/signals';
import type { World } from 'cannon-es';
import {
  PrefabEntityManager,
  type PrefabInstance,
  type PrefabEntityDefinition,
} from '../../packages/prefab/src/prefabInstance';

import { burnFxPrefabs } from '../../packages/prefab/src/burnFx';

const displayGroups = new WeakMap<object, PrefabDisplayGroup>();

/** Tests advance their world's injected display owner directly. */
export function prefabDisplays(manager: object): PrefabDisplayGroup {
  const displays = displayGroups.get(manager);
  if (!displays) {
    throw new Error('No display group registered for this test manager');
  }
  return displays;
}

/** What the manager itself reads of a test world; the prefabs read the rest. */
type ManagerWorld = { tickingarea?: TileStateQuery; physics?: World; loadSounds?: (prefab: string) => void };

/** An isolated world in a test owns one generic manager, populated with source prefab declarations and what burning ones spawn. */
export function prefabManager<Environment extends object, Id extends string, Instance extends PrefabInstance>(
  displays: PrefabDisplayGroup,
  baseUrl: string | undefined,
  world: Environment,
  define: (world: Environment) => Readonly<Record<Id, PrefabEntityDefinition<Instance>>>,
) {
  const { tickingarea, physics, loadSounds }: ManagerWorld = world;
  const manager = new PrefabEntityManager<Id, Instance>(
    displays,
    baseUrl,
    { tickingarea, physics, loadSounds },
    { ...burnFxPrefabs(), ...define(world) },
  );
  displayGroups.set(manager, displays);
  return manager;
}
