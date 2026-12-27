import { SpriteState } from '@dontstarve-web/display';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { GetSoundListenerPosition } from './sound';
import { SoundEmitter } from './soundEmitter';

/** prefabs/thunder_far.lua: the thunder weather.lua spawns without a strike while precipitation is at most 0.5. */
export const THUNDER_FAR_ID = 'thunder_far';

/** Lua 1-13: `local function PlayThunderSound`. */
export function PlayThunderSound(): void {
  // Lua 2-8: a non-networked entity at TheFocalPoint, made only to play the sound and removed at once; its unnamed
  // one-shot outlives it (soundEmitter.ts), so the emitter alone plays it there.
  // Lua 10
  new SoundEmitter(GetSoundListenerPosition().clone()).PlaySound('dontstarve/rain/thunder_far');
  // Lua 12: inst:Remove(), above.
}

/** Lua 15-39: `local function fn`. */
export function fn(): PrefabInstance {
  // Lua 16: CreateEntity() with no AnimState.
  const inst = new PrefabInstance(THUNDER_FAR_ID, new SpriteState({ name: '', none: true, billboard: false }));
  // Lua 18: no network.
  // Lua 20
  inst.addTag('FX');

  // Lua 23: no dedicated server here.
  // Lua 25: --Delay one frame in case we are about to be removed
  inst.DoTaskInTime(0, PlayThunderSound);

  // Lua 28-32: the master simulation.
  // Lua 34: SetCanSleep(false) is the definition's alwaysActive.
  // Lua 35
  inst.persists = false;
  // Lua 36
  inst.DoTaskInTime(2, inst => inst.remove());

  // Lua 38
  return inst;
}

/** Lua 41: Prefab("thunder_far", fn), spawned through WorldFx. */
export function thunderFarPrefab(): PrefabEntityDefinition<PrefabInstance> {
  return { fn: () => fn(), targetable: false, alwaysActive: true };
}
