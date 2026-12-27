import { describe, expect, it, vi } from 'vitest';
import { executeDebugCommand } from '../../src/debugCommands';
import { Weather, type LightningMode } from '../../packages/componets/src/weather';
import { HeadSlot, InventorySlot, equipmentSlotAddress, inventorySlotAddress } from '../../packages/inventory/src';
import { HAT_ITEM_SPECS } from '../../packages/prefab/src/hats';
import { createPickupInventory } from '../fixtures/pickupFixture';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { SAVE_CATALOG } from '../../src/save/catalog';
import { serializeSave } from '../../src/save/serialize';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { testInventoryStore } from '../fixtures/testInventory';

function createInventory() {
  return testInventoryStore(
    [
      { address: inventorySlotAddress(0), slot: new InventorySlot() },
      { address: equipmentSlotAddress('head'), slot: new HeadSlot() },
    ],
    HAT_ITEM_SPECS,
  );
}

describe('debug command punctuation', () => {
  it.each([' c_setsanity （ .5 ) ; '])('sets sanity exactly once using %s', async command => {
    const setSanity = vi.fn();
    const result = await executeDebugCommand(command, createInventory(), undefined, undefined, setSanity);
    expect(result.ok).toBe(true);
    expect(setSanity).toHaveBeenCalledTimes(1);
    expect(setSanity.mock.calls[0][0]).toBeGreaterThanOrEqual(0);
    expect(setSanity.mock.calls[0][0]).toBeLessThanOrEqual(1);
  });

  it.each(['c_setsanity(-1)', 'c_setsanity(NaN)'])('rejects invalid sanity without changing it: %s', async command => {
    const setSanity = vi.fn();
    expect((await executeDebugCommand(command, createInventory(), undefined, undefined, setSanity)).ok).toBe(false);
    expect(setSanity).not.toHaveBeenCalled();
  });

  it.each([" c_give （ 'alterguardianhat'， 1 ） ; "])(
    'gives and equips the registered Enlightened Crown using %s',
    async command => {
      const inventory = createInventory();
      expect(await executeDebugCommand(command, inventory)).toEqual({
        ok: true,
        message: '已添加 1 个 alterguardianhat',
      });
      expect(inventory.get(inventorySlotAddress(0))).toEqual({ itemId: 'alterguardianhat', count: 1 });
      expect(inventory.getItemSpec('alterguardianhat')).toMatchObject({
        name: '启迪之冠',
        atlas: 'images/inventoryimages1.xml',
        maxStack: 1,
        equippable: 'head',
      });
      expect(
        inventory.applySlotChanges([
          { slot: inventorySlotAddress(0), itemId: 'alterguardianhat', delta: -1 },
          { slot: equipmentSlotAddress('head'), itemId: 'alterguardianhat', delta: 1 },
        ]),
      ).toBe(true);
      expect(inventory.get(equipmentSlotAddress('head'))).toEqual({ itemId: 'alterguardianhat', count: 1 });
    },
  );

  it('reports a spawn that fails, as c_spawn does with the mouse off the world', async () => {
    const spawn = vi.fn(async () => {
      throw new Error('鼠标没有指向地面');
    });
    expect(await executeDebugCommand('c_spawn("icebox")', createInventory(), spawn)).toEqual({
      ok: false,
      message: '生成失败：鼠标没有指向地面',
    });
  });

  it.each(['c_spawn（"icebox")'])('spawns once using %s', async command => {
    const spawn = vi.fn(() => true);
    expect(await executeDebugCommand(command, createInventory(), spawn)).toEqual({
      ok: true,
      message: '已生成 icebox',
    });
    expect(spawn).toHaveBeenCalledExactlyOnceWith('icebox');
  });

  it.each([' c_save （ ） ; '])('saves once using %s', async command => {
    const save = vi.fn();
    expect((await executeDebugCommand(command, createInventory(), undefined, save)).ok).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('reports a full inventory without adding or automatically equipping the crown', async () => {
    const inventory = createInventory();
    inventory.add('strawhat', 1);
    expect(await executeDebugCommand('c_give("alterguardianhat"）', inventory)).toEqual({
      ok: false,
      message: '物品栏空间不足',
    });
    expect(inventory.get(inventorySlotAddress(0))?.itemId).toBe('strawhat');
    expect(inventory.get(equipmentSlotAddress('head'))).toBeNull();
  });

  it.each([
    'ThePlayer.Transform:SetPosition(10, 0, -20)',
    ' ThePlayer . Transform : SetPosition （ 10 ， 0 ， -20 ） ; ',
  ])('teleports the player using %s', async command => {
    const teleport = vi.fn();
    expect(
      await executeDebugCommand(command, createInventory(), undefined, undefined, undefined, undefined, teleport),
    ).toEqual({ ok: true, message: '已传送玩家到 (10, -20)' });
    expect(teleport).toHaveBeenCalledExactlyOnceWith(10, -20);
  });

  it.each([
    'ThePlayer.Transform:SetPosition(10, -20)',
    'ThePlayer.Transform:SetPosition(10, 0)',
    'ThePlayer.Transform:SetPosition(10, 0, NaN)',
    'ThePlayer.Transform:SetPosition(10, 0, 1e999)',
    'ThePlayer.Transform:SetPosition()',
  ])('rejects an invalid player teleport: %s', async command => {
    const teleport = vi.fn();
    expect(
      (await executeDebugCommand(command, createInventory(), undefined, undefined, undefined, undefined, teleport)).ok,
    ).toBe(false);
    expect(teleport).not.toHaveBeenCalled();
  });

  it.each(['c_gonext("spider")', " c_gonext （ 'SPIDER' ） ; "])(
    'teleports to the next matching entity using %s',
    async command => {
      const teleport = vi.fn();
      const findNext = vi.fn(() => ({ x: 18, z: -35 }));
      expect(
        await executeDebugCommand(
          command,
          createInventory(),
          undefined,
          undefined,
          undefined,
          undefined,
          teleport,
          findNext,
        ),
      ).toEqual({ ok: true, message: '已传送到 spider' });
      expect(findNext).toHaveBeenCalledExactlyOnceWith('spider');
      expect(teleport).toHaveBeenCalledExactlyOnceWith(18, -35);
    },
  );

  it('reports a missing c_gonext target without moving the player', async () => {
    const teleport = vi.fn();
    const findNext = vi.fn(() => undefined);
    expect(
      await executeDebugCommand(
        'c_gonext("missing")',
        createInventory(),
        undefined,
        undefined,
        undefined,
        undefined,
        teleport,
        findNext,
      ),
    ).toEqual({ ok: false, message: '未找到场景对象：missing' });
    expect(teleport).not.toHaveBeenCalled();
  });

  it.each(['c_gonext(spider)', 'c_gonext()', 'c_gonext("spider", 2)'])(
    'rejects an invalid c_gonext command: %s',
    async command => {
      const teleport = vi.fn();
      const findNext = vi.fn(() => ({ x: 1, z: 2 }));
      expect(
        (
          await executeDebugCommand(
            command,
            createInventory(),
            undefined,
            undefined,
            undefined,
            undefined,
            teleport,
            findNext,
          )
        ).ok,
      ).toBe(false);
      expect(findNext).not.toHaveBeenCalled();
      expect(teleport).not.toHaveBeenCalled();
    },
  );

  it('drives the nightmare clock with its ms_* events, and reports a world without one', async () => {
    const clock = { SetPhase: vi.fn(), NextPhase: vi.fn() };
    const run = (command: string, nightmareclock?: typeof clock) =>
      executeDebugCommand(
        command,
        createInventory(),
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        nightmareclock,
      );
    const set = 'TheWorld:PushEvent("ms_setnightmarephase", "wild")';
    expect((await run(`${set}; TheWorld:PushEvent('ms_nextnightmarephase')`, clock)).ok).toBe(true);
    expect(clock.SetPhase).toHaveBeenCalledExactlyOnceWith('wild');
    expect(clock.NextPhase).toHaveBeenCalledOnce();
    expect((await run(set)).ok).toBe(false);
    expect((await run('TheWorld:PushEvent("ms_setnightmarephase", "none")', clock)).ok).toBe(false);
    expect(clock.SetPhase).toHaveBeenCalledOnce();
  });

  it('sets the surface weather lightning mode with ms_setlightningmode, and rejects other modes', async () => {
    const weather = new Weather({ totalDayTime: 480, temperature: () => 20, lightning: true });
    const run = (command: string, set?: (mode: LightningMode) => void) =>
      executeDebugCommand(
        command,
        createInventory(),
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        set,
      );
    try {
      const set = (mode: LightningMode) => weather.OnSetLightningMode(mode);
      expect((await run(`TheWorld:PushEvent('ms_setlightningmode', 'always')`, set)).ok).toBe(true);
      expect(weather.OnSave().lightningmode).toBe('always');
      expect((await run('TheWorld:PushEvent("ms_setlightningmode", "sometimes")', set)).ok).toBe(false);
      expect((await run('TheWorld:PushEvent("ms_setlightningmode", "never")')).ok).toBe(false);
      expect(weather.OnSave().lightningmode).toBe('always');
    } finally {
      weather.dispose();
    }
  });

  it('reports an unavailable c_gonext lookup', async () => {
    expect((await executeDebugCommand('c_gonext("spider")', createInventory())).ok).toBe(false);
  });

  it('reports an unavailable player teleport', async () => {
    expect((await executeDebugCommand('ThePlayer.Transform:SetPosition(0, 0, 0)', createInventory())).ok).toBe(false);
  });

  it.each(['c_give("alterguardianhat"); c_save(;', 'c_give（"alterguardianhat"，0）'])(
    'rejects malformed input without mutating state: %s',
    async command => {
      const inventory = createInventory();
      const before = inventory.exportState();
      const spawn = vi.fn();
      const save = vi.fn();
      expect((await executeDebugCommand(command, inventory, spawn, save)).ok).toBe(false);
      expect(inventory.exportState()).toEqual(before);
      expect(spawn).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
    },
  );
});

describe('debug command sequences', () => {
  it('gives a phonograph and record from one submission, then saves and reloads their inventory entities', async () => {
    const inventory = createPickupInventory();
    const restored = createPickupInventory();
    try {
      expect(await executeDebugCommand('c_give("phonograph");c_give("record");', inventory)).toEqual({
        ok: true,
        message: '已添加 1 个 phonograph\n已添加 1 个 record',
      });
      expect(inventory.get(inventorySlotAddress(0))).toMatchObject({ itemId: 'phonograph', count: 1 });
      expect(inventory.get(inventorySlotAddress(1))).toMatchObject({ itemId: 'record', count: 1 });
      expect(inventory.getEntity(inventorySlotAddress(1))!.hasTag('phonograph_record')).toBe(true);
      const before = inventory.exportState();
      let json = '';
      const save = vi.fn(() => {
        json = serializeSave(
          deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
          {
            entities: {},
            inventory: inventory.exportSaved(),
            elapsedSeconds: 12.5,
            playerTransform: { position: [3, 0, -6], rotationY: 0 },
          },
          SAVE_CATALOG,
        );
      });
      expect((await executeDebugCommand('c_save()', inventory, undefined, save)).ok).toBe(true);
      expect(save).toHaveBeenCalledTimes(1);
      const saved = deserializeSave(json, SAVE_CATALOG);
      loadSavedInventory(restored, saved, SAVE_CATALOG.recipes);
      expect(restored.exportState()).toEqual(before);
      expect(restored.getEntity(inventorySlotAddress(1))!.hasTag('phonograph_record')).toBe(true);
    } finally {
      inventory.dispose();
      restored.dispose();
    }
  });

  it('awaits asynchronous spawning before giving items and saving in a mixed sequence', async () => {
    const inventory = createInventory();
    let finishSpawn!: (ok: boolean) => void;
    const spawn = vi.fn(
      () =>
        new Promise<boolean>(resolve => {
          finishSpawn = resolve;
        }),
    );
    const save = vi.fn(async () => {
      expect(inventory.get(inventorySlotAddress(0))?.itemId).toBe('alterguardianhat');
    });
    const result = executeDebugCommand('c_spawn("icebox");c_give("alterguardianhat");c_save()', inventory, spawn, save);
    expect(spawn).toHaveBeenCalledExactlyOnceWith('icebox');
    expect(inventory.get(inventorySlotAddress(0))).toBeNull();
    expect(save).not.toHaveBeenCalled();
    finishSpawn(true);
    expect(await result).toEqual({
      ok: true,
      message: '已生成 icebox\n已添加 1 个 alterguardianhat\n已下载存档 Cluster_1.zip',
    });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('preserves successful commands and stops on failure, keeping semicolons inside quoted arguments', async () => {
    const inventory = createInventory();
    const save = vi.fn();
    expect(
      await executeDebugCommand(
        'c_give("alterguardianhat");c_give("unknown;item");c_save()',
        inventory,
        undefined,
        save,
      ),
    ).toEqual({ ok: false, message: '已添加 1 个 alterguardianhat\n未知物品：unknown;item' });
    expect(inventory.get(inventorySlotAddress(0))?.itemId).toBe('alterguardianhat');
    expect(save).not.toHaveBeenCalled();
  });
});
