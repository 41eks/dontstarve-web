import { Vector3 } from 'three';
import { createMemo, createSignal, readonlySignal, type Memo, type Signal } from '@dontstarve-web/signals';
import { prefabDisplay, type PrefabStatus, type SpriteState } from '@dontstarve-web/display';
import { PrefabInstance, type EventEntity } from './prefabInstance';
import type { Follower, FollowerEntity } from './follower';

// A child is shown for as long as it has its parent; leaving it takes the declaration away.
const SHOWN = readonlySignal(createSignal(true));
let nextId = 0;

/**
 * What Burnable spawns on a burning or smoldering entity: a fire, or its smoke. The engine draws a child entity at its
 * parent and sleeps it with it, so AddChild attaches this one's display to its parent's until AddFollower, whose
 * Follower draws it at the symbol instead. The entity it is on decides its sleep: its definition is `alwaysActive`.
 */
export class FireInstance extends PrefabInstance {
  private readonly followed: Signal<FollowerEntity | undefined>;
  private readonly host: Signal<PrefabInstance | undefined>;
  private readonly hostStatus: Memo<PrefabStatus>;
  private readonly drawKey: string;
  private drawnBy?: PrefabInstance;

  constructor(prefab: string, sprite: SpriteState) {
    const followed = createSignal<FollowerEntity | undefined>(undefined);
    const host = createSignal<PrefabInstance | undefined>(undefined);
    const hostStatus = createMemo<PrefabStatus>(() => (followed.get() ?? host.get())?.status.get() ?? 'active');
    super(prefab, sprite, undefined, hostStatus);
    this.followed = followed;
    this.host = host;
    this.hostStatus = hostStatus;
    this.drawKey = `${prefab}:${nextId++}`;
  }

  // conventions-allow instance-method: the engine's entity:SetParent, which AddChild and RemoveChild call
  override get entityParent(): EventEntity | undefined {
    return super.entityParent;
  }
  override set entityParent(parent: EventEntity | undefined) {
    super.entityParent = parent;
    const owner = parent as PrefabInstance | undefined;
    this.drawUnder(this.Follower ? undefined : owner);
    this.host.set(owner);
    this.transform.parentMoved();
  }

  // conventions-allow instance-method: the engine's entity:AddFollower
  override AddFollower(): Follower {
    this.drawUnder(undefined);
    const follower = super.AddFollower();
    follower.onFollowing = target => this.followed.set(target);
    return follower;
  }

  /** Transform:GetWorldPosition, of a child too. */
  // conventions-allow instance-method: overrides the engine's Transform query, which has no Lua function
  override getPosition(): Vector3 {
    const parent = this.Follower ? undefined : this.host?.value;
    if (!parent) {
      return super.getPosition();
    }
    return this.worldPoint
      .copy(this.transform.position)
      .multiply(parent.scale)
      .applyQuaternion(parent.transform.model.quaternion)
      .add(parent.getPosition());
  }
  private readonly worldPoint = new Vector3();

  // conventions-allow instance-method: overrides EntityScript:Remove to dispose the status memo
  override remove(): void {
    super.remove();
    this.hostStatus.dispose();
  }

  /** Draws it over `owner`, as a part of its art, or no longer. */
  // conventions-allow instance-method: what the engine does natively for a child entity
  private drawUnder(owner: PrefabInstance | undefined): void {
    if (owner === this.drawnBy) {
      return;
    }
    this.drawnBy?.sprite.detachFx(this.drawKey);
    this.drawnBy = owner;
    const display = prefabDisplay(this.transform.model);
    if (owner && display) {
      owner.sprite.attachFx(this.drawKey, {
        sprite: this.sprite,
        display,
        active: SHOWN,
        sortLayer: 2,
        inOwnerArt: true,
      });
    }
  }
}
