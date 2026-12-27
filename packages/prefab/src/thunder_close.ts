import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { GetSoundListenerPosition } from './sound';
import { SoundEmitter } from './soundEmitter';

/** prefabs/thunder_close.lua: the thunder weather.lua spawns without a strike while precipitation is above 0.5. */
export const THUNDER_CLOSE_ID = 'thunder_close';

const TWOPI = 2 * Math.PI;

/** The inst thunder_close.lua's fn returns. */
export class ThunderCloseInstance extends PrefabInstance {
  /** net_byte _rand; 0 until OnInitRand sets it. */
  _rand = 0;
  _complete = false;
}

// Not ported (Lua 1-3): the screen flash has no port (lightning.ts's StartFX neither).
// /** Lua 1-3: `local function ScreenFlash`. */
// export function ScreenFlash(): void {
//   // Lua 2: TheWorld:PushEvent("screenflash", .5)
// }

/** Lua 5-18: `local function PlayThunderSound`. */
export function PlayThunderSound(proxy: ThunderCloseInstance, theta: number, radius: number): void {
  void proxy;
  // Lua 6-12: a non-networked entity parented to TheFocalPoint, made only to play the sound and removed at once; its
  // unnamed one-shot outlives it (soundEmitter.ts), so the emitter alone plays it there.
  // Lua 14: inst.Transform:SetPosition(radius * math.cos(theta), 0, radius * math.sin(theta)), in DST units from the
  // focal point.
  const position = GetSoundListenerPosition()
    .clone()
    .add({ x: dstUnitsToWorld(radius * Math.cos(theta)), y: 0, z: dstUnitsToWorld(radius * Math.sin(theta)) });
  // Lua 15
  new SoundEmitter(position).PlaySound('dontstarve/rain/thunder_close');
  // Lua 17: inst:Remove(), above.
}

/** Lua 20-28: `local function OnRandDirty`. */
export function OnRandDirty(inst: ThunderCloseInstance): void {
  // Lua 21
  if (inst._complete || inst._rand <= 0) {
    // Lua 22
    return;
  }

  // Lua 26: --Delay one frame in case we are about to be removed
  const rand = inst._rand;
  inst.DoTaskInTime(0, proxy => PlayThunderSound(proxy, (rand / 255) * TWOPI, 10));
  // Lua 27
  inst._complete = true;
}

/** Lua 30-32: `local function OnInitRand`. */
export function OnInitRand(inst: ThunderCloseInstance): void {
  // Lua 31: inst._rand:set(math.random(255)); a changed net_byte pushes its dirty event on the host as well.
  const rand = 1 + Math.floor(Math.random() * 255);
  if (rand !== inst._rand) {
    inst._rand = rand;
    inst.PushEvent('randdirty', undefined);
  }
}

/** Lua 34-66: `local function fn`. */
export function fn(): ThunderCloseInstance {
  // Lua 35: CreateEntity() with no AnimState.
  const inst = new ThunderCloseInstance(THUNDER_CLOSE_ID, new SpriteState({ name: '', none: true, billboard: false }));
  // Lua 37: no network.
  // Lua 39
  inst.addTag('FX');

  // Not ported (Lua 41-42): the screen flash.
  //   inst:DoTaskInTime(0, ScreenFlash)

  // Lua 44: inst._rand = net_byte(inst.GUID, "_rand", "randdirty"), the class field.

  // Lua 47: no dedicated server here.
  // Lua 48
  inst._complete = false;
  // Lua 49
  inst.ListenForEvent('randdirty', () => OnRandDirty(inst));

  // Lua 52-56: the master simulation.
  // Lua 58: SetCanSleep(false) is the definition's alwaysActive.
  // Lua 59
  inst.persists = false;

  // Lua 61
  const delay = 0.1 + Math.random() * 0.2;
  // Lua 62
  inst.DoTaskInTime(delay, OnInitRand);
  // Lua 63
  inst.DoTaskInTime(delay + 1, inst => inst.remove());

  // Lua 65
  return inst;
}

/** Lua 68: Prefab("thunder_close", fn), spawned through WorldFx. */
export function thunderClosePrefab(): PrefabEntityDefinition<PrefabInstance> {
  return { fn: () => fn(), targetable: false, alwaysActive: true };
}
