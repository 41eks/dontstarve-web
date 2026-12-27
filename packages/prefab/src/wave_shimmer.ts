import { AnimPlayback } from '../../componets/src/animPlayback';
import { OCEAN_WAVES, backgroundMeshOrder } from './animSortOrder';
import { animationFrameRates, animationLengths } from './animationTimings';
import { CreateEntity, type PrefabEntityDefinition, type PrefabInstance } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';

/** TUNING.OCEAN_SHADER.WAVE_TINT_AMOUNT */
const WAVE_TINT_AMOUNT = 0.8;

/** Lua 1-8, and the SetBuild and SetBank of each fn. Not ported: wave_shimmer_flood and wave_hurricane, which nothing here draws. */
const ART = {
  wave_shimmer: { archive: 'wave_shimmer.zip', bank: 'shimmer' },
  wave_shimmer_med: { archive: 'wave_shimmer_med.zip', bank: 'shimmer' },
  wave_shimmer_deep: { archive: 'wave_shimmer_deep.zip', bank: 'shimmer_deep' },
} as const;
export type WaveShimmerId = keyof typeof ART;
export const WAVE_SHIMMER_IDS = ['wave_shimmer', 'wave_shimmer_med', 'wave_shimmer_deep'] as const;

const TIMINGS = {
  wave_shimmer: timings('wave_shimmer.zip'),
  wave_shimmer_med: timings('wave_shimmer_med.zip'),
  wave_shimmer_deep: timings('wave_shimmer_deep.zip'),
};
function timings(archive: (typeof ART)[WaveShimmerId]['archive']) {
  return { lengths: animationLengths(archive), frameRates: animationFrameRates(archive) };
}

/** Lua 10-38. `prefab` picks the clip lengths of the bank the caller sets. */
function commonfn(prefab: WaveShimmerId): PrefabInstance {
  // Lua 11
  const inst = CreateEntity();

  // Lua 13: AddTransform is part of PrefabInstance construction. Lua 14: AddAnimState, on the logical clock of the
  // prefab's anim.bin, which pushes animover whether or not the art is drawn.
  const { lengths, frameRates } = TIMINGS[prefab];
  const playback = new AnimPlayback(lengths, event => inst.PushEvent(event), frameRates);
  inst.AnimState.BindPlayback(playback);
  inst.onRemove(() => playback.dispose());

  // Lua 17
  inst.addTag('CLASSIFIED');

  // Lua 19
  inst.AnimState.SetOceanBlendParams(WAVE_TINT_AMOUNT);
  // Lua 20-21: SetLayer(LAYER_BACKGROUND) and SetSortOrder(ANIM_SORT_ORDER.OCEAN_WAVES). Ground layers share group order
  // 0 and sort by mesh order; the shimmer still faces the camera.
  inst.sprite.setGround(0, false);
  inst.sprite.setMeshOrder(backgroundMeshOrder(OCEAN_WAVES));

  // Lua 23-26
  inst.addTag('FX');
  inst.addTag('NOCLICK');
  inst.addTag('NOBLOCK');
  inst.addTag('ignorewalkableplatforms');

  // Not ported (Lua 28-30): TheNet:GetIsClient() is false; there is one simulation. inst.entity:AddClientSleepable()

  // Lua 32
  inst.OnEntitySleep = wave => wave.remove();
  // Lua 33
  inst.ListenForEvent('animover', () => inst.remove());

  // Lua 35
  inst.persists = false;

  // Lua 37
  return inst;
}

/** Lua 40-46 */
function shallowfn(): PrefabInstance {
  const inst = commonfn('wave_shimmer');
  // Lua 42-43: SetBuild("wave_shimmer") and SetBank("shimmer") are the definition's assets.
  inst.AnimState.PlayAnimation('idle', false);
  return inst;
}

/** Lua 48-54 */
function medfn(): PrefabInstance {
  const inst = commonfn('wave_shimmer_med');
  // Lua 50-51: SetBuild("wave_shimmer_med") and SetBank("shimmer") are the definition's assets.
  inst.AnimState.PlayAnimation('idle', false);
  return inst;
}

/** Lua 56-62 */
function deepfn(): PrefabInstance {
  const inst = commonfn('wave_shimmer_deep');
  // Lua 58-59: SetBuild("wave_shimmer_deep") and SetBank("shimmer_deep") are the definition's assets.
  inst.AnimState.PlayAnimation('idle', false);
  return inst;
}

// Not ported (Lua 64-70): nothing in the source spawns wave_shimmer_flood.
// function floodfn(): PrefabInstance {
//   const inst = commonfn('wave_shimmer_flood');
//   // Lua 66: inst.AnimState:SetBuild( "wave_shimmer_flood" )
//   // Lua 67: inst.AnimState:SetBank( "wave_shimmer_flood" )
//   // Lua 68: inst.AnimState:PlayAnimation( "idle", false )
//   inst.AnimState.PlayAnimation('idle', false);
//   return inst;
// }

function define(prefab: WaveShimmerId, fn: () => PrefabInstance): PrefabEntityDefinition<PrefabInstance> {
  const { archive, bank } = ART[prefab];
  return { fn, assets: { animationArchive: archive, buildArchives: [archive], bank }, targetable: false };
}

/** Lua 72-75 */
export function waveShimmerPrefabs(): Readonly<Record<WaveShimmerId, PrefabEntityDefinition<PrefabInstance>>> {
  return {
    wave_shimmer: define('wave_shimmer', shallowfn),
    wave_shimmer_med: define('wave_shimmer_med', medfn),
    wave_shimmer_deep: define('wave_shimmer_deep', deepfn),
  };
}

export const waveShimmerRegistration = {
  create: waveShimmerPrefabs,
  families: { waveShimmers: definePrefabIds([], WAVE_SHIMMER_IDS) },
};
