import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { prefabDisplay } from '../../display/src/prefabDisplay';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { wallsFixture } from '../../../tests/fixtures/wallsFixture';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { WALLS_CONFIG as CONFIG } from '../src/generated/walls.schema';
import { prefabInstance } from '../src/prefabInstance';
import type { WallId, WallInstance, WallPrefabId } from '../src/walls';
import { TILE_SIZE } from '../src/tile';
import type { WorldContext } from '../src/worldContext';

const UNIT = TILE_SIZE / 4;
const requested = new Set<string>();
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
beforeEach(() => {
  requested.clear();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('fetch', async (url: string) => {
    const file = String(url).split('dst/data/')[1];
    requested.add(file);
    return new Response(await readFile(new URL(`../../../public/dst/data/${file}`, import.meta.url)));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function setup() {
  const awake = createSignal(true);
  const world = {
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    cameraFacing: createSignal(8),
    cameraHeading: createSignal(45),
    ground: new THREE.Group(),
    player: new THREE.Group(),
    renderer: { domElement: new EventTarget() },
    tickingarea: () => createMemo(() => awake.get()),
    createCursorLabel: () => ({ show() {}, hide() {}, update() {} }),
  } as unknown as WorldContext;
  const scheduler = new GameTimeScheduler(),
    content = bindTestWorld(scheduler),
    placement = wallsFixture(world);
  return {
    awake,
    placement,
    async load(prefab: WallId, current: number, { skinname, x = 0.5, z = 0.5 }: LoadOptions = {}) {
      const { maxhealth: maximum } = CONFIG.walls[prefab as WallPrefabId];
      const model = await placement.spawnFromSave(prefab, {
        id: `${prefab}:${current}:${x}:${z}`,
        transform: { position: [x * UNIT, 0, z * UNIT], rotationY: 0 },
        components: { health: { current, maximum } },
        ...(skinname ? { skinname } : {}),
      });
      return prefabInstance(model) as WallInstance;
    },
    dispose() {
      placement.dispose();
      content.unbind();
      scheduler.dispose();
    },
  };
}
interface LoadOptions {
  skinname?: string;
  x?: number;
  z?: number;
}

it('shows a loaded wall as walls.lua does: the pose of its health, tags and art', async () => {
  const { load, dispose } = setup();
  try {
    // health:OnLoad ends in ForceUpdateHUD, whose ondelta plays the hit clip and pushes the pose without looping; an
    // entity loads asleep, so the sprite rests on that pose.
    for (const [current, pose] of [
      [160, 'onequarter'],
      [200, 'half'],
      [201, 'threequarter'],
      [396, 'threequarter'],
    ] as const) {
      const { clip, queue } = (await load('wall_stone', current)).sprite.sprite.value;
      expect([clip, queue]).toMatchObject([{ name: CONFIG.clips[pose].name, loop: false }, []]);
    }
    // The recorded full pose at each sampled position.
    for (const { x, z, clip } of CONFIG.fullSamples) {
      const wall = await load('wall_stone', 400, { x, z });
      expect(wall.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips[clip].name, loop: false });
    }
    // A dead wall shows its rubble alone and is no obstacle.
    const broken = await load('wall_dreadstone', 0);
    expect(broken.sprite.sprite.value).toMatchObject({ clip: { name: CONFIG.clips.broken.name }, queue: [] });
    expect(broken.physics.IsActive()).toBe(false);

    const hay = await load('wall_hay', 50, { skinname: 'wall_hay_corn' });
    expect(CONFIG.walls.wall_hay.tags.every(tag => hay.hasTag(tag))).toBe(true);
    expect(hay.skinId).toBe('wall_hay_corn');
    expect(hay.components.burnable).toBeDefined();
    await Promise.all([hay, broken].map(wall => prefabDisplay(wall.transform.model)!.artLoaded()));
    const art = [...requested].map(file => file.replace(/^anim\//, ''));
    for (const file of [
      CONFIG.walls.wall_hay.animationArchive,
      CONFIG.walls.wall_hay.skins.wall_hay_corn,
      CONFIG.walls.wall_dreadstone.archive,
    ]) {
      expect(art).toContain(file);
    }
  } finally {
    dispose();
  }
});

it('keeps the pose and appearance a wall reached while its tile slept', async () => {
  const { awake, placement, load, dispose } = setup();
  try {
    const wall = await load('wall_hay', 100, { skinname: 'wall_hay_corn' });
    await prefabDisplay(wall.transform.model)!.artLoaded();
    const colour = wall.sprite.sprite.value.colour;
    awake.set(false);
    await settle();
    expect(wall.sprite.loaded).toBe(false);
    wall.components.health.SetPercent(0.45);
    awake.set(true);
    await settle();
    await prefabDisplay(wall.transform.model)!.artLoaded();
    for (let frame = 0; frame < 30; frame++) {
      placement.update(1 / 30);
    }
    expect(wall.sprite.currentAnimation).toBe(CONFIG.clips.half.name);
    expect(wall.skinId).toBe('wall_hay_corn');
    expect(wall.sprite.sprite.value.colour).toEqual(colour);
    expect(placement.exportRecords()[0].record.components.health).toEqual({ current: 45, maximum: 100 });
  } finally {
    dispose();
  }
});
