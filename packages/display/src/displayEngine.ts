import type { SpriteDrawing } from '@dontstarve-web/animation/spriteDrawing';
import type * as THREE from 'three';
import { createSignal, readonlySignal, type ReadonlySignal } from '@dontstarve-web/signals';
import type { ArchiveSprite, SharedArchiveFrames } from '@dontstarve-web/animation/archiveSprite';
import type { InstancedSprite } from '@dontstarve-web/animation/instancedArchiveSprites';
import { ResidentSprite } from '@dontstarve-web/animation/residentSprite';
import type { ResolvedAnimState } from '@dontstarve-web/animation/animState';
import type { SpriteOceanShading } from '@dontstarve-web/animation/oceanShading';
import type { ResolvedSprite } from '@dontstarve-web/animation/animationAssets';
import type {
  SpriteArtSource,
  SpriteTint,
  CompositeSpriteFrame,
  SpriteSkin,
  SymbolFrames,
} from '@dontstarve-web/animation/sprite';

type SymbolOverrides = Parameters<ArchiveSprite['setSymbolOverrides']>[0];
type SymbolOverride = Parameters<ArchiveSprite['overrideSymbol']>[1];
type BuildOverride = Parameters<ArchiveSprite['addOverrideBuild']>[1];

/**
 * What a display draws with: a resident sprite that is built and released with its tile. `ArchiveEngine` is the engine
 * for shared archive sprites and `NoArtEngine` the one for entities that draw nothing.
 */
export interface DisplayEngine {
  readonly model: THREE.Group;
  /** Changes whenever the drawn sprite is attached or released. */
  readonly art: ReadonlySignal<number>;
  readonly loaded: boolean;
  /** The sprite being built from a source that is still loading, if any. */
  readonly pending?: Promise<void>;
  /** The drawn sprite's shared-batch instance, which the display lists for its pass. */
  readonly instanced?: InstancedSprite;
  readonly currentAnimation: string;
  readonly numFrames: number;
  readonly currentAnimationLength: number;
  setActive(active: boolean): void;
  update(dt: number): void;
  start(name: string): void;
  playOnce(name: string, complete?: () => void): void;
  holdLastFrame(name: string): void;
  /** AnimState with no animation playing: the drawn sprite is released until a clip is played. Archive sprites only. */
  clearAnimation?(): void;
  setPercent(name: string, percent: number): void;
  pushAnimation(name: string, loop?: boolean): void;
  playTransient(name: string): void;
  setFrame(frame: number): void;
  setPaused?(paused: boolean): void;
  setPlaybackRate?(rate: number): void;
  setSkin(skin: SpriteSkin | undefined): void;
  /** Loads the base build the drawn sprite was created without; undefined when it has it. Archive sprites only. */
  loadBaseBuild?(): Promise<void> | undefined;
  setArtSource?(source: SpriteArtSource): void;
  setAnimState?(state: ResolvedAnimState): void;
  setTint?(tint: SpriteTint): void;
  setComposites?(frames: readonly CompositeSpriteFrame[]): void;
  getResolvedFrame?(): readonly ResolvedSprite[];
  /** Archive sprites: world units per animation pixel of that frame, signed by its mirror. */
  readonly artScale?: readonly [x: number, y: number];
  /** Archive sprites: what `setVisualHeight` lifted the drawn sprite by. */
  readonly visualHeight?: number;
  getSymbolPosition?(symbol: string, x: number, y: number, target: THREE.Vector3, frames?: SymbolFrames): boolean;
  /** AnimState:SetAnimation-like change of the current clip's name, keeping whether it loops. */
  setAnimation?(name: string): void;
  /** The FACING bit to draw, kept across releases of the sprite. */
  setFacing(facing: number): void;
  setColour(colour: readonly number[]): void;
  setOpacity(opacity: number): void;
  setErosion?(amount: number): void;
  /** AnimState:SetScale. Archive sprites only. */
  setAnimScale?(x: number, y: number): void;
  /** AnimState:SetFloatParams and SetOceanBlendParams. Archive sprites only. */
  setOceanShading?(shading: SpriteOceanShading): void;
  /** AnimState:SetLightOverride. Archive sprites only. */
  setLightOverride?(light: number): void;
  setDepthOffset?(enabled: boolean): void;
  /** Archive sprites: whether the shared batches drew the last frame. */
  readonly drawnInstanced?: boolean;
  /** Archive sprites: how the drawn sprite's frames are drawn, and what keeps them out of the shared batches. */
  readonly drawing?: SpriteDrawing;
  /**
   * Archive sprites: the drawn sprite is a billboard the shared batches turn to the camera themselves; the rotation
   * `faceCamera` gives it then only serves picking and symbol positions.
   */
  readonly facesCameraInBatch?: ReadonlySignal<boolean>;
  setSymbolOverride?(symbol: string, archive?: string, sourceSymbol?: string): void;
  setSymbolHidden?(symbol: string, hidden: boolean): void;
  setBuildArchive?(archive: string): void;
  setGround?(renderOrder: number, flat: boolean): void;
  setMeshOrder?(order: number): void;
  /** Lifts only the drawn sprite above the entity's foot point, now and whenever one is drawn later. */
  setVisualHeight(height: number): void;
  /** Turns only the drawn sprite, now and whenever one is drawn later; `rotation` is the camera's in the root's space. */
  faceCamera(rotation: THREE.Quaternion): void;
  hideLayer(layer: string): void;
  showLayer(layer: string): void;
  setSymbolOverrides(overrides: SymbolOverrides, hiddenLayers?: readonly string[]): void;
  overrideSymbol(symbol: string, override: SymbolOverride): void;
  addOverrideBuild(name: string, override: BuildOverride): void;
  clearOverrideBuild(name: string): void;
  dispose(): void;
}

