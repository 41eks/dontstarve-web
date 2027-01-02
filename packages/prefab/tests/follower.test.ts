import * as THREE from 'three';
import { expect, it } from 'vitest';
import { PrefabDisplay, sampleLightLevel, SpriteState, type ArchiveSpriteSource } from '@dontstarve-web/display';
import type { SharedArchiveFrames } from '../../animation/src/archiveSprite';
import { smallHash, type ResolvedSprite } from '../../animation/src/animationAssets';
import { SPRITE_SCALE } from '../../animation/src/units';
import { FxAttachments } from '../../display/src/fxAttachments';
import { createEmptyEntity, PrefabInstance } from '../src/prefabInstance';

/** A target whose drawn frame has `symbols`, and an unparented plain-clip effect recording how it is drawn. */
function setup() {
  const symbols = new Map([['fire_marker', new THREE.Vector3(1, 2, 0)]]);
  const target = new PrefabInstance('nightlight', new SpriteState({ name: '', none: true }));
  target.setPosition(10, 0, 0);
  const display = new PrefabDisplay({
    root: target.transform.model,
    name: 'nightlight',
    art: { empty: true },
    sprite: target.sprite,
  });
  // The empty display draws no frame of its own: the symbols stand in for its sprite's.
  display.getSymbolPosition = (symbol, x, y, point) => {
    const found = symbols.get(symbol);
    if (found) {
      point.set(found.x + x, found.y + y, found.z);
    }
    return found !== undefined;
  };
  const frames: SharedArchiveFrames = {
    clip: () => ({ frameRate: 10, frameCount: 4 }),
    frame: (_, index) => [{ index } as unknown as ResolvedSprite],
  };
  const art = { frames: () => frames } as unknown as ArchiveSpriteSource;
  const flame = new PrefabInstance('flame', new SpriteState({ name: 'level1', billboard: true, plainClips: art }));
  return { symbols, target, display, flame };
}

it('takes the symbol position each frame, and plays on when what it follows changes', async () => {
  const { symbols, target, display, flame } = setup();
  const fx = new FxAttachments(new THREE.Group(), undefined, undefined, display.getSymbolPosition);
  const drawn = () =>
    fx.compositeFrames().map(({ sprites, child }) => [(sprites[0] as never as { index: number }).index, child]);
  flame.sprite.setAnimScale(0.5, 0.5);
  flame.AddFollower().FollowSymbol(target, 'fire_marker', 0, 1);
  fx.apply(target.sprite.peekFx());
  await Promise.resolve();
  fx.update(0.1);
  expect(flame.transform.position.toArray()).toEqual([11, 3, 0]);
  const at = (symbol: string, y = 0) => ({
    behind: false,
    position: [0, 0, 0],
    scale: [SPRITE_SCALE / 2, -SPRITE_SCALE / 2],
    symbol: { symbol: smallHash(symbol), x: 0, y, frames: undefined },
  });
  expect(drawn()).toEqual([[1, at('fire_marker', 1)]]);
  const declared = [...target.sprite.peekFx().values()];
  symbols.set('fire_marker', new THREE.Vector3(4, 5, 0));
  flame.Follower!.SetOffset(0, 0);
  fx.update(0.1);
  expect(flame.getPosition().toArray()).toEqual([14, 5, 0]);
  // Another symbol, which the drawn frame does not have: it stays where it was.
  flame.Follower!.FollowSymbol(target, 'hair');
  fx.update(0.1);
  expect(flame.getPosition().toArray()).toEqual([14, 5, 0]);
  expect(drawn()).toEqual([[3, at('hair')]]);
  expect([...target.sprite.peekFx().values()]).toEqual(declared);
  fx.dispose();
  display.dispose();
});

