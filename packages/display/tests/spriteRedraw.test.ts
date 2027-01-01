import { createSignal } from '@dontstarve-web/signals';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { AnimState } from '../../animation/src/animState';
import type { ArchiveSprite } from '../../animation/src/archiveSprite';
import type { SpriteArtSource } from '../../animation/src/sprite';
import { createArchiveEntity } from '../../prefab/src/prefabInstance';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
type Call = readonly [string, ...unknown[]];

/** A drawn sprite that records what its display gives it. */
function recordingSprite(name: string) {
  const calls: Call[] = [];
  const model = new THREE.Group();
  model.add(new THREE.Group());
  let clip = name;
  const known: Record<string, unknown> = {
    model,
    instanced: undefined,
    drawnInstanced: false,
    frameCount: 20,
    currentAnimationLength: 20 / 30,
    frame: 0,
    start: (value: string) => {
      clip = value;
    },
    dispose: () => model.removeFromParent(),
  };
  const sprite = new Proxy(known, {
    get: (target, key) =>
      key === 'currentAnimation'
        ? clip
        : key in target
          ? target[String(key)]
          : key === 'then' || key === 'loadBaseBuild'
            ? undefined
            : (...args: unknown[]) => void calls.push([String(key), ...args]),
  });
  return { sprite: sprite as unknown as ArchiveSprite, calls };
}
const art = (bank: number) => ({ animations: { animations: [] }, bank, build: {} }) as unknown as SpriteArtSource;

/** `hold` keeps the next sprite loading until `release`. */
function setup() {
  const drawn: Call[][] = [];
  let pending: (() => void) | undefined,
    held = false;
  const { instance, display } = createArchiveEntity(
    'redrawn',
    {
      create: ({ name }) => {
        const { sprite, calls } = recordingSprite(name);
        drawn.push(calls);
        if (!held) {
          return sprite;
        }
        held = false;
        return new Promise<ArchiveSprite>(resolve => {
          pending = () => resolve(sprite);
        });
      },
    },
    { name: 'idle', billboard: true },
  );
  return {
    instance,
    display,
    latest: () => drawn.at(-1)!,
    count: () => drawn.length,
    hold: () => {
      held = true;
    },
    release: () => pending!(),
  };
}

it('gives a sprite drawn after a sleep everything the json declares, with the skin before what is drawn over it', async () => {
  const s = setup();
  const { sprite } = s.instance;
  const state = new AnimState();
  const build = { archive: 'skin.zip' };
  try {
    sprite.setSkinSource({
      archives: { fancy: 'skin.zip' },
      wholeSkins: ['fancy'],
      art: { peekBuild: () => ({ build, materials: [] }) } as never,
    });
    s.instance.skinId = 'fancy';
    sprite.setColour([0.5, 0.5, 0.5]);
    sprite.hideLayer('snow');
    sprite.setAnimState(state.json);
    sprite.setFrame(4);
    await tick();
    s.instance.setActive(false);
    s.instance.setActive(true);
    await tick();
    expect(s.count()).toBe(2);
    const calls = s.latest(),
      order = calls.map(([name]) => name);
    expect(calls.find(([name]) => name === 'setSkin')![1]).toMatchObject({ build });
    expect(calls).toContainEqual(['setFrame', 4]);
    expect(calls).toContainEqual(['setColour', [0.5, 0.5, 0.5]]);
    expect(calls).toContainEqual(['setLayerHidden', 'snow', true]);
    const steps = ['setSkin', 'setFrame', 'setColour', 'setLayerHidden', 'setAnimState'].map(name =>
      order.lastIndexOf(name),
    );
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(steps[0]).toBeGreaterThanOrEqual(0);
    // Awake, one write sends one change.
    calls.length = 0;
    sprite.setColour([1, 0, 0]);
    expect(calls).toEqual([['setColour', [1, 0, 0]]]);
    // Another skin draws with materials of its own, which take the look again.
    calls.length = 0;
    s.instance.skinId = undefined;
    expect(calls).toEqual([
      ['setSkin', undefined],
      ['setColour', [1, 0, 0]],
    ]);
  } finally {
    s.instance.remove();
    s.display.dispose();
  }
});

it('holds the pose of a declared progress on a sprite drawn after a sleep', async () => {
  const s = setup();
  try {
    s.instance.sprite.setFrameSource({ name: 'idle', progress: createSignal<number | undefined>(0.5) });
    await tick();
    s.instance.setActive(false);
    s.instance.setActive(true);
    await tick();
    expect(s.latest()).toContainEqual(['setPaused', true]);
    expect(s.latest()).toContainEqual(['setFrame', 10]);
  } finally {
    s.instance.remove();
    s.display.dispose();
  }
});

it('puts a sprite in the bank and build that replaced its own while it loaded', async () => {
  const s = setup();
  const [before, after] = [art(1), art(2)];
  try {
    s.instance.sprite.setArtSource(before);
    await tick();
    s.instance.setActive(false);
    s.hold();
    s.instance.setActive(true);
    s.instance.sprite.setArtSource(after);
    s.release();
    await tick();
    expect(s.latest()).toContainEqual(['setArtSource', after]);
  } finally {
    s.instance.remove();
    s.display.dispose();
  }
});

it('shows the acid globs of a declared smoke number on a sprite drawn after a sleep', async () => {
  const made: Call[][] = [];
  const { instance, display } = createArchiveEntity(
    'smoking',
    {
      create: ({ name }) => {
        const { sprite, calls } = recordingSprite(name);
        made.push(calls);
        return sprite;
      },
    },
    { name: 'idle' },
    'smoking',
    entity => entity.sprite.setAcidGlobs({ smokeNumber: createSignal(2), bloomed: createSignal(false) }),
  );
  try {
    await tick();
    instance.setActive(false);
    instance.setActive(true);
    await tick();
    expect(made.at(-1)).toContainEqual(['setSymbolHidden', 'swap_acidglob2', false]);
  } finally {
    instance.remove();
    display.dispose();
  }
});
