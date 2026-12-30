import { mockWorldFx } from '../fixtures/mockSpawnPrefab';
import { readFile } from 'node:fs/promises';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { dstUnitsToWorld } from '../../packages/animation/src/units';
import { Combat } from '../../packages/componets/src/combat';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { Health } from '../../packages/componets/src/health';
import { GROUND_COLLISION_GROUP } from '../../packages/componets/src/physicsBinding';
import { PhysicsWorld } from '../../packages/componets/src/physicsWorld';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { Workable } from '../../packages/componets/src/workable';
import { equipmentSlotAddress, inventorySlotAddress, type ItemEntity } from '../../packages/inventory/src';
import { BombLunarplantEntity, bombLunarplantExplodeFxPrefab } from '../../packages/prefab/src/bomb_lunarplant';
import { addComponent } from '../../packages/prefab/src/components';
import { BOMB_LUNARPLANT_CONFIG as CONFIG } from '../../packages/prefab/src/generated/bomb_lunarplant.schema';
import type { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { createBufferedAction } from '../../packages/stategraphs/src/actionfns';
import { collectEquippedItemActions, collectPointActions } from '../../packages/stategraphs/src/componentactions';
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { prefabWorldMap } from '../fixtures/prefabWorldMapFixture';
import { createInventoryStore } from '../fixtures/testInventory';
import { testPlayer } from '../fixtures/testPlayer';
import { createTestArea } from '../fixtures/tileMapFixture';
import { wilsonPlayer } from '../fixtures/wilsonPlayer';

const FRAMES = 1 / 30;
const HAND = equipmentSlotAddress('hand');

interface Operation {
  readonly entity: number;
  readonly kind: string;
  readonly target: string;
  readonly name: string;
  readonly args: readonly unknown[];
  readonly tick?: number;
}
interface Snapshot {
  readonly recordings: readonly {
    readonly scenario: { readonly name: string };
    readonly operations: readonly Operation[];
    readonly replay?: { readonly operations: readonly Operation[] };
  }[];
}
const snapshot = async (prefab: string): Promise<Snapshot> =>
  JSON.parse(await readFile(new URL(`../../tools/profile/snapshots/${prefab}.json`, import.meta.url), 'utf8'));
const recording = async (prefab: string, name: string) => {
  const found = (await snapshot(prefab)).recordings.find(({ scenario }) => scenario.name === name);
  if (!found) {
    throw new Error(`${prefab} has no ${name} recording`);
  }
  return found;
};

async function setup() {
  const unbind = BindTileMapSize(1000);
  vi.stubGlobal('window', new EventTarget());
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  const area = createTestArea();
  await area.ready;
  await area.visit(new THREE.Vector3());
  // The scene's ground (src/physics.ts).
  const physics = new PhysicsWorld({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  ground.collisionFilterGroup = GROUND_COLLISION_GROUP;
  physics.addBody(ground);

  const inventory = createInventoryStore([]);
  const player = wilsonPlayer(name => (name === 'throw_pre' ? 7 : name === 'throw' ? 19 : 30) / 30);
  const doer = testPlayer({ model: player.transform.model, inventory });
  // src/playerInteraction.ts: WILSON_ATTACK_PERIOD.
  const combat = addComponent(player, 'combat', Combat);
  combat.SetAttackPeriod(0.4);
  const fx = { spawn: vi.fn() };
  mockWorldFx(fx);
  const items = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    player.transform.model,
    {},
    { tickingarea: area.query },
    undefined,
    undefined,
    fx,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    physics,
  );
  items.world.actionMap = prefabWorldMap({ isGroundTargetBlocked: point => point.x > 80 });
  const registry = new EntityRegistry([], undefined, () => player.position.clone());
  registry.register(PREFAB_DEFINITIONS.groundItems, items.registration());
  return {
    area,
    fetch,
    inventory,
    player,
    doer,
    combat,
    fx,
    items,
    registry,
    /** One 30 Hz game tick: tasks, component updates, then the physics step. */
    tick() {
      items.update(FRAMES);
      physics.step(FRAMES);
    },
    spawn(prefab: string, x: number, count = 1): ItemEntity {
      const id = `test:${prefab}:${x}`;
      items.spawnFromSave(id, { ...SAVE_CATALOG.items[prefab], itemId: prefab, count }, new THREE.Vector3(x, 0, 0));
      return items.entities.get(id)!;
    },
    dispose() {
      registry.dispose();
      inventory.dispose();
      area.dispose();
      unbind();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads a saved stack with its clip, tags, art and settings, and keeps them through tile sleep', async () => {
  const s = await setup();
  try {
    s.items.restore(CONFIG.prefab, {
      id: 'saved:bomb',
      transform: { position: [3, 0, -6], rotationY: 0 },
      components: { stackable: { stack: 7 } },
    });
    const inst = s.items.entities.get('saved:bomb')!;
    expect(inst).toBeInstanceOf(BombLunarplantEntity);
    const look = () => {
      const { clip, source } = inst.sprite.sprite.value;
      return { clip, source };
    };
    await vi.waitFor(() => expect(inst.sprite.loaded).toBe(true));
    const before = look();
    expect(before.clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: CONFIG.loop });
    expect(SAVE_CATALOG.items[CONFIG.prefab]).toMatchObject({ equippable: 'hand' });
    expect(CONFIG.tags.filter(tag => !inst.hasTag(tag))).toEqual([]);
    expect(s.fetch.mock.calls.flat()).toContain(`/dst/data/anim/${CONFIG.archive}`);
    expect(inst.components.stackable).toMatchObject({ stacksize: 7, maxsize: 20 });
    expect(inst.components.equippable).toMatchObject({ equipslot: 'hand', equipstack: true });
    expect(inst.components.weapon).toMatchObject({
      attackrange: dstUnitsToWorld(CONFIG.weapon.attackRange),
      hitrange: dstUnitsToWorld(CONFIG.weapon.hitRange),
    });
    expect(inst.components.floater).toMatchObject({ size: CONFIG.floater.size });

    await s.area.visit(new THREE.Vector3(250, 0, 250));
    await vi.waitFor(() => expect(inst.status.value).toBe('asleep'));
    await s.area.visit(new THREE.Vector3(3, 0, -6));
    await vi.waitFor(() => expect(inst.status.value).toBe('active'));
    expect(look()).toEqual(before);
  } finally {
    s.dispose();
  }
}, 60_000);

it('spawns, is given, stacks in the hand, and keeps position and stacks through c_save', async () => {
  const s = await setup();
  try {
    s.player.setPosition(6, 0, 9);
    expect(
      await executeDebugCommand(`c_spawn("${CONFIG.prefab}")`, s.inventory, prefab => s.registry.spawn(prefab)),
    ).toMatchObject({ ok: true });
    await executeDebugCommand(`c_give("${CONFIG.prefab}", 5)`, s.inventory);
    const held = s.inventory.getEntity(inventorySlotAddress(0))!;
    // equipstack: the whole stack goes into the hand, and more of it stacks there.
    expect(s.inventory.EquipFromInventory(held)).toBe(true);
    expect(s.inventory.getEntity(HAND)).toBe(held);
    await executeDebugCommand(`c_give("${CONFIG.prefab}", 3)`, s.inventory);
    expect(held.components.stackable.stacksize).toBe(8);
    expect(s.inventory.getEntity(inventorySlotAddress(0))).toBeNull();

    const template = deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG);
    const saved = deserializeSave(
      serializeSave(
        template,
        {
          entities: s.items.exportEntities(),
          inventory: s.inventory.exportSaved(),
          elapsedSeconds: 0,
          playerTransform: { position: [6, 0, 9], rotationY: 0 },
        },
        SAVE_CATALOG,
      ),
      SAVE_CATALOG,
    );
    const [record] = saved.world.entities[CONFIG.prefab];
    expect(record.transform.position).toEqual([6, 0, 9]);
    s.items.entities.get(record.id)!.remove();
    s.items.restoreEntities({ [CONFIG.prefab]: [record] });
    const reloaded = s.items.entities.get(record.id)!;
    expect(reloaded.position).toEqual(new THREE.Vector3(6, 0, 9));
    expect(reloaded.sprite.sprite.value.clip.name).toBe(CONFIG.clips.idle.name);

    const restored = createInventoryStore([]);
    try {
      loadSavedInventory(restored, saved, SAVE_CATALOG.recipes);
      const hand = restored.getEntity(HAND)!;
      expect([hand.id, hand.prefab, hand.components.stackable.stacksize]).toEqual([held.id, CONFIG.prefab, 8]);
      expect(hand.components.complexprojectile?.horizontalSpeed).toBeCloseTo(dstUnitsToWorld(CONFIG.projectile.speed));
    } finally {
      restored.dispose();
    }
  } finally {
    s.dispose();
  }
}, 60_000);

/** A creature or player the blast reaches. */
function victim(inst: ItemEntity, ...tags: string[]) {
  for (const tag of tags) {
    inst.addTag(tag);
  }
  const target = inst as unknown as PrefabInstance;
  addComponent(target, 'health', Health, 1000);
  const combat = addComponent(target, 'combat', Combat);
  return {
    GetAttacked: vi.spyOn(combat, 'GetAttacked').mockReturnValue(true),
    SuggestTarget: vi.spyOn(combat, 'SuggestTarget').mockReturnValue(true),
  };
}

it('replays the recorded throw: motor, fade-in, landing and explosion', async () => {
  const lua = (await recording(CONFIG.prefab, 'master-thrown')).operations;
  const core = lua.find(op => op.target === 'Follower' && op.name === 'FollowSymbol')!.entity;
  const s = await setup();
  try {
    const inst = s.spawn(CONFIG.prefab, 0) as ItemEntity & BombLunarplantEntity;
    await vi.waitFor(() => expect(inst.sprite.loaded).toBe(true));
    const monster = victim(s.spawn('log', dstUnitsToWorld(5)), 'monster');
    const bystander = victim(s.spawn('log', dstUnitsToWorld(6)), 'player');
    const far = victim(s.spawn('log', dstUnitsToWorld(12)), 'monster');
    const boulder = s.spawn('log', dstUnitsToWorld(7));
    const workable = addComponent(boulder, 'workable', Workable<ItemEntity>);
    workable.SetWorkAction('MINE');
    workable.SetWorkLeft(20);
    const worked = vi.spyOn(workable, 'WorkedBy');

    const trace: [string, ...number[]][] = [];
    const watch = (target: object, method: string, name: string, scale = 1) => {
      const original = (target as Record<string, (...args: number[]) => void>)[method].bind(target);
      vi.spyOn(target as Record<string, (...args: number[]) => void>, method).mockImplementation((...args) => {
        trace.push([name, ...args.map(value => value * scale)]);
        original(...args);
      });
    };
    watch(inst.physics, 'SetMotorVel', 'SetMotorVel', 1 / dstUnitsToWorld(1));
    watch(inst.AnimState, 'SetAddColour', 'SetHighlightColour');
    watch(inst.AnimState, 'OverrideMultColour', 'OverrideMultColour');
    const sounds = vi.spyOn(inst.SoundEmitter!, 'KillSound');
    inst.components.complexprojectile!.Launch(new THREE.Vector3(dstUnitsToWorld(6), 0, 0), s.player);
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.spin_loop.name, loop: true });
    expect([inst.persists, inst.ispvp, inst.hasTag('NOCLICK')]).toEqual([false, true, true]);
    expect(inst.physics.json.value).toMatchObject({ mass: 1, friction: 0, group: 1024, mask: 32 | 512 | 256 });
    const spinning = inst.core!;
    expect(spinning.sprite.sprite.value.clip.name).toBe(CONFIG.clips.spin_idle.name);
    expect(spinning.status.value).toBe(inst.status.value);
    watch(spinning.AnimState, 'SetAddColour', 'core');

    let ticks = 0;
    let landing = new THREE.Vector3();
    while (!inst.isRemoved && ticks < 60) {
      landing = inst.getPosition().clone();
      s.tick();
      ticks++;
    }

    const recorded = lua
      .filter(
        op =>
          (op.entity === 1 && ['SetMotorVel', 'SetHighlightColour', 'OverrideMultColour'].includes(op.name)) ||
          (op.entity === core && op.name === 'SetAddColour'),
      )
      .map(op => [op.entity === core ? 'core' : op.name, ...(op.args as number[])] as [string, ...number[]]);
    const values = (from: typeof trace, name: string) => from.filter(([n]) => n === name).map(([, ...args]) => args);
    // The first core colour is set as it is made, before the test can watch it.
    for (const [name, skip] of [
      ['SetMotorVel', 0],
      ['SetHighlightColour', 0],
      ['OverrideMultColour', 0],
      ['core', 1],
    ] as const) {
      const expected = values(recorded, name).slice(skip);
      const actual = values(trace, name);
      expect(actual.length, name).toBe(expected.length);
      actual.forEach((args, i) =>
        args.forEach((value, j) => expect(value, `${name} ${i}`).toBeCloseTo(expected[i][j], 5)),
      );
    }
    const at = lua.filter(op => op.target === 'Transform' && op.name === 'SetPosition').at(-1)!.args as number[];
    expect(landing.x / dstUnitsToWorld(1)).toBeCloseTo(at[0], 2);
    expect(sounds).toHaveBeenCalledWith(CONFIG.thrown.soundName);

    // The thrower's blast spares other players, hits creatures with planar damage alone and works what stands there.
    expect(monster.GetAttacked).toHaveBeenCalledExactlyOnceWith(inst, 0, undefined, undefined, {
      planar: CONFIG.explosion.planarDamage,
    });
    expect(monster.SuggestTarget).toHaveBeenCalledExactlyOnceWith(s.player);
    expect(bystander.GetAttacked).not.toHaveBeenCalled();
    expect(far.GetAttacked).not.toHaveBeenCalled();
    expect(worked.mock.calls.map(([, amount]) => amount)).toEqual([CONFIG.explosion.buildingDamage]);
    expect(s.fx.spawn).toHaveBeenCalledExactlyOnceWith(CONFIG.explosion.fx.prefab, expect.anything());
    // Its sprite is requested with the build it borrows the cloud from, or its first frame cannot be dressed.
    const { override, archives } = CONFIG.explosion.fx;
    expect(archives).toContain(`${override.build}.zip`);
    expect(bombLunarplantExplodeFxPrefab().assets).toMatchObject({ buildArchives: archives });
    expect(spinning.isRemoved).toBe(true);
  } finally {
    s.dispose();
  }
}, 60_000);

