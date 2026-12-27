import { readFile } from 'node:fs/promises';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POPUPS } from '../../componets/src/popupmanager';
import { GetActionFailString } from '../../componets/src/stringutil';
import { createBufferedAction } from '../../stategraphs/src/actionfns';
import { collectSceneActions } from '../../stategraphs/src/componentactions';
import { advancePlayer, createPlayerPrefab } from '../../../tests/fixtures/playerVisual';
import { Talker } from '../../componets/src/talker';
import { addComponent } from '../src/components';
import { Update } from '../src/update';
import { PrefabDisplayGroup } from '../../display/src';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import { FireFxHost } from '../src/treeFire';
import { WARDROBE_ID, wardrobePrefabs, type WardrobeInstance } from '../src/wardrobe';
import type { PrefabWorldContext } from '../src/worldContext';
import { WORLD_SCALE } from '../src/tile';

const FRAMES = 1 / 30;
const cleanups: (() => void)[] = [];
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A wortox beside a wardrobe of its own world, whose HUD records the popup instead of opening the screen. */
async function setup() {
  const physics = new CANNON.World();
  const prefab = await createPlayerPrefab('/dst/data/anim', physics);
  const player = prefab.instance;
  player.setPosition(0, 0, 0);
  // networking.lua SpawnNewPlayerOnServerFromSim gives a new player its default base.
  player.components.skinner!.SetSkinName('wortox_none');
  const fire = FireFxHost.create(),
    displays = new PrefabDisplayGroup(new THREE.Scene());
  const world = { fire } as unknown as PrefabWorldContext;
  // playerInteraction.ts gives the application's player its talker.
  addComponent(player, 'talker', Talker);
  const entities = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    physics,
  });
  entities.register(wardrobePrefabs(world));
  const wardrobe = entities.spawn(WARDROBE_ID, new THREE.Vector3(WORLD_SCALE, 0, 0)) as WardrobeInstance;
  const HUD = {
    Show() {},
    Hide() {},
    controls: { HideCraftingAndInventory: vi.fn(), ShowCraftingAndInventory: vi.fn() },
    OpenWardrobeScreen: vi.fn(() => true),
    CloseWardrobeScreen: vi.fn(),
  };
  player.HUD = HUD;
  cleanups.push(() => {
    player.remove();
    entities.dispose();
    displays.dispose();
    fire.dispose();
  });
  const advance = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-6; t += FRAMES) {
      // update.lua Update: the scheduler's tick runs the state graphs, then the updating components.
      advancePlayer(player, FRAMES);
      Update(FRAMES);
    }
  };
  const use = () =>
    player.sg.pushBufferedAction(createBufferedAction('CHANGEIN', { doer: player as never, target: wardrobe }));
  return { player, wardrobe, HUD, advance, use };
}

