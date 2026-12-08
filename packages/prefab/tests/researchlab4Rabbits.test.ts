import { readFile } from 'node:fs/promises';
import { Group, PerspectiveCamera, Scene } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { Builder } from '../../componets/src/builder';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { registerActionEntity } from '../src/actionEntity';
import { prefabInstance } from '../src/prefabInstance';
import * as sound from '../src/sound';
import type { WorldContext } from '../src/worldContext';
import { withEntity } from '../../../tests/fixtures/entityFixture';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { managedBuildings } from '../../../tests/fixtures/managedBuildings';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function prestihatitator() {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  const played: string[] = [];
  vi.spyOn(sound, 'PlaySound').mockImplementation(path => {
    played.push(path);
    return { stop() {}, isPlaying: () => true, setVolume() {} };
  });
  const scheduler = new GameTimeScheduler(),
    sources = bindTestWorld(scheduler);
  const player = withEntity(new Group(), 'wilson');
  const spawnPrefab = vi.fn();
  const world = {
    scene: new Scene(),
    player,
    camera: new PerspectiveCamera(),
    ground: new Group(),
    renderer: { domElement: new EventTarget() },
    scheduler,
    getWatchWorldContent: sources.getWatchWorldContent,
    spawnPrefab,
  } as unknown as WorldContext;
  const placement = managedBuildings(world, { consume: () => false });
  const lab = prefabInstance(
    await placement.spawnFromSave('researchlab4', {
      id: 'lab',
      transform: { position: [3, 0, 0], rotationY: 0 },
      components: {},
    }),
  )!;
  const doer = registerActionEntity(prefabInstance(player)!);
  const builder = new Builder(doer, {
    findEntities: (...args) => placement.prefabs.FindEntities(...args) as never,
    researchMachineDistance: 12,
    entitiesChanged: placement.prefabs.entitiesChanged,
    getWatchWorldContent: sources.getWatchWorldContent,
  });
  return {
    lab,
    doer,
    builder,
    scheduler,
    played,
    spawnPrefab,
    dispose() {
      builder.dispose();
      placement.dispose();
      sources.unbind();
      scheduler.dispose();
      doer.remove();
    },
  };
}

it('activates researchlab4 on a free-build craft its tech covers and rolls spawnrabbits 1.5 seconds later', async () => {
  const { lab, doer, builder, scheduler, played, spawnPrefab, dispose } = await prestihatitator();
  try {
    expect(lab.components.prototyper!.on).toBe(true);
    // TECH.SCIENCE_TWO is beyond the station's { MAGIC = 2 }: no prototyping.
    builder.TryActivateCurrentResearchMachineOnFreeBuild({ name: 'researchlab2', tech: 'SCIENCE_TWO' });
    expect(played).not.toContain('dontstarve/common/researchmachine_lvl4_run');

    // An undrawn station settles the one-shot use clip at once, so the declaration is what is checked.
    const playOnce = vi.spyOn(lab.sprite, 'playOnce');
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    builder.TryActivateCurrentResearchMachineOnFreeBuild({ name: 'torch', tech: 'NONE' });
    expect(playOnce).toHaveBeenCalledWith('use');
    expect(played).toContain('dontstarve/common/researchmachine_lvl4_run');
    scheduler.advance(1.4);
    expect(spawnPrefab).not.toHaveBeenCalled();
    scheduler.advance(0.1);
    expect(played).toContain('dontstarve/common/researchmachine_lvl4_ding');
    expect(spawnPrefab).toHaveBeenCalledOnce();
    expect(spawnPrefab.mock.calls[0][0]).toBe('rabbit');
    expect(spawnPrefab.mock.calls[0][1].toArray()).toEqual(lab.position.toArray());

    // doneact after the 68-frame use clip and 2 frames: the station is still on.
    scheduler.advance(68 / 30 + 2 / 30 - 1.5 - 0.01);
    expect(lab.sprite.currentAnimation).not.toBe('proximity_loop');
    scheduler.advance(0.02);
    expect(lab.sprite.currentAnimation).toBe('proximity_loop');

    // Above MAGIC_PROTOTYPER_SPAWN_RABBIT_CHANCE no rabbit, but a magician's 0.25 still spawns one.
    vi.spyOn(Math, 'random').mockReturnValue(0.2);
    builder.ActivateCurrentResearchMachine({ name: 'torch' });
    scheduler.advance(1.5);
    expect(spawnPrefab).toHaveBeenCalledOnce();
    doer.addTag('magician');
    builder.ActivateCurrentResearchMachine({ name: 'torch' });
    scheduler.advance(1.5);
    expect(spawnPrefab).toHaveBeenCalledTimes(2);

    // A burnt station neither plays use nor spawns.
    lab.addTag('burnt');
    playOnce.mockClear();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    builder.ActivateCurrentResearchMachine({ name: 'torch' });
    scheduler.advance(3);
    expect(playOnce).not.toHaveBeenCalled();
    expect(spawnPrefab).toHaveBeenCalledTimes(2);
  } finally {
    dispose();
  }
});
