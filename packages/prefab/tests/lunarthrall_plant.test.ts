import { readFile } from 'node:fs/promises';
import { prefabDisplay, PrefabDisplayGroup, SpriteResources, SpriteState } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { testInventoryStore } from '../../../tests/fixtures/testInventory';
import { createTestArea } from '../../../tests/fixtures/tileMapFixture';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { WORLD_SCALE } from '../../animation/src/units';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat } from '../../componets/src/combat';
import { Health } from '../../componets/src/health';
import { COLLISION } from '../../componets/src/physicsState';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { StateGraphInstance } from '../../stategraphs/src/stategraph';
import { addComponent } from '../src/components';
import { LUNARTHRALL_PLANT_CONFIG as CONFIG } from '../src/generated/lunarthrall_plant.schema';
import { grassPrefabs } from '../src/grass';
import {
  LUNARTHRALL_PLANT_ART,
  LUNARTHRALL_PLANT_BACK_ART,
  LUNARTHRALL_PLANT_BACK_ID,
  LUNARTHRALL_PLANT_ID as ID,
  lunarThrallPlantPrefabs,
  LunarThrallPlantInstance,
  vine_addcoldness,
  type LunarThrallTarget,
} from '../src/lunarthrall_plant';
import type { LunarThrallVineEndInstance } from '../src/lunarthrall_plant_vine';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import { SoundEmitter } from '../src/soundEmitter';
import { Update } from '../src/update';
import { worldMap } from '../../../tests/fixtures/worldMap';
import { TheWorld } from '../src/TheWorld';

type Graph = { enterState(name: string, params: unknown): void };

const position = new Vector3(3, 0, -6);
const far = new Vector3(250, 0, 250);

async function setup() {
  vi.stubGlobal('window', new EventTarget());
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  const unbindGrid = BindTileMapSize(1000);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const displays = new PrefabDisplayGroup(new Scene());
  const world = bindTestWorld(area.query);
  const isVisualGroundAtPoint = vi.fn(() => true);
  worldMap({ IsVisualGroundAtPoint: isVisualGroundAtPoint });
  const spawnPrefab = vi.fn<(prefab: string, at: Vector3) => PrefabInstance | undefined>(() => undefined);
  const infested = vi.fn();
  TheWorld.ListenForEvent('lunarthrallplant_infested', target => infested('lunarthrallplant_infested', target));
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics: new PhysicsWorld(),
  });
  prefabs.register(
    lunarThrallPlantPrefabs({
      getWatchWorldContent: world.getWatchWorldContent,
      fx: { spawn: vi.fn(), attach: vi.fn(), shatter: vi.fn() } as never,
      fire: { spawn: vi.fn() } as never,
      spawnGroundItem: vi.fn(),
      spawnPrefab,
    }),
  );
  // The plants to infest.
  prefabs.register(
    grassPrefabs({
      getWatchWorldContent: world.getWatchWorldContent,
      fire: { spawn: vi.fn() } as never,
      spawnGroundItem: vi.fn(),
    }),
  );
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.lunarThrallPlants);
  registry.registerPrefabs(PREFAB_DEFINITIONS.grasses);
  return {
    area,
    fetch,
    prefabs,
    registry,
    spawnPrefab,
    isVisualGroundAtPoint,
    infested,
    plant(id?: string) {
      const inst = id ? prefabs.get(id) : prefabs.instances(ID).next().value;
      if (!(inst instanceof LunarThrallPlantInstance)) {
        throw new Error('Expected a lunarthrall_plant in the shared manager');
      }
      return inst;
    },
    grass(id: string, clip: string, scale = 1): LunarThrallTarget {
      const inst = prefabs.spawn('grass', position);
      inst.entityId = id;
      inst.setScale(scale, scale, scale);
      inst.AnimState.PlayAnimation(clip, true);
      return inst;
    },
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      world.unbind();
      area.dispose();
      unbindGrid();
    },
  };
}
type Context = Awaited<ReturnType<typeof setup>>;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const clipOf = (inst: PrefabInstance) => inst.sprite.sprite.value.clip;

