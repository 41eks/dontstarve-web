import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { ArchiveSprite } from '@dontstarve-web/animation/archiveSprite';
import { createEffect } from '@dontstarve-web/signals';
import { ResidentSprite, ResidentSpriteController } from '@dontstarve-web/animation/residentSprite';
import { installMatrixGate } from '../src/matrixGate';
import { updateSceneMatrices, watchWorldMatrixChanges } from '../src/matrixUpdates';
import { markTransformDirty, TransformRoot } from '../src/transformRoot';

function fake(clip: { name: string; loop: boolean }) {
  const model = new THREE.Group();
  model.add(new THREE.Group());
  const calls: string[] = [];
  let complete: (() => void) | undefined;
  const sprite = {
    model,
    frameCount: 10,
    frame: 3,
    currentAnimation: clip.name,
    dispose: vi.fn(() => model.removeFromParent()),
    update: vi.fn(),
    start: (name: string) => calls.push(`start:${name}`),
    playOnce: (name: string, done?: () => void) => {
      calls.push(`once:${name}`);
      complete = done;
    },
    setFrame: (frame: number) => calls.push(`frame:${frame}`),
    setPaused: vi.fn(),
    setFacing: (f: number) => calls.push(`facing:${f}`),
    setAnimation: vi.fn(),
    setOpacity: vi.fn(),
    setColour: vi.fn(),
    setAnimScale: (x: number, y: number) => calls.push(`scale:${x},${y}`),
    setBuildArchive: (a: string) => calls.push(`build:${a}`),
    setSymbolOverride: vi.fn(),
    setSymbolHidden: vi.fn(),
    faceCamera: vi.fn(),
    refreshTransform: vi.fn(),
  } as unknown as ArchiveSprite;
  return { sprite, calls, finish: () => complete?.() };
}

