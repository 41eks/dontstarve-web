import { createPlayerEquipper } from '../../../tests/fixtures/playerEquipFixture';
import { advancePlayer, facePlayer } from '../../../tests/fixtures/playerVisual';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SpriteState } from '@dontstarve-web/display';
import { createPlayerPrefab, type PlayerPrefab } from '../../../tests/fixtures/playerVisual';
import { prefabInstance } from '../src/prefabInstance';
import { FACING } from '../../animation/src/facing';
import { smallHash } from '../../animation/src/animationAssets';
import { declaredAnimState } from '../../../tests/fixtures/animStateFixture';
import { BufferedAction } from '../../stategraphs/src/bufferedaction';
import { createInventoryStore, testItem } from '../../../tests/fixtures/testInventory';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { pickupDoer } from '../../../tests/fixtures/playerDoer';
import { backpackSlotAddress, equipmentSlotAddress, inventorySlotAddress, ItemEntity } from '@dontstarve-web/inventory';
import { performPickupAction } from '../../stategraphs/src/pickup';
import { INVENTORY_RECIPES } from '../../ui/src/categories/shared';
import { MakePlayerCharacter, playBuild } from '../src/player_common';
import { PlaySound } from '../src/sound';
import { scheduler } from '../../componets/src/gameTimeScheduler';

vi.mock('../src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop() {}, isPlaying: () => true, setVolume() {} })),
}));
const players: PlayerPrefab[] = [];
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
});
afterEach(async () => {
  for (const player of players.splice(0)) {
    player.instance.remove();
  }
  await settle();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const meshes = (model: THREE.Object3D) => {
  const result: THREE.Mesh[] = [];
  model.traverse(object => {
    if (object instanceof THREE.Mesh) {
      result.push(object);
    }
  });
  return result;
};
async function createPlayer() {
  const world = new CANNON.World();
  const prefab = await createPlayerPrefab('/dst/data/anim', world);
  players.push(prefab);
  return { ...prefab, world, animation: prefab.instance };
}

it('runs the character callbacks around component restore and saves the ghost tag before the character fields', async () => {
  const calls: string[] = [];
  const create = MakePlayerCharacter('wilson', undefined, [], undefined, inst => {
    inst.OnPreLoad = owner => {
      calls.push('preload');
      expect(owner.stats.health.currenthealth).toBe(150);
      expect(owner.OnNewSpawn).toBeDefined();
    };
    inst.OnLoad = owner => {
      calls.push('load');
      expect(owner.stats.health.currenthealth).toBe(42);
      expect(owner.OnNewSpawn).toBeUndefined();
      expect(owner.hasTag('playerghost')).toBe(true);
    };
    inst.OnSave = (owner, data) => {
      calls.push('save');
      expect(data.health).toMatchObject({ health: owner.stats.health.currenthealth });
      expect(data.is_ghost).toBe(true);
      data.color = 'red';
    };
  });
  const { instance, display } = create('/dst/data/anim', new CANNON.World());
  try {
    await display.artLoaded();
    instance.SetPersistData({ health: { health: 42, maxhealth: 150 }, is_ghost: true });
    expect(instance.GetPersistData()).toMatchObject({ is_ghost: true, color: 'red' });
    expect(calls).toEqual(['preload', 'load', 'save']);
  } finally {
    instance.remove();
    display.dispose();
  }
});

it('plays the Wortox voice in SGwilson talk and stops it at the state timeout', async () => {
  const { instance } = await createPlayer();
  const killSound = vi.spyOn(instance.SoundEmitter, 'KillSound');
  vi.mocked(PlaySound).mockClear();

  instance.PushEvent('ontalk', { duration: 2.5 });
  scheduler.advance(1 / 30);
  expect(instance.sg.stateName).toBe('talk');
  expect(PlaySound).toHaveBeenCalledExactlyOnceWith('dontstarve/characters/wortox/talk_LP', undefined);
  killSound.mockClear();

  scheduler.advance(2);
  expect(instance.sg.stateName).toBe('idle');
  expect(killSound).toHaveBeenCalledExactlyOnceWith('talk');
});

it('plays the prefab pickup sound once when a ground stack is received across slots', async () => {
  const { model } = await createPlayer();
  const inventory = createInventoryStore();
  const items = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    model,
  );
  const player = pickupDoer(model, inventory);
  const received = vi.fn();
  inventory.subscribeReceived(received);
  try {
    const position = new THREE.Vector3(8, 0, 9);
    expect(inventory.add('log', 19)).toBe(true);
    const log = items.spawnGroundItem({ itemId: 'log', name: 'Log', icon: 'log.tex', count: 3 }, position);
    vi.mocked(PlaySound).mockClear();

    expect(performPickupAction(log, player)).toBe(true);
    expect(received.mock.calls[0]![0]).toHaveLength(2);
    expect(PlaySound).toHaveBeenCalledExactlyOnceWith('aqol/new_test/wood', undefined);

    const stinger = items.prefabs.spawnAs(ItemEntity, 'stinger', position);
    expect(performPickupAction(stinger, player)).toBe(true);
    expect(PlaySound).toHaveBeenCalledTimes(2);
    expect(PlaySound).toHaveBeenLastCalledWith('dontstarve/HUD/collect_resource', undefined);
  } finally {
    items.dispose();
    inventory.dispose();
  }
});

it('crafts into the equipped backpack and plays the product sound when the build finishes', async () => {
  const { instance, model } = await createPlayer();
  const inventory = createInventoryStore();
  const items = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    model,
  );
  inventory.bindActor(instance);
  const handoff = vi.fn();
  try {
    const first = inventorySlotAddress(0);
    const body = equipmentSlotAddress('body');
    expect(inventory.add('backpack', 1)).toBe(true);
    expect(inventory.transfer(first, body, 1)).toBe(true);
    const backpack = inventory.getEntity(body)!;
    const destination = backpackSlotAddress(backpack.id, 0);
    expect(inventory.add('cutgrass', 4)).toBe(true);
    expect(inventory.add('log', (inventory.GetNumSlots() - 1) * inventory.getItemSpec('log').maxStack)).toBe(true);
    vi.mocked(PlaySound).mockClear();

    expect(playBuild(instance, () => inventory.craft(INVENTORY_RECIPES.rope, undefined, handoff))).toBe(true);
    expect(PlaySound).toHaveBeenCalledExactlyOnceWith('dontstarve/wilson/make_trap', undefined);
    expect(handoff).not.toHaveBeenCalled();
    scheduler.advance(1);

    expect(inventory.get(first)).toEqual({ itemId: 'cutgrass', count: 1 });
    expect(inventory.get(destination)).toEqual({ itemId: 'rope', count: 1 });
    expect(handoff).toHaveBeenCalledExactlyOnceWith([{ itemId: 'rope', delta: 1, slot: destination }]);
    expect(PlaySound).toHaveBeenCalledTimes(2);
    expect(PlaySound).toHaveBeenLastCalledWith('aqol/new_test/cloth', undefined);
  } finally {
    items.dispose();
    inventory.dispose();
  }
});

