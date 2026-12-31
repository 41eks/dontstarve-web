import { addComponent } from './components';
import { SpriteState } from '@dontstarve-web/display';
import { Heater } from '../../componets/src/heater';
import { FireFX, type FireFXLevel } from '../../componets/src/firefx';
import { FIRE_ART_OPTIONS, FIRE_DEFINITION } from './fire';
import { FireInstance } from './fireInstance';
import type { PrefabEntityDefinition } from './prefabInstance';
import type { ReadonlyVector3 } from './transform';

export const CAMPFIREFIRE_ID = 'campfirefire';
const ARCHIVE = 'campfire_fire.zip';
export const CAMPFIREFIRE_ART = { animationArchive: ARCHIVE, buildArchives: [ARCHIVE], bank: 'campfire_fire' };

/** Lua 11 */
const LIGHT_COLOUR = [1, 1, 192 / 255] as const;
/** Lua 14 */
const heats: readonly number[] = [70, 85, 100, 115];
/** Lua 16-22 */
const firelevels: readonly FireFXLevel[] = [0.1, 0.3, 0.6, 1].map((soundintensity, i) => ({
  anim: `level${i + 1}`,
  sound: 'dontstarve/common/campfire',
  radius: i + 2,
  intensity: 0.8,
  falloff: 0.33,
  colour: LIGHT_COLOUR,
  soundintensity,
}));

/** Lua 36-38: `local function GetHeatFn` of MakeFire. */
function GetHeatFn(inst: FireInstance): number {
  return heats[(inst.components.firefx!.level ?? 0) - 1] ?? 20;
}

/** Lua 40-81: `local function fn` of MakeFire("campfirefire", firelevels, heats). */
function fn(position: ReadonlyVector3): FireInstance {
  const inst = new FireInstance(
    CAMPFIREFIRE_ID,
    new SpriteState({ name: firelevels[0].anim, none: true, billboard: true }),
  );
  // SetLevel plays the ignite sound in here.
  inst.setPosition(position.x, position.y, position.z);
  inst.AddSoundEmitter();
  // Not ported (Lua 50): inst.AnimState:SetBloomEffectHandle("shaders/anim.ksh"), which has no renderer here.
  // Lua 52: SetFinalOffset(3)
  inst.sprite.setDepthOffset(true);
  inst.addTag('FX');
  //HASHEATER (from heater component) added to pristine state for optimization
  inst.addTag('HASHEATER');

  addComponent(inst, 'heater', Heater).SetHeatFn(() => GetHeatFn(inst));

  const firefx = addComponent(inst, 'firefx', FireFX);
  firefx.levels = firelevels;
  firefx.SetLevel(1);
  // Not ported (Lua 78): firefx.usedayparamforsound, the "daytime" parameter of its sound.
  return inst;
}

/** Not ported (Lua 24-31, 87): portable_campfirefire. */
export function campfirefirePrefabs(): Readonly<Record<typeof CAMPFIREFIRE_ID, PrefabEntityDefinition<FireInstance>>> {
  return {
    [CAMPFIREFIRE_ID]: { fn, assets: CAMPFIREFIRE_ART, assetOptions: FIRE_ART_OPTIONS, ...FIRE_DEFINITION },
  };
}
