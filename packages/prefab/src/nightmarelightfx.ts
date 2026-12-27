import { prefabDisplay, SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { createSignal, readonlySignal } from '@dontstarve-web/signals';
import { createArchiveEntity, PrefabInstance } from './prefabInstance';

/** The child is attached for as long as its parent exists; FxAttachments shows it while its own display is active. */
const SHOWN = readonlySignal(createSignal(true));

/**
 * nightmarelightfx.lua Make(name, bank, mouseparent) for a parent's SpawnPrefab(name) and entity:SetParent: a DECOR child
 * that sleeps and wakes with the parent. The parents' SetFinalOffset(1) puts them on top of it,
 * and nightmarefissure.lua sets its SetMultColour.
 */
export function spawnNightmareFx(name: string, bank: string, parent: PrefabInstance, sprites: SpriteResources) {
  const clip = { name: 'idle_closed', held: true, billboard: true };
  const inst = new PrefabInstance(name, new SpriteState(clip), undefined, parent.status);
  const source = sprites.archive(
    { animationArchive: `${bank}.zip`, buildArchives: [`${bank}.zip`], bank },
    { dynamicParent: true, pickable: false, colour: [1, 1, 1] },
  );
  createArchiveEntity(name, source, { ...clip, instance: inst }, name, fx => {
    fx.addTag('DECOR');
    fx.addTag('NOCLICK');
    fx.persists = false;
  });
  parent.AddChild(inst);
  parent.sprite.attachFx(name, {
    sprite: inst.sprite,
    display: prefabDisplay(inst.transform.model)!,
    active: SHOWN,
    sortLayer: 0,
  });
  parent.onRemove(() => parent.sprite.detachFx(name));
  return inst;
}
