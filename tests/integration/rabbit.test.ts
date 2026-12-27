import { Update } from '../../packages/prefab/src/update';
import { CarratInstance } from '../../packages/prefab/src/carrat';
import { CARRAT_CONFIG } from '../../packages/prefab/src/generated/carrat.schema';
import { traceLuaCalls, type LuaCall } from '../../packages/componets/src/luaTrace';
import { BufferedAction } from '../../packages/stategraphs/src/bufferedaction';

import { smallHash } from '../../packages/animation/src/animationAssets';
import { readFile } from 'node:fs/promises';
import * as CANNON from 'cannon-es';
import { PhysicsWorld } from '../../packages/componets/src/physicsWorld';
import { GROUND_COLLISION_GROUP } from '../../packages/componets/src/physicsBinding';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { ItemEntity, inventorySlotAddress } from '../../packages/inventory/src';
import { SpriteResources } from '../../packages/display/src';
import type { EntitySaveRecord, SavedTransform } from '../../packages/prefab/src/saveRecord';
import { RABBIT_CONFIG as CONFIG } from '../../packages/prefab/src/generated/rabbit.schema';
import { RabbitInstance } from '../../packages/prefab/src/rabbit';
import { WORLD_SCALE } from '../../packages/prefab/src/tile';
import { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { SpriteState } from '../../packages/display/src/spriteState';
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
import { testPlayer } from '../fixtures/testPlayer';
import { bindTestWorld } from '../fixtures/worldContentFixture';
import { SetDebugEntity } from '../../packages/prefab/src/debughelpers';
import { addComponent } from '../../packages/prefab/src/components';
import { Sanity } from '../../packages/componets/src/sanity';

const position = new Vector3(3, 0, -6);
const transform: SavedTransform = { position: [3, 0, -6], rotationY: 0 };
const home = { name: 'home', x: 4, y: 0, z: -5 };

async function setup(physics?: CANNON.World) {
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
    physics,
    undefined,
    worldContent.getWatchWorldContent,
    { cameraHeading: createSignal(0), isWalkable: () => true },
  );
  const registry = new EntityRegistry([], world.prefabs, () => position, world.displays);
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  return {
    area,
    fetch,
    inventory,
    registry,
    world,
    worldContent,
    async command(text: string, save?: () => void, print: (line: string) => void = () => {}) {
      const none = undefined;
      return executeDebugCommand(
        text,
        inventory,
        prefab => registry.spawn(prefab),
        save,
        none,
        none,
        none,
        none,
        none,
        { ConsoleWorldEntityUnderMouse: () => world.prefabs.instances(CONFIG.prefab).next().value, print },
      );
    },
    rabbit(id?: string) {
      const inst = id ? world.prefabs.get(id) : world.prefabs.instances(CONFIG.prefab).next().value;
      if (!(inst instanceof RabbitInstance)) {
        throw new Error('Expected rabbit in the shared manager');
      }
      return inst;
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
  SetDebugEntity(undefined);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const saved = (id: string): EntitySaveRecord => ({
  id,
  transform,
  components: {
    perishable: { time: CONFIG.perishTime, paused: true },
    health: { health: 20, maxhealth: CONFIG.health },
    knownlocations: { locations: [home] },
  },
});

it('loads a saved rabbit idle in the season build, and only rebuilds it when the woken rabbit sees winter', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    context.worldContent.season.set({ season: 'winter', progress: 0 });
    await context.registry.restoreAll({ [CONFIG.prefab]: [saved('saved:rabbit')] });
    const rabbit = context.rabbit('saved:rabbit');
    const sprite = () => rabbit.sprite.sprite.value;
    expect(rabbit.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(rabbit.components.health.currenthealth).toBe(20);
    expect(rabbit.components.knownlocations.GetLocation('home')).toMatchObject({ x: home.x, y: home.y, z: home.z });
    expect(rabbit.components.perishable.GetPercent()).toBe(1);
    expect(rabbit.sg.stateName).toBe('idle');
    expect(sprite().clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: CONFIG.initialLoop });
    // OnEntityWake in winter turns it white at once.
    expect(sprite().source).toMatchObject({ bank: CONFIG.bank, buildArchive: CONFIG.winterBuild });
    expect(rabbit.sounds).toBe(CONFIG.winterSounds);
    await vi.waitFor(() => expect(rabbit.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          animationArchive: CONFIG.archive,
          buildArchives: expect.arrayContaining([CONFIG.build, CONFIG.winterBuild]),
          bank: CONFIG.bank,
        }),
      ]),
    );
    expect(context.fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining([`/dst/data/anim/${CONFIG.archive}`, `/dst/data/anim/${CONFIG.winterBuild}`]),
    );

    // Asleep, OnSleep stopped watching iswinter: the season's end leaves the white build until it wakes.
    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(rabbit.status.value).toBe('asleep'));
    context.worldContent.season.set({ season: 'spring', progress: 0 });
    scheduler.advance(1);
    expect(sprite().source).toMatchObject({ buildArchive: CONFIG.winterBuild });
    await context.area.visit(position);
    await vi.waitFor(() => expect(rabbit.status.value).toBe('active'));
    expect(sprite().source).toMatchObject({ bank: CONFIG.bank, buildArchive: CONFIG.build });
    expect(rabbit.sounds).toBe(CONFIG.sounds);
    expect(sprite().clip.name).toBe(CONFIG.clips.idle.name);
    expect(rabbit.components.health.currenthealth).toBe(20);

    // Awake, OnIsWinter waits math.random() * .5 before BecomeWinterRabbit.
    context.worldContent.season.set({ season: 'winter', progress: 0 });
    expect(sprite().source).toMatchObject({ buildArchive: CONFIG.build });
    scheduler.advance(0.5);
    expect(sprite().source).toMatchObject({ buildArchive: CONFIG.winterBuild });
  } finally {
    context.dispose();
  }
});

