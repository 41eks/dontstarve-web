import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import {
  ScenePainter,
  type PainterBounds,
  type PainterEntry,
  type PainterPage,
  type PainterPass,
} from '../src/scenePainter';

type TestPage = PainterPage & { version: number; boundsVersion: number; entries: PainterEntry[] };

function page(id: number, ...keys: number[]): TestPage {
  return { id, version: 0, boundsVersion: 0, entries: keys.map(key => ({ key })) };
}

/** A small square around `x`, `y` in normalized device coordinates. */
const at = (x: number, y: number): PainterBounds => ({
  minX: x - 0.05,
  minY: y - 0.05,
  maxX: x + 0.05,
  maxY: y + 0.05,
});

function placed(id: number, ...sprites: [key: number, bounds: PainterBounds][]): TestPage {
  return { id, version: 0, boundsVersion: 0, entries: sprites.map(([key, bounds]) => ({ key, bounds })) };
}

/** World x and y are normalized device coordinates. */
function screenCamera(): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  return camera;
}

/** An ordinary billboard's render group: a `size` square at `x`, `y`. */
function billboard(x: number, y: number, size: number): THREE.Group {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size));
  mesh.position.set(x, y, 0);
  group.add(mesh);
  group.updateMatrixWorld();
  return group;
}

it("cuts each page where another pass's sprite or a billboard comes between, and keeps an unchanged cut", () => {
  const painter = new ScenePainter(new THREE.Scene());
  const camera = screenCamera();
  const plants: PainterPass = { drawSegments: vi.fn() },
    fires: PainterPass = { drawSegments: vi.fn() };
  // Without bounds every sprite covers the whole screen; so does a billboard as large as the screen.
  const grass = page(0, 1, 2, 2, 5, 6),
    fire = page(1, 3);
  const billboards = { keys: [5.5, 7], groups: [billboard(0, 0, 3), billboard(0, 0, 3)] };
  painter.collect(plants, [grass]);
  painter.collect(fires, [fire]);
  painter.setOrdinarySprites(billboards);
  painter.order(camera);
  // The fire (3) cuts the grass after its third sprite; the billboard at 5.5 cuts it again. The one at 7 is past it.
  expect(vi.mocked(plants.drawSegments).mock.calls[0][1].get(grass)).toEqual([
    { start: 0, end: 3, key: 1 },
    { start: 3, end: 4, key: 5 },
    { start: 4, end: 5, key: 6 },
  ]);
  expect(vi.mocked(fires.drawSegments).mock.calls[0][1].get(fire)).toEqual([{ start: 0, end: 1, key: 3 }]);

  // Nothing moved: the same segments are handed back without ordering again.
  const sort = vi.spyOn(Array.prototype, 'sort');
  painter.collect(plants, [grass]);
  painter.collect(fires, [fire]);
  painter.setOrdinarySprites(billboards);
  painter.order(camera);
  expect(sort).not.toHaveBeenCalled();
  expect(vi.mocked(plants.drawSegments).mock.calls[1][1]).toBe(vi.mocked(plants.drawSegments).mock.calls[0][1]);
  sort.mockRestore();
});

it('batches interleaved pages and billboards that do not overlap, and keeps far-to-near order where they do', () => {
  const painter = new ScenePainter(new THREE.Scene());
  const camera = screenCamera();
  const items: PainterPass = { drawSegments: vi.fn() };
  // Logs and twigs alternate in depth across the screen, as dropped items do. The last log (key 7) lies on the second
  // twig (key 4) and is nearer, so it must be drawn after the twigs; nothing else overlaps.
  const logs = placed(0, [1, at(-0.8, 0)], [3, at(-0.4, 0)], [5, at(0, 0)], [7, at(-0.19, 0.51)]);
  const twigs = placed(1, [2, at(-0.6, 0.5)], [4, at(-0.2, 0.5)], [6, at(0.5, 0.5)]);
  // A billboard between them in depth at the bottom of the screen, and one out of view: neither touches an item.
  painter.collect(items, [logs, twigs]);
  painter.setOrdinarySprites({ keys: [4.5, 2.5], groups: [billboard(0, -0.8, 0.2), billboard(5, 5, 0.2)] });
  painter.order(camera);
  const segments = vi.mocked(items.drawSegments).mock.calls[0][1];
  // The first three logs are one batch, drawn first; all twigs are the next; the last log starts a batch after them.
  expect(segments.get(logs)).toEqual([
    { start: 0, end: 3, key: 1 },
    { start: 3, end: 4, key: 7 },
  ]);
  expect(segments.get(twigs)).toEqual([{ start: 0, end: 3, key: 2 }]);

  // A billboard on the second twig and behind it in depth: the twigs after it start a batch drawn after it.
  painter.collect(items, [logs, twigs]);
  painter.setOrdinarySprites({ keys: [3.5], groups: [billboard(-0.2, 0.5, 0.2)] });
  painter.order(camera);
  expect(vi.mocked(items.drawSegments).mock.calls[1][1].get(twigs)).toEqual([
    { start: 0, end: 1, key: 2 },
    { start: 1, end: 3, key: 4 },
  ]);

  // With the camera moved so the last log no longer lies on a twig, the logs are one batch.
  logs.entries[3] = { key: 7, bounds: at(0.7, -0.7) };
  logs.boundsVersion++;
  painter.collect(items, [logs, twigs]);
  painter.setOrdinarySprites({ keys: [], groups: [] });
  painter.order(camera);
  expect(vi.mocked(items.drawSegments).mock.calls[2][1].get(logs)).toEqual([{ start: 0, end: 4, key: 1 }]);
});