it('declares player art and retains its entity, equipment, body and shared assets through sleep and wake', async () => {
  const { instance, model, body, world, animation } = await createPlayer();
  const animationEquipper = createPlayerEquipper(animation);
  const scene = new THREE.Scene();
  scene.add(model);
  model.position.set(12, 0, -6);
  const position = instance.position;
  expect(instance.persists).toBe(false);
  expect(instance.stats.hunger.current).toBe(instance.stats.hunger.max);
  expect(instance.stats.sanity.current).toBe(instance.stats.sanity.max);
  expect(instance.sprite).toBeInstanceOf(SpriteState);
  expect(instance.position).toBe(model.position);
  expect(instance.physicsBody).toBe(body);
  const source = instance.sprite.sprite.value.source!;
  if (!('art' in source)) {
    throw new Error('Expected named player art');
  }
  const materials = source.art.peekBuild(source.buildArchive)!.materials;
  const disposals = materials.map(material => vi.spyOn(material, 'dispose'));
  await animationEquipper.equip('pickaxe');
  const hit = vi.fn();
  expect(animation.sg.pushBufferedAction(new BufferedAction('MINE', hit))).toBe(true);
  for (let frame = 0; frame < 5; frame++) {
    advancePlayer(animation, 1 / 30);
  }
  facePlayer(animation, 'side', true);
  expect(instance.transform.facing.peek()).toEqual({ facing: FACING.LEFT });
  instance.setActive(false);
  await settle();
  expect(model.parent).toBeNull();
  expect(meshes(model)).toHaveLength(0);
  expect(instance.physicsBody).toBeUndefined();
  expect(instance.position).toBe(position);
  expect(position.toArray()).toEqual([12, 0, -6]);
  // The source action timeline remains logical while no visual exists.
  for (let frame = 0; frame < 30; frame++) {
    advancePlayer(animation, 1 / 30);
  }
  expect(hit).toHaveBeenCalledOnce();
  instance.setActive(true);
  await settle();
  advancePlayer(animation, 0);
  expect(model.parent).toBe(scene);
  expect(meshes(model)).toHaveLength(1);
  // Woken, it has a new body standing at its Transform.
  expect(instance.physicsBody).not.toBe(body);
  expect([instance.physicsBody!.position.x, instance.physicsBody!.position.z]).toEqual([12, -6]);
  const art = instance.sprite.sprite.value;
  const restoredSource = art.source!;
  if (!('art' in restoredSource)) {
    throw new Error('Expected named player art');
  }
  expect(restoredSource.art.peekBuild(restoredSource.buildArchive)!.materials).toBe(materials);
  expect(art.appearance.get('anim-state')?.kind).toBe('anim-state');
  // The held item's art is in its own slot over the player's AnimState, and it survives sleep and wake.
  expect(declaredAnimState(instance.sprite).json.value.overrides.has(smallHash('swap_object'))).toBe(true);
  for (const dispose of disposals) {
    expect(dispose).not.toHaveBeenCalled();
  }
  instance.remove();
  expect(world.bodies).not.toContain(body);
  await settle();
  expect(meshes(model)).toHaveLength(0);
  for (const dispose of disposals) {
    expect(dispose).toHaveBeenCalledOnce();
  }
  const removed = instance.sprite.sprite.value;
  animation.AnimState.Hide('HEAD');
  advancePlayer(animation, 1);
  expect(instance.sprite.sprite.value).toBe(removed);
});

