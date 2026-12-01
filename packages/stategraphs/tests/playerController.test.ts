import { fixedCamera } from '../../prefab/src/followcamera';
import { createPlayerEquipper } from '../../../tests/fixtures/playerEquipFixture';
import { Combat } from '../../componets/src/combat';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { PrefabInstance } from '../../prefab/src/prefabInstance';
import { SpriteState } from '../../display/src';
import { addComponent } from '../../prefab/src/components';
import { Weapon } from '../../componets/src/weapon';
import { advancePlayer } from '../../../tests/fixtures/playerVisual';
import { playerDoer } from '../../../tests/fixtures/playerDoer';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter, createEquipmentExistenceState } from '../../signals/src';
import { Workable, type WorkAction } from '../../componets/src/workable';
import { createEmptyEntity } from '../../prefab/src/prefabInstance';
import { registerActionEntity } from '../../prefab/src/actionEntity';
import { Locomotor } from '../../prefab/src/locomotor';
import { rockWorld } from '../../../tests/fixtures/rockWorldFixture';
import { WORLD_SCALE } from '../../prefab/src/tile';
import { PlaySound } from '../../prefab/src/sound';
import { PlayerController } from '../src/playercontroller';
import { PlayerActionPicker } from '../src/playeractionpicker';
import { PointerRaycaster } from '../src/pointerRaycaster';
import { collectEquippedItemActions } from '../src/componentactions';
import { PlayerActionFilter, getActionString, isGhostValidAction } from '../src/actions';
import { Hauntable } from '../../componets/src/hauntable';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { ActionWorldContext } from '../src/actionContext';
import type { PlayerActionEvents } from '../src/actionEvents';
import { equipmentSlotAddress, inventorySlotAddress } from '../../inventory/src';
import { updateMovement } from '../../../src/updatePlayerMovement';
import { FIXED_TIMESTEP, MAX_SUBSTEPS } from '../../../src/physicsTiming';
import type { PlayerBody } from '../../../src/types/Player';
import { actionTool, netEntity } from '../../../tests/fixtures/actionFixtures';
import { bufferingStategraph } from '../../../tests/fixtures/bufferingStategraph';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { playerInst, createPlayer } from '../../../tests/fixtures/playerVisual';
import { workTargets } from '../../../tests/fixtures/workTargets';
import { TurfMap, WORLD_TILES } from '../../prefab/src/turfMap';
import { prefabWorldMap } from '../../../tests/fixtures/prefabWorldMapFixture';
import { Reader } from '../../componets/src/reader';
import { createSignal } from '../../signals/src';
import type { PlayerInstance } from '../../prefab/src/player_common';
import type { BookWorld } from '../../prefab/src/books';
import { testItem } from '../../../tests/fixtures/testInventory';

vi.mock('../../prefab/src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop() {}, setVolume() {}, isPlaying: () => true })),
}));
vi.mock('../../../src/InputManager', () => ({
  input: { isPressed: () => false, isManualMovement: { get: () => false }, isActionInterrupting: { get: () => false } },
}));

beforeEach(() => vi.stubGlobal('window', new EventTarget()));
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

