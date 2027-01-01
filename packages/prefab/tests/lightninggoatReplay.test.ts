import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, SpriteResources, SpriteState } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
import { World } from 'cannon-es';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { expectNear, luaValue, plainValue, trimmed, type Operation } from '../../../tests/fixtures/luaReplay';
import { addPlayer, setAllPlayers } from '../../../tests/fixtures/mockAllPlayers';
import { mockItemSpawner, mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import { testInventoryStore } from '../../../tests/fixtures/testInventory';
import { createTestArea } from '../../../tests/fixtures/tileMapFixture';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { WORLD_SCALE } from '../../animation/src/units';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat } from '../../componets/src/combat';
import { Health } from '../../componets/src/health';
import { traceLuaCalls, type LuaCall } from '../../componets/src/luaTrace';
import { BindTileMapSize } from '../../componets/src/tileManager';
import type { LightningGoatStateName } from '../../stategraphs/src/SGlightninggoat';
import { burnFxPrefabs } from '../src/burnFx';
import { addComponent } from '../src/components';
import { LIGHTNINGGOAT_CONFIG as CONFIG } from '../src/generated/lightninggoat.schema';
import { LightningGoatInstance, lightningGoatPrefabs } from '../src/lightninggoat';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import { SoundEmitter } from '../src/soundEmitter';
import { Update } from '../src/update';

const ID = CONFIG.prefab;
const position = new Vector3(3, 0, -6);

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
  const physics = new World();
  const fx = { spawn: vi.fn(), shatter: vi.fn(), collapse: vi.fn() };
  mockWorldFx(fx);
  const spawnLoot = vi.fn(() => undefined);
  mockItemSpawner(spawnLoot);
  const { instance: player } = createEmptyEntity('wilson');
  player.addTag('player');
  addPlayer(player);
  player.setPosition(500, 0, 500);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics,
  });
  prefabs.register(burnFxPrefabs());
  prefabs.register(lightningGoatPrefabs());
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.lightningGoats);
  return {
    area,
    fetch,
    player,
    prefabs,
    registry,
    spawnLoot,
    goat(id?: string) {
      const inst = id ? prefabs.get(id) : [...prefabs.instances(ID)][0];
      if (!(inst instanceof LightningGoatInstance)) {
        throw new Error('Expected a goat in the shared manager');
      }
      return inst;
    },
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      player.remove();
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

const saved = (chargeleft?: number): EntitySaveRecord => ({
  id: 'saved:goat',
  transform: { position: [3, 0, -6], rotationY: 0 },
  components: {
    health: { health: 460, maxhealth: CONFIG.health },
    ...(chargeleft === undefined ? {} : { lightninggoat: { charged: true as const, chargeleft } }),
  },
});

it.each([undefined, 2])(
  'loads a saved goat with a charge of %s, and is the same after its tile sleeps',
  async charge => {
    const context = await setup();
    const archives = vi.spyOn(SpriteResources.prototype, 'archive');
    try {
      await context.registry.restoreAll({ [ID]: [saved(charge)] });
      const goat = context.goat('saved:goat');
      const look = () => {
        const { clip, appearance } = goat.sprite.sprite.value;
        const build = appearance.get('archive-build');
        const fx = appearance.get('layer:fx');
        return {
          clip: { name: clip!.name, loop: clip!.loop },
          build: build?.kind === 'archive-build' ? build.archive : undefined,
          fx: fx?.kind === 'layer' && !fx.hidden,
          lit: goat.light.peek()?.radius,
        };
      };
      const expected = {
        clip: { name: CONFIG.idle, loop: true },
        build: charge ? CONFIG.chargedBuild : undefined,
        fx: charge !== undefined,
        lit: charge ? CONFIG.light.radius * WORLD_SCALE : undefined,
      };
      expect([...goat.listTags()]).toEqual(expect.arrayContaining([...CONFIG.tags]));
      expect(look()).toEqual(expected);
      await vi.waitFor(() => expect(goat.sprite.loaded).toBe(true));
      expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            animationArchive: CONFIG.animationArchives[0],
            extraAnimationArchives: [CONFIG.animationArchives[1]],
            buildArchives: expect.arrayContaining([CONFIG.build, CONFIG.chargedBuild]),
            bank: CONFIG.bank,
          }),
        ]),
      );
      expect(context.fetch.mock.calls.flat()).toEqual(
        expect.arrayContaining(CONFIG.animationArchives.map(archive => `/dst/data/anim/${archive}`)),
      );

      await context.area.visit(new Vector3(250, 0, 250));
      await vi.waitFor(() => expect(goat.status.value).toBe('asleep'));
      scheduler.advance(1);
      await context.area.visit(position);
      await vi.waitFor(() => expect(goat.status.value).toBe('active'));
      expect(look()).toEqual(expected);
      expect([goat.components.health.currenthealth, goat.chargeleft]).toEqual([460, charge]);
    } finally {
      context.dispose();
    }
  },
);