it('opens the popup for CHANGEIN, jumps the player out in the chosen skins and gives back the controls', async () => {
  const { player, wardrobe, HUD, advance, use } = await setup();
  const setBuild = vi.spyOn(player.AnimState, 'SetBuild');
  expect(collectSceneActions(wardrobe, player, false)).toContain('CHANGEIN');
  expect(use()).toBe(true);
  expect(player.sg.stateName).toBe('usewardrobe');
  advance(14 * FRAMES);
  expect(player.sg.stateName).toBe('openwardrobe');
  expect(HUD.OpenWardrobeScreen).toHaveBeenCalledOnce();
  expect(player.controllerEnabled).toBe(false);
  expect(wardrobe.AnimState.IsCurrentAnimation('open')).toBe(true);

  POPUPS.WARDROBE.Close(player, 'wortox_formal', 'body_buttons_black_jet', '', '', '');
  expect(player.sg.stateName).toBe('changeinwardrobe');
  expect(wardrobe.AnimState.IsCurrentAnimation('active')).toBe(true);
  expect(player.components.skinner!.GetClothing()).toEqual({
    base: 'wortox_formal',
    body: 'body_buttons_black_jet',
    hand: '',
    legs: '',
    feet: '',
  });
  expect(setBuild).toHaveBeenLastCalledWith('dynamic/wortox_formal.zip');
  expect(player.controllerEnabled).toBe(false);
  advance(3);
  expect(player.sg.stateName).toBe('idle');
  expect(player.controllerEnabled).toBe(true);
  expect(HUD.controls.ShowCraftingAndInventory).toHaveBeenCalledOnce();
  expect(wardrobe.components.wardrobe!.changers.size).toBe(0);

  // The save keeps what it wears, and death and resurrection keep the clothing.
  const saved = player.components.skinner!.OnSave();
  expect(saved).toMatchObject({ skin_name: 'wortox_formal', clothing: { body: 'body_buttons_black_jet' } });
  player.components.skinner!.SetSkinMode('ghost_skin');
  expect(setBuild).toHaveBeenLastCalledWith(expect.stringMatching(/^dynamic\/ghost_wortox/));
  player.components.skinner!.SetSkinMode('normal_skin');
  expect(setBuild).toHaveBeenLastCalledWith('dynamic/wortox_formal.zip');
});

it.each([
  ['an unchanged choice', (p: never) => POPUPS.WARDROBE.Close(p, 'wortox_none', '', '', '', '')],
  ['a dismissed popup', (p: never) => POPUPS.WARDROBE.Close(p)],
])('%s only closes the wardrobe', async (_name, close) => {
  const { player, wardrobe, advance, use } = await setup();
  use();
  advance(14 * FRAMES);
  expect(player.sg.stateName).toBe('openwardrobe');
  close(player as never);
  expect(player.sg.stateName).toBe('idle');
  expect(player.controllerEnabled).toBe(true);
  expect(wardrobe.AnimState.IsCurrentAnimation('cancel')).toBe(true);
  expect(wardrobe.components.wardrobe!.changers.size).toBe(0);
  expect(player.components.skinner!.GetClothing().base).toBe('wortox_none');
});

it('closes the popup when the player is pushed out of range, the wardrobe ignites, or it is hammered away', async () => {
  for (const interrupt of ['range', 'ignite', 'remove'] as const) {
    const { player, wardrobe, HUD, advance, use } = await setup();
    const say = vi.spyOn(player.components.talker!, 'Say');
    use();
    advance(14 * FRAMES);
    expect(player.sg.stateName).toBe('openwardrobe');
    if (interrupt === 'range') {
      player.setPosition(4.5 * WORLD_SCALE, 0, 0);
      advance(FRAMES);
    } else if (interrupt === 'ignite') {
      wardrobe.components.burnable!.Ignite();
      expect(say).toHaveBeenCalledOnce();
    } else {
      wardrobe.remove();
    }
    expect(player.sg.stateName, interrupt).toBe('idle');
    expect(HUD.CloseWardrobeScreen, interrupt).toHaveBeenCalled();
    expect(player.controllerEnabled, interrupt).toBe(true);
  }
});

it('says why a wardrobe in use refuses, and a burnt one offers nothing', async () => {
  const { player, wardrobe, HUD, advance, use } = await setup();
  const say = vi.spyOn(player.components.talker!, 'Say');
  wardrobe.components.wardrobe!.changers.add({} as never);
  use();
  advance(14 * FRAMES);
  expect(HUD.OpenWardrobeScreen).not.toHaveBeenCalled();
  expect(say).toHaveBeenCalledExactlyOnceWith(GetActionFailString(player, 'CHANGEIN', 'INUSE'));
  wardrobe.components.wardrobe!.changers.clear();
  wardrobe.components.burnable!.onburnt!(wardrobe);
  expect(wardrobe.components.wardrobe).toBeUndefined();
  expect(collectSceneActions(wardrobe, player, false)).not.toContain('CHANGEIN');
});