it('loads a saved plant with its back and flame, which sleep and wake with it in the same clips and tint', async () => {
  const context = await setup();
  const archives = vi.spyOn(SpriteResources.prototype, 'archive');
  try {
    const saved: EntitySaveRecord = {
      id: 'saved:plant',
      transform: { position: [3, 0, -6], rotationY: 0 },
      components: {
        health: { health: 640, maxhealth: 1000 },
        timer: { timers: { targetswitched: { timeleft: 12, initial_time: 20, paused: false } } },
        freezable: { extraresist: 1.5 },
      },
    };
    await context.registry.restoreAll({ [ID]: [saved] });
    const plant = context.plant('saved:plant');
    const { back, flame } = plant;
    expect(plant.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(plant.sg.stateName).toBe('idle');
    expect(clipOf(plant)).toMatchObject({ name: CONFIG.clips.idle_med.name, loop: false });
    // backfn plays idle_med looping, until the graph's next idle.
    expect(clipOf(back!)).toMatchObject({ name: CONFIG.back.clips.idle_med.name, loop: true });
    expect(clipOf(flame!)).toMatchObject({ name: CONFIG.flame.clip, loop: true });
    expect(plant.components.health.currenthealth).toBe(640);
    expect(plant.components.timer.GetTimeLeft('targetswitched')).toBeCloseTo(12);
    expect(plant.components.freezable.OnSave()).toEqual({ extraresist: 1.5 });
    expect(plant.physics.json.value!.mask).toBe(
      COLLISION.ITEMS | COLLISION.CHARACTERS | COLLISION.GIANTS | COLLISION.GROUND,
    );
    expect(plant.getPhysicsRadius(0)).toBeCloseTo(CONFIG.physics.radiusOverride * WORLD_SCALE);
    // spawnback: one random tint and mirroring for both.
    const { min, variance } = CONFIG.tint;
    const tint = plant.tintcolor!;
    expect(tint).toBeGreaterThanOrEqual(min);
    expect(tint).toBeLessThanOrEqual(min + variance);
    const looks = () => [plant, back!].map(inst => inst.sprite.sprite.value).map(s => [s.colour, s.animScale]);
    const look = [[tint, tint, tint], plant.sprite.sprite.value.animScale];
    expect(looks()).toEqual([look, look]);
    expect(plant.sprite.sprite.value.depthOffset).toBe(true);
    expect(flame!.sprite.sprite.value).toMatchObject({ opacity: 0.6, lightOverride: 0.1 });
    for (const part of [plant, back!, flame!]) {
      await prefabDisplay(part.transform.model)!.artLoaded();
    }
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining(LUNARTHRALL_PLANT_ART),
        expect.objectContaining(LUNARTHRALL_PLANT_BACK_ART),
      ]),
    );
    for (const archive of [CONFIG.archive, CONFIG.back.archive, 'frozen.zip']) {
      expect(context.fetch.mock.calls.flat()).toContain(`/dst/data/anim/${archive}`);
    }

    plant.sg.goToState('tired_pre');
    const parts = [plant, back!, flame!];
    await context.area.visit(far);
    await vi.waitFor(() => expect(parts.map(inst => inst.status.value)).toEqual(['asleep', 'asleep', 'asleep']));
    await context.area.visit(position);
    await vi.waitFor(() => expect(parts.map(inst => inst.status.value)).toEqual(['active', 'active', 'active']));
    expect(clipOf(plant)).toMatchObject({ name: CONFIG.clips.tired_pre_med.name, loop: false });
    expect(clipOf(back!)).toMatchObject({ name: CONFIG.back.clips.tired_pre_med.name, loop: false });
    expect(looks()).toEqual([look, look]);
    plant.remove();
    expect(parts.map(inst => inst.isRemoved)).toEqual([true, true, true]);
  } finally {
    context.dispose();
  }
});