/**
 * A shared archive sprite, resident while its tile is active: every animated entity is drawn with one.
 */
export class ArchiveEngine implements DisplayEngine {
  private readonly resident: ResidentSprite;

  constructor(resident: ResidentSprite) {
    this.resident = resident;
  }

  get model(): THREE.Group {
    return this.resident.model;
  }
  get art(): ReadonlySignal<number> {
    return this.resident.art;
  }
  get loaded(): boolean {
    return this.resident.loaded;
  }
  get pending(): Promise<void> | undefined {
    return this.resident.pending;
  }
  get instanced(): InstancedSprite | undefined {
    return this.resident.instanced;
  }
  get currentAnimation(): string {
    return this.resident.currentAnimation;
  }
  get numFrames(): number {
    return this.resident.frameCount;
  }
  getSymbolPosition(symbol: string, x: number, y: number, target: THREE.Vector3, frames?: SymbolFrames): boolean {
    return this.resident.getSymbolPosition(symbol, x, y, target, frames);
  }
  get currentAnimationLength(): number {
    return this.resident.currentAnimationLength;
  }
  setActive(active: boolean): void {
    this.resident.setActive(active);
  }
  update(dt: number): void {
    this.resident.update(dt);
  }
  start(name: string): void {
    this.resident.start(name);
  }
  playOnce(name: string, complete?: () => void): void {
    this.resident.playOnce(name, complete);
  }
  holdLastFrame(name: string): void {
    this.resident.holdLastFrame(name);
  }
  clearAnimation(): void {
    this.resident.clearAnimation();
  }
  setFrame(frame: number): void {
    this.resident.setFrame(frame);
  }
  setPaused(paused: boolean): void {
    this.resident.setPaused(paused);
  }
  setSkin(skin: SpriteSkin | undefined): void {
    this.resident.setSkin(skin);
  }
  loadBaseBuild(): Promise<void> | undefined {
    return this.resident.loadBaseBuild();
  }
  setAnimation(name: string): void {
    this.resident.setAnimation(name);
  }
  setColour(colour: readonly number[]): void {
    this.resident.setColour([colour[0], colour[1], colour[2]]);
  }
  setOpacity(opacity: number): void {
    this.resident.setOpacity(opacity);
  }
  setErosion(amount: number): void {
    this.resident.setErosion(amount);
  }
  setAnimScale(x: number, y: number): void {
    this.resident.setAnimScale(x, y);
  }
  setOceanShading(shading: SpriteOceanShading): void {
    this.resident.setOceanShading(shading);
  }
  setLightOverride(light: number): void {
    this.resident.setLightOverride(light);
  }
  setDepthOffset(enabled: boolean): void {
    this.resident.setDepthOffset(enabled);
  }
  get drawing(): SpriteDrawing | undefined {
    return this.resident.drawing;
  }
  get drawnInstanced(): boolean {
    return this.resident.drawnInstanced;
  }
  get facesCameraInBatch(): ReadonlySignal<boolean> {
    return this.resident.facesCameraInBatch;
  }
  setSymbolOverride(symbol: string, archive?: string, sourceSymbol?: string): void {
    this.resident.setSymbolOverride(symbol, archive, sourceSymbol);
  }
  setSymbolHidden(symbol: string, hidden: boolean): void {
    this.resident.setSymbolHidden(symbol, hidden);
  }
  setBuildArchive(archive: string): void {
    this.resident.setBuildArchive(archive);
  }
  setGround(renderOrder: number, flat: boolean): void {
    this.resident.setGround(renderOrder, flat);
  }
  setMeshOrder(order: number): void {
    this.resident.setMeshOrder(order);
  }
  setFacing(facing: number): void {
    this.resident.setFacing(facing);
  }
  setVisualHeight(height: number): void {
    this.resident.setVisualHeight(height);
  }
  // A static billboard ignores its root's rotation, so the drawn sprite itself is turned.
  faceCamera(rotation: THREE.Quaternion): void {
    this.resident.faceCamera(rotation);
  }
  dispose(): void {
    this.resident.dispose();
  }

