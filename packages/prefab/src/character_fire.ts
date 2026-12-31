import { addComponent } from './components';
import { SpriteState } from '@dontstarve-web/display';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Heater } from '../../componets/src/heater';
import { FireFX, type FireFXLevel } from '../../componets/src/firefx';
import { animationLengths } from './animationTimings';
import { FIRE_ART_OPTIONS, FIRE_DEFINITION } from './fire';
import { FireInstance } from './fireInstance';
import type { PrefabEntityDefinition } from './prefabInstance';
import type { ReadonlyVector3 } from './transform';

export const CHARACTER_FIRE_ID = 'character_fire';
const ARCHIVE = 'fire_large_character.zip';
const LENGTHS = animationLengths(ARCHIVE);

/** Lua 12 */
const heats: readonly number[] = [50, 65, 80];

/** Lua 14-16: `local function GetHeatFn`. */
function GetHeatFn(inst: FireInstance): number {
  return heats[(inst.components.firefx!.level ?? 0) - 1] ?? 40;
}

/** Lua 18-71 */
const firelevels: readonly FireFXLevel[] = [
  {
    anim: 'loop_small',
    pre: 'pre_small',
    pst: 'post_small',
    pst_fast: 'post_small_fast',
    anim_controlled_burn: 'loop_small_controlled_burn',
    pre_controlled_burn: 'pre_small_controlled_burn',
    pst_controlled_burn: 'post_small_controlled_burn',
    sound: 'dontstarve/common/campfire',
    radius: 2,
    intensity: 0.6,
    falloff: 0.7,
    colour: [197 / 255, 197 / 255, 170 / 255],
    soundintensity: 1,
  },
  {
    anim: 'loop_med',
    pre: 'pre_med',
    pst: 'post_med',
    pst_fast: 'post_med_fast',
    anim_controlled_burn: 'loop_med_controlled_burn',
    pre_controlled_burn: 'pre_med_controlled_burn',
    pst_controlled_burn: 'post_med_controlled_burn',
    sound: 'dontstarve/common/treefire',
    radius: 3,
    intensity: 0.75,
    falloff: 0.5,
    colour: [1, 1, 192 / 255],
    soundintensity: 1,
  },
  {
    anim: 'loop_large',
    pre: 'pre_large',
    pst: 'post_large',
    pst_fast: 'post_large_fast',
    anim_controlled_burn: 'loop_large_controlled_burn',
    pre_controlled_burn: 'pre_large_controlled_burn',
    pst_controlled_burn: 'post_large_controlled_burn',
    sound: 'dontstarve/common/forestfire',
    radius: 4,
    intensity: 0.8,
    falloff: 0.33,
    colour: [197 / 255, 197 / 255, 170 / 255],
    soundintensity: 1,
  },
];

/** Lua 90-112: `local function commonfn`. */
function commonfn(position: ReadonlyVector3): FireInstance {
  const inst = new FireInstance(
    CHARACTER_FIRE_ID,
    new SpriteState({ name: firelevels[0].anim, none: true, billboard: true }),
  );
  inst.setPosition(position.x, position.y, position.z);
  // Burnable:KillFX removes it at the animover of its going-out clip.
  const animstate = new AnimPlayback(LENGTHS, event => inst.PushEvent(event));
  inst.AnimState.BindPlayback(animstate);
  inst.onRemove(() => animstate.dispose());
  inst.AddSoundEmitter();
  // Not ported (Lua 100): inst.AnimState:SetBloomEffectHandle("shaders/anim.ksh"), which has no renderer here.
  // Lua 102: SetFinalOffset(FINALOFFSET_MAX)
  inst.sprite.setDepthOffset(true);
  inst.addTag('FX');
  //HASHEATER (from heater component) added to pristine state for optimization
  inst.addTag('HASHEATER');
  return inst;
}

/** Lua 114-128: `local function firefn`. */
function firefn(position: ReadonlyVector3): FireInstance {
  const inst = commonfn(position);
  addComponent(inst, 'firefx', FireFX).levels = firelevels;
  addComponent(inst, 'heater', Heater).SetHeatFn(() => GetHeatFn(inst));
  return inst;
}

/** Not ported (Lua 73-88, 130-144, 147): character_fire_flicker. */
export function characterFirePrefabs(): Readonly<
  Record<typeof CHARACTER_FIRE_ID, PrefabEntityDefinition<FireInstance>>
> {
  return {
    [CHARACTER_FIRE_ID]: {
      fn: firefn,
      assets: { animationArchive: ARCHIVE, buildArchives: [ARCHIVE], bank: 'fire_large_character' },
      assetOptions: FIRE_ART_OPTIONS,
      ...FIRE_DEFINITION,
    },
  };
}
