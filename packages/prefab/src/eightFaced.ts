import { groundFacing, rotateFacing } from '@dontstarve-web/animation/facing';
import { createMemo, createRenderEffect, watchSignal, type ReadonlySignal } from '@dontstarve-web/signals';
import type { PrefabInstance } from './prefabInstance';

/**
 * Transform:SetEightFaced of OnGround art, which lies fixed in the world: the inst shows the drawing the camera heading
 * selects, turned by its Transform:SetRotation when `rotation` is given (rotation 0 otherwise). The eight idles are one
 * drawing turned against the camera's 45-degree steps, so the art keeps its look on screen as the camera turns.
 */
export function SetEightFaced(
  inst: PrefabInstance,
  cameraFacing: ReadonlySignal<number> | undefined,
  rotation?: ReadonlySignal<number>,
): void {
  if (!cameraFacing) {
    return;
  }
  // The facing only shapes the drawn entity, so the bridge follows the camera only while it is awake and resyncs when
  // it wakes.
  const awake = createMemo(() => inst.status.get() === 'active');
  let stopWatching: (() => void) | undefined;
  const facing = watchSignal(
    cameraFacing,
    stop => {
      stopWatching = stop;
    },
    awake,
  );
  const stopFacing = createRenderEffect(() => {
    const selected = facing.get();
    const drawn = groundFacing(rotation ? rotateFacing(selected, rotation.get()) : selected);
    inst.transform.facing.declare({ facing: drawn.facing });
    inst.sprite.setAnimScale(drawn.mirrored ? -1 : 1, 1);
  });
  inst.onRemove(() => {
    stopFacing();
    stopWatching?.();
    // Released after the bridge that reads it.
    awake.dispose();
  });
}