/** A player with a picker, a real locomotor on the player's own position and a buffering stategraph. */
function setup(
  tool: Parameters<typeof actionTool>[0],
  isPaused?: () => boolean,
  map?: Parameters<typeof actionTool>[1],
) {
  const scene = new THREE.Scene(),
    canvas = new EventTarget();
  const { instance: playerInstance, display: playerDisplay } = createEmptyEntity('player');
  const player = playerDisplay.model;
  const actionEvents = new EventEmitter<PlayerActionEvents>();
  const world = {
    player,
    scene,
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    renderer: { domElement: canvas },
    actionEvents,
  } as unknown as ActionWorldContext;
  world.mouseActions = new PlayerActionPicker(new PointerRaycaster(world));
  const body = { position: player.position, velocity: new THREE.Vector3() };
  const locomotor = new Locomotor(body, { physicsRadius: 0.5 * WORLD_SCALE });
  const hand = createEquipmentExistenceState('HANDS');
  const equipped = actionTool(tool, map);
  hand.set(equipped);
  const animation = bufferingStategraph();
  let manual = false;
  const controller = new PlayerController(world, animation.graph, locomotor, hand, playerDoer(player), () => manual, {
    isPaused,
  });
  vi.spyOn(PointerRaycaster.prototype, 'trackPointer').mockImplementation(() => {});
  const pick = vi.spyOn(PointerRaycaster.prototype, 'pickMouseTarget');
  const created: { remove(): void }[] = [];
  const target = (prefab: string, action: WorkAction, position: THREE.Vector3) => {
    const { instance, display } = createEmptyEntity(prefab);
    created.push(instance);
    display.mount(scene);
    instance.copyPosition(position);
    const workable = addComponent(instance, 'workable', Workable);
    workable.SetWorkAction(action);
    workable.SetWorkLeft(3);
    const entity = registerActionEntity(instance);
    pick.mockReturnValue({ object: display.model } as unknown as THREE.Intersection);
    world.mouseActions!.pointer.updateHover();
    return { instance, display, entity, workable };
  };
  const click = (button: 0 | 2) =>
    controller.OnControl(button === 0 ? 'PRIMARY' : 'SECONDARY', true, {
      clientX: 0,
      clientY: 0,
    });
  return {
    world,
    player,
    playerInstance,
    locomotor,
    hand,
    equipped,
    body,
    animation,
    controller,
    target,
    click,
    actionEvents,
    moveManually: () => {
      manual = true;
    },
    dispose: () => {
      playerInstance.remove();
      playerDisplay.dispose();
      controller.dispose();
      world.mouseActions!.dispose();
      created.forEach(instance => instance.remove());
    },
  };
}

it('forwards only unconsumed primary and secondary canvas presses and unbinds on disposal', async () => {
  const { bindWorldControls, input } =
    await vi.importActual<typeof import('../../../src/InputManager')>('../../../src/InputManager');
  const canvas = new EventTarget();
  const world = { OnControl: vi.fn(() => true) };
  const dispose = bindWorldControls(canvas as HTMLCanvasElement, world);
  const press = (button: number, consumed = false) => {
    const event = Object.assign(new Event('pointerdown', { cancelable: true }), {
      button,
      pointerId: 3,
      clientX: 12,
      clientY: 34,
      altKey: true,
    });
    if (consumed) {
      event.preventDefault();
    }
    canvas.dispatchEvent(event);
  };
  try {
    press(0, true);
    press(1);
    press(0);
    press(2);
    // A release over UI still clears the world press, even if the event was consumed.
    const release = Object.assign(new Event('pointerup', { cancelable: true }), { button: 0, pointerId: 3 });
    release.preventDefault();
    window.dispatchEvent(release);
    expect(world.OnControl.mock.calls).toEqual([
      ['PRIMARY', true, { clientX: 12, clientY: 34, altKey: true }],
      ['SECONDARY', true, { clientX: 12, clientY: 34, altKey: true }],
      ['PRIMARY', false],
    ]);
    press(0);
    window.dispatchEvent(Object.assign(new Event('pointercancel'), { pointerId: 3 }));
    expect(world.OnControl).toHaveBeenLastCalledWith('PRIMARY', false);
    dispose();
    press(0);
    window.dispatchEvent(release);
    expect(world.OnControl).toHaveBeenCalledTimes(5);
  } finally {
    dispose();
    input.dispose();
  }
});

