import { trackInWorld } from '../../../tests/fixtures/entsFixture';
import { fixedCamera } from '../src/followcamera';
import { wilsonPlayer } from '../../../tests/fixtures/wilsonPlayer';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { collectEquippedItemActions } from '../../stategraphs/src/componentactions';
import * as THREE from 'three';
import { withEntity } from '../../../tests/fixtures/entityFixture';
import { afterEach, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { Burnable } from '../../componets/src/burnable';
import { Propagator } from '../../componets/src/propagator';
import { PlayerController } from '../../stategraphs/src/playercontroller';
import { Locomotor } from '../src/locomotor';
import { WORLD_SCALE } from '../src/tile';
import type { ActionWorldContext } from '../../stategraphs/src/actionContext';
import { createSignal, type HandEquipment } from '../../signals/src';
import { ItemEntity } from '../../inventory/src';
import { TORCH_FUEL, configureTorchEntity } from '../src/torch';
import { registerActionEntity } from '../src/actionEntity';
import { managedBuildings } from '../../../tests/fixtures/managedBuildings';
import type { PlaceableBuildingInteractionChange } from '../../../src/placeableBuilding';
import type { WorldContext } from '../src/worldContext';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { prefabInstance } from '../src/prefabInstance';
import { addComponent } from '../src/components';
import { workTargets } from '../../../tests/fixtures/workTargets';
import { testItem, testRestoreItem } from '../../../tests/fixtures/testInventory';
import { scheduler } from '../../componets/src/gameTimeScheduler';

vi.mock('../src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop: vi.fn() })),
}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('spreads source heat to nearby combustible structures through smoldering before ignition', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const first = withEntity(new THREE.Group(), 'treasurechest'),
    second = withEntity(new THREE.Group(), 'cookpot');
  second.position.x = 2;
  const source = registerActionEntity(prefabInstance(first)!),
    target = registerActionEntity(prefabInstance(second)!);
  for (const inst of [source, target]) {
    trackInWorld(inst as never);
    addComponent(inst, 'burnable', Burnable);
    inst.components.propagator = new Propagator(inst, 'small');
  }
  source.components.burnable!.Ignite();
  let smoldered = false;
  try {
    for (let step = 0; step < 80 && !target.components.burnable!.IsBurning(); step++) {
      scheduler.advance(0.5);
      smoldered ||= target.hasTag('smolder');
    }
    expect(smoldered).toBe(true);
    expect(target.components.burnable!.IsBurning()).toBe(true);
    expect(target.hasTag('smolder')).toBe(false);
    source.components.burnable!.Extinguish();
    // Ignite's StopSmoldering cleared the heat; what it takes up afterwards decays.
    scheduler.advance(0.5);
    target.components.propagator!.AddHeat(5);
    const before = target.components.propagator!.currentheat.value;
    scheduler.advance(2);
    expect(target.components.propagator!.currentheat.value).toBeLessThan(before);
  } finally {
    for (const inst of [source, target]) {
      inst.components.burnable!.dispose();
      inst.components.propagator!.dispose();
    }
  }
});