it('declares tagged book FX as child instances and expires them on game timers while the player visual sleeps', async () => {
  const { instance, model, display, animation } = await createPlayer();
  // The player's FX load with it.
  await instance.bookFx.artLoaded;
  const book = testItem({ itemId: 'book_silviculture', count: 1 });
  book.swap_build = 'swap_books';
  book.swap_prefix = 'book_silviculture';
  book.def = { fx_under_prefab: 'fx_roots_under_book' };
  const read = vi.fn(() => true);
  const push = () => animation.sg.pushBufferedAction(new BufferedAction('READ', read, undefined, { invobject: book }));
  expect(push()).toBe(true);
  for (let frame = 0; frame < 60 && animation.sg.stateName !== 'book2'; frame++) {
    advancePlayer(animation, 1 / 30);
  }
  expect(animation.sg.stateName).toBe('book2');
  await display.artLoaded();
  advancePlayer(animation, 0);
  const fx = [...instance.sprite.fx.value.values()];
  expect(fx).toHaveLength(2);
  const children = fx.map(entry => prefabInstance(entry.display!.model)!);
  for (const child of children) {
    expect(child.listTags()).toContain('FX');
    expect(child.persists).toBe(false);
  }
  const rootsFx = fx.find(entry => prefabInstance(entry.display!.model)!.prefab === 'fx_roots_under_book')!;
  let roots = rootsFx.display!.resolveFrame();
  for (let frame = 0; roots.length === 0 && frame < 45; frame++) {
    advancePlayer(animation, 1 / 30);
    roots = rootsFx.display!.resolveFrame();
  }
  expect(roots.length).toBeGreaterThan(0);
  const combined = display.resolveFrame();
  for (const root of roots) {
    expect(combined.some(part => part.image === root.image)).toBe(true);
  }
  // A layered follower keeps a hidden transform for its light. Its art only appears in the composite.
  const visible = new Set<THREE.Object3D>();
  model.traverseVisible(object => visible.add(object));
  const bookFx = fx.find(entry => prefabInstance(entry.display!.model)!.prefab === 'book_fx')!;
  expect(visible.has(bookFx.display!.model)).toBe(true);
  expect(visible.has(rootsFx.display!.model)).toBe(false);
  instance.setActive(false);
  await settle();
  for (const entry of fx) {
    if (!entry.display) {
      throw new Error(`Missing the display of ${entry.sprite}`);
    }
    expect(entry.display.resolveFrame()).toEqual([]);
    expect(entry.sprite.loaded).toBe(false);
  }
  for (let frame = 0; frame < 240; frame++) {
    advancePlayer(animation, 1 / 30);
  }
  expect(read).toHaveBeenCalledOnce();
  for (const child of children) {
    expect(child.status.value).toBe('removed');
  }
  expect(instance.sprite.fx.value.size).toBe(0);
  instance.setActive(true);
  await settle();
  advancePlayer(animation, 0);
  expect(meshes(model)).toHaveLength(1);
  // Removing the player during the next read cancels its child timers and buffered action.
  expect(push()).toBe(true);
  await settle();
  const cancelled = [...instance.sprite.fx.value.values()].map(entry => prefabInstance(entry.display!.model)!);
  expect(cancelled).toHaveLength(1);
  instance.remove();
  await settle();
  advancePlayer(animation, 1);
  expect(instance.sprite.fx.value.size).toBe(0);
  for (const child of cancelled) {
    expect(child.status.value).toBe('removed');
  }
  expect(read).toHaveBeenCalledOnce();
});

it('leaves book_fx in the scene where the reader was once it is detached, until its clip ends', async () => {
  const { instance, model, animation } = await createPlayer();
  const scene = new THREE.Scene();
  instance.mountFx = display => display.mount(scene);
  instance.setPosition(4, 0, 2);
  const fx = instance.bookFx.spawn('book_fx');
  await settle();
  const child = [...instance.sprite.fx.value.values()][0].display!;
  const inst = prefabInstance(child.model)!;
  expect(inst.entityParent).toBe(instance);
  expect(child.model.parent).toBe(model);
  fx.detach();
  await settle();
  expect(inst.entityParent).toBeUndefined();
  expect(instance.sprite.fx.value.size).toBe(0);
  expect(child.model.parent).toBe(scene);
  expect(inst.position.toArray()).toEqual([4, 0, 2]);
  // SetFinalOffset(3) stays.
  expect(inst.sprite.sprite.value.depthOffset).toBe(true);
  for (let frame = 0; frame < 91; frame++) {
    advancePlayer(animation, 1 / 30);
  }
  expect(fx.isValid()).toBe(false);
  expect(scene.children).toHaveLength(0);
  instance.remove();
});
