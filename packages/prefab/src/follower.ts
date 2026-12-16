import { Vector3 } from 'three';
import {
  prefabDisplay,
  type ArchiveSpriteCommands,
  type FollowedSymbol,
  type SpriteState,
} from '@dontstarve-web/display';
import { createMemo, createSignal, type Signal } from '@dontstarve-web/signals';
import type { PrefabInstance } from './prefabInstance';

/** What the Follower reads of its own entity and of the one it follows. */
type FollowerEntity = Pick<
  PrefabInstance<ArchiveSpriteCommands, object>,
  'prefab' | 'transform' | 'sprite' | 'onRemove' | 'entityParent' | 'setPosition'
>;

let nextId = 0;

/**
 * inst.Follower, once AddFollower made it: the engine component that keeps an entity at a symbol of another one's
 * AnimState. It is not the `follower` component (components/follower.lua), which holds a leader.
 *
 * It only declares what the entity follows; the target's display draws it there. The entity's SetFinalOffset, SetScale,
 * Show / Hide and facing are read from its own sprite. The engine also moves the entity's Transform each frame; here the
 * entity stays where it is until StopFollowing, so its light and sounds do not move with the symbol. Following does not
 * parent: an entity that goes with its target is also its child (AddChild), as in Lua.
 */
export class Follower {
  private readonly inst: FollowerEntity;
  private readonly key: string;
  private following?: {
    readonly target: FollowerEntity;
    readonly layered: boolean;
    readonly symbol: Signal<FollowedSymbol>;
    stop(): void;
  };

  constructor(inst: FollowerEntity) {
    this.inst = inst;
    this.key = `${inst.prefab}:follower-${nextId++}`;
  }

  /**
   * Follower:FollowSymbol(guid, symbol, x, y, z, layered, ownFacing, frameBegin, frameEnd). The offset is in animation
   * pixels in the symbol's space; the flat art has no depth, so z is ignored. `layered` draws the entity inside the
   * target, right after that symbol's art and in its transform; otherwise it only takes the symbol's position. Without
   * `frameBegin` every frame of the symbol is followed, and `frameEnd` defaults to the one after it.
   */
  FollowSymbol(
    target: FollowerEntity,
    symbol: string,
    x = 0,
    y = 0,
    _z = 0,
    layered = false,
    ownFacing = false,
    frameBegin?: number,
    frameEnd?: number,
  ): void {
    const frames = frameBegin === undefined ? undefined : ([frameBegin, frameEnd ?? frameBegin + 1] as const);
    const followed: FollowedSymbol = { symbol, x, y, ownFacing, ...(frames ? { frames } : {}) };
    const current = this.following;
    // Another symbol of the same target, or another offset: the entity's clip plays on.
    if (current?.target === target && current.layered === layered) {
      current.symbol.set(followed);
      return;
    }
    this.detach();
    const { inst, key } = this;
    const declared = createSignal(followed);
    const json = inst.sprite.sprite;
    const active = createMemo(() => json.get().visible !== false);
    const display = prefabDisplay(inst.transform.model);
    target.sprite.attachFx(key, {
      // Without a display it only plays clips (plainClips), which a SpriteState declares.
      ...(display ? { sprite: inst.sprite, display } : { sprite: inst.sprite as SpriteState }),
      active,
      sortLayer: json.value.behindFoot ? 0 : 2,
      follow: { layered, symbol: declared },
    });
    // The engine detaches a follower when either entity goes.
    const stops = [target.onRemove(() => this.detach()), inst.onRemove(() => this.detach())];
    this.following = {
      target,
      layered,
      symbol: declared,
      stop: () => {
        stops.forEach(stop => stop());
        target.sprite.detachFx(key);
        active.dispose();
      },
    };
  }

  /** Follower:SetOffset(x, y, z); nothing without a target. */
  SetOffset(x: number, y: number, _z = 0): void {
    const symbol = this.following?.symbol;
    symbol?.set({ ...symbol.value, x, y });
  }

  /** Follower:StopFollowing(): the entity stays where the symbol last was. */
  StopFollowing(): void {
    const { following, inst } = this;
    if (!following) {
      return;
    }
    const { target } = following;
    const { symbol, x, y, frames } = following.symbol.value;
    const point = new Vector3();
    const found = prefabDisplay(target.transform.model)?.getSymbolPosition(symbol, x, y, point, frames);
    this.detach();
    if (found) {
      if (inst.entityParent !== target) {
        target.transform.model.updateWorldMatrix(true, false);
        target.transform.model.localToWorld(point);
      }
      inst.setPosition(point.x, point.y, point.z);
    }
  }

  private detach(): void {
    const { following } = this;
    this.following = undefined;
    following?.stop();
  }
}
