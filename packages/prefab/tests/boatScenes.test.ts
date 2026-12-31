import { readFile } from 'node:fs/promises';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { scheduler } from '@dontstarve-web/signals';
import { addComponent } from '../src/components';
import { BoatInstance, boatPrefabs } from '../src/boat';
import { cookPotPrefabs, type CookPotInstance } from '../src/cook_pot';
import type { PrefabInstance } from '../src/prefabInstance';
import { SpawnPrefab } from '../src/SpawnPrefab';
import { TheSim } from '../src/TheSim';
import { TheWorld } from '../src/TheWorld';
import { FireFxHost } from '../src/treeFire';
import { WORLD_TILES } from '../src/turfMap';
import { Update } from '../src/update';
import { worldFxPrefabs } from '../src/world_fx';
import type { WorldContext } from '../src/worldContext';
import type { BoatStateName } from '../../stategraphs/src/SGboat';
import { WalkablePlatformManager } from '../../componets/src/walkableplatform';
import { WalkablePlatformPlayer } from '../../componets/src/walkableplatformplayer';
import { expectNear } from '../../../tests/fixtures/luaReplay';
import { inventoryItemWorld } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { worldMap } from '../../../tests/fixtures/worldMap';

interface Operation {
  tick: number;
  entity: string;
  kind: string;
  name: string;
  args?: unknown[];
}
/** The boat the original Lua sank with a pot, two items and a player aboard (tools/profile/boat-scenes.mjs). */
const [scene] = (
  JSON.parse(await readFile(new URL('../../../tools/profile/snapshots/boat.json', import.meta.url), 'utf8')) as {
    scenes: { name: string; operations: Operation[]; states: { entities: { entity: string; valid: boolean }[] }[] }[];
  }
).scenes;
const death = scene.operations.find(({ name }) => name === 'death')!.tick;

type Entry = [value: string, tick: number];
const ABOARD = ['pot', 'meat', 'stone', 'player'];
const EVENTS = ['abandon_ship', 'onpresink', 'onsink', 'onremove', 'dropitem', 'workfinished', 'floater_startfloating'];
/** Not ported: the leak and the collisions are no entities here, and splash_sink has no effect. */
const UNPORTED = /^(boat_leak|boat_player_collision|boat_item_collision|burnable_locator_medium|splash_sink)#/;

