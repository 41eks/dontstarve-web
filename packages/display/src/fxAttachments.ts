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
import {
  SharedFramePlayer,
  type SharedArchiveFrames,
  type SharedFrameInstance,
} from '@dontstarve-web/animation/archiveSprite';
import type { CompositeSpriteFrame, SymbolFrames } from '@dontstarve-web/animation/sprite';
import type { ArchiveSpriteSource } from './displayEngine';
import type { PrefabDisplay } from './prefabDisplay';
import { FollowerFxSlot } from './followerFx';
import type { VfxJson } from './vfx';
import { ListedInstance } from './displaySprites';
import type { InstancedSprite } from '@dontstarve-web/animation/instancedArchiveSprites';

/** An effect the prefab declares for an entity, drawn with its owner and shown while `active`; fire on a burning item is one. */
interface FxOptions {
  readonly active: ReadonlySignal<boolean>;
  /** Ordered at the owner's foot point: after the owner (2) or behind it (0). */
  readonly sortLayer: number;
  /**
   * A child billboard standing with its owner, such as a fire: its frame is a part of its owner's art, before or after
   * all of it, rather than a sprite sorted against it. An owner that is not itself a billboard with art does not take it.
   */
  readonly inOwnerArt?: boolean;
  /** Background children keep their declared render order rather than joining billboard sorting. */
  readonly background?: boolean;
  /**
   * The effect follows a symbol of the owner, as its Follower declares. Layered, its frame is merged into the owner's
   * right after that symbol's art, in the symbol's transform. Otherwise it is drawn on its own at the symbol's position
   * alone, ordered at the owner's foot, and not drawn while the owner's frame has no such symbol.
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
 * of that archive shares, in the archive's plain appearance. A merged effect's parts join its owner's billboard; a
 * billboard drawn after its owner on the owner's foot is an instance in the shared batches at the owner's origin, or at
 * the symbol it follows.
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
 * The display's choice: an effect that only plays clips is drawn from shared frames, merged into its owner when
 * merged and batched at its owner's origin or followed symbol when it is a billboard drawn after its owner; anything else
 * is drawn by its own display.
 */
function sharedFrames(fx: FxJson, merged: boolean): ArchiveSpriteSource | undefined {
  const art = merged || (!fx.background && fx.sortLayer > 1) ? fx.sprite.sprite.value.plainClips : undefined;
  if (art && fx.display) {
    throw new Error('A plain-clip follower is merged from shared frames and takes no display of its own');
  }
  if (!art && !fx.display && !followedVfx(fx) && !(fx.follow?.onPosition && fx.sprite.sprite.value.clip.none)) {
    throw new Error('An effect that is not a plain-clip or VFX follower is drawn by its own display');
  }
  return art;
}

/** A child's frame where its root stands under its owner, with what its AnimState declares of the whole entity. */
function childFrame(fx: FxJson, json: SpriteJson, sprites: readonly ResolvedSprite[]): CompositeSpriteFrame {
  const root = fx.display?.model;
  const [scaleX, scaleY] = json.animScale ?? [1, 1];
  return {
    sprites,
    child: {
      behind: fx.sortLayer < 1,
      position: root ? [root.position.x, root.position.y, root.position.z] : [0, 0, 0],
      scale: root ? [scaleX * root.scale.x, scaleY * root.scale.y] : [scaleX, scaleY],
    },
    lightOverride: json.lightOverride,
    bloom: [...json.appearance.values()].some(op => op.kind === 'anim-state' && op.state.value.bloom === true),
  };
}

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
  /** A billboard batched at its owner's origin; a composited follower has none. */
  private instance?: SharedFrameInstance;
  private readonly listed = new ListedInstance();
  private readonly root: THREE.Object3D | undefined;
  private readonly foot: THREE.Object3D | undefined;
  private scale: SpriteJson['animScale'];
  private enabled = false;
  private placed = true;
  private shown?: { name: string; index: number };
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

