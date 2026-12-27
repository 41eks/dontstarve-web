import { Update } from '../../packages/prefab/src/update';
import { readFile } from 'node:fs/promises';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { inventorySlotAddress } from '../../packages/inventory/src';
import { SpriteResources } from '../../packages/display/src';
import type { EntitySaveRecord, SavedTransform } from '../../packages/prefab/src/saveRecord';
import { CANARY_CONFIG as CONFIG } from '../../packages/prefab/src/generated/canary.schema';
import { BirdInstance } from '../../packages/prefab/src/birds';
import { WORLD_SCALE } from '../../packages/prefab/src/tile';
import { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { SpriteState } from '../../packages/display/src/spriteState';
import { FACING } from '../../packages/animation/src/facing';
import { createSignal } from '../../packages/signals/src';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { createTestArea } from '../fixtures/tileMapFixture';
import { bindTestWorld } from '../fixtures/worldContentFixture';

const position = new Vector3(3, 0, -6);
const transform: SavedTransform = { position: [3, 0, -6], rotationY: 0 };
const dt = 1 / 30;

async function setup() {
  const unbind = BindTileMapSize(1000);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  const inventory = createPickupInventory();
  const worldContent = bindTestWorld(area.query);
  const cameraHeading = createSignal(0);
  const world = new ItemWorldFixture(
    new Scene(),
    new PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    new Group(),
    {},
    { tickingarea: area.query },
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    area.query,
    undefined,
    undefined,
    worldContent.getWatchWorldContent,
    { cameraHeading, isWalkable: () => true },
  );
  const registry = new EntityRegistry([], world.prefabs, () => position, world.displays);
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  return {
    area,
    cameraHeading,
    fetch,
    inventory,
    registry,
    world,
    worldContent,
    async command(text: string, save?: () => void) {
      return executeDebugCommand(text, inventory, prefab => registry.spawn(prefab), save);
    },
    canary(id?: string) {
      const inst = id ? world.prefabs.get(id) : world.prefabs.instances(CONFIG.prefab).next().value;
      if (!(inst instanceof BirdInstance)) {
        throw new Error('Expected canary in the shared manager');
      }
      return inst;
    },
    tick(count = 1) {
      for (let i = 0; i < count; i++) {
        world.update(dt);
      }
    },
    dispose() {
      registry.dispose();
      world.dispose();
      inventory.dispose();
      worldContent.unbind();
      area.dispose();
      unbind();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const saved = (id: string): EntitySaveRecord => ({
  id,
  transform,
  components: {
    perishable: { time: CONFIG.perishTime, paused: true },
    health: { health: 20, maxhealth: CONFIG.health },
  },
});

it('loads a saved canary gliding in, lands it idle two-faced, and keeps its state across tile sleep', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    vi.spyOn(Math, 'random').mockReturnValue(0.4);
    await context.registry.restoreAll({ [CONFIG.prefab]: [saved('saved:canary')] });
    const canary = context.canary('saved:canary');
    // update.lua 270-275: an entity that started updating joins UpdatingEnts after the update it started in.
    Update(0);
    const sprite = () => canary.sprite.sprite.value;
    expect(canary.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(canary.components.health.currenthealth).toBe(20);
    expect(canary.components.inventoryitem.canbepickedup).toBe(CONFIG.inventoryitem.canbepickedup);
    // CommonStates.AddInitState(states, "glide"): at ground height the first update lands it.
    expect(canary.sg.stateName).toBe('glide');
    expect(canary.hasTag('NOCLICK')).toBe(true);
    expect(sprite().clip).toMatchObject({ name: CONFIG.clips.glide.name, loop: true });
    // Until the art is drawn a played transition completes at once.
    await vi.waitFor(() => expect(canary.sprite.loaded).toBe(true));
    context.tick();
    expect(canary.sg.stateName).toBe('idle');
    expect(canary.hasTag('NOCLICK')).toBe(false);
    expect(sprite().clip).toMatchObject({ name: CONFIG.clips.land.name, loop: false });
    expect(sprite().queue).toEqual([expect.objectContaining({ name: CONFIG.clips.idle.name, loop: true })]);
    expect(sprite().source).toMatchObject({ bank: CONFIG.bank, buildArchive: CONFIG.build });
    // Transform:SetTwoFaced: the side it moves to on screen. From heading 0, rotation 90 moves right and 270 left.
    expect(sprite().facing).toBe(FACING.RIGHT);
    canary.setRotation(270);
    context.tick();
    expect(sprite().facing).toBe(FACING.LEFT);
    canary.setRotation(90);
    context.tick();
    expect(sprite().facing).toBe(FACING.RIGHT);
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          animationArchive: CONFIG.archive,
          buildArchives: expect.arrayContaining([CONFIG.build]),
          bank: CONFIG.bank,
        }),
      ]),
    );
    expect(context.fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining([`/dst/data/anim/${CONFIG.archive}`, `/dst/data/anim/${CONFIG.build}`]),
    );

    // Asleep, nothing updates the stategraph; awake, the declared clip and build are drawn again.
    const state = canary.sg.stateName;
    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(canary.status.value).toBe('asleep'));
    await context.area.visit(position);
    await vi.waitFor(() => expect(canary.status.value).toBe('active'));
    expect(canary.sg.stateName).toBe(state);
    expect(sprite().source).toMatchObject({ bank: CONFIG.bank, buildArchive: CONFIG.build });
    // The resident settles the land transition it was playing when it slept.
    expect(sprite().clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
    expect(canary.components.health.currenthealth).toBe(20);
  } finally {
    context.dispose();
  }
});

