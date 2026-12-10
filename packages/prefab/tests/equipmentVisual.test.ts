import { createPlayerEquipper } from '../../../tests/fixtures/playerEquipFixture';
import { advancePlayer } from '../../../tests/fixtures/playerVisual';
import * as THREE from 'three';
import { createEmptyEntity } from '../src/prefabInstance';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AnimState, resolveAnimState } from '../../animation/src/animState';
import { resolveDressedFrame, SpriteMaterialDresser } from '../../animation/src/spriteDressing';
import { ItemEntity } from '../../inventory/src';
import { GroundItemAssets, GROUND_ITEM_DEFINITIONS } from '../src/groundItems';
import { createEquipmentViews } from '../src/equipmentVisual';
import { INVENTORY_ITEM_SPECS } from '../../../src/inventoryItems';
import { HatEquipmentAssets, hatVisual } from '../src/hats';
import { backpackVisual } from '../src/backpack';
import { playerInst, createPlayer } from '../../../tests/fixtures/playerVisual';
import { declaredAnimState, declaredSymbol, element, overrideArchives } from '../../../tests/fixtures/animStateFixture';
import { SpriteState } from '@dontstarve-web/display';
import { testItem } from '../../../tests/fixtures/testInventory';

vi.mock('../src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop() {} })),
}));
beforeEach(() =>
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  ),
);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('names skin builds without loading them, replaces an unequipped skin and keeps invisible held symbols hidden', async () => {
  const assets = new GroundItemAssets();
  const load = vi.spyOn(assets, 'loadBuild');
  // The holder's own AnimState hides ARM_carry, as the player's does; each held item draws in a slot over it.
  const sprite = new SpriteState({ name: 'idle' }),
    own = new AnimState();
  own.Hide('ARM_carry');
  sprite.setAnimState(own.json, assets);
  const anim = declaredAnimState(sprite);
  const hats = new HatEquipmentAssets('/dst/data/anim');
  // equippable:Equip(owner) opens the owner's view: the item's own AnimState slot of the holder's sprite.
  const owner: import('../../signals/src').EquipmentOwner = { PushEvent: vi.fn() };
  owner.OpenEquipmentView = createEquipmentViews(owner, {
    sprite: { sprite, art: assets },
    assets,
    hats,
    lightParent: createEmptyEntity('wilson').instance,
  });
  const item = testItem({ itemId: 'hammer', count: 1, skinId: 'hammer_invisible' });
  const next = testItem({ itemId: 'hammer', count: 1 });
  item.configure(INVENTORY_ITEM_SPECS.hammer);
  next.configure(INVENTORY_ITEM_SPECS.hammer);
  const archive = GROUND_ITEM_DEFINITIONS.hammer.skinArchives.hammer_invisible;
  const equipFns = (inst: ItemEntity) => ({
    onequip: (wearer: typeof owner) => inst.components.equippable!.Equip(wearer),
    onunequip: () => {
      if (inst.components.equippable!.IsEquipped()) {
        inst.components.equippable!.Unequip(owner);
      }
    },
  });
  const skinned = equipFns(item),
    plain = equipFns(next);
  try {
    skinned.onequip(owner);
    // The prefab only names the builds; nothing is loaded until a display draws them.
    expect(overrideArchives(anim, 'swap_object')).toEqual([archive, 'swap_hammer.zip']);
    expect(load).not.toHaveBeenCalled();
    expect(owner.PushEvent).toHaveBeenCalledWith('equipskinneditem', item.skinId);
    skinned.onunequip();
    plain.onequip(owner);
    expect(overrideArchives(anim, 'swap_object')).toEqual(['swap_hammer.zip']);
    expect((await declaredSymbol(anim, assets, 'swap_object'))?.[0].materials[0].name).toBe('ground:swap_hammer');
    plain.onunequip();
    expect(anim.IsVisible(element('arm', 'ARM_carry'))).toBe(false);
    expect(anim.IsVisible(element('arm', 'ARM_normal'))).toBe(true);
    skinned.onequip(owner);
    expect(await declaredSymbol(anim, assets, 'swap_object')).toEqual([]);
    expect(anim.IsVisible(element('arm', 'ARM_carry'))).toBe(true);
    const equippedSkin = item.skinId;
    item.skinId = undefined; // The same inst can be reskinned before the old equip lifetime is released.
    skinned.onunequip();
    expect(owner.PushEvent).toHaveBeenLastCalledWith('unequipskinneditem', equippedSkin);
    // Unequipping takes the item's slot away: the holder's own declaration is left.
    expect(await declaredSymbol(anim, assets, 'swap_object')).toBeUndefined();
    expect(anim.IsVisible(element('arm', 'ARM_carry'))).toBe(false);
  } finally {
    skinned.onunequip();
    plain.onunequip();
    item.destroy();
    next.destroy();
    assets.dispose();
    hats.dispose();
  }
});

