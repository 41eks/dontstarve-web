import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay, type SpriteState } from '@dontstarve-web/display';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { fixedCamera } from '../src/followcamera';
import { NIGHTLIGHT_CONFIG as CONFIG } from '../src/generated/nightlight.schema';
import type { NightLightInstance } from '../src/nightlight';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import * as sound from '../src/sound';
import { WORLD_SCALE } from '../src/standardcomponents';
import { FireFxHost } from '../src/treeFire';
import type { WorldContext } from '../src/worldContext';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PlaceableBuildingPlacement } from '../../../src/placeableBuilding';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { createInventoryStore } from '../../../tests/fixtures/testInventory';

const ID = CONFIG.prefab;
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
let unbindTiles: (() => void) | undefined;

function setup(playerPosition = new THREE.Vector3()) {
  vi.stubGlobal('window', new EventTarget());
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  vi.spyOn(sound, 'PlaySound').mockReturnValue({ stop: vi.fn(), isPlaying: () => true, setVolume: vi.fn() });
  unbindTiles = BindTileMapSize(2 ** 13);
  const scene = new THREE.Scene(),
    displays = new PrefabDisplayGroup(scene),
    awake = createSignal(true),
    scheduler = new GameTimeScheduler(),
    fire = FireFxHost.create(),
    inventory = createInventoryStore();
  const world = {
    scene,
    player: new THREE.Object3D(),
    ground: new THREE.Group(),
    camera: new THREE.PerspectiveCamera(),
    cameraFacing: createSignal(8),
    cameraHeading: createSignal(45),
    TheCamera: fixedCamera(45),
    renderer: { domElement: new EventTarget() },
    scheduler,
    fire,
    createCursorLabel: () => ({ show() {}, hide() {}, update() {} }),
  } as unknown as WorldContext;
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => awake.get()),
  });
  const placement = new PlaceableBuildingPlacement(world, () => true, undefined, prefabs);
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.register(PREFAB_DEFINITIONS.buildings, {
    restore: (id, record) => placement.spawnFromSave(id, record),
    debugSpawn: id => placement.spawn(id),
    exportRecords: () => placement.exportRecords(),
    dispose: () => placement.dispose(),
  });
  const light = () => [...prefabs.instances(ID)][0] as NightLightInstance;
  /** The nightlight_flame the light declares. */
  const flame = () => {
    const entry = [...light().sprite.fx.value].find(([key]) => key.startsWith(`${CONFIG.burnable.fxPrefab}:`))?.[1];
    return entry && { ...entry, animation: (entry.sprite as SpriteState).currentAnimation };
  };
  const save = async () => {
    let json = '';
    const result = await executeDebugCommand('c_save()', inventory, undefined, () => {
      json = serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities: registry.exportRecords(),
          inventory: inventory.exportSaved(),
          elapsedSeconds: 0,
          playerTransform: { position: [0, 0, 0], rotationY: 0 },
        },
        SAVE_CATALOG,
      );
    });
    expect(result.ok).toBe(true);
    return deserializeSave(json, SAVE_CATALOG).world.entities;
  };
  return {
    awake,
    scheduler,
    inventory,
    registry,
    fetch,
    light,
    flame,
    save,
    dispose: () => {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      fire.dispose();
      inventory.dispose();
      scheduler.dispose();
    },
  };
}

const record = (fuel?: number): EntitySaveRecord => ({
  id: 'light',
  transform: { position: [3, 0, 6], rotationY: 0 },
  components: { building: {}, ...(fuel === undefined ? {} : { fueled: { fuel } }) },
});

