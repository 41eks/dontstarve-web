import * as THREE from 'three';
import { parseKtex } from '@dontstarve-web/animation/parseKtex';
import { VfxEffect, type VfxJson } from './vfx';

// Shared by every display in the page, like the engine's texture cache; each effect only borrows them.
const textures = new Map<string, Promise<THREE.DataTexture>>();

function loadTexture(url: string): Promise<THREE.DataTexture> {
  let request = textures.get(url);
  if (!request) {
    request = (async () => {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Unable to load ${url}: ${response.status}`);
      }
      const decoded = parseKtex(new Uint8Array(await response.arrayBuffer()), url);
      const texture = new THREE.DataTexture(decoded.pixels, decoded.width, decoded.height, THREE.RGBAFormat);
      // The engine blends texel values directly; no sRGB decode.
      texture.flipY = false;
      texture.magFilter = THREE.LinearFilter;
      texture.minFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      texture.needsUpdate = true;
      return texture;
    })();
    textures.set(url, request);
    void request.catch(() => textures.delete(url));
  }
  return request;
}

/** The VFXEffect of an entity that follows a symbol: loads its textures, then creates the effect unless the follower was removed meanwhile. */
export class FollowerFxSlot {
  private instance: VfxEffect | undefined;
  private removed = false;
  readonly loaded: Promise<void>;

  constructor(node: THREE.Object3D, fx: VfxJson, label: string, dataBaseUrl = `${import.meta.env.BASE_URL}dst/data`) {
    const base = dataBaseUrl.replace(/\/$/, '');
    this.loaded = Promise.all(fx.emitters.map(({ texture }) => loadTexture(`${base}/${texture}`))).then(
      loaded => {
        if (!this.removed) {
          this.instance = new VfxEffect(node, fx, loaded);
        }
      },
      (error: unknown) => {
        if (!this.removed) {
          console.error(`Unable to load the follower effect of ${label}`, error);
        }
      },
    );
  }

  update(dt: number): void {
    this.instance?.update(dt);
  }

  dispose(): void {
    this.removed = true;
    this.instance?.dispose();
    this.instance = undefined;
  }
}
