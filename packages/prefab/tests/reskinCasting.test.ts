import { bindTestCamera } from '../../../tests/fixtures/worldContentFixture';
import { playPickup } from '../src/player_common';
import { testLocomotor } from '../../../tests/fixtures/testLocomotor';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { pickupDoer } from '../../../tests/fixtures/playerDoer';
import { createPlayerEquipper } from '../../../tests/fixtures/playerEquipFixture';
import { advancePlayer } from '../../../tests/fixtures/playerVisual';

import { findActionEntity } from '../src/actionEntity';
import { prefabInstance as lookupPrefabInstance } from '../src/prefabInstance';
import { actionTool } from '../../../tests/fixtures/actionFixtures';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { performPickupAction } from '../../stategraphs/src/pickup';
import * as THREE from 'three';
import { withEntity } from '../../../tests/fixtures/entityFixture';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { playerInst, createPlayer, type PlayerInstance } from '../../../tests/fixtures/playerVisual';
import { ReskinEffects, nextReskin, reskinEntity, reskinTargetOf } from '../src/reskin_tool';
import { SpriteResources } from '@dontstarve-web/display';
import { PlayerController } from '../../stategraphs/src/playercontroller';
import { getActionString } from '../../stategraphs/src/actions';
import { registerActionEntity, disposeActionEntity } from '../src/actionEntity';
import { PlayerActionPicker } from '../../stategraphs/src/playeractionpicker';
import { PointerRaycaster } from '../../stategraphs/src/pointerRaycaster';
import { createEquipmentExistenceState } from '../../signals/src';
import definitions from '../src/definitions.json';
import { managedBuildings } from '../../../tests/fixtures/managedBuildings';
import { ItemWorldFixture, itemAt } from '../../../tests/fixtures/itemWorldFixture';
import { equipmentSlotAddress } from '../../inventory/src';
import type { WorldContext } from '../src/worldContext';
import { DisposeSounds } from '../src/sound';
import { prefabDisplay } from '../../display/src/prefabDisplay';
import { BufferedAction } from '../../stategraphs/src/bufferedaction';
import { bufferingStategraph } from '../../../tests/fixtures/bufferingStategraph';
import type { EntitySaveRecord } from '../src/saveRecord';

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('fetch', async (url: string) => {
    const path = String(url).slice(String(url).indexOf('dst/data/') + 9);
    return new Response(await readFile(new URL(`../../../public/dst/data/${path}`, import.meta.url)));
  });
});
afterEach(() => {
  DisposeSounds();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setupWorld() {
  return {
    scene: new THREE.Scene(),
    player: withEntity(new THREE.Group(), 'wilson'),
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    renderer: { domElement: new EventTarget() },
    createCursorLabel: () => ({ show() {}, hide() {}, update() {} }),
  } as unknown as WorldContext;
}

function advance(animation: PlayerInstance, frames: number) {
  for (let frame = 0; frame < frames; frame++) {
    advancePlayer(animation, 1 / 30);
  }
}

it('casts at source frame nine once and cancels before commitment on unequip or another action', async () => {
  const player = await createPlayer('/dst/data/anim');
  const animation = playerInst(player);
  const animationEquipper = createPlayerEquipper(animation);
  const cast = vi.fn();
  const equip = () => {
    const tool = animationEquipper.equip('reskin_tool')!;
    tool.addTag('veryquickcast');
    return tool;
  };
  let equipped = equip();
  const push = () =>
    animation.sg.pushBufferedAction(new BufferedAction('CASTSPELL', cast, undefined, { invobject: equipped }));
  expect(push()).toBe(true);
  expect(push()).toBe(false);
  advance(animation, 8);
  expect(cast).not.toHaveBeenCalled();
  advance(animation, 1);
  expect(cast).toHaveBeenCalledOnce();
  advance(animation, 30);
  expect(cast).toHaveBeenCalledOnce();
  expect(animation.sg.isPerformingAction('CASTSPELL')).toBe(false);
  push();
  // The tick that commits the cast updates the state before it hands it the unequip.
  advance(animation, 7);
  await animationEquipper.equip(null);
  advance(animation, 30);
  expect(cast).toHaveBeenCalledOnce();
  equipped = equip();
  push();
  advance(animation, 8);
  playPickup(animation);
  advance(animation, 60);
  expect(cast).toHaveBeenCalledOnce();
});

it.each([undefined, 'reskin_tool_brush'])(
  'draws %s puff with its source build and removes it at animation end',
  async skinId => {
    const camera = bindTestCamera();
    const scene = new THREE.Scene();
    const effects = new ReskinEffects(scene);
    const fx = effects.prepare(skinId);
    // The hidden puff's display loads its art while the cast plays.
    await prefabDisplay(scene.children[0])!.artLoaded();
    expect(effects.renderEntities).toEqual([]);
    fx.play(new THREE.Vector3(4, 0, 7), 'cookpot');
    await new Promise(resolve => setTimeout(resolve, 0));
    const [{ object, footPosition }] = effects.renderEntities;
    expect(footPosition.toArray()).toEqual([4, 0, 7]);
    expect(object.position.toArray()).toEqual([4, 1.5, 7]);
    expect(object.scale.toArray()).toEqual([1.4, 1.4, 1.4]);
    expect(lookupPrefabInstance(object)!.hasTag('FX')).toBe(true);
    expect(lookupPrefabInstance(object)!.persists).toBe(false);
    expect(lookupPrefabInstance(object)!.sprite.sprite.value.lightOverride).toBe(skinId ? 0 : 1);
    const mesh = object.children[0].children[0].children[0] as THREE.Mesh;
    expect(mesh.geometry.drawRange.count).toBeGreaterThan(0);
    expect((mesh.material as THREE.MeshBasicMaterial[]).every(material => material.forceSinglePass)).toBe(true);
    expect(
      (mesh.material as THREE.Material[]).some(material => material.name === `ground:${skinId ?? 'reskin_tool_fx'}`),
    ).toBe(true);
    const quaternion = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 1);
    camera.turn(quaternion);
    for (let frame = 0; frame < 15; frame++) {
      effects.update(1 / 30);
    }
    // The puff only plays its clip, so the shared batches draw it (a skin's shadow_dust is part of the appearance they
    // share) and turn it to the camera in their shader.
    expect(prefabDisplay(object)!.drawnInstanced).toBe(true);
    expect(effects.renderEntities).toHaveLength(1);
    effects.update(1 / 30);
    expect(effects.renderEntities).toEqual([]);
    expect(scene.children).toEqual([]);
    effects.dispose();
    camera.unbind();
  },
);

it('shares FX geometry while keeping playback independent and discarding unused messages', async () => {
  const scene = new THREE.Scene();
  const effects = new ReskinEffects(scene);
  const first = effects.prepare();
  const second = effects.prepare();
  const unused = effects.prepare();
  unused.dispose();
  effects.update(0);
  expect(scene.children).toHaveLength(2);
  await Promise.all(scene.children.map(model => prefabDisplay(model)!.artLoaded()));
  const position = new THREE.Vector3(3, 0, 4);
  first.play(position, 'treasurechest');
  second.play(position, 'treasurechest');
  await new Promise(resolve => setTimeout(resolve, 0));
  const [a, b] = effects.renderEntities;
  const meshA = a.object.children[0].children[0].children[0] as THREE.Mesh;
  const meshB = b.object.children[0].children[0].children[0] as THREE.Mesh;
  expect(meshA.geometry).toBe(meshB.geometry);
  // Each puff is lit by its own light override, over the same atlas pages.
  const maps = (mesh: THREE.Mesh) => (mesh.material as THREE.MeshBasicMaterial[]).map(({ map }) => map);
  expect(maps(meshA)).toEqual(maps(meshB));
  const release = vi.fn();
  meshA.geometry.addEventListener('dispose', release);
  // Moving the target later does not move its independently positioned puff.
  position.set(30, 0, 40);
  expect(a.footPosition.toArray()).toEqual([3, 0, 4]);
  lookupPrefabInstance(a.object)!.remove();
  effects.update(0);
  expect(effects.renderEntities).toEqual([b]);
  expect(release).not.toHaveBeenCalled();
  for (let frame = 0; frame < 16; frame++) {
    effects.update(1 / 30);
  }
  expect(scene.children).toEqual([]);
  expect(release).not.toHaveBeenCalled();
  effects.dispose();
  expect(release).toHaveBeenCalledOnce();
});

it('cycles building skins while preserving the container root, identity, state and saved foot', async () => {
  const world = setupWorld();
  const placement = managedBuildings(world, { consume: () => false });
  const record: EntitySaveRecord = {
    id: 'e_open_chest',
    transform: { position: [3, 0, 4], rotationY: 0 },
    components: { building: {}, container: { items: {} } },
  };
  const root = await placement.spawnFromSave('treasurechest', record);
  const target = reskinTargetOf(lookupPrefabInstance(root))!;
  const skins = Object.keys(definitions.animatedBuildings.treasurechest.skinArchives);
  expect(placement.exportRecords()[0].record.skinname).toBeUndefined();
  const fx = { play: vi.fn(), dispose: vi.fn() };
  const tool = actionTool('reskin_tool');
  // spellCB chooses the skin at the cast and spawns its fx through the scene presenter the held tool is bound to.
  const doer = testPlayer({ model: world.player });
  tool.entity.BindWorld({ ...tool.entity.worldServices, reskinEffects: { prepare: () => fx } });
  tool.entity.components.spellcaster!.CastSpell(findActionEntity(root), root.position, doer);
  expect(fx.play).toHaveBeenCalledExactlyOnceWith(new THREE.Vector3(3, 0, 4), 'treasurechest');
  expect(world.scene.children).toEqual([root]);
  expect(lookupPrefabInstance(root)?.entityId).toBe(record.id);
  expect(placement.exportRecords()[0].record).toMatchObject({
    id: record.id,
    transform: record.transform,
    skinname: skins[0],
    components: { building: {} },
  });
  expect(lookupPrefabInstance(root)!.saveRecord!.components.container).toEqual(record.components.container);
  // The final skin returns to the base rather than dropping an unsupported skin ID into the save.
  expect(nextReskin(skins, skins.at(-1))).toBeUndefined();
  expect(nextReskin(skins)).toBe(skins[0]);
  // GetNextSkin runs at each cast, from the skin the entity has then.
  expect(reskinEntity(target)).toBe(true);
  expect(placement.exportRecords()[0].record.skinname).toBe(skins[1]);
});

it('reskins dropped items without changing their count or entity ID and preserves the skin on pickup', async () => {
  const world = setupWorld();
  const inventory = createPickupInventory();
  const picked = vi.spyOn(inventory, 'Equip');
  const manager = new ItemWorldFixture(
    world.scene,
    world.camera,
    world.renderer,
    inventory,
    '/dst/data/anim',
    world.player,
  );
  await manager.spawnFromSave(
    'e_staff',
    {
      itemId: 'greenstaff',
      count: 1,
      remainingUses: 4,
      name: '拆解魔杖',
      icon: 'greenstaff.tex',
      atlas: 'images/inventoryimages.xml',
    },
    new THREE.Vector3(3, 0, 4),
  );
  const first = manager.reskinTargets[0];
  const fx = { play: vi.fn(), dispose: vi.fn() };
  expect(reskinEntity(first, undefined, fx)).toBe(true);
  expect(fx.play).toHaveBeenCalledExactlyOnceWith(new THREE.Vector3(3, 0, 4), 'greenstaff');
  expect(first.isValid()).toBe(true);
  expect(manager.reskinTargets[0]).toBe(first);
  expect(manager.exportRecords()[0]).toMatchObject({
    id: 'e_staff',
    transform: { position: [3, 0, 4] },
    skinname: 'greenstaff_an',
    components: { finiteuses: { uses: 4 } },
  });
  expect(manager.reskinTargets[0].isValid()).toBe(true);
  const canvas = world.renderer.domElement;
  Object.assign(canvas, { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) });
  vi.spyOn(THREE.Raycaster.prototype, 'intersectObjects').mockReturnValue([
    {
      object: manager.reskinTargets[0].transform.model.children[0].children[0],
      point: new THREE.Vector3(),
      distance: 1,
    } as THREE.Intersection,
  ]);
  performPickupAction(itemAt(manager.reskinTargets[0].transform.model), pickupDoer(world.player, inventory));
  expect(picked).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'e_staff', prefab: 'greenstaff', skinId: 'greenstaff_an' }),
  );
  expect(inventory.getEntity(equipmentSlotAddress('hand'))?.components.finiteuses.remaining).toBe(4);
  expect(manager.exportRecords()).toEqual([]);
});