it('falls under its motor and then the physics world, and lands stunned on the ground where it can be picked up', async () => {
  const physics = new PhysicsWorld({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  ground.collisionFilterGroup = GROUND_COLLISION_GROUP;
  physics.addBody(ground);
  const context = await setup(physics);
  try {
    expect((await context.command('c_spawn("rabbit")')).ok).toBe(true);
    const rabbit = context.rabbit();
    rabbit.StopBrain('test');
    rabbit.setPosition(position.x, 15 * WORLD_SCALE, position.z);
    rabbit.physics.Teleport();
    rabbit.sg.goToState('fall');
    // update.lua 270-275: an entity that started updating joins UpdatingEnts after the update it started in.
    Update(0);
    expect(rabbit.physics.GetMotorVel()[1]).toBeLessThan(0);
    expect(rabbit.components.inventoryitem.canbepickedup).toBe(false);

    const dt = 1 / 30;
    const heights: number[] = [];
    for (let i = 0; i < 120 && rabbit.sg.stateName === 'fall'; i++) {
      scheduler.advance(dt);
      physics.step(dt);
      context.world.update(dt);
      heights.push(rabbit.position.y / WORLD_SCALE);
    }
    // The motor drives it down at 10 to 20 units a second to two units, where it stops and gravity takes over.
    expect(15 - heights[0]).toBeGreaterThanOrEqual(10 * dt - 1e-6);
    expect(heights.some(height => height > 0.1 && height < 2)).toBe(true);
    expect(heights.every((height, i) => i === 0 || height <= heights[i - 1])).toBe(true);
    expect(rabbit.sg.stateName).toBe('stunned');
    expect(rabbit.position.y).toBe(0);
    expect(rabbit.physics.GetMotorVel()).toEqual([0, 0, 0]);
    expect(rabbit.physics.json.value?.damping).toBe(5);
    expect(rabbit.components.inventoryitem.canbepickedup).toBe(true);
    // Resting on the ground, the body keeps the rabbit at height 0.
    for (let i = 0; i < 60; i++) {
      scheduler.advance(dt);
      physics.step(dt);
      context.world.update(dt);
      expect(rabbit.position.y).toBe(0);
    }
  } finally {
    context.dispose();
  }
});

it('moves only for the five frames before each hop stops its motor, still walking to the point', async () => {
  const context = await setup();
  try {
    expect((await context.command('c_spawn("rabbit")')).ok).toBe(true);
    const rabbit = context.rabbit();
    rabbit.StopBrain('test');
    let hops = 0;
    rabbit.sg.onNewState(({ name }) => {
      hops += name === 'hop' ? 1 : 0;
    });
    rabbit.components.locomotor.GoToPoint(position.clone().add(new Vector3(40, 0, 0)));
    const dt = 1 / 30;
    let movingFrames = 0;
    for (let i = 0; i < 90; i++) {
      const from = rabbit.position.clone();
      context.world.update(dt);
      movingFrames += rabbit.position.distanceToSquared(from) > 0 ? 1 : 0;
    }
    // SGrabbit hop: WalkForward on entry, Physics:Stop at 5 * FRAMES, then rest until the 0.5-2.5 s timeout.
    expect(hops).toBeGreaterThan(0);
    expect(movingFrames).toBeLessThanOrEqual(hops * 6);
    expect(rabbit.components.locomotor.HasDestination()).toBe(true);
  } finally {
    context.dispose();
  }
});

it('round-trips a spawned rabbit and a held one through c_save, perishing only while held', async () => {
  const context = await setup();
  const restored = await setup();
  try {
    expect((await context.command('c_spawn("rabbit"); c_give("rabbit")')).ok).toBe(true);
    const rabbit = context.rabbit();
    expect(rabbit.position.toArray()).toEqual(position.toArray());
    expect(rabbit.sg.stateName).toBe('idle');
    rabbit.components.health.DoDelta(-5);
    const held = context.inventory.getEntity(inventorySlotAddress(0));
    expect(held).toBeInstanceOf(RabbitInstance);
    if (!(held instanceof RabbitInstance)) {
      throw new Error('Expected a held rabbit from c_give');
    }
    // MakeSmallPerishableCreature: the ground rabbit is paused, the held one starves.
    expect(rabbit.components.perishable.timer.value.status).toBe('paused');
    expect(held.components.perishable.timer.value.status).toBe('perishing');
    held.components.perishable.SetPercent(0.75);
    // Dumping an entity only reads it.
    const records = JSON.stringify(context.registry.exportRecords());
    const lines: string[] = [];
    expect((await context.command('c_select(); c_dump()', undefined, line => lines.push(line))).ok).toBe(true);
    expect(lines).toContain('   Dumping component health');
    expect(JSON.stringify(context.registry.exportRecords())).toBe(records);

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
    const restoredRabbit = restored.rabbit(rabbit.entityId);
    expect(restoredRabbit.position.toArray()).toEqual(position.toArray());
    expect(restoredRabbit.components.health.currenthealth).toBe(CONFIG.health - 5);
    expect(restoredRabbit.sg.stateName).toBe('idle');
    expect(restoredRabbit.sprite.sprite.value.clip.name).toBe(CONFIG.clips.idle.name);
    const restoredHeld = restored.inventory.getEntity(inventorySlotAddress(0));
    expect(restoredHeld).toBeInstanceOf(RabbitInstance);
    expect(restoredHeld?.id).toBe(held.id);
    expect(restoredHeld?.components.perishable.GetPercent()).toBeCloseTo(0.75, 2);
    expect(restoredHeld?.components.perishable.timer.value.status).toBe('perishing');
    expect(restoredRabbit.components.perishable.timer.value.status).toBe('paused');
  } finally {
    restored.dispose();
    context.dispose();
  }
});

interface RabbitReplay {
  scenario: {
    name: string;
    replay?: {
      startTick: number;
      random: number;
      entities: { id: string; position: [number, number, number]; tags: string[]; food?: boolean }[];
      steps: (
        | { advance: number }
        | { event: string; data?: unknown }
        | { animationDone: 'animover' }
        | { holdTarget: string }
        | { drop: true }
      )[];
    };
  };
  replay?: {
    secondsPerTick: number;
    operations: { tick: number; kind: string; target: string; name: string; args: unknown[] }[];
  };
}

const rabbitReplays = ['replay-food', 'replay-held-bait', 'replay-drop-hit', 'replay-flee'];

it.each(rabbitReplays)('matches the original Lua rabbit graph and brain in %s', async name => {
  const snapshot: { recordings: RabbitReplay[] } = JSON.parse(
    await readFile(new URL('../../tools/profile/snapshots/rabbit.json', import.meta.url), 'utf8'),
  );
  const recording = snapshot.recordings.find(({ scenario }) => scenario.name === name);
  const input = recording?.scenario.replay;
  const replay = recording?.replay;
  if (!input || !replay) {
    throw new Error(`Missing rabbit replay ${name}`);
  }

  const context = await setup();
  const targets = new Map<string, PrefabInstance>();
  try {
    vi.spyOn(Math, 'random').mockReturnValue(input.random);
    const { operations, secondsPerTick: dt } = replay;
    scheduler.advance(input.startTick * dt);
    for (const { id, position: at, tags, food } of input.entities) {
      const point = new Vector3(...at).multiplyScalar(WORLD_SCALE).add(position);
      const entity = food
        ? context.world.prefabs.spawn('carrot', point)
        : new PrefabInstance(id, new SpriteState({ name: CONFIG.clips.idle.name, none: true }));
      if (!food) {
        entity.setPosition(point.x, point.y, point.z);
        context.world.prefabs.track(entity);
      }
      for (const tag of tags) {
        if (!food || !tag.startsWith('edible_')) {
          entity.addTag(tag);
        }
      }
      targets.set(id, entity);
    }
    expect((await context.command('c_spawn("rabbit")')).ok).toBe(true);
    const rabbit = context.rabbit();
    await vi.waitFor(() => expect(rabbit.sprite.loaded).toBe(true));
    const states = [rabbit.sg.stateName];
    rabbit.sg.onNewState(({ name: state }) => states.push(state));
    const animations: [string, string, boolean][] = [];
    const play = rabbit.animstate.PlayAnimation.bind(rabbit.animstate);
    const push = rabbit.animstate.PushAnimation.bind(rabbit.animstate);
    vi.spyOn(rabbit.animstate, 'PlayAnimation').mockImplementation((clip, loop = false) => {
      animations.push(['PlayAnimation', clip, loop]);
      play(clip, loop);
    });
    vi.spyOn(rabbit.animstate, 'PushAnimation').mockImplementation((clip, loop = false) => {
      animations.push(['PushAnimation', clip, loop]);
      push(clip, loop);
    });
    const sound = vi.spyOn(rabbit.SoundEmitter, 'PlaySound').mockImplementation(() => undefined);
    const intent = vi.spyOn(rabbit.components.locomotor, 'PushAction');
    const escape = vi.spyOn(rabbit.components.locomotor, 'RunInDirection');
    const commit = vi.spyOn(rabbit, 'PerformBufferedAction');
    const request = operations.find(op => op.kind === 'actionIntent');
    const settlement = operations.find(op => op.kind === 'actionCommit');
    const pickupFlags = operations
      .filter(op => op.kind === 'write' && op.target === 'components.inventoryitem' && op.name === 'canbepickedup')
      .map(op => op.args[0]);
    const actionFailed = vi.fn();
    rabbit.ListenForEvent('actionfailed', actionFailed);
    const food = request ? targets.get((request.args[0] as { target: string }).target) : undefined;
    const timeout = operations.find(op => op.kind === 'setTimeout' && op.name === 'eat');
    const firstCommitTick = timeout ? timeout.tick + Math.round(Number(timeout.args[0]) / dt) : undefined;
    let tick = 0,
      attackedTick: number | undefined;
    for (const step of input.steps) {
      if ('advance' in step) {
        for (let i = 0; i < step.advance; i++) {
          tick++;
          context.world.update(dt);
          if (tick - 1 === attackedTick) {
            expect(rabbit.sg.stateName).toBe('hit');
            expect(rabbit.components.inventoryitem.canbepickedup).toBe(pickupFlags.at(-1));
          }
          if (food && firstCommitTick !== undefined && tick < firstCommitTick) {
            expect(food.isRemoved).toBe(false);
            expect(commit).not.toHaveBeenCalled();
          }
        }
      } else if ('holdTarget' in step) {
        const item = targets.get(step.holdTarget);
        if (!(item instanceof ItemEntity)) {
          throw new Error(`Missing item fixture ${step.holdTarget}`);
        }
        expect(rabbit.sg.stateName).toBe('eat');
        expect(rabbit.bufferedaction?.target).toBe(item);
        expect(context.inventory.GiveItem(item)).toBe(true);
        expect(item.components.inventoryitem.IsHeld()).toBe(true);
      } else if ('drop' in step) {
        expect(context.inventory.GiveItem(rabbit)).toBe(true);
        expect(rabbit.components.perishable.timer.value.status).toBe('perishing');
        context.inventory.DropItem(rabbit, true, undefined, position);
        expect(rabbit.sg.stateName).toBe('stunned');
        expect(rabbit.components.perishable.timer.value.status).toBe('paused');
        expect(rabbit.components.inventoryitem.canbepickedup).toBe(pickupFlags[0]);
        expect(rabbit.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.stunned_loop.name, loop: true });
      } else if ('animationDone' in step) {
        rabbit.animstate.SetTime(rabbit.animstate.length - dt / 2);
      } else {
        const state = rabbit.sg.stateName;
        rabbit.PushEvent(step.event, step.data);
        if (step.event === 'attacked') {
          attackedTick = tick;
        }
        if (step.event === 'animover') {
          const handler = operations.find(
            op => op.tick === tick + 1 && op.kind === 'eventHandler' && op.name === step.event,
          );
          expect(state).toBe(handler?.args[0]);
          expect(rabbit.animstate.AnimDone()).toBe(false);
          expect(rabbit.sg.stateName).toBe(state);
        }
      }
    }
    expect(states).toEqual(operations.filter(op => op.kind === 'transition' && op.name !== 'init').map(op => op.name));
    expect(animations).toEqual(
      operations
        .filter(op => op.target === 'AnimState' && ['PlayAnimation', 'PushAnimation'].includes(op.name))
        .map(({ name: method, args: [clip, loop] }) => [method, clip, loop === true]),
    );
    if (food && settlement) {
      const [action] = intent.mock.calls[0];
      expect(action?.action).toBe(settlement.name.replace('ACTIONS.', ''));
      expect(action?.target).toBe(food);
      expect(commit).toHaveBeenCalledTimes(1);
      expect(food.isRemoved).toBe(operations.some(op => op.kind === 'remove' && op.name === settlement.args[0]));
      const planted = targets.get('planted-carrot');
      if (planted) {
        expect(planted.isRemoved).toBe(false);
      }
      if (!food.isRemoved && food instanceof ItemEntity) {
        expect(food.components.inventoryitem.IsHeld()).toBe(true);
      }
    } else {
      const run = operations.find(op => op.target === 'components.locomotor' && op.name === 'RunInDirection');
      if (run) {
        expect(escape.mock.calls[0]?.[0]).toBeCloseTo(Number(run.args[0]));
        expect(rabbit.sg.hasStateTag('trapped')).toBe(true);
      }
      expect(intent).not.toHaveBeenCalled();
    }
    expect(sound.mock.calls.map(([event]) => event)).toEqual(
      operations.filter(op => op.target === 'SoundEmitter' && op.name === 'PlaySound').map(op => op.args[0]),
    );
    expect(actionFailed).toHaveBeenCalledTimes(
      operations.filter(op => op.kind === 'event' && op.target === 'inst' && op.name === 'actionfailed').length,
    );
  } finally {
    for (const entity of targets.values()) {
      entity.remove();
    }
    context.dispose();
  }
});

it('cooks, murders and incinerates as a beardling for an insane doer at or below the beardling sanity', async () => {
  const context = await setup();
  try {
    expect((await context.command('c_spawn("rabbit")')).ok).toBe(true);
    const rabbit = context.rabbit();
    const doer = testPlayer();
    const sanity = addComponent(doer, 'sanity', Sanity, 200);
    const { cookable, health } = rabbit.components;
    const callbacks = () => [
      typeof cookable.product === 'function' && cookable.product(rabbit, undefined, doer),
      typeof health.murdersound === 'function' && health.murdersound(rabbit, doer),
      rabbit.incineratesound?.(rabbit, doer),
    ];
    expect(rabbit.hasTag('cookable')).toBe(true);
    sanity.SetPercent(CONFIG.tuning.BEARDLING_SANITY + 0.05);
    expect(callbacks()).toEqual(['cookedsmallmeat', CONFIG.sounds.hurt, CONFIG.sounds.scream]);
    sanity.SetPercent(CONFIG.tuning.BEARDLING_SANITY);
    expect(callbacks()).toEqual(['cookedmonstermeat', CONFIG.beardSounds.hurt, CONFIG.beardSounds.scream]);
    // Cook runs OnCookedFn, then SpawnPrefabs the product in the rabbit's world.
    const play = vi.spyOn(rabbit.SoundEmitter, 'PlaySound');
    const product = cookable.Cook(undefined, doer);
    expect(play).toHaveBeenCalledWith(CONFIG.beardSounds.hurt);
    expect(product).toMatchObject({ prefab: 'cookedmonstermeat' });
    // dappereffects lowers the threshold to DAPPER_BEARDLING_SANITY.
    doer.addTag('dappereffects');
    expect(callbacks()).toEqual(['cookedsmallmeat', CONFIG.sounds.hurt, CONFIG.sounds.scream]);
  } finally {
    context.dispose();
  }
});

const carrat = CARRAT_CONFIG;
function getCarrat(context: Awaited<ReturnType<typeof setup>>, id?: string) {
  const inst = id ? context.world.prefabs.get(id) : context.world.prefabs.instances(carrat.prefab).next().value;
  if (!(inst instanceof CarratInstance)) {
    throw Error('Expected a carrat');
  }
  return inst;
}
it('restores a burrowed carrat, its colour and the same live entity across tile sleep and picking', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    await context.registry.restoreAll({
      carrat: [
        {
          id: 'saved:carrat',
          transform,
          components: {
            is_burrowed: true,
            color: 'blue',
            health: { health: 18, maxhealth: 25 },
            perishable: { time: 1900, paused: true },
          },
        },
      ],
    });
    const inst = getCarrat(context, 'saved:carrat');
    const check = () => {
      expect(inst.sg.stateName).toBe('submerged');
      expect(inst.brain).toBeUndefined();
      expect(inst._color).toBe('blue');
      expect(inst.listTags()).toEqual(
        expect.arrayContaining(['lunar_aligned', 'stunnedbybomb', 'strongstomach', 'DIG_workable']),
      );
      for (const tag of carrat.submergedRemove) {
        expect(inst.hasTag(tag)).toBe(false);
      }
      expect(inst.sprite.sprite.value.clip).toMatchObject({ name: carrat.clips.planted.name, loop: false });
      expect(inst.AnimState.json.value.overrides.get(smallHash('carrat_tail'))?.sources[0].symbol).toBe(
        smallHash('blue_carrat_tail'),
      );
      expect(inst.components.health.currenthealth).toBe(18);
    };
    check();
    await vi.waitFor(() => expect(inst.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([a]) => a)).toContainEqual(
      expect.objectContaining({
        bank: carrat.bank,
        animationArchive: carrat.animations[0],
        buildArchives: expect.arrayContaining([carrat.build, `${carrat.swapBuild}.zip`]),
      }),
    );
    for (const file of [carrat.animations[0], carrat.build, `${carrat.swapBuild}.zip`]) {
      expect(context.fetch.mock.calls.flat()).toContain('/dst/data/anim/' + file);
    }
    await context.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(inst.status.value).toBe('asleep'));
    await context.area.visit(position);
    await vi.waitFor(() => expect(inst.sprite.loaded).toBe(true));
    check();
    expect(inst.components.pickable?.Pick()).toBe(true);
    expect(inst.sg.stateName).toBe('emerge_fast');
    expect(inst.brain).toBeDefined();
    expect(inst._planted_ruffle_task).toBeUndefined();
    expect(inst.components.perishable.GetPercent()).toBe(1);
    expect(inst.listTags()).toEqual(expect.arrayContaining([...carrat.emergedAdd]));
  } finally {
    context.dispose();
  }
});
it('round-trips a spawned carrat and a held one through c_save, perishing only while held', async () => {
  const context = await setup();
  const restored = await setup();
  try {
    expect((await context.command('c_spawn("carrat"); c_give("carrat")')).ok).toBe(true);

    const carrat = getCarrat(context);
    expect(carrat.position.toArray()).toEqual(position.toArray());
    expect(carrat.sg.stateName).toBe('emerge_fast');
    carrat.components.health.DoDelta(-5);
    carrat.components.eater.OnLoad({ time_since_eat: 3.5 });
    const held = context.inventory.getEntity(inventorySlotAddress(0));
    expect(held).toBeInstanceOf(CarratInstance);
    if (!(held instanceof CarratInstance)) {
      throw new Error('Expected a held carrat from c_give');
    }
    // MakeSmallPerishableCreature: the ground carrat is paused, the held one starves.
    expect(carrat.components.perishable.timer.value.status).toBe('paused');
    expect(held.components.perishable.timer.value.status).toBe('perishing');
    held.components.perishable.SetPercent(0.75);
    held._setcolorfn(held, 'purple');
    carrat._setcolorfn(carrat, 'green');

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
    const restoredCarrat = getCarrat(restored, carrat.entityId);
    expect(restoredCarrat.position.toArray()).toEqual(position.toArray());
    expect(restoredCarrat.components.health.currenthealth).toBe(25 - 5);
    expect(restoredCarrat.sg.stateName).toBe('emerge_fast');
    expect(restoredCarrat.sprite.sprite.value.clip.name).toBe(CARRAT_CONFIG.clips.emerge_fast.name);
    const restoredHeld = restored.inventory.getEntity(inventorySlotAddress(0));
    expect(restoredHeld).toBeInstanceOf(CarratInstance);
    expect(restoredCarrat.components.eater.TimeSinceLastEating()).toBeCloseTo(3.5);
    expect(restoredCarrat._color).toBe('green');
    expect(restoredHeld).toMatchObject({ _color: 'purple' });
    expect(restoredHeld?.id).toBe(held.id);
    expect(restoredHeld?.components.perishable.GetPercent()).toBeCloseTo(0.75, 2);
    expect(restoredHeld?.components.perishable.timer.value.status).toBe('perishing');
    expect(restoredCarrat.components.perishable.timer.value.status).toBe('paused');
  } finally {
    restored.dispose();
    context.dispose();
  }
});

