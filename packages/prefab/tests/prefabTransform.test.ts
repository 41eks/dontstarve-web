import { bindTestCamera } from '../../../tests/fixtures/worldContentFixture';
import { Group, Quaternion, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { createMemo, createSignal } from '../../signals/src';
import { Transform } from '../src/transform';
import { createEmptyEntity, PrefabInstance } from '../src/prefabInstance';
import { SpriteState } from '../../display/src/spriteState';
import { TransformRoot } from '../../animation/src/transformRoot';
import { updateSceneMatrices } from '../../animation/src/matrixUpdates';
import { GetTileKeyAtPoint } from '../../componets/src/tileManager';
import { useTestTileMap } from '../../../tests/fixtures/tileMapFixture';
import { readFile } from 'node:fs/promises';
import { PrefabDisplay } from '../../display/src/prefabDisplay';
import { ArchiveSpriteAssets, createSharedArchiveSprite } from '../../animation/src/archiveSprite';

useTestTileMap();

const SYMBOL = 'swap_acidglob1';

/** A camera-facing archive sprite from the mirrored assets, which the display turns to the camera. */
async function drawnBillboard() {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  const assets = new ArchiveSpriteAssets();
  const drawn = await createSharedArchiveSprite(assets, {
    animationArchive: 'mushroom_tree_tall.zip',
    buildArchives: ['mushroom_tree_tall.zip'],
    bank: 'mushroom_tree',
    animation: 'idle_loop',
    loop: true,
  });
  return { assets, drawn };
}

it('owns position, scale and degree heading before display and preserves them across replacement displays', () => {
  const dirty = vi.fn(),
    transform = new Transform(dirty);
  const instance = new PrefabInstance('transform-only', new SpriteState({ name: '', none: true }), transform);
  const position = instance.position,
    scale = instance.scale;
  instance.setPosition(3, 0, 6);
  instance.setRotation(90);
  instance.setScale(2);
  expect(dirty).toHaveBeenCalledTimes(3);
  expect(dirty.mock.calls.every(([model]) => model === transform.model)).toBe(true);
  expect(instance.rotation).toBeCloseTo(90);
  expect(transform.model.rotation.y).toBeCloseTo(Math.PI / 2);
  const first = createEmptyEntity(instance.prefab, undefined, { instance });
  expect(first.display.model).toBe(transform.model);
  first.display.dispose();
  expect(transform.model.children).toHaveLength(0);
  const second = createEmptyEntity(instance.prefab, undefined, { instance });
  try {
    expect(second.display.model).toBe(first.display.model);
    expect(instance.position).toBe(position);
    expect(instance.scale).toBe(scale);
    expect(position.toArray()).toEqual([3, 0, 6]);
    expect(scale.toArray()).toEqual([2, 2, 2]);
    expect(instance.rotation).toBeCloseTo(90);
  } finally {
    second.display.dispose();
    instance.remove();
  }
});

it('only writes a position through the transform, which keeps the tile tracker and the entity root in step', () => {
  const transform = new Transform(),
    root = transform.model as TransformRoot;
  const tile = transform.tileTracker.tile,
    origin = tile.value;
  updateSceneMatrices(root);
  const typeChecked = () => {
    // @ts-expect-error A position is read-only; a direct write would miss the tracker and the dirty mark.
    transform.position.set(24, 0, 0);
    // @ts-expect-error As above.
    transform.position.x = 24;
    // @ts-expect-error Scale is written through setScale() for the same reason.
    transform.scale.set(2, 2, 2);
  };
  expect(typeChecked).toBeTypeOf('function');
  transform.copyPosition(new Vector3(24, 0, 0));
  expect(transform.position.x).toBe(24);
  expect(root.transformDirty).toBe(true);
  // Writes refresh the tile once per interval, not on each write.
  for (let write = 1; write < 60; write++) {
    expect(tile.value).toBe(origin);
    transform.copyPosition(new Vector3(24, 0, 0));
  }
  expect(tile.value).not.toBe(origin);
  transform.setPosition(0, 0, 0);
  expect(tile.value).not.toBe(origin);
  transform.tileTracker.sync();
  expect(tile.value).toBe(origin);
  transform.dispose();
});

it('gives every entity a TransformRoot and marks it after logical writes and a display-local change', () => {
  const transform = new Transform(),
    root = transform.model as TransformRoot;
  expect(root).toBeInstanceOf(TransformRoot);
  const point = new Group();
  root.add(point);
  updateSceneMatrices(root);
  expect(root.transformDirty).toBe(false);
  transform.setPosition(3, 0, 6);
  expect(root.transformDirty).toBe(true);
  updateSceneMatrices(root);
  expect(point.matrixWorld.elements.slice(12, 15)).toEqual([3, 0, 6]);
  point.position.y = 4;
  transform.markDirty();
  updateSceneMatrices(root);
  expect(point.matrixWorld.elements[13]).toBe(4);
  transform.dispose();
});

it('keeps a symbol follower on a camera-facing archive sprite, whatever the camera and the entity heading', async () => {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  const assets = new ArchiveSpriteAssets();
  const drawn = await createSharedArchiveSprite(assets, {
    animationArchive: 'mushroom_tree_tall.zip',
    buildArchives: ['mushroom_tree_tall.zip'],
    bank: 'mushroom_tree',
    animation: 'idle_loop',
    loop: true,
  });
  const world = bindTestCamera();
  const instance = new PrefabInstance('archive-follower-host', new SpriteState({ name: 'idle_loop', billboard: true }));
  instance.setPosition(3, 0, 6);
  const display = new PrefabDisplay({
    root: instance.transform.model,
    name: 'host',
    sprite: instance.sprite,
    art: { archive: { create: () => drawn, initial: drawn } },
  });
  const fx = new PrefabInstance('torchfire', new SpriteState({ name: '', none: true, vfx: { emitters: [] } }));
  fx.AddFollower().FollowSymbol(instance, SYMBOL, 20, -110);
  const node = () => display.model.getObjectByName('symbol-follower')!;
  const turned = (radians: number) => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), radians);
  /** The follower's world point beside the same symbol point read from the drawn sprite itself. */
  const points = (camera: Quaternion) => {
    world.turn(camera);
    display.update(0);
    const follows = node().getWorldPosition(new Vector3());
    const symbol = new Vector3();
    expect(drawn.getSymbolPosition(SYMBOL, 20, -110, symbol)).toBe(true);
    drawn.model.updateWorldMatrix(true, false);
    return { follows, symbol: symbol.applyMatrix4(drawn.model.matrixWorld) };
  };
  try {
    await display.artLoaded();
    const first = points(turned(Math.PI / 2));
    expect(node().visible).toBe(true);
    expect(first.follows.distanceTo(first.symbol)).toBeCloseTo(0);
    instance.setRotation(45);
    const headed = points(turned(Math.PI / 2));
    expect(headed.follows.distanceTo(first.follows)).toBeCloseTo(0);
    expect(headed.follows.distanceTo(headed.symbol)).toBeCloseTo(0);
    const other = points(turned(-Math.PI / 4));
    expect(other.follows.distanceTo(first.follows)).toBeGreaterThan(0.01);
    expect(other.follows.distanceTo(other.symbol)).toBeCloseTo(0);
  } finally {
    fx.remove();
    display.dispose();
    instance.remove();
    assets.dispose();
    world.unbind();
    vi.unstubAllGlobals();
  }
});

