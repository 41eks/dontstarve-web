import type { SpriteResources } from '@dontstarve-web/display';
import { declarePlacer } from './buildCursor';
import { createArchiveEntity, type PrefabInstance } from './prefabInstance';

/** gridplacer.lua assets: anim/gridplacer.zip, bank and build "gridplacer". */
const GRIDPLACER_ARCHIVE = {
  animationArchive: 'gridplacer.zip',
  buildArchives: ['gridplacer.zip'],
  bank: 'gridplacer',
} as const;

/** gridplacer.lua OnCanBuild: the grid stays shown, untinted, whether or not the mouse is blocked. */
export function OnCanBuild(inst: PrefabInstance, _mouse_blocked: boolean | undefined): void {
  inst.AnimState.SetMultColour(1, 1, 1, 1);
  inst.Show();
}

/** gridplacer.lua OnCannotBuild. */
export function OnCannotBuild(inst: PrefabInstance, _mouse_blocked: boolean | undefined): void {
  inst.AnimState.SetMultColour(0.75, 0.25, 0.25, 1);
  inst.Show();
}

/**
 * gridplacer.lua fn / tile_outline_fn, apart from the placer component (fn adds it; its owner gives it the world it
 * reads): PlayAnimation("anim", true), SetLightOverride(1), SetLayer(LAYER_BACKGROUND) and
 * SetOrientation(ANIM_ORIENTATION.OnGround). `appearance` gives the materials the owner draws it with.
 */
export function gridplacerEntity(
  prefab: 'gridplacer' | 'tile_outline',
  resources: SpriteResources,
  appearance: Parameters<SpriteResources['archive']>[1],
  name: string,
) {
  const entity = createArchiveEntity<PrefabInstance>(
    prefab,
    resources.archive(GRIDPLACER_ARCHIVE, appearance),
    { name: 'anim', billboard: false },
    name,
  );
  declarePlacer(entity.instance);
  entity.instance.sprite.setGround(0);
  return entity;
}
