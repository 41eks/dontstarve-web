import { TurfMap } from '../../packages/prefab/src/turfMap';
import { TheWorld } from '../../packages/prefab/src/TheWorld';
import { wilsonPlayer } from '../fixtures/wilsonPlayer';
import { withEntity } from '../fixtures/entityFixture';
import * as THREE from 'three';
import { createInventoryStore } from '../fixtures/testInventory';
import { testPlayer } from '../fixtures/testPlayer';
import { PlayerController } from '../../packages/stategraphs/src/playercontroller';
import { testLocomotor } from '../fixtures/testLocomotor';
import { createEquipmentExistenceState, scheduler } from '../../packages/signals/src';
import { bindWorldControls } from '../../src/InputManager';
import { PointerRaycaster } from '../../packages/stategraphs/src/pointerRaycaster';
import { PlayerActionPicker } from '../../packages/stategraphs/src/playeractionpicker';

/** Standalone art fixtures share the production input path with a deterministic animation clock. */
export function fixturePickup(
  scene: THREE.Scene,
  camera: THREE.Camera,
  renderer: THREE.WebGLRenderer,
  player = withEntity(new THREE.Group(), 'wilson'),
  inventory = createInventoryStore(),
) {
  const graph = wilsonPlayer(() => 0.25).sg;
  const animation = { stategraph: graph };
  // The walk reads TheWorld.Pathfinder: land everywhere.
  TheWorld.BindMap(new TurfMap(1000));
  // The player's own locomotor; settle() steps the player onto the target, where the walked-to action arrives.
  const walker = testLocomotor(player);
  const world = { scene, camera, renderer, player, ground: new THREE.Group() };
  const pointer = new PointerRaycaster(world);
  const mouseActions = new PlayerActionPicker(pointer);
  const controller = new PlayerController(
    { ...world, mouseActions },
    animation.stategraph,
    walker.locomotor,
    createEquipmentExistenceState('HANDS'),
    testPlayer({ model: player, inventory }),
  );
  const unbindControls = bindWorldControls(renderer.domElement, controller);
  let allowed = true;
  const give = inventory.GiveItem.bind(inventory),
    equip = inventory.Equip.bind(inventory);
  inventory.GiveItem = (...args) => allowed && give(...args);
  inventory.Equip = (...args) => allowed && equip(...args);
  return {
    inventory,
    player,
    setAllowed(value: boolean) {
      allowed = value;
    },
    updatePointer(position: Pick<PointerEvent, 'clientX' | 'clientY'>) {
      pointer.trackPointer(position);
      pointer.updateHover();
    },
    settle() {
      walker.arrive();
      scheduler.advance(0.2);
      scheduler.advance(0.5);
    },
    dispose() {
      unbindControls();
      controller.dispose();
      mouseActions.dispose();
    },
  };
}