it('raises the drawn archive sprite by its visual height, across deferred art and reloading', async () => {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  const assets = new ArchiveSpriteAssets();
  const settle = async (display: PrefabDisplay) => {
    await new Promise(resolve => setTimeout(resolve, 0));
    await display.artLoaded();
    display.update(0);
  };
  // A fresh resource owner each time: the sprite is drawn only after its source has loaded.
  const draw = (name: string) => {
    const instance = new PrefabInstance(name, new SpriteState({ name: 'idle_loop', billboard: true }));
    const display = new PrefabDisplay({
      root: instance.transform.model,
      name,
      sprite: instance.sprite,
      art: {
        archive: {
          create: () =>
            createSharedArchiveSprite(assets, {
              animationArchive: 'mushroom_tree_tall.zip',
              buildArchives: ['mushroom_tree_tall.zip'],
              bank: 'mushroom_tree',
              animation: 'idle_loop',
              loop: true,
            }),
        },
      },
    });
    return { instance, display };
  };
  const resting = draw('resting'),
    { instance, display } = draw('lifted');
  const root = instance.transform.model,
    fx = new Group();
  const drawnHeight = () => root.children.find(child => child !== fx)!.position.y;
  try {
    // An attached child comes before a sprite that is drawn later.
    root.add(fx);
    instance.sprite.setVisualHeight(5);
    await settle(resting.display);
    const rest = resting.instance.transform.model.children[0].position.y;
    await settle(display);
    expect(root.children[0]).toBe(fx);
    expect(drawnHeight()).toBeCloseTo(rest + 5);
    expect(fx.position.y).toBe(0);
    expect(instance.position.y).toBe(0);

    instance.setActive(false);
    await settle(display);
    instance.setActive(true);
    await settle(display);
    expect(drawnHeight()).toBeCloseTo(rest + 5);

    instance.sprite.setVisualHeight(0);
    display.update(0);
    expect(drawnHeight()).toBeCloseTo(rest);
    instance.sprite.setVisualHeight(7);
    display.update(0);
    expect(drawnHeight()).toBeCloseTo(rest + 7);
    expect(instance.position.y).toBe(0);
  } finally {
    display.dispose();
    instance.remove();
    resting.display.dispose();
    resting.instance.remove();
    assets.dispose();
    vi.unstubAllGlobals();
  }
});