/** What the recording has of the entities and calls the port is watched for, from the death on. */
const recorded: Entry[] = scene.operations
  .filter(({ tick, entity }) => tick >= death && !UNPORTED.test(entity))
  .flatMap(({ tick, entity, kind, name, args = [] }): Entry[] => {
    const at = tick - death;
    if (kind === 'state') {
      return [[`${entity} -> ${name}`, at]];
    }
    if (name === 'SpawnPrefab') {
      return [[`spawn ${entity.replace(/#\d+$/, '')}`, at]];
    }
    if (entity === 'boat' && name.startsWith('SoundEmitter:')) {
      const { intensity } = (args[1] ?? {}) as { intensity?: number };
      return [[`sound ${String(args[0])}${intensity === undefined ? '' : ` ${intensity}`}`, at]];
    }
    if (entity === 'boat' && name === 'AnimState:PlayAnimation') {
      return [[`play ${String(args[0])}`, at]];
    }
    if (name === 'workable:Destroy') {
      return [[`${entity} destroyed by ${(args[0] as { entity: string }).entity}`, at]];
    }
    return kind === 'event' && EVENTS.includes(name) && ['boat', ...ABOARD].includes(entity)
      ? [[`${entity} ${name}`, at]]
      : [];
  });

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  worldMap({ IsVisualGroundAtPoint: () => false, GetTileAtPoint: () => WORLD_TILES.OCEAN_ROUGH });
  const platforms = TheWorld.AddComponent('walkableplatformmanager', new WalkablePlatformManager());
  const inventory = createPickupInventory();
  const items = inventoryItemWorld(inventory);
  const fire = FireFxHost.create();
  const { prefabs } = items;
  prefabs.register(boatPrefabs({}));
  prefabs.register(worldFxPrefabs());
  prefabs.register(
    cookPotPrefabs({
      scene: new Scene(),
      camera: new PerspectiveCamera(),
      ground: new Group(),
      fire,
      registerContainer: inventory.registerContainer.bind(inventory),
      unregisterContainer: inventory.unregisterContainer.bind(inventory),
    } as unknown as WorldContext),
  );
  const at = (x: number, z: number) => new Vector3(dstUnitsToWorld(x), 0, dstUnitsToWorld(z));
  const trace: Entry[] = [];
  let tick = 0;
  const log = (value: string) => trace.push([value, tick]);

  const boat = SpawnPrefab('boat', at(0, 0)) as BoatInstance;
  const pot = SpawnPrefab('cookpot', at(1.5, 0)) as CookPotInstance;
  const meat = SpawnPrefab('meat', at(-1.5, 0))!;
  const stone = SpawnPrefab('cutstone', at(0, -1.5))!;
  const player = testPlayer({ position: at(0, 1.5) });
  addComponent(player as never, 'walkableplatformplayer' as never, WalkablePlatformPlayer as never);
  const carrot = SpawnPrefab('carrot', at(1.5, 0))!;
  pot.components.container!.GiveItem(carrot as never);

  const named: Record<string, PrefabInstance> = { boat, pot, meat, stone, player: player as unknown as PrefabInstance };
  return {
    boat,
    carrot,
    named,
    trace,
    advance(ticks: number) {
      for (let i = 0; i < ticks; i++) {
        tick += 1;
        scheduler.advance(1 / 30);
        Update(1 / 30);
        platforms.PostUpdate();
      }
    },
    /** Starts the trace: what happens in this tick and after is counted from it, as `recorded` is from the death. */
    watch() {
      tick = 0;
      trace.length = 0;
      for (const [name, inst] of Object.entries(named)) {
        // Also what is pushed once Remove has taken the listeners away, as the recording has it.
        const PushEvent = inst.PushEvent.bind(inst) as (event: string, data?: unknown) => void;
        vi.spyOn(inst, 'PushEvent').mockImplementation(((event: string, data?: unknown) => {
          if (EVENTS.includes(event)) {
            log(`${name} ${event}`);
          }
          PushEvent(event, data);
        }) as never);
      }
      const goToState = boat.sg.goToState.bind(boat.sg);
      vi.spyOn(boat.sg, 'goToState').mockImplementation(((name: BoatStateName) => {
        log(`boat -> ${name}`);
        goToState(name);
      }) as never);
      const { PlaySoundWithParams } = boat.SoundEmitter;
      vi.spyOn(boat.SoundEmitter, 'PlaySoundWithParams').mockImplementation(function (
        this: never,
        path,
        params,
        volume,
      ) {
        log(`sound ${path}${params?.intensity === undefined ? '' : ` ${params.intensity}`}`);
        PlaySoundWithParams.call(this, path, params, volume);
      });
      const { PlayAnimation } = boat.AnimState;
      vi.spyOn(boat.AnimState, 'PlayAnimation').mockImplementation(function (this: never, clip, loop) {
        log(`play ${clip}`);
        PlayAnimation.call(this, clip, loop);
      });
      const workable = pot.components.workable!;
      const Destroy = workable.Destroy.bind(workable);
      vi.spyOn(workable, 'Destroy').mockImplementation(destroyer => {
        log(`pot destroyed by ${(destroyer as unknown as PrefabInstance).prefab}`);
        return Destroy(destroyer);
      });
      const spawn = TheSim.SpawnPrefab.bind(TheSim);
      vi.spyOn(TheSim, 'SpawnPrefab').mockImplementation(((prefab: string, ...args: [Vector3]) => {
        log(`spawn ${prefab}`);
        return spawn(prefab, ...args);
      }) as never);
    },
    dispose() {
      items.dispose();
      inventory.dispose();
      fire.dispose();
    },
  };
}

/** `entries` of one of the things that float or swim: the platform tells who is aboard in no particular order. */
const of = (entries: Entry[], entity: string) => entries.filter(([value]) => value.startsWith(`${entity} `));
/** The boat's and the pot's own, in order. */
const sinking = (entries: Entry[]) => entries.filter(([value]) => !/^(meat|stone|player) |^spawn splash$/.test(value));

it('breaks up at no health, sinks and takes what is aboard with it, as the recorded boat does', () => {
  const { boat, carrot, named, trace, advance, watch, dispose } = setup();
  try {
    // Who is aboard is known once the platforms have been updated.
    advance(1);
    watch();
    // The recording's leak takes the last health; hullhealth's leaks are not ported.
    boat.components.health.DoDelta(-boat.components.health.currenthealth);
    advance(150);

    expect(sinking(recorded)).toHaveLength(40);
    expectNear(sinking(trace), sinking(recorded), 1);
    for (const entity of ['meat', 'stone', 'player']) {
      expectNear(of(trace, entity), of(recorded, entity), 1);
    }
    const left = Object.entries({ ...named, carrot }).map(([entity, inst]) => [entity, inst.isValid()]);
    expect(Object.fromEntries(left)).toEqual(
      Object.fromEntries(scene.states.at(-1)!.entities.map(({ entity, valid }) => [entity, valid])),
    );
  } finally {
    dispose();
  }
});