it('reads a lone skin_build as its dynamic archive, and keeps archive paths and fallback lists as named', () => {
  const anim = new AnimState();
  // SGwilson book: OverrideItemSkinSymbol("book_open", skin_build, "book_open", book.GUID, swap_build) with GetSkinBuild's name.
  anim.OverrideItemSkinSymbol(
    'book_open',
    'book_horticulture_bookshelf',
    'book_open',
    '1',
    'player_actions_uniqueitem',
    'book_open',
  );
  expect(overrideArchives(anim, 'book_open')).toEqual([
    'dynamic/book_horticulture_bookshelf.zip',
    'player_actions_uniqueitem.zip',
  ]);
  anim.OverrideItemSkinSymbol('swap_object', ['dynamic/bugnet_frog.zip', 'swap_bugnet'], 'swap_bugnet', '2');
  expect(overrideArchives(anim, 'swap_object')).toEqual(['dynamic/bugnet_frog.zip', 'swap_bugnet.zip']);
});

it('lets the hat prefab change source visibility groups and clear its own overrides while preserving the backpack', async () => {
  const assets = new GroundItemAssets();
  const context = {
    assets,
    hats: new HatEquipmentAssets('/dst/data/anim'),
    lightParent: createEmptyEntity('wilson').instance,
  };
  const anim = new AnimState();
  const owner = { AnimState: anim, PushEvent() {} };
  const backpack = backpackVisual({ id: 'backpack', prefab: 'backpack' });
  backpack.onequip(owner);
  const back = await declaredSymbol(anim, assets, 'swap_body');
  expect(back).toHaveLength(1);
  try {
    for (const [prefab, head, hair, face] of [
      ['strawhat', false, false, true],
      ['eyebrellahat', true, true, true],
      ['pumpkinhat', false, false, false],
    ] as const) {
      const hat = hatVisual({ id: prefab, prefab }, context);
      hat.onequip(owner);
      expect(anim.IsVisible(element('headbase')), prefab).toBe(head);
      expect(anim.IsVisible(element('hair')), prefab).toBe(hair);
      expect(anim.IsVisible(element('face')), prefab).toBe(face);
      expect(
        await declaredSymbol(anim, assets, prefab === 'pumpkinhat' ? 'headbase_hat' : 'swap_hat'),
        prefab,
      ).toHaveLength(1);
      hat.onunequip();
      expect(anim.IsVisible(element('headbase'))).toBe(true);
      expect(anim.IsVisible(element('hair'))).toBe(true);
      expect(anim.IsVisible(element('face'))).toBe(true);
      expect(await declaredSymbol(anim, assets, 'swap_hat')).toBeUndefined();
      expect(await declaredSymbol(anim, assets, 'headbase_hat')).toBeUndefined();
      expect(await declaredSymbol(anim, assets, 'swap_body')).toEqual(back);
    }
    backpack.onunequip();
    expect(await declaredSymbol(anim, assets, 'swap_body')).toBeUndefined();
  } finally {
    backpack.onunequip();
    assets.dispose();
    context.hats.dispose();
  }
});