describe('PlayerController', () => {
  it('walks to empty ground and ignores world clicks while paused', () => {
    let paused = true;
    const s = setup('pickaxe', () => paused);
    try {
      const point = new THREE.Vector3(8, 0, 4);
      const project = vi.spyOn(PointerRaycaster.prototype, 'groundPoint').mockReturnValue(point);
      pickNothing(s.world.mouseActions!.pointer);
      expect(s.click(0)).toBe(false);
      expect(project).not.toHaveBeenCalled();
      expect(s.locomotor.destination).toBeUndefined();

      const start = vi.fn();
      s.actionEvents.on('action:begin', start);
      paused = false;
      expect(s.click(0)).toBe(true);
      expect(start).toHaveBeenCalledWith({ owner: s.controller, action: 'WALKTO' });
      expect(s.locomotor.destination).toEqual(point);
      expect(s.controller.bufferedAction).toBeUndefined();
      s.controller.OnControl('PRIMARY', false);
      s.controller.update(1);
      expect(s.locomotor.destination).toEqual(point);

      s.target('rock1', 'MINE', new THREE.Vector3(12, 0, 0));
      expect(s.click(0)).toBe(true);
      expect(s.controller.bufferedAction?.action).toBe('MINE');
      expect(s.locomotor.destination).toEqual(new THREE.Vector3(12, 0, 0));
    } finally {
      s.dispose();
    }
  });

  it('steers from the current pointer after eight frames and releases without clearing a later action', () => {
    let paused = false;
    const s = setup('pickaxe', () => paused);
    const walk = vi.spyOn(s.locomotor, 'goToPoint');
    const project = vi.spyOn(PointerRaycaster.prototype, 'groundPoint').mockReturnValue(new THREE.Vector3(20, 0, 0));
    try {
      pickNothing(s.world.mouseActions!.pointer);
      expect(s.click(0)).toBe(true);
      project.mockReturnValue(new THREE.Vector3(0, 0, 20));
      s.controller.update(8 / 30);
      expect(s.locomotor.destination).toEqual(new THREE.Vector3(20, 0, 0));

      s.controller.update(1 / 30);
      s.locomotor.update(16, 1 / 30);
      expect(s.locomotor.destination).toBeUndefined();
      expect(s.body.velocity.toArray()).toEqual([0, 0, 16]);
      project.mockReturnValue(new THREE.Vector3(-20, 0, 0));
      s.controller.update(1 / 30);
      s.locomotor.update(16, 1 / 30);
      expect(s.body.velocity.toArray()).toEqual([-16, 0, 0]);
      expect(walk).toHaveBeenCalledOnce();

      project.mockReturnValue(new THREE.Vector3(0, 0, WORLD_SCALE / 2));
      s.controller.update(1 / 30);
      s.locomotor.update(16, 1 / 30);
      expect(s.body.velocity.lengthSq()).toBe(0);
      project.mockReturnValue(new THREE.Vector3(0, 0, 20));
      s.controller.update(1 / 30);
      s.locomotor.update(16, 1 / 30);
      s.controller.OnControl('PRIMARY', false);
      expect(s.body.velocity.lengthSq()).toBe(0);

      expect(s.click(0)).toBe(true);
      s.controller.update(9 / 30);
      s.locomotor.update(16, 1 / 30);
      paused = true;
      s.controller.update();
      expect(s.body.velocity.lengthSq()).toBe(0);
      paused = false;
      s.controller.update(1);
      expect(s.locomotor.WantsToMoveForward()).toBe(false);

      expect(s.click(0)).toBe(true);
      s.controller.update(9 / 30);
      const rock = s.target('rock1', 'MINE', new THREE.Vector3(12, 0, 0));
      expect(s.click(0)).toBe(true);
      s.controller.OnControl('PRIMARY', false);
      expect(s.controller.bufferedAction?.target).toBe(rock.entity);
      expect(s.locomotor.bufferedAction).toBeDefined();
    } finally {
      s.dispose();
    }
  });

  it('buffers the picked equipped action, walks into the arrive distance and works the target at the hit frame', () => {
    const s = setup('pickaxe');
    try {
      const rock = s.target('rock1', 'MINE', new THREE.Vector3(10, 0, 0));
      // componentactions tool: MINE on the left button; the right button repeats it, so the picker keeps only one.
      expect(s.world.mouseActions!.getMouseActions()).toMatchObject({
        left: { action: 'MINE', target: rock.entity, invobject: s.equipped.entity },
      });
      expect(s.world.mouseActions!.getMouseActions().right).toBeUndefined();
      expect(s.click(0)).toBe(true);
      expect(s.controller.bufferedAction).toMatchObject({
        action: 'MINE',
        target: rock.entity,
        invobject: s.equipped.entity,
      });
      expect(s.locomotor.bufferedAction).toBeDefined();
      expect(s.animation.sg.pushBufferedAction).not.toHaveBeenCalled();
      // ARRIVE_STEP plus both physics radii: the target has none, the player .5.
      s.player.position.x = 10 - 2.1;
      s.locomotor.update(16, 1 / 30);
      expect(s.animation.sg.pushBufferedAction).not.toHaveBeenCalled();
      s.player.position.x = 10 - 1.9;
      s.locomotor.update(16, 1 / 30);
      expect(s.animation.sg.pushBufferedAction).toHaveBeenCalledOnce();
      expect(s.playerInstance.sprite.sprite.value.facingRotation).toBeCloseTo(0);
      expect(s.locomotor.bufferedAction).toBeUndefined();
      expect(s.equipped.entity.components.finiteuses.remaining).toBeUndefined();
      expect(s.animation.hit()).toBe(true);
      expect(rock.workable.GetWorkLeft()).toBe(2);
      expect(s.equipped.entity.components.finiteuses.remaining).toBeLessThan(33);
      // Another click is another action: it drops the buffered MINE.
      pickNothing(s.world.mouseActions!.pointer);
      s.click(0);
      expect(s.animation.sg.cancelAction).toHaveBeenCalledWith('MINE');
      expect(s.controller.bufferedAction).toBeUndefined();
    } finally {
      s.dispose();
    }
  });

  it('takes HAMMER only on the right button and DIG only as an rmb action', () => {
    const s = setup('hammer');
    try {
      const wall = s.target('wall_stone', 'HAMMER', new THREE.Vector3(1, 0, 0));
      expect(s.world.mouseActions!.getMouseActions()).toEqual({
        right: expect.objectContaining({ action: 'HAMMER', target: wall.entity }),
      });
      expect(s.click(0)).toBe(false);
      expect(s.click(2)).toBe(true);
      expect(s.animation.last).toMatchObject({ action: 'HAMMER', invobject: s.equipped.entity });
      const shovel = actionTool('shovel').entity,
        plant = s.target('grass', 'DIG', new THREE.Vector3(1, 0, 0)).entity;
      expect(collectEquippedItemActions(shovel, undefined, plant, false)).toEqual([]);
      expect(collectEquippedItemActions(shovel, undefined, plant, true)).toEqual(['DIG']);
    } finally {
      s.dispose();
    }
  });

  it.each(['manual movement', 'Escape', 'another action', 'an unequipped tool', 'an invalid target'] as const)(
    'drops the walked-to action on %s',
    reason => {
      const s = setup('pickaxe');
      try {
        const rock = s.target('rock1', 'MINE', new THREE.Vector3(10, 0, 0));
        s.click(0);
        expect(s.locomotor.bufferedAction).toBeDefined();
        if (reason === 'manual movement') {
          s.moveManually();
          s.controller.update();
        }
        if (reason === 'Escape') {
          window.dispatchEvent(Object.assign(new Event('keydown'), { code: 'Escape' }));
        }
        if (reason === 'another action') {
          s.actionEvents.emit('action:begin', { owner: {}, action: 'MIGRATE' });
        }
        if (reason === 'an unequipped tool') {
          s.hand.set(null);
        }
        if (reason === 'an invalid target') {
          rock.workable.SetWorkable(false);
          s.locomotor.update(16, 1 / 30);
        }
        expect(s.controller.bufferedAction).toBeUndefined();
        expect(s.locomotor.bufferedAction).toBeUndefined();
        s.player.position.x = 9;
        s.locomotor.update(16, 1 / 30);
        expect(s.animation.sg.pushBufferedAction).not.toHaveBeenCalled();
      } finally {
        s.dispose();
      }
    },
  );
});

