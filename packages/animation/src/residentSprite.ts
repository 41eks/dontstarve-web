import type { ReadonlyVector3 } from './transformRoot';
import { NO_OCEAN_SHADING, type SpriteOceanShading } from './oceanShading';
import * as THREE from 'three';
import { createSignal, readonlySignal } from '@dontstarve-web/signals';
import type { ArchiveSprite } from './archiveSprite';
import { registerSpriteRenderGroup, setSpriteEntityRenderOrder } from './renderOrder';
import type { InstancedSprite } from './instancedArchiveSprites';
import { placesAsBillboard } from './instancedSpritePlacement';
import { markTransformDirty } from './transformRoot';
import type {
  LayerAnimationController,
  LoadedBuildOverride,
  PercentAnimationController,
  TransientSpriteAnimationController,
} from './sprite';
import type { BuildOverride, CompositeSpriteFrame, SpriteTint, SymbolFrames, SymbolOverride } from './spriteDressing';
import type { ResolvedAnimState } from './animState';
import type { ResolvedSprite } from './animationAssets';

/**
 * `none` is AnimState with no animation playing: nothing is drawn, and no sprite is built until a clip is played.
 * `percent` is AnimState:SetPercent: the clip is held at that fraction of its length until another clip is played.
 * `transient` is brief feedback that returns to the clip it interrupted.
 */
interface Clip {
  name: string;
  loop: boolean;
  complete?: () => void;
  finished: boolean;
  frame?: number;
  none?: boolean;
  percent?: number;
  transient?: () => void;
}

/** Persistent entity origin; only the sprite under its model may be unloaded. */
export interface ResidentEntity {
  readonly id: number;
  readonly saveId?: string;
  readonly position: ReadonlyVector3;
  readonly model: THREE.Group;
}

/** Move a point from `visual`'s own frame into its parent's: the drawn sprite carries the camera facing and foot offset. */
function toParentFrame(visual: THREE.Object3D, point: THREE.Vector3): void {
  point.multiply(visual.scale).applyQuaternion(visual.quaternion).add(visual.position);
}

/**
 * An `ArchiveSprite` whose frames, materials and instance entries exist only while the entity is active.
 * The stable root keeps the entity origin, identity and render-order slot; inactive entities hold an empty
 * placeholder group. The logical clip and callback survive unloading; the owner reapplies appearance through `art`.
 * `create` receives the logical clip so a factory sprite is built directly in it.
 * `setActive(false)` also takes the stable root out of its parent and `setActive(true)` puts it back, so scene
 * traversals (projection, matrix updates) skip inactive entities; the owner keeps the root and its state.
 */
export class ResidentSprite implements ArchiveSprite, TransientSpriteAnimationController, PercentAnimationController {
  readonly model: THREE.Group;
  private readonly placeholder = new THREE.Group();
  // The current sprite owns its subtree cache; the entity's TransformRoot is marked when the resident changes it.
  private drawn: ArchiveSprite | undefined;
  private readonly artVersion = createSignal(0);
  /** Changes whenever the drawn sprite is attached or released; effects that dress the sprite (build, symbols, colour) read it. */
  readonly art = readonlySignal(this.artVersion);
  private get sprite(): ArchiveSprite | undefined {
    return this.drawn;
  }
  private set sprite(sprite: ArchiveSprite | undefined) {
    this.drawn = sprite;
    this.artVersion.set(this.artVersion.value + 1);
  }
  private clip: Clip;
  private queue: { name: string; loop: boolean }[] = [];
  private generation = 0;
  private disposed = false;
  private paused = false;
  /** The camera rotation in the root's space, as the display last gave it; a sprite drawn later is turned to it too. */
  private facing?: THREE.Quaternion;
  private readonly batchFacing = createSignal(false);
  /**
   * The drawn sprite is a billboard the shared batches draw, turned to the camera in their shader: the rotation
   * `faceCamera` gives it is then read only by what asks for its geometry (picking, symbol positions), not drawn.
   */
  readonly facesCameraInBatch = readonlySignal(this.batchFacing);
  private readonly syncBatchFacing = () => {
    const sprite = this.sprite;
    this.batchFacing.set(
      sprite !== undefined &&
        this.facing !== undefined &&
        sprite.drawnInstanced &&
        placesAsBillboard(sprite.model.children[0]),
    );
  };
  /** Inactive: the root is held out of the scene and returns to `home` on activation. */
  private asleep = false;
  private home: THREE.Object3D | undefined;
  private create: (clip: { name: string; loop: boolean }) => ArchiveSprite | Promise<ArchiveSprite>;
  // The owner may add the root to its parent after the tile was already found inactive.
  private readonly onAdded = () => {
    if (this.asleep) {
      this.sleep();
    }
  };

