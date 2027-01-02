import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import * as THREE from 'three';
import {
  createEffect,
  createMemo,
  createRenderEffect,
  createSignal,
  LazySignal,
  watchSignal,
  type ReadonlySignal,
} from '@dontstarve-web/signals';
import type { ArchiveSpriteCommands, SpriteJson, SpriteState } from './spriteState';
import { smallHash, type ResolvedSprite } from '@dontstarve-web/animation/animationAssets';
import { SharedFramePlayer, type SharedArchiveFrames } from '@dontstarve-web/animation/archiveSprite';
import type { CompositeSpriteFrame, SymbolFrames } from '@dontstarve-web/animation/sprite';
import type { ArchiveSpriteSource } from './displayEngine';
import type { PrefabDisplay } from './prefabDisplay';
import { FollowerFxSlot } from './followerFx';
import type { VfxJson } from './vfx';
import { SPRITE_SCALE } from '@dontstarve-web/animation/units';

/** An effect the prefab declares for an entity, drawn with its owner and shown while `active`; fire on a burning item is one. */
interface FxOptions {
  readonly active: ReadonlySignal<boolean>;
  /** Ordered at the owner's foot point: after the owner (2) or behind it (0). */
  readonly sortLayer: number;
  /** The pointer finds the effect itself, such as an item on a table: it is drawn by its own display, not its owner's. */
  readonly picked?: boolean;
  /** Background children keep their declared render order rather than joining billboard sorting. */
  readonly background?: boolean;
  /**
   * The effect follows a symbol of the owner, as its Follower declares. Layered, its frame is merged into the owner's
   * right after that symbol's art, in the symbol's transform. Otherwise it is drawn at the symbol's position alone,
   * before or after all of the owner's art, and not drawn while the owner's frame has no such symbol.
   */
  readonly follow?: {
    readonly layered: boolean;
    readonly symbol: ReadonlySignal<FollowedSymbol>;
    /** Borrowed point in the owner's root frame, delivered even for hidden and layered followers. */
    readonly onPosition?: (point: ReadonlyVector3) => void;
  };
}

/** Follower:FollowSymbol's symbol, its offset in the symbol's space, and which of its frames are followed. */
export interface FollowedSymbol {
  readonly symbol: string;
  readonly x: number;
  readonly y: number;
  /** Whether the follower keeps its own facing rather than taking the owner's. */
  readonly ownFacing: boolean;
  readonly frames?: SymbolFrames;
}

const UNFACED: ReadonlySignal<number | undefined> = { get: () => undefined, value: undefined };

/** Whether the effect is drawn in its own facing whatever its owner's. */
const keepsFacing = (fx: FxJson): boolean =>
  fx.follow?.symbol.value.ownFacing === true || fx.display?.isNoFaced === true;

/** An effect entity drawn by its own display (including children that unload with their tile); its tags and persistence belong to its instance. */
export type DisplayedFxJson = FxOptions & { readonly sprite: ArchiveSpriteCommands; readonly display: PrefabDisplay };

/**
 * An effect whose sprite declared `plainClips`: it has no display of its own and is drawn from the frames every effect
 * of that archive shares, in the archive's plain appearance, as a part of its owner's art.
 */
export type SharedFxJson = FxOptions & {
  readonly sprite: Pick<SpriteState, 'sprite' | 'finish' | 'settleUndrawn'>;
  readonly display?: undefined;
};

/**
 * An effect whose sprite declared `vfx`: an entity with a VFXEffect and no AnimState. Its particles are emitted at the symbol
 * it follows, on a follower that is not layered.
 */
export type VfxFxJson = FxOptions & { readonly sprite: Pick<SpriteState, 'sprite'>; readonly display?: undefined };

export type FxJson = DisplayedFxJson | SharedFxJson;

/** The particles of a VFX entity, which follow a symbol. */
const followedVfx = (fx: FxJson): VfxJson | undefined =>
  fx.follow && !fx.follow.layered && !fx.display ? fx.sprite.sprite.value.vfx : undefined;