it('draws the charge with bloom and the freeze with its ice, each while it lasts', async () => {
  const context = await setup();
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  try {
    const goat = context.prefabs.spawn(ID, position) as LightningGoatInstance;
    goat.StopBrain('test');
    const drawn = () => {
      const shown = [...goat.sprite.sprite.value.appearance.values()].flatMap(op =>
        op.kind === 'anim-state' ? [op.state.value] : [],
      );
      return {
        bloom: shown.some(state => state.bloom),
        ice: shown.flatMap(state =>
          [...state.overrides.values()].flatMap(({ sources }) => sources.map(s => s.archive)),
        ),
      };
    };
    await settle();
    expect(drawn()).toEqual({ bloom: false, ice: [] });
    goat.setcharged(true);
    expect(drawn()).toEqual({ bloom: true, ice: [] });
    goat.components.freezable.Freeze(1);
    scheduler.advance(0.1);
    expect(goat.sg.stateName).toBe('frozen');
    expect(drawn()).toEqual({ bloom: true, ice: ['frozen.zip'] });
    goat.components.freezable.Unfreeze();
    scheduler.advance(0.1);
    expect(drawn()).toEqual({ bloom: true, ice: [] });
  } finally {
    context.dispose();
  }
});

it('spawns with c_spawn, refuses c_give, and comes back through c_save as it was', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  let entities: Record<string, readonly EntitySaveRecord[]> = {};
  let id = '';
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, p => context.registry.spawn(p))).ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const goat = context.goat();
    id = goat.entityId!;
    goat.components.health.DoDelta(-300);
    goat.PushEvent('lightningstrike', undefined);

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
    expect(command.ok).toBe(true);
    expect(entities[ID]).toHaveLength(1);
  } finally {
    context.dispose();
    inventory.dispose();
  }

  const restored = await setup();
  try {
    await restored.registry.restoreAll({ [ID]: entities[ID] as EntitySaveRecord[] });
    const goat = restored.goat(id);
    expect(goat.position.toArray()).toEqual(position.toArray());
    expect(goat.components.health.currenthealth).toBe(CONFIG.health - 300);
    expect([goat.charged, goat.chargeleft, goat.sg.stateName]).toEqual([true, CONFIG.chargeleft, 'idle']);
    expect(goat.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.idle, loop: true });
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
  goToState?: LightningGoatStateName;
  moveTarget?: [string, ...Triple];
  componentField?: [string, string, unknown];
}
interface Recording {
  scenario: {
    name: string;
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      random: number;
      entities?: { id: string; position: Triple; tags: string[] }[];
      steps: ReplayStep[];
    };
    players?: { position: Triple }[];
    queries?: { freezable?: { IsFrozen: boolean } };
    steps?: { call?: [string, ...unknown[]] }[];
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
const { recordings }: { recordings: Recording[] } = JSON.parse(
  await readFile(new URL(`../../../tools/profile/snapshots/${ID}.json`, import.meta.url), 'utf8'),
);

type Actor = PrefabInstance & { components: { health?: Health; combat?: Combat } };

/** Drives the goat with a scenario's steps; what it does is recorded per tick, as the Lua recording is. */
async function replay(context: Context, { scenario, replay: recorded }: Recording) {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const targets = new Map<string, Actor>();
  const at = (p: Triple) => new Vector3(...p).multiplyScalar(WORLD_SCALE).add(position);
  scheduler.advance(input.startTick * dt);
  setAllPlayers();
  for (const { id, position: place, tags } of [
    ...(scenario.players ?? []).map((p, i) => ({ id: `player${i}`, position: p.position, tags: ['player'] })),
    ...(input.entities ?? []),
  ]) {
    const entity: Actor = new PrefabInstance(id, new SpriteState({ name: '', none: true })) as Actor;
    entity.copyPosition(at(place));
    context.prefabs.track(entity);
    tags.forEach(tag => entity.addTag(tag));
    if (tags.includes('_combat')) {
      addComponent(entity, 'health', Health).SetMaxHealth(10000);
      addComponent(entity, 'combat', Combat);
    }
    targets.set(id, entity);
    if (/^player\d+$/.test(id)) {
      addPlayer(entity);
    }
  }
  vi.spyOn(Math, 'random').mockReturnValue(input.random);
  let done = false,
    tick = 0;
  // The Lua engine delivers clip completion explicitly: pause only the clip clock.
  const animations: [string, string, boolean][] = [];
  const play = AnimPlayback.prototype.PlayAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    done = false;
    animations.push(['PlayAnimation', clip, loop === true]);
    play.call(this, clip, loop);
    this.pause();
  });
  const push = AnimPlayback.prototype.PushAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PushAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    animations.push(['PushAnimation', clip, loop === true]);
    push.call(this, clip, loop);
  });
  vi.spyOn(AnimPlayback.prototype, 'AnimDone').mockImplementation(() => done);
  const sounds: [string, number][] = [];
  const emitter: { own?: SoundEmitter } = {};
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(function (this: SoundEmitter, path: string) {
    if (this === emitter.own) {
      sounds.push([path, tick]);
    }
  } as never);
  const inst = context.prefabs.spawn(ID, position) as LightningGoatInstance;
  const blooms: [string, number][] = [];
  for (const method of ['SetBloomEffectHandle', 'ClearBloomEffectHandle'] as const) {
    const own = inst.AnimState[method].bind(inst.AnimState);
    vi.spyOn(inst.AnimState, method).mockImplementation(() => {
      blooms.push([method, tick]);
      own();
    });
  }
  emitter.own = inst.SoundEmitter;
  inst.animstate.pause();
  if (input.stategraphOnly) {
    inst.StopBrain('replay');
  }
  if (scenario.queries?.freezable?.IsFrozen) {
    vi.spyOn(inst.components.freezable, 'IsFrozen').mockReturnValue(true);
  }
  for (const { call } of scenario.steps ?? []) {
    expect(call![0]).toBe('setcharged');
    inst.setcharged(call![1] as boolean);
  }
  const idOf = (x: unknown) => [...targets].find(([, e]) => e === x)?.[0];
  const attacks: [unknown, number][] = [];
  const DoAttack = inst.components.combat.DoAttack.bind(inst.components.combat);
  vi.spyOn(inst.components.combat, 'DoAttack').mockImplementation((target, ...rest) => {
    // The recording's stand-in names the target it falls back on, as combat.lua 1107 does.
    attacks.push([idOf(target ?? inst.components.combat.target) ?? null, tick]);
    return DoAttack(target, ...rest);
  });
  animations.length = 0;
  sounds.length = 0;
  blooms.length = 0;
  const calls: LuaCall[] = [];
  /** The states entered and the functions called, in the order they came. */
  const order: string[] = [];
  const stop = traceLuaCalls(call => {
    calls.push(call);
    order.push(call.name);
  });
  const states: [string, number][] = [];
  // Recorded as it is entered: onNewState comes after onenter, so after the state an onenter goes on to.
  const sg = inst.sg as unknown as { enterState(name: string, params: unknown): void };
  const enterState = sg.enterState.bind(sg);
  sg.enterState = (name, params) => {
    states.push([name, tick]);
    order.push(name);
    enterState(name, params);
  };
  inst.sg.goToState('init');
  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        // update.lua: the scheduler and stategraph ticks, and the locomotor's OnUpdate.
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        Update(dt);
        // Lua's blow falls a tick later than here, on the tick the charged goat first looks for a target.
        for (const attack of attacks.filter(([target, at]) => target === null && at === tick - 1)) {
          attack[0] = idOf(inst.components.combat.target) ?? null;
        }
      }
    } else if (step.event) {
      const data = step.data && { ...step.data };
      for (const key of step.dataTargets ?? []) {
        data![key] = targets.get(String(data![key]));
      }
      inst.PushEvent(step.event as never, data as never);
    } else if (step.animationDone) {
      done = true;
      inst.PushEvent(step.animationDone);
    } else if (step.goToState) {
      inst.sg.goToState(step.goToState);
    } else if (step.moveTarget) {
      const [id, ...to] = step.moveTarget;
      targets.get(id)!.copyPosition(at(to));
    } else if (step.componentField) {
      const [component, field, value] = step.componentField;
      (inst.components as never as Record<string, Record<string, unknown>>)[component][field] = value;
    } else {
      throw new Error(`Unknown step ${JSON.stringify(step)}`);
    }
  }
  stop();
  return { inst, states, animations, sounds, blooms, attacks, calls, order, idOf, tick };
}