it('stays where the symbol was after StopFollowing, and lets go of a removed target', () => {
  const { target, display, flame } = setup();
  const follower = flame.AddFollower();
  follower.FollowSymbol(target, 'fire_marker');
  follower.StopFollowing();
  expect(flame.position.toArray()).toEqual([11, 2, 0]);
  expect(target.sprite.peekFx().size).toBe(0);
  follower.FollowSymbol(target, 'fire_marker');
  target.remove();
  // Following does not parent.
  expect(flame.isRemoved).toBe(false);
  follower.StopFollowing();
  expect(flame.position.toArray()).toEqual([11, 2, 0]);
  display.dispose();
});

it('draws an entity of the scene at the symbol, then leaves it in the scene where the symbol was', async () => {
  const { target, display, symbols } = setup();
  const scene = new THREE.Scene();
  scene.add(target.transform.model);
  const { instance: breath, display: drawn } = createEmptyEntity('shadow_breath');
  drawn.mount(scene);
  breath.setPosition(-5, 0, 3);
  const follower = breath.AddFollower();
  follower.FollowSymbol(target, 'fire_marker');
  await Promise.resolve();
  display.update(0.1);
  const point = () => {
    scene.updateMatrixWorld(true);
    return drawn.model.getWorldPosition(new THREE.Vector3()).toArray();
  };
  expect(point()).toEqual([11, 2, 0]);
  expect(drawn.isAttachedAsFx).toBe(true);
  symbols.set('fire_marker', new THREE.Vector3(3, 3, 0));
  follower.StopFollowing();
  await Promise.resolve();
  expect(drawn.model.parent).toBe(scene);
  expect(point()).toEqual([13, 3, 0]);
  expect(drawn.isAttachedAsFx).toBe(false);
  drawn.dispose();
  display.dispose();
});

it('keeps a layered follower and its light at the symbol through a different logical parent', async () => {
  const { target, display, symbols } = setup();
  const scene = new THREE.Scene();
  scene.add(target.transform.model);
  const parent = new PrefabInstance('parent', new SpriteState({ name: '', none: true }));
  parent.setPosition(20, 0, 0);
  const { instance, display: drawn } = createEmptyEntity('spark');
  instance.entityParent = parent;
  drawn.mount(scene);
  instance.light.set({ radius: 1, intensity: 1, colour: [1, 1, 1], falloff: 0.5 });
  instance.AddFollower().FollowSymbol(target, 'fire_marker', 0, 0, 0, true);
  await Promise.resolve();
  display.update(0);
  expect(instance.transform.position.toArray()).toEqual([-9, 2, 0]);
  expect(instance.getPosition().toArray()).toEqual([11, 2, 0]);
  expect(drawn.model.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([11, 2, 0]);
  expect(sampleLightLevel(new THREE.Vector3(11, 0, 0), new THREE.Vector3())).toBeCloseTo(1);

  symbols.set('fire_marker', new THREE.Vector3(5, 3, 2));
  display.update(0);
  expect(instance.getPosition().toArray()).toEqual([15, 3, 2]);
  expect(drawn.model.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([15, 3, 2]);
  expect(sampleLightLevel(new THREE.Vector3(11, 0, 0), new THREE.Vector3())).toBe(0);
  expect(sampleLightLevel(new THREE.Vector3(15, 0, 2), new THREE.Vector3())).toBeCloseTo(1);

  instance.remove();
  drawn.dispose();
  display.dispose();
  parent.remove();
});

it('updates a hidden transform-only follower of an empty symbol, as wormlight does', async () => {
  const { target, display } = setup();
  const proxy = new PrefabInstance('wormlight_light', new SpriteState({ name: '', none: true }));
  proxy.Hide();
  const follower = proxy.AddFollower();
  follower.FollowSymbol(target, '');
  await Promise.resolve();
  expect(proxy.position.toArray()).toEqual([10, 0, 0]);
  target.setPosition(30, 0, 6);
  display.update(0);
  expect(proxy.position.toArray()).toEqual([30, 0, 6]);
  follower.StopFollowing();
  target.setPosition(40, 0, 6);
  display.update(0);
  expect(proxy.position.toArray()).toEqual([30, 0, 6]);
  proxy.remove();
  display.dispose();
});