it('releases the drawn sprite while unloaded and rebuilds it with the logical clip and AnimState scale; owners dress it again from `art`', async () => {
  const created: ReturnType<typeof fake>[] = [];
  const make = (clip: { name: string; loop: boolean }) => {
    const entry = fake(clip);
    created.push(entry);
    return entry.sprite;
  };
  const resident = new ResidentSprite(
    new THREE.Group(),
    make,
    { name: 'idle', loop: true },
    make({ name: 'idle', loop: true }),
  );
  resident.start('sway');
  resident.setAnimScale(-1, 1);
  const stop = createEffect(() => {
    resident.art.get();
    resident.setBuildArchive('bloom');
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  resident.unload();
  expect(created[0].sprite.dispose).toHaveBeenCalledOnce();
  expect(resident.model.children).toHaveLength(1);
  resident.load();
  await new Promise(resolve => setTimeout(resolve, 0));
  stop();
  expect(created).toHaveLength(2);
  expect(created[1].calls).toEqual(expect.arrayContaining(['build:bloom', 'start:sway', 'scale:-1,1']));
  expect(resident.model.children[0]).toBe(created[1].sprite.model);
});

it('settles a transition requested or interrupted while unloaded instead of replaying it', () => {
  const created: ReturnType<typeof fake>[] = [];
  const make = (clip: { name: string; loop: boolean }) => {
    const entry = fake(clip);
    created.push(entry);
    return entry.sprite;
  };
  const resident = new ResidentSprite(
    new THREE.Group(),
    make,
    { name: 'idle', loop: true },
    make({ name: 'idle', loop: true }),
  );
  resident.playOnce('grow', () => resident.start('idle'));
  resident.unload();
  resident.playOnce('shrink', () => resident.start('idle'));
  resident.load();
  expect(created[1].calls).toContain('start:idle');
  expect(created[1].calls.some(call => call.startsWith('once:'))).toBe(false);
  expect(resident.currentAnimation).toBe('idle');
});

it('keeps the last pose of a finished one-shot clip when reloaded', () => {
  const created: ReturnType<typeof fake>[] = [];
  const make = (clip: { name: string; loop: boolean }) => {
    const entry = fake(clip);
    created.push(entry);
    return entry.sprite;
  };
  const resident = new ResidentSprite(
    new THREE.Group(),
    make,
    { name: 'off', loop: false },
    make({ name: 'off', loop: false }),
  );
  resident.playOnce('picked');
  created[0].finish();
  resident.unload();
  resident.load();
  expect(created[1].calls).toEqual(expect.arrayContaining(['once:picked', 'frame:9']));
  // Told to rest on a clip's last frame while unloaded: the rebuilt sprite rests there, not on frame 0.
  resident.unload();
  resident.holdLastFrame('pst');
  resident.load();
  expect(created[2].calls).toEqual(['once:pst', 'frame:9']);
});

it('skips a clean entity root while empty, settles marked and resident writes, and refreshes a rebuilt visual', async () => {
  const scene = new THREE.Scene();
  const created: ReturnType<typeof fake>[] = [];
  const root = new TransformRoot();
  const resident = new ResidentSprite(
    root,
    clip => {
      const entry = fake(clip);
      created.push(entry);
      return entry.sprite;
    },
    { name: 'idle', loop: true },
  );
  scene.add(root);
  const placeholder = root.children[0];
  const updates = vi.spyOn(root, 'updateMatrix');
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  try {
    updateSceneMatrices(scene);
    updates.mockClear();
    updateSceneMatrices(scene);
    expect(updates).not.toHaveBeenCalled();
    // An entity writes its root through its Transform, which marks it.
    root.position.x = 4;
    markTransformDirty(root);
    updateSceneMatrices(scene);
    expect(placeholder.matrixWorld.elements[12]).toBe(4);

    resident.load();
    await tick();
    updateSceneMatrices(scene);
    expect(created[0].sprite.model.matrixWorld.elements[12]).toBe(4);
    // The resident's own visual writes mark the root.
    resident.setVisualHeight(3);
    updateSceneMatrices(scene);
    expect(created[0].sprite.model.matrixWorld.elements[13]).toBe(3);

    resident.unload();
    await tick();
    updateSceneMatrices(scene);
    updates.mockClear();
    updateSceneMatrices(scene);
    expect(updates).not.toHaveBeenCalled();
    expect(placeholder.matrixWorld.elements[13]).toBe(3);

    // FX attached to an otherwise empty resident are updated on every traversal while attached.
    const fx = new THREE.Group();
    root.add(fx);
    fx.position.x = 2;
    updateSceneMatrices(scene);
    expect(fx.matrixWorld.elements[12]).toBe(6);
    fx.position.x = 5;
    updateSceneMatrices(scene);
    expect(fx.matrixWorld.elements[12]).toBe(9);
    fx.removeFromParent();
    updateSceneMatrices(scene);
    updates.mockClear();
    updateSceneMatrices(scene);
    expect(updates).not.toHaveBeenCalled();

    root.position.x = 11;
    markTransformDirty(root);
    resident.load();
    await tick();
    updateSceneMatrices(scene);
    expect(created[1].sprite.model.matrixWorld.elements[12]).toBe(11);
  } finally {
    updates.mockRestore();
    resident.dispose();
  }
});

it('leaves its parent while inactive, returns on activation and stays out when added late or disposed asleep', async () => {
  const scene = new THREE.Scene();
  const make = (clip: { name: string; loop: boolean }) => fake(clip).sprite;
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  const resident = new ResidentSprite(
    new THREE.Group(),
    make,
    { name: 'idle', loop: true },
    make({ name: 'idle', loop: true }),
  );
  scene.add(resident.model);
  resident.model.position.set(3, 0, 5);

  resident.setActive(false);
  expect(resident.model.parent).toBeNull();
  expect(scene.children).toHaveLength(0);
  expect(resident.model.position.toArray()).toEqual([3, 0, 5]);
  resident.setActive(false);
  resident.setActive(true);
  await tick();
  expect(resident.model.parent).toBe(scene);
  expect(resident.loaded).toBe(true);
  resident.setActive(true);
  expect(scene.children).toEqual([resident.model]);

  // An owner that finds the tile inactive before it adds the root must not put it back in the scene.
  resident.setActive(false);
  scene.add(resident.model);
  expect(resident.model.parent).toBeNull();
  resident.setActive(true);
  expect(resident.model.parent).toBe(scene);

  resident.setActive(false);
  resident.dispose();
  resident.setActive(true);
  expect(scene.children).toHaveLength(0);
});

it.each(['archive', 'factory'] as const)(
  'skips a clean %s entity root while settling marks, parent moves, queries and visual replacement',
  async kind => {
    const scene = new THREE.Scene(),
      parent = new THREE.Group();
    scene.add(parent);
    const created: { sprite: ArchiveSprite; leaf: THREE.Object3D; gate: ReturnType<typeof installMatrixGate> }[] = [];
    const make = (clip: { name: string; loop: boolean }) => {
      const { sprite } = fake(clip),
        visual = sprite.model.children[0],
        leaf = new THREE.Object3D();
      leaf.matrixAutoUpdate = false;
      visual.add(leaf);
      // The archive's stationary cache assumes static ancestors; the entity root invalidates it when it actually moves.
      const gate = installMatrixGate(sprite.model, visual, true);
      sprite.dispose = () => {
        gate.dispose();
        sprite.model.removeFromParent();
      };
      created.push({ sprite, leaf, gate });
      return sprite;
    };
    const first = make({ name: 'idle', loop: true });
    const resident =
      kind === 'archive'
        ? new ResidentSprite(new TransformRoot(), make, { name: 'idle', loop: true }, first)
        : new ResidentSpriteController(
            new TransformRoot(),
            name => make({ name, loop: true }).model,
            model => {
              created.find(entry => entry.sprite.model === model)!.sprite.dispose();
            },
            first.model,
            { name: 'idle' },
          );
    parent.add(resident.model);
    const observer = vi.fn(),
      stop = watchWorldMatrixChanges(resident.model, observer);
    const updates = vi.spyOn(resident.model, 'updateMatrix');
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));
    try {
      await tick();
      updateSceneMatrices(scene);
      observer.mockClear();
      updates.mockClear();
      for (let i = 0; i < 3; i++) {
        updateSceneMatrices(scene);
      }
      expect(updates).not.toHaveBeenCalled();
      expect(observer).not.toHaveBeenCalled();

      resident.model.position.x = 4;
      markTransformDirty(resident.model);
      updateSceneMatrices(scene);
      expect(created[0].leaf.matrixWorld.elements[12]).toBe(4);
      expect(observer).toHaveBeenCalledOnce();
      observer.mockClear();
      parent.position.x = 3;
      resident.model.updateWorldMatrix(true, true);
      expect(created[0].leaf.matrixWorld.elements[12]).toBe(7);
      expect(observer).toHaveBeenCalledOnce();

      // A marked inner visual settles; an attached FX runs on every traversal while attached.
      const fx = new THREE.Group();
      resident.model.add(fx);
      fx.position.x = 2;
      first.model.children[0].position.y = 5;
      created[0].gate.markDirty();
      updateSceneMatrices(scene);
      expect(created[0].leaf.matrixWorld.elements[13]).toBe(5);
      expect(fx.matrixWorld.elements[12]).toBe(9);
      fx.position.x = 6;
      updateSceneMatrices(scene);
      expect(fx.matrixWorld.elements[12]).toBe(13);
      fx.removeFromParent();

      // A query settles a marked root at once.
      resident.model.position.x = 8;
      markTransformDirty(resident.model);
      resident.model.updateWorldMatrix(true, false);
      updateSceneMatrices(scene);
      expect(created[0].leaf.matrixWorld.elements[12]).toBe(11);
      resident.setActive(false);
      await tick();
      resident.setActive(true);
      await tick();
      updateSceneMatrices(scene);
      expect(created[1].leaf.matrixWorld.elements[12]).toBe(11);
      observer.mockClear();
      updates.mockClear();
      updateSceneMatrices(scene);
      expect(updates).not.toHaveBeenCalled();
      expect(observer).not.toHaveBeenCalled();
    } finally {
      updates.mockRestore();
      stop();
      resident.dispose();
    }
  },
);