interface CarratRecording {
  scenario: {
    name: string;
    replay?: {
      startTick: number;
      stategraphOnly: boolean;
      random: number;
      entities: { id: string; position: [number, number, number]; tags: string[]; food?: boolean }[];
      steps: {
        advance?: number;
        event?: string;
        data?: unknown;
        random?: number;
        animationDone?: string;
        goToState?: 'fall' | 'dug_up' | 'race_start_stunned' | 'endofrace_firstplace';
        locomotor?: [string, number];
        removeTarget?: string;
      }[];
    };
  };
  replay?: {
    secondsPerTick: number;
    operations: {
      kind: string;
      name: string;
      tick: number;
      args: unknown[];
      function?: { name?: string };
      returns: unknown[];
    }[];
  };
}
const carratLua: { recordings: CarratRecording[] } = JSON.parse(
  await readFile(new URL('../../tools/profile/snapshots/carrat.json', import.meta.url), 'utf8'),
);
it.each(carratLua.recordings.filter(r => r.replay).map(r => [r.scenario.name, r] as const))(
  'replays carrat %s',
  async (name, r) => {
    const context = await setup();
    const input = r.scenario.replay!;
    const { operations, secondsPerTick: dt } = r.replay!;
    const targets = new Map<string, PrefabInstance>();
    const calls: LuaCall[] = [];
    const order: string[] = [];
    const stop = traceLuaCalls(call => {
      calls.push(call);
      order.push(call.name);
    });
    try {
      scheduler.advance(input.startTick * dt);
      for (const e of input.entities) {
        const point = new Vector3(...e.position).multiplyScalar(WORLD_SCALE).add(position);
        const entity = e.food
          ? context.world.prefabs.spawn('carrot', point)
          : new PrefabInstance(e.id, new SpriteState({ name: '', none: true }));
        if (!e.food) {
          entity.copyPosition(point);
          context.world.prefabs.track(entity);
        }
        for (const tag of e.tags) {
          entity.addTag(tag);
        }
        targets.set(e.id, entity);
      }
      expect((await context.command('c_spawn("carrat")')).ok).toBe(true);
      const inst = getCarrat(context);
      if (input.stategraphOnly) {
        inst.SetBrain(undefined);
      }
      const random = vi.spyOn(inst, 'random').mockReturnValue(input.random);
      const states = [inst.sg.stateName];
      const transition = inst.sg.goToState.bind(inst.sg);
      vi.spyOn(inst.sg, 'goToState').mockImplementation((state, data) => {
        order.push('state/' + state);
        transition(state, data);
      });
      // ActionHandler enters its destination directly, bypassing goToState.
      const start = inst.sg.startAction.bind(inst.sg);
      vi.spyOn(inst.sg, 'startAction').mockImplementation(action => {
        const index = order.length;
        const entered = start(action);
        if (entered) {
          order.splice(index, 0, 'state/' + inst.sg.stateName);
        }
        return entered;
      });
      const visits: string[] = [];
      const flee = inst.brain?.bt?.root.children?.find(node => node.name === 'RunAway');
      if (name === 'flee' && flee) {
        const visit = flee.Visit.bind(flee);
        vi.spyOn(flee, 'Visit').mockImplementation(() => {
          visit();
          visits.push(flee.status + '/' + flee.DBString().endsWith('from: hunter'));
        });
      }
      let submergedAt = 0;
      inst.sg.onNewState(({ name }) => {
        states.push(name);
        if (name === 'submerge') {
          submergedAt = scheduler.now - input.startTick * dt;
        }
      });
      const animations: unknown[][] = [['PlayAnimation', inst.sprite.sprite.value.clip.name, false]];
      // The Lua engine delivers completion explicitly. Pause only the clip clock, leaving all SG timers on the scheduler.
      let done = false,
        tick = 0;
      inst.animstate.pause();
      vi.spyOn(inst.animstate, 'AnimDone').mockImplementation(() => done);
      const play = inst.animstate.PlayAnimation.bind(inst.animstate);
      vi.spyOn(inst.animstate, 'PlayAnimation').mockImplementation((clip, loop = false) => {
        done = false;
        animations.push(['PlayAnimation', clip, loop]);
        order.push(clip);
        play(clip, loop);
        inst.animstate.pause();
      });
      const push = inst.animstate.PushAnimation.bind(inst.animstate);
      vi.spyOn(inst.animstate, 'PushAnimation').mockImplementation((clip, loop = false) => {
        animations.push(['PushAnimation', clip, loop]);
        order.push(clip);
        push(clip, loop);
      });
      const sound = vi.spyOn(inst.SoundEmitter, 'PlaySound').mockImplementation(() => undefined);
      const intent = vi.spyOn(inst.components.locomotor, 'PushAction');
      const perform = inst.PerformBufferedAction.bind(inst),
        commitTicks: number[] = [];
      const commit = vi.spyOn(inst, 'PerformBufferedAction').mockImplementation(() => {
        commitTicks.push(tick);
        return perform();
      });
      if (name === 'freeze') {
        vi.spyOn(inst.components.freezable, 'IsFrozen').mockReturnValue(true);
      }
      for (const step of input.steps) {
        if (step.advance) {
          for (let i = 0; i < step.advance; i++) {
            tick++;
            // The fixture advances the clock: by the delta to the recorded tick, free of float drift.
            context.world.update((input.startTick + tick) * dt - scheduler.now);
          }
        } else if (step.event) {
          inst.PushEvent(step.event, step.data);
        } else if (step.animationDone) {
          done = true;
          inst.PushEvent(step.animationDone);
        } else if (step.goToState) {
          inst.sg.goToState(step.goToState);
        } else if (step.random !== undefined) {
          random.mockReturnValue(step.random);
        } else if (step.removeTarget) {
          targets.get(step.removeTarget)?.remove();
        } else if (step.locomotor) {
          if (step.locomotor[0] === 'WalkInDirection') {
            inst.components.locomotor.WalkInDirection(step.locomotor[1]);
          } else {
            inst.components.locomotor.Stop();
          }
        }
      }
      const transitions = operations.filter(o => o.kind === 'transition');
      const expectedStates = transitions.map(o => o.name);
      if (name === 'burrow-timeout') {
        // SGManager polls after a 45-frame timeout on tick 46. The TS timer fires exactly at 45.
        // Both test the strict emerged-time limit only when idle expires.
        expect(states).toEqual(['emerge_fast', ...Array(80).fill('idle'), 'submerge', 'submerged']);
        expect(expectedStates).toEqual(['emerge_fast', ...Array(79).fill('idle'), 'submerge', 'submerged']);
        for (const seconds of [submergedAt, transitions.at(-2)!.tick * dt]) {
          expect(seconds).toBeGreaterThan(carrat.tuning.EMERGED_TIME_LIMIT);
          expect(seconds).toBeLessThan(carrat.tuning.EMERGED_TIME_LIMIT + 2);
        }
      } else {
        expect(states).toEqual(expectedStates);
      }
      expect(animations).toEqual(
        operations
          .filter(o => ['PlayAnimation', 'PushAnimation'].includes(o.name))
          .map(o => [o.name, o.args[0], o.args[1] === true]),
      );
      expect(sound.mock.calls.map(([path]) => path)).toEqual(
        operations.filter(o => o.name === 'PlaySound').map(o => o.args[0]),
      );
      expect(intent.mock.calls.map(([act]) => [act?.action, act?.target === targets.get('bait')])).toEqual(
        operations
          .filter(o => o.kind === 'actionIntent')
          .map(o => [o.name.slice(8), (o.args[0] as { target: string }).target === 'bait']),
      );
      expect(commit.mock.results.map(o => o.value === true)).toEqual(
        operations.filter(o => o.kind === 'actionResult').map(o => o.args[0]),
      );
      for (const [i, op] of operations.filter(o => o.kind === 'actionCommit').entries()) {
        expect(Math.abs(commitTicks[i] - op.tick)).toBeLessThanOrEqual(1);
      }
      if (name === 'flee') {
        const results = operations
          .filter(o => o.kind === 'visit' && o.name === 'RunAway')
          .map(o => {
            const { after, target } = o.args[0] as { after: string; target?: string };
            return after + '/' + (target === 'hunter');
          });
        // The two brain clocks poll at different rates. Compare changes in result and target.
        const changes = (list: string[]) => list.filter((v, i) => v !== list[i - 1]);
        expect(changes(visits)).toEqual(changes(results));
      }
      const names = ['beefalotest', 'go_to_submerged', 'edible', 'get_loco_anim'];
      if (name !== 'burrow-timeout') {
        names.push('GoToPostRaceState');
      }
      const sequence = operations.flatMap(o => {
        if (o.kind === 'transition') {
          return ['state/' + o.name];
        }
        if (['PlayAnimation', 'PushAnimation'].includes(o.name)) {
          return [String(o.args[0])];
        }
        if (o.kind === 'functionCall' && names.includes(o.function?.name ?? '')) {
          return [o.function!.name!];
        }
        return [];
      });
      const selected = (v: string) => sequence.includes(v) && (name !== 'burrow-timeout' || v !== 'state/idle');
      // Spawn has already entered emerge_fast and played its initial clip before the spies attach.
      expect(order.filter(selected)).toEqual(sequence.slice(2).filter(selected));
      const expected = operations.filter(o => o.kind === 'functionCall' && names.includes(o.function?.name ?? ''));
      const encode = (x: unknown) =>
        x === inst
          ? { entity: 1, kind: 'reference', target: 'inst' }
          : x === undefined
            ? { kind: 'nil' }
            : x === targets.get('bait')
              ? { id: 'bait', kind: 'entity' }
              : x instanceof BufferedAction
                ? { class: 'BufferedAction', kind: 'object' }
                : x;
      expect(calls.filter(c => names.includes(c.name)).map(c => [c.name, c.args.map(encode), c.returns])).toEqual(
        expected.map(o => [o.function?.name, o.args, o.returns[0]]),
      );
      // A priority poll can repeat while a child runs. Compare the first decision at each gate.
      for (const fn of ['ShouldAvoidElectricFence', 'is_racecompetitor', 'returntobeefalo', 'eat_food_action']) {
        const expectedCall = operations.find(o => o.kind === 'functionCall' && o.function?.name === fn);
        if (expectedCall) {
          const actual = calls.find(c => c.name === fn);
          expect(actual?.args.map(encode), fn).toEqual(expectedCall.args);
          expect(
            actual?.returns === undefined && !expectedCall.returns.length ? [] : [encode(actual?.returns)],
            fn,
          ).toEqual(expectedCall.returns);
        }
      }
      if (intent.mock.calls.length) {
        const first = calls.find(c => c.name === 'eat_food_action')!;
        expect(first.args).toEqual([inst]);
        expect(encode(first.returns)).toEqual(operations.find(o => o.function?.name === 'eat_food_action')?.returns[0]);
        expect(order.indexOf('eat_food_action')).toBeLessThan(order.indexOf('edible'));
        expect(order.indexOf('edible')).toBeLessThan(order.indexOf(carrat.clips.eat_pre.name));
      }
    } finally {
      stop();
      for (const entity of targets.values()) {
        entity.remove();
      }
      context.dispose();
    }
  },
);
