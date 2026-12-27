import type * as THREE from 'three';
import type { WilsonAction } from './SGwilson.ts';
import type { PlayerAction } from './actionfns.ts';
import type { PointerRaycaster } from './pointerRaycaster.ts';
import type { PlayerActionPicker } from './playeractionpicker.ts';
import type { EventEmitter } from '../../signals/src/EventEmitter.ts';
import type { PlayerActionEvents } from './actionEvents.ts';

/** Services supplied by the application and prefab implementations to actions. */
export interface CursorLabel {
  show(text: string, button?: 'left' | 'right'): void;
  hide(): void;
  update(): void;
}

export interface ActionWorldContext {
  scene: THREE.Scene;
  camera: THREE.Camera;
  renderer: THREE.WebGLRenderer;
  ground: THREE.Object3D;
  player: THREE.Object3D;
  mouseActions?: PlayerActionPicker;
  actionEvents?: EventEmitter<PlayerActionEvents>;
  createCursorLabel?: (pointer: PointerRaycaster) => CursorLabel;
  /** Register an action update in the host's pre-physics phase; return its removal callback. */
  registerFrameTask?: (update: (dt: number) => void) => () => void;
}

export interface ActionLocomotor {
  readonly destination: THREE.Vector3 | undefined;
  goToPoint(point: THREE.Vector3): boolean;
  stop(): void;
}

export interface PlayerLocomotor extends ActionLocomotor {
  readonly bufferedAction: PlayerAction<WilsonAction> | undefined;
  PushAction(action: PlayerAction<WilsonAction>, submit: (action: PlayerAction<WilsonAction>) => boolean): boolean;
  RunInDirection(direction: THREE.Vector3): void;
  StopRunningInDirection(): void;
}
