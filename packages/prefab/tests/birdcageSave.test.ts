import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { fixedCamera } from '../src/followcamera';
import { BIRD_PERISH_TIME, configureBirdEntity } from '../src/birds';
import type { BirdcageInstance } from '../src/birdcage';
import { BIRDCAGE_CONFIG as CONFIG } from '../src/generated/birdcage.schema';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord, HeldEntityRecord } from '../src/saveRecord';
import * as sound from '../src/sound';
import type { WorldContext } from '../src/worldContext';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PlaceableBuildingPlacement } from '../../../src/placeableBuilding';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import type { ItemEntity, InventoryStack } from '@dontstarve-web/inventory';
import { SanityAura } from '../../componets/src/sanityaura';
import { createInventoryStore, testItem } from '../../../tests/fixtures/testInventory';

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
    items: ItemEntity[] = [],
    inventory = createInventoryStore();
  const hold = (item: ItemEntity) => {
    item.configure({ perishTime: BIRD_PERISH_TIME, configureEntity: configureBirdEntity });
    items.push(item);
    return item;
  };
  const spawnItem = (state: InventoryStack) => hold(testItem(state));
  // SpawnSaveRecord of a held item: SetPersistData, then the configuration its prefab's fn gives it.
  const restoreItem = (held: HeldEntityRecord) => {
    const item = testItem({ itemId: held.prefab, count: 1, entityId: held.id });
    item.SetPersistData(held.components);
    return hold(item);
  };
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
    spawnItem,
    restoreItem,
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
  const cage = () => [...prefabs.instances(ID)][0] as BirdcageInstance;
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
    cage,
    spawnItem,
    save,
    dispose: () => {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      for (const item of items) {
        item.destroy();
      }
      inventory.dispose();
      scheduler.dispose();
    },
  };
}

afterEach(() => {
  unbindTiles?.();
  unbindTiles = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const record: EntitySaveRecord = {
  id: 'cage',
  transform: { position: [3, 0, 6], rotationY: 0 },
  components: { building: {}, CAGE_STATE: '_sick', bird_type: 'canary' },
};

it('loads a sick cage with its Lua clip, tags, components, snow, aura and art, and keeps coughing', async () => {
  const s = setup();
  try {
    await s.registry.restoreAll({ [ID]: [record] });
    const inst = s.cage();
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle_sick.name, loop: false });
    for (const tag of [...CONFIG.tags, CONFIG.snow.tag]) {
      expect(inst.hasTag(tag)).toBe(true);
    }
    expect(Object.keys(inst.components).sort()).toEqual([...CONFIG.components].sort());
    await prefabDisplay(inst.transform.model)!.artLoaded();
    for (const archive of [CONFIG.archive, 'snow.zip']) {
      expect(s.fetch).toHaveBeenCalledWith(expect.stringContaining(`/dst/data/anim/${archive}`));
    }
    // GetBirdSanityAura: the bird's own aura, which no ported bird has.
    const aura = () => inst.components.sanityaura.GetBaseAura();
    expect(aura()).toBe(0);
    const bird = s.spawnItem({ itemId: 'crow', count: 1 });
    inst.components.occupiable!.Occupy(bird);
    expect(aura()).toBe(0);
    bird.components.sanityaura = new SanityAura({ addTag() {}, removeTag() {} });
    bird.components.sanityaura.aura = -0.5;
    expect(aura()).toBe(-0.5);
    // DoSickAnimationTask, from StartSickAnimationTask within two seconds.
    inst.components.occupiable!.Harvest();
    inst.OnLoad!(inst, record.components);
    s.scheduler.advance(2);
    expect([CONFIG.clips.idle_sick2.name, CONFIG.clips.idle_sick3.name]).toContain(inst.sprite.currentAnimation);
  } finally {
    s.dispose();
  }
});

it('c_spawn, an occupant and c_save round-trip across tile sleep; c_give is refused', async () => {
  const first = setup(new THREE.Vector3(9, 0, -6));
  let entities;
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, first.inventory, id => first.registry.spawn(id))).ok).toBe(
      true,
    );
    expect((await executeDebugCommand(`c_give("${ID}")`, first.inventory)).ok).toBe(false);
    const inst = first.cage();
    expect(inst.sprite.currentAnimation).toBe(CONFIG.initialClip);
    inst.components.occupiable!.Occupy(first.spawnItem({ itemId: 'robin', count: 1, freshnessPercent: 0.5 }));
    const saved = first.registry.exportRecords();
    first.awake.set(false);
    await settle();
    expect(inst.status.value).toBe('asleep');
    expect(first.registry.exportRecords()).toEqual(saved);
    first.awake.set(true);
    await settle();
    expect(inst.status.value).toBe('active');
    entities = await first.save();
  } finally {
    first.dispose();
    unbindTiles?.();
  }
  const second = setup();
  try {
    const [saved] = entities[ID]!;
    await second.registry.restoreAll({ [ID]: entities[ID]! });
    const inst = second.cage();
    expect(inst.position.toArray()).toEqual(saved.transform.position);
    expect([inst.CAGE_STATE, inst.bird_type]).toEqual(['_bird', 'robin']);
    expect(inst.components.occupiable!.GetOccupant()!.components.perishable.percent.value).toBeCloseTo(0.5);
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.idle_bird.name, loop: true });
  } finally {
    second.dispose();
  }
});
