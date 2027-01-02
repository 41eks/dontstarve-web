import {
  facingFromRotation,
  fourFacingFromRotation,
  sixFacingFromRotation,
  twoFacingFromRotation,
} from '@dontstarve-web/animation/facing';
import { LazySignal, type ReadonlySignal } from '@dontstarve-web/signals';
import * as THREE from 'three';

/** Transform:SetTwoFaced, SetFourFaced, SetSixFaced and SetEightFaced. */
export type FacingMode = 2 | 4 | 6 | 8;

/** One FACING bit whatever the camera (0, Transform:SetNoFaced, is the clip's only view), or the view of a heading in degrees. */
export type FacingJson = { readonly facing: number } | { readonly faces: FacingMode; readonly rotation: number };

const VIEW = {
  2: twoFacingFromRotation,
  4: fourFacingFromRotation,
  6: sixFacingFromRotation,
  8: facingFromRotation,
} as const;

/**
 * How many views an entity has and the heading they are of, held by its Transform. The display follows it apart from the
 * sprite json and resolves it against the camera. It holds no signal until an entity first declares its facings.
 */
export class FacingState {
  private readonly state = new LazySignal<FacingJson | undefined>(undefined);
  /** Whether the heading is the Transform's own, as after Transform:Set*Faced. */
  private turns = false;

  get json(): ReadonlySignal<FacingJson | undefined> {
    return this.state;
  }
  /** Runs `listener` once the entity first declares its facings; the returned stop cancels a pending one. */
  whenDeclared(listener: () => void): () => void {
    return this.state.whenDeclared(listener);
  }
  peek(): FacingJson | undefined {
    return this.state.value;
  }

  /** Transform:Set*Faced, 0 for SetNoFaced: from now on the views are of the Transform's heading. */
  setFaces(faces: 0 | FacingMode, rotation: number): void {
    this.turns = faces !== 0;
    this.write(faces === 0 ? { facing: 0 } : { faces, rotation });
  }
  /** The Transform turned. */
  turn(rotation: number): void {
    const json = this.state.value;
    if (this.turns && json && 'faces' in json) {
      this.write({ faces: json.faces, rotation });
    }
  }
  /** A facing that does not follow the Transform's heading, such as a parented entity's, drawn at its parent's. */
  declare(json: FacingJson): void {
    this.turns = false;
    this.write(json);
  }

  private write(json: FacingJson): void {
    const last = this.state.value;
    const same =
      last !== undefined &&
      ('faces' in json
        ? 'faces' in last && last.faces === json.faces && last.rotation === json.rotation
        : 'facing' in last && last.facing === json.facing);
    if (!same) {
      this.state.set(json);
    }
  }
}

const cameraDirection = new THREE.Vector3();

/** The FACING bit `json` shows to a camera with this rotation; undefined for a heading while there is no camera. */
export function resolveFacing(json: FacingJson, camera: THREE.Quaternion | undefined): number | undefined {
  if ('facing' in json) {
    return json.facing;
  }
  if (!camera) {
    return undefined;
  }
  const { x, z } = cameraDirection.set(0, 0, -1).applyQuaternion(camera);
  return VIEW[json.faces](json.rotation, THREE.MathUtils.radToDeg(Math.atan2(-z, -x)));
}
