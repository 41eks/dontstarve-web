import { SpriteState, type VfxJson } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { PrefabInstance } from './prefabInstance';
import type { PlayerInstance } from './player_common';

/** scheduler's TheSim:GetTickTime(). */
const TICK_TIME = 1 / 30;
const int = (r: number, g: number, b: number, a: number) => [r / 255, g / 255, b / 255, a / 255] as const;
const unitRand = () => Math.random() * 2 - 1;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Lua 42: sparkle_max_scale. */
const SPARKLE_MAX_SCALE = 0.5;
/** Lua 58: MAX_LIFETIME. */
const MAX_LIFETIME = 0.75;
/** Lua 66-67: the frames of the texture, the last of which is the gear. */
const FRAMES = 5;

/** Lua 153-159: low_pps and high_pps by the owner's age_state. */
const PARTICLES_PER_SECOND = { old: [3, 6], normal: [2, 3], young: [1, 1] } as const;

/** Lua 136-172: the emitter's function, with its last_pos: how many particles this tick adds. */
function EmitterFn(owner: PrefabInstance): () => number {
  const last_pos = owner.getPosition().clone();
  return () => {
    // Lua 138: the attack state plays the three pocketwatch_atk clips, also once its attack tag is off.
    if (owner.sg?.hasStateTag('attack') || owner.sg?.stateName === 'attack') {
      return 0;
    }
    const position = owner.getPosition();
    // Lua 139-141
    const move = Math.min(1, (position.distanceTo(last_pos) / dstUnitsToWorld(1)) * 6);
    // Lua 143-149
    const [low_pps, high_pps] =
      PARTICLES_PER_SECOND[(owner as { readonly age_state?: PlayerInstance['age_state'] }).age_state ?? 'young'];
    // Lua 151
    const per_tick = lerp(low_pps * TICK_TIME, high_pps * TICK_TIME, move);
    // Lua 153
    last_pos.copy(position);
    // Lua 155
    return per_tick * Math.random() * 2;
  };
}

/** Lua 60-86: `local function emit_sparkle_fn`: the frame turns from upright or upside down, a gear faster. */
function sparkleSpin(image_index: number): readonly [angle: number, ang_vel: number] {
  // Lua 68-70
  const is_gear = image_index === FRAMES - 1;
  const ang_vel = is_gear ? (Math.random() < 0.5 ? 11 : -11) + unitRand() * 2 : unitRand() * 5;
  return [Math.random() < 0.5 ? 180 : 0, ang_vel];
}

/** Lua 88-176: the VFXEffect of `local function fn`, its envelopes (Lua 24-55) and EmitterManager tick. */
function PocketWatchWeaponVfx(owner: PrefabInstance): VfxJson {
  return {
    emitters: [
      {
        texture: 'fx/pocketwatch.tex',
        maxParticles: 256,
        maxLifetime: MAX_LIFETIME,
        blendMode: 'premultiplied',
        uvFrameWidth: 1 / FRAMES,
        sortOffset: 1,
        // Not ported (Lua 124, 126): EnableBloomPass, and SetDragCoefficient(0, .03), which a 0.75 s particle hardly shows.
        colourEnvelope: [
          [0, int(10, 10, 10, 100)],
          [0.1, int(10, 10, 10, 200)],
          [0.4, int(10, 10, 10, 180)],
          [0.5, int(10, 10, 10, 200)],
          [0.9, int(10, 10, 10, 100)],
          [1, int(10, 10, 10, 0)],
        ],
        scaleEnvelope: [
          [0, [SPARKLE_MAX_SCALE * 0.5, SPARKLE_MAX_SCALE * 0.5]],
          [0.25, [SPARKLE_MAX_SCALE, SPARKLE_MAX_SCALE]],
          [0.6, [SPARKLE_MAX_SCALE, SPARKLE_MAX_SCALE]],
          [1, [SPARKLE_MAX_SCALE * 0.5, SPARKLE_MAX_SCALE * 0.5]],
        ],
        particlesPerSecond: 0,
        particlesPerTick: EmitterFn(owner),
        initialCount: 0,
        sphereRadius: 0.15,
        velocity: [0, 0.05, 0],
        velocitySpread: [0.005, 0.004, 0.005],
        lifetime: [0.9, 0.1],
        spin: sparkleSpin,
      },
    ],
  };
}

/** SpawnPrefab("pocketwatch_weapon_fx") as pocketwatch_weapon.lua's TryStartFx places it: the owner's child, at swap_object. */
export function spawnPocketWatchWeaponFx(owner: PrefabInstance): PrefabInstance {
  const inst = new PrefabInstance(
    'pocketwatch_weapon_fx',
    new SpriteState({ name: '', none: true, vfx: PocketWatchWeaponVfx(owner) }),
    undefined,
    owner.status,
  );
  // Lua 94
  inst.addTag('FX');
  // Lua 98
  inst.persists = false;
  owner.AddChild(inst);
  inst.AddFollower().FollowSymbol(owner, 'swap_object', 15, 70, 0);
  return inst;
}
