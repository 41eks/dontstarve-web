import type { SpriteResources } from '@dontstarve-web/display';
import { AnimState } from '@dontstarve-web/animation/animState';
import { createArchiveEntity, type PrefabInstance } from './prefabInstance';

/** The fx part of a shadow thrall's generated config: the wings bank its flame and fabric children play. */
export interface ShadowThrallFxConfig {
  readonly bank: string;
  readonly clips: Readonly<Record<string, { readonly name: string; readonly frames: number }>>;
}
export interface ShadowThrallFxChild {
  readonly clip: string;
  readonly lightOverrides: readonly (readonly [symbol: string, override: number])[];
}

/**
 * One FX child of the wings bank: the body CreateFlameFx and CreateFabricFx share in shadowthrall_hands.lua and
 * shadowthrall_horns.lua. Those signatures take the owner and its SpriteResources besides the source's none: the
 * child's display is the owner's, built with its status, so it sleeps and wakes with it (SetCanSleep(false)).
 */
export function CreateWingFx(
  owner: PrefabInstance,
  sprites: SpriteResources,
  archive: string,
  fx: ShadowThrallFxConfig,
  child: ShadowThrallFxChild,
): PrefabInstance {
  const clip = fx.clips[child.clip];
  const anim = new AnimState();
  const id = `${owner.prefab}_${child.clip}`;
  const { instance: inst, display } = createArchiveEntity(
    id,
    sprites.archive({ animationArchive: archive, buildArchives: [archive], bank: fx.bank }),
    { name: clip.name },
    id,
    entity => {
      entity.addTag('FX');
      entity.persists = false;
      entity.sprite.setAnimState(anim.json);
      for (const [symbol, override] of child.lightOverrides) {
        anim.SetSymbolLightOverride(symbol, override);
      }
      // SetFrame(math.random(GetCurrentAnimationNumFrames())): one of its frames, the loop running on from there.
      entity.sprite.setFrame(Math.floor(Math.random() * clip.frames));
    },
    owner.status,
  );
  inst.onRemove(() => display.dispose());
  return inst;
}
