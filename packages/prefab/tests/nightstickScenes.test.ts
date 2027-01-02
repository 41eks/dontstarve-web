import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteResources } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
import type { ItemEntity } from '../../inventory/src';
import { Combat } from '../../componets/src/combat';
import { Health } from '../../componets/src/health';
import type { AnimStateArt } from '../../animation/src/animState';
import { addComponent } from '../src/components';
import { createEquipmentViews } from '../src/equipmentVisual';
import type { NightstickEntity } from '../src/nightstick';
import { pigmanPrefabs } from '../src/pigman';
import { createEmptyEntity, type PrefabInstance } from '../src/prefabInstance';
import * as sound from '../src/sound';
import { SpawnPrefab } from '../src/SpawnPrefab';
import { TheSim } from '../src/TheSim';
import { Update } from '../src/update';
import { worldFxPrefabs } from '../src/world_fx';
import { recorded, stubSceneAssets } from '../../../tests/fixtures/combatSceneReplay';
import { trackInWorld } from '../../../tests/fixtures/entsFixture';
import { inventoryItemWorld } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import '../../../tests/fixtures/resetAnimationAssets';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';

const cleanups: (() => void)[] = [];
beforeEach(() => {
  stubSceneAssets();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const DT = 1 / 30;
const UNIT = dstUnitsToWorld(1);
/** raincoat.lua is not ported: who wears one wears the other ported body that insulates from electricity. */
const INSULATING = 'eyebrellahat';
/** Not electrocute_fx: spawn_electrocute_fx (commonstates.lua 219) has no prefab to spawn here. */
const SPARKS = ['electrichitsparks', 'electrichitsparks_electricimmune'];
/** The pigman is up to two ticks ahead: what happens this close to the end of the recording is left out. */
const LEFT_OUT = 3;
const EVENTS = ['attacked', 'onignite', 'onextinguish', 'equipped', 'unequipped', 'onremove', 'itemranout', 'equip'];

interface SceneEntity {
  id: string;
  prefab?: string;
  position?: [number, number, number];
  health: number;
  damage: number;
  tags?: string[];
  player?: boolean;
  inventory?: boolean;
}
interface StarState {
  entity: string;
  valid: boolean;
  fields?: Record<string, unknown>;
}
interface Operation {
  tick: number;
  entity: string;
  kind: string;
  name: string;
  args?: unknown[];
  data?: Record<string, unknown>;
}
type Line = [event: string, detail?: unknown];

const detail = (event: string, data: Record<string, unknown> | undefined): Line =>
  event === 'attacked'
    ? [event, [data!.damage, data!.stimuli]]
    : event === 'itemranout'
      ? [event, data!.announce]
      : [event];

it.each(['star-held', 'star-strikes', 'star-runs-out', 'star-emptied'])('nightstick: %s', async name => {
  const scene = await recorded('nightstick', name);
  const operations = scene.operations as unknown as Operation[];
  const entities = scene.entities as unknown as SceneEntity[];
  const playing = new Map<object, string>();
  vi.spyOn(sound, 'PlaySound').mockImplementation(event => {
    const handle = {
      stop: () => void playing.delete(handle),
      isPlaying: () => playing.has(handle),
      setVolume: vi.fn(),
    };
    playing.set(handle, event);
    return handle;
  });
  const world = bindTestWorld();
  const inventory = createPickupInventory();
  const items = inventoryItemWorld(inventory);
  cleanups.push(
    world.unbind,
    () => inventory.dispose(),
    () => items.dispose(),
  );
  items.prefabs.register(pigmanPrefabs({ isInLight: () => true }) as never);
  items.prefabs.register(worldFxPrefabs() as never);

  let tick = 0;
  const insts = new Map<string, PrefabInstance>();
  const told: Record<string, [tick: number, ...line: Line][]> = {};
  const spawned: [prefab: string, tick: number][] = [];
  const spawn = TheSim.SpawnPrefab.bind(TheSim);
  vi.spyOn(TheSim, 'SpawnPrefab').mockImplementation((...args) => {
    if (SPARKS.includes(args[0])) {
      spawned.push([args[0], tick]);
    }
    return spawn(...args);
  });
  for (const { id, prefab, position = [0, 0, 0], health, damage, tags, player, inventory: carries } of entities) {
    const at = new THREE.Vector3(...position.map(value => value * UNIT));
    let inst: PrefabInstance;
    if (prefab) {
      inst = SpawnPrefab(prefab === 'raincoat' ? INSULATING : prefab, at)!;
    } else {
      const store = player ? inventory : carries ? createInventoryStore([]) : undefined;
      inst = (
        store ? testPlayer({ tags, position: at, inventory: store }) : trackInWorld(createEmptyEntity(id).instance)
      ) as PrefabInstance;
      inst.setPosition(at.x, at.y, at.z);
      tags?.forEach(tag => inst.addTag(tag));
      addComponent(inst, 'health', Health, health);
      addComponent(inst, 'combat', Combat).SetDefaultDamage(damage);
      if (!player) {
        // A player does not hit another.
        inst.removeTag('player');
      } else {
        (inst as ReturnType<typeof testPlayer>).OpenEquipmentView = createEquipmentViews(inst, {
          sprite: { sprite: inst.sprite, art: {} as AnimStateArt },
          assets: {} as never,
          hats: { sprites: new SpriteResources() } as never,
          lightParent: inst,
        });
      }
    }
    insts.set(id, inst);
    const lines: (typeof told)[string] = (told[id] = []);
    const PushEvent = inst.PushEvent.bind(inst) as (event: string, data?: unknown) => void;
    vi.spyOn(inst, 'PushEvent').mockImplementation(((event: string, data?: Record<string, unknown>) => {
      if (EVENTS.includes(event)) {
        lines.push([tick, ...detail(event, data)]);
      }
      PushEvent(event, data);
    }) as never);
  }
  const pig = insts.get('pig')?.sg as unknown as { enterState(state: string, params: unknown): void } | undefined;
  const entered: [state: string, tick: number][] = [];
  if (pig) {
    const enterState = pig.enterState.bind(pig);
    pig.enterState = (state, params) => {
      entered.push([state, tick]);
      enterState(state, params);
    };
  }
  const star = insts.get('star') as NightstickEntity;
  const wearer = insts.get('wearer');
  const storeOf = (id: string) => (insts.get(id) as ReturnType<typeof testPlayer>).components.inventory;
  const run: Record<string, (value: never) => unknown> = {
    async advance(ticks: number) {
      for (let i = 0; i < ticks; i++) {
        tick += 1;
        scheduler.advance(DT);
        Update(DT);
        await Promise.resolve();
      }
    },
    equip: ([item, id]: [string, string]) => {
      const inst = insts.get(item) as unknown as ItemEntity;
      if (inst.components.inventoryitem.owner === null) {
        expect(storeOf(id).GiveItem(inst)).toBe(true);
      }
      expect(storeOf(id).EquipFromInventory(inst)).toBe(true);
    },
    unequip: ([id]: [string]) => storeOf(id).GiveItem(storeOf(id).Unequip('hand')!),
    carry: ([item, id]: [string, string]) =>
      expect(storeOf(id).GiveItem(insts.get(item) as unknown as ItemEntity)).toBe(true),
    attack: ([from, to]: [string, string]) => insts.get(from)!.components.combat!.DoAttack(insts.get(to) as never),
    component: ([id, component, method, ...args]: [string, string, string, ...unknown[]]) => {
      const owner = insts.get(id)!.components[component as 'fueled'] as unknown as Record<
        string,
        (...args: unknown[]) => unknown
      >;
      owner[method](...args.map(arg => insts.get(arg as string) ?? arg));
    },
  };
  for (const [index, step] of scene.steps.entries()) {
    const [[kind, value]] = Object.entries(step);
    await run[kind](value as never);
    await Promise.resolve();
    const row = (scene.states[index].entities as unknown as StarState[]).find(({ entity }) => entity === 'star')!;
    const at = `after step ${index}`;
    expect(star.isValid(), at).toBe(row.valid);
    const lit = row.valid && row.fields!['components.burnable.burning'] === true;
    if (row.valid) {
      const { fueled, burnable } = star.components;
      expect(burnable!.IsBurning(), at).toBe(lit);
      expect(fueled!.consuming, at).toBe(row.fields!['components.fueled.consuming']);
      // Fueled.Settle charges the part of a second that has passed when it stops; the Lua's task drops it.
      const fuel = row.fields!['components.fueled.currentfuel'] as number;
      expect(Math.abs(fueled!.currentfuel - fuel), `${at}: ${fueled!.currentfuel}, Lua ${fuel}`).toBeLessThan(0.1);
    }
    expect(star.fire?.instance.isValid() ?? false, at).toBe(lit);
    expect([...playing.values()].includes('dontstarve_DLC001/common/morningstar'), at).toBe(lit);
    // Its light is its wearer's child.
    const lights = [...(wearer?.light.slots.value.values() ?? [])].map(light => light.value?.radius);
    expect(lights, at).toEqual(lit ? [(row.fields!['fire.Light.GetRadius'] as number) * UNIT] : []);
  }

  for (const [id, lines] of Object.entries(told)) {
    const until = tick - LEFT_OUT;
    const lua = operations.filter(
      op => op.entity === id && op.kind === 'event' && EVENTS.includes(op.name) && op.tick <= until,
    );
    // Lua's inst:Remove() runs twice for one used up, the second time by SetDepletedFn; here the first one is all.
    const once = lua.filter(
      (op, i) => op.name !== 'onremove' || lua.findIndex(({ name }) => name === 'onremove') === i,
    );
    const near = (value: unknown) => (typeof value === 'number' ? expect.closeTo(value, 4) : value);
    expect(
      lines.filter(([at]) => at <= until).map(([, ...line]) => line),
      id,
    ).toEqual(
      once.map(({ name, data }) => {
        const [event, ...rest] = detail(name, data);
        return [event, ...rest.map(value => (Array.isArray(value) ? value.map(near) : value))];
      }),
    );
  }
  const luaSpawned = operations
    .filter(({ name, entity }) => name === 'SpawnPrefab' && SPARKS.includes(entity.split('#')[0]))
    .map(({ entity, tick }) => [entity.split('#')[0], tick]);
  expect(spawned).toEqual(luaSpawned);
  // The pigman is electrocuted, and then goes for its attacker.
  const shocked = (states: [state: string, tick: number][]) =>
    states.slice(states.findIndex(([state]) => state === 'electrocute'));
  const states = operations.filter(({ entity, kind }) => entity === 'pig' && kind === 'state');
  const lua = shocked(states.map(({ name, tick }) => [name, tick]));
  expect(shocked(entered)).toEqual(
    lua.map(([state, at]) => [state, expect.toSatisfy(tick => Math.abs(tick - at) <= 2)]),
  );
});