  setPercent(name: string, percent: number): void {
    this.resident.setPercent(name, percent);
  }
  pushAnimation(name: string, loop = false): void {
    this.resident.pushAnimation(name, loop);
  }
  playTransient(name: string): void {
    this.resident.playTransient(name);
  }
  setPlaybackRate(rate: number): void {
    this.resident.setPlaybackRate(rate);
  }
  setArtSource(source: SpriteArtSource): void {
    this.resident.setArtSource(source);
  }
  setAnimState(state: ResolvedAnimState): void {
    this.resident.setAnimState(state);
  }
  setTint(tint: SpriteTint): void {
    this.resident.setTint(tint);
  }
  setComposites(frames: readonly CompositeSpriteFrame[]): void {
    this.resident.setComposites(frames);
  }
  getResolvedFrame(): readonly ResolvedSprite[] {
    return this.resident.getResolvedFrame();
  }
  get artScale(): readonly [x: number, y: number] {
    return this.resident.artScale;
  }
  get visualHeight(): number {
    return this.resident.visualHeight;
  }
  hideLayer(layer: string): void {
    this.resident.setLayerHidden(layer, true);
  }
  showLayer(layer: string): void {
    this.resident.setLayerHidden(layer, false);
  }
  setSymbolOverrides(overrides: SymbolOverrides, hiddenLayers?: readonly string[]): void {
    this.resident.setSymbolOverrides(overrides, hiddenLayers);
  }
  overrideSymbol(symbol: string, override: SymbolOverride): void {
    this.resident.overrideSymbol(symbol, override);
  }
  addOverrideBuild(name: string, override: BuildOverride): void {
    this.resident.addOverrideBuild(name, override);
  }
  clearOverrideBuild(name: string): void {
    this.resident.clearOverrideBuild(name);
  }
}

/** Creates an archive sprite in the clip an entity is logically in; `initial` is already built in the first clip. */
export interface ArchiveSpriteSource {
  /**
   * `source`: the bank and build the entity has switched to, which a sprite built now starts in. `skin`: the skin it
   * wears. `withoutBaseBuild`: that skin draws every symbol, so the base build is not loaded for it.
   */
  create(clip: {
    name: string;
    loop: boolean;
    source?: SpriteArtSource;
    skin?: SpriteSkin;
    withoutBaseBuild?: boolean;
  }): ArchiveSprite | Promise<ArchiveSprite>;
  /** Starts loading what `create` will need, while the skin itself loads; settles once it has, failed or not. */
  preload?(options: { withoutBaseBuild: boolean }): Promise<void>;
  initial?: ArchiveSprite;
  /** The archive's frames, shared by the followers composited from it; a value once they have loaded. */
  frames?(): SharedArchiveFrames | Promise<SharedArchiveFrames>;
}

/**
 * The engine of an entity with no art, such as a herd or the rain: nothing is drawn, so nothing is built, released or
 * turned. The clip is logical state only; a one-shot, or a queue behind one, settles at once into its completion state.
 */
export class NoArtEngine implements DisplayEngine {
  readonly model: THREE.Group;
  readonly art: ReadonlySignal<number> = readonlySignal(createSignal(0));
  readonly loaded = false;
  readonly numFrames = 0;
  readonly currentAnimationLength = 0;
  private clip: { name: string; loop: boolean; finished: boolean; complete?: () => void };
  private queue: { name: string; loop: boolean }[] = [];

  constructor(model: THREE.Group, clip: { name: string; held?: boolean }) {
    this.model = model;
    this.clip = { name: clip.name, loop: !clip.held, finished: clip.held === true };
  }

  get currentAnimation(): string {
    return this.clip.name;
  }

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

  start(name: string): void {
    this.clip = { name, loop: true, finished: false };
    this.queue = [];
  }
  playOnce(name: string, complete?: () => void): void {
    this.clip = { name, loop: false, finished: false, complete };
    this.queue = [];
    this.settle();
  }
  pushAnimation(name: string, loop = false): void {
    this.queue.push({ name, loop });
    this.settle();
  }
  holdLastFrame(name: string): void {
    this.clip = { name, loop: false, finished: true };
    this.queue = [];
  }
  setPercent(name: string, _percent: number): void {
    this.holdLastFrame(name);
  }
  // Nothing is drawn: the calls that dress, turn or play a drawn sprite have nothing to reach.
  setActive(_active: boolean): void {}
  update(_dt: number): void {}
  playTransient(_name: string): void {}
  setFrame(_frame: number): void {}
  setSkin(_skin: SpriteSkin | undefined): void {}
  setFacing(_facing: number): void {}
  setColour(_colour: readonly number[]): void {}
  setOpacity(_opacity: number): void {}
  setVisualHeight(_height: number): void {}
  faceCamera(_rotation: THREE.Quaternion): void {}
  hideLayer(_layer: string): void {}
  showLayer(_layer: string): void {}
  setSymbolOverrides(_overrides: SymbolOverrides, _hiddenLayers?: readonly string[]): void {}
  overrideSymbol(_symbol: string, _override: SymbolOverride): void {}
  addOverrideBuild(_name: string, _override: BuildOverride): void {}
  clearOverrideBuild(_name: string): void {}
  dispose(): void {}
}
