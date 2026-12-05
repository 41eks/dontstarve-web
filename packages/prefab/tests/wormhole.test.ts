import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import {
  wormholePrefabs,
  WORMHOLE_ID,
  WORMHOLE_SKINS,
  WORMHOLE_ENTER_DISTANCE,
  WORMHOLE_EXIT_DISTANCE,
  WormholeInstance,
} from '../src/wormhole';
import {
  LoadPostPass,
  PrefabEntityManager,
  type NewEnt,
  type PrefabInstance,
  prefabInstance,
} from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import { loadSpriteSkinArchive } from '../../animation/src/animationAssets';
import { isMouseTarget } from '../../stategraphs/src/mouseTargets';
import { bindTestWorld, publishTestCamera } from '../../../tests/fixtures/worldContentFixture';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { reskinEntity, reskinTargetOf } from '../src/reskin_tool';
import { addComponent } from '../src/components';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { PlaySound } from '../src/sound';
import { WORLD_SCALE } from '../src/tile';
import { Sanity } from '../../componets/src/sanity';
import { createBufferedAction } from '../../stategraphs/src/actionfns';
import { collectSceneActions } from '../../stategraphs/src/componentactions';
import { getActionString } from '../../stategraphs/src/actions';
import { wilsonPlayer, played } from '../../../tests/fixtures/wilsonPlayer';
import { testPlayer } from '../../../tests/fixtures/testPlayer';

vi.mock('../src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop() {}, isPlaying: () => true })),
}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function stubWormholeAssets() {
  const files = [
    'teleporter_worm.zip',
    'teleporter_worm_build.zip',
    ...WORMHOLE_SKINS.flatMap(skin => [`dynamic/${skin}.zip`, `dynamic/${skin}.dyn`]),
  ];
  const archives = new Map(
    await Promise.all(
      files.map(
        async file =>
          [file, await readFile(new URL(`../../../public/dst/data/anim/${file}`, import.meta.url))] as const,
      ),
    ),
  );
  const fetchAsset = vi.fn(async (url: string) => {
    const file = url.replace('/dst/data/anim/', '');
    return new Response(archives.get(file)!, { status: archives.has(file) ? 200 : 404 });
  });
  vi.stubGlobal('fetch', fetchAsset);
  vi.stubGlobal('window', new EventTarget());
  return fetchAsset;
}

function setup() {
  const scene = new THREE.Scene(),
    scheduler = new GameTimeScheduler();
  // The wormhole's display turns itself to the world's camera rotation; playerprox follows its player positions.
  const content = bindTestWorld(scheduler);
  const displays = new PrefabDisplayGroup(scene);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', { scheduler });
  prefabs.register(wormholePrefabs({ scheduler, getWatchWorldContent: content.getWatchWorldContent }));
  const spawn = (position: THREE.Vector3, record?: EntitySaveRecord) =>
    prefabs.spawnAs(WormholeInstance, WORMHOLE_ID, position, record);
  /** A wormhole at `position` and its pair at `exit`, each the other's target, as world generation links them. */
  const spawnPair = (position: THREE.Vector3, exit = new THREE.Vector3(200, 0, 0)) => {
    const entrance = spawn(position),
      other = spawn(exit);
    entrance.components.teleporter.Target(other);
    other.components.teleporter.Target(entrance);
    return [entrance, other] as const;
  };
  /** Player positions reach playerprox through its effect, which runs once the change settles. */
  const playerAt = async (x: number) => {
    content.playerpositions.set([new THREE.Vector3(x, 0, 0)]);
    await new Promise(resolve => setTimeout(resolve, 0));
  };
  // Game time advances by whole frames, so a frame timeline lands on its frame without summing 1/30s.
  let frame = 0;
  const step = (frames: number, quaternion = new THREE.Quaternion()) => {
    for (let i = 0; i < frames; i++) {
      scheduler.advanceTo(++frame / 30);
      publishTestCamera(quaternion);
      displays.update(1 / 30);
    }
  };
  const dispose = () => {
    prefabs.dispose();
    displays.dispose();
    content.unbind();
    scheduler.dispose();
  };
  return { scene, content, displays, prefabs, scheduler, spawn, spawnPair, playerAt, step, dispose };
}

