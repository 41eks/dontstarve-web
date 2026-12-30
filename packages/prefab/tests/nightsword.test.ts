import { nowhere } from '../../../tests/fixtures/nowhere';
import { startMovement } from '../src/player_common';
import { pickupDoer } from '../../../tests/fixtures/playerDoer';
import { withEntity } from '../../../tests/fixtures/entityFixture';
import { createPlayerEquipper } from '../../../tests/fixtures/playerEquipFixture';
import { advancePlayer, facePlayer } from '../../../tests/fixtures/playerVisual';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GroundItemAssets, GROUND_ITEM_DEFINITIONS, GROUND_ITEM_SKIN_SPECS } from '../src/groundItems';
import { createGroundItemVisual } from '../../../tests/fixtures/groundItemVisual';
import { nightswordVisual } from '../src/nightsword';
import { declaredSymbol } from '../../../tests/fixtures/animStateFixture';
import { playerInst, createPlayer } from '../../../tests/fixtures/playerVisual';
import { AnimState } from '../../animation/src/animState';
import { ItemWorldFixture, itemAt, itemEntities } from '../../../tests/fixtures/itemWorldFixture';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { executeDebugCommand } from '../../../src/debugCommands';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { inventorySlotAddress, equipmentSlotAddress } from '../../inventory/src';
import { performPickupAction } from '../../stategraphs/src/pickup';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { serializeSave } from '../../../src/save/serialize';
import { deserializeSave } from '../../../src/save/deserialize';
import { loadSavedInventory } from '../../../src/save/inventoryState';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { Sanity } from '../../componets/src/sanity';
import { reskinEntity } from '../src/reskin_tool';

vi.mock('../src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop() {} })),
}));
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('uses separate source ground and equipped art and renders a skin while moving and changing facing', async () => {
  const assets = new GroundItemAssets();
  const player = await createPlayer('/dst/data/anim');
  const animation = playerInst(player);
  const animationEquipper = createPlayerEquipper(animation);
  const mesh = player.getObjectByProperty('isMesh', true) as THREE.Mesh<
    THREE.BufferGeometry,
    THREE.MeshBasicMaterial[]
  >;
  const usedMaterials = () => mesh.geometry.groups.map(group => mesh.material[group.materialIndex!].name);
  try {
    expect(GROUND_ITEM_DEFINITIONS.nightsword).toMatchObject({
      name: '暗夜剑',
      icon: 'nightsword.tex',
      atlas: 'images/inventoryimages.xml',
      bank: 'nightmaresword',
      animation: 'idle',
      animationArchive: 'nightmaresword.zip',
      // nightsword.lua's swap build too: the floater draws its swap symbol on floating_item.
      buildArchives: ['nightmaresword.zip', 'swap_nightmaresword.zip'],
    });
    expect(Object.keys(GROUND_ITEM_DEFINITIONS.nightsword.skinArchives)).toHaveLength(5);
    expect(GROUND_ITEM_SKIN_SPECS.nightsword_cotl).toMatchObject({ itemId: 'nightsword', icon: 'nightsword_cotl.tex' });
    const animState = new AnimState();
    nightswordVisual({ id: 'nightsword', prefab: 'nightsword' }).onequip({ AnimState: animState, PushEvent() {} });
    expect((await declaredSymbol(animState, assets, 'swap_object'))?.[0].materials[0].name).toBe(
      'ground:swap_nightmaresword',
    );
    expect(() => nightswordVisual({ id: 'nightsword', prefab: 'nightsword', skinId: 'pickaxe_invisible' })).toThrow(
      'Unknown nightsword skin',
    );
    for (const skinId of [undefined, 'nightsword_cotl']) {
      const ground = await createGroundItemVisual('nightsword', skinId);
      try {
        const groundMesh = ground.model.children[0].children[0].children[0] as THREE.Mesh<
          THREE.BufferGeometry,
          THREE.MeshBasicMaterial[]
        >;
        expect(groundMesh.geometry.drawRange.count).toBeGreaterThan(0);
        expect(groundMesh.material.some(material => material.name === `sprite:${skinId ?? 'nightmaresword'}`)).toBe(
          true,
        );
        animationEquipper.equip('nightsword', skinId);
        // SGwilson's equip handler plays item_out from idle; the held art shows as it runs.
        await vi.waitFor(() => {
          advancePlayer(animation, 1 / 30);
          expect(usedMaterials()).toContain(`ground:${skinId ?? 'swap_nightmaresword'}`);
        });
        for (const [facing, mirrored] of [
          ['up', false],
          ['down', false],
          ['side', true],
        ] as const) {
          facePlayer(animation, facing, mirrored);
          startMovement(animation, 'walk');
          advancePlayer(animation, 1 / 30);
          expect(usedMaterials()).toContain(`ground:${skinId ?? 'swap_nightmaresword'}`);
          expect(Array.from(mesh.geometry.getAttribute('position').array).every(Number.isFinite)).toBe(true);
          expect(mesh.material.every(material => material.forceSinglePass)).toBe(true);
        }
      } finally {
        ground.dispose();
      }
    }
    await animationEquipper.equip(null);
    expect(usedMaterials()).not.toContain('ground:nightsword_cotl');
    expect(usedMaterials()).not.toContain('ground:swap_nightmaresword');
  } finally {
    assets.dispose();
  }
});