it('spawns with c_spawn, refuses c_give, and infests its grass again after c_save and a reload', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  let entities: Record<string, readonly EntitySaveRecord[]> = {};
  let id = '';
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, p => context.registry.spawn(p))).ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const plant = context.plant();
    id = plant.entityId!;
    const grass = context.prefabs.spawn('grass', position) as LunarThrallTarget;
    grass.components.pickable!.MakeEmpty();
    plant.infest(grass);
    expect(plant.targetsize).toBe('short');
    expect(grass.components.pickable!.caninteractwith).toBe(false);
    plant.components.health.DoDelta(-250);
    plant.components.timer.StartTimer('targetswitched', CONFIG.combat.targetSwitchTime);
    const template = JSON.parse(
      await readFile(new URL('../../../public/saves/initial-world.json', import.meta.url), 'utf8'),
    );
    const command = await executeDebugCommand('c_save()', inventory, undefined, () => {
      const json = serializeSave(
        template,
        {
          entities: context.registry.exportRecords(),
          inventory: inventory.exportSaved(),
          playerTransform: { position: [3, 0, -6], rotationY: 0 },
          elapsedSeconds: scheduler.now,
        },
        SAVE_CATALOG,
      );
      entities = deserializeSave(json, SAVE_CATALOG).world.entities;
    });
    expect(command).toEqual(expect.objectContaining({ ok: true }));
    expect(entities[ID]).toHaveLength(1);
    expect(entities[ID][0].components).toMatchObject({
      entitytracker: { entities: [{ name: 'targetplant', GUID: entities.grass[0].id }] },
    });
  } finally {
    context.dispose();
    inventory.dispose();
  }

  const restored = await setup();
  try {
    await restored.registry.restoreAll({ [ID]: entities[ID], grass: entities.grass });
    const plant = restored.plant(id);
    expect(plant.position.toArray()).toEqual(position.toArray());
    expect(plant.components.health.currenthealth).toBe(750);
    expect(plant.components.timer.GetTimeLeft('targetswitched')).toBeCloseTo(CONFIG.combat.targetSwitchTime);
    // OnLoadPostPass: entitytracker found the grass among the entities of the load.
    const grass = restored.prefabs.get(entities.grass[0].id) as LunarThrallTarget;
    expect(grass.lunarthrall_plant).toBe(plant);
    expect(grass.hasTag('NOCLICK')).toBe(true);
    expect(grass.components.pickable!.caninteractwith).toBe(false);
    expect(clipOf(plant).name).toBe(CONFIG.clips.idle_short.name);
    expect(clipOf(plant.back!).name).toBe(CONFIG.back.clips.idle_short.name);
    expect(restored.infested).toHaveBeenCalledWith('lunarthrallplant_infested', grass);
    plant.remove();
    expect(grass.hasTag('NOCLICK')).toBe(false);
    expect(grass.components.pickable!.caninteractwith).toBe(true);
  } finally {
    restored.dispose();
  }
});

