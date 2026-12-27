import * as THREE from 'three';
import { expect, it } from 'vitest';
import { InstanceAttributes } from '../src/instanceAttributes';
import { SpriteCameraView, createSpriteSpatial } from '../src/instancedSpriteOrder';

it('uploads only changed instance values and keeps update ranges WebGL has not consumed', () => {
  const attribute = new THREE.BufferAttribute(new Float32Array(8), 2);
  const writer = new InstanceAttributes();

  writer.begin();
  writer.write(attribute, 1, [1, 2]);
  writer.flush();
  expect(attribute.updateRanges).toEqual([{ start: 2, count: 2 }]);

  // An unchanged write produces no range; the pending one survives untouched.
  writer.begin();
  writer.write(attribute, 1, [1, 2]);
  writer.flush();
  expect(attribute.version).toBe(1);
  expect(attribute.updateRanges).toEqual([{ start: 2, count: 2 }]);

  // A new write merges with the range still waiting for upload.
  writer.begin();
  writer.write(attribute, 3, [0, 5]);
  writer.flush();
  expect(attribute.updateRanges).toEqual([{ start: 2, count: 6 }]);
  expect(Array.from(attribute.array)).toEqual([0, 0, 1, 2, 0, 0, 0, 5]);
});

it('projects a camera-facing billboard to the screen rectangle its four corners cover', () => {
  const camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.5, 500);
  camera.position.set(4, 25, 30);
  camera.lookAt(-2, 0, 3);
  camera.updateMatrixWorld();
  const view = new SpriteCameraView();
  view.update(camera);
  // A flipped (scale x < 0) billboard on a root scaled by 1.5, as an entity's visual placed by placeSprite.
  const foot = new THREE.Vector3(1, 0, 4);
  const placement = {
    matrix: new THREE.Matrix4().compose(foot, new THREE.Quaternion(), new THREE.Vector3(1.5, 1.5, 1.5)),
    scale: new THREE.Vector3(-1.2, 1.2, 1),
    facesCamera: true,
    version: 1,
  };
  const frame = { minX: -0.5, minY: 0, maxX: 0.8, maxY: 2, width: 1.3, height: 2 };
  const bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  expect(view.screenBounds(createSpriteSpatial(frame), placement, bounds)).toBe(true);

  // SPRITE_PLACEMENT_VERTEX: the frame corner scaled by the visual, turned to face the camera, then placed.
  const turn = new THREE.Matrix4().extractRotation(camera.matrixWorld);
  const corners = [
    [frame.minX, frame.minY],
    [frame.maxX, frame.minY],
    [frame.minX, frame.maxY],
    [frame.maxX, frame.maxY],
  ].map(([x, y]) =>
    new THREE.Vector3(x * placement.scale.x, y * placement.scale.y, 0)
      .applyMatrix4(turn)
      .applyMatrix4(placement.matrix)
      .project(camera),
  );
  const close = (value: number, expected: number) => expect(Math.abs(value - expected)).toBeLessThan(2e-3);
  close(bounds.minX, Math.min(...corners.map(c => c.x)));
  close(bounds.maxX, Math.max(...corners.map(c => c.x)));
  close(bounds.minY, Math.min(...corners.map(c => c.y)));
  close(bounds.maxY, Math.max(...corners.map(c => c.y)));
});