it('walks to the foot, cancels on unequip and commits LIGHT once at frame 13 without spending extra torch fuel', () => {
  vi.stubGlobal('window', new EventTarget());
  const scene = new THREE.Scene(),
    model = withEntity(new THREE.Group(), 'treasurechest');
  // The player inst: LIGHT pushes onstartedfire on it.
  const doer = testPlayer(),
    player = doer.transform.model;
  model.position.set(20, 0, 0);
  scene.add(model);
  const target = registerActionEntity(prefabInstance(model)!);
  const burnable = addComponent(target, 'burnable', Burnable);
  const torch = testItem({ itemId: 'torch', count: 1, remainingFuel: 30 });
  torch.configure({ maxFuel: TORCH_FUEL, configureEntity: configureTorchEntity });
  const equipment = { itemId: 'torch', EQUIPSLOTS: 'HANDS' as const, entity: torch };
  const hand = createSignal<HandEquipment | null>(equipment);
  const graph = wilsonPlayer(() => 1).sg;
  const animation = { stategraph: graph };
  const locomotor = new Locomotor(
    { position: player.position, velocity: new THREE.Vector3() },
    { physicsRadius: 0.5 * WORLD_SCALE },
  );
  const world = {
    scene,
    player,
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    cameraFacing: createSignal(8),
    cameraHeading: createSignal(45),
    TheCamera: fixedCamera(45),
    renderer: { domElement: new EventTarget() },
  } as unknown as ActionWorldContext;
  const playerController = new PlayerController(world, animation.stategraph, locomotor, hand, doer, () => false);
  // EQUIPPED.lighter on the right button, then DoAction.
  const controller = {
    request: (inst: typeof target) =>
      collectEquippedItemActions(torch, doer, inst, true).includes('LIGHT') &&
      playerController.DoAction(playerController.createAction({ action: 'LIGHT', target: inst, invobject: torch })!),
    update: () => locomotor.update(16, 1 / 30),
    cancel: () => playerController.cancel(),
    dispose: () => playerController.dispose(),
  };
  const started = vi.fn();
  doer.ListenForEvent('onstartedfire', () => started());
  try {
    expect(collectEquippedItemActions(torch, undefined, target, false)).toEqual([]);
    expect(controller.request(target)).toBe(true);
    controller.update();
    expect(locomotor.bufferedAction).toBeDefined();
    player.position.x = 18.1;
    controller.update();
    expect(graph.stateName).toBe('catchonfire');
    expect(graph.hasStateTag('igniting')).toBe(true);
    scheduler.advance(12 / 30);
    expect(burnable.IsBurning()).toBe(false);
    hand.set(null);
    scheduler.advance(2);
    expect(burnable.IsBurning()).toBe(false);
    expect(started).not.toHaveBeenCalled();
    hand.set(equipment);
    controller.request(target);
    controller.update();
    scheduler.advance(12 / 30);
    expect(burnable.IsBurning()).toBe(false);
    scheduler.advance(1 / 30);
    expect(burnable.IsBurning()).toBe(true);
    scheduler.advance(3);
    expect(started).toHaveBeenCalledTimes(1);
    expect(torch.components.fueled!.currentfuel).toBe(30);
    expect(target.hasTag('fire')).toBe(true);
    expect(target.hasTag('canlight')).toBe(false);
    expect(controller.request(target)).toBe(false);
    burnable.Extinguish();
    target.addTag('fueldepleted');
    expect(controller.request(target)).toBe(false);
    target.addTag('burnableignorefuel');
    expect(controller.request(target)).toBe(true);
    controller.cancel();
    target.addTag('INLIMBO');
    expect(controller.request(target)).toBe(false);
  } finally {
    controller.dispose();
    burnable.dispose();
    torch.destroy();
  }
});

function structureFixture(onInteraction?: (change: PlaceableBuildingInteractionChange) => void) {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  const inventory = createPickupInventory(),
    scene = new THREE.Scene(),
    dropLoot = vi.fn();
  const world: WorldContext = {
    spawnItem: testItem,
    restoreItem: testRestoreItem,
    scene,
    player: new THREE.Group(),
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    cameraFacing: createSignal(8),
    cameraHeading: createSignal(45),
    TheCamera: fixedCamera(45),
    renderer: { domElement: new EventTarget() } as unknown as THREE.WebGLRenderer,
    dropLoot,
    registerContainer: (id, container) => inventory.registerContainer(id, container),
    unregisterContainer: (id, container) => inventory.unregisterContainer(id, container),
  };
  const placement = managedBuildings(world, { consume: () => false, onInteraction });
  return { inventory, scene, placement, dropLoot };
}