it('holds a percent pose across unloading, apart from the entity pause, until another clip plays', () => {
  const created: ReturnType<typeof fake>[] = [];
  const make = (clip: { name: string; loop: boolean }) => {
    const entry = fake(clip);
    created.push(entry);
    return entry.sprite;
  };
  const resident = new ResidentSprite(
    new THREE.Group(),
    make,
    { name: 'idle', loop: true },
    make({ name: 'idle', loop: true }),
  );
  resident.setPercent('meter', 0.45);
  expect(created[0].calls.slice(-2)).toEqual(['once:meter', 'frame:4']);
  // Resuming the entity does not set the meter running.
  resident.setPaused(false);
  expect(created[0].sprite.setPaused).toHaveBeenLastCalledWith(true);
  resident.unload();
  resident.load();
  expect(created[1].calls).toEqual(['once:meter', 'frame:4']);
  expect(created[1].sprite.setPaused).toHaveBeenLastCalledWith(true);
  resident.start('idle');
  expect(created[1].sprite.setPaused).toHaveBeenLastCalledWith(false);
});

it('returns from a transient to the interrupted clip, frame and queue, and settles one that is unloaded', () => {
  const created: ReturnType<typeof fake>[] = [];
  const make = (clip: { name: string; loop: boolean }) => {
    const entry = fake(clip);
    created.push(entry);
    return entry.sprite;
  };
  const resident = new ResidentSprite(
    new THREE.Group(),
    make,
    { name: 'idle', loop: true },
    make({ name: 'idle', loop: true }),
  );
  const done = vi.fn();
  resident.playOnce('hit', done);
  resident.pushAnimation('idle', true);
  resident.playTransient('flash');
  expect(created[0].calls.at(-1)).toBe('once:flash');
  created[0].finish();
  expect(created[0].calls.slice(-2)).toEqual(['once:hit', 'frame:3']);
  created[0].finish();
  expect(done).toHaveBeenCalledOnce();
  expect(created[0].calls.at(-1)).toBe('start:idle');
  resident.playOnce('hit', done);
  resident.playTransient('flash');
  resident.unload();
  expect(done).toHaveBeenCalledTimes(2);
  resident.load();
  expect(created[1].calls).toEqual(['once:hit', 'frame:9']);
});

it('plays what is pushed behind a loop after its current pass, and at once behind a finished one-shot', () => {
  const created: ReturnType<typeof fake>[] = [];
  const make = (clip: { name: string; loop: boolean }) => {
    const entry = fake(clip);
    created.push(entry);
    return entry.sprite;
  };
  const resident = new ResidentSprite(
    new THREE.Group(),
    make,
    { name: 'proximity_loop', loop: true },
    make({ name: 'proximity_loop', loop: true }),
  );
  const [drawn] = created;
  // AnimState:PushAnimation behind a loop: the pass being drawn (frame 3) plays to its end first.
  resident.pushAnimation('proximity_pst');
  resident.pushAnimation('idle');
  expect(drawn.calls).toEqual(['start:proximity_loop', 'once:proximity_loop', 'frame:3']);
  drawn.finish();
  expect(drawn.calls.at(-1)).toBe('once:proximity_pst');
  drawn.finish();
  expect(drawn.calls.at(-1)).toBe('once:idle');
  drawn.finish();
  resident.pushAnimation('hit');
  expect(drawn.calls.at(-1)).toBe('once:hit');
});
