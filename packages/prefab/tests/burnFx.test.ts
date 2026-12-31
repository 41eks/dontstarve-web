import { readFile } from 'node:fs/promises';
import { createMemo, createSignal, scheduler } from '@dontstarve-web/signals';
import { PrefabDisplayGroup, prefabDisplay, SpriteState } from '@dontstarve-web/display';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { prefabManager } from '../../../tests/fixtures/prefabManagerFixture';
import { Burnable } from '../../componets/src/burnable';
import { addComponent } from '../src/components';
import { PrefabInstance } from '../src/prefabInstance';

vi.mock('../src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop() {}, setVolume() {}, isPlaying: () => true })),
}));
afterEach(() => vi.unstubAllGlobals());

const POSITION = new Vector3(5, 0, -7);

function setup(configure: (burnable: Burnable) => void) {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  const awake = createSignal(true);
  const displays = new PrefabDisplayGroup(new Scene());
  const manager = prefabManager(
    displays,
    '/dst/data/anim',
    { tickingarea: () => createMemo(() => awake.get()) },
    () => ({
      host: {
        fn: () => {
          const inst = new PrefabInstance('host', new SpriteState({ name: '' }));
          configure(addComponent(inst, 'burnable', Burnable));
          return inst;
        },
      },
    }),
  );
  const inst = manager.spawn('host', POSITION) as PrefabInstance;
  return {
    inst,
    burnable: inst.components.burnable!,
    manager,
    awake,
    dispose() {
      manager.dispose();
      displays.dispose();
    },
  };
}

it('burns as a child: the fire moves, sleeps and goes with what burns, and is not saved', async () => {
  const s = setup(burnable => {
    burnable.SetFXLevel(3);
    burnable.AddBurnFX('fire', { x: 0, y: 0, z: 0 });
  });
  try {
    s.burnable.Ignite();
    const [fire] = s.burnable.fxchildren;
    expect(fire.entityParent).toBe(s.inst);
    expect(fire.getPosition().toArray()).toEqual(POSITION.toArray());
    s.inst.setPosition(9, 0, 2);
    expect(fire.getPosition().toArray()).toEqual([9, 0, 2]);
    const model = fire.transform.model;
    await prefabDisplay(model)!.artLoaded();
    expect(model.parent).toBe(s.inst.transform.model);
    expect(s.manager.exportRecords().map(({ record }) => record.id)).not.toContain(fire.saveRecord?.id);

    s.awake.set(false);
    await Promise.resolve();
    expect(fire.status.value).toBe('asleep');
    s.awake.set(true);
    await Promise.resolve();
    expect(fire.status.value).toBe('active');
    s.inst.remove();
    expect(fire.isRemoved).toBe(true);
    expect([...s.manager.instances('fire' as never)]).toEqual([]);
  } finally {
    s.dispose();
  }
});

it("plays a character's flame in, round and out, removing it once it has gone out", async () => {
  const s = setup(burnable => {
    burnable.SetFXLevel(2);
    burnable.AddBurnFX('character_fire', { x: 0, y: 0, z: 1 }, 'body');
  });
  try {
    // A clip that is over before its art loads is not shown.
    await s.manager.preloadArt('character_fire' as never);
    s.burnable.Ignite();
    const [flame] = s.burnable.fxchildren;
    const sprite = flame.sprite as SpriteState;
    expect(sprite.sprite.value.clip.name).toBe('pre_med');
    expect(flame.entityParent).toBeUndefined();
    expect(s.inst.sprite.fx.value.size).toBe(1);
    scheduler.advance(3);
    // loop_med is on: 59 frames at 30 a second.
    expect(flame.AnimState.GetCurrentAnimationLength()).toBeCloseTo(59 / 30);
    s.burnable.Extinguish();
    expect(sprite.sprite.value.clip.name).toBe('post_med');
    expect(flame.isRemoved).toBe(false);
    scheduler.advance(2);
    expect(flame.isRemoved).toBe(true);
    expect(s.inst.sprite.fx.value.size).toBe(0);
  } finally {
    s.dispose();
  }
});