/**
 * Whether the owner draws the effect's frame as a part of its own art: one that only plays clips, a layered follower,
 * and any billboard standing with an owner that is one. Flat art, background art and particles are not in that plane.
 */
function isMerged(fx: FxJson, ownerTakesChildren: boolean): boolean {
  const { plainClips, billboard, ground, background } = fx.sprite.sprite.value;
  if (plainClips || fx.follow?.layered) {
    return true;
  }
  const stands = billboard === true && ground === undefined && !background && !fx.background;
  return fx.display !== undefined && stands && !fx.picked && ownerTakesChildren;
}

/** The shared frames an effect that only plays clips is drawn from; any other is drawn from its own display. */
function sharedFrames(fx: FxJson): ArchiveSpriteSource | undefined {
  const art = fx.sprite.sprite.value.plainClips;
  if (art && fx.display) {
    throw new Error('A plain-clip effect is merged from shared frames and takes no display of its own');
  }
  if (!art && !fx.display && !followedVfx(fx) && !(fx.follow?.onPosition && fx.sprite.sprite.value.clip.none)) {
    throw new Error('An effect that is not a plain-clip or VFX follower is drawn by its own display');
  }
  return art;
}

/** A child's frame where it stands under its owner, with what its AnimState declares of the whole entity. */
function childFrame(fx: FxJson, json: SpriteJson, sprites: readonly ResolvedSprite[]): CompositeSpriteFrame {
  const root = fx.display?.model;
  const [scaleX, scaleY] = fx.display?.artScale ?? plainScale(json.animScale);
  const height = root ? fx.display!.visualHeight * root.scale.y : 0;
  const followed = fx.follow?.symbol.value;
  return {
    sprites,
    child: {
      behind: fx.sortLayer < 1,
      // A follower's root is moved to the symbol it follows.
      position: !root || followed ? [0, height, 0] : [root.position.x, root.position.y + height, root.position.z],
      scale: root ? [scaleX * root.scale.x, scaleY * root.scale.y] : [scaleX, scaleY],
      symbol: followed && {
        symbol: smallHash(followed.symbol),
        x: followed.x,
        y: followed.y,
        frames: followed.frames,
      },
    },
    lightOverride: json.lightOverride,
  };
}

/** The scale of shared frames, which have no sprite of their own. */
const plainScale = ([x, y]: readonly [number, number] = [1, 1]) => [SPRITE_SCALE * x, -SPRITE_SCALE * y] as const;

const isShared = (fx: FxJson): fx is SharedFxJson => fx.display === undefined;
const isDisplayed = (fx: FxJson): fx is DisplayedFxJson => fx.display !== undefined;

export interface FxRenderEntry {
  readonly object: THREE.Group;
  readonly footPosition: ReadonlyVector3;
  readonly cameraDepth: number;
  readonly sortLayer: number;
}

interface Attached {
  readonly fx: FxJson;
  /** Whether the owner's billboard draws the effect's frame in its own. */
  readonly merged: boolean;
  /** The playback of a shared-frame follower. */
  readonly follower?: SharedFrameFollower;
  /** The particles of a VFX follower. */
  readonly particles?: FollowerFxSlot;
  /** The parent its own display's model had before, such as the scene, and has again once detached. */
  readonly home?: THREE.Object3D;
  /** The depth offset its own sprite declared before it was drawn after its owner. */
  readonly depthOffset?: boolean;
  enabled: boolean;
  stop(): void;
  /**
   * Where a follower that is not layered is drawn: a node under the owner, at the symbol while it is found. For a merged
   * effect with a display, the hidden node its light stands at.
   */
  readonly node?: THREE.Object3D;
  /** A billboard effect ordered at the owner's foot: its entry, listed while the effect is shown under the owner. */
  readonly sorted?: { readonly entry: FxRenderEntry; readonly shown: ReadonlySignal<boolean> };
}

