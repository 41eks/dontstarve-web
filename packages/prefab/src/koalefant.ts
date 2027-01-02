import type { LootDropper } from '../../componets/src/lootdropper';
import { SpawnPrefab } from './SpawnPrefab';
import { TheWorld } from './TheWorld';
import type { PrefabInstance } from './prefabInstance';

/**
 * prefabs/koalefant.lua: only its global SimulateKoalefantDrops (Lua 27-39), for the warg at the end of a hunt. The
 * koalefants are not ported.
 */
export function SimulateKoalefantDrops(
  inst: PrefabInstance & { readonly components: { readonly lootdropper: LootDropper } },
): void {
  // This simulates a koalefant being spawned and slain followed up with meats eaten at random.
  for (let i = 1; i <= 2; i++) {
    const loot = SpawnPrefab('meat');
    inst.components.lootdropper.FlingItem(loot as never);
  }
  if (Math.random() < 0.5) {
    const loot = SpawnPrefab(TheWorld.state.iswinter.value ? 'trunk_winter' : 'trunk_summer');
    inst.components.lootdropper.FlingItem(loot as never);
  }
}
