import { wilsonPlayer } from '../../../tests/fixtures/wilsonPlayer';
import { withEntity } from '../../../tests/fixtures/entityFixture';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { addComponent } from '../../prefab/src/components';
import { registerActionEntity, disposeActionEntity, findActionEntity } from '../../prefab/src/actionEntity';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { PlayerActionPicker } from '../src/playeractionpicker';
import { PlayerController } from '../src/playercontroller';
import { Pickable } from '../../prefab/src/components/pickable';
import { Locomotor } from '../../prefab/src/locomotor';
import { WORLD_SCALE } from '../../prefab/src/tile';
import type { ActionWorldContext } from '../src/actionContext';
import type { PointerRaycaster } from '../src/pointerRaycaster';
import { EventEmitter } from '../../signals/src/EventEmitter';
import { createEquipmentExistenceState, scheduler } from '../../signals/src';
import type { PlayerActionEvents } from '../src/actionEvents';
import { createEmptyEntity, prefabInstance } from '../../prefab/src/prefabInstance';
import { canDoSceneAction, sceneActions } from '../../../tests/fixtures/sceneActions';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('uses component-owned pickable tags and blocks fire/intense without consulting prefab IDs', () => {
  const scene = new THREE.Scene();
  const { instance, display } = createEmptyEntity('grass');
  const model = display.model;
  scene.add(model);
  instance.addTag('plant');
  instance.addTag('custom');
  const component = addComponent(instance, 'pickable', Pickable);
  component.SetUp('log', 10);
  registerActionEntity(prefabInstance(model)!);
  expect(canDoSceneAction('PICK', model)).toBe(true);
  component.caninteractwith = false;
  expect(component.canbepicked).toBe(true);
  expect(canDoSceneAction('PICK', model)).toBe(false);
  expect(component.Pick({ giveItem: () => true })).toBe(false);
  component.caninteractwith = true;
  for (const tag of ['fire', 'intense']) {
    instance.addTag(tag);
    expect(sceneActions(model)).not.toContain('PICK');
    instance.removeTag(tag);
  }
  component.Pick({ giveItem: () => true });
  expect(instance.listTags()).toEqual(['plant', 'custom']);
  expect(canDoSceneAction('PICK', model)).toBe(false);
  scheduler.advance(10);
  expect(canDoSceneAction('PICK', model)).toBe(true);
  component.OnRemoveFromEntity();
  expect(sceneActions(model)).toEqual([]);
  expect(instance.listTags()).toEqual(['plant', 'custom']);
  disposeActionEntity(findActionEntity(model));
  instance.remove();
  display.dispose();
});

it('walks to the arrive distance, gives the PICK product to the doer inventory and releases unclaimed products', () => {
  vi.stubGlobal('window', new EventTarget());
  const scene = new THREE.Scene(),
    player = new THREE.Group();
  const { instance, display } = createEmptyEntity('grass');
  const model = display.model;
  instance.setPosition(20, 0, 0);
  scene.add(model);
  scene.add(player);
  instance.addTag('plant');
  const component = addComponent(instance, 'pickable', Pickable);
  component.SetUp('log', 10, 2);
  registerActionEntity(prefabInstance(model)!);
  const pointer = {
    trackPointer() {},
    beginFrame() {},
    endFrame() {},
    hoveredModel: model,
    dispose: vi.fn(),
  } as unknown as PointerRaycaster;
  const picker = new PlayerActionPicker(pointer),
    canvas = new EventTarget();
  const actionEvents = new EventEmitter<PlayerActionEvents>(),
    begin = vi.fn();
  const stopEvents = actionEvents.on('action:begin', begin);
  const stategraph = wilsonPlayer(() => 0.2).sg;
  const animation = { stategraph };
  const locomotor = new Locomotor(
    { position: player.position, velocity: new THREE.Vector3() },
    { physicsRadius: 0.5 * WORLD_SCALE },
  );
  const world = {
    scene,
    player,
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    mouseActions: picker,
    actionEvents,
    renderer: { domElement: canvas },
  } as unknown as ActionWorldContext;
  // pickable:Pick spawns the product and the picker's own inventory takes it.
  const inventory = createInventoryStore([]);
  const create = vi.spyOn(inventory.entities, 'create'),
    destroy = vi.spyOn(inventory.entities, 'destroy');
  const give = vi.spyOn(inventory, 'GiveItem');
  const doer = testPlayer({ model: withEntity(player, 'wilson'), inventory });
  const product = (call: number) => create.mock.results[call].value;
  let manual = false;
  const controller = new PlayerController(
    world,
    animation.stategraph,
    locomotor,
    createEquipmentExistenceState('HANDS'),
    doer,
    () => manual,
  );
  const click = () => controller.OnControl('PRIMARY', true, { clientX: 0, clientY: 0 });
  try {
    expect(picker.getMouseActions().left).toMatchObject({ action: 'PICK', target: { prefab: 'grass' }, doer });
    expect(click()).toBe(true);
    expect(begin).toHaveBeenCalledExactlyOnceWith({ owner: controller, action: 'PICK' });
    expect(locomotor.destination).toBeDefined();
    expect(stategraph.stateName).not.toBe('dolongaction');
    player.position.x = 20 - 1.9;
    locomotor.update(16, 1 / 30);
    expect(stategraph.stateName).toBe('dolongaction');
    scheduler.advance(1);
    expect(create).toHaveBeenCalledExactlyOnceWith({ itemId: 'log', count: 2 });
    expect(give).toHaveBeenCalledWith(product(0), new THREE.Vector3(20, 0, 0));
    expect(inventory.count('log')).toBe(2);
    expect(component.OnSave()).toMatchObject({ picked: true });
    expect(destroy).not.toHaveBeenCalled();

    // An inventory that refuses the product leaves the plant unpicked and destroys the spawned product.
    give.mockReturnValue(false);
    scheduler.advance(10);
    expect(component.canbepicked).toBe(true);
    player.position.x = 0;
    click();
    expect(begin).toHaveBeenCalledTimes(2);
    manual = true;
    controller.update();
    expect(locomotor.bufferedAction).toBeUndefined();
    manual = false;
    player.position.x = 20 - 1.9;
    click();
    scheduler.advance(1);
    expect(give).toHaveBeenCalledTimes(2);
    expect(component.OnSave()).toEqual({});
    expect(component.canbepicked).toBe(true);
    expect(destroy).toHaveBeenCalledExactlyOnceWith(product(1));
  } finally {
    controller.dispose();
    instance.remove();
    display.dispose();
    inventory.dispose();
    expect(pointer.dispose).not.toHaveBeenCalled();
    expect(picker.getMouseActions().left).toBeUndefined();
    component.OnRemoveFromEntity();
    disposeActionEntity(findActionEntity(model));
    picker.dispose();
    stopEvents();
  }
});
