import * as THREE from 'three';
import { expect, it } from 'vitest';
import {
  FACING,
  facingFromRotation,
  fourFacingFromRotation,
  groundFacing,
  sixFacingFromRotation,
  twoFacingFromRotation,
} from '../src/facing';

/** Where an inst moving along rotation R (forward cos R, -sin R) goes on screen, under the follow camera's basis. */
function screenDirection(rotation: number, heading: number): 'LEFT' | 'RIGHT' | 'UP' | 'DOWN' {
  const h = THREE.MathUtils.degToRad(heading),
    pitch = THREE.MathUtils.degToRad(42);
  const look = new THREE.Vector3(-Math.cos(pitch) * Math.cos(h), -Math.sin(pitch), -Math.cos(pitch) * Math.sin(h));
  const right = new THREE.Vector3(Math.cos(h + Math.PI / 2), 0, Math.sin(h + Math.PI / 2));
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.copy(look).multiplyScalar(-30);
  camera.quaternion.setFromRotationMatrix(
    new THREE.Matrix4().lookAt(new THREE.Vector3(), look, new THREE.Vector3().crossVectors(look, right).normalize()),
  );
  camera.updateMatrixWorld();
  const r = THREE.MathUtils.degToRad(rotation);
  const to = new THREE.Vector3(Math.cos(r), 0, -Math.sin(r)).project(camera);
  const from = new THREE.Vector3().project(camera);
  const x = to.x - from.x,
    y = to.y - from.y;
  return Math.abs(x) > Math.abs(y) ? (x > 0 ? 'RIGHT' : 'LEFT') : y > 0 ? 'UP' : 'DOWN';
}

it('faces two-, four-, six- and eight-faced insts the way they move on screen for any camera heading', () => {
  for (const heading of [0, 90, 180, -90]) {
    for (const rotation of [0, 90, 180, 270]) {
      const screen = screenDirection(rotation, heading);
      expect(fourFacingFromRotation(rotation, heading), `${rotation} at ${heading}`).toBe(FACING[screen]);
      expect(facingFromRotation(rotation, heading)).toBe(FACING[screen]);
      if (screen === 'LEFT' || screen === 'RIGHT') {
        expect(twoFacingFromRotation(rotation, heading)).toBe(FACING[screen]);
        expect(sixFacingFromRotation(rotation, heading)).toBe(FACING[screen]);
      }
    }
  }
});

it('faces eight-faced insts diagonally between their neighbours, and lays ground art out the other way round', () => {
  expect([45, 135, 225, 315].map(angle => facingFromRotation(angle - 90, 90))).toEqual([
    FACING.DOWNRIGHT,
    FACING.UPRIGHT,
    FACING.UPLEFT,
    FACING.DOWNLEFT,
  ]);
  expect(groundFacing(FACING.DOWN)).toEqual({ facing: FACING.DOWN, mirrored: false });
  expect(groundFacing(FACING.DOWNRIGHT)).toEqual({ facing: FACING.DOWNLEFT, mirrored: true });
  expect(groundFacing(FACING.LEFT)).toEqual({ facing: FACING.RIGHT, mirrored: false });
});
