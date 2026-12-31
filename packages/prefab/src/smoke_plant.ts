import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { FIRE_ART_OPTIONS, FIRE_DEFINITION } from './fire';
import { FireInstance } from './fireInstance';
import type { PrefabEntityDefinition } from './prefabInstance';
import type { ReadonlyVector3 } from './transform';

export const SMOKE_PLANT_ID = 'smoke_plant';
const ARCHIVE = 'smoke_plants.zip';

/** smoke_plant.lua `local function fn`, which Burnable:StartWildfire spawns. */
function fn(position: ReadonlyVector3): FireInstance {
  const inst = new FireInstance(SMOKE_PLANT_ID, new SpriteState({ name: 'smoke_loop', billboard: true }));
  inst.setPosition(position.x, position.y, position.z);
  inst.AddSoundEmitter();
  inst.light.set({
    colour: [235 / 255, 165 / 255, 12 / 255],
    radius: dstUnitsToWorld(0.6),
    intensity: 0.5,
    falloff: 1,
  });
  inst.AnimState.PlayAnimation('smoke_loop', true);
  // SetFinalOffset(2)
  inst.sprite.setDepthOffset(true);
  inst.addTag('FX');
  inst.SoundEmitter!.PlaySound('dontstarve_DLC001/summer/smolder', 'smolder');
  inst.persists = false;
  return inst;
}

export function smokePlantPrefabs(): Readonly<Record<typeof SMOKE_PLANT_ID, PrefabEntityDefinition<FireInstance>>> {
  return {
    [SMOKE_PLANT_ID]: {
      fn,
      assets: { animationArchive: ARCHIVE, buildArchives: [ARCHIVE], bank: 'smoke_out' },
      assetOptions: FIRE_ART_OPTIONS,
      ...FIRE_DEFINITION,
    },
  };
}