it('opens and closes with source distance hysteresis and frame-specific layering, including interrupted transitions', async () => {
  await stubWormholeAssets();
  const s = setup();
  await s.playerAt(100);
  const [wormhole] = s.spawnPair(new THREE.Vector3()),
    model = wormhole.transform.model;
  await prefabDisplay(model)!.artLoaded();
  expect(isMouseTarget(model)).toBe(true);
  const quaternion = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 4);
  const clip = () => wormhole.sprite.currentAnimation;
  try {
    // playerprox's range test is strict: a player exactly at the near distance is not near.
    await s.playerAt(WORMHOLE_ENTER_DISTANCE);
    s.step(1, quaternion);
    expect(clip()).toBe('idle_loop');
    await s.playerAt(WORMHOLE_ENTER_DISTANCE - 0.01);
    expect(wormhole.sg.stateName).toBe('opening');
    expect(PlaySound).toHaveBeenCalledWith('dontstarve/common/teleportworm/open', expect.anything());
    s.step(9, quaternion);
    expect(clip()).toBe('open_pre');
    expect(s.displays.renderEntities).toHaveLength(2);
    // FrameEvent(10, SetGroundLayering).
    s.step(1, quaternion);
    expect(s.displays.renderEntities).toHaveLength(1);
    // The display applies the declared layer in its effect, under the root it keeps around the drawn sprite.
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(model.children[0].children[0].children[0].renderOrder).toBe(-0.5);
    s.step(60, quaternion);
    expect(clip()).toBe('open_loop');
    expect(wormhole.sg.stateName).toBe('open');
    s.content.camerarotation.set(quaternion);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(model.children[0].getWorldQuaternion(new THREE.Quaternion()).angleTo(quaternion)).toBeCloseTo(0);
    expect(model.rotation.y).toBe(0);
    await s.playerAt(WORMHOLE_EXIT_DISTANCE - 0.01);
    s.step(1, quaternion);
    expect(clip()).toBe('open_loop');
    await s.playerAt(WORMHOLE_EXIT_DISTANCE);
    s.step(3, quaternion);
    expect(clip()).toBe('open_pst');
    expect(s.displays.renderEntities).toHaveLength(1);
    // FrameEvent(4, SetBBLayering).
    s.step(1, quaternion);
    expect(s.displays.renderEntities).toHaveLength(2);
    s.step(60, quaternion);
    expect(clip()).toBe('idle_loop');
    await s.playerAt(0);
    s.step(3, quaternion);
    expect(clip()).toBe('open_pre');
    // opening is tagged open, so the far player closes it; closing is not, so the near one reopens it.
    await s.playerAt(100);
    s.step(1, quaternion);
    expect(clip()).toBe('open_pst');
    await s.playerAt(0);
    s.step(1, quaternion);
    expect(clip()).toBe('open_pre');
    s.step(60, quaternion);
    expect(clip()).toBe('open_loop');
  } finally {
    s.dispose();
  }
  expect(isMouseTarget(model)).toBe(false);
});

it('reskins a live opening wormhole and restores its identity and skin', async () => {
  const fetchAsset = await stubWormholeAssets();
  const s = setup();
  await s.playerAt(100);
  const [wormhole, exit] = s.spawnPair(new THREE.Vector3()),
    model = wormhole.transform.model;
  await prefabDisplay(model)!.artLoaded();
  const id = wormhole.entityId;
  const target = () => reskinTargetOf(prefabInstance(model))!;
  try {
    expect(wormhole.skinId).toBeUndefined();
    await s.playerAt(0);
    s.step(9);
    expect(reskinEntity(target())).toBe(true);
    expect(wormhole.sprite.currentAnimation).toBe('open_pre');
    expect(s.displays.renderEntities).toHaveLength(2);
    s.step(1);
    expect(s.displays.renderEntities).toHaveLength(1);
    s.step(60);
    expect(wormhole.sprite.currentAnimation).toBe('open_loop');

    const skinId = WORMHOLE_SKINS[0];
    expect(wormhole.entityId).toBe(id);
    expect(wormhole.skinId).toBe(skinId);
    expect(model.position.toArray()).toEqual([0, 0, 0]);
    await vi.waitFor(async () => {
      const skin = await loadSpriteSkinArchive(`dynamic/${skinId}.zip`, '/dst/data/anim');
      expect(skin.buildPackage.build.name).toBe(skinId);
      const mesh = model.children[0].children[0].children[0] as THREE.Mesh;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      expect(
        materials.some(
          material =>
            ((material as THREE.MeshBasicMaterial).map as THREE.DataTexture | null)?.image.data ===
            skin.buildPackage.atlases[0].pixels,
        ),
      ).toBe(true);
    });
    const [{ record: saved }, { record: savedExit }] = s.prefabs.exportRecords();
    // teleporter:OnSave: the pair's GUID, here its saved entity ID.
    expect(saved.components).toEqual({ teleporter: { target: exit.entityId } });
    expect(saved.skinname).toBe(skinId);
    expect(PREFAB_DEFINITIONS.wormholes.parseComponents(saved.components, 'wormhole', {} as never)).toEqual(
      saved.components,
    );
    expect(() =>
      PREFAB_DEFINITIONS.wormholes.parseComponents({ wormhole: { skinId: 'missing' } }, 'wormhole', {} as never),
    ).toThrow();
    const restored = setup();
    try {
      const loaded = restored.spawn(new THREE.Vector3(...saved.transform.position), saved);
      const loadedExit = restored.spawn(new THREE.Vector3(...savedExit.transform.position), savedExit);
      expect(loaded.skinId).toBe(skinId);
      expect(loaded.entityId).toBe(id);
      // Teleporter:LoadPostPass links each to its saved target once every entity of the load exists.
      expect(loaded.hasTag('teleporter')).toBe(false);
      LoadPostPass(
        new Map<string, NewEnt>([
          [saved.id, { entity: loaded, data: saved.components }],
          [savedExit.id, { entity: loadedExit, data: savedExit.components }],
        ]),
      );
      expect(loaded.components.teleporter.GetTarget()).toBe(loadedExit);
      expect(loadedExit.components.teleporter.GetTarget()).toBe(loaded);
      expect(loaded.hasTag('teleporter')).toBe(true);
    } finally {
      restored.dispose();
    }
    expect(fetchAsset.mock.calls.filter(([url]) => url.endsWith('.dyn'))).toHaveLength(1);
    const late = target();
    s.dispose();
    expect(reskinEntity(late)).toBe(false);
    expect(s.scene.children).toHaveLength(0);
  } finally {
    s.dispose();
  }
});

