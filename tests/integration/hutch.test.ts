import { readFile } from 'node:fs/promises';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay } from '../../packages/display/src';
import { SpriteState } from '../../packages/display/src/spriteState';
import { Follow } from '../../packages/behaviours/src/follow';
import { WORLD_SCALE } from '../../packages/prefab/src/tile';
import { createMemo, createSignal } from '../../packages/signals/src';
import { GameTimeScheduler } from '../../packages/componets/src/gameTimeScheduler';
import { ComponentUpdates } from '../../packages/componets/src/componentUpdates';
import { BindTileMapSize, TileTracker } from '../../packages/componets/src/tileManager';
import { traceLuaCalls, type LuaCall } from '../../packages/componets/src/luaTrace';
import { hutchPrefabs, HutchInstance } from '../../packages/prefab/src/hutch';
import { configureLightbulbEntity } from '../../packages/prefab/src/lightbulb';
import { configureOneManBandEntity } from '../../packages/prefab/src/onemanband';
import { HUTCH_CONFIG as CONFIG } from '../../packages/prefab/src/generated/hutch.schema';
import { PrefabEntityManager, PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import type { EntitySaveRecord } from '../../packages/prefab/src/saveRecord';
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { serializeSave } from '../../src/save/serialize';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { testInventoryStore, testItem, testRestoreItem } from '../fixtures/testInventory';
import { bindTestWorld } from '../fixtures/worldContentFixture';

const ID = CONFIG.prefab;
const POS = new Vector3(8, 0, -12);
const TRANSFORM = { position: [8, 0, -12] as [number, number, number], rotationY: Math.PI / 2 };

type Operation = {
  kind: string;
  name: string;
  target: string;
  entity: number;
  tick: number;
  args: unknown[];
  returns?: unknown[];
  function?: { file: string; startLine: number };
};
type Step = {
  advance?: number;
  container?: { open?: boolean; slot?: number; item?: string };
  event?: string;
  data?: { damage?: number };
  animationDone?: string;
  removeTarget?: string;
};
type Recording = {
  scenario: { name: string; replay?: { steps: Step[] } };
  replay?: { operations: Operation[] };
};

async function luaReplay(name: string) {
  const snapshot: { recordings: Recording[] } = JSON.parse(
    await readFile(new URL('../../tools/lua-extractor/snapshots/hutch.json', import.meta.url), 'utf8'),
  );
  const recording = snapshot.recordings.find(recording => recording.scenario.name === name);
  if (!recording?.scenario.replay || !recording.replay) {
    throw new Error(`Missing Lua replay ${name}`);
  }
  return { steps: recording.scenario.replay.steps, operations: recording.replay.operations };
}

function setup() {
  vi.stubGlobal('window', new EventTarget());
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  const unbindGrid = BindTileMapSize(8192);
  const tile = new TileTracker(() => POS).tile.value;
  const awake = createSignal(true);
  const displays = new PrefabDisplayGroup(new Scene());
  const scheduler = new GameTimeScheduler();
  const updates = new ComponentUpdates();
  const world = bindTestWorld(scheduler);
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    scheduler,
    tickingarea: key => createMemo(() => key.get() === tile && awake.get()),
  });
  const registry = new EntityRegistry([], prefabs, () => POS, displays);
  prefabs.register(
    hutchPrefabs({
      scheduler,
      componentUpdates: updates,
      getWatchWorldContent: world.getWatchWorldContent,
      isWalkable: () => true,
      isPassable: () => true,
      random: () => 0.5,
      inventory,
      spawnItem: testItem,
      restoreItem(record) {
        const item = testRestoreItem(record);
        if (item.prefab === 'lightbulb') {
          configureLightbulbEntity(item);
        } else if (item.prefab === 'onemanband') {
          configureOneManBandEntity(item);
        }
        item.BindWorld({ ...item.worldServices, scheduler });
        return item;
      },
      mountFx: display => registry.mountPrefabDisplay(display),
    }),
  );
  registry.registerPrefabs(PREFAB_DEFINITIONS.hutches);
  function hutch() {
    const [inst] = prefabs.instances(ID);
    if (!(inst instanceof HutchInstance)) {
      throw new Error('Hutch missing from the shared manager');
    }
    return inst;
  }
  return {
    awake,
    fetch,
    hutch,
    inventory,
    prefabs,
    registry,
    scheduler,
    tick(frames: number) {
      for (let frame = 0; frame < frames; frame++) {
        scheduler.advance(1 / 30);
        updates.update(1 / 30);
      }
    },
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      inventory.dispose();
      updates.dispose();
      world.unbind();
      scheduler.dispose();
      unbindGrid();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('restores skinned MUSIC with child glows and reloads a real debug save', async () => {
  const ctx = setup();
  const saved: EntitySaveRecord = {
    id: 'hutch:music',
    transform: TRANSFORM,
    skinname: 'hutch_swamp',
    components: {
      health: { health: 300, maxhealth: CONFIG.health },
      amorphous: { form: 'MUSIC' },
      container: {
        items: {
          '1': { prefab: 'lightbulb', id: 'hutch:bulb', components: {} },
          '3': { prefab: 'onemanband', id: 'hutch:band', components: { fueled: { fuel: 120 } } },
        },
      },
    },
  };
  try {
    await ctx.registry.restoreAll({ [ID]: [saved] });
    const inst = ctx.hutch();
    expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags, 'sanityaura']));
    expect(inst.sprite.sprite.value).toMatchObject({
      clip: { name: CONFIG.initialClip, loop: false },
      skinId: saved.skinname,
      facingMode: CONFIG.facings,
      source: { bank: CONFIG.bank, buildArchive: CONFIG.forms.MUSIC.build },
    });
    await prefabDisplay(inst.transform.model)!.artLoaded();
    expect(ctx.fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining([
        expect.stringContaining('/anim/hutch.zip'),
        expect.stringContaining('/anim/hutch_musicbox_build.zip'),
        expect.stringContaining('/anim/dynamic/hutch_swamp.zip'),
      ]),
    );
    expect(inst.light.peek()?.colour).toEqual(CONFIG.forms.MUSIC.light.color);
    expect(inst.components.sleeper.testperiod).toBe(6);
    const glows = inst._groundglows!;
    expect(glows.map(glow => [glow.status.value, glow._fx?.status.value])).toEqual(Array(3).fill(['active', 'active']));
    ctx.awake.set(false);
    await vi.waitFor(() => {
      expect(inst.status.value).toBe('asleep');
      expect(glows.map(glow => [glow.status.value, glow._fx?.status.value])).toEqual(
        Array(3).fill(['asleep', 'asleep']),
      );
    });
    ctx.awake.set(true);
    await vi.waitFor(() => {
      expect(inst.status.value).toBe('active');
      expect(glows.map(glow => [glow.status.value, glow._fx?.status.value])).toEqual(
        Array(3).fill(['active', 'active']),
      );
    });
    expect(inst.sprite.sprite.value.skinId).toBe(saved.skinname);

    const command = (source: string, save?: () => void) =>
      executeDebugCommand(source, ctx.inventory, id => ctx.registry.spawn(id), save);
    expect((await command('c_spawn("hutch")')).ok).toBe(true);
    expect((await command('c_give("hutch")')).ok).toBe(false);
    let json = '';
    expect(
      (
        await command('c_save()', () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: ctx.registry.exportRecords(),
              inventory: ctx.inventory.exportSaved(),
              elapsedSeconds: 0,
              playerTransform: TRANSFORM,
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const records = deserializeSave(json, SAVE_CATALOG).world.entities[ID];
    expect(records).toHaveLength(2);
    expect(records.find(record => record.id === saved.id)).toMatchObject(saved);
    const spawned = records.find(record => record.id !== saved.id)!;
    expect(spawned.transform.position).toEqual(POS.toArray());
    expect(spawned.components.amorphous).toBeUndefined();

    const restored = setup();
    try {
      await restored.registry.restoreAll({ [ID]: records });
      expect(restored.hutch().GetPersistData()).toMatchObject(saved.components);
      expect(restored.hutch().AnimState.IsCurrentAnimation(CONFIG.initialClip)).toBe(true);
    } finally {
      restored.dispose();
    }
  } finally {
    ctx.dispose();
  }
});

it.each(['replay-fugu', 'replay-morph-interrupted', 'replay-music'])(
  'preserves Lua form callback arguments, returns and order in %s',
  async scenario => {
    const replay = await luaReplay(scenario);
    const ctx = setup();
    ctx.registry.spawn(ID);
    const inst = ctx.hutch();
    const { container } = inst.components;
    const opener = { getPosition: () => POS };
    const itemById = new Map([
      ['lightbulb', testItem({ itemId: 'lightbulb', count: 1 })],
      ['spear', testItem({ itemId: 'glasscutter', count: 1, remainingUses: 30 })],
      ['onemanband', testItem({ itemId: 'onemanband', count: 1 })],
    ]);
    configureLightbulbEntity(itemById.get('lightbulb')!);
    const spear = itemById.get('spear')!;
    spear.addTag('pointy');
    const use = vi.spyOn(spear.components.finiteuses, 'use');
    const band = itemById.get('onemanband')!;
    configureOneManBandEntity(band);
    band.BindWorld({ ...band.worldServices, scheduler: ctx.scheduler });
    const consume = vi.spyOn(band.components.fueled!, 'StartConsuming');
    const stopConsume = vi.spyOn(band.components.fueled!, 'StopConsuming');
    let sounds = false;
    const playSound = inst.SoundEmitter.PlaySound.bind(inst.SoundEmitter);
    const killSound = inst.SoundEmitter.KillSound.bind(inst.SoundEmitter);
    vi.spyOn(inst.SoundEmitter, 'PlaySound').mockImplementation((path, name, volume) => {
      playSound(path, name, volume);
      if (name === 'hutchMusic') {
        sounds = true;
      }
    });
    vi.spyOn(inst.SoundEmitter, 'KillSound').mockImplementation(name => {
      if (name === 'hutchMusic') {
        sounds = false;
      }
      killSound(name);
    });
    vi.spyOn(inst.SoundEmitter, 'PlayingSound').mockImplementation(name => name === 'hutchMusic' && sounds);
    const parameter = vi.spyOn(inst.SoundEmitter, 'SetParameter');
    const trace: Array<string | LuaCall> = [];
    const formFrames: number[] = [];
    let morphStarted = 0;
    const stopTrace = traceLuaCalls(call => {
      trace.push(call);
      if (call.name === 'SetBuild') {
        formFrames.push(Math.round((ctx.scheduler.now - morphStarted) * 30));
      }
    });
    const play = inst.AnimState.PlayAnimation.bind(inst.AnimState);
    vi.spyOn(inst.AnimState, 'PlayAnimation').mockImplementation((clip, loop) => {
      if (clip === 'transition') {
        morphStarted = ctx.scheduler.now;
      }
      if (clip === 'transition' || clip === 'hit') {
        trace.push(`Play:${clip}:${Boolean(loop)}`);
      }
      play(clip, loop);
    });
    try {
      for (const step of replay.steps) {
        if (step.advance) {
          ctx.tick(step.advance);
        } else if (step.container?.open === true) {
          container.Open(opener);
        } else if (step.container?.open === false) {
          container.Close(opener);
        } else if (step.container?.slot) {
          const slot = container.slots[step.container.slot - 1];
          slot.setEntity(step.container.item ? itemById.get(step.container.item)! : null);
        } else if (step.event === 'attacked' || step.event === 'onreflectdamage') {
          inst.PushEvent<string>(step.event, step.data);
        }
        if (step.animationDone && inst.sg.stateName === 'morph') {
          // Lua's fixture injects animover at tick 42; the TS clip clocks all 62 source frames.
          // Deliver the next fixture input after the same completion, retaining the frame-40 effect.
          const remaining = inst.AnimState.GetCurrentAnimationLength() - inst.AnimState.GetCurrentAnimationTime();
          ctx.tick(Math.ceil(remaining * 30) + 1);
        }
      }
      const significant = trace.filter(entry => typeof entry === 'string' || entry.name === 'SetBuild');
      const luaSignificant = replay.operations.flatMap(op => {
        if (op.kind === 'functionCall' && op.name === 'SetBuild') {
          return ['SetBuild'];
        }
        if (op.entity === 1 && op.name === 'PlayAnimation' && ['transition', 'hit'].includes(String(op.args[0]))) {
          return [`Play:${op.args[0]}:${op.args[1] === true}`];
        }
        return [];
      });
      expect(significant.map(entry => (typeof entry === 'string' ? entry : entry.name))).toEqual(luaSignificant);
      const declaredMorphFrames = replay.operations
        .filter(op => op.kind === 'timeline' && op.name === 'morph' && (op.args[0] as { frame: number }).frame === 40)
        .map(op => (op.args[0] as { frame: number }).frame);
      expect(formFrames).toEqual(scenario === 'replay-morph-interrupted' ? [4] : declaredMorphFrames);
      const entityIds = new Map([...itemById.entries()].map(([id, item]) => [item, id]));
      const finds = trace.filter(
        (entry): entry is LuaCall => typeof entry !== 'string' && entry.name === 'FindBattery',
      );
      expect(finds.every(call => call.args[0] === inst && typeof call.args[1] === 'function')).toBe(true);
      const luaFinds = replay.operations.filter(op => op.kind === 'functionCall' && op.name === 'FindBattery');
      expect(finds.map(call => entityIds.get(call.returns as typeof spear))).toEqual(
        luaFinds.map(op => (op.returns?.[0] as { id?: string } | undefined)?.id),
      );
      expect(use.mock.calls).toEqual(replay.operations.filter(op => op.name === 'Use').map(op => op.args));
      expect(consume.mock.calls.length).toBe(replay.operations.filter(op => op.name === 'StartConsuming').length);
      expect(stopConsume.mock.calls.length).toBe(replay.operations.filter(op => op.name === 'StopConsuming').length);
      expect(parameter.mock.calls).toEqual(
        replay.operations.filter(op => op.name === 'SetParameter').map(op => op.args),
      );
      expect(inst.components.amorphous.GetCurrentForm()).toBe(
        scenario === 'replay-morph-interrupted' ? 'FUGU' : 'NORMAL',
      );
    } finally {
      stopTrace();
      ctx.dispose();
    }
  },
);

it('follows the Lua brain target, leaves slime and stops following when the leader is removed', async () => {
  const replay = await luaReplay('replay-follow-slime');
  const ctx = setup();
  try {
    ctx.registry.spawn(ID);
    const inst = ctx.hutch();
    const leader = new PrefabInstance('hutch_fishbowl', new SpriteState({ name: '' }));
    leader.BindSim(ctx.prefabs);
    leader.copyPosition(new Vector3(15 * WORLD_SCALE, 0, 0).add(POS));
    inst.components.follower.SetLeader(leader);
    const visit = Follow.prototype.Visit;
    const visits: Array<{ target?: string; after: string }> = [];
    vi.spyOn(Follow.prototype, 'Visit').mockImplementation(function (this: Follow) {
      visit.call(this);
      visits.push({ target: this.currenttarget === leader ? 'leader' : undefined, after: this.status });
    });
    const target = vi.spyOn(Follow.prototype, 'GetTarget');
    const trace: LuaCall[] = [];
    const stop = traceLuaCalls(call => trace.push(call));
    try {
      for (const step of replay.steps) {
        if (step.advance) {
          ctx.tick(step.advance);
        } else if (step.removeTarget === 'leader') {
          leader.remove();
        }
      }
    } finally {
      stop();
    }
    const firstLuaVisit = replay.operations.find(op => op.kind === 'visit' && op.name === 'Follow')!;
    expect(firstLuaVisit.args[0]).toMatchObject(visits[0]);
    expect(visits.at(-1)).toEqual({ target: undefined, after: 'FAILED' });
    const luaTarget = replay.operations.find(op => op.kind === 'functionCall' && op.name === 'GetTarget')!;
    expect(luaTarget.returns).toEqual([{ kind: 'entity', id: 'leader' }]);
    expect(target.mock.results[0].value).toBe(leader);
    const luaLeader = replay.operations.find(
      op =>
        op.kind === 'functionCall' &&
        op.function?.file === 'brains/chesterbrain.lua' &&
        op.function.startLine === 12 &&
        op.returns?.some(value => (value as { id?: string }).id === 'leader'),
    );
    expect(luaLeader?.returns).toEqual([{ kind: 'entity', id: 'leader' }]);
    const getLeader = trace.find(call => call.name === 'GetLeader');
    expect(getLeader).toMatchObject({ args: [inst], returns: leader });

    expect(inst.hasTag('companion')).toBe(false);
    const luaSlime = replay.operations.find(op => op.kind === 'functionCall' && op.name === 'SpawnMoveFx')!;
    const slime = trace.find(call => call.name === 'SpawnMoveFx')!;
    expect(slime.args[0]).toBe(inst);
    expect(slime.args[1]).toEqual(luaSlime.args[1]);
    expect(slime.returns).toBeUndefined();
    expect(luaSlime.returns).toEqual([]);
  } finally {
    ctx.dispose();
  }
});

it.each(['replay-sleep-hit', 'replay-electrocute', 'replay-knockback', 'replay-death'])(
  'preserves shared state and play order in %s',
  async scenario => {
    const replay = await luaReplay(scenario);
    const ctx = setup();
    try {
      ctx.registry.spawn(ID);
      const inst = ctx.hutch();
      const states: string[] = [];
      inst.sg.onNewState(({ name }) => states.push(name));
      const play = vi.spyOn(inst.AnimState, 'PlayAnimation');
      const push = vi.spyOn(inst.AnimState, 'PushAnimation');
      for (const step of replay.steps) {
        if (step.advance) {
          ctx.tick(step.advance);
        } else if (step.event) {
          inst.PushEvent<string>(step.event, step.data);
        }
      }
      const luaStates = replay.operations
        .filter(op => op.kind === 'transition')
        .slice(2)
        .map(op => op.name);
      const expectedClips = replay.operations.filter(op => op.entity === 1 && op.name === 'PlayAnimation').slice(1);
      expect(states).toEqual(luaStates);
      expect(play.mock.calls.map(([name, loop]) => [name, loop === true])).toEqual(
        expectedClips.map(({ args }) => [args[0], args[1] === true]),
      );
      expect(push.mock.calls.map(([name, loop]) => [name, loop === true])).toEqual(
        replay.operations
          .filter(op => op.entity === 1 && op.name === 'PushAnimation')
          .map(({ args }) => [args[0], args[1] === true]),
      );
    } finally {
      ctx.dispose();
    }
  },
);