it('offers CASTSPELL on any entity, honors nomagic and fails an unskinnable or unequipped cast at impact', async () => {
  const world = setupWorld();
  Object.assign(world.renderer.domElement, {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
  });
  world.camera.position.set(0, 2, 8);
  world.camera.lookAt(0, 0, 0);
  world.camera.updateMatrixWorld();
  const picker = (world.mouseActions = new PlayerActionPicker(new PointerRaycaster(world)));
  const model = withEntity(new THREE.Group(), 'twigs');
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  model.add(mesh);
  world.scene.add(model);
  const entity = registerActionEntity(lookupPrefabInstance(model)!);
  expect(reskinTargetOf(lookupPrefabInstance(model))).toBeUndefined();
  const equipped = createEquipmentExistenceState('HANDS');
  const tool = actionTool('reskin_tool');
  equipped.set(tool);
  const animation = bufferingStategraph();
  const fx = { play: vi.fn(), dispose: vi.fn() };
  const effects = { prepare: vi.fn(() => fx) };
  tool.entity.BindWorld({ ...tool.entity.worldServices, reskinEffects: effects });
  const doer = testPlayer({ model: world.player });
  // The player's own locomotor; `walk` lets it arrive at the target.
  const walker = testLocomotor(world.player);
  const controller = new PlayerController(world, animation.graph, walker.locomotor, equipped, doer, () => false);
  const walk = (action: Parameters<typeof controller.DoAction>[0]) => {
    const done = controller.DoAction(action);
    walker.arrive();
    return done;
  };
  try {
    picker.pointer.trackPointer({ clientX: 50, clientY: 50 } as PointerEvent);
    picker.pointer.updateHover();
    // componentactions EQUIPPED.spellcaster: castontargets on the right button; CASTSPELL.strfn is the tool's spelltype.
    expect(picker.getMouseActions().right).toMatchObject({
      action: 'CASTSPELL',
      invobject: tool.entity,
      target: entity,
    });
    expect(getActionString(picker.getMouseActions().right!)).toBe('打扫');
    entity.addTag('nomagic');
    expect(picker.getMouseActions().right).toBeUndefined();
    entity.removeTag('nomagic');
    expect(walk(controller.createAction(picker.getMouseActions().right!)!)).toBe(true);
    expect(animation.last).toMatchObject({ action: 'CASTSPELL', invobject: tool.entity });
    // No skin operation: CanCast fails at the hit frame and no fx is spawned.
    expect(animation.hit()).toBe(false);
    expect(effects.prepare).not.toHaveBeenCalled();
    expect(tool.entity._cached_reskinname!.size).toBe(0);
    animation.finish();
    // A skinnable target whose tool left the hand before the hit frame keeps its skin.
    const skinned = lookupPrefabInstance(model)!;
    skinned.sprite.setSkinSource({
      archives: { icebox_crystal: 'icebox_crystal.zip' },
      art: new SpriteResources().archives,
    });
    expect(reskinTargetOf(skinned)).toBe(skinned);
    expect(walk(controller.createAction(picker.getMouseActions().right!)!)).toBe(true);
    equipped.set(null);
    expect(animation.hit()).toBe(false);
    expect(reskinTargetOf(skinned)!.sprite.skinId.value).toBeUndefined();
    expect(fx.play).not.toHaveBeenCalled();
    lookupPrefabInstance(model)!.remove();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(findActionEntity(model)).toBeUndefined();
  } finally {
    controller.dispose();
    picker.dispose();
    disposeActionEntity(findActionEntity(model));
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});
