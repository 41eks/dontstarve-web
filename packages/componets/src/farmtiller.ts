import type { Vector3 } from 'three';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';
import { TheWorld } from '../../prefab/src/TheWorld';

/** components/farmtiller.lua. */
export class FarmTiller {
  /** Lua 5-17. */
  Till(pt: Vector3, doer?: { PushEvent?(name: string, data?: unknown): void }): boolean {
    if (TheWorld.Map.CanTillSoilAtPoint(pt.x, 0, pt.z, false)) {
      TheWorld.Map.CollapseSoilAtPoint(pt.x, 0, pt.z);
      SpawnPrefab('farm_soil', pt);

      doer?.PushEvent?.('tilling');
      return true;
    }
    return false;
  }
}