/** Writes a symbol's point in the owner's root frame; false when the drawn frame has no such symbol. */
type SymbolPosition = (symbol: string, x: number, y: number, target: THREE.Vector3, frames?: SymbolFrames) => boolean;

const NO_ENTRIES: readonly FxRenderEntry[] = Object.freeze([]);
const NO_PARTS: readonly ResolvedSprite[] = Object.freeze([]);

/**
 * A shared-frame follower's playback, from its sprite json as a display would draw it: a clip played or looped from
 * its start, nothing while no clip plays, and its transition settled while the follower sleeps. Until the archive's
 * frames have loaded it draws nothing and settles what it is asked to play, as a display whose art is loading does: the
 * frames, once loaded, draw the clip it settled into and replay nothing.
 */
class SharedFrameFollower {
  private player?: SharedFramePlayer;
  private readonly json: ReturnType<typeof watchSignal<SpriteJson>>;
  private readonly stops: (() => void)[] = [];
  private disposed = false;
  private readonly fx: SharedFxJson;
  /** The clip the player was last given, as the sprite json declared it. */
  private playing?: SpriteJson['clip'];
  /** How many of the json's queued clips were taken for `playing`, and those still waiting for the player. */
  private queued = 0;
  private readonly waiting: { readonly name: string; readonly loop: boolean }[] = [];
  /** Whether the player is still drawing a clip that has to end before the queue moves. */
  private drawingPass = false;
  readonly loaded: Promise<void>;

  constructor(fx: SharedFxJson, art: ArchiveSpriteSource, loaded: () => void) {
    this.fx = fx;
    this.json = watchSignal(fx.sprite.sprite, stop => this.stops.push(stop));
    const frames = art.frames?.();
    if (!frames) {
      throw new Error('A shared-frame follower needs an archive source with shared frames');
    }
    const start = (shared: SharedArchiveFrames) => {
      if (this.disposed) {
        return;
      }
      stopSettling?.();
      this.player = new SharedFramePlayer(shared);
      // The clip follows each json the entity writes in the same task, as a display's sprite does.
      this.stops.push(createRenderEffect(() => this.apply(this.json.get())));
      loaded();
    };
    let stopSettling: (() => void) | undefined;
    if (frames instanceof Promise) {
      // Nothing is drawn while the frames load: a one-shot completes at once and what is queued becomes the clip, so no
      // completion waits on the request.
      stopSettling = createRenderEffect(() => {
        const { clip, queue } = this.json.get();
        if (queue.length > 0 || (!clip.loop && !clip.finished && !clip.none)) {
          this.fx.sprite.settleUndrawn();
        }
      });
      this.stops.push(stopSettling);
      this.loaded = frames.then(start, (error: unknown) => {
        if (!this.disposed) {
          console.error('Unable to load the frames of a composited follower', error);
        }
      });
    } else {
      start(frames);
      this.loaded = Promise.resolve();
    }
  }

  private apply(json: SpriteJson): void {
    const player = this.player!;
    if (json.status !== 'active') {
      // Asleep, nothing is drawn: the transition ends in its completion state, as a released sprite's does.
      if (json.status === 'asleep') {
        this.fx.sprite.settleUndrawn();
      }
      return;
    }
    const { clip } = json;
    if (clip !== this.playing) {
      this.playing = clip;
      this.queued = 0;
      this.waiting.length = 0;
      if (clip.none) {
        this.drawingPass = false;
        player.clear();
      } else {
        this.drawingPass = true;
        player.play(clip.name, clip.loop, () => {
          this.fx.sprite.finish(clip);
          this.advance();
        });
        if (clip.finished && !clip.loop) {
          player.settle();
        }
      }
    }
    // AnimState:PushAnimation: queued clips play once the current one-shot ends, or a loop ends its pass.
    for (; this.queued < json.queue.length; this.queued++) {
      const entry = json.queue[this.queued];
      const idle = this.waiting.length === 0;
      this.waiting.push(entry);
      if (!idle || clip.none) {
        continue;
      }
      if (!this.drawingPass) {
        this.advance();
      } else {
        player.endAfterPass(() => this.advance());
      }
    }
  }

