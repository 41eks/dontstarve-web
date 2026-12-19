import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, assert, expect, it, vi } from 'vitest';
import { CHESTER_EYEBONE_ID, ChesterEyeboneInstance } from '../src/chester_eyebone';
import { createEmptyEntity } from '../src/prefabInstance';
import { WORLD_SCALE } from '../src/tile';
import { Follow } from '../../behaviours/src/follow';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { executeDebugCommand } from '../../../src/debugCommands';
import { serializeSave } from '../../../src/save/serialize';
import { deserializeSave } from '../../../src/save/deserialize';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { scheduler, GetTime } from '@dontstarve-web/signals';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('window', new EventTarget());
  const inventory = createPickupInventory(),
    scene = new THREE.Scene(),
    player = new THREE.Group();
  const ground = new ItemWorldFixture(
    scene,
    new THREE.PerspectiveCamera(),
    { domElement: new EventTarget() } as THREE.WebGLRenderer,
    '/dst/data/databundles/images.zip',
    inventory,
    '/dst/data/anim',
    player,
  );
  // Chester is another prefab family; this fixture only exercises the eyebone's failed summon.
  ground.world.spawnPrefab = () => undefined;
  const registry = new EntityRegistry([], ground.prefabs, () => player.position);
  registry.register(
    PREFAB_DEFINITIONS.groundItems,
    ground.registration(
      () => player.position,
      id => `command:${id}`,
    ),
  );
  const spawn = () => ground.prefabs.spawn(CHESTER_EYEBONE_ID, new THREE.Vector3()) as ChesterEyeboneInstance;
  const template = deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG);
  const save = () =>
    serializeSave(
      template,
      {
        entities: ground.exportEntities(),
        inventory: inventory.exportSaved(),
        elapsedSeconds: 0,
        playerTransform: { position: [0, 0, 0], rotationY: 0 },
      },
      SAVE_CATALOG,
    );
  return { ground, registry, inventory, spawn, save };
}

it('loads the save record with the eyebone art, item fields and components', async () => {
  const { ground } = setup();
  try {
    const cluster = new URL('../../../public/saves/Cluster_1/', import.meta.url);
    const json = await readFile(new URL('Master.json', cluster), 'utf8');
    const { session } = JSON.parse(json) as { session: { playerFile: string } };
    const { player } = JSON.parse(await readFile(new URL(session.playerFile, cluster), 'utf8')) as {
      player: unknown;
    };
    const [saved] = deserializeSave(json, SAVE_CATALOG, player).world.entities.chester_eyebone!;
    expect(saved).toMatchObject({ components: {} });
    const inst = ground.prefabs.restore(CHESTER_EYEBONE_ID, saved) as ChesterEyeboneInstance;
    // OnLoad of an empty record opens the eye, as the source does.
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: 'idle_loop', loop: true });
    expect(inst.listTags()).toEqual(expect.arrayContaining(['chester_eyebone', 'irreplaceable', 'nonpotatable']));
    expect(inst.minimap.icon).toBe('chester_eyebone.png');
    expect(inst.components.inventoryitem.image.get()?.icon).toBe('chester_eyebone.tex');
    expect(inst.components.inventoryitem.sinks).toBe(true);
    expect(inst.getPhysicsRadius()).toBeCloseTo(0.5 * WORLD_SCALE);
    expect(Object.keys(inst.components)).toEqual(
      expect.arrayContaining(['inventoryitem', 'inspectable', 'leader', 'hauntable']),
    );
    // The 1 s FixChester task runs without a Chester and leaves the closed eye.
    expect(inst.fixtask).toBeDefined();
    scheduler.advance(1);
    expect(inst.fixtask).toBeUndefined();
    expect(inst.isOpenEye).toBeUndefined();
    expect(inst.components.inventoryitem.image.get()?.icon).toBe('chester_eyebone_closed.tex');
  } finally {
    ground.displays.dispose();
    ground.prefabs.dispose();
  }
});

