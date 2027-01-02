import type * as THREE from 'three';
import type {
  InstancedArchiveSprites,
  InstancedSprite,
  InstancedSpriteMember,
} from '@dontstarve-web/animation/instancedArchiveSprites';
import type { LightJson } from './lightState';

const byPass = new WeakMap<InstancedArchiveSprites, Set<InstancedSpriteMember>>();

/** Lists `member` for the pass of `sprite`, and no longer for the pass of `previous`. */
function relist(
  member: InstancedSpriteMember,
  previous: InstancedSprite | undefined,
  sprite: InstancedSprite | undefined,
) {
  if (previous) {
    byPass.get(previous.pass)?.delete(member);
  }
  if (!sprite) {
    return;
  }
  let members = byPass.get(sprite.pass);
  if (!members) {
    byPass.set(sprite.pass, (members = new Set()));
    sprite.pass.bindMembers(members);
  }
  members.add(member);
}

/**
 * The display layer's record of a display, or of an effect drawn without one: the shared-batch instance it currently
 * draws. Each instanced pass draws exactly the records listed for it.
 */
export class ListedInstance implements InstancedSpriteMember {
  private drawn: InstancedSprite | undefined;

  get sprite(): InstancedSprite | undefined {
    return this.drawn;
  }

  /** The drawn art changed: list its instance, if any, for that instance's pass. */
  setSprite(sprite: InstancedSprite | undefined): void {
    if (sprite !== this.drawn) {
      relist(this, this.drawn, sprite);
      this.drawn = sprite;
    }
  }
}

/** A light the display layer lists: the declaring display's model and its entity's current inst.Light settings. */
export interface DisplayLight {
  readonly model: THREE.Object3D;
  readonly light: LightJson;
}

const lights = new Set<DisplayLight>();

/** Every light of an active entity, as its display lists it; the renderer and light sampling read only this. */
export function displayLights(): ReadonlySet<DisplayLight> {
  return lights;
}

/** The display keeps one record listed while its entity is active and its light is on. */
export function listDisplayLight(
  previous: DisplayLight | undefined,
  model: THREE.Object3D,
  light: LightJson | undefined,
): DisplayLight | undefined {
  if (previous) {
    lights.delete(previous);
  }
  if (!light || light.radius <= 0 || light.intensity <= 0) {
    return undefined;
  }
  const record = { model, light };
  lights.add(record);
  return record;
}
