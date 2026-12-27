import PREFAB_DEPENDENCIES from './prefabDependencies.json' with { type: 'json' };

const dependencies: Readonly<Record<string, readonly string[]>> = PREFAB_DEPENDENCIES;

/**
 * The prefabs a prefab's own Lua names, as its Prefab's `prefabs` dependencies load with it in the engine
 * (scripts/generate-prefab-sounds.mjs). Loading a prefab's sounds or its effects' art visits them in turn.
 */
export function PrefabDependencies(prefab: string): readonly string[] {
  return dependencies[prefab] ?? [];
}