it('burns a cooking pot after 20 seconds, drops the product and disables cooking and container interactions', async () => {
  const { inventory, placement, dropLoot } = structureFixture();
  try {
    const model = await placement.spawnFromSave('cookpot', {
      id: 'burning_pot',
      transform: { position: [30, 0, 8], rotationY: 0 },
      skinname: 'cookpot_cauldron',
      components: { building: {}, stewer: { product: 'meatballs', remainingtime: 15 } },
    });
    prefabInstance(model)!.components.burnable!.Ignite();
    placement.update(19.9);
    expect(prefabInstance(model)!.listTags()).not.toContain('burnt');
    expect(dropLoot).not.toHaveBeenCalled();
    placement.update(0.1);
    expect(prefabInstance(model)!.sprite.currentAnimation).toBe('burnt');
    expect(prefabInstance(model)!.components.stewer).toBeUndefined();
    expect(prefabInstance(model)!.components.container).toBeUndefined();
    expect(placement.performContainerAction(model, 'COOK', {})).toBe(false);
    expect(dropLoot).toHaveBeenCalledExactlyOnceWith([{ itemId: 'meatballs', count: 1 }], new THREE.Vector3(30, 0, 8));
    placement.update(30);
    expect(dropLoot).toHaveBeenCalledTimes(1);
    const record = placement.exportRecords()[0].record;
    expect(record.components.building).toEqual({ burnt: true });
    expect(record.skinname).toBe('cookpot_cauldron');
    expect(record.components.stewer).toBeUndefined();
    workTargets('HAMMER', model)[0].work();
    // The display leaves the scene once its removal effect has run.
    await vi.waitFor(() => expect(model.parent).toBeNull());
    expect(placement.exportRecords()).toEqual([]);
  } finally {
    placement.dispose();
    inventory.dispose();
  }
});

it('burns an open chest through DefaultBurntStructureFn, drops its contents at its foot and reloads burnt', async () => {
  const changes = vi.fn();
  const { inventory, placement } = structureFixture(changes);
  const dropped: ItemEntity[] = [],
    dropItem = inventory.DropItem;
  // The store's drops, each the inst inventoryitem:OnDropped sets down.
  vi.spyOn(inventory, 'DropItem').mockImplementation(function (this: typeof inventory, ...args) {
    dropped.push(args[0]);
    return dropItem.apply(this, args);
  });
  try {
    const model = await placement.spawnFromSave('treasurechest', {
      id: 'open_chest',
      transform: { position: [3, 0, -6], rotationY: 0 },
      components: {
        building: {},
        container: { items: { 1: { id: 'chest_seeds', prefab: 'seeds', components: { stackable: { stack: 3 } } } } },
      },
    });
    const instance = prefabInstance(model)!,
      burntup = vi.fn();
    instance.ListenForEvent('burntup', burntup);
    const opener = prefabInstance(withEntity(new THREE.Group(), 'wilson'))!;
    opener.setPosition(3, 0, -6);
    instance.components.container!.Open(opener);
    expect(changes).toHaveBeenLastCalledWith({ buildId: 'treasurechest', isOpen: true, model });
    instance.components.burnable!.Ignite();
    placement.update(10);
    expect(instance.hasTag('burnt')).toBe(true);
    expect(burntup).toHaveBeenCalledOnce();
    expect(instance.sprite.currentAnimation).toBe('burnt');
    expect(changes).toHaveBeenLastCalledWith({ buildId: 'treasurechest', isOpen: false, model });
    expect(instance.components.container).toBeUndefined();
    expect(instance.components.burnable).toBeUndefined();
    expect(inventory.getContainer('world:treasurechest:open_chest')).toBeUndefined();
    expect(dropped.map(item => item.snapshot().entityId)).toEqual(['chest_seeds']);
    expect(dropped[0].transform.position.toArray()).toEqual([3, 0, -6]);
    const { record } = placement.exportRecords()[0];
    expect(record.components.building).toMatchObject({ burnt: true });
    const restored = prefabInstance(await structureFixture().placement.spawnFromSave('treasurechest', record))!;
    expect(restored.hasTag('burnt')).toBe(true);
    expect(restored.sprite.currentAnimation).toBe('burnt');
    expect(restored.components.container).toBeUndefined();
  } finally {
    placement.dispose();
  }
});