  /**
   * `initial` is an already created sprite in `clip`; without it the sprite stays unloaded until `load()`.
   * `model` is the owning entity's root; its transform survives replacement of this resident display.
   */
  constructor(
    model: THREE.Group,
    create: ResidentSprite['create'],
    clip: { name: string; loop: boolean; none?: boolean },
    initial?: ArchiveSprite,
    name = 'ResidentSprite',
  ) {
    this.model = model;
    this.create = create;
    this.clip = { ...clip, finished: clip.none === true };
    this.model.name = name;
    this.model.userData.billboard = true;
    this.model.add(this.placeholder);
    registerSpriteRenderGroup(this.model, this.placeholder);
    this.model.addEventListener('added', this.onAdded);
    if (initial) {
      this.attach(initial);
    }
  }

  private attachHook?: (sprite: ArchiveSprite) => void;
  /** Applies prefab-specific changes to the drawn sprite, now and after every reload. */
  onAttach(hook: (sprite: ArchiveSprite) => void): void {
    this.attachHook = hook;
    if (this.sprite) {
      hook(this.sprite);
    }
  }

  get loaded(): boolean {
    return this.sprite !== undefined;
  }
  get currentAnimation(): string {
    return this.sprite?.currentAnimation ?? this.clip.name;
  }
  get frameCount(): number {
    return this.sprite?.frameCount ?? 0;
  }
  get currentAnimationLength(): number {
    return this.sprite?.currentAnimationLength ?? 0;
  }
  get frame(): number {
    return this.sprite?.frame ?? 0;
  }
  /** The symbol's point in the entity root's frame, as a follower parented to the root reads it. */
  getSymbolPosition(symbol: string, x: number, y: number, target: THREE.Vector3, frames?: SymbolFrames): boolean {
    if (!this.sprite?.getSymbolPosition(symbol, x, y, target, frames)) {
      return false;
    }
    toParentFrame(this.sprite.model, target);
    return true;
  }

  /** Build the sprite for an active entity; a no-op while loaded or loading. A synchronous factory loads immediately. */
  load(): void {
    if (this.disposed || this.sprite || this.loading || this.clip.none) {
      return;
    }
    const generation = ++this.generation;
    const created = this.create({ name: this.clip.name, loop: this.clip.loop });
    if (!(created instanceof Promise)) {
      this.attach(created);
      return;
    }
    this.loading = true;
    const request = (this.request = created
      .then(
        sprite => {
          this.loading = false;
          if (this.disposed || generation !== this.generation) {
            sprite.dispose();
            return;
          }
          this.attach(sprite);
        },
        error => {
          this.loading = false;
          if (!this.disposed && generation === this.generation) {
            console.error('Unable to load sprite', error);
          }
        },
      )
      .finally(() => {
        if (this.request === request) {
          this.request = undefined;
        }
      }));
  }
  private loading = false;
  private request?: Promise<void>;
  private oceanShading: SpriteOceanShading = NO_OCEAN_SHADING;
  private animScale: readonly [number, number] = [1, 1];
  /** Settles when the sprite being built for the logical clip is drawn, or immediately when none is. */
  get pending(): Promise<void> | undefined {
    return this.request;
  }

  /** Release frames, private materials and instances; the logical clip stays. */
  unload(): void {
    this.generation++;
    this.loading = false;
    const sprite = this.sprite;
    if (!sprite) {
      return;
    }
    this.sprite = undefined;
    sprite.onDrawnInstanced?.(undefined);
    this.syncBatchFacing();
    // A transition that was playing is not replayed on return: it settles into its completion state.
    this.settle();
    this.placeholder.visible = sprite.model.visible;
    this.placeholder.position.copy(sprite.model.position);
    markTransformDirty(this.model);
    this.model.add(this.placeholder);
    registerSpriteRenderGroup(this.model, this.placeholder);
    sprite.dispose();
  }