type Triple = [number, number, number];
interface ReplayStep {
  advance?: number;
  event?: string;
  data?: Record<string, unknown>;
  dataTargets?: string[];
  animationDone?: string;
  targetCall?: [string, 'health', 'Kill'];
  instanceCall?: 'infest' | 'playSpawnAnimation' | 'OnLoadPostPass' | 'vineremoved';
  args?: string[];
  componentCall?: [string, string, ...string[]];
  instanceField?: ['no_targeting', boolean];
  ocean?: boolean;
  run?: string[];
}
interface Operation {
  kind: string;
  entity?: number;
  target?: string;
  name: string;
  tick: number;
  args: unknown[];
}
interface ReplayEntity {
  id: string;
  position: Triple;
  tags?: string[];
  health?: { dead: boolean };
  combatant?: boolean;
  electric?: boolean;
  thrallTarget?: string;
  vine?: { stateTags: string[] };
  plant?: { height: number; pickable?: boolean; growable?: boolean };
}
interface Recording {
  scenario: {
    name: string;
    replay?: { startTick: number; burning?: boolean; entities: ReplayEntity[]; steps: ReplayStep[] };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const lua: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/lunarthrall_plant.json', import.meta.url), 'utf8'),
);

/** What the plant, its back and the entities around it do, one line an operation, and the tick it does it on. */
type Trace = [string, number][];

const degrees = (value: number) => ((Math.round(value) % 360) + 360) % 360;
const near = (value: number) => (Math.round(value * 1000) / 1000 || 0).toFixed(3);

/** The snapshot's operations in the terms replay() traces. */
function recordedTrace(operations: Operation[]): Trace {
  return operations.flatMap((o): Trace => {
    const line = (...parts: unknown[]): Trace => [[parts.join(' '), o.tick]];
    if (o.kind === 'transition') {
      return line('state', o.name);
    }
    if (o.kind === 'event' && o.name === 'knockback') {
      return line('knockback', o.args[0]);
    }
    if (o.kind === 'return' && o.name === 'SetKeepTargetFunction') {
      return line('keep', o.args[0]);
    }
    if (o.kind === 'write' && (o.name === 'targetsize' || o.name === 'vinelimit')) {
      return line(o.name, o.args[0]);
    }
    if (o.kind !== 'call') {
      return [];
    }
    const part = o.entity === 3 ? 'back' : 'front';
    switch (`${o.target}.${o.name}`) {
      case 'AnimState.PlayAnimation':
        return line(part, 'PlayAnimation', o.args[0], o.args[1] === true);
      case 'AnimState.SetFrame':
        return line('SetFrame');
      case 'AnimState.OverrideSymbol':
      case 'AnimState.ClearOverrideSymbol':
        return line(part, o.name, ...o.args);
      case 'AnimState.SetMultColour':
        return line(part, o.name, ...o.args);
      case 'SoundEmitter.PlaySound':
      case 'SoundEmitter.KillSound':
        return line(o.name, ...o.args);
      case 'inst.AddTag':
      case 'inst.RemoveTag':
        return o.args[0] === 'retaliates' ? line(o.name, o.args[0]) : [];
      case 'inst.Remove':
        return line('Remove');
      case 'TheWorld.PushEvent':
        return line('world', o.args[0]);
      case 'components.lootdropper.DropLoot':
        return line('DropLoot');
      case 'components.combat.SetTarget':
      case 'components.combat.DoAttack':
      case 'components.timer.StartTimer':
        return line(o.name, ...o.args);
      case 'components.burnable.Ignite':
      case 'components.freezable.Unfreeze':
        return line(o.name);
      default:
        break;
    }
    const [root, id, ...owner] = (o.target ?? '').split('.');
    if (root !== 'target') {
      return [];
    }
    switch (o.name) {
      case 'SetPosition':
        return line(id, o.name, ...(o.args as number[]).map(near));
      case 'SetRotation':
        return line(id, o.name, degrees(o.args[0] as number));
      case 'SetMultColour':
      case 'SetRedirectFn':
        return line(id, o.name);
      case 'PushEventImmediate':
        return line(id, o.name, o.args[0]);
      case 'CancelFlash':
        return []; // electrocute_fx is not ported.
      default:
        return line(id, ...owner, o.name, ...o.args);
    }
  });
}

/** Drives the TS plant with a scenario's steps. */
async function replay(context: Context, { scenario, replay: recorded }: Recording) {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const at = (p: Triple) => new Vector3(...p).multiplyScalar(WORLD_SCALE).add(position);
  const trace: Trace = [];
  let tick = 0;
  let done = false;
  const line = (...parts: unknown[]) => trace.push([parts.join(' '), tick]);
  const targets = new Map<string, PrefabInstance>();
  const idOf = (x: unknown) => [...targets].find(([, entity]) => entity === x)?.[0];
  const waiting: LunarThrallVineEndInstance[] = [];

  scheduler.advance(input.startTick * dt);
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const playing = new Set<string>();
  vi.spyOn(SoundEmitter.prototype, 'PlayingSound').mockImplementation(name => playing.has(name));
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(((path: string, name?: string) => {
    if (name !== undefined) {
      playing.add(name);
    }
    line('PlaySound', ...[path, name].filter(Boolean));
  }) as never);
  vi.spyOn(SoundEmitter.prototype, 'KillSound').mockImplementation(name => {
    playing.delete(name);
    line('KillSound', name);
  });
  // The Lua engine delivers clip completion explicitly: pause only the clip clock.
  const play = AnimPlayback.prototype.PlayAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    done = false;
    play.call(this, clip, loop);
    this.pause();
  });
  vi.spyOn(AnimPlayback.prototype, 'AnimDone').mockImplementation(() => done);

  /** What replay-world.lua's `thrall` puts in the vine's place. */
  const makeVine = (id: string, stateTags: string[]) => {
    const tags = new Set(stateTags);
    let dead = false;
    const vine = new PrefabInstance(
      CONFIG.vine.prefab,
      new SpriteState({ name: '', none: true }),
    ) as LunarThrallVineEndInstance;
    vi.spyOn(vine.AnimState, 'SetMultColour').mockImplementation(() => line(id, 'SetMultColour'));
    vi.spyOn(vine, 'setRotation').mockImplementation(rot => line(id, 'SetRotation', degrees(rot)));
    vine.ChooseAction = () => line(id, 'ChooseAction');
    vine.sg = {
      statemem: {},
      hasStateTag: (tag: string) => tags.has(tag),
      removeStateTag: (tag: string) => line(id, 'sg', 'RemoveStateTag', tag),
      goToState: (name: string) => line(id, 'sg', 'GoToState', name),
    } as never;
    vi.spyOn(vine, 'PushEventImmediate').mockImplementation(((name: string) => {
      line(id, 'PushEventImmediate', name);
      if (name === 'electrocute') {
        tags.add('electrocute');
      }
    }) as never);
    const plant = () => vine.parentplant!;
    vine.components.freezable = { SetRedirectFn: () => line(id, 'SetRedirectFn') } as never;
    vine.components.health = {
      IsDead: () => dead,
      Kill: () => {
        line(id, 'health', 'Kill');
        dead = true;
        plant().vinekilled(vine);
      },
    } as never;
    return vine;
  };

  const make = (entity: ReplayEntity): PrefabInstance => {
    const { id } = entity;
    if (entity.vine) {
      const vine = makeVine(id, entity.vine.stateTags);
      waiting.push(vine);
      return vine;
    }
    if (entity.plant) {
      // The heights of the frames of grass.zip: picked .88, idle 2.62, and idle at twice the size 5.24.
      const { height, pickable, growable } = entity.plant;
      const bush = context.grass(id, height < 2 ? 'picked' : 'idle', height < 4 ? 1 : 2);
      for (const [method, name] of [
        ['addTag', 'AddTag'],
        ['removeTag', 'RemoveTag'],
      ] as const) {
        // The real pickable's own tags are its test's.
        vi.spyOn(bush, method).mockImplementation(tag => {
          if (tag === 'NOCLICK') {
            line(id, name, tag);
          }
        });
      }
      if (pickable) {
        bush.components.pickable = { caninteractwith: true } as never;
      }
      if (growable) {
        bush.components.growable = {
          Pause: (reason: string) => line(id, 'growable', 'Pause', reason),
          Resume: (reason: string) => line(id, 'growable', 'Resume', reason),
        } as never;
      }
      return bush;
    }
    const inst = new PrefabInstance(id, new SpriteState({ name: '', none: true }));
    inst.entityId = id;
    if (entity.health) {
      const health = addComponent(inst, 'health', Health);
      health.SetMaxHealth(1000);
      if (entity.health.dead) {
        health.SetCurrentHealth(0);
      }
    }
    if (entity.combatant || entity.thrallTarget) {
      addComponent(inst, 'combat', Combat);
    }
    if (entity.thrallTarget) {
      inst.components.combat!.SetTarget(targets.get(entity.thrallTarget));
    }
    if (entity.electric) {
      (inst.components as { electricattacks?: object }).electricattacks = {};
    }
    inst.ListenForEvent('knockback', () => line('knockback', id));
    return inst;
  };
  for (const entity of input.entities) {
    const inst = make(entity);
    targets.set(entity.id, inst);
    if (!entity.vine) {
      inst.copyPosition(at(entity.position));
      if (!entity.plant) {
        context.prefabs.track(inst);
      }
      entity.tags?.forEach(tag => entity.plant || inst.addTag(tag));
    }
  }
  context.spawnPrefab.mockImplementation((prefab, pos) => {
    expect(prefab).toBe(CONFIG.vine.prefab);
    const vine = waiting.shift()!;
    const { x, z } = pos.clone().sub(position).divideScalar(WORLD_SCALE);
    const id = idOf(vine);
    line(id, 'SetPosition', near(x), near(0), near(z));
    return vine;
  });
  context.infested.mockImplementation(name => line('world', name));

  const enterState = (StateGraphInstance.prototype as unknown as Graph).enterState;
  vi.spyOn(StateGraphInstance.prototype as unknown as Graph, 'enterState').mockImplementation(function (
    this: Graph,
    name,
    params,
  ) {
    line('state', name);
    enterState.call(this, name, params);
  });
  const inst = context.prefabs.spawn(ID, position) as LunarThrallPlantInstance;
  // The recording starts at SetStateGraph and plays idle on the back too, which spawnback makes after it: the clip
  // the back is made with.
  trace.splice(0, trace.length, ['state idle', 0], ['front PlayAnimation idle_med false', 0]);
  trace.push(['back PlayAnimation idle_med false', 0]);

  for (const [part, { AnimState }] of [
    ['front', inst],
    ['back', inst.back!],
  ] as const) {
    const PlayAnimation = AnimState.PlayAnimation.bind(AnimState);
    vi.spyOn(AnimState, 'PlayAnimation').mockImplementation((clip, loop) => {
      line(part, 'PlayAnimation', clip, loop === true);
      PlayAnimation(clip, loop);
    });
    vi.spyOn(AnimState, 'OverrideSymbol').mockImplementation(
      (...args) => line(part, 'OverrideSymbol', ...args) as never,
    );
    vi.spyOn(AnimState, 'ClearOverrideSymbol').mockImplementation(
      symbol => line(part, 'ClearOverrideSymbol', symbol) as never,
    );
    vi.spyOn(AnimState, 'SetMultColour').mockImplementation((...args) => {
      line(part, 'SetMultColour', ...args);
    });
  }
  const SetFrame = inst.AnimState.SetFrame.bind(inst.AnimState);
  vi.spyOn(inst.AnimState, 'SetFrame').mockImplementation(frame => {
    line('SetFrame');
    SetFrame(frame);
  });
  for (const [method, name] of [
    ['addTag', 'AddTag'],
    ['removeTag', 'RemoveTag'],
  ] as const) {
    const call = inst[method].bind(inst);
    vi.spyOn(inst, method).mockImplementation(tag => {
      if (tag === 'retaliates') {
        line(name, tag);
      }
      call(tag);
    });
  }
  // The recording ends at inst:Remove(), which its engine only notes.
  const removed = vi.spyOn(inst, 'remove').mockImplementation(() => line('Remove'));
  const { combat, timer, lootdropper, burnable, freezable, entitytracker } = inst.components;
  vi.spyOn(lootdropper, 'DropLoot').mockImplementation(() => line('DropLoot') as never);
  const SetTarget = combat.SetTarget.bind(combat);
  vi.spyOn(combat, 'SetTarget').mockImplementation(target => {
    line('SetTarget', idOf(target));
    SetTarget(target);
  });
  const DoAttack = combat.DoAttack.bind(combat);
  vi.spyOn(combat, 'DoAttack').mockImplementation((target, ...rest) => {
    line('DoAttack', idOf(target));
    return DoAttack(target, ...rest);
  });
  const StartTimer = timer.StartTimer.bind(timer);
  vi.spyOn(timer, 'StartTimer').mockImplementation((name, seconds) => {
    line('StartTimer', name, seconds);
    return StartTimer(name, seconds);
  });
  vi.spyOn(burnable, 'Ignite').mockImplementation((() => line('Ignite')) as never);
  let limit = inst.vinelimit;
  let size = inst.targetsize;
  // Fields the Lua writes, seen where the TS writes them.
  Object.setPrototypeOf(
    inst,
    Object.create(Object.getPrototypeOf(inst) as object, {
      vinelimit: { get: () => limit, set: (v: number) => (line('vinelimit', v), (limit = v)) },
      targetsize: { get: () => size, set: (v: typeof size) => (line('targetsize', v), (size = v)) },
    }) as object,
  );
  delete (inst as Partial<LunarThrallPlantInstance>).vinelimit;
  delete (inst as Partial<LunarThrallPlantInstance>).targetsize;

  // freezable.lua changes its state before it pushes each event, and Unfreeze pushes "unfreeze" when there is ice.
  const ice = { frozen: false, thawing: false };
  vi.spyOn(freezable, 'IsFrozen').mockImplementation(() => ice.frozen);
  vi.spyOn(freezable, 'IsThawing').mockImplementation(() => ice.thawing);
  vi.spyOn(freezable, 'Unfreeze').mockImplementation(() => {
    line('Unfreeze');
    if (ice.frozen) {
      ice.frozen = ice.thawing = false;
      inst.PushEvent('unfreeze');
    }
  });
  if (input.burning) {
    vi.spyOn(burnable, 'IsBurning').mockReturnValue(true);
  }

  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        Update(dt);
      }
    } else if (step.event) {
      if (['freeze', 'onthaw', 'unfreeze'].includes(step.event)) {
        ice.frozen = step.event !== 'unfreeze';
        ice.thawing = step.event === 'onthaw';
      }
      const data = { ...step.data };
      for (const key of step.dataTargets ?? []) {
        data[key] = targets.get(data[key] as string);
      }
      inst.PushEvent(step.event as never, data as never);
    } else if (step.animationDone) {
      done = true;
      inst.PushEvent(step.animationDone as never, undefined as never);
    } else if (step.targetCall) {
      targets.get(step.targetCall[0])!.components.health!.Kill();
    } else if (step.instanceCall === 'infest') {
      inst.infest(targets.get(step.args![0]));
    } else if (step.instanceCall === 'vineremoved') {
      inst.vineremoved(targets.get(step.args![0]) as LunarThrallVineEndInstance);
    } else if (step.instanceCall === 'playSpawnAnimation') {
      inst.playSpawnAnimation();
    } else if (step.instanceCall === 'OnLoadPostPass') {
      inst.OnLoadPostPass!(inst, () => undefined, {});
    } else if (step.componentCall?.[1] === 'TrackEntity') {
      entitytracker.TrackEntity(step.componentCall[2], targets.get(step.componentCall[3])!);
    } else if (step.componentCall?.[1] === 'StopTimer') {
      timer.StopTimer(step.componentCall[2]);
    } else if (step.instanceField) {
      inst.no_targeting = step.instanceField[1];
    } else if (step.ocean) {
      context.isVisualGroundAtPoint.mockReturnValue(false);
    } else if (step.run?.[1] === 'SetKeepTargetFunction') {
      line('keep', combat.keeptargetfn!(inst, targets.get(step.run[3].slice('target:'.length))!));
    } else {
      throw new Error(`Unknown step ${JSON.stringify(step)}`);
    }
  }
  removed.mockRestore();
  return trace;
}

