import { Update } from '../src/update';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { MOONSTORM_SPARK_ID, MoonstormSparkInstance } from '../src/moonstorm_spark';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { createTestArea } from '../../../tests/fixtures/tileMapFixture';
import { scheduler } from '../../componets/src/gameTimeScheduler';

const position = new THREE.Vector3(3, 0, -6);
const dt = 1 / 30;

async function setup() {
  const unbind = BindTileMapSize(1000);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const inventory = createPickupInventory();
  const world = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    '/dst/data/databundles/images.zip',
    inventory,
    '/dst/data/anim',
    new THREE.Group(),
    {},
    { tickingarea: area.query },
  );
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  return {
    world,
    inventory,
    area,
    fetch,
    spark(): MoonstormSparkInstance {
      const inst = world.prefabs.spawn(MOONSTORM_SPARK_ID, position);
      if (!(inst instanceof MoonstormSparkInstance)) {
        throw new Error('Expected a moonstorm spark');
      }
      return inst;
    },
    tick(count: number) {
      for (let i = 0; i < count; i++) {
        scheduler.advance(dt);
        Update(dt);
      }
    },
    dispose() {
      inventory.dispose();
      area.dispose();
      unbind();
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it('floats in the flight loop, discharges on its spark delay and disappears when depleted', async () => {
  const scene = await setup();
  try {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const inst = scene.spark();
    expect(inst.listTags()).toEqual(expect.arrayContaining(['moonstorm_spark', 'show_spoilage']));
    // SGspore starts in takeoff, which plays cough_out once.
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: 'cough_out', loop: false });
    expect(inst.light.peek()).toMatchObject({ intensity: 0.75, falloff: 0.5 });
    expect(inst.components.electricattacks?.HasSources()).toBe(true);
    expect(inst.components.perishable.perishtime.value).toBeGreaterThan(0);
    // takeoff's 14-frame timeline and the graph's update loop.
    inst.PushEvent('animover');
    scene.tick(20);
    expect(inst.sg?.stateName).toBe('idle');
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: 'idle_flight_loop', loop: true });
    // The discharge task (5 + 10 * .5 seconds) runs dospark, then the blast 5 frames later.
    scene.tick(10 * 30);
    // Depleting pushes death for the graph, which lands and removes the spark.
    inst.components.perishable.Perish();
    expect(inst.inlimbo).toBe(false);
    scene.tick(46);
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: 'land' });
    inst.PushEvent('animover');
    scene.tick(1);
    expect(inst.isRemoved).toBe(true);
  } finally {
    scene.dispose();
  }
}, 60_000);
