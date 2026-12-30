import { TheSim } from '../../packages/prefab/src/TheSim';
import type { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import type { SaveRecord } from '../../packages/prefab/src/SpawnSaveRecord';
import type { ReadonlyVector3 } from '../../packages/prefab/src/transform';

/** SpawnPrefab of an item prefab, or undefined for a prefab that is no item. */
export type ItemSpawn = (prefab: string, skinId?: string) => PrefabInstance | undefined;

/** SpawnSaveRecord of a held item, or undefined for a record of no item. */
export type ItemRestore = (record: SaveRecord) => PrefabInstance | undefined;

/**
 * Makes a test's items: those of its item worlds, then those of its inventories, then insts of their own. Of two worlds
 * or inventories the one built first answers: the other is what the test reloads its save in.
 */
const spawners = { world: [] as ItemSpawn[], inventory: [] as ItemSpawn[], alone: [] as ItemSpawn[] };
/** Loads their records. The one bound last answers: a reload's world or inventory, or the one its test made current. */
const restorers = { world: [] as ItemRestore[], inventory: [] as ItemRestore[], alone: [] as ItemRestore[] };

/**
 * What the global SpawnPrefab makes an item with in a test whose Ents have no item prefabs: a test of an inventory or of
 * another prefab builds no item world, or builds it on a manager of its own. Loaded by testInventory.ts.
 * `first` lets it answer before the others of its kind. Returns what takes the spawner away with its world.
 */
export function bindItemSpawner(
  kind: keyof typeof spawners,
  spawn: ItemSpawn,
  restore: ItemRestore,
  first = false,
): () => void {
  restorers[kind].push(restore);
  spawners[kind].splice(first ? 0 : spawners[kind].length, 0, spawn);
  return () => {
    const saved = restorers[kind].indexOf(restore);
    if (saved >= 0) {
      restorers[kind].splice(saved, 1);
    }
    const index = spawners[kind].indexOf(spawn);
    if (index >= 0) {
      spawners[kind].splice(index, 1);
    }
  };
}

/** Each test starts without the item world and the inventory of the test before it (resetTheWorld.ts). */
export function resetItemSpawners(): void {
  spawners.world.length = 0;
  spawners.inventory.length = 0;
  restorers.world.length = 0;
  restorers.inventory.length = 0;
}

const spawnInEnts = TheSim.SpawnPrefab;
TheSim.SpawnPrefab = function (prefab: string, position: ReadonlyVector3, skinId?: string) {
  const { ents } = this as unknown as { ents?: { has?(prefab: string): boolean; isDisposed?: boolean } };
  if (!ents?.isDisposed && !ents?.has?.(prefab)) {
    const [spawn] = [...spawners.world, ...spawners.inventory, ...spawners.alone];
    const item = spawn?.(prefab, skinId);
    if (item !== undefined) {
      item.setPosition(position.x, 0, position.z);
      return item;
    }
  }
  return spawnInEnts.call(this, prefab, position, skinId);
};

const restoreInEnts = TheSim.SpawnSaveRecord;
TheSim.SpawnSaveRecord = function (saved: SaveRecord) {
  const { ents } = this as unknown as { ents?: { has?(prefab: string): boolean; isDisposed?: boolean } };
  if (!ents?.isDisposed) {
    // An application world has the item prefabs in its Ents and its own registry.
    const restore =
      restorers.world.at(-1) ??
      (ents?.has?.(saved.prefab) ? undefined : (restorers.inventory.at(-1) ?? restorers.alone.at(-1)));
    const item = restore?.(saved);
    if (item !== undefined) {
      item.setPosition(saved.x ?? 0, 0, saved.z ?? 0);
      return item;
    }
  }
  return restoreInEnts.call(this, saved);
};