  /** The player ended what it drew: the next queued clip plays, completing in turn if it does not loop. */
  private advance(): void {
    const next = this.waiting.shift();
    if (!next) {
      this.drawingPass = false;
      return;
    }
    this.drawingPass = true;
    this.player!.play(next.name, next.loop, () => this.advance());
    if (next.loop && this.waiting.length > 0) {
      this.player!.endAfterPass(() => this.advance());
    }
  }

  get isRemoved(): boolean {
    return this.disposed || this.json.value.status === 'removed';
  }

  update(dt: number): void {
    if (!this.isRemoved && this.json.value.status === 'active') {
      this.player?.update(dt);
    }
  }

  get sprites(): readonly ResolvedSprite[] {
    return this.player?.sprites ?? NO_PARTS;
  }

  dispose(): void {
    this.disposed = true;
    for (const stop of this.stops) {
      stop();
    }
  }
}

/**
 * Shows each declared effect as a child of its owner's model, as DST adds `fx` with AddChild: it follows the owner's
 * position, and it is in the scene only while the owner is. Each billboard display applies the camera facing.
 * Declaring a different effect for a key, or none, takes the old one away; the effect's own sprite stays with the prefab
 * that made it.
 */
export class FxAttachments {
  private readonly owner: THREE.Group;
  /** The facing the owner is drawn in. */
  private readonly ownerFacing: ReadonlySignal<number | undefined>;
  private readonly attached = new Map<string, Attached>();
  /** The attached effects that order at the owner's foot, whether shown now or not. */
  private readonly sorted = createSignal<readonly Attached[]>([]);
  private readonly changed: () => void;
  private readonly symbolPosition: SymbolPosition;
  private readonly takesChildren: () => boolean;
  private readonly point = new THREE.Vector3();
  /**
   * How many followers sample a symbol's position, which the owner's drawn turn to the camera decides. No signal
   * until the first one.
   */
  readonly placedFollowers = new LazySignal(0);
  /** Entries for the effects shown under the owner now, ordered with it. */
  readonly renderEntries = createMemo(() => {
    let entries: FxRenderEntry[] | undefined;
    for (const { sorted } of this.sorted.get()) {
      if (sorted!.shown.get()) {
        (entries ??= []).push(sorted!.entry);
      }
    }
    return entries ?? NO_ENTRIES;
  });

  constructor(
    owner: THREE.Group,
    changed: () => void = () => {},
    ownerFacing: ReadonlySignal<number | undefined> = UNFACED,
    symbolPosition: SymbolPosition = () => false,
    /** Whether the owner draws a billboard of its own, which its children's art can be a part of. */
    takesChildren: () => boolean = () => false,
  ) {
    this.owner = owner;
    this.ownerFacing = ownerFacing;
    this.changed = changed;
    this.symbolPosition = symbolPosition;
    this.takesChildren = takesChildren;
  }

  apply(declared: ReadonlyMap<string, FxJson> | undefined): void {
    let compositesChanged = false;
    for (const [key, entry] of [...this.attached]) {
      if (declared?.get(key) === entry.fx && entry.merged === isMerged(entry.fx, this.takesChildren())) {
        continue;
      }
      compositesChanged ||= entry.merged;
      this.detach(key, entry);
    }
    for (const [key, fx] of declared ?? []) {
      if (!this.attached.has(key)) {
        compositesChanged = this.attach(key, fx).merged || compositesChanged;
      }
    }
    if (compositesChanged) {
      this.changed();
    }
  }