  setActive(active: boolean): void {
    if (active) {
      this.wake();
      this.load();
    } else {
      this.unload();
      this.asleep = true;
      this.sleep();
    }
  }

  private sleep(): void {
    const parent = this.model.parent;
    if (!parent) {
      return;
    }
    this.home = parent;
    this.model.removeFromParent();
  }

  private wake(): void {
    this.asleep = false;
    const home = this.home;
    this.home = undefined;
    if (home && !this.model.parent && !this.disposed) {
      home.add(this.model);
    }
  }

  private attach(sprite: ArchiveSprite): void {
    markTransformDirty(this.model);
    this.sprite = sprite;
    sprite.model.visible = this.placeholder.visible;
    sprite.model.position.copy(this.placeholder.position);
    this.model.remove(this.placeholder);
    this.model.add(sprite.model);
    if (this.facing) {
      sprite.faceCamera(this.facing);
    }
    sprite.onDrawnInstanced?.(this.syncBatchFacing);
    if (this.oceanShading !== NO_OCEAN_SHADING) {
      sprite.setOceanShading(this.oceanShading);
    }
    if (this.animScale[0] !== 1 || this.animScale[1] !== 1) {
      sprite.setAnimScale(...this.animScale);
    }
    const renderGroup = sprite.model.children[0];
    if (!(renderGroup instanceof THREE.Group)) {
      throw new Error(`${this.model.name || 'Sprite'} has no render group to sort`);
    }
    registerSpriteRenderGroup(this.model, renderGroup);
    this.attachHook?.(sprite);
    this.play();
    this.syncBatchFacing();
  }

  private play(): void {
    const clip = this.clip,
      sprite = this.sprite;
    if (!sprite) {
      return;
    }
    if (clip.percent !== undefined) {
      sprite.playOnce(clip.name);
      sprite.setFrame(Math.min(Math.floor(clip.percent * sprite.frameCount), sprite.frameCount - 1));
    } else if (clip.loop) {
      if (this.queue.length) {
        this.playPass(clip, sprite);
      } else {
        sprite.start(clip.name);
      }
    } else if (clip.finished) {
      sprite.playOnce(clip.name);
      sprite.setFrame(sprite.frameCount - 1);
    } else {
      sprite.playOnce(clip.name, () => {
        if (this.clip !== clip) {
          return;
        }
        clip.finished = true;
        clip.complete?.();
        // A callback that moved on to another clip, such as a transient returning, keeps that clip's queue.
        if (this.clip === clip) {
          this.advanceQueue();
        }
      });
    }
    if (clip.frame !== undefined) {
      sprite.setFrame(clip.frame);
    }
    this.applyPaused();
  }

  /** A looping clip with something queued behind it plays to the end of its pass, then the queue advances. */
  private playPass(clip: Clip, sprite: ArchiveSprite): void {
    sprite.playOnce(clip.name, () => {
      if (this.clip === clip) {
        this.advanceQueue();
      }
    });
  }

  /** A percent pose holds still on its own; the entity's pause holds whatever clip plays. */
  private applyPaused(): void {
    this.sprite?.setPaused(this.paused || this.clip.percent !== undefined);
  }

