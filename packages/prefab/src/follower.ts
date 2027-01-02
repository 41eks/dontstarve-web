import { Quaternion, Vector3 } from 'three';
import {
  prefabDisplay,
  type ArchiveSpriteCommands,
  type FollowedSymbol,
  type SpriteState,
} from '@dontstarve-web/display';
import { createMemo, createSignal, type Signal } from '@dontstarve-web/signals';
import type { PrefabInstance } from './prefabInstance';
import type { ReadonlyVector3 } from './transform';

/** What the Follower reads of its own entity and of the one it follows. */
export type FollowerEntity = Pick<
  PrefabInstance<ArchiveSpriteCommands, object>,
  'components' | 'prefab' | 'transform' | 'sprite' | 'status' | 'onRemove' | 'entityParent' | 'setPosition'
>;

let nextId = 0;
const inverseRotation = new Quaternion();

/** Convert through the entity's logical parents, which may differ from its display's attachment nodes. */
function localToWorld(entity: FollowerEntity, point: Vector3): Vector3 {
  const { model } = entity.transform;
  point.multiply(model.scale).applyQuaternion(model.quaternion).add(model.position);
  return entity.entityParent ? localToWorld(entity.entityParent, point) : point;
}

/**
 * AnimState:GetSymbolPosition(symbol, 0, 0, 0): writes the symbol's world point in the drawn frame; false while the frame
 * has no such symbol or the art is not drawn.
 */
export function GetSymbolPosition(inst: FollowerEntity, symbol: string, target: Vector3): boolean {
  if (!prefabDisplay(inst.transform.model)?.getSymbolPosition(symbol, 0, 0, target)) {
    return false;
  }
  localToWorld(inst, target);
  return true;
}

function worldToLocal(entity: FollowerEntity, point: Vector3): Vector3 {
  if (entity.entityParent) {
    worldToLocal(entity.entityParent, point);
  }
  const { model } = entity.transform;
  return point.sub(model.position).applyQuaternion(inverseRotation.copy(model.quaternion).invert()).divide(model.scale);
}

/**
 * inst.Follower, once AddFollower made it: the engine component that keeps an entity at a symbol of another one's
 * AnimState. It is not the `follower` component (components/follower.lua), which holds a leader.
 *
 * The target's display supplies the symbol position after sampling its animation. Follower writes the entity's Transform
 * through its owner; display uses the same sample for its art. Lua reads that Transform before StopFollowing
 * (daywalker_pillar.lua:228–231), and a hidden proxy can follow an empty symbol (wormlight.lua:258–260).
 * Following and entity:SetParent are separate operations (wagdrone_projectile.lua:155–160).
 */
export class Follower {
  private readonly inst: FollowerEntity;
  private readonly key: string;
  private readonly point = new Vector3();
  private readonly worldPoint = new Vector3();
  private following?: {
    readonly target: FollowerEntity;
    readonly layered: boolean;
    readonly symbol: Signal<FollowedSymbol>;
    stop(): void;
  };

  /** Told the entity it follows from now on, or that it follows none. */
  onFollowing?: (target: FollowerEntity | undefined) => void;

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
      this.updatePosition();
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
      picked: 'inventoryitem' in inst.components,
      follow: {
        layered,
        symbol: declared,
        onPosition: point => {
          if (this.following?.symbol === declared) {
            this.place(target, point);
          }
        },
      },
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
    this.onFollowing?.(target);
    this.updatePosition();
  }

  /** Follower:SetOffset(x, y, z); nothing without a target. */
  SetOffset(x: number, y: number, _z = 0): void {
    const symbol = this.following?.symbol;
    if (symbol) {
      symbol.set({ ...symbol.value, x, y });
      this.updatePosition();
    }
  }

  /** Follower:StopFollowing(): the entity stays where the symbol last was. */
  StopFollowing(): void {
    this.updatePosition();
    this.detach();
  }

  /** EntityScript:GetPosition reads a world point even when the follower has a logical parent. */
  getPosition(): Vector3 {
    const { inst } = this;
    return inst.entityParent
      ? localToWorld(inst.entityParent, this.worldPoint.copy(inst.transform.position))
      : inst.transform.model.position;
  }

  private updatePosition(): void {
    const following = this.following;
    if (!following) {
      return;
    }
    const { target } = following;
    const { symbol, x, y, frames } = following.symbol.value;
    if (symbol === '') {
      // Lua wormlight.lua:258–260: positional following works with a blank symbol.
      this.place(target, this.point.set(0, 0, 0));
    } else if (prefabDisplay(target.transform.model)?.getSymbolPosition(symbol, x, y, this.point, frames)) {
      this.place(target, this.point);
    }
  }

  /** The borrowed position is in the target's root frame. Only this callback writes the logical position. */
  private place(target: FollowerEntity, position: ReadonlyVector3): void {
    const { inst, point } = this;
    point.copy(position);
    if (inst.entityParent !== target) {
      localToWorld(target, point);
      if (inst.entityParent) {
        worldToLocal(inst.entityParent, point);
      }
    }
    // A parent may have moved even if this follower's local coordinates are identical.
    if (inst.entityParent || !point.equals(inst.transform.model.position)) {
      inst.setPosition(point.x, point.y, point.z);
    }
    if (inst.entityParent) {
      this.getPosition();
    }
  }

  private detach(): void {
    const { following } = this;
    this.following = undefined;
    following?.stop();
    if (following) {
      this.onFollowing?.(undefined);
    }
  }
}