it('shares one activity query and tracker, retaining the result until the final consumer leaves', () => {
  const transform = new Transform(),
    playerActive = createSignal(true);
  const origin = GetTileKeyAtPoint(new Vector3());
  const query = vi.fn(tile => createMemo(() => playerActive.get() && tile.get() === origin));
  const firstCleanup: (() => void)[] = [],
    secondCleanup: (() => void)[] = [];
  const first = transform.getTileActivity(query, stop => firstCleanup.push(stop))!;
  const second = transform.getTileActivity(query, stop => secondCleanup.push(stop))!;
  const dispose = vi.spyOn(first, 'dispose');
  expect(first).toBe(second);
  expect(query).toHaveBeenCalledExactlyOnceWith(transform.tileTracker.tile);
  expect(first.value).toBe(true);
  firstCleanup.forEach(stop => stop());
  expect(dispose).not.toHaveBeenCalled();
  transform.setPosition(24, 0, 0);
  transform.tileTracker.sync();
  expect(second.value).toBe(false);
  transform.setPosition(0, 0, 0);
  transform.tileTracker.sync();
  expect(second.value).toBe(true);
  playerActive.set(false);
  expect(second.value).toBe(false);
  secondCleanup.forEach(stop => stop());
  expect(dispose).toHaveBeenCalledOnce();
  transform.dispose();
  expect(dispose).toHaveBeenCalledOnce();
});

it('turns the visual only when the camera, the root or an ancestor turned', async () => {
  const { assets, drawn } = await drawnBillboard();
  const world = bindTestCamera();
  const instance = new PrefabInstance(
    'turning',
    new SpriteState({ name: 'idle_loop', billboard: true }),
    new Transform(),
  );
  const display = new PrefabDisplay({
    root: instance.transform.model,
    sprite: instance.sprite,
    art: { archive: { create: () => drawn, initial: drawn } },
  });
  const parent = new Group();
  display.mount(parent);
  const faceCamera = vi.spyOn(
    (display as unknown as { engine: { faceCamera(rotation: Quaternion): void } }).engine,
    'faceCamera',
  );
  const worldQuery = vi.spyOn(display.model, 'getWorldQuaternion');
  const camera = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -0.3);
  const facesCamera = () => drawn.model.getWorldQuaternion(new Quaternion()).angleTo(camera);
  try {
    world.turn(camera);
    expect(facesCamera()).toBeCloseTo(0);
    worldQuery.mockClear();
    faceCamera.mockClear();
    instance.sprite.update(0);
    instance.sprite.update(0);
    expect(faceCamera).not.toHaveBeenCalled();
    expect(worldQuery).not.toHaveBeenCalled();

    instance.setRotation(90);
    instance.sprite.update(0);
    expect(faceCamera).toHaveBeenCalledTimes(1);
    expect(facesCamera()).toBeCloseTo(0);

    parent.rotation.y = 1;
    instance.sprite.update(0);
    expect(faceCamera).toHaveBeenCalledTimes(2);
    expect(facesCamera()).toBeCloseTo(0);
    expect(instance.rotation).toBeCloseTo(90);
  } finally {
    display.dispose();
    instance.remove();
    assets.dispose();
    world.unbind();
    vi.unstubAllGlobals();
  }
});

it('draws an entity from its sprite json alone, whose status a child takes from its owner by sleeping and waking with it', () => {
  const owner = createEmptyEntity('owner'),
    child = createEmptyEntity('fx', owner.instance.status);
  const scene = new Group().add(owner.display.model, child.display.model);
  expect(child.instance.sprite.sprite.value.status).toBe('active');
  owner.instance.setActive(false);
  expect(child.instance.status.value).toBe('asleep');
  expect(child.instance.sprite.sprite.value.status).toBe('asleep');
  expect(child.display.model.parent).toBeNull();
  owner.instance.setActive(true);
  expect(child.display.model.parent).toBe(scene);
  // The owner removed, the child sleeps until it is removed itself, which releases its display and its subscription.
  owner.instance.remove();
  expect(child.display.model.parent).toBeNull();
  expect(child.display.isRemoved).toBe(false);
  child.instance.remove();
  expect(child.display.isRemoved).toBe(true);
});