describe('PlayerController scene actions', () => {
  it('keeps ghost-exclusive HAUNT from the living, offers it to a ghost and walks to its mindistance', () => {
    const s = setup('pickaxe');
    const scheduler = new GameTimeScheduler();
    try {
      s.hand.set(null);
      const { instance, display } = createEmptyEntity('pighouse');
      display.mount(s.world.scene);
      instance.setPosition(10, 0, 0);
      const hauntable = new Hauntable(instance, scheduler);
      const haunted = vi.fn(() => true);
      hauntable.SetOnHauntFn(haunted);
      instance.components.hauntable = hauntable;
      const entity = registerActionEntity(instance);
      vi.mocked(PointerRaycaster.prototype.pickMouseTarget).mockReturnValue({
        object: display.model,
      } as unknown as THREE.Intersection);
      const picker = s.world.mouseActions!;
      picker.pointer.updateHover();
      // player_common.lua PlayerActionFilter (default priority) and the ghost's GhostActionFilter above it.
      picker.PushActionFilter(PlayerActionFilter, -99);
      expect(picker.getMouseActions().left).toBeUndefined();
      picker.PushActionFilter(isGhostValidAction, 99);
      expect(picker.getMouseActions().left).toMatchObject({ action: 'HAUNT', target: entity });
      expect(s.click(0)).toBe(true);
      // mindistance = 2 outweighs ARRIVE_STEP plus the player's .5 radius.
      s.player.position.x = 10 - 2.1 * WORLD_SCALE;
      s.locomotor.update(16, 1 / 30);
      expect(s.animation.sg.pushBufferedAction).not.toHaveBeenCalled();
      s.player.position.x = 10 - 1.9 * WORLD_SCALE;
      s.locomotor.update(16, 1 / 30);
      expect(s.animation.last).toMatchObject({ action: 'HAUNT', target: entity });
      expect(s.animation.hit()).toBe(true);
      expect(haunted).toHaveBeenCalledOnce();
      picker.PopActionFilter(isGhostValidAction);
      expect(picker.getMouseActions().left).toBeUndefined();
      instance.remove();
    } finally {
      s.dispose();
      scheduler.dispose();
    }
  });
});