afterEach(() => {
  unbindTiles?.();
  unbindTiles = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads with its Lua clip, tags, components, flame, aura and art, and goes out when its fuel runs out', async () => {
  const s = setup();
  try {
    await s.registry.restoreAll({ [ID]: [record(300)] });
    const inst = s.light();
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: 'idle', loop: false });
    for (const tag of [...CONFIG.tags, CONFIG.burningTag, 'NIGHTMARE_fueled', 'sanityaura', 'nolight']) {
      expect(inst.hasTag(tag)).toBe(true);
    }
    expect(inst.hasTag('canlight')).toBe(false);
    expect(Object.keys(inst.components).sort()).toEqual([...CONFIG.components].sort());
    // 300 of 540 is section 3 of 4; the flame stands at fire_marker, not in its layer, and does not outlive the light.
    expect(s.flame()).toMatchObject({
      animation: 'level3',
      sortLayer: 2,
      follow: { layered: false, symbol: { value: { symbol: 'fire_marker' } } },
    });
    const aura = (distance: number) =>
      inst.components.sanityaura.GetAura({
        GetDistanceSqToInst: () => 0,
        IsNear: (_inst: unknown, near: number) => distance < near,
      } as never);
    const radius = inst.components.burnable.GetLargestLightRadius()!;
    expect(aura(radius * 0.5 * WORLD_SCALE - 0.01)).toBe(-0.05);
    expect(aura(radius * 0.5 * WORLD_SCALE + 0.01)).toBe(0);
    await prefabDisplay(inst.transform.model)!.artLoaded();
    expect(s.fetch).toHaveBeenCalledWith(expect.stringContaining(`/dst/data/anim/${CONFIG.archive}`));
    s.scheduler.advance(301);
    expect(inst.components.burnable.IsBurning()).toBe(false);
    expect(inst.hasTag(CONFIG.burningTag)).toBe(false);
    expect(s.flame()).toBeUndefined();
    expect(aura(0)).toBe(0);
  } finally {
    s.dispose();
  }
});

it('keeps its clip, flame and saved fuel across tile sleep, and the flame follows its status', async () => {
  const s = setup();
  try {
    const spawnFlame = vi.spyOn(FireFxHost.prototype, 'spawnNightlightFlame');
    await s.registry.restoreAll({ [ID]: [record(300)] });
    const inst = s.light();
    const flame = spawnFlame.mock.results[0].value.instance;
    s.awake.set(false);
    await settle();
    expect([inst.status.value, flame.status.value]).toEqual(['asleep', 'asleep']);
    expect(s.registry.exportRecords()[ID]).toEqual([record(300)]);
    s.awake.set(true);
    await settle();
    expect([inst.status.value, flame.status.value]).toEqual(['active', 'active']);
    expect(inst.sprite.currentAnimation).toBe('idle');
    expect(s.flame()).toMatchObject({ animation: 'level3' });
  } finally {
    s.dispose();
  }
});

it('c_spawn, nightmare fuel and c_save round-trip the fuel; c_give is refused', async () => {
  const first = setup(new THREE.Vector3(9, 0, -6));
  let entities;
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, first.inventory, id => first.registry.spawn(id))).ok).toBe(
      true,
    );
    expect((await executeDebugCommand(`c_give("${ID}")`, first.inventory)).ok).toBe(false);
    const inst = first.light();
    const { fueled } = inst.components;
    expect(fueled.currentfuel).toBe(CONFIG.fueled.start);
    expect((await executeDebugCommand('c_give("nightmarefuel")', first.inventory)).ok).toBe(true);
    const fuel = first.inventory.FindItem(item => item.prefab === 'nightmarefuel')!;
    expect(fueled.TakeFuelItem(fuel as never)).toBe(true);
    expect(fueled.currentfuel).toBe(CONFIG.fueled.start + 180);
    expect(first.flame()).toMatchObject({ animation: 'level3' });
    entities = await first.save();
  } finally {
    first.dispose();
    unbindTiles?.();
  }
  const second = setup();
  try {
    const [saved] = entities[ID]!;
    expect(saved.components).toEqual({ building: {}, fueled: { fuel: 360 } });
    await second.registry.restoreAll({ [ID]: entities[ID]! });
    const inst = second.light();
    expect(inst.position.toArray()).toEqual(saved.transform.position);
    expect(inst.components.fueled.currentfuel).toBe(360);
    expect(second.flame()).toMatchObject({ animation: 'level3' });
  } finally {
    second.dispose();
  }
});
