import { SPECIFIC_BLUEPRINT_IDS } from './blueprint';
import { SPECIFIC_SKETCH_IDS } from './sketch';

/** Item prefabs whose SetPrefabName names their inst another item: spawned and given by these IDs, saved as that one. */
export const RENAMED_ITEM_IDS: readonly string[] = [...SPECIFIC_BLUEPRINT_IDS, ...SPECIFIC_SKETCH_IDS];
