import { createSignal } from '@dontstarve-web/signals';
import { SpriteState, type ArchiveSpriteSource } from '@dontstarve-web/display';
import type { BurnFXData, BurnSmoke } from '../../componets/src/burnable';
import { PrefabInstance } from './prefabInstance';
import { TILE_SIZE } from './tile';

export const SMOKE_PLANT_ID = 'smoke_plant';
const ARCHIVE = 'smoke_plants.zip';
/** smoke_plant.lua SetBank("smoke_out"), SetBuild("smoke_plants"). */
export const SMOKE_PLANT_ART = { animationArchive: ARCHIVE, buildArchives: [ARCHIVE], bank: 'smoke_out' };

// A child is shown for as long as it exists; its removal takes the declaration away.
const SHOWN = createSignal(true);
let nextId = 0;

/**
 * smoke_plant.lua, as Burnable:StartWildfire spawns it: the owner's child at its origin, or a follower of the symbol its
 * only burn fx follows (`data`). SetFinalOffset(2) orders it after its owner.
 */
export function spawnSmokePlant(source: ArchiveSpriteSource, owner: PrefabInstance, data?: BurnFXData): BurnSmoke {
  const key = `${SMOKE_PLANT_ID}:${nextId++}`;
  const instance = new PrefabInstance(
    SMOKE_PLANT_ID,
    new SpriteState({ name: 'smoke_loop', billboard: true, plainClips: source }),
    undefined,
    owner.status,
  );
  instance.sprite.start('smoke_loop');
  instance.addTag('FX');
  instance.persists = false;
  instance.light.set({
    colour: [235 / 255, 165 / 255, 12 / 255],
    radius: 0.6 * (TILE_SIZE / 4),
    intensity: 0.5,
    falloff: 1,
  });
  owner.AddChild(instance);
  // The child stands at its owner's position, where its looping sound is heard.
  instance.setPosition(owner.position.x, owner.position.y, owner.position.z);
  instance.AddSoundEmitter().PlaySound('dontstarve_DLC001/summer/smolder', 'smolder');
  owner.light.declare(key, instance.light.json);
  owner.sprite.attachFx(key, {
    sprite: instance.sprite,
    active: SHOWN,
    sortLayer: 2,
    ...(data?.follow === undefined
      ? {}
      : {
          composite: {
            symbol: data.follow,
            offset: [data.x, data.y] as const,
            ...(data.followlayered ? {} : { finalOffset: 2 }),
          },
        }),
  });
  instance.onRemove(() => {
    owner.sprite.detachFx(key);
    owner.light.declare(key, undefined);
  });
  return { Remove: () => instance.remove() };
}
