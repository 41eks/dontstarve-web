import { addComponent } from './components';
import { SpriteState } from '@dontstarve-web/display';
import { FireFX, type FireFXLevel } from '../../componets/src/firefx';
import { CAMPFIREFIRE_ART } from './campfirefire';
import { FIRE_ART_OPTIONS, FIRE_DEFINITION } from './fire';
import { FireInstance } from './fireInstance';
import type { PrefabEntityDefinition } from './prefabInstance';
import type { ReadonlyVector3 } from './transform';

export const NIGHTLIGHT_FLAME_ID = 'nightlight_flame';

const LIGHT_COLOUR = [253 / 255, 179 / 255, 179 / 255] as const;
/** Lua 13-19 */
const firelevels: readonly FireFXLevel[] = [0.1, 0.3, 0.6, 1].map((soundintensity, i) => ({
  anim: `level${i + 1}`,
  sound: 'dontstarve/common/nightlight',
  radius: i + 2,
  intensity: 0.8,
  falloff: 0.33,
  colour: LIGHT_COLOUR,
  soundintensity,
}));

/** Lua 21-51: `local function fn`. */
function fn(position: ReadonlyVector3): FireInstance {
  const inst = new FireInstance(
    NIGHTLIGHT_FLAME_ID,
    new SpriteState({ name: firelevels[0].anim, none: true, billboard: true }),
  );
  inst.setPosition(position.x, position.y, position.z);
  inst.AddSoundEmitter();
  // Not ported (Lua 31): inst.AnimState:SetBloomEffectHandle("shaders/anim.ksh"), which has no renderer here.
  // Lua 34: SetFinalOffset(3)
  inst.sprite.setDepthOffset(true);
  inst.addTag('FX');

  addComponent(inst, 'firefx', FireFX).levels = firelevels;
  return inst;
}

export function nightlightFlamePrefabs(): Readonly<
  Record<typeof NIGHTLIGHT_FLAME_ID, PrefabEntityDefinition<FireInstance>>
> {
  return {
    [NIGHTLIGHT_FLAME_ID]: {
      fn,
      // Lua 32: AnimState:SetMultColour(0, 0, 0, .6)
      assets: { ...CAMPFIREFIRE_ART, multColour: [0, 0, 0, 0.6] },
      assetOptions: FIRE_ART_OPTIONS,
      ...FIRE_DEFINITION,
    },
  };
}