it("draws a follow hat's own animation from its bank once the owner's display has loaded it", async () => {
  const assets = new GroundItemAssets();
  const context = {
    assets,
    hats: new HatEquipmentAssets('/dst/data/anim'),
    lightParent: createEmptyEntity('wilson').instance,
  };
  const anim = new AnimState();
  const hat = hatVisual({ id: 'wagpunkhat', prefab: 'wagpunkhat' }, context);
  try {
    hat.onequip({ AnimState: anim, PushEvent() {} });
    expect(anim.json.value.symbolAnimations.get(element('swap_hat').imageHash)).toMatchObject({
      bank: 'hat_wagpunk.zip',
      animation: 'idle',
    });
    expect((await declaredSymbol(anim, assets, 'swap_hat'))!.length).toBeGreaterThan(0);
    hat.onunequip();
    expect(anim.json.value.symbolAnimations.size).toBe(0);
  } finally {
    hat.onunequip();
    assets.dispose();
    context.hats.dispose();
  }
});

it("draws a follow helm's glow over its skinned body, as lunarplanthat_CreateFxFollowFrame plays the whole idle", async () => {
  const assets = new GroundItemAssets();
  const context = {
    assets,
    hats: new HatEquipmentAssets('/dst/data/anim'),
    lightParent: createEmptyEntity('wilson').instance,
  };
  const anim = new AnimState();
  const hat = hatVisual({ id: 'lunarplanthat', prefab: 'lunarplanthat', skinId: 'lunarplanthat_brave' }, context);
  try {
    hat.onequip({ AnimState: anim, PushEvent() {} });
    // headbase_hat frame 0 faces the camera: idle1 fills the visor of hat01, where the brave skin paints the back straps.
    const sprites = (await declaredSymbol(anim, assets, 'headbase_hat'))!;
    const parts = sprites.map(part => part.element.imageHash);
    const body = parts.indexOf(element('hat01').imageHash);
    expect(body).toBeGreaterThanOrEqual(0);
    expect(parts.lastIndexOf(element('glow01').imageHash)).toBeGreaterThan(body);
    // Its SetLightOverride(.1) and SetSymbolLightOverride("glow01", .5), with a bloom halo behind each glow part.
    expect(sprites[body].lightOverride).toBe(0.1);
    const glows = sprites.filter(part => part.element.imageHash === element('glow01').imageHash);
    expect(glows.map(part => part.lightOverride)).toEqual(glows.map(() => 0.5));
    const materials = new SpriteMaterialDresser();
    const drawn = resolveDressedFrame([{ elements: [element('headbase_hat')] }], {
      animState: resolveAnimState(anim.json.value, assets).state,
      animStateElapsed: 0,
      composites: [],
      mirrored: false,
      materials,
      visible: () => true,
      resolveArt: () => undefined,
      toVisual: (_, target) => target,
    });
    expect(drawn.filter(part => part.element.imageHash === element('glow01').imageHash)).toHaveLength(glows.length * 2);
    expect(drawn.filter(part => part.element.imageHash === element('hat01').imageHash)).toHaveLength(1);
    materials.dispose();
  } finally {
    hat.onunequip();
    assets.dispose();
    context.hats.dispose();
  }
});

it('lets a skin replaced before its load finishes only fill the cache: the player draws the current declaration', async () => {
  const player = await createPlayer('/dst/data/anim');
  const animation = playerInst(player);
  const animationEquipper = createPlayerEquipper(animation);
  const mesh = player.getObjectByProperty('isMesh', true) as THREE.Mesh<
    THREE.BufferGeometry,
    THREE.MeshBasicMaterial[]
  >;
  const drawn = () => mesh.geometry.groups.map(group => mesh.material[group.materialIndex!].name);
  try {
    animationEquipper.equip('hammer', 'hammer_forge');
    animationEquipper.equip('hammer');
    // SGwilson's equip handler plays item_out from idle; the held art shows as it runs.
    await vi.waitFor(() => {
      advancePlayer(animation, 1 / 30);
      expect(drawn()).toContain('ground:swap_hammer');
    });
    await animation.equipmentAssets.loadBuild(GROUND_ITEM_DEFINITIONS.hammer.skinArchives.hammer_forge);
    await new Promise(resolve => setTimeout(resolve, 0));
    advancePlayer(animation, 0);
    expect(drawn()).not.toContain('ground:hammer_forge');
    expect(drawn()).toContain('ground:swap_hammer');
  } finally {
    animationEquipper.equip(null);
    player.removeFromParent();
  }
});