it.each(lua.recordings.filter(r => r.replay).map(r => [r.scenario.name, r] as const))(
  'replays %s as the Lua recording does',
  async (_name, recording) => {
    const context = await setup();
    try {
      const trace = await replay(context, recording);
      const expected = recordedTrace(recording.replay!.operations);
      expect(trace.map(([value]) => value)).toEqual(expected.map(([value]) => value));
      // stategraph.ts compares frame times with an epsilon where Lua sums float dt, so a tick may differ by one, or two
      // after a state that came a tick earlier.
      trace.forEach(([value, tick], i) =>
        expect(Math.abs(tick - expected[i][1]), `${value} at ${tick}, Lua ${expected[i][1]}`).toBeLessThanOrEqual(2),
      );
    } finally {
      context.dispose();
    }
  },
);

it('strikes with planar damage, resists what is not, takes the coldness of its vines and leaves when it has died', async () => {
  const context = await setup();
  try {
    const plant = context.prefabs.spawn(ID, position) as LunarThrallPlantInstance;
    const player = new PrefabInstance('player', new SpriteState({ name: '', none: true }));
    for (const tag of ['_combat', '_health', 'character', 'player']) {
      player.addTag(tag);
    }
    addComponent(player, 'health', Health).SetMaxHealth(500);
    addComponent(player, 'combat', Combat);
    player.setPosition(position.x + WORLD_SCALE, 0, position.z);
    context.prefabs.track(player);
    plant.components.combat.ignorehitrange = true;
    plant.components.combat.DoAttack(player);
    expect(player.components.health!.currenthealth).toBe(500 - CONFIG.combat.damage - CONFIG.planarDamage);
    expect(plant.back!.prefab).toBe(LUNARTHRALL_PLANT_BACK_ID);
    // planarentity.lua AbsorbDamage: what is not planar is compressed, (sqrt(damage * 4 + 64) - 8) * 4.
    plant.components.combat.GetAttacked(player, 100);
    expect(1000 - plant.components.health.currenthealth).toBeCloseTo((Math.sqrt(100 * 4 + 64) - 8) * 4);
    // vine_addcoldness, then freezable's colour on the plant and, through colouradder, on its back.
    const added = [plant, plant.back!].map(({ AnimState }) => vi.spyOn(AnimState, 'SetAddColour'));
    const vine = { parentplant: plant } as LunarThrallVineEndInstance;
    expect(vine_addcoldness(vine, 2)).toBe(true);
    expect(plant.components.freezable.coldness.value).toBe(2);
    expect(added[0].mock.lastCall![2]).toBeGreaterThan(0);
    expect(added[1].mock.lastCall).toEqual(added[0].mock.lastCall);

    // A real death: the graph's death clip ends and removes the plant, before health.lua's fade has erased it.
    plant.components.health.Kill();
    expect(plant.persists).toBe(false);
    for (let tick = 0; tick < 90 && !plant.isRemoved; tick++) {
      scheduler.advance(1 / 30);
      Update(1 / 30);
    }
    expect(clipOf(plant).name).toBe(CONFIG.clips.death_med.name);
    expect(plant.isRemoved).toBe(true);
  } finally {
    context.dispose();
  }
});
