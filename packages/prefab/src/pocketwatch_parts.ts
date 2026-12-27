import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Bait } from '../../componets/src/bait';
import { animationFrameRates, animationLengths } from './animationTimings';
import { addComponent } from './components';
import { groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import type { EntityTask } from './prefabInstance';
import { MakeHauntableLaunch } from './standardcomponents';

export const POCKETWATCH_PARTS_ID = 'pocketwatch_parts' as const;
const ARCHIVE = 'pocketwatch_parts.zip';
const LENGTHS = animationLengths(ARCHIVE);
const FRAME_RATES = animationFrameRates(ARCHIVE);

export class PocketWatchPartsInstance extends ItemEntity {
  beattask?: EntityTask;
}
registerItemEntityClass(POCKETWATCH_PARTS_ID, (...args) => new PocketWatchPartsInstance(...args));

/** Lua 6-12: `local function beat`. */
function beat(inst: PocketWatchPartsInstance): void {
  // Lua 7-8
  inst.AnimState.PlayAnimation('idle2');
  inst.AnimState.PushAnimation('idle1', false);
  // Lua 9
  inst.SoundEmitter!.PlaySound('wanda2/characters/wanda/watch/pocketwatch_parts/idle2');
  // Lua 11
  inst.beattask = inst.DoTaskInTime(4 + Math.random() * 5, () => beat(inst));
}

/** Lua 14-24: `local function ondropped`. */
function ondropped(inst: PocketWatchPartsInstance): void {
  // Lua 15-17
  inst.beattask?.Cancel();
  // Lua 18
  if (!inst.inlimbo && !inst.IsAsleep()) {
    // Lua 19-21
    if (!inst.SoundEmitter!.PlayingSound('loop')) {
      inst.SoundEmitter!.PlaySound('wanda2/characters/wanda/watch/pocketwatch_parts/idle1_LP', 'loop');
    }
    // Lua 22
    inst.beattask = inst.DoTaskInTime(0.75 + Math.random() * 0.75, () => beat(inst));
  }
}

/** Lua 26-32: `local function onpickup`. */
function onpickup(inst: PocketWatchPartsInstance): void {
  // Lua 27-30
  inst.beattask?.Cancel();
  inst.beattask = undefined;
  // Lua 31
  inst.SoundEmitter!.KillSound('loop');
}

/** Lua 34-36: `local function OnEntityWake`. */
function OnEntityWake(inst: PocketWatchPartsInstance): void {
  // Lua 35
  ondropped(inst);
}

/** Lua 38-44: `local function OnEntitySleep`. */
function OnEntitySleep(inst: PocketWatchPartsInstance): void {
  // Lua 39-41
  inst.beattask?.Cancel();
  // Lua 43
  inst.SoundEmitter!.KillSound('loop');
}

/** Lua 46-91: `local function fn`, on the ground item its catalog entry makes (Lua 47-58, 65, 75, 82). */
function fn(inst: PocketWatchPartsInstance): void {
  // Lua 51
  inst.AddSoundEmitter();
  const playback = new AnimPlayback(LENGTHS, () => {}, FRAME_RATES);
  inst.AnimState.BindPlayback(playback);
  inst.onRemove(() => playback.dispose());
  // Lua 62-63
  inst.addTag('molebait');
  inst.addTag('cattoy');
  // Lua 74
  addComponent(inst, 'bait', Bait);
  // Lua 76-78
  inst.components.inventoryitem.SetOnDroppedFn(() => ondropped(inst));
  inst.components.inventoryitem.SetOnPutInInventoryFn(() => onpickup(inst));
  // Lua 80-81: stackable is the ItemEntity's; its size is in stackSizes.ts.
  // Lua 83
  MakeHauntableLaunch(inst);
  // Lua 85-86
  inst.beattask = undefined;
  ondropped(inst);
  // Lua 88-89
  inst.OnEntityWake = () => OnEntityWake(inst);
  inst.OnEntitySleep = () => OnEntitySleep(inst);
}

/** Prefab("pocketwatch_parts", fn, assets). */
export function pocketWatchPartsPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  const definition = groundItemPrefab(POCKETWATCH_PARTS_ID, world);
  return {
    ...definition,
    fn: (position, sprites) => {
      const inst = definition.fn(position, sprites);
      if (!(inst instanceof PocketWatchPartsInstance)) {
        throw new Error(`Expected ${POCKETWATCH_PARTS_ID}`);
      }
      fn(inst);
      return inst;
    },
  };
}