  /**
   * `root` is the node a batched billboard is drawn at, ordered by `foot` (the owner's root); it is undefined for an effect
   * merged into its owner.
   */
  constructor(
    fx: SharedFxJson,
    art: ArchiveSpriteSource,
    root: THREE.Object3D | undefined,
    foot: THREE.Object3D,
    loaded: () => void,
  ) {
    this.fx = fx;
    this.root = root;
    this.foot = foot;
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
      this.instance = this.root && shared.retainAtRoot(this.root, this.foot);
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
      this.draw();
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
    this.draw();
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

  /** The owner shows the effect while its `active` signal is true. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.draw();
  }

  /** Whether the symbol a batched follower stands at is in the owner's frame. */
  setPlaced(placed: boolean): void {
    if (placed !== this.placed) {
      this.placed = placed;
      this.draw();
    }
  }

  /** A batched billboard's instance shows the player's frame while the effect is shown and active, and is listed then. */
  private draw(): void {
    const { instance, player } = this;
    if (!instance || !player) {
      return;
    }
    const name = player.clipName;
    const json = this.json.value;
    if (this.disposed || !this.enabled || !this.placed || name === undefined || json.status !== 'active') {
      if (this.shown) {
        this.shown = undefined;
        instance.hide();
        this.listed.setSprite(undefined);
      }
      return;
    }
    if (json.animScale !== this.scale) {
      this.scale = json.animScale;
      instance.setScale(...(json.animScale ?? ([1, 1] as const)));
    }
    const index = player.frameIndex;
    if (this.shown?.name !== name || this.shown.index !== index) {
      this.shown = { name, index };
      instance.show(name, index);
    }
    this.listed.setSprite(instance.sprite);
  }

  get isRemoved(): boolean {
    return this.disposed || this.json.value.status === 'removed';
  }

  /** The shared-batch instance a batched billboard is drawn by now. */
  get drawnInstance(): InstancedSprite | undefined {
    return this.listed.sprite;
  }

  update(dt: number): void {
    if (!this.isRemoved && this.json.value.status === 'active') {
      this.player?.update(dt);
      this.draw();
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
    this.listed.setSprite(undefined);
    this.instance?.dispose();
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
      if (declared?.get(key) === entry.fx) {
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
    const merged = fx.follow ? fx.follow.layered : fx.inOwnerArt === true && !fx.background && this.takesChildren();
    const art = sharedFrames(fx, merged);
    const vfx = followedVfx(fx);
    // Layered art is composited, but a displayed follower still needs a scene transform for its own light.
    const node =
      (fx.follow && (vfx || (!merged && art) || fx.display)) || (merged && fx.display)
        ? new THREE.Object3D()
        : undefined;
    if (node) {
      // Hidden until the owner's next frame finds the symbol.
      node.visible = false;
      node.name = fx.follow ? 'symbol-follower' : 'merged-child';
    }
    if (vfx && node) {
      particles = new FollowerFxSlot(node, vfx, this.owner.name || 'a sprite');
      stops.push(() => particles!.dispose());
    } else if (art && isShared(fx)) {
      follower = new SharedFrameFollower(fx, art, merged ? undefined : (node ?? this.owner), this.owner, () => {
        if (merged) {
          this.changed();
        }
      });
      follower.setPlaced(!node);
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
      follower?.setEnabled(enabled);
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

  /** The shared-batch instances the effects without a display of their own are drawn by now. */
  get batchedEffects(): readonly InstancedSprite[] {
    return [...this.attached.values()].flatMap(({ follower }) => follower?.drawnInstance ?? []);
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
      if (!fx.follow) {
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
          follower?.setPlaced(found);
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
      if (merged) {
        fx.sprite.update(dt);
      } else {
        fx.display.update(dt);
      }
    }
  }

  dispose(): void {
    for (const [key, entry] of [...this.attached]) {
      this.detach(key, entry);
    }
    this.renderEntries.dispose();
  }
}