  update(dt: number): void {
    this.sprite?.update(dt);
  }
  start(name: string): void {
    const resume = this.leavesNoAnimation();
    this.queue = [];
    this.clip = { name, loop: true, finished: false };
    if (resume) {
      this.load();
    }
    this.play();
  }
  playOnce(name: string, complete?: () => void): void {
    const resume = this.leavesNoAnimation();
    this.queue = [];
    this.clip = { name, loop: false, complete, finished: false };
    if (resume) {
      this.load();
    }
    // Nothing is drawn while unloaded, so the transition settles at once into its completion state.
    if (!this.sprite && !this.loading) {
      this.settle();
    } else {
      this.play();
    }
  }
  /** Stops playing any animation: the drawn sprite is released until a clip is played again. */
  clearAnimation(): void {
    this.queue = [];
    this.clip = { name: this.clip.name, loop: false, finished: true, none: true };
    this.unload();
  }
  /** An awake entity leaving `clearAnimation()` builds its sprite for the clip it now plays. */
  private leavesNoAnimation(): boolean {
    return this.clip.none === true && !this.asleep;
  }
  /** Rests on the clip's last frame, now or once the sprite is drawn again; no frame index is recorded while unloaded. */
  holdLastFrame(name: string): void {
    const resume = this.leavesNoAnimation();
    this.queue = [];
    this.clip = { name, loop: false, finished: true };
    if (resume) {
      this.load();
    }
    this.play();
  }
  private settle(): void {
    const clip = this.clip;
    if (!clip.loop && !clip.finished) {
      clip.finished = true;
      clip.complete?.();
      // A transient returned to the clip it interrupted, which settles in turn.
      if (this.clip !== clip) {
        this.settle();
        return;
      }
    }
    if (this.queue.length) {
      const last = this.queue[this.queue.length - 1];
      this.queue = [];
      this.clip = { name: last.name, loop: last.loop, finished: !last.loop };
    }
  }
  /** AnimState:PushAnimation waits for the current one-shot, then plays the next clip. */
  pushAnimation(name: string, loop = false): void {
    const waiting = this.queue.length > 0;
    this.queue.push({ name, loop });
    const { sprite, clip } = this;
    if (!sprite) {
      if (!this.loading) {
        this.settle();
      }
      return;
    }
    if (waiting) {
      return;
    }
    // A finished one-shot has nothing left to wait for; a loop finishes the pass it is drawing.
    if (clip.finished && !clip.none) {
      this.advanceQueue();
    } else if (clip.loop && clip.percent === undefined) {
      const frame = sprite.frame;
      this.playPass(clip, sprite);
      sprite.setFrame(frame);
      this.applyPaused();
    }
  }
  private advanceQueue(): void {
    const next = this.queue.shift();
    if (!next) {
      return;
    }
    this.clip = { name: next.name, loop: next.loop, finished: false };
    this.play();
  }
  setAnimation(name: string): void {
    if (this.clip.name === name) {
      return;
    }
    this.clip = { name, loop: this.clip.loop, finished: false };
    this.sprite?.setAnimation(name);
  }
  setFrame(frame: number): void {
    this.clip.frame = Math.max(0, Math.floor(frame));
    this.sprite?.setFrame(frame);
  }
  setPaused(paused: boolean): void {
    this.paused = paused;
    this.applyPaused();
  }
  /** AnimState:SetPercent: the clip held at `percent` of its length, now and whenever the sprite is drawn again. */
  setPercent(name: string, percent: number): void {
    if (!Number.isFinite(percent) || percent < 0 || percent > 1) {
      throw new RangeError('Invalid animation percent');
    }
    const resume = this.leavesNoAnimation();
    this.queue = [];
    this.clip = { name, loop: false, finished: true, percent };
    if (resume) {
      this.load();
    }
    this.play();
  }
  /**
   * Brief feedback, then the interrupted clip resumes at the frame it was on with its queue and callback. Nothing is drawn
   * while unloaded, so the feedback settles at once; a transient during another keeps returning to the first one's clip.
   */
  playTransient(name: string): void {
    const interrupted = this.clip;
    if (interrupted.none) {
      return;
    }
    const queue = this.queue,
      frame = this.sprite?.frame;
    const restore =
      interrupted.transient ??
      (() => {
        this.clip = interrupted;
        this.queue = queue;
        this.play();
        if (frame !== undefined && !interrupted.finished && interrupted.frame === undefined) {
          this.sprite?.setFrame(frame);
        }
      });
    this.queue = [];
    this.clip = { name, loop: false, finished: false, complete: restore, transient: restore };
    if (!this.sprite && !this.loading) {
      this.settle();
    } else {
      this.play();
    }
  }
  setSkin(skin: import('./sprite').SpriteSkin | undefined): void {
    this.sprite?.setSkin(skin);
  }
  /** Loads the drawn sprite's base build if it was created without it; undefined when there is nothing to load. */
  loadBaseBuild(): Promise<void> | undefined {
    return this.sprite?.loadBaseBuild?.();
  }
  setFacing(facing: number): void {
    this.sprite?.setFacing(facing);
  }
  // Appearance is not kept here: the owning prefab dresses each drawn sprite from its own state through an
  // effect on `art`. These calls reach only the sprite that is currently drawn.
  setOpacity(opacity: number): void {
    this.sprite?.setOpacity(opacity);
  }
  setColour(colour: readonly [number, number, number]): void {
    this.sprite?.setColour(colour);
  }
  setDepthOffset(enabled: boolean): void {
    this.sprite?.setDepthOffset(enabled);
  }
  get drawnInstanced(): boolean {
    return this.sprite?.drawnInstanced ?? false;
  }
  setBuildArchive(archive: string): void {
    this.sprite?.setBuildArchive(archive);
  }
  setSymbolOverride(symbol: string, archive?: string, sourceSymbol?: string): void {
    this.sprite?.setSymbolOverride(symbol, archive, sourceSymbol);
  }
  setSymbolHidden(symbol: string, hidden: boolean): void {
    this.sprite?.setSymbolHidden(symbol, hidden);
  }
  setLayerHidden(layer: string, hidden: boolean): void {
    this.sprite?.setLayerHidden(layer, hidden);
  }
  setPlaybackRate(rate: number): void {
    this.sprite?.setPlaybackRate(rate);
  }
  overrideSymbol(symbol: string, override: SymbolOverride | undefined): void {
    this.sprite?.overrideSymbol(symbol, override);
  }
  setSymbolOverrides(overrides: ReadonlyMap<number, SymbolOverride>, hiddenLayers?: readonly string[]): void {
    this.sprite?.setSymbolOverrides(overrides, hiddenLayers);
  }
  addOverrideBuild(name: string, override: BuildOverride): void {
    this.sprite?.addOverrideBuild(name, override);
  }
  clearOverrideBuild(name: string): void {
    this.sprite?.clearOverrideBuild(name);
  }
  setAnimState(state: ResolvedAnimState): void {
    this.sprite?.setAnimState(state);
  }
  setArtSource(source: import('./sprite').SpriteArtSource): void {
    this.sprite?.setArtSource(source);
  }
  setTint(tint: SpriteTint): void {
    this.sprite?.setTint(tint);
  }
  setComposites(frames: readonly CompositeSpriteFrame[]): void {
    this.sprite?.setComposites(frames);
  }
  getResolvedFrame(): readonly ResolvedSprite[] {
    return this.sprite?.getResolvedFrame() ?? [];
  }
  faceCamera(rotation: THREE.Quaternion): void {
    const first = !this.facing;
    (this.facing ??= new THREE.Quaternion()).copy(rotation);
    this.sprite?.faceCamera(this.facing);
    if (first) {
      this.syncBatchFacing();
    }
  }
  /** Lifts the drawn sprite off the entity's foot point; a placeholder carries it across unloading. */
  setVisualHeight(height: number): void {
    (this.sprite?.model ?? this.placeholder).position.y = height;
    this.sprite?.refreshTransform();
    markTransformDirty(this.model);
  }
  /** Erosion is keyed by the drawn sprite model; its owner sets it every update. */
  setErosion(amount: number): void {
    this.sprite?.setErosion(amount);
  }
  /** AnimState:SetScale, kept across releases: a sprite drawn later is scaled the same. */
  setAnimScale(x: number, y: number): void {
    this.animScale = [x, y];
    this.sprite?.setAnimScale(x, y);
  }
  /** Kept across releases: a sprite drawn later, on wake or a new appearance, floats and blends the same. */
  setOceanShading(shading: SpriteOceanShading): void {
    this.oceanShading = shading;
    this.sprite?.setOceanShading(shading);
  }
  get instanced(): InstancedSprite | undefined {
    return this.sprite?.instanced;
  }
  /** LAYER_BACKGROUND art drawn by its mesh order within the ground layers; the group keeps its own order. */
  setMeshOrder(order: number): void {
    if (!this.sprite) {
      return;
    }
    this.sprite.model.children[0].children[0].renderOrder = order;
  }
  /** Display-only orientation and background order, reapplied by the entity's sprite json after loading. */
  setGround(renderOrder: number, flat: boolean): void {
    if (!this.sprite) {
      return;
    }
    const visual = this.sprite.model.children[0];
    visual.rotation.x = flat ? -Math.PI / 2 : 0;
    visual.position.y = flat ? 0.01 : 0;
    setSpriteEntityRenderOrder(this.model, renderOrder);
    markTransformDirty(this.model);
    this.syncBatchFacing();
  }
  refreshTransform(): void {
    this.sprite?.refreshTransform();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.asleep = false;
    this.home = undefined;
    this.model.removeEventListener('added', this.onAdded);
    this.unload();
    this.placeholder.removeFromParent();
    this.model.removeFromParent();
  }
}