  private attach(key: string, fx: FxJson): Attached {
    const stops: (() => void)[] = [];
    // The watched signals own the effect and memo that read them: stopping the bridges stops those too.
    const active = watchSignal(fx.active, stop => stops.push(stop));
    let follower: SharedFrameFollower | undefined;
    let particles: FollowerFxSlot | undefined;
    let home: THREE.Object3D | undefined;
    const depthOffset = fx.sprite.sprite.value.depthOffset === true;
    let sorted: Attached['sorted'];
    // The json chooses: a shared follower has its art, and every other effect its display.
    const merged = isMerged(fx, this.takesChildren());
    const art = sharedFrames(fx);
    const vfx = followedVfx(fx);
    // Layered art is composited, but a displayed follower still needs a scene transform for its own light.
    const node = (fx.follow && (vfx || fx.display)) || (merged && fx.display) ? new THREE.Object3D() : undefined;
    if (node) {
      // Hidden until the owner's next frame finds the symbol.
      node.visible = false;
      node.name = fx.follow ? 'symbol-follower' : 'merged-child';
    }
    if (vfx && node) {
      particles = new FollowerFxSlot(node, vfx, this.owner.name || 'a sprite');
      stops.push(() => particles!.dispose());
    } else if (art && isShared(fx)) {
      follower = new SharedFrameFollower(fx, art, () => this.changed());
      stops.push(() => follower!.dispose());
    } else if (isDisplayed(fx)) {
      const model = fx.display.model;
      home = model.parent ?? fx.display.wakeParent;
      if (!fx.background && !merged) {
        const status = watchSignal(fx.display.status, stop => stops.push(stop));
        // Under the owner while enabled, until its own display sleeps or is removed.
        const shown = createMemo(() => active.get() && status.get() === 'active');
        stops.push(() => shown.dispose());
        const entry = { object: model, footPosition: this.owner.position, cameraDepth: 0, sortLayer: fx.sortLayer };
        sorted = { entry, shown };
      }
      if (fx.follow) {
        const { display } = fx;
        const { symbol } = fx.follow;
        const followed = watchSignal(symbol, stop => stops.push(stop));
        const inherited = createMemo(() => (followed.get().ownFacing ? undefined : this.ownerFacing.get()));
        display.followOwnerFacing(inherited);
        stops.push(() => {
          display.followOwnerFacing(undefined);
          inherited.dispose();
        });
      }
      // A billboard effect is drawn under the owner, so its own display takes no foot order of its own.
      fx.display.setAttachedAsFx(true, merged);
      // The root is the effect instance's transform: it stays where the instance put it under its owner (entity:SetParent
      // and a local Transform:SetPosition, as the boat's plank), at the owner's origin unless set.
      // Drawn after its owner on the owner's foot: a batched instance of it takes that sort layer too.
      // A follower declares its own SetFinalOffset.
      if (!merged && !node && fx.sortLayer > 1) {
        fx.sprite.setDepthOffset(true);
      }
    }
    const entry: Attached = {
      fx,
      merged,
      follower,
      particles,
      home,
      depthOffset,
      node,
      enabled: false,
      stop: () => {
        for (const stop of stops) {
          stop();
        }
      },
      sorted,
    };
    if (isDisplayed(fx)) {
      if (node) {
        node.add(fx.display.model);
      } else if (merged) {
        fx.display.model.removeFromParent();
      }
    }
    this.attached.set(key, entry);
    if (fx.follow?.onPosition) {
      this.placedFollowers.set(this.placedFollowers.value + 1);
    }
    if (sorted) {
      this.sorted.set([...this.sorted.value, entry]);
    }
    createEffect(() => {
      const enabled = active.get();
      const toggled = enabled !== entry.enabled;
      entry.enabled = enabled;
      if (merged) {
        this.changed();
      }
      const object = node ?? (!merged ? fx.display?.model : undefined);
      if (fx.follow && node && toggled && !fx.follow.onPosition) {
        this.placedFollowers.set(this.placedFollowers.value + (enabled ? 1 : -1));
      }
      if (enabled && object) {
        this.owner.add(object);
      } else {
        object?.removeFromParent();
      }
    });
    return entry;
  }