it('ends open_pre on game time while its art never loads', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise<Response>(() => {})),
  );
  vi.stubGlobal('window', new EventTarget());
  const s = setup();
  await s.playerAt(100);
  const [wormhole] = s.spawnPair(new THREE.Vector3());
  try {
    await s.playerAt(WORMHOLE_ENTER_DISTANCE - 0.01);
    expect(wormhole.sg.stateName).toBe('opening');
    // open_pre is 17 frames; its animover comes from the logical clip, not from a drawn sprite.
    s.step(16);
    expect(wormhole.sg.stateName).toBe('opening');
    s.step(2);
    expect(wormhole.sg.stateName).toBe('open');
    expect(wormhole.sprite.loaded).toBe(false);
  } finally {
    s.dispose();
  }
});

it('stays closed without a linked target, so it offers no JUMPIN', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise<Response>(() => {})),
  );
  vi.stubGlobal('window', new EventTarget());
  const s = setup();
  await s.playerAt(100);
  const wormhole = s.spawn(new THREE.Vector3());
  try {
    const doer = testPlayer();
    await s.playerAt(0);
    expect(wormhole.sg.stateName).toBe('idle');
    expect(wormhole.hasTag('teleporter')).toBe(false);
    expect(collectSceneActions(wormhole, doer, false)).not.toContain('JUMPIN');
    expect(s.prefabs.exportRecords()[0].record.components).toEqual({});
  } finally {
    s.dispose();
  }
});

/** player_jump.zip's clip lengths, in frames. */
const JUMP_FRAMES: Readonly<Record<string, number>> = { jump_pre: 5, jump: 25, jumpout: 28 };