it('spawns/gives individual swords, preserves failed drops and reskin/pickup identity, then saves and reloads ground and equipped swords', async () => {
  const inventory = createPickupInventory(),
    restoredInventory = createPickupInventory();
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(),
    player = withEntity(new THREE.Group(), 'wilson');
  const renderer = { domElement: new EventTarget() } as unknown as THREE.WebGLRenderer;
  player.position.set(3, 0, -6);
  const manager = new ItemWorldFixture(scene, camera, renderer, inventory, '/dst/data/anim', player);
  const restored = new ItemWorldFixture(
    new THREE.Scene(),
    camera,
    renderer,
    restoredInventory,
    '/dst/data/anim',
    player,
  );
  const registry = new EntityRegistry([], undefined, () => player.position);
  const sanity = new Sanity(
    { ...nowhere, StartUpdatingComponent: () => {}, components: { inventory }, hasTag: () => false },
    200,
  );
  sanity.SetCurrent(100);
  const currentSanity = sanity;
  registry.register(
    PREFAB_DEFINITIONS.groundItems,
    manager.registration(id => `spawn:${id}`),
  );
  try {
    expect((await executeDebugCommand('c_spawn("nightsword")', inventory, prefab => registry.spawn(prefab))).ok).toBe(
      true,
    );
    expect((await executeDebugCommand('c_give("nightsword", 2)', inventory)).ok).toBe(true);
    const hand = equipmentSlotAddress('hand'),
      bag = inventorySlotAddress(0);
    expect(inventory.get(bag)).toMatchObject({ itemId: 'nightsword', count: 1 });
    expect(inventory.get(inventorySlotAddress(1))).toMatchObject({ itemId: 'nightsword', count: 1 });
    expect(inventory.transfer(bag, hand, 1)).toBe(true);
    const entity = inventory.getEntity(hand)!;
    expect(inventory.handEquipment.value?.entity).toBe(entity);
    entity.setWet(true);
    const definition = { ...SAVE_CATALOG.items.nightsword, ...entity.snapshot() };
    const position = new THREE.Vector3(7, 0, 4);
    expect(await manager.drop(definition, position, () => false)).toBe(false);
    expect(inventory.getEntity(hand)).toBe(entity);
    expect(await manager.drop(definition, position, () => inventory.extract(hand, 1, entity) ?? false)).toBe(true);
    expect(inventory.handEquipment.value).toBeNull();
    const beforeSkin = manager.exportRecords().find(record => record.id === entity.id)!;
    expect(reskinEntity(manager.reskinTargets.find(target => target.id === entity.id)!)).toBe(true);
    expect(entity.skinId).toBe('nightsword_cotl');
    expect(entity.tile.value.wet).toBe(true);
    const groundRecord = manager.exportRecords().find(record => record.id === entity.id)!;
    expect(groundRecord.transform).toEqual(beforeSkin.transform);
    const model = manager.reskinTargets.find(target => target.id === entity.id)!.transform.model;
    expect(performPickupAction(itemAt(model), pickupDoer(player, inventory))).toBe(true);
    expect(inventory.getEntity(hand)).toBe(entity);
    expect(inventory.handEquipment.value?.skinId).toBe('nightsword_cotl');
    expect(manager.exportRecords().some(record => record.id === entity.id)).toBe(false);
    sanity.OnUpdate(30);
    expect(currentSanity.current).toBeCloseTo(87);
    const before = registry.exportRecords(),
      held = inventory.exportState();
    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: before,
              inventory: inventory.exportSaved(),
              elapsedSeconds: 12.5,
              playerTransform: { position: [3, 0, -6], rotationY: 0 },
              playerStats: { health: 150, hunger: 150, sanity: currentSanity.current },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG);
    loadSavedInventory(restoredInventory, saved, SAVE_CATALOG.recipes);
    restored.restoreEntities(saved.world.entities);
    expect(restored.exportEntities()).toEqual(itemEntities(before));
    expect(restoredInventory.exportState()).toEqual(held);
    expect(restoredInventory.getEntity(hand)!.snapshot()).toEqual(entity.snapshot());
    expect(saved.players.local.stats!.sanity).toBeCloseTo(87);
    const restoredComponent = new Sanity(
      {
        ...nowhere,
        StartUpdatingComponent: () => {},
        components: { inventory: restoredInventory },
        hasTag: () => false,
      },
      200,
    );
    restoredComponent.SetCurrent(saved.players.local.stats!.sanity);
    const restoredSanity = restoredComponent;
    restoredComponent.OnUpdate(30);
    expect(restoredSanity.current).toBeCloseTo(74);
    restoredComponent.dispose();
  } finally {
    sanity.dispose();
    registry.dispose();
    restored.dispose();
    inventory.dispose();
    restoredInventory.dispose();
  }
});
