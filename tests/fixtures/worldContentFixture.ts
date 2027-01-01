import { createTestWorldSources } from './worldSources';
export { createTestWorldSources };
import { Quaternion } from 'three';
import { bindWorldContent, type WorldContentEnvironment } from '../../packages/signals/src';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import type { Object3D } from 'three';
import { prefabDisplay } from '../../packages/display/src/prefabDisplay';
import { prefabInstance, type PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import type { Pickable } from '../../packages/prefab/src/components/pickable';
import type { Burnable } from '../../packages/componets/src/burnable';
import type { Propagator } from '../../packages/componets/src/propagator';
import type { LootDropper } from '../../packages/componets/src/lootdropper';
import type { Witherable } from '../../packages/componets/src/witherable';
import type { Growable } from '../../packages/componets/src/growable';
import type { SimpleMagicGrower } from '../../packages/componets/src/simplemagicgrower';

/** A pickable plant prefab's inst as these tests reach it: the components every one adds, and those only some add. */
export type TestPlantInstance = PrefabInstance & {
  readonly components: PrefabInstance['components'] & {
    pickable: Pickable;
    burnable: Burnable;
    propagator: Propagator;
    lootdropper?: LootDropper;
    witherable?: Witherable;
    growable?: Growable;
    simplemagicgrower?: SimpleMagicGrower;
  };
};

export function plantInstance(model: Object3D): TestPlantInstance {
  const instance = prefabInstance(model);
  // A burnt plant has lost its components but is still the plant's inst, so only the inst itself is checked.
  if (!instance) {
    throw new Error(`No inst for ${model.name}`);
  }
  return instance as TestPlantInstance;
}

/** Bind representative world sources as the current world. */
export function bindTestWorld(tickingarea?: WorldContentEnvironment['tickingarea']) {
  const sources = { ...createTestWorldSources(), tickingarea };
  const {
    season,
    snowLevel,
    cycle,
    cycles,
    nightmarephase,
    moon,
    playerpositions,
    camerarotation,
    isacidraining,
    temperature,
  } = sources;
  let release = () => {};
  /** Makes this the running world again, in a test that has built another one since. */
  const bind = () => {
    release = bindWorldContent(sources);
    boundCamera = camerarotation;
  };
  bind();
  /** Leaves the test in a plain world, as resetTheWorld.ts starts it, if this one is still running. */
  const unbind = () => {
    if (boundCamera === camerarotation) {
      boundCamera = undefined;
      release();
      bindWorldContent(createTestWorldSources());
    }
  };
  return {
    season,
    snowLevel,
    cycle,
    cycles,
    nightmarephase,
    moon,
    playerpositions,
    camerarotation,
    isacidraining,
    temperature,
    tickingarea,
    bind,
    unbind,
  };
}

let boundCamera: ReturnType<typeof createTestWorldSources>['camerarotation'] | undefined;

/**
 * The scene's publishCameraRotation for a test frame: the bound world's camera takes the rotation when it differs, and
 * the billboards following it turn. Without a bound world there is no camera to turn, as in a standalone game context.
 */
export function publishTestCamera(rotation: Quaternion): void {
  if (boundCamera && !boundCamera.value.equals(rotation)) {
    boundCamera.set(rotation.clone());
  }
}

/**
 * Bind a world for a test that only turns its camera: displays created after this face the rotation `turn` publishes,
 * as the scene publishes TheCamera's rotation when it turns.
 */
export function bindTestCamera() {
  const world = bindTestWorld();
  return {
    turn: (rotation: Quaternion) => {
      world.camerarotation.set(rotation.clone());
    },
    unbind: world.unbind,
  };
}

/** A frame advances the scheduler before the manager samples it. */
export function tickWorld(
  displays: { update(dt: number): void },
  dt: number,
  quaternion: import('three').Quaternion,
): void {
  scheduler.advance(dt);
  publishTestCamera(quaternion);
  displays.update(dt);
}

/** A spawned entity exists at once; a test that inspects its drawn clips first lets its display load the art. */
export async function drawn<T extends Object3D>(model: T | Promise<T>): Promise<T> {
  const entity = await model;
  await prefabDisplay(entity)?.artLoaded();
  return entity;
}