it('jumps the player into a linked wormhole and out of its pair on the source timings', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise<Response>(() => {})),
  );
  vi.stubGlobal('window', new EventTarget());
  const s = setup();
  await s.playerAt(100);
  const [entrance, exit] = s.spawnPair(new THREE.Vector3(), new THREE.Vector3(200, 0, 0));
  const player = wilsonPlayer(
    name => (JUMP_FRAMES[name] ?? 30) / 30,
    inst => {
      inst.ScreenFade = vi.fn();
      inst.SnapCamera = vi.fn();
    },
  );
  player.BindScheduler(s.scheduler);
  player.setPosition(2 * WORLD_SCALE, 0, 0);
  const doer = testPlayer({ model: player.transform.model });
  const sanity = addSanity(player);
  const events: string[] = [];
  player.ListenForEvent('wormholetravel', () => events.push('wormholetravel'));
  player.ListenForEvent('wormholespit', () => events.push('wormholespit'));
  /** The player's stategraph and the world's game time advance together, a frame at a time. */
  const frames = (n: number) => {
    for (let i = 0; i < n; i++) {
      player.sg.update(1 / 30);
      s.step(1);
    }
  };
  try {
    await s.playerAt(2 * WORLD_SCALE);
    expect(entrance.sg.stateName).toBe('opening');
    expect(exit.sg.stateName).toBe('idle');
    expect(collectSceneActions(entrance, doer, false)).toContain('JUMPIN');
    const action = createBufferedAction('JUMPIN', { doer, target: entrance });
    expect(getActionString(action)).toBe('跳入');
    expect(player.sg.pushBufferedAction(action)).toBe(true);
    expect(player.sg.stateName).toBe('jumpin_pre');

    frames(5);
    // ACTIONS.JUMPIN.fn: an active teleporter sends jumpin_pre into jumpin, which leaps 2 units toward it.
    expect(player.sg.stateName).toBe('jumpin');
    expect(entrance.components.teleporter.IsBusy()).toBe(true);
    expect(player.physics.json.value?.mask).toBe(32);
    // SetMotorVel(speed * .5) on entering, the full speed (6 * 2 / 3) from the first frame.
    expect(player.motorSpeed).toBe(2);
    frames(1);
    expect(player.motorSpeed).toBe(4);
    frames(14);
    expect(player.motorSpeed).toBeUndefined();
    expect(PlaySound).toHaveBeenCalledWith('dontstarve/common/teleportworm/swallow', expect.anything());
    expect(events).toEqual(['wormholetravel']);
    expect(played(player)).toContain('wanda1/wanda/jump_whoosh');

    frames(10);
    // The jump's animover: Activate moves the hidden player to the exit, which opens to receive it.
    expect(player.sg.stateName).toBe('jumpin');
    expect(player.position.toArray()).toEqual([200, 0, 0]);
    expect(player.IsVisible()).toBe(false);
    expect(player.controllerEnabled).toBe(false);
    expect(sanity.DoDelta).toHaveBeenCalledWith(-15);
    expect(player.ScreenFade).toHaveBeenCalledWith(false, 0);
    expect(exit.sg.stateName).toBe('opening');
    expect(entrance.components.teleporter.IsBusy()).toBe(false);
    expect(exit.components.teleporter.IsBusy()).toBe(true);

    // Activate ran on frame 30's stategraph update, before game time reached it: the exit's tasks count from frame 29.
    // travelcameratime: the camera snaps to the exit and the screen fades back in.
    frames(88);
    expect(player.SnapCamera).not.toHaveBeenCalled();
    frames(1);
    expect(player.SnapCamera).toHaveBeenCalledOnce();
    expect(player.ScreenFade).toHaveBeenLastCalledWith(true, 2);
    // travelarrivetime: the player jumps out of the exit.
    frames(29);
    expect(player.sg.stateName).toBe('jumpin');
    frames(1);
    expect(player.sg.stateName).toBe('jumpout');
    expect(player.IsVisible()).toBe(true);
    expect(player.controllerEnabled).toBe(true);
    expect(exit.components.teleporter.IsBusy()).toBe(false);
    frames(28);
    expect(player.sg.stateName).toBe('idle');
    expect(player.physics.json.value?.mask).not.toBe(32);
    expect(played(player)).toContain('dontstarve/movement/bodyfall_dirt');
    // OnDoneTeleporting: a second after arriving the player hears wormholespit; with no player near, the exit closes
    // after 1.5 seconds.
    expect(events).toEqual(['wormholetravel']);
    frames(2);
    expect(events).toEqual(['wormholetravel', 'wormholespit']);
    frames(14);
    expect(exit.sg.stateName).toBe('open');
    frames(1);
    expect(exit.sg.stateName).toBe('closing');
  } finally {
    s.dispose();
  }
});

it('lands the player back out of the entrance when it is unlinked mid-jump', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise<Response>(() => {})),
  );
  vi.stubGlobal('window', new EventTarget());
  const s = setup();
  await s.playerAt(100);
  const [entrance] = s.spawnPair(new THREE.Vector3());
  const player = wilsonPlayer(name => (JUMP_FRAMES[name] ?? 30) / 30);
  player.BindScheduler(s.scheduler);
  const doer = testPlayer({ model: player.transform.model });
  try {
    expect(player.sg.pushBufferedAction(createBufferedAction('JUMPIN', { doer, target: entrance }))).toBe(true);
    player.sg.update(5 / 30);
    expect(player.sg.stateName).toBe('jumpin');
    entrance.components.teleporter.Target(undefined);
    player.sg.update(25 / 30);
    // Activate fails: jumpout where the player stands, and the teleportee is released.
    expect(player.sg.stateName).toBe('jumpout');
    expect(player.IsVisible()).toBe(true);
    expect(player.position.x).toBeLessThan(1);
    expect(entrance.components.teleporter.IsBusy()).toBe(false);
  } finally {
    s.dispose();
  }
});

function addSanity(player: PrefabInstance) {
  const sanity = addComponent(player, 'sanity', Sanity, 200);
  vi.spyOn(sanity, 'DoDelta');
  return sanity;
}