describe('PlayerController equipped actions', () => {
  it('offers ATTACK (RANGEDLIGHT) on the right button for a weapon that can light the target', () => {
    const weapon = testItem({ itemId: 'firestaff', count: 1 });
    const weaponComponent = addComponent(weapon, 'weapon', Weapon);
    const target = new PrefabInstance('evergreen', new SpriteState({ name: 'idle', billboard: true }));
    // The doer's combat:CanLightTarget is the rule under test's input: only its answer matters here.
    const doer = testPlayer();
    const canLight = vi
      .spyOn(
        addComponent(doer, 'combat', Combat, () => 0),
        'CanLightTarget',
      )
      .mockReturnValue(true);
    // componentactions EQUIPPED.weapon: combat:CanLightTarget on the right button only.
    expect(collectEquippedItemActions(weapon, doer, target, false)).toEqual([]);
    expect(collectEquippedItemActions(weapon, doer, target, true)).toEqual(['ATTACK']);
    expect(canLight).toHaveBeenLastCalledWith(target, weaponComponent);
    expect(getActionString({ action: 'ATTACK', doer, invobject: weapon, target })).toBe('点燃');
    canLight.mockReturnValue(false);
    expect(collectEquippedItemActions(weapon, doer, target, true)).toEqual([]);
    expect(getActionString({ action: 'ATTACK', doer, invobject: weapon, target })).toBe('攻击');
  });
});