  private detach(key: string, entry: Attached): void {
    if (entry.sorted) {
      this.sorted.set(this.sorted.value.filter(other => other !== entry));
    }
    const { fx, merged, node, home } = entry;
    if (isDisplayed(fx)) {
      fx.display.setAttachedAsFx(false);
    }
    entry.stop();
    if (fx.follow && (fx.follow.onPosition || (node && entry.enabled))) {
      this.placedFollowers.set(this.placedFollowers.value - 1);
    }
    node?.removeFromParent();
    if (isDisplayed(fx)) {
      if (!merged && !node && fx.sortLayer > 1) {
        fx.sprite.setDepthOffset(entry.depthOffset === true);
      }
      const { display } = fx;
      // Its prefab may have mounted it elsewhere since.
      const { parent } = display.model;
      if (!parent || parent === node || parent === this.owner) {
        display.model.removeFromParent();
        if (home && !display.isRemoved) {
          display.mount(home);
        }
      }
    }
    this.attached.delete(key);
  }

  get hasComposites(): boolean {
    return [...this.attached.values()].some(({ merged }) => merged);
  }

  /** Settles once the shared frames and the particle textures of the attached followers have loaded. */
  framesLoaded(): Promise<unknown> {
    return Promise.all(
      [...this.attached.values()].map(({ follower, particles }) => follower?.loaded ?? particles?.loaded),
    );
  }

  compositeFrames(): readonly CompositeSpriteFrame[] {
    return [...this.attached.values()].flatMap(({ fx, merged, follower, enabled }): CompositeSpriteFrame[] => {
      if (!enabled || !merged || (follower ? follower.isRemoved : !fx.display || fx.display.isRemoved)) {
        return [];
      }
      const json = fx.sprite.sprite.value;
      const { animScale, lightOverride } = json;
      const sprites = follower ? follower.sprites : (fx as DisplayedFxJson).display.resolveFrame();
      // With nothing to draw, the owner stays in the shared batches.
      if (sprites.length === 0) {
        return [];
      }
      if (!fx.follow?.layered) {
        return json.visible === false ? [] : [childFrame(fx, json, sprites)];
      }
      const { symbol, x, y, frames } = fx.follow.symbol.value;
      return [
        {
          sprites,
          symbol: smallHash(symbol),
          symbolFrames: frames,
          offset: [x, y] as const,
          ownFacing: keepsFacing(fx),
          scale: animScale,
          lightOverride,
        },
      ];
    });
  }

  update(dt: number): void {
    for (const { fx, merged, follower, particles, node, enabled } of this.attached.values()) {
      const follow = fx.follow;
      if (follow && (follow.onPosition || (enabled && node))) {
        // After the owner's own animation update, as the engine places a Follower.
        const { symbol, x, y, frames } = follow.symbol.value;
        const found = symbol !== '' && this.symbolPosition(symbol, x, y, this.point, frames);
        if (found || symbol === '') {
          if (!found) {
            this.point.set(0, 0, 0);
          }
          follow.onPosition?.(this.point);
        }
        if (node) {
          // The layered art is already in the composite. Its hidden scene node carries its own light.
          node.visible = found && !merged;
          if (found) {
            node.position.copy(this.point);
            if (isDisplayed(fx)) {
              node.position.sub(fx.display.model.position);
            }
          }
        }
      }
      if (!enabled) {
        continue;
      }
      if (particles) {
        particles.update(dt);
        continue;
      }
      if (isShared(fx)) {
        follower?.update(dt);
        continue;
      }
      fx.display.update(dt);
    }
  }

  dispose(): void {
    for (const [key, entry] of [...this.attached]) {
      this.detach(key, entry);
    }
    this.renderEntries.dispose();
  }
}