it('morphs through the three eyebone states and opens or closes the eye from the save data', () => {
  const { ground, spawn } = setup();
  try {
    const inst = spawn();
    inst.MorphShadowEyebone();
    expect(inst.EyeboneState).toBe('SHADOW');
    expect(inst.components.inventoryitem.image.get()?.icon).toBe('chester_eyebone_closed_shadow.tex');
    inst.MorphSnowEyebone();
    expect(inst.EyeboneState).toBe('SNOW');
    expect(inst.components.inventoryitem.image.get()?.icon).toBe('chester_eyebone_closed_snow.tex');
    inst.MorphNormalEyebone();
    expect(inst.EyeboneState).toBe('NORMAL');
    expect(inst.components.inventoryitem.image.get()?.icon).toBe('chester_eyebone_closed.tex');
    // OnLoad without a respawn timer opens the eye and loops the idle clip.
    assert.isDefined(inst.OnLoad);
    inst.OnLoad(inst, {});
    expect(inst.isOpenEye).toBe(true);
    expect(inst.components.inventoryitem.image.get()?.icon).toBe('chester_eyebone.tex');
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: 'idle_loop', loop: true });
    // A saved respawn keeps its remaining time instead of opening the eye.
    inst.OnLoad(inst, { respawntimeremaining: 5 });
    expect(inst.respawntime).toBe(GetTime() + 5);
    // The skin replaces the image prefix and the build symbols.
    inst.skinId = 'chester_eyebone_horn';
    // The skin init_fn refreshes the eye image before the build.
    inst.RefreshEye(inst);
    inst.SetBuild(inst);
    expect(inst.components.inventoryitem.image.get()?.icon).toBe('chester_eyebone_horn.tex');
  } finally {
    ground.displays.dispose();
    ground.prefabs.dispose();
  }
});

it('c_spawns, c_gives, saves and reloads the eyebone state', async () => {
  const { ground, registry, inventory, save } = setup();
  const second = setup();
  try {
    const spawn = (command: string) => executeDebugCommand(command, inventory, prefab => registry.spawn(prefab));
    expect((await spawn('c_spawn("chester_eyebone")')).ok).toBe(true);
    expect((await spawn('c_give("chester_eyebone")')).ok).toBe(true);
    const inst = [...ground.prefabs.instances(CHESTER_EYEBONE_ID)][0] as ChesterEyeboneInstance;
    inst.MorphShadowEyebone();
    inst.respawntime = GetTime() + 7.5;
    const json = save();
    const reloaded = deserializeSave(json, SAVE_CATALOG).world.entities.chester_eyebone!;
    expect(reloaded.length).toBeGreaterThan(0);
    expect(reloaded[0]!.components).toMatchObject({ EyeboneState: 'SHADOW', respawntimeremaining: 7.5 });
    const restored = second.ground.prefabs.restore(CHESTER_EYEBONE_ID, reloaded[0]!);
    expect(restored).toBeInstanceOf(ChesterEyeboneInstance);
    expect((restored as ChesterEyeboneInstance).EyeboneState).toBe('SHADOW');
  } finally {
    ground.displays.dispose();
    ground.prefabs.dispose();
    second.ground.displays.dispose();
    second.ground.prefabs.dispose();
  }
});

it('held, the bone is where the player is: Chester follows it there and is summoned around it', () => {
  const { ground, inventory, spawn } = setup();
  const player = createEmptyEntity('wilson').instance;
  player.setPosition(400, 0, -300);
  inventory.bindActor(player);
  const summoned: THREE.Vector3[] = [];
  ground.world.spawnPrefab = (_prefab, position) => {
    summoned.push(new THREE.Vector3(position!.x, position!.y, position!.z));
    return undefined;
  };
  try {
    const inst = spawn();
    // On the ground without a Chester, FixChester only closes the eye.
    inst.components.inventoryitem.onputininventoryfn?.(inst, player);
    scheduler.advance(2);
    expect(summoned).toEqual([]);

    expect(inventory.GiveItem(inst)).toBe(true);
    expect(inst.parent).toBe(player);
    expect(inst.transform.position).toMatchObject({ x: 0, y: 0, z: 0 });
    expect(inst.getPosition()).toEqual(player.getPosition());
    scheduler.advance(2);
    expect(summoned).toHaveLength(1);
    expect(summoned[0].distanceTo(player.getPosition())).toBeCloseTo(30 * WORLD_SCALE);

    // Chester's leader is the bone, and the bone moves with the player.
    player.setPosition(500, 0, -200);
    const chester = createEmptyEntity('chester').instance;
    chester.setPosition(400, 0, -300);
    const GoToPoint = vi.fn();
    const locomotor = { GoToPoint, Stop: vi.fn(), RunInDirection: vi.fn(), WalkInDirection: vi.fn() };
    Object.assign(chester.components, { locomotor });
    const follow = new Follow(chester as never, () => inst as never, 1, 2, 3);
    follow.attach({ getTime: () => 0, random: () => 0 } as never);
    follow.Visit();
    expect(GoToPoint.mock.calls[0][0]).toEqual(player.getPosition());

    // Dropped, it is an entity of its own again, where it was put down.
    inventory.DropItem(inst);
    expect(inst.parent).toBeUndefined();
    expect(inst.inlimbo).toBe(false);
    player.setPosition(0, 0, 0);
    expect(inst.getPosition()).toMatchObject({ x: 500, z: -200 });
  } finally {
    ground.displays.dispose();
    ground.prefabs.dispose();
  }
});