describe('PlayerController point actions', () => {
  it('takes TERRAFORM from the held terraformer at the ground point, walks there and digs the tile at the hit frame', () => {
    const map = new TurfMap(1000);
    const s = setup(
      'pitchfork',
      undefined,
      prefabWorldMap({
        canTerraform: point => map.canTerraform(point),
        dig: point => map.dig(point),
      }),
    );
    const point = new THREE.Vector3(12.1, 0, 0.1);
    pickNothing(s.world.mouseActions!.pointer);
    vi.spyOn(PointerRaycaster.prototype, 'groundPoint').mockReturnValue(point);
    try {
      expect(s.world.mouseActions!.getMouseActions().right).toMatchObject({
        action: 'TERRAFORM',
        invobject: s.equipped.entity,
      });
      expect(s.click(2)).toBe(true);
      expect(s.animation.sg.pushBufferedAction).not.toHaveBeenCalled();
      // No action distance: ARRIVE_STEP plus the player's radius from the point itself.
      s.player.position.set(12.1 - 1.9, 0, 0.1);
      s.locomotor.update(16, 1 / 30);
      expect(s.animation.sg.pushBufferedAction).toHaveBeenCalledOnce();
      expect(map.getTileAtWorld(point)).toBe(WORLD_TILES.DECIDUOUS);
      expect(s.animation.hit()).toBe(true);
      expect(map.getTileAtWorld(point)).toBe(WORLD_TILES.DIRT);
      expect(s.world.mouseActions!.getMouseActions().right).toBeUndefined();
      // A buffered dig whose pitchfork left the hand does nothing.
      const other = new THREE.Vector3(30, 0, 30);
      vi.mocked(PointerRaycaster.prototype.groundPoint).mockReturnValue(other);
      s.click(2);
      s.player.position.copy(other);
      s.locomotor.update(16, 1 / 30);
      s.hand.set(null);
      expect(s.animation.hit()).toBe(false);
      expect(map.getTileAtWorld(other)).toBe(WORLD_TILES.DECIDUOUS);
    } finally {
      s.dispose();
    }
  });
});

function pickNothing(pointer: PointerRaycaster) {
  vi.mocked(PointerRaycaster.prototype.pickMouseTarget).mockReturnValue(undefined);
  pointer.updateHover();
}

