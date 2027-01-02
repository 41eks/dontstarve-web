import { worldMap } from '../fixtures/worldMap';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { AnimState } from '../../packages/animation/src/animState';
import type { CombatInst } from '../../packages/componets/src/combat';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { prefabDisplay } from '../../packages/display/src';
import { MULTITOOL_AXE_PICKAXE_CONFIG as CONFIG } from '../../packages/prefab/src/generated/multitool_axe_pickaxe.schema';
import { multitoolAxePickaxeVisual } from '../../packages/prefab/src/multitool_axe_pickaxe';
import { addComponent } from '../../packages/prefab/src/components';
import { Workable } from '../../packages/componets/src/workable';
import { performToolWork } from '../../packages/stategraphs/src/componentactions';
import { entityOf } from '../fixtures/entityFixture';
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { serializeSave } from '../../src/save/serialize';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { createTestArea } from '../fixtures/tileMapFixture';

const position = new THREE.Vector3(3, 0, -6);

async function setup() {
  const unbind = BindTileMapSize(1000);
  const player = new THREE.Group();
  player.position.copy(position);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const inventory = createPickupInventory();
  const world = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    player,
    {},
    { tickingarea: area.query },
  );
  const registry = new EntityRegistry([], undefined, () => position);
  registry.register(
    PREFAB_DEFINITIONS.groundItems,
    world.registration(prefab => `spawn:${prefab}`),
  );
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  return {
    world,
    inventory,
    registry,
    area,
    fetch,
    dispose() {
      registry.dispose();
      inventory.dispose();
      area.dispose();
      unbind();
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it('loads the recorded multitool art and restores its floating children after tile sleep', async () => {
  const scene = await setup();
  try {
    const id = 'saved:multitool_axe_pickaxe';
    const skinname = 'multitool_axe_pickaxe_pickaxeaxe';
    const model = scene.world.restore(CONFIG.prefab, {
      id,
      transform: { position: [position.x, position.y, position.z], rotationY: 0 },
      components: { finiteuses: { uses: 41 } },
      skinname,
    });
    const item = scene.world.entities.get(id)!;
    const display = prefabDisplay(model)!;
    const state = () => item.sprite.sprite.value;
    await vi.waitFor(() => expect(item.sprite.loaded).toBe(true));
    expect(state().clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: false });
    expect(state().source).toMatchObject({ bank: CONFIG.bank, buildArchive: CONFIG.archive });
    expect(state().skinId).toBe(skinname);
    expect(CONFIG.tags.every(tag => item.hasTag(tag))).toBe(true);
    expect(item.hasTag('CHOP_tool')).toBe(true);
    expect(item.hasTag('MINE_tool')).toBe(true);
    expect(item.components.shadowlevel?.GetCurrentLevel()).toBe(1);
    expect(item.components.finiteuses.remaining).toBe(41);
    expect(scene.fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining(['/dst/data/anim/multitool_axe_pickaxe.zip', `/dst/data/anim/${CONFIG.skins[skinname]}`]),
    );

    const events = vi.fn();
    const held = multitoolAxePickaxeVisual(item);
    const animState = new AnimState();
    const override = vi.spyOn(animState, 'OverrideItemSkinSymbol');
    held.onequip({ AnimState: animState, PushEvent: events });
    expect(override).toHaveBeenCalledWith(
      CONFIG.equip.symbol,
      CONFIG.skins[skinname],
      CONFIG.equip.sourceSymbol,
      id,
      CONFIG.swapBuild,
    );
    expect(events).toHaveBeenCalledWith(CONFIG.equip.equipEvent, skinname);
    held.onunequip();
    expect(events).toHaveBeenCalledWith(CONFIG.equip.unequipEvent, skinname);

    const floater = item.components.floater!;
    worldMap({ IsOceanAtPoint: () => true });
    floater.OnLandedServer();
    expect(state().clip.name).toBe(CONFIG.floating.clips.left.name);
    expect(state().frame).toBe(Math.abs(CONFIG.floater.bankSwap.floatIndex));
    const ripples = [...item.sprite.peekFx().values()];
    expect(ripples.map(fx => fx.sprite.sprite.value.clip.name)).toEqual(CONFIG.floating.effects.map(fx => fx.clip));
    await vi.waitFor(() => {
      // The item draws them in its own art: their displays stand hidden under it.
      expect(ripples.map(fx => fx.display?.model.parent?.name)).toEqual(['merged-child', 'merged-child']);
    });
    await scene.area.visit(new THREE.Vector3(250, 0, 250));
    await vi.waitFor(() => expect(item.status.value).toBe('asleep'));
    expect(ripples.map(fx => fx.sprite.sprite.value.status)).toEqual(['asleep', 'asleep']);
    await vi.waitFor(() => expect(display.drawing).toBeUndefined());
    await scene.area.visit(position);
    await vi.waitFor(() => expect(item.status.value).toBe('active'));
    expect(ripples.map(fx => fx.sprite.sprite.value.status)).toEqual(['active', 'active']);
    await vi.waitFor(() => {
      // The item draws them in its own art: their displays stand hidden under it.
      expect(ripples.map(fx => fx.display?.model.parent?.name)).toEqual(['merged-child', 'merged-child']);
    });
    expect(state().clip.name).toBe(CONFIG.floating.clips.left.name);
    expect(state().skinId).toBe(skinname);
    expect(item.components.finiteuses.remaining).toBe(41);
    floater.OnNoLongerLandedServer();
    expect(state().clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: false });
    expect(item.sprite.peekFx().size).toBe(0);
  } finally {
    scene.dispose();
  }
});

