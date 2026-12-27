import type * as THREE from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import type { PlayerInstance } from './player_common';
import { PrefabInstance, type EntityQuery, type PrefabEntityDefinition } from './prefabInstance';
import { GetSoundListenerPosition } from './sound';
import { SoundEmitter } from './soundEmitter';
import { TILE_SIZE } from './tile';
import type { WorldFx } from './world_fx';

/** prefabs/lightning.lua: the bolt `lightning`, which plays its thunder at the listener and removes itself. */
export const LIGHTNING_ID = 'lightning';

// Lua 1-4: assets, the animation of lightning.zip.
const LIGHTNING_ARCHIVE = 'lightning.zip';
// Lua 6: LIGHTNING_MAX_DIST_SQ = 140*140, in DST units.
const LIGHTNING_MAX_DIST_SQ = dstUnitsToWorld(140) ** 2;

/** Lua 8-43: `local function PlayThunderSound`. */
export function PlayThunderSound(lighting: PrefabInstance): void {
  // Lua 9: TheFocalPoint, where the listener hears from, always exists.
  if (!lighting.isValid()) {
    // Lua 10
    return;
  }

  // Lua 13
  const pos = lighting.getPosition();
  // Lua 14
  const pos0 = GetSoundListenerPosition();
  // Lua 15
  const diff = pos.clone().sub(pos0);
  // Lua 16
  const distsq = diff.lengthSq();

  // Lua 18
  const k = Math.max(0, Math.min(1, distsq / LIGHTNING_MAX_DIST_SQ));
  // Lua 19
  const intensity = Math.min(1, k * 1.1 * (k - 2) + 1.1);
  // Lua 20
  if (intensity <= 0) {
    // Lua 21
    return;
  }

  // Lua 24
  const minsounddist = dstUnitsToWorld(10);
  // Lua 25
  let normpos: THREE.Vector3 = pos;
  // Lua 26
  if (distsq > minsounddist * minsounddist) {
    // Lua 27-28: sound needs to be played closer to us if lightning is too far from player. diff is this function's
    // own copy, scaled in place.
    const normdiff = diff.multiplyScalar(minsounddist / Math.sqrt(distsq));
    // Lua 29
    normpos = pos0.clone().add(normdiff);
  }

  // Lua 32-42: a non-networked entity made only to play the sound at normpos and removed at once; its unnamed
  // one-shot outlives it (soundEmitter.ts), so the emitter alone plays it there.
  new SoundEmitter(normpos).PlaySound('dontstarve/rain/thunder_close', undefined, intensity);
}

/** A player StartFX shakes: player_common.lua's GetDistanceSqToInst and ShakeCamera. */
export type LightningViewer = Pick<PlayerInstance, 'GetDistanceSqToInst' | 'ShakeCamera'>;

/** TheWorld as lightning.lua reaches it: AllPlayers. */
export interface LightningWorld {
  AllPlayers(): readonly LightningViewer[];
}

/** Lua 45-57: `local function StartFX`. */
export function StartFX(inst: PrefabInstance, world: LightningWorld): void {
  // Lua 46
  for (const v of world.AllPlayers()) {
    // Lua 47
    const distSq = v.GetDistanceSqToInst(inst);
    // Lua 48
    const k = Math.max(0, Math.min(1, distSq / LIGHTNING_MAX_DIST_SQ));
    // Lua 49: --k * 0.8 * (k - 2) + 0.8
    const intensity = -(k - 1) * (k - 1) * (k - 1);

    // Lua 52
    if (intensity > 0) {
      // Not ported (Lua 53): the screen flash.
      //   v:ScreenFlash(intensity <= 0.05 and 0.05 or intensity)
      // Lua 54
      v.ShakeCamera('FULL', 0.7, 0.02, intensity / 3);
    }
  }
}

/** Lua 59-97: `local function fn`. `world` is TheWorld, a global in the Lua. */
export function fn(world: LightningWorld): PrefabInstance {
  // Lua 60-65; 73-75: bank and build lightning, clip anim.
  const inst = new PrefabInstance(LIGHTNING_ID, new SpriteState({ name: 'anim', billboard: true }));
  inst.AddSoundEmitter();

  // Lua 67
  inst.setScale(2, 2, 2);

  // Not ported (Lua 69): bloom is not rendered.
  //   inst.AnimState:SetBloomEffectHandle("shaders/anim.ksh")
  // Lua 70
  inst.sprite.setLightOverride(1);
  // Lua 75
  inst.AnimState.PlayAnimation('anim');

  // Lua 77: PlaySound("dontstarve/rain/thunder_close", nil, nil, true) is lightningPrefab's onSpawned: the emitter
  // places a sound as it starts, and the inst has its position only after fn.

  // Lua 79
  inst.addTag('FX');

  // Lua 82-84: no dedicated server here.
  inst.DoTaskInTime(0, PlayThunderSound);

  // Lua 92: --so we can use the position to affect the screen flash
  inst.DoTaskInTime(0, inst => StartFX(inst, world));

  // Lua 94: SetCanSleep(false) is lightningPrefab's alwaysActive.
  // Lua 95
  inst.persists = false;
  // Lua 96
  inst.DoTaskInTime(0.5, inst => inst.remove());

  // Lua 98
  return inst;
}

// Not ported (Lua 100-125): thunderfn, the `thunder` prefab weather.lua spawns for a strike without a bolt; weather's
// lightning is not ported.

/** Lua 128: Prefab("lightning", fn, assets), spawned through WorldFx. */
export function lightningPrefab(world: LightningWorld): PrefabEntityDefinition<PrefabInstance> {
  return {
    fn: () => fn(world),
    assets: { animationArchive: LIGHTNING_ARCHIVE, buildArchives: [LIGHTNING_ARCHIVE], bank: 'lightning' },
    // A one-shot that only plays its clip: the shared batches draw it, as world_fx.ts does its effects.
    assetOptions: { instancedAnimations: 'all' },
    targetable: false,
    alwaysActive: true,
    onSpawned: inst => inst.SoundEmitter!.PlaySound('dontstarve/rain/thunder_close'),
  };
}

const LIGHTNINGSTRIKE_CANT_TAGS = ['playerghost', 'INLIMBO'];
const LIGHTNINGSTRIKE_ONEOF_TAGS = ['lightningrod'];
const LIGHTNINGSTRIKE_SEARCH_RANGE = 40 * (TILE_SIZE / 4);

export interface LightningStrikeWorld {
  root: THREE.Object3D;
  /** TheSim for the rods around the strike. */
  sim: EntityQuery;
  fx: Pick<WorldFx, 'spawn'>;
}

/**
 * weather.lua OnSendLightningStrike (ms_sendlightningstrike): the first lightning rod within 40 units redirects the
 * strike to itself and receives `lightningstrike`; otherwise the bolt lands at `position`. lightningblocker,
 * playerlightningtarget, moonstorm lightning and StrikeLightningAtPoint's shock and fire are not ported.
 */
export function SendLightningStrike(world: LightningStrikeWorld, position: THREE.Vector3): THREE.Vector3 {
  const [rod] = world.sim.FindEntities(
    position,
    LIGHTNINGSTRIKE_SEARCH_RANGE,
    [],
    LIGHTNINGSTRIKE_CANT_TAGS,
    LIGHTNINGSTRIKE_ONEOF_TAGS,
  );
  const strike = rod ? rod.getPosition().clone() : position.clone();
  // SpawnPrefab("lightning") is placed after the rod has handled the event.
  rod?.PushEvent('lightningstrike', undefined);
  world.fx.spawn(LIGHTNING_ID, strike);
  return strike;
}
