import * as THREE from 'three';
import { expect, it } from 'vitest';
import { PrefabDisplay, SpriteState, type ArchiveSpriteSource } from '@dontstarve-web/display';
import type { SharedArchiveFrames } from '../../animation/src/archiveSprite';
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
  const shown: string[] = [];
  let root: THREE.Object3D | undefined;
  const frames: SharedArchiveFrames = {
    clip: () => ({ frameRate: 10, frameCount: 4 }),
    frame: () => [],
    retainAtRoot: at => {
      root = at;
      return {
        sprite: { pass: { bindMembers() {} } } as never,
        show: (_, index) => shown.push(`${index}`),
        hide: () => shown.push('hide'),
        setScale: (x, y) => shown.push(`scale ${x} ${y}`),
        dispose() {},
      };
    },
  };
  const art = { frames: () => frames } as unknown as ArchiveSpriteSource;
  const flame = new PrefabInstance('flame', new SpriteState({ name: 'level1', billboard: true, plainClips: art }));
  return { symbols, target, display, flame, shown, node: () => root! };
}

it('takes the symbol position each frame, hides while the symbol is missing, and plays on when what it follows changes', async () => {
  const { symbols, target, display, flame, shown, node } = setup();
  flame.sprite.setAnimScale(0.5, 0.5);
  flame.AddFollower().FollowSymbol(target, 'fire_marker', 0, 1);
  await Promise.resolve();
  display.update(0.1);
  expect(node().position.toArray()).toEqual([1, 3, 0]);
  expect(shown).toEqual(['scale 0.5 0.5', '0', '1']);
  const declared = [...target.sprite.peekFx().values()];
  symbols.set('fire_marker', new THREE.Vector3(4, 5, 0));
  flame.Follower!.SetOffset(0, 0);
  display.update(0.1);
  expect(node().position.toArray()).toEqual([4, 5, 0]);
  flame.Follower!.FollowSymbol(target, 'hair');
  display.update(0.1);
  expect(shown.at(-1)).toBe('hide');
  symbols.set('hair', new THREE.Vector3());
  display.update(0);
  expect(shown.at(-1)).toBe('3');
  expect([...target.sprite.peekFx().values()]).toEqual(declared);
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