it('round-trips a spawned canary and a held one through c_save, stunning the dropped one', async () => {
  const context = await setup();
  const restored = await setup();
  try {
    expect((await context.command('c_spawn("canary"); c_give("canary")')).ok).toBe(true);
    const canary = context.canary();
    expect(canary.position.toArray()).toEqual(position.toArray());
    context.tick();
    expect(canary.sg.stateName).toBe('idle');
    canary.components.health.DoDelta(-5);
    const held = context.inventory.getEntity(inventorySlotAddress(0));
    expect(held).toBeInstanceOf(BirdInstance);
    if (!(held instanceof BirdInstance)) {
      throw new Error('Expected a held canary from c_give');
    }
    // MakeSmallPerishableCreature: the ground canary does not starve, the held one does.
    expect(canary.components.perishable.IsPerishing()).toBe(false);
    expect(held.components.perishable.IsPerishing()).toBe(true);
    held.components.perishable.SetPercent(0.75);

    let json = '';
    expect(
      (
        await context.command('c_save()', () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: context.registry.exportRecords(),
              inventory: context.inventory.exportSaved(),
              elapsedSeconds: 0,
              playerTransform: transform,
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const save = deserializeSave(json, SAVE_CATALOG);
    await restored.registry.restoreAll(save.world.entities);
    loadSavedInventory(restored.inventory, save, SAVE_CATALOG.recipes);
    const restoredCanary = restored.canary(canary.entityId);
    expect(restoredCanary.prefab).toBe(CONFIG.prefab);
    expect(restoredCanary.position.toArray()).toEqual(position.toArray());
    expect(restoredCanary.components.health.currenthealth).toBe(CONFIG.health - 5);
    // A loaded bird glides in again and lands at once.
    expect(restoredCanary.sg.stateName).toBe('glide');
    restored.tick();
    expect(restoredCanary.sg.stateName).toBe('idle');
    const restoredHeld = restored.inventory.getEntity(inventorySlotAddress(0));
    expect(restoredHeld).toBeInstanceOf(BirdInstance);
    if (!(restoredHeld instanceof BirdInstance)) {
      throw new Error('Expected the held canary to reload');
    }
    expect(restoredHeld.components.perishable.GetPercent()).toBeCloseTo(0.75);

    // OnDropped: the dropped canary is stunned, pick-up-able, and stops starving.
    restored.inventory.DropItem(restoredHeld, true, undefined, position);
    expect(restoredHeld.sg.stateName).toBe('stunned');
    expect(restoredHeld.components.inventoryitem.canbepickedup).toBe(true);
    expect(restoredHeld.components.perishable.IsPerishing()).toBe(false);
    expect(restoredHeld.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.stunned_loop.name, loop: true });
  } finally {
    restored.dispose();
    context.dispose();
  }
});

interface BirdReplay {
  scenario: {
    name: string;
    replay?: {
      startTick: number;
      random: number;
      entities: { id: string; position: [number, number, number]; tags: string[] }[];
      steps: (
        | { advance: number }
        | { event: string; data?: unknown }
        | { animationDone: 'animover' }
        | { drop: true }
      )[];
    };
  };
  replay?: {
    secondsPerTick: number;
    operations: { tick: number; kind: string; target: string; name: string; args: unknown[] }[];
  };
}

it.each(['replay-land', 'replay-threat', 'replay-drop-hit', 'replay-peck', 'replay-hop-trapped', 'replay-caw-death'])(
  'matches the original Lua bird graph and brain in %s',
  async name => {
    const snapshot: { recordings: BirdReplay[] } = JSON.parse(
      await readFile(new URL('../../tools/profile/snapshots/canary.json', import.meta.url), 'utf8'),
    );
    const recording = snapshot.recordings.find(({ scenario }) => scenario.name === name);
    const input = recording?.scenario.replay;
    const replay = recording?.replay;
    if (!input || !replay) {
      throw new Error(`Missing canary replay ${name}`);
    }
    const context = await setup();
    const targets: PrefabInstance[] = [];
    try {
      vi.spyOn(Math, 'random').mockReturnValue(input.random);
      const { operations, secondsPerTick } = replay;
      expect(secondsPerTick).toBeCloseTo(dt);
      scheduler.advance(input.startTick * dt);
      for (const { id, position: at, tags } of input.entities) {
        const point = new Vector3(...at).multiplyScalar(WORLD_SCALE).add(position);
        const entity = new PrefabInstance(id, new SpriteState({ name: CONFIG.clips.idle.name, none: true }));
        entity.setPosition(point.x, point.y, point.z);
        context.world.prefabs.track(entity);
        for (const tag of tags) {
          entity.addTag(tag);
        }
        targets.push(entity);
      }
      expect((await context.command('c_spawn("canary")')).ok).toBe(true);
      const canary = context.canary();
      await vi.waitFor(() => expect(canary.sprite.loaded).toBe(true));
      const states = [canary.sg.stateName];
      let tick = 0,
        flyawayTick: number | undefined,
        removedTick: number | undefined;
      canary.sg.onNewState(({ name: state }) => {
        states.push(state);
        if (state === 'flyaway') {
          flyawayTick = tick;
        }
      });
      const animations: [string, string, boolean][] = [
        ...operations
          .filter(op => op.tick === 0 && op.target === 'AnimState' && op.name === 'PlayAnimation')
          .slice(0, 1)
          .map(({ name: method, args: [clip, loop] }): [string, string, boolean] => [
            method,
            String(clip),
            loop === true,
          ]),
      ];
      const play = canary.animstate.PlayAnimation.bind(canary.animstate);
      const push = canary.animstate.PushAnimation.bind(canary.animstate);
      vi.spyOn(canary.animstate, 'PlayAnimation').mockImplementation((clip, loop = false) => {
        animations.push(['PlayAnimation', clip, loop]);
        play(clip, loop);
      });
      vi.spyOn(canary.animstate, 'PushAnimation').mockImplementation((clip, loop = false) => {
        animations.push(['PushAnimation', clip, loop]);
        push(clip, loop);
      });
      const sound = vi.spyOn(canary.SoundEmitter, 'PlaySound').mockImplementation(() => undefined);
      const removed = operations.find(op => op.target === 'inst' && op.name === 'Remove');
      for (const step of input.steps) {
        if ('advance' in step) {
          for (let i = 0; i < step.advance && !canary.isRemoved; i++) {
            tick++;
            context.tick();
            if (canary.isRemoved) {
              removedTick = tick;
            }
          }
        } else if ('drop' in step) {
          expect(context.inventory.GiveItem(canary)).toBe(true);
          // OnPutInInventory's idle: the Lua replay's drop step only runs MakeFeedableSmallLivestock's drop function.
          expect(states.pop()).toBe('idle');
          expect(animations.pop()).toEqual(['PlayAnimation', CONFIG.clips.idle.name, true]);
          context.inventory.DropItem(canary, true, undefined, position);
          expect(canary.components.inventoryitem.canbepickedup).toBe(true);
        } else if ('animationDone' in step) {
          canary.animstate.SetTime(canary.animstate.length - dt / 2);
        } else {
          canary.PushEvent(step.event, step.data);
        }
      }
      // The glide's onupdate lands it on the first update; Lua's update ran inside tick 1 as well.
      expect(states).toEqual(
        operations.filter(op => op.kind === 'transition' && op.name !== 'init').map(op => op.name),
      );
      expect(animations).toEqual(
        operations
          .filter(op => op.target === 'AnimState' && ['PlayAnimation', 'PushAnimation'].includes(op.name))
          .map(({ name: method, args: [clip, loop] }) => [method, clip, loop === true]),
      );
      expect(sound.mock.calls.map(([event]) => event)).toEqual(
        operations.filter(op => op.target === 'SoundEmitter' && op.name === 'PlaySound').map(op => op.args[0]),
      );
      if (removed) {
        // FlyAwayToSky's Remove at flyaway's TimeEvent(2), 60 frames after entering it.
        const timeline = operations.find(
          op => op.kind === 'timeline' && op.name === 'flyaway' && op.tick === removed.tick,
        );
        expect(timeline?.args[0]).toMatchObject({ frame: 60 });
        const entered = operations.find(op => op.kind === 'transition' && op.name === 'flyaway')!;
        // The brain pushes flyaway after SGManager:Update, so the graph takes it on the next tick.
        expect(flyawayTick).toBe(entered.tick);
        // The recorder's GetTickTime is exactly 1 / 30, so its StateGraphWrangler:Sleep wakes a whole-tick wait a tick
        // late; the game's is a float a little above it, which wakes it on time.
        expect(removedTick! - flyawayTick!).toBe(60);
        expect(removed.tick - entered.tick).toBe(61);
        expect(canary.isRemoved).toBe(true);
        expect(canary.GetHeight()).toBeGreaterThan(2);
      } else {
        expect(canary.isRemoved).toBe(false);
      }
    } finally {
      for (const entity of targets) {
        entity.remove();
      }
      context.dispose();
    }
  },
);
