import { SpriteState, type VfxJson } from '@dontstarve-web/display';
import { PrefabInstance } from './prefabInstance';

/** torchfire.lua master_postinit: fx_offset is the FollowSymbol y offset, in animation pixels (y grows down). */
export const TORCH_FIRE_OFFSET_Y = -110;

const int = (r: number, g: number, b: number, a: number) => [r / 255, g / 255, b / 255, a / 255] as const;
const SMOKE_MAX_SCALE = 1.25;
const FIRE_MAX_SCALE = 3;

/**
 * torchfire.lua common_postinit: the VFXEffect's smoke and fire emitters, their envelopes, EmitterManager rates and
 * emit_fn.
 */
export const TORCH_FIRE_VFX: VfxJson = {
  emitters: [
    {
      texture: 'fx/smoke.tex',
      maxParticles: 64,
      maxLifetime: 0.7,
      blendMode: 'premultiplied',
      uvFrameWidth: 0.25,
      sortOffset: 1,
      colourEnvelope: [
        [0, int(35, 32, 30, 0)],
        [0.3, int(35, 32, 30, 100)],
        [0.55, int(30, 30, 30, 28)],
        [1, int(30, 30, 30, 0)],
      ],
      scaleEnvelope: [
        [0, [SMOKE_MAX_SCALE * 0.4, SMOKE_MAX_SCALE * 0.4]],
        [0.5, [SMOKE_MAX_SCALE * 0.6, SMOKE_MAX_SCALE * 0.6]],
        [0.65, [SMOKE_MAX_SCALE * 0.9, SMOKE_MAX_SCALE * 0.9]],
        [1, [SMOKE_MAX_SCALE, SMOKE_MAX_SCALE]],
      ],
      // smoke_num_particles_to_emit = -50 is the start delay.
      particlesPerSecond: 80,
      initialCount: -50,
      sphereRadius: 0.05,
      velocity: [0, 0.05, 0],
      velocitySpread: [0.01, 0, 0.01],
      lifetime: [0.9, 0.1],
    },
    {
      texture: 'fx/torchfire.tex',
      maxParticles: 64,
      maxLifetime: 0.3,
      blendMode: 'additive',
      uvFrameWidth: 0.25,
      sortOffset: 2,
      colourEnvelope: [
        [0, int(187, 111, 60, 128)],
        [0.49, int(187, 111, 60, 128)],
        [0.5, int(255, 255, 0, 128)],
        [0.51, int(255, 30, 56, 128)],
        [0.75, int(255, 30, 56, 128)],
        [1, int(255, 7, 28, 0)],
      ],
      scaleEnvelope: [
        [0, [FIRE_MAX_SCALE * 0.5, FIRE_MAX_SCALE]],
        [1, [FIRE_MAX_SCALE * 0.5 * 0.5, FIRE_MAX_SCALE * 0.5]],
      ],
      particlesPerSecond: 40,
      initialCount: 1,
      sphereRadius: 0.05,
      velocity: [0, 0, 0],
      velocitySpread: [0.01, 0, 0.01],
      lifetime: [0.9, 0.1],
    },
  ],
};

/**
 * SpawnPrefab("torchfire") on what burns, as torch.lua's onequip and IgniteTossed place it: its child, at `symbol`. The torch
 * declares the light that torchfire_common.lua's CreateLight and AttachLightTo give the burning entity.
 */
export function spawnTorchfire(target: PrefabInstance, symbol: string): PrefabInstance {
  const inst = new PrefabInstance(
    'torchfire',
    new SpriteState({ name: '', none: true, vfx: TORCH_FIRE_VFX }),
    undefined,
    target.status,
  );
  inst.addTag('FX');
  // Not ported (Lua torchfire_common.lua 80-81): the "dontstarve/wilson/torch_LP" loop.
  inst.persists = false;
  target.AddChild(inst);
  inst.AddFollower().FollowSymbol(target, symbol, 0, TORCH_FIRE_OFFSET_Y, 0);
  return inst;
}