it('round-trips a spawned multitool after chopping, tough mining and an attack', async () => {
  const scene = await setup();
  try {
    const id = `spawn:${CONFIG.prefab}`;
    expect(
      (
        await executeDebugCommand(`c_spawn("${CONFIG.prefab}"); c_give("${CONFIG.prefab}")`, scene.inventory, prefab =>
          scene.registry.spawn(prefab),
        )
      ).ok,
    ).toBe(true);
    const item = scene.world.entities.get(id)!;
    const target = entityOf(new THREE.Group(), 'work_target');
    const workable = addComponent(target, 'workable', Workable);
    try {
      const worker: CombatInst = {
        components: {},
        getPosition: () => position,
        getPhysicsRadius: () => 0,
        hasTag: () => false,
      };
      workable.SetWorkAction('CHOP');
      workable.SetWorkLeft(10);
      expect(performToolWork('CHOP', target, worker, item)).toBe(true);
      expect(workable.GetWorkLeft()).toBeCloseTo(10 - 4 / 3);
      expect(item.components.finiteuses.remaining).toBe(799);

      workable.SetWorkAction('MINE');
      workable.SetWorkLeft(10);
      workable.SetRequiresToughWork(true);
      expect(performToolWork('MINE', target, worker)).toBe(true);
      expect(workable.GetWorkLeft()).toBe(10);
      expect(performToolWork('MINE', target, worker, item)).toBe(true);
      expect(workable.GetWorkLeft()).toBeCloseTo(10 - 4 / 3);
      expect(item.components.finiteuses.remaining).toBe(796);

      const weapon = item.components.weapon!;
      expect(weapon.GetDamage(undefined, worker)).toBe(42.5);
      weapon.OnAttack(worker, worker);
      expect(item.components.finiteuses.remaining).toBe(795);
    } finally {
      target.remove();
    }

    let json = '';
    const before = scene.registry.exportRecords();
    expect(
      (
        await executeDebugCommand('c_save()', scene.inventory, undefined, () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: before,
              inventory: scene.inventory.exportSaved(),
              elapsedSeconds: 0,
              playerTransform: { position: [position.x, 0, position.z], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG);
    expect(saved.world.entities[CONFIG.prefab]).toEqual(before[CONFIG.prefab]);
    expect(Object.values(saved.players.local.inventory.items)).toEqual([
      expect.objectContaining({ prefab: CONFIG.prefab }),
    ]);
    item.remove();
    scene.world.restoreEntities(saved.world.entities);
    const reloaded = scene.world.entities.get(id)!;
    expect(reloaded.prefab).toBe(CONFIG.prefab);
    expect(reloaded.position).toEqual(position);
    expect(reloaded.components.finiteuses.remaining).toBe(795);
    expect(reloaded.sprite.sprite.value.clip.name).toBe(CONFIG.clips.idle.name);
  } finally {
    scene.dispose();
  }
});
