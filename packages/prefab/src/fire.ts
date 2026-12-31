import { addComponent } from './components';
import { SpriteState } from '@dontstarve-web/display';
import { Heater } from '../../componets/src/heater';
import { FireFX, type FireFXLevel } from '../../componets/src/firefx';
import { FireInstance } from './fireInstance';
import type { PrefabEntityDefinition } from './prefabInstance';
import type { ReadonlyVector3 } from './transform';

export const FIRE_ID = 'fire';
const ARCHIVE = 'fire.zip';
/** The shared batches draw every clip of a fire, which stays attached to an owner that may move. */
export const FIRE_ART_OPTIONS = { instancedAnimations: 'all', dynamicParent: true } as const;

/** Lua 12 */
const heats: readonly number[] = [30, 70, 120, 180, 220, 240];

/** Lua 14-16: `local function GetHeatFn`. */
function GetHeatFn(inst: FireInstance): number {
  return heats[(inst.components.firefx!.level ?? 0) - 1] ?? 20;
}

/** Lua 18-26. Their anim_controlled_burn clips are not ported. */
const firelevels: readonly FireFXLevel[] = [
  {
    anim: 'level1',
    sound: 'dontstarve/common/campfire',
    radius: 2,
    intensity: 0.75,
    falloff: 0.33,
    colour: [197 / 255, 197 / 255, 170 / 255],
    soundintensity: 0.1,
  },
  {
    anim: 'level2',
    sound: 'dontstarve/common/campfire',
    radius: 3,
    intensity: 0.8,
    falloff: 0.33,
    colour: [1, 1, 192 / 255],
    soundintensity: 0.3,
  },
  {
    anim: 'level3',
    sound: 'dontstarve/common/campfire',
    radius: 4,
    intensity: 0.8,
    falloff: 0.33,
    colour: [1, 1, 192 / 255],
    soundintensity: 0.6,
  },
  {
    anim: 'level4',
    sound: 'dontstarve/common/campfire',
    radius: 5,
    intensity: 0.9,
    falloff: 0.25,
    colour: [1, 190 / 255, 121 / 255],
    soundintensity: 1,
  },
  {
    anim: 'level4',
    sound: 'dontstarve/common/forestfire',
    radius: 6,
    intensity: 0.9,
    falloff: 0.2,
    colour: [1, 190 / 255, 121 / 255],
    soundintensity: 1,
  },
  {
    anim: 'level5',
    sound: 'dontstarve/common/forestfire',
    radius: 7,
    intensity: 0.9,
    falloff: 0.2,
    colour: [1, 190 / 255, 121 / 255],
    soundintensity: 1,
  },
];

/** Lua 28-81: `local function fn`. */
function fn(position: ReadonlyVector3): FireInstance {
  const inst = new FireInstance(FIRE_ID, new SpriteState({ name: firelevels[0].anim, none: true, billboard: true }));
  inst.setPosition(position.x, position.y, position.z);
  inst.AddSoundEmitter();
  // Not ported (Lua 36): inst.AnimState:SetBloomEffectHandle("shaders/anim.ksh"), which has no renderer here.
  // Lua 40: SetFinalOffset(FINALOFFSET_MAX)
  inst.sprite.setDepthOffset(true);
  inst.addTag('FX');
  //HASHEATER (from heater component) added to pristine state for optimization
  inst.addTag('HASHEATER');

  const firefx = addComponent(inst, 'firefx', FireFX);
  firefx.levels = firelevels;
  // Not ported (Lua 57-68): firefx.extinguishsoundtest, no going-out sound beside enough other fire.

  addComponent(inst, 'heater', Heater).SetHeatFn(() => GetHeatFn(inst));
  return inst;
}

/** What every fire and smoke on a burning entity declares: its host decides its sleep, and it is only looked at. */
export const FIRE_DEFINITION = { alwaysActive: true, targetable: false } as const;

export function firePrefabs(): Readonly<Record<typeof FIRE_ID, PrefabEntityDefinition<FireInstance>>> {
  return {
    [FIRE_ID]: {
      fn,
      assets: { animationArchive: ARCHIVE, buildArchives: [ARCHIVE], bank: 'fire' },
      assetOptions: FIRE_ART_OPTIONS,
      ...FIRE_DEFINITION,
    },
  };
}
