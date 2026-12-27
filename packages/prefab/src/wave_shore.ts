import { SpriteState } from '@dontstarve-web/display';
import { DEGREES } from '../../behaviours/src/simutil';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { OCEAN_WAVES, backgroundMeshOrder } from './animSortOrder';
import { animationFrameRates, animationLengths } from './animationTimings';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { TILE_SIZE, WORLD_SCALE } from './tile';
import { isLandTile, isOceanTile } from './turfMap';
import { LuaMath } from './util';
import type { PrefabWorldContext } from './worldContext';

export const WAVE_SHORE_ID = 'wave_shore' as const;

/** Lua 1-4 */
const ART = { archive: 'wave_shore.zip', bank: 'wave_shore' } as const;
const LENGTHS = animationLengths(ART.archive);
const FRAME_RATES = animationFrameRates(ART.archive);

/** TUNING.OCEAN_SHADER.WAVE_TINT_AMOUNT */
const WAVE_TINT_AMOUNT = 0.8;

/** Lua 6-7 */
const small = ['idle_small', 'idle_small2', 'idle_small3', 'idle_small4'] as const;
const smallsize = small.length;

/** TheWorld as the wave reads it: TheWorld.Map's tiles. */
export type WaveShoreWorld = Required<Pick<PrefabWorldContext, 'groundMap'>>;

export class WaveShoreInstance extends PrefabInstance {
  /** Lua 65: `inst.SetAnim`, which wavemanager.lua calls once the wave has its position and rotation. */
  SetAnim!: () => void;
}

/** Lua 9-33 */
function SetAnim(inst: WaveShoreInstance, world: WaveShoreWorld): void {
  // Lua 10
  const { x: ex, y: ey, z: ez } = inst.getPosition();
  // Lua 11
  const bearing = -(inst.rotation + 90) * DEGREES;

  // Lua 13
  const map = world.groundMap;
  // Lua 14-17: the tiles one DST unit away, 45 and 90 degrees to each side.
  const tileAt = (angle: number): number =>
    map.tileIdAtCell(
      ...map.tileCoordsAtPoint({ x: ex + WORLD_SCALE * Math.cos(angle), z: ez + WORLD_SCALE * Math.sin(angle) }),
    );
  const r45 = tileAt(bearing - 0.25 * Math.PI);
  const r90 = tileAt(bearing - 0.5 * Math.PI);
  const l45 = tileAt(bearing + 0.25 * Math.PI);
  const l90 = tileAt(bearing + 0.5 * Math.PI);

  // Lua 19-20
  const left = isLandTile(l45) && isOceanTile(l90);
  const right = isLandTile(r45) && isOceanTile(r90);

  if (left && right) {
    // Lua 23
    inst.AnimState.PlayAnimation('idle_big', false);
  } else if (left) {
    // Lua 25-26
    inst.setPosition(
      ex - 0.5 * TILE_SIZE * Math.cos(bearing - 0.5 * Math.PI),
      ey,
      ez - 0.5 * TILE_SIZE * Math.sin(bearing - 0.5 * Math.PI),
    );
    inst.AnimState.PlayAnimation('idle_med', false);
  } else if (right) {
    // Lua 28-29
    inst.setPosition(
      ex + 0.5 * TILE_SIZE * Math.cos(bearing - 0.5 * Math.PI),
      ey,
      ez + 0.5 * TILE_SIZE * Math.sin(bearing - 0.5 * Math.PI),
    );
    inst.AnimState.PlayAnimation('idle_med', false);
  } else {
    // Lua 31
    inst.AnimState.PlayAnimation(small[LuaMath.random(1, smallsize) - 1]!, false);
  }
}

/** Lua 35-68 */
function fn(world: WaveShoreWorld): WaveShoreInstance {
  // Lua 36: CreateEntity(), as the wave's own instance class; its art lies OnGround and does not face the camera.
  const inst = new WaveShoreInstance(WAVE_SHORE_ID, new SpriteState({ name: '', none: true }));
  // Lua 37: AddTransform is part of PrefabInstance construction. Lua 38: AddAnimState, on the logical clock of the
  // wave's anim.bin, which pushes animover whether or not the art is drawn.
  const playback = new AnimPlayback(LENGTHS, event => inst.PushEvent(event), FRAME_RATES);
  inst.AnimState.BindPlayback(playback);
  inst.onRemove(() => playback.dispose());

  // Lua 41
  inst.addTag('CLASSIFIED');

  // Lua 43
  inst.AnimState.SetOceanBlendParams(WAVE_TINT_AMOUNT);
  // Lua 44-45: SetBuild("wave_shore") and SetBank("wave_shore") are the definition's assets.
  // Lua 46
  inst.AnimState.PlayAnimation('idle_small', false);
  // Lua 47-49: OnGround, LAYER_BACKGROUND and ANIM_SORT_ORDER.OCEAN_WAVES.
  inst.sprite.setGround(0);
  inst.sprite.setMeshOrder(backgroundMeshOrder(OCEAN_WAVES));

  // Lua 51-54
  inst.addTag('FX');
  inst.addTag('NOCLICK');
  inst.addTag('NOBLOCK');
  inst.addTag('ignorewalkableplatforms');

  // Not ported (Lua 56-58): TheNet:GetIsClient() is false; there is one simulation. inst.entity:AddClientSleepable()

  // Lua 60
  inst.OnEntitySleep = wave => wave.remove();
  // Lua 61
  inst.ListenForEvent('animover', () => inst.remove());

  // Lua 63
  inst.persists = false;

  // Lua 65
  inst.SetAnim = () => SetAnim(inst, world);

  // Lua 67
  return inst;
}

/** Lua 70 */
export function waveShorePrefabs(
  world: WaveShoreWorld,
): Readonly<Record<typeof WAVE_SHORE_ID, PrefabEntityDefinition<WaveShoreInstance>>> {
  return {
    [WAVE_SHORE_ID]: {
      fn: () => fn(world),
      assets: { animationArchive: ART.archive, buildArchives: [ART.archive], bank: ART.bank },
      targetable: false,
    },
  };
}

export const waveShoreRegistration = {
  create: waveShorePrefabs,
  families: { waveShores: definePrefabIds([], [WAVE_SHORE_ID]) },
};
