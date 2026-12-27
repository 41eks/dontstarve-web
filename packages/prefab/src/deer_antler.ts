import type { ItemEntity } from '@dontstarve-web/inventory';
import { KlausSackKey } from '../../componets/src/klaussackkey';
import { addComponent } from './components';

/** Lua 71-75: MakeAntler(antlertype, trueklaussackkey) by prefab; `deer_antler` itself only spawns as deer_antler1. */
const TRUE_KEYS: Readonly<Record<string, boolean>> = {
  deer_antler1: false,
  deer_antler2: false,
  deer_antler3: false,
  klaussackkey: true,
};
export const DEER_ANTLER_IDS = Object.keys(TRUE_KEYS);

export const isDeerAntler = (itemId: string): boolean => Object.hasOwn(TRUE_KEYS, itemId);

/** deer_antler.lua fn: the tags come from the ground art, inspectable and inventoryitem from every item. */
export function configureDeerAntlerEntity(entity: ItemEntity): void {
  if (entity.components.klaussackkey === undefined) {
    // Lua 61-62
    addComponent(entity, 'klaussackkey', KlausSackKey).SetTrueKey(TRUE_KEYS[entity.prefab]);
    // Lua 43: inst:SetPrefabNameOverride("deer_antler"), which the plain antlers are examined as.
    if (!TRUE_KEYS[entity.prefab] && entity.components.inspectable) {
      entity.components.inspectable.nameoverride = 'deer_antler';
    }
  }
}
