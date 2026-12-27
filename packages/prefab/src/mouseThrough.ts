import type { MouseThrough, MouseThroughPicker } from './mouseTargets';
import type { PrefabInstance } from './prefabInstance';

/**
 * The project's input policy for trees, rocks and the structures a tool works, in the shape of farm_soil.lua's
 * CanMouseThrough: the player's own actions on the entity, from the same picker as a click, decide. With none on either
 * button the mouse goes through it to what is behind, or to the ground (keepnone). Lua leaves these entities under the
 * mouse; here they only catch it when the player can act on them.
 */
export function CanMouseThroughWithoutActions(inst: PrefabInstance, picker: MouseThroughPicker): MouseThrough {
  const { left, right } = picker.DoGetMouseActions(inst.transform.model);
  return [left === undefined && right === undefined, true];
}
