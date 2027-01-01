import { bloomedSprites } from '@dontstarve-web/animation/bloomedSprites';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
import { readFile } from 'node:fs/promises';
import { Object3D, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { bishopPrefabs } from '../src/bishop';
import { bishopChargePrefabs } from '../src/bishop_charge';
import { brambleFxPrefabs } from '../src/bramblefx';
import { campfirefirePrefabs } from '../src/campfirefire';
import { characterFirePrefabs } from '../src/character_fire';
import { electricChargedFxPrefabs } from '../src/electric_charged_fx';
import { firePrefabs } from '../src/fire';
import { monkeyPillarPrefabs } from '../src/monkeypillar';
import { nightlightFlamePrefabs } from '../src/nightlight_flame';
import { PrefabEntityManager, PrefabInstance, type PrefabEntityDefinition } from '../src/prefabInstance';
import { shadowtentaclePrefabs } from '../src/shadowtentacle';
import { sparksPrefabs } from '../src/sparks';
import { staffLightPrefabs } from '../src/stafflight';
import { staffProjectilePrefabs } from '../src/staff_projectile';
import { tentaclePrefabs } from '../src/tentacle';
import { wargMutatedFxPrefabs } from '../src/warg_mutated_fx';
import { worldFxPrefabs } from '../src/world_fx';

vi.mock('../src/sound', async original => ({
  ...(await original<typeof import('../src/sound')>()),
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop() {}, setVolume() {}, isPlaying: () => true })),
}));
afterEach(() => vi.unstubAllGlobals());

const PREFABS = {
  ...firePrefabs(),
  ...campfirefirePrefabs(),
  ...characterFirePrefabs(),
  ...nightlightFlamePrefabs(),
  ...sparksPrefabs(),
  ...electricChargedFxPrefabs(),
  ...staffProjectilePrefabs(),
  ...brambleFxPrefabs(),
  ...wargMutatedFxPrefabs(),
  ...bishopPrefabs(),
  ...bishopChargePrefabs(),
  ...worldFxPrefabs(),
  ...staffLightPrefabs(),
  ...monkeyPillarPrefabs(),
  ...tentaclePrefabs(),
  ...shadowtentaclePrefabs(),
} as unknown as Record<string, PrefabEntityDefinition<PrefabInstance>>;

function setup() {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  const scene = new Scene();
  const displays = new PrefabDisplayGroup(scene);
  const manager = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {}, PREFABS);
  return {
    scene,
    preloadArt: (prefab: string) => manager.preloadArt(prefab),
    spawn: (prefab: string) => manager.spawn(prefab, new Vector3(5, 0, -7)) as PrefabInstance,
    dispose() {
      manager.dispose();
      displays.dispose();
    },
  };
}

/** What the entity's declarations hand its display. */
const declared = (inst: PrefabInstance) =>
  [...inst.sprite.sprite.value.appearance.values()].flatMap(op => (op.kind === 'anim-state' ? [op.state.value] : []));

it.each([
  ['fire', true],
  ['campfirefire', true],
  ['character_fire', true],
  ['nightlight_flame', true],
  ['elec_charged_fx', true],
  ['elec_hit_fx', true],
  ['fire_projectile', true],
  ['ice_projectile', false],
  ['bramblefx_armor', false],
  ['bramblefx_armor_upgrade', true],
  ['warg_mutated_breath_fx', true],
  ['bishop_charge2_fx', true],
  ['stafflight', true],
  ['staffcoldlight', true],
  ['monkeypillar', true],
  // fx.lua's `bloom`, from the generated table and from the entries written by hand.
  ['firesplash_fx', true],
  ['halloween_moonpuff', true],
  ['firering_fx', true],
  ['small_puff', false],
  // MakeExplosion blooms only for those it is given data for (explode_small.lua 32).
  ['explode_small', false],
  ['explode_small_slurtle', true],
])('declares the bloom of %s: %s', (prefab, bloom) => {
  const s = setup();
  try {
    expect(declared(s.spawn(prefab)).some(state => state.bloom)).toBe(bloom);
  } finally {
    s.dispose();
  }
});

it('blooms the glowing items on the ground, in their shared batch and not while held', async () => {
  const s = setup();
  const inventory = createPickupInventory();
  const world = new ItemWorldFixture(
    s.scene,
    new PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    new Object3D(),
  );
  const at = new Vector3(5, 0, -7);
  try {
    const glowing = ['lightbulb', 'wormlight', 'wormlight_lesser', 'moonglass_charged', 'fireflies'];
    const items = glowing.map(itemId => world.spawnGroundItem({ itemId, count: 1 }, at));
    const plain = world.spawnGroundItem({ itemId: 'moonglass', count: 1 }, at);
    for (const inst of items) {
      expect([inst.prefab, declared(inst).some(state => state.bloom)]).toEqual([inst.prefab, true]);
    }
    expect(declared(plain).some(state => state.bloom)).toBe(false);
    const [lightbulb] = items;
    const display = prefabDisplay(lightbulb.transform.model)!;
    await display.artLoaded();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(display.drawnInstanced).toBe(true);
    expect(display.drawing).toEqual({ by: 'batch' });
    const bloomed = bloomedSprites(s.scene).length;
    expect(bloomed).toBeGreaterThan(0);
    expect(inventory.GiveItem(lightbulb)).toBe(true);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(bloomedSprites(s.scene)).toHaveLength(bloomed - 1);
  } finally {
    world.dispose();
    inventory.dispose();
    s.dispose();
  }
});

it.each(['halloween_moonpuff', 'firering_fx', 'bramblefx_armor_upgrade'])(
  'draws %s into the bloom pass until it goes',
  async prefab => {
    const s = setup();
    try {
      // A clip that is over before its art loads is not shown.
      await s.preloadArt(prefab);
      const inst = s.spawn(prefab);
      await prefabDisplay(inst.transform.model)!.artLoaded();
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(bloomedSprites(s.scene)).toHaveLength(1);
      inst.remove();
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(bloomedSprites(s.scene)).toEqual([]);
    } finally {
      s.dispose();
    }
  },
);

it.each(['tentacle', 'shadowtentacle'])('a frozen %s shows its ice', prefab => {
  const s = setup();
  try {
    const inst = s.spawn(prefab);
    const ice = () =>
      declared(inst).flatMap(state =>
        [...state.overrides.values()].flatMap(({ sources }) => sources.map(x => x.archive)),
      );
    expect(ice()).toEqual([]);
    inst.components.freezable!.Freeze(1);
    scheduler.advance(0.1);
    // SGshadowtentacle has no "freeze" event: only its name enters the state.
    (inst.sg as unknown as { goToState(name: string): void }).goToState('frozen');
    expect(ice()).toEqual(['frozen.zip']);
  } finally {
    s.dispose();
  }
});