/** What the prefab, its graph and commonstates.lua call, which the two sides call alike, in this order. */
const FUNCTIONS = [
  'OnAttacked',
  'OnElectrocute',
  'setcharged',
  'hit_recovery_delay',
  'update_hit_recovery_delay',
  'onenterfrozenpre',
  'onenterfrozenpst',
  'onenterthawpre',
  'onenterthawpst',
];
/** What the brain chooses by. How often it asks turns on its naps. */
const DECISIONS = ['GetFaceTargetFn', 'KeepFaceTargetFn'];

it.each(recordings.filter(r => r.replay).map(r => [r.scenario.name, r] as const))(
  'replays %s as the Lua recording does',
  async (_name, recording) => {
    const context = await setup();
    try {
      const run = await replay(context, recording);
      const { operations } = recording.replay!;
      const self = operations.find(o => o.kind === 'transition')!.entity;
      const own = operations.filter(o => o.entity === self);
      const calls = (target: string, ...names: string[]) =>
        own.filter(o => o.kind === 'call' && o.target === target && names.includes(o.name));
      expectNear(
        run.states,
        own.filter(o => o.kind === 'transition').map(o => [o.name, o.tick]),
      );
      expect(run.animations).toEqual(
        calls('AnimState', 'PlayAnimation', 'PushAnimation').map(o => [
          o.name,
          o.args[0],
          // taunt, pushed without a loop, has taunt_pst after it: it plays once either way.
          o.args[1] === true,
        ]),
      );
      // idle's chewing is drawn once, as the graph is loaded (GetRandomWithVariance).
      const drawn = (path: unknown) => String(path).endsWith('/chew');
      expectNear(
        run.sounds.filter(([path]) => !drawn(path)),
        calls('SoundEmitter', 'PlaySound')
          .filter(o => !drawn(o.args[0]))
          .map(o => [o.args[0], o.tick]),
      );
      expectNear(
        run.blooms,
        calls('AnimState', 'SetBloomEffectHandle', 'ClearBloomEffectHandle').map(o => [o.name, o.tick]),
      );
      expectNear(
        run.attacks,
        calls('components.combat', 'DoAttack').map(o => [luaValue(o.args[0] ?? null), o.tick]),
      );

      const made = own.filter(o => o.kind === 'functionCall');
      // The player is an entity of the recording too, named by number as the goat is.
      const lua = (value: unknown) =>
        (value as { kind?: string })?.kind === 'reference' && (value as { entity: number }).entity !== self
          ? 'player0'
          : luaValue(value);
      const plain = (value: unknown) => plainValue(value, run.inst, run.idOf, position);
      const compared = (name: string | undefined) => name !== undefined && FUNCTIONS.includes(name);
      expect(
        run.calls
          .filter(({ name }) => compared(name))
          .map(({ name, args, returns }) => [name, trimmed(args.map(plain)), plain(returns)]),
      ).toEqual(
        made
          .filter(o => compared(o.function!.name))
          .map(o => [o.function!.name, trimmed(o.args.map(lua)), lua(o.returns![0])]),
      );
      // Where the calls come among the states.
      const states = new Set(run.states.map(([name]) => name));
      expect(run.order.filter(name => states.has(name) || compared(name))).toEqual(
        own
          .filter(o => o.kind === 'transition' || (o.kind === 'functionCall' && compared(o.function!.name)))
          .map(o => (o.kind === 'transition' ? o.name : o.function!.name)),
      );
      const answers = (values: unknown[]) => [...new Set(values.map(value => JSON.stringify(value)))];
      for (const fn of DECISIONS) {
        expect(answers(run.calls.filter(({ name }) => name === fn).map(({ returns }) => plain(returns))), fn).toEqual(
          answers(made.filter(o => o.function!.name === fn).map(o => lua(o.returns![0]))),
        );
      }
    } finally {
      context.dispose();
    }
  },
);