type SymbolOverrideValue = Parameters<ArchiveSprite['overrideSymbol']>[1];
type SymbolOverrideMap = Parameters<ArchiveSprite['setSymbolOverrides']>[0];
interface BuildingClip {
  name: string;
  loop: boolean;
  complete?: () => void;
  finished: boolean;
  /** AnimState:SetPercent pose, kept as a held frame. */
  percent?: number;
}

/**
 * A resident sprite from a loaded source: an inventory icon billboard, which has a single image and no playback. Animated
 * art is drawn by `ResidentSprite` from shared archives; the clip, frame, layer, symbol and AnimState calls an icon has
 * no art for are kept as logical state or ignored here, and one-shots settle at once.
 * The stable root keeps the entity identity, position and render-order slot; this resident keeps the logical clip
 * and queue. Appearance calls only reach the current sprite; the owner reapplies them through `art`. `create` builds a sprite from
 * the entity's shared source and `release` returns it to that owner; no atlas belongs to the entity.
 * Transitions that were running or requested while unloaded settle into their completion state.
 */
export class ResidentSpriteController
  implements TransientSpriteAnimationController, PercentAnimationController, LayerAnimationController
{
  readonly model: THREE.Group;
  private readonly placeholder = new THREE.Group();
  /** Undefined while the source the display loads is not ready: nothing is drawn yet. */
  private create: (initialAnimation: string) => THREE.Group | undefined;
  private release: (sprite: THREE.Group) => void;
  private drawn: THREE.Group | undefined;
  private readonly artVersion = createSignal(0);
  /** Changes whenever the drawn sprite is attached, released or replaced; effects that dress the sprite read it. */
  readonly art = readonlySignal(this.artVersion);
  private get sprite(): THREE.Group | undefined {
    return this.drawn;
  }
  private set sprite(sprite: THREE.Group | undefined) {
    this.drawn = sprite;
    this.artVersion.set(this.artVersion.value + 1);
  }
  private clip: BuildingClip;
  private queue: { name: string; loop: boolean }[] = [];
  private disposed = false;
  /** The placeholder holds the transform of a released sprite; before the first sprite it holds none to restore. */
  private released = false;
  /** The camera rotation in the root's space, as the display last gave it; a sprite drawn later is turned to it too. */
  private facing?: THREE.Quaternion;
  private visualHeight = 0;

  /** `initial` is the first sprite, already built in `clip`, if its source is ready; `held` marks a clip shown on its last frame. */
  constructor(
    model: THREE.Group,
    create: (initialAnimation: string) => THREE.Group | undefined,
    release: (sprite: THREE.Group) => void,
    initial: THREE.Group | undefined,
    clip: { name: string; held?: boolean },
  ) {
    this.model = model;
    this.create = create;
    this.release = release;
    this.clip = { name: clip.name, loop: !clip.held, finished: clip.held === true };
    model.userData.billboard = true;
    registerSpriteRenderGroup(model, this.placeholder);
    if (initial) {
      this.attach(initial, false);
    } else {
      model.add(this.placeholder);
    }
  }

  get loaded(): boolean {
    return this.sprite !== undefined;
  }
  get currentAnimation(): string {
    return this.clip.name;
  }
  get numFrames(): number {
    return 0;
  }
  get currentAnimationLength(): number {
    return 0;
  }

  setActive(active: boolean): void {
    if (this.disposed) {
      return;
    }
    if (!active) {
      this.unload();
      return;
    }
    if (this.sprite) {
      return;
    }
    const sprite = this.create(this.clip.name);
    if (sprite) {
      this.attach(sprite, true);
    }
  }

  /** Release the drawn sprite to its owner; the logical state stays. */
  private unload(): void {
    const sprite = this.sprite;
    if (!sprite) {
      return;
    }
    this.settle();
    this.placeholder.visible = sprite.visible;
    this.placeholder.position.copy(sprite.position);
    this.released = true;
    markTransformDirty(this.model);
    this.sprite = undefined;
    this.release(sprite);
    this.model.add(this.placeholder);
    registerSpriteRenderGroup(this.model, this.placeholder);
  }

  /** A transition that was playing or queued is not replayed: it ends in the state its completion leaves. */
  private settle(): void {
    const clip = this.clip;
    if (!clip.loop && !clip.finished) {
      clip.finished = true;
      clip.complete?.();
      if (this.clip !== clip) {
        return;
      }
    }
    const last = this.queue[this.queue.length - 1];
    if (last) {
      this.clip = { name: last.name, loop: last.loop, finished: !last.loop };
      this.queue = [];
    }
  }

  private attach(sprite: THREE.Group, replay: boolean): void {
    markTransformDirty(this.model);
    this.sprite = sprite;
    if (replay) {
      sprite.visible = this.placeholder.visible;
      // A sprite rebuilt on wake stands where the released one stood; a deferred first sprite keeps its own offset.
      if (this.released) {
        sprite.position.copy(this.placeholder.position);
      } else {
        sprite.position.y += this.visualHeight;
      }
    }
    this.placeholder.removeFromParent();
    this.model.add(sprite);
    this.applyFacing();
    const renderGroup = sprite.children[0];
    if (!(renderGroup instanceof THREE.Group)) {
      throw new Error(`${this.model.name || 'Sprite'} has no render group to sort`);
    }
    registerSpriteRenderGroup(this.model, renderGroup);
  }

  // An icon has one image in one colour: no facings, tint or skin builds.
  setFacing(_facing: number): void {}
  setColour(_colour: readonly number[]): void {}
  setOpacity(_opacity: number): void {}
  setSkin(_skin: import('./sprite').SpriteSkin | undefined): void {}
  setMeshOrder(order: number): void {
    if (!this.sprite) {
      return;
    }
    this.sprite.children[0].children[0].renderOrder = order;
  }
  setGround(renderOrder: number, flat: boolean): void {
    if (!this.sprite) {
      return;
    }
    const visual = this.sprite.children[0];
    visual.rotation.x = flat ? -Math.PI / 2 : 0;
    visual.position.y = flat ? 0.01 : 0;
    setSpriteEntityRenderOrder(this.model, renderOrder);
    markTransformDirty(this.model);
  }

  start(name: string): void {
    this.clip = { name, loop: true, finished: false };
    this.queue = [];
  }
  playOnce(name: string, complete?: () => void): void {
    this.clip = { name, loop: false, complete, finished: false };
    this.queue = [];
    this.settle();
  }
  pushAnimation(name: string, loop = false): void {
    this.queue.push({ name, loop });
    this.settle();
  }
  playTransient(_name: string): void {}
  holdLastFrame(name: string): void {
    this.clip = { name, loop: false, finished: true };
    this.queue = [];
  }
  setPercent(name: string, percent: number): void {
    this.clip = { name, loop: false, finished: true, percent };
    this.queue = [];
  }
  setFrame(_frame: number): void {}
  // A static or icon sprite has no animation layers or symbols to override.
  hideLayer(_layer: string): void {}
  showLayer(_layer: string): void {}
  setSymbolOverrides(_overrides: SymbolOverrideMap, _hiddenLayers: readonly string[] = []): void {}
  overrideSymbol(_symbol: string, _override: SymbolOverrideValue): void {}
  addOverrideBuild(_name: string, _override: LoadedBuildOverride): void {}
  clearOverrideBuild(_name: string): void {}
  faceCamera(rotation: THREE.Quaternion): void {
    (this.facing ??= new THREE.Quaternion()).copy(rotation);
    this.applyFacing();
  }
  private applyFacing(): void {
    if (!this.facing) {
      return;
    }
    const visual = this.sprite ?? this.placeholder;
    if (visual.quaternion.equals(this.facing)) {
      return;
    }
    visual.quaternion.copy(this.facing);
    markTransformDirty(this.model);
  }
  /** Lifts the drawn sprite off the entity's foot point, on top of the foot offset the sprite was built with. */
  setVisualHeight(height: number): void {
    (this.sprite ?? this.placeholder).position.y += height - this.visualHeight;
    this.visualHeight = height;
    markTransformDirty(this.model);
  }
  update(_dt: number): void {}

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    const sprite = this.sprite;
    this.sprite = undefined;
    if (sprite) {
      this.release(sprite);
    }
    this.placeholder.removeFromParent();
  }
}
