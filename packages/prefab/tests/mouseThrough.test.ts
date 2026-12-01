import * as THREE from 'three';
import { afterEach, expect, it } from 'vitest';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { withEntity } from '../../../tests/fixtures/entityFixture';
import { testItem } from '../../../tests/fixtures/testInventory';
import { Workable } from '../../componets/src/workable';
import { addComponent } from '../src/components';
import { actionEntities, disposeActionEntity, registerActionEntity } from '../src/actionEntity';
import { prefabInstance } from '../src/prefabInstance';
import { configureEquipmentEntity } from '../src/handEquipment';
import { mouseTargets } from '../src/mouseTargets';
import { CanMouseThroughWithoutActions } from '../src/mouseThrough';
import { PointerRaycaster } from '../../stategraphs/src/pointerRaycaster';
import { PlayerActionPicker, type MouseActionCandidate } from '../../stategraphs/src/playeractionpicker';

afterEach(() => {
  expect([...actionEntities()]).toHaveLength(0);
  expect(mouseTargets.size).toBe(0);
});

/** Three registered entities on the pointer's ray, nearest first: a tree, a rock behind it and a player behind both. */
function setup() {
  const scene = new THREE.Scene(),
    geometry = new THREE.PlaneGeometry(2, 2),
    material = new THREE.MeshBasicMaterial();
  const plane = (z: number) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.z = z;
    scene.add(mesh);
    return mesh;
  };
  const tree = plane(2),
    rock = plane(0),
    other = plane(-2);
  scene.updateMatrixWorld(true);
  const trees = registerActionEntity(prefabInstance(withEntity(tree as unknown as THREE.Group, 'evergreen'))!);
  const rocks = registerActionEntity(prefabInstance(withEntity(rock as unknown as THREE.Group, 'rock1'))!);
  const players = registerActionEntity(prefabInstance(withEntity(other as unknown as THREE.Group, 'wilson'))!);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.z = 10;
  camera.updateMatrixWorld();
  const renderer = {
    domElement: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) },
  } as unknown as THREE.WebGLRenderer;
  const pointer = new PointerRaycaster({ camera, renderer }),
    picker = new PlayerActionPicker(pointer);
  pointer.trackPointer({ clientX: 50, clientY: 50 });
  /** Input:OnUpdate, then the entity the mouse is over. */
  const hovered = () => {
    pointer.updateHover();
    return picker.targetModel;
  };
  return {
    tree,
    rock,
    other,
    trees,
    rocks,
    players,
    picker,
    hovered,
    dispose() {
      for (const entity of [trees, rocks, players]) {
        disposeActionEntity(entity);
      }
      picker.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}

it("goes through an entity the player has no action on, as farm_soil.lua's CanMouseThrough does", () => {
  const s = setup();
  try {
    // A plain entity keeps the mouse whatever the player can do with it, as an entity without CanMouseThrough in Lua.
    expect(s.hovered()).toBe(s.tree);
    s.trees.CanMouseThrough = CanMouseThroughWithoutActions;
    s.rocks.CanMouseThrough = CanMouseThroughWithoutActions;
    s.players.CanMouseThrough = CanMouseThroughWithoutActions;
    // The picker's actions decide, each button on the entity alone.
    let acting: THREE.Object3D | undefined;
    s.picker.register(model =>
      model && model === acting
        ? [{ action: { action: 'MINE' }, model, button: 'right' } satisfies MouseActionCandidate]
        : [],
    );
    acting = s.rock;
    expect(s.hovered()).toBe(s.rock);
    acting = s.tree;
    expect(s.hovered()).toBe(s.tree);
    // Through every entity, keepnone: the mouse is over nothing, so a click is the ground's.
    acting = undefined;
    s.players.removeTag('player');
    expect(s.hovered()).toBeUndefined();
    // A player stops the search; with keepnone it is the entity under the mouse.
    s.players.addTag('player');
    expect(s.hovered()).toBe(s.other);
  } finally {
    s.dispose();
  }
});

it("asks the bound player's own actions: a tree catches the mouse only while the held axe can chop it", () => {
  const s = setup();
  const axe = testItem({ itemId: 'axe', count: 1 });
  configureEquipmentEntity(axe);
  try {
    s.trees.CanMouseThrough = CanMouseThroughWithoutActions;
    addComponent(s.trees, 'workable', Workable).SetWorkAction('CHOP');
    let held: typeof axe | undefined;
    s.picker.bindPlayer(testPlayer(), () => held);
    // Empty-handed, the player cannot act on the tree: the mouse reaches the rock behind it.
    expect(s.hovered()).toBe(s.rock);
    held = axe;
    expect(s.hovered()).toBe(s.tree);
    expect(s.picker.getMouseActions().left?.action).toBe('CHOP');
  } finally {
    axe.destroy();
    s.dispose();
  }
});