describe('PlayerController with the Wilson stategraph', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
    );
  });

  it('commits mining at frame seven and preserves durability when cancelled, finished elsewhere or unequipped', async () => {
    const player = await createPlayer('/dst/data/anim');
    const animation = playerInst(player);
    const animationEquipper = createPlayerEquipper(animation);
    await animationEquipper.equip('goldenpickaxe');
    const inventory = createPickupInventory();
    inventory.add('goldenpickaxe', 1);
    inventory.transfer(inventorySlotAddress(0), equipmentSlotAddress('hand'), 1);
    const tool = inventory.getEntity(equipmentSlotAddress('hand'))!;
    const scene = new THREE.Scene();
    const loot = vi.fn(() => undefined);
    const rocks = rockWorld(scene, { spawnGroundItem: loot });
    const world = {
      player,
      scene,
      camera: new THREE.PerspectiveCamera(),
      ground: new THREE.Group(),
      renderer: { domElement: new EventTarget() },
    } as unknown as ActionWorldContext;
    const locomotor = new Locomotor({ position: player.position, velocity: new THREE.Vector3() });
    const controller = new PlayerController(
      world,
      animation.sg,
      locomotor,
      inventory.handEquipment,
      playerDoer(player),
    );
    const advance = (frames: number) => {
      for (let i = 0; i < frames; i++) {
        advancePlayer(animation, 1 / 30);
      }
    };
    const mine = () =>
      controller.createAction({ action: 'MINE', target: workTargets('MINE')[0].entity, invobject: tool })!;
    const begin = () => {
      expect(controller.DoAction(mine())).toBe(true);
      while (animation.sg.stateName === 'mine_start') {
        advancePlayer(animation, 1 / 30);
      }
    };
    try {
      rocks.spawn('rock_flintless_low', new THREE.Vector3(1, 0, 0));
      player.position.set(0, 0, 15);
      expect(controller.DoAction(mine())).toBe(true);
      expect(locomotor.destination).toBeDefined();
      player.position.set(1, 0, 3);
      locomotor.update(16, 1 / 30);
      expect(animation.sg.stateName).toBe('mine_start');
      while (animation.sg.stateName === 'mine_start') {
        advancePlayer(animation, 1 / 30);
      }
      advance(6);
      expect(tool.components.finiteuses.remaining).toBeUndefined();
      expect(workTargets('MINE')[0].entity.components.workable!.GetWorkLeft()).toBe(2);
      advance(1);
      expect(tool.components.finiteuses.remaining).toBe(32.75);
      expect(workTargets('MINE')[0].entity.components.workable!.GetWorkLeft()).toBe(1);
      expect(PlaySound).toHaveBeenCalledWith('dontstarve/wilson/use_pick_rock', undefined);
      advance(60);
      begin();
      advance(6);
      controller.cancel();
      advance(60);
      expect(tool.components.finiteuses.remaining).toBe(32.75);
      begin();
      advance(6);
      // Another worker completes this boulder before the buffered action lands.
      vi.spyOn(Math, 'random').mockReturnValue(0.9);
      expect(workTargets('MINE')[0].work()).toBe(true);
      advance(60);
      expect(tool.components.finiteuses.remaining).toBe(32.75);
      expect(workTargets('MINE')).toEqual([]);
      expect(rocks.exportRecords()).toEqual([]);
      expect(loot).toHaveBeenCalledTimes(2);
      rocks.spawn('rock1', new THREE.Vector3(1, 0, 0));
      begin();
      advance(6);
      inventory.transfer(equipmentSlotAddress('hand'), inventorySlotAddress(0), 1);
      advance(60);
      expect(tool.components.finiteuses.remaining).toBe(32.75);
      expect(workTargets('MINE')[0].entity.components.workable!.GetWorkLeft()).toBe(6);
    } finally {
      controller.dispose();
      rocks.dispose();
      inventory.dispose();
    }
  });

  it('follows a moving butterfly through slow frames and nets it at the swing', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      const file = new URL(String(url), 'https://test.invalid').pathname.split('/anim/').at(-1)!;
      return new Response(await readFile(new URL(`../../../public/dst/data/anim/${file}`, import.meta.url)));
    });
    const player = await createPlayer('/anim');
    const animation = playerInst(player);
    const animationEquipper = createPlayerEquipper(animation);
    await animationEquipper.equip('bugnet');
    const body = new CANNON.Body({ mass: 1, shape: new CANNON.Sphere(0.5), linearDamping: 0 }) as PlayerBody;
    body.position.y = 0.5;
    body.canJump = true;
    const physics = new CANNON.World();
    physics.addBody(body);
    const locomotor = new Locomotor(body, { physicsRadius: 0.5 * WORLD_SCALE });
    const camera = new THREE.PerspectiveCamera();
    const world = {
      player,
      camera,
      ground: new THREE.Group(),
      renderer: { domElement: new EventTarget() },
    } as unknown as ActionWorldContext;
    const captured = vi.fn();
    const butterfly = netEntity(captured);
    butterfly.transform.setPosition(8, 0, 0);
    const hand = createEquipmentExistenceState('HANDS');
    const net = actionTool('bugnet');
    hand.set(net);
    const controller = new PlayerController(world, animation.sg, locomotor, hand, playerDoer(player));
    const move = updateMovement(fixedCamera(45), player, body, locomotor);
    try {
      expect(
        controller.DoAction(controller.createAction({ action: 'NET', target: butterfly, invobject: net.entity })!),
      ).toBe(true);
      for (let frame = 0; frame < 100 && !captured.mock.calls.length; frame++) {
        move(16, 0.5);
        advancePlayer(animation, 0.5);
        physics.step(FIXED_TIMESTEP, 0.5, MAX_SUBSTEPS);
        butterfly.transform.offsetPosition(4 * 0.1, 0, 0);
      }
      expect(captured).toHaveBeenCalledOnce();
      expect(body.position.x).toBeGreaterThan(8);
    } finally {
      controller.dispose();
    }
  });
  it('uses a book and the pan flute from their slots: GetInventoryActions, the stategraph frame and ACTIONS.READ / PLAY', async () => {
    const player = await createPlayer('/dst/data/anim');
    const animation = playerInst(player);
    const inventory = createPickupInventory();
    inventory.add('book_rain', 1);
    inventory.add('panflute', 1);
    const book = inventory.getEntity(inventorySlotAddress(0))!,
      flute = inventory.getEntity(inventorySlotAddress(1))!;
    // The player inst reads with its own sanity component.
    const doer = playerDoer(player, { inventory });
    const sanity = vi.spyOn(animation.stats.sanity, 'DoDelta');
    const world = {
      player,
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(),
      ground: new THREE.Group(),
      renderer: { domElement: new EventTarget() },
    } as unknown as ActionWorldContext;
    const locomotor = new Locomotor({ position: player.position, velocity: new THREE.Vector3() });
    const controller = new PlayerController(world, animation.sg, locomotor, inventory.handEquipment, doer);
    const ForcePrecipitation = vi.fn();
    const bookWorld = {
      root: world.scene,
      scheduler: new GameTimeScheduler(),
      getWatchWorldContent: () => {
        throw new Error('unused');
      },
      weather: { preciptype: createSignal('none'), ForcePrecipitation },
      moon: { SetMoonPhase: vi.fn() },
    } as unknown as BookWorld;
    const finish = () => {
      for (let i = 0; i < 300 && animation.sg.stateName !== 'idle'; i++) {
        advancePlayer(animation, 1 / 30);
      }
    };
    try {
      // componentactions.lua book INVENTORY: only a reader is offered READ.
      expect(controller.GetInventoryItemAction(book)).toBeUndefined();
      const reader = addComponent(animation, 'reader', Reader<PlayerInstance, BookWorld>, bookWorld);
      const read = controller.GetInventoryItemAction(book)!;
      expect([read.action, read.invobject, read.target]).toEqual(['READ', book, undefined]);
      expect(controller.DoAction(read)).toBe(true);
      expect(animation.sg.stateName).toBe('book');
      expect(ForcePrecipitation).not.toHaveBeenCalled(); // The book's fn waits for the state's action frame.
      finish();
      expect(ForcePrecipitation).toHaveBeenCalledExactlyOnceWith(true);
      expect(sanity).toHaveBeenCalledExactlyOnceWith(-33);
      expect(book.components.finiteuses.uses.value).toBe(4);

      const play = controller.GetInventoryItemAction(flute)!;
      const stopFlute = vi.fn();
      vi.mocked(PlaySound).mockReturnValueOnce({ stop: stopFlute, setVolume() {}, isPlaying: () => true });
      expect(play.action).toBe('PLAY');
      expect(controller.DoAction(play)).toBe(true);
      expect(animation.sg.stateName).toBe('play_flute');
      expect(flute.components.finiteuses.uses.value).toBeUndefined();
      finish();
      expect(animation.sg.stateName).toBe('idle');
      expect(PlaySound).toHaveBeenLastCalledWith('dontstarve/wilson/flute_LP', undefined);
      expect(animation.SoundEmitter.PlayingSound('flute')).toBe(false);
      expect(stopFlute).not.toHaveBeenCalled();
      // ACTIONS.PLAY.fn, then BufferedAction:Do's finiteuses:OnUsedAsItem("PLAY").
      expect(flute.components.finiteuses.uses.value).toBe(9);

      const stopInterruptedFlute = vi.fn();
      vi.mocked(PlaySound).mockReturnValueOnce({
        stop: stopInterruptedFlute,
        setVolume() {},
        isPlaying: () => true,
      });
      expect(controller.DoAction(controller.GetInventoryItemAction(flute)!)).toBe(true);
      for (let frame = 0; frame < 31; frame++) {
        advancePlayer(animation, 1 / 30);
      }
      expect(animation.SoundEmitter.PlayingSound('flute')).toBe(true);
      controller.cancel();
      expect(stopInterruptedFlute).toHaveBeenCalledOnce();
      reader.OnRemoveFromEntity();
    } finally {
      controller.dispose();
      inventory.dispose();
    }
  });
});
