import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { luaFunction } from '../../componets/src/luaTrace';
import { addComponent } from './components';
import {
  MANDRAKE_CONFIG as CONFIG,
  type doareasleep as DoAreaSleepFn,
  type oneaten_raw as OnEatenRawFn,
  type onputininventory as OnPutInInventoryFn,
} from './generated/mandrake.schema';
import type { PrefabInstance } from './prefabInstance';
import { configureTradableEntity } from './tradable';
import { TheSim } from './TheSim';

export const MANDRAKE_ID = CONFIG.prefab;
export const MANDRAKE_CONFIG = CONFIG;

/**
 * Whoever eats or cooks a mandrake, or the cooked mandrake itself: what doareasleep and the eaten callback use of it (its
 * position, sound, tasks and the TheSim it searches).
 */
export type MandrakeSleeper = PrefabInstance;

/** mandrake_inactive.lua SLEEPTARGETS_CANT_TAGS and SLEEPTARGETS_ONEOF_TAGS. */
const SLEEPTARGETS_CANT_TAGS = ['playerghost', 'FX', 'DECOR', 'INLIMBO'];
const SLEEPTARGETS_ONEOF_TAGS = ['sleeper', 'player'];

/** Lua 14-16: `local function onputininventory`. */
export const onputininventory: OnPutInInventoryFn = luaFunction('onputininventory', (inst: ItemEntity): void => {
  // Lua 15.
  inst.AnimState.PlayAnimation(CONFIG.putInInventoryClip);
});

/**
 * Lua 21-45: `local function doareasleep`; mandrake_active.lua 36-60 is the same function. TheNet:GetPVPEnabled() is
 * false, as on a server without PVP. Not ported: pinnable, fossilizable and rider have no TS component, so no
 * ported entity is stuck, fossilized or mounted, and none hears `ridersleep`.
 */
export const doareasleep: DoAreaSleepFn = luaFunction(
  'doareasleep',
  (inst: MandrakeSleeper, range: number, time: number): void => {
    // Lua 22-23.
    const ents = TheSim.FindEntities(
      inst.position.x,
      inst.position.y,
      inst.position.z,
      dstUnitsToWorld(range),
      undefined,
      SLEEPTARGETS_CANT_TAGS,
      SLEEPTARGETS_ONEOF_TAGS,
    );
    // Lua 24.
    const canpvp = !inst.hasTag('player');
    // Lua 25-44.
    for (const v of ents) {
      if (
        (v === inst || canpvp || !v.hasTag('player')) &&
        !(v.components.freezable !== undefined && v.components.freezable.IsFrozen())
      ) {
        if (v.hasTag('player')) {
          v.PushEvent('yawn', { grogginess: 4, knockoutduration: time + Math.random() });
        } else if (v.components.sleeper !== undefined) {
          v.components.sleeper.AddSleepiness(7, time + Math.random());
        } else if (v.components.grogginess !== undefined) {
          v.components.grogginess.AddGrogginess(4, time + Math.random());
        } else {
          v.PushEvent('knockedout');
        }
      }
    }
  },
);

/** Lua 47-52: `local function oneaten_raw`. */
export const oneaten_raw: OnEatenRawFn = luaFunction(
  'oneaten_raw',
  (_inst: ItemEntity, eater: MandrakeSleeper): void => {
    // Lua 48.
    eater.SoundEmitter?.PlaySound(CONFIG.sleep.sound);
    // Lua 49-51.
    eater.DoTaskInTime(CONFIG.sleep.delay, () => doareasleep(eater, CONFIG.sleep.range, CONFIG.sleep.time));
  },
);

// Lua 54-60: `local function oncooked`. Not ported: cookable's product, cookedmandrake, has no TS prefab.
// export function oncooked(inst: ItemEntity, cooker: MandrakeSleeper, chef: MandrakeSleeper | undefined): void {
//   const target = chef ?? cooker;
//   target.SoundEmitter?.PlaySound(CONFIG.sleep.sound);
//   target.DoTaskInTime(CONFIG.sleep.delay, () => doareasleep(target, CONFIG.sleep.rangeCooked, CONFIG.sleep.time));
// }

// Lua 62-67: `local function oneaten_cooked`. Not applicable: it is cookedmandrake's.

/**
 * Lua 69-133 commonfn("object", true) and rawfn on the master sim, beyond what the shared item already has: the
 * ground art, physics, floater, inspectable, inventoryitem and the STACK_SIZE_SMALLITEM stack come from the ground
 * item import; MakeSmallBurnable and MakeSmallPropagator (Lua 113-114) from BURNABLE_ITEM_DEFINITIONS.
 * Not ported (Lua 107-111): cookable, whose product cookedmandrake has no TS prefab.
 */
export function configureMandrakeEntity(inst: ItemEntity): void {
  if (inst.components.edible) {
    return;
  }
  // Lua 85.
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  // Lua 102-103, 126-128.
  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = CONFIG.edible.foodtype;
  edible.healthvalue = CONFIG.edible.healthvalue;
  edible.hungervalue = CONFIG.edible.hungervalue;
  edible.SetOnEatenFn(oneaten_raw);
  // Lua 105.
  configureTradableEntity(inst);
  // Lua 130.
  inst.components.inventoryitem.SetOnPutInInventoryFn(onputininventory);
}