/** The recorded operations of SGwilson's throw that both sides make, with the tick each ran on. */
function throwTrace(operations: readonly Operation[]): [string, number][] {
  const trace: [string, number][] = [];
  for (const { kind, target, name, args, tick = 0 } of operations) {
    if (tick === 0) {
      continue;
    }
    if (kind === 'transition') {
      trace.push([`state ${name}`, tick]);
    } else if (kind === 'timeout') {
      trace.push(['timeout', tick]);
    } else if (target === 'components.combat') {
      trace.push([name, tick]);
    } else if (target === 'AnimState') {
      trace.push([`${name} ${args[0]}`, tick]);
    } else if (name === 'DropItem' || name === 'Launch') {
      trace.push([name, tick]);
    }
  }
  return trace;
}

it.each(['replay-throw', 'replay-throw-last', 'replay-throw-interrupted', 'replay-throw-cooldown'])(
  '%s: the player throws as the original Lua does',
  async name => {
    const lua = throwTrace((await recording('wilson', name)).replay!.operations);
    const s = await setup();
    try {
      await executeDebugCommand(`c_give("${CONFIG.prefab}", ${name === 'replay-throw-last' ? 1 : 3})`, s.inventory);
      s.inventory.EquipFromInventory(s.inventory.getEntity(inventorySlotAddress(0))!);
      const bomb = s.inventory.getEntity(HAND)!;
      const point = new THREE.Vector3(dstUnitsToWorld(6), 0, 0);
      expect(collectPointActions(bomb, s.doer, point, true)).toEqual(['TOSS']);
      expect(collectPointActions(bomb, s.doer, point, false)).toEqual([]);
      expect(collectPointActions(bomb, s.doer, new THREE.Vector3(90, 0, 0), true)).toEqual([]);
      expect(collectEquippedItemActions(bomb, s.doer, s.spawn('log', 9), true)).toContain('TOSS');
      // The equip's own item_out ends, and the combat cooldown a new world starts with.
      scheduler.advance(3);
      s.player.sg.goToState('idle');

      let tick = 1;
      const trace: [string, number][] = [];
      const spy = (target: object, method: string, lines: (...args: unknown[]) => string[]) => {
        const methods = target as Record<string, (...args: unknown[]) => unknown>;
        const original = methods[method].bind(target);
        vi.spyOn(methods, method).mockImplementation((...args) => {
          trace.push(...lines(...args).map(line => [line, tick] as [string, number]));
          return original(...args);
        });
      };
      for (const method of ['SetTarget', 'StartAttack', 'CancelAttack']) {
        spy(s.combat, method, () => [method]);
      }
      spy(s.inventory, 'DropItem', () => ['DropItem']);
      const { sg } = s.player;
      // playClips is PlayAnimation of its first clip and PushAnimation of the rest; pushClips pushes them all.
      const pushed = (clips: unknown) => (clips as { name: string }[]).map(clip => `PushAnimation ${clip.name}`);
      spy(sg, 'playClips', clips => pushed(clips).map((line, i) => (i ? line : line.replace('Push', 'Play'))));
      spy(sg, 'pushClips', pushed);
      spy(sg, 'enterState', state => [`state ${state as string}`]);
      const launched: { inst: ItemEntity; pos: THREE.Vector3; attacker: unknown }[] = [];
      const { complexprojectile } = bomb.components;
      vi.spyOn(
        Object.getPrototypeOf(complexprojectile) as { Launch(...args: unknown[]): void },
        'Launch',
      ).mockImplementation(function (this: { inst: ItemEntity }, ...args: unknown[]) {
        trace.push(['Launch', tick]);
        launched.push({ inst: this.inst, pos: args[0] as THREE.Vector3, attacker: args[1] });
      });
      if (name === 'replay-throw-cooldown') {
        vi.spyOn(s.combat, 'InCooldown').mockReturnValue(true);
      }

      s.player.sg.pushBufferedAction(createBufferedAction('TOSS', { doer: s.doer, invobject: bomb, pos: point }));
      const advance = (count: number) => {
        for (let i = 0; i < count; i++) {
          tick++;
          const attack = sg.hasStateTag('attack');
          scheduler.advance(FRAMES);
          if (attack && !sg.hasStateTag('attack') && sg.stateName === 'throw') {
            trace.push(['timeout', tick]);
          }
        }
      };
      if (name === 'replay-throw-interrupted') {
        advance(3);
        s.inventory.Unequip('hand');
        advance(1);
      } else if (name === 'replay-throw-cooldown') {
        advance(8);
      } else {
        // The clips' own 26 frames, not the 14 ticks after which the recording is told they are done.
        advance(30);
      }
      expect(trace.map(([line]) => line)).toEqual(lua.map(([line]) => line));
      // Lua adds up timeinstate tick by tick, so 7 / 30 s and 0.4 s fall just short and run one tick later.
      trace.forEach(([line, at], i) => {
        const late = line === 'DropItem' || line === 'Launch' || line === 'timeout' ? 1 : 0;
        if (i < trace.length - 1 && !lua.slice(i).every(([, end]) => end === lua.at(-1)![1])) {
          expect(lua[i][1] - at, line).toBe(late);
        }
      });
      const thrown = name === 'replay-throw' || name === 'replay-throw-last';
      expect(launched.length).toBe(thrown ? 1 : 0);
      if (thrown) {
        expect(launched[0].pos).toEqual(point);
        expect(launched[0].attacker).toBe(s.doer);
        expect(launched[0].inst.components.stackable.stacksize).toBe(1);
        expect(s.inventory.getEntity(HAND)?.components.stackable.stacksize).toBe(
          name === 'replay-throw' ? 2 : undefined,
        );
      } else {
        expect(bomb.components.stackable.stacksize).toBe(3);
      }
    } finally {
      s.dispose();
    }
  },
  60_000,
);
