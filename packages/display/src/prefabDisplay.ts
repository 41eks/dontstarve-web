import { sampleColourTween } from '../../componets/src/colourtweener';
import type { CameraDepth } from '../../componets/src/distancefade';
import * as THREE from 'three';
import { NO_OCEAN_SHADING } from '@dontstarve-web/animation/oceanShading';
import {
  createEffect,
  createMemo,
  createRenderEffect,
  createSignal,
  getBoundWatchWorldContent,
  LazySignal,
  peekWorldContent,
  watchSignal,
  WorldContentKey,
  type ReadonlySignal,
} from '@dontstarve-web/signals';
import { ResidentSprite, ResidentSpriteController } from '@dontstarve-web/animation/residentSprite';
import { registerPickPreparation } from '@dontstarve-web/animation/spriteRaycast';
import type { InstancedSprite } from '@dontstarve-web/animation/instancedArchiveSprites';
import { AnimationFollower } from './animationFollower';
import { FxAttachments, type FxRenderEntry } from './fxAttachments';
import { FollowerFxSlot } from './followerFx';
import { ArchiveEngine, type ArchiveSpriteSource, type DisplayEngine } from './displayEngine';
import { DisplaySprite, listDisplayLight, type DisplayLight } from './displaySprites';
import type { LightJson, LightState } from './lightState';
import {
  animStateDeclarations,
  type AppearanceJson,
  type PrefabStatus,
  type ClipJson,
  type NamedSpriteArt,
  type SkinJson,
  type SpriteJson,
  type SpriteSourceJson,
  type SpriteState,
  snowLook,
  type SnowLook,
  acidGlobLook,
  type AcidGlobLook,
} from './spriteState';
import { smallHash, type ResolvedSprite } from '@dontstarve-web/animation/animationAssets';
import type { SpriteArtSource, SpriteSkin, SymbolFrames } from '@dontstarve-web/animation/sprite';
import {
  mergeAnimStates,
  resolveAnimState,
  type AnimStateArt,
  type AnimStateJson,
} from '@dontstarve-web/animation/animState';
import {
  facingFromRotation,
  fourFacingFromRotation,
  sixFacingFromRotation,
  selectsFacing,
} from '@dontstarve-web/animation/facing';

const isDefined = <T>(value: T | undefined): value is T => value !== undefined;

/** The entity's shared sprite source. It owns the atlases; the display only builds and returns drawn sprites. */
export interface SpriteSource {
  /** Builds a sprite directly in `animation`; `frame` is given only for the first sprite of a held clip. */
  create(animation: string, frame?: 'first' | 'last'): THREE.Group;
  release(sprite: THREE.Group): void;
}

/**
 * A sprite source the display loads before it can draw; the entity exists and plays meanwhile, undrawn. `peek` is the
 * source when its owner has it already, so the first sprite is drawn at once.
 */
export interface LoadedSpriteSource {
  peek(): SpriteSource | undefined;
  load(): Promise<SpriteSource>;
}

/** What the display draws the entity with. */
export type PrefabDisplayArt =
  /** A shared archive sprite. */
  | {
      readonly archive: ArchiveSpriteSource;
      /**
       * The sprite json's `source` (AnimState SetBank / SetBuild) the archive was made from: its sprites already draw it,
       * so the display only sends a later, different declaration to them.
       */
      readonly declares?: SpriteSourceJson;
    }
  /** Factory sprites. */
  | { readonly source: SpriteSource | LoadedSpriteSource }
  /** A transform-only entity has no art to load. The display still owns its model and lifecycle. */
  | { readonly empty: true };

export interface PrefabDisplayOptions {
  /** Entity-owned root. Display owns scene membership and its visual children. */
  readonly root: THREE.Group;
  readonly name?: string;
  readonly art: PrefabDisplayArt;
  /**
   * Sources of the fx prefabs this entity spawns, as a Lua prefab's dependency list: they load with the entity's own art,
   * so a transition such as a collapse is drawn when it is spawned rather than settled undrawn.
   */
  readonly dependencies?: readonly LoadedSpriteSource[];
  /**
   * The entity's sprite json, written by the prefab, in the entity's lifecycle. The first sprite is drawn in its clip;
   * the rest is dressed at once.
   */
  readonly sprite: SpriteState;
  /** The entity's inst.Light declaration, listed for the renderer while the entity is active. */
  readonly light?: LightState;
}

const displaysByModel = new WeakMap<THREE.Object3D, PrefabDisplay>();
const rootRotation = new THREE.Quaternion();
const localFacing = new THREE.Quaternion();

/** Look up display-owned resources without writing references onto the model. */
export function prefabDisplay(model: THREE.Object3D): PrefabDisplay | undefined {
  return displaysByModel.get(model);
}

/**
 * Draws one entity. It borrows the entity's transform root, owns the visual and scene membership, subscribes to the sprite json alone
 * (the entity's declaration in its lifecycle) and reacts: the prefab only changes data. While asleep the model leaves the scene and returns to the same parent on wake.
 */
/** The FX entries of a display whose entity has attached no effect: they never change, so there is nothing to follow. */
const NO_FX_ENTRIES: ReadonlySignal<readonly FxRenderEntry[]> = (() => {
  const none: readonly FxRenderEntry[] = Object.freeze([]);
  return { get: () => none, value: none };
})();

function declaredSkin(json: SpriteJson): { declaration?: SkinJson; id?: string } {
  const op = json.appearance.get('skin');
  return op?.kind === 'skin' ? { declaration: op.skin, id: json.skinId } : {};
}

/** Whether drawing this skin takes the base build too: unskinned art, and skins that lack some base symbols. */
function needsBaseBuild(declaration: SkinJson, id: string | undefined): boolean {
  return id === undefined || !declaration.wholeSkins?.includes(id);
}

export class PrefabDisplay {
  private readonly engine: DisplayEngine;
  /** This display in the display layer's sprite list: its drawn instance and its sprite json. */
  private readonly listed: DisplaySprite;
  private readonly state: SpriteState;
  private readonly json: ReturnType<typeof watchSignal<SpriteJson>>;
  readonly status: ReadonlySignal<PrefabStatus>;
  private readonly cleanups: (() => void)[] = [];
  private readonly disposalHandlers = new Set<() => void>();
  private readonly symbolNodes = new Map<THREE.Object3D, FollowerFxSlot | undefined>();
  /** Archives the AnimState names that this display is loading. */
  private readonly loadingArt = new Set<string>();
  private dressedVersion = -1;
  /** The snow layer's look, from the world's issnowcovered and any declared lunar hail buildup. */
  private snow?: ReadonlySignal<SnowLook>;
  /** The acid glob symbols' look, from a declared smoke number and bloom. */
  private acid?: ReadonlySignal<AcidGlobLook>;
  private frameSource?: {
    declaration: NonNullable<SpriteJson['frameSource']>;
    progress: ReadonlySignal<number | undefined>;
    stop(): void;
  };
  private progressFrame?: { clip: ClipJson; frame: number; art: number };
  /** Whether the drawn sprite was given an AnimState, so that removing the last declaration clears it. */
  private animStateDressed = false;
  /** The AnimState declarations this display follows, by appearance key, with the snapshot of each it last drew. */
  private readonly animStates = new Map<
    string,
    { readonly op: Extract<AppearanceJson, { kind: 'anim-state' }>; drawn?: AnimStateJson; stop(): void }
  >();
  private skin?: { declaration: SkinJson; id: string; value: SpriteSkin };
  private sourceArt?: { declaration: NamedSpriteArt; value: SpriteArtSource };
  /** The deferred sprite source while this display loads it. */
  private sourceLoading?: Promise<unknown>;
  /** Created when the entity first attaches an effect. */
  private fx: FxAttachments | undefined;
  private readonly follower = new AnimationFollower(name => {
    if (!this.engine.setAnimation) {
      throw new Error('This display cannot follow an animation');
    }
    this.engine.setAnimation(name);
  });
  private disposed = false;
  private readonly archiveDeclares?: SpriteSourceJson;
  // The camera rotation the drawn sprite was turned to; a sprite drawn later is turned to it too.
  private facing: THREE.Quaternion | undefined;
  /** The root's world rotation that the visual was last turned against. */
  private readonly alignedRoot = new THREE.Quaternion();
  private readonly cameraDirection = new THREE.Vector3();
  private asleep = false;
  private lastOpacity?: number;
  private home: THREE.Object3D | undefined;
  // The owner may add the model to the scene after its tile was already found inactive.
  private readonly onAdded = () => {
    if (this.asleep) {
      this.sleep();
    }
  };
  // What the controller has been given, so that each snapshot only sends what changed.
  private applied: {
    clip: ClipJson | undefined;
    queue: number;
    frame?: SpriteJson['frame'];
    transient?: SpriteJson['transient'];
    facing?: number;
    facingRotation?: number;
    facingMode?: SpriteJson['facingMode'];
    mirrored?: boolean;
    colour?: readonly number[];
    opacity?: number;
    distanceFade?: SpriteJson['distanceFade'];
    paused?: boolean;
    playbackRate?: number;
    erosion?: number;
    animScale?: SpriteJson['animScale'];
    oceanShading?: SpriteJson['oceanShading'];
    ground?: SpriteJson['ground'];
    meshOrder?: number;
    depthOffset?: boolean;
    visualHeight?: number;
    skinId?: string;
    source?: SpriteJson['source'];
    tint?: SpriteJson['tint'];
    appearance: ReadonlyMap<string, AppearanceJson>;
  };
  /** The bank each json clip was declared in: a clip names an animation of that bank only. */
  private declaredClip?: { readonly clip: ClipJson; readonly bank: string | number | undefined };

  /** A transform-only entity draws nothing of its own, so it takes no foot order; FX attached to it still do. */
  readonly empty: boolean;
  /** Whether another display shows this one as its effect, which orders it at the owner's foot instead. */
  private readonly attachedAsFx = new LazySignal(false);
  /**
   * The foot-point sort layer of this display's own sprite: 0 for a negative SetFinalOffset, 2 for a positive one
   * (moon_fissure's SetFinalOffset(3), declared as its depth offset), otherwise 1. Undefined
   * when it takes no foot order: an empty display, ground and LAYER_BACKGROUND art (drawn by their own order), and an
   * effect ordered with its owner. Null means the display and its effects are not listed because it is hidden or asleep.
   */
  readonly renderLayer: ReadonlySignal<0 | 1 | 2 | undefined | null>;
  /** The render entries of the effects shown now, ordered with this display; constant until an effect is attached. */
  /** The shared-batch instances its effects without a display of their own are drawn by now, as its owner draws them. */
  get batchedEffects(): readonly InstancedSprite[] {
    return this.fx?.batchedEffects ?? [];
  }

  get fxRenderEntries(): ReadonlySignal<readonly FxRenderEntry[]> {
    return this.fx?.renderEntries ?? NO_FX_ENTRIES;
  }

  /** Runs `listener` once the entity first attaches an effect, after this display has started following its effects. */
  whenFxDeclared(listener: () => void): () => void {
    return this.state.whenFxDeclared(listener);
  }

  constructor(options: PrefabDisplayOptions) {
    const { art: drawWith, sprite: state } = options;
    this.state = state;
    this.empty = 'empty' in drawWith;
    const first = state.sprite.value;
    const held = first.clip.finished && !first.clip.loop;
    if ('archive' in drawWith) {
      const { archive } = drawWith;
      const clip = { name: first.clip.name, loop: !held, none: first.clip.none };
      // A sprite built after a release (the tile woke) starts in the bank and build the json declares now: its clip
      // may exist only there, as floating_item's do.
      // A skinned sprite is first drawn in its skin: building it waits for the skin declared by then.
      const create = (clip: { name: string; loop: boolean }): ReturnType<ArchiveSpriteSource['create']> => {
        const json = this.state.sprite.value,
          { declaration, id } = declaredSkin(json),
          source = this.builtSource();
        if (!declaration || id === undefined) {
          return archive.create({ ...clip, source });
        }
        const withoutBaseBuild =
          !needsBaseBuild(declaration, id) && (!json.source || json.source === this.archiveDeclares);
        const skin = this.resolveSkin(declaration, id);
        if (skin) {
          return archive.create({ ...clip, source, skin, withoutBaseBuild });
        }
        archive.preload?.({ withoutBaseBuild });
        return this.loadSkin(declaration, id).then(() => create(clip));
      };
      this.engine = new ArchiveEngine(new ResidentSprite(options.root, create, clip, archive.initial, options.name));
    } else {
      const source =
        'source' in drawWith
          ? drawWith.source
          : {
              create: () => new THREE.Group().add(new THREE.Group()),
              release: (model: THREE.Group) => model.removeFromParent(),
            };
      let ready = 'load' in source ? source.peek() : source;
      const create = (animation: string, frame?: 'first' | 'last') => ready?.create(animation, frame);
      this.engine = new ResidentSpriteController(
        options.root,
        animation => create(animation),
        drawn => ready!.release(drawn),
        create(first.clip.name, held ? 'last' : 'first'),
        { name: first.clip.name, held },
      );
      if (options.name) {
        this.engine.model.name = options.name;
      }
      if (!ready && 'load' in source) {
        this.sourceLoading = source.load().then(
          loaded => {
            this.sourceLoading = undefined;
            if (this.disposed) {
              return;
            }
            ready = loaded;
            this.applyStatus(this.status.value);
            this.applySprite(this.json.value);
          },
          (error: unknown) => {
            this.sourceLoading = undefined;
            if (!this.disposed) {
              console.error(`Unable to load ${options.name ?? 'a sprite'}`, error);
            }
          },
        );
      }
    }
    for (const dependency of options.dependencies ?? []) {
      if (!dependency.peek()) {
        void dependency.load().catch((error: unknown) => {
          if (!this.disposed) {
            console.error(`Unable to load a dependency of ${options.name ?? 'a sprite'}`, error);
          }
        });
      }
    }
    // The controller starts in a looping or held clip; any other first clip is sent by the first snapshot.
    const plain = first.clip.percent === undefined && (first.clip.loop ? !first.clip.finished : first.clip.finished);
    this.archiveDeclares = 'archive' in drawWith ? drawWith.declares : undefined;
    this.applied = {
      clip: plain ? first.clip : undefined,
      queue: 0,
      appearance: new Map(),
      source: this.archiveDeclares,
    };
    const controller = this.engine;
    state.bind({
      get currentAnimation() {
        return controller.currentAnimation;
      },
      get numFrames() {
        return controller.numFrames;
      },
      get currentAnimationLength() {
        return controller.currentAnimationLength;
      },
      get loaded() {
        return controller.loaded;
      },
      update: dt => {
        this.alignVisual(false);
        controller.update(dt);
        this.fx?.update(dt, this.json.value);
        if (this.fx?.hasComposites) {
          controller.setComposites?.(this.fx.compositeFrames());
        }
        this.updateSymbolFollowers(this.json.value);
        for (const fx of this.symbolNodes.values()) {
          fx?.update(dt);
        }
      },
      createFollower: () => new THREE.Object3D(),
    });
    this.model.addEventListener('added', this.onAdded);
    const json = (this.json = watchSignal(state.sprite, stop => this.cleanups.push(stop)));
    const status = createMemo(() => json.get().status);
    this.status = status;
    this.cleanups.push(() => status.dispose());
    const renderLayer = createSignal<0 | 1 | 2 | undefined | null>(null);
    this.renderLayer = renderLayer;
    const followSortLayer = () =>
      createRenderEffect(() => {
        const { status, visible, ground, background, behindFoot, depthOffset } = json.get();
        if (status !== 'active' || visible === false) {
          renderLayer.set(null);
          return;
        }
        const attached = this.attachedAsFx.declared && this.attachedAsFx.get();
        const ordered = !this.empty && !attached && ground === undefined && background !== true;
        renderLayer.set(ordered ? (behindFoot ? 0 : depthOffset ? 2 : 1) : undefined);
      });
    let stopSort = followSortLayer();
    // The first attachment adds a dependency to the existing sort-layer consumer.
    this.cleanups.push(
      this.attachedAsFx.whenDeclared(() => {
        stopSort();
        stopSort = followSortLayer();
      }),
      () => stopSort(),
    );
    if (options.light) {
      const lightState = options.light;
      // Followed only once the entity declares a light: an entity without one holds no light subscription.
      this.cleanups.push(
        lightState.whenDeclared(() => {
          if (this.disposed) {
            return;
          }
          const light = watchSignal(lightState.json, stop => this.cleanups.push(stop));
          let listed: DisplayLight | undefined;
          this.cleanups.push(
            createEffect(() => {
              listed = listDisplayLight(listed, this.model, status.get() === 'active' ? light.get() : undefined);
            }),
          );
          this.cleanups.push(() => {
            listed = listDisplayLight(listed, this.model, undefined);
          });
        }),
      );
      this.cleanups.push(
        lightState.whenSlotsDeclared(() => {
          if (!this.disposed) {
            this.followParentedLights(lightState, status);
          }
        }),
      );
    }
    this.listed = new DisplaySprite(this.model, json);
    const art = watchSignal(this.engine.art, stop => this.cleanups.push(stop));
    this.cleanups.push(createRenderEffect(() => this.applyStatus(status.get())));
    state.displayStarted();
    // The drawn sprite follows each json the entity writes in the same task, as AnimState does.
    this.cleanups.push(createRenderEffect(() => this.applySprite(json.get())));
    // The followed animation and the attached effects are subscribed once the entity first declares them: an entity
    // without either holds no subscription, effect or FxAttachments for them.
    this.cleanups.push(
      state.whenAnimationFollowed(() => {
        if (this.disposed) {
          return;
        }
        const followed = watchSignal(state.animationSource, stop => this.cleanups.push(stop));
        this.cleanups.push(createEffect(() => this.follower.follow(followed.get())));
      }),
    );
    this.cleanups.push(
      state.whenFxDeclared(() => {
        if (this.disposed) {
          return;
        }
        const declaredFx = watchSignal(state.fx, stop => this.cleanups.push(stop));
        const fx = (this.fx = new FxAttachments(
          this.model,
          () => this.engine.setComposites?.(fx.compositeFrames()),
          (symbol, x, y, target, frames) => this.getSymbolPosition(symbol, x, y, target, frames),
        ));
        this.cleanups.push(fx.placedFollowers.whenDeclared(() => this.followCameraForSymbols(fx)));
        this.cleanups.push(createEffect(() => fx.apply(declaredFx.get())));
      }),
    );
    this.cleanups.push(
      createEffect(() => {
        art.get();
        this.listed.setSprite(this.engine.instanced);
        this.applySprite(this.json.value);
        this.dress(json.value);
        state.artChanged();
      }),
    );
    this.followWorldPresentation(first);
    // mushtree.lua CLIENT_OnSmokeNumberDirty / CLIENT_OnBloomedDirty's other half: the globs the smoke follows.
    const globs = first.acidGlobs;
    if (globs) {
      const look = createMemo(() => acidGlobLook(globs.smokeNumber.get(), globs.bloomed.get()));
      this.cleanups.push(() => look.dispose());
      this.acid = look;
      this.cleanups.push(createRenderEffect(() => this.dressAcidGlobs(look.get())));
    }
    displaysByModel.set(this.model, this);
  }

  private followWorldPresentation({ billboard, snowCovered: trackSnow, lunarHailBuildup: hail }: SpriteJson): void {
    const watchWorldContent = billboard || trackSnow ? getBoundWatchWorldContent() : undefined;
    if (!watchWorldContent && !hail) {
      return;
    }
    const follow = () => {
      // World inputs a display follows through its own bridges; an asleep display unsubscribes and resyncs when it wakes.
      let snowCovered: ReadonlySignal<boolean> | undefined;
      if (watchWorldContent) {
        const active = createMemo(() => this.status.get() === 'active');
        this.cleanups.push(() => active.dispose());
        // A billboard (declared by its first clip) turns to TheCamera itself, only when the camera turns. The rotation
        // changes every frame of a turn, so it applies before that frame renders, not a microtask later.
        if (billboard) {
          this.followCamera(active, watchWorldContent);
        }
        if (trackSnow) {
          snowCovered = watchWorldContent(WorldContentKey.SnowCovered, stop => this.cleanups.push(stop), { active });
        }
      }
      // worldstate.lua OnSnowCoveredChanged -> TheSim:HandleAllSnowSymbols: the engine shows or hides the `snow` layer of
      // every SnowCovered entity (declared at creation) when issnowcovered changes. One with lunar hail buildup (also
      // declared at creation) draws UpdateLunarHailBuildup's look from both, whichever of them changes; a standalone
      // display has no world snow and follows the buildup alone.
      if (snowCovered || hail) {
        const look = createMemo(() => snowLook(snowCovered?.get() ?? false, hail, hail?.workable.get()));
        this.cleanups.push(() => look.dispose());
        this.snow = look;
        this.cleanups.push(createRenderEffect(() => this.dressSnow(look.get())));
      }
    };
    if (this.status.value === 'active') {
      follow();
      return;
    }
    const stop = createRenderEffect(() => {
      if (this.status.get() === 'active') {
        this.cleanups.splice(this.cleanups.indexOf(stop), 1);
        stop();
        follow();
      }
    });
    this.cleanups.push(stop);
  }

  get model(): THREE.Group {
    return this.engine.model;
  }

  /** Mount the borrowed entity root; status changes still remove and restore it at this parent. */
  mount(parent: THREE.Object3D): void {
    if (this.disposed) {
      return;
    }
    if (this.status.value === 'asleep') {
      this.home = parent;
    } else {
      parent.add(this.model);
    }
  }

  /** The parent an asleep model returns to on wake. */
  get wakeParent(): THREE.Object3D | undefined {
    return this.home;
  }

  get isRemoved(): boolean {
    return this.disposed || this.status.value === 'removed';
  }

  /** Source owners release their shared resources after the display has returned its last sprite. */
  onDispose(callback: () => void): () => void {
    if (this.disposed) {
      callback();
      return () => {};
    }
    this.disposalHandlers.add(callback);
    return () => {
      this.disposalHandlers.delete(callback);
    };
  }

  /** A composited child supplies frame parts to its parent's merged billboard. */
  resolveFrame(): readonly ResolvedSprite[] {
    return this.engine.getResolvedFrame?.() ?? [];
  }

  /** Where a symbol of the drawn frame is in the entity root's frame; false when it has none. */
  getSymbolPosition(symbol: string, x: number, y: number, target: THREE.Vector3, frames?: SymbolFrames): boolean {
    return this.engine.getSymbolPosition?.(symbol, x, y, target, frames) ?? false;
  }

  private updateSymbolFollowers(json: SpriteJson): void {
    for (const [node, fx] of this.symbolNodes) {
      if (!json.followers?.has(node)) {
        fx?.dispose();
        node.removeFromParent();
        this.symbolNodes.delete(node);
      }
    }
    for (const [node, { symbol, x, y, fx }] of json.followers ?? []) {
      if (!this.symbolNodes.has(node)) {
        this.symbolNodes.set(node, fx && new FollowerFxSlot(node, fx, this.model.name || 'a sprite'));
        this.model.add(node);
      }
      node.visible = this.engine.getSymbolPosition?.(symbol, x, y, node.position) ?? false;
    }
  }

  /** Advance a display's animation; a billboard faces the camera when the world's camera rotation changes. */
  update(dt: number, camera?: CameraDepth): void {
    if (this.disposed || this.isRemoved || this.asleep) {
      return;
    }
    this.state.update(dt);
    const { colourTween, distanceFade, opacity } = this.json.value;
    if (colourTween || (distanceFade && camera)) {
      const colour = colourTween && sampleColourTween(colourTween);
      if (colour) {
        this.engine.setColour(colour);
      }
      const nextOpacity =
        (colour ? colour[3] : (opacity ?? 1)) * (camera ? (distanceFade?.GetOpacity(camera, dt) ?? 1) : 1);
      if (this.lastOpacity !== nextOpacity) {
        this.engine.setOpacity(nextOpacity);
        this.lastOpacity = nextOpacity;
      }
    }
  }

  /** Whether the shared batches drew this display's last frame. */
  get drawnInstanced(): boolean {
    return this.engine.drawnInstanced ?? false;
  }

  /**
   * Turns the billboard to the camera while it draws it itself. Drawn by the shared batches, which turn it in their
   * shader, it follows the camera only for what reads its turned geometry each frame (an eight-faced view, symbol
   * followers), and a pick turns it to the current camera first.
   */
  private followCamera(
    active: ReadonlySignal<boolean>,
    watchWorldContent: NonNullable<ReturnType<typeof getBoundWatchWorldContent>>,
  ): void {
    const batched = this.engine.facesCameraInBatch;
    const readsTurn = createMemo(() => {
      const json = this.json.get();
      return json.facingRotation !== undefined || (json.followers?.size ?? 0) > 0;
    });
    const following = createMemo(() => active.get() && (!batched?.get() || readsTurn.get()));
    this.cleanups.push(
      () => readsTurn.dispose(),
      () => following.dispose(),
    );
    const camera = watchWorldContent(WorldContentKey.CameraRotation, stop => this.cleanups.push(stop), {
      active: following,
    });
    this.cleanups.push(createRenderEffect(() => this.faceCamera(camera.get())));
    this.cleanups.push(
      registerPickPreparation(this.model, () => {
        const current = active.value && !following.value && peekWorldContent(WorldContentKey.CameraRotation);
        if (current && !this.facing?.equals(current)) {
          this.faceCamera(current);
        }
      }),
    );
  }

  /** A billboard the shared batches turn to the camera is turned here too while an effect stands at one of its symbols. */
  private followCameraForSymbols(fx: FxAttachments): void {
    const watchWorldContent = this.json.value.billboard ? getBoundWatchWorldContent() : undefined;
    if (!watchWorldContent || this.disposed) {
      return;
    }
    const active = createMemo(() => fx.placedFollowers.get() > 0 && this.status.get() === 'active');
    this.cleanups.push(() => active.dispose());
    const camera = watchWorldContent(WorldContentKey.CameraRotation, stop => this.cleanups.push(stop), { active });
    this.cleanups.push(
      createRenderEffect(() => {
        const rotation = camera.get();
        if (active.get()) {
          this.faceCamera(rotation);
        }
      }),
    );
  }

  /** Set by the owner that shows this display as its effect, for as long as it does. */
  setAttachedAsFx(attached: boolean): void {
    this.attachedAsFx.set(attached);
  }

  /** Camera facing belongs to the visual, preserving the entity's logical heading. */
  private faceCamera(rotation: THREE.Quaternion): void {
    if (this.disposed) {
      return;
    }
    (this.facing ??= new THREE.Quaternion()).copy(rotation);
    this.alignVisual(true);
    this.applyFacing(this.json.value);
  }

  /**
   * Holds the visual at the camera rotation against the root's. A frame only compares the root's rotation: the visual is
   * touched when the camera or the root or one of its ancestors turned, and no matrix is updated or decomposed to find out.
   */
  private alignVisual(cameraTurned: boolean): void {
    if (!this.facing) {
      return;
    }
    rootRotation.copy(this.model.quaternion);
    for (let parent = this.model.parent; parent; parent = parent.parent) {
      rootRotation.premultiply(parent.quaternion);
    }
    if (!cameraTurned && rootRotation.equals(this.alignedRoot)) {
      return;
    }
    this.alignedRoot.copy(rootRotation);
    this.engine.faceCamera(localFacing.copy(rootRotation).invert().multiply(this.facing));
  }

  private applyFacing(json: SpriteJson): void {
    if (json.facingRotation !== undefined && this.facing) {
      const direction = this.cameraDirection.set(0, 0, -1).applyQuaternion(this.facing);
      const character = json.facingMode === 4 || json.facingMode === 6;
      const heading = THREE.MathUtils.radToDeg(Math.atan2(-direction.z, -direction.x));
      const facing = (
        json.facingMode === 4
          ? fourFacingFromRotation
          : json.facingMode === 6
            ? sixFacingFromRotation
            : facingFromRotation
      )(json.facingRotation, heading);
      const source = this.resolveSource(json.source);
      const clips = source?.animations.animations.filter(
        clip => clip.name === json.clip.name && clip.bankHash === source.bank,
      );
      const clip =
        clips?.find(clip => clip.facing === facing) ?? clips?.find(clip => selectsFacing(clip.facing, facing).matches);
      this.engine.setFacing(
        facing,
        clip
          ? selectsFacing(clip.facing, facing).flipped
          : character && (facing === 4 || facing === 32 || facing === 128),
      );
    } else if (json.facing !== undefined) {
      this.engine.setFacing(json.facing, json.mirrored);
    }
  }

  /** Follow a declared pose input, with subscriptions owned by this display. */
  private followFrameSource(declaration: SpriteJson['frameSource']): void {
    if (this.frameSource?.declaration === declaration) {
      return;
    }
    this.frameSource?.stop();
    this.frameSource = undefined;
    if (!declaration) {
      return;
    }
    const cleanups: (() => void)[] = [];
    const active = createMemo(() => this.status.get() === 'active');
    cleanups.push(() => active.dispose());
    const progress = watchSignal(declaration.progress, stop => cleanups.push(stop), active);
    this.frameSource = { declaration, progress, stop: () => cleanups.splice(0).forEach(stop => stop()) };
    createRenderEffect(() => {
      progress.get();
      this.applyFrameSource(this.json.value);
    });
  }

  private applyFrameSource(json: SpriteJson, fresh = false): void {
    const progress = json.frameSource?.name === json.clip.name ? this.frameSource?.progress.value : undefined;
    const paused = json.paused === true || progress !== undefined;
    if (fresh || paused !== this.applied.paused) {
      this.applied.paused = paused;
      this.engine.setPaused?.(paused);
    }
    if (progress === undefined || !this.engine.loaded || this.engine.currentAnimation !== json.clip.name) {
      return;
    }
    const frame = this.frameIndex({ at: THREE.MathUtils.clamp(progress, 0, 1) });
    if (frame === undefined) {
      return;
    }
    const art = this.engine.art.value;
    if (
      !fresh &&
      this.progressFrame?.clip === json.clip &&
      this.progressFrame.frame === frame &&
      this.progressFrame.art === art
    ) {
      return;
    }
    this.progressFrame = { clip: json.clip, frame, art };
    this.engine.setFrame(frame);
  }

  private applyStatus(status: PrefabStatus): void {
    if (status === 'active') {
      this.wake();
      this.engine.setActive(true);
    } else if (status === 'asleep') {
      this.engine.setActive(false);
      this.asleep = true;
      this.sleep();
    } else {
      this.dispose();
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

  private applySprite(json: SpriteJson): void {
    // A removed entity's display is released by its status, whichever of the two follows the json first.
    if (json.status === 'removed') {
      return;
    }
    const { engine: controller, applied, state } = this;
    if (json.clip !== this.declaredClip?.clip) {
      this.declaredClip = { clip: json.clip, bank: json.source?.bank };
    }
    const clipInBank = this.declaredClip.bank === json.source?.bank;
    this.followFrameSource(json.frameSource);
    if (json.visible !== undefined) {
      this.model.visible = json.visible;
    }
    // The declaration the archive was made from needs no art of its own: its sprites already draw it.
    const declared = json.source === this.archiveDeclares;
    const source = declared ? undefined : this.resolveSource(json.source);
    if (json.source && !declared && !source) {
      return;
    }
    if (json.source !== applied.source) {
      applied.source = json.source;
      if (source) {
        controller.setArtSource?.(source);
      }
    }
    // A clip whose bank's art never arrived is not played in the bank that replaced it; its next clip is, as
    // AnimState:SetBank leaves nothing to play until PlayAnimation names a clip of the new bank.
    if (json.clip !== applied.clip && clipInBank) {
      const clip = json.clip;
      if (clip.none) {
        if (!controller.clearAnimation) {
          throw new Error(`${this.model.name || 'Sprite'} cannot play no animation`);
        }
        controller.clearAnimation();
      } else if (clip.percent !== undefined) {
        controller.setPercent(clip.name, clip.percent);
      } else if (clip.loop) {
        controller.start(clip.name);
      } else if (clip.finished) {
        controller.holdLastFrame(clip.name);
      } else {
        controller.playOnce(clip.name, () => state.finish(clip));
      }
      applied.clip = clip;
      applied.queue = 0;
      applied.frame = undefined;
      applied.paused = undefined;
    }
    for (; json.clip === applied.clip && applied.queue < json.queue.length; applied.queue++) {
      const entry = json.queue[applied.queue];
      controller.pushAnimation(entry.name, entry.loop);
    }
    if (json.clip === applied.clip && json.frame !== applied.frame) {
      const frame = this.frameIndex(json.frame);
      // A fractional frame waits for the clip's art; dressing the drawn sprite applies it.
      if (frame !== undefined || json.frame === undefined) {
        applied.frame = json.frame;
      }
      if (frame !== undefined) {
        controller.setFrame(frame);
      }
    }
    if (json.transient !== applied.transient) {
      applied.transient = json.transient;
      if (json.transient) {
        controller.playTransient(json.transient.name);
      }
    }
    if (
      json.facing !== applied.facing ||
      json.mirrored !== applied.mirrored ||
      json.facingRotation !== applied.facingRotation ||
      json.facingMode !== applied.facingMode
    ) {
      applied.facing = json.facing;
      applied.mirrored = json.mirrored;
      applied.facingRotation = json.facingRotation;
      applied.facingMode = json.facingMode;
      this.applyFacing(json);
    }
    if (json.colour !== applied.colour) {
      applied.colour = json.colour;
      if (json.colour) {
        controller.setColour(json.colour);
      }
    }
    if (json.opacity !== applied.opacity || json.distanceFade !== applied.distanceFade) {
      applied.opacity = json.opacity;
      applied.distanceFade = json.distanceFade;
      this.lastOpacity = json.opacity ?? 1;
      controller.setOpacity(this.lastOpacity);
    }
    if (json.tint !== applied.tint) {
      applied.tint = json.tint;
      if (json.tint) {
        controller.setTint?.(json.tint);
      }
    }
    if (json.playbackRate !== applied.playbackRate) {
      applied.playbackRate = json.playbackRate;
      controller.setPlaybackRate?.(json.playbackRate ?? 1);
    }
    this.applyFrameSource(json);
    if (json.erosion !== applied.erosion) {
      applied.erosion = json.erosion;
      if (json.erosion !== undefined) {
        controller.setErosion?.(json.erosion);
      }
    }
    if (json.animScale !== applied.animScale) {
      applied.animScale = json.animScale;
      controller.setAnimScale?.(...(json.animScale ?? [1, 1]));
    }
    if (json.oceanShading !== applied.oceanShading) {
      applied.oceanShading = json.oceanShading;
      controller.setOceanShading?.(json.oceanShading ?? NO_OCEAN_SHADING);
    }
    if (json.ground !== applied.ground) {
      applied.ground = json.ground;
      if (json.ground) {
        controller.setGround?.(json.ground.renderOrder, json.ground.flat);
      }
    }
    if (json.meshOrder !== applied.meshOrder) {
      applied.meshOrder = json.meshOrder;
      if (json.meshOrder !== undefined) {
        controller.setMeshOrder?.(json.meshOrder);
      }
    }
    if (json.depthOffset !== applied.depthOffset) {
      applied.depthOffset = json.depthOffset;
      controller.setDepthOffset?.(json.depthOffset ?? false);
    }
    if (json.visualHeight !== applied.visualHeight) {
      applied.visualHeight = json.visualHeight;
      controller.setVisualHeight(json.visualHeight ?? 0);
    }
    if (json.skinId !== applied.skinId || json.appearance.get('skin') !== applied.appearance.get('skin')) {
      applied.skinId = json.skinId;
      this.dress(json);
    }
    for (const [key, op] of json.appearance) {
      if (op.kind !== 'skin' && op.kind !== 'anim-state' && applied.appearance.get(key) !== op) {
        this.dressOne(op);
      }
    }
    applied.appearance = json.appearance;
    this.refreshAnimStates(json);
    if (this.dressedVersion !== controller.art.value) {
      this.dress(json);
    }
    this.updateSymbolFollowers(json);
  }

  /** The frame index of a json frame; a fraction resolves only once the drawn sprite knows its clip's length. */
  private frameIndex(frame: SpriteJson['frame']): number | undefined {
    if (typeof frame !== 'object') {
      return frame;
    }
    const frames = this.engine.loaded ? this.engine.numFrames : 0;
    return frames > 0 ? Math.min(frames - 1, Math.floor(frame.at * frames)) : undefined;
  }

  /** Every sprite that is drawn starts undressed: give it the entity's appearance again. */
  private dress(json: SpriteJson): void {
    const controller = this.engine;
    if (!controller.loaded) {
      return;
    }
    const declared = json.source === this.archiveDeclares;
    const source = declared ? undefined : this.resolveSource(json.source);
    if (json.source && !declared && !source) {
      return;
    }
    const fresh = this.dressedVersion !== controller.art.value;
    this.lastOpacity = undefined;
    this.dressedVersion = controller.art.value;
    const skin = json.appearance.get('skin');
    if (skin?.kind === 'skin') {
      this.dressSkin(skin.skin, json.skinId);
    }
    if (source) {
      controller.setArtSource?.(source);
    }
    this.applyFacing(json);
    const frame = this.frameIndex(json.frame);
    if (
      frame !== undefined &&
      controller.currentAnimation === json.clip.name &&
      (fresh || this.applied.frame !== json.frame)
    ) {
      controller.setFrame(frame);
      this.applied.frame = json.frame;
    }
    if (json.colour) {
      controller.setColour(json.colour);
    }
    if (json.opacity !== undefined) {
      controller.setOpacity(json.opacity);
    }
    if (json.tint) {
      controller.setTint?.(json.tint);
    }
    controller.setPlaybackRate?.(json.playbackRate ?? 1);
    this.applyFrameSource(json, fresh);
    if (json.erosion !== undefined) {
      controller.setErosion?.(json.erosion);
    }
    if (json.animScale) {
      controller.setAnimScale?.(...json.animScale);
    }
    if (json.oceanShading) {
      controller.setOceanShading?.(json.oceanShading);
    }
    if (json.ground) {
      controller.setGround?.(json.ground.renderOrder, json.ground.flat);
    }
    if (json.meshOrder !== undefined) {
      controller.setMeshOrder?.(json.meshOrder);
    }
    if (json.depthOffset) {
      controller.setDepthOffset?.(true);
    }
    for (const op of json.appearance.values()) {
      if (op.kind !== 'skin' && op.kind !== 'anim-state') {
        this.dressOne(op);
      }
    }
    if (this.snow) {
      this.dressSnow(this.snow.value);
    }
    if (this.acid) {
      this.dressAcidGlobs(this.acid.value);
    }
    this.dressAnimStates(json);
  }

  /** The snow layer's look as drawn on a SnowCovered entity; undefined for any other. */
  get snowLook(): SnowLook | undefined {
    return this.snow?.value;
  }

  /** The acid glob symbols as drawn, by symbol (true when shown); undefined without declared globs. */
  get acidGlobLook(): AcidGlobLook | undefined {
    return this.acid?.value;
  }

  private dressAcidGlobs(look: AcidGlobLook): void {
    if (!this.engine.loaded) {
      return;
    }
    for (const [symbol, shown] of look) {
      this.engine.setSymbolHidden?.(symbol, !shown);
    }
  }

  /** HandleAllSnowSymbols on this entity, with UpdateLunarHailBuildup's symbol when it has buildup. */
  private dressSnow({ shown, override }: SnowLook): void {
    if (!this.engine.loaded) {
      return;
    }
    if (override) {
      this.engine.setSymbolOverride?.(override.symbol, override.archive, override.source);
    }
    if (shown) {
      this.engine.showLayer('snow');
    } else {
      this.engine.hideLayer('snow');
    }
  }

  private dressOne(op: AppearanceJson): void {
    const controller = this.engine;
    switch (op.kind) {
      case 'skin':
        this.dressSkin(op.skin, this.json.value.skinId);
        break;
      case 'archive-symbol':
        controller.setSymbolOverride?.(op.symbol, op.archive, op.sourceSymbol);
        break;
      case 'archive-hidden':
        controller.setSymbolHidden?.(op.symbol, op.hidden);
        break;
      case 'archive-build':
        controller.setBuildArchive?.(op.archive);
        break;
      case 'layer':
        if (op.hidden) {
          controller.hideLayer(op.layer);
        } else {
          controller.showLayer(op.layer);
        }
        break;
      case 'symbols':
        controller.setSymbolOverrides(op.overrides, op.hiddenLayers);
        break;
      case 'symbol':
        controller.overrideSymbol(op.symbol, op.override);
        break;
      case 'build':
        if (op.override) {
          controller.addOverrideBuild(op.name, op.override);
        } else {
          controller.clearOverrideBuild(op.name);
        }
        break;
    }
  }

  private async loadSource(source: NamedSpriteArt): Promise<void> {
    await Promise.all([
      ...source.animationArchives.map(archive => source.art.loadAnimation(archive)),
      ...[source.buildArchive, ...(source.fallbackBuilds ?? [])].map(archive => source.art.loadBuild(archive)),
    ]);
  }

  /** The art source a newly built archive sprite starts in: none for the declaration the archive was made from. */
  private builtSource(): SpriteArtSource | undefined {
    const source = this.state.sprite.value.source;
    return source === this.archiveDeclares ? undefined : this.resolveSource(source);
  }

  private resolveSource(source: SpriteSourceJson | undefined): SpriteArtSource | undefined {
    if (!source || !('art' in source)) {
      return source;
    }
    if (this.sourceArt?.declaration === source) {
      return this.sourceArt.value;
    }
    const banks = source.animationArchives.map(archive => source.art.peekAnimation(archive)),
      build = source.art.peekBuild(source.buildArchive);
    const fallbacks = (source.fallbackBuilds ?? []).map(archive => source.art.peekBuild(archive));
    if (banks.every(isDefined) && build && fallbacks.every(value => value !== undefined)) {
      // One bank across every declared archive, as the engine resolves a clip name.
      const animations = banks.length === 1 ? banks[0] : { animations: banks.flatMap(bank => bank.animations) };
      return (this.sourceArt = {
        declaration: source,
        value: {
          animations,
          build,
          bank: smallHash(source.bank),
          fallbackBuilds: fallbacks as NonNullable<SpriteArtSource['fallbackBuilds']>,
        },
      }).value;
    }
    if (this.engine.loaded) {
      const key = `source:${JSON.stringify([source.animationArchives, source.buildArchive, source.fallbackBuilds])}`;
      if (!this.loadingArt.has(key)) {
        this.loadingArt.add(key);
        void this.loadSource(source).then(
          () => {
            this.loadingArt.delete(key);
            if (!this.disposed) {
              this.applySprite(this.json.value);
            }
          },
          (error: unknown) => {
            this.loadingArt.delete(key);
            if (!this.disposed) {
              console.error(`Unable to load ${key} for ${this.model.name || 'a sprite'}`, error);
            }
          },
        );
      }
    }
    return undefined;
  }

  /**
   * Skin assets belong to the declared owner; loading rechecks the current json before dressing anything. Until the new
   * skin's art has loaded, and the base build it needs, the sprite keeps the appearance it has.
   */
  private dressSkin(declaration: SkinJson, id: string | undefined): void {
    if (!this.engine.loaded) {
      return;
    }
    const skin = id === undefined ? undefined : this.resolveSkin(declaration, id);
    const base = needsBaseBuild(declaration, id) ? this.engine.loadBaseBuild?.() : undefined;
    if (base || (id !== undefined && !skin)) {
      const archive = id === undefined ? '' : declaration.archives[id];
      const key = `skin:${archive}:${JSON.stringify(declaration.materialOptions)}`;
      if (this.loadingArt.has(key)) {
        // The request already under way dresses the sprite.
        void base?.catch(() => undefined);
      } else {
        this.loadingArt.add(key);
        void Promise.all([base, id === undefined ? undefined : this.loadSkin(declaration, id)]).then(
          () => {
            this.loadingArt.delete(key);
            if (!this.disposed && this.engine.loaded) {
              this.dress(this.json.value);
            }
          },
          (error: unknown) => {
            this.loadingArt.delete(key);
            if (!this.disposed) {
              console.error(`Unable to load ${key} for ${this.model.name || 'a sprite'}`, error);
            }
          },
        );
      }
      return;
    }
    this.engine.setSkin(skin);
  }

  /** The skin's art as a sprite draws it, or undefined until it has loaded. */
  private resolveSkin(declaration: SkinJson, id: string): SpriteSkin | undefined {
    const archive = declaration.archives[id];
    if (!archive) {
      throw new Error(`Unsupported skin ${id} for ${this.model.name || 'a sprite'}`);
    }
    const build = declaration.art.peekBuild(archive, declaration.materialOptions);
    const banks = declaration.animationBanks?.[id] ?? [];
    const animations = banks.length ? declaration.art.peekAnimation(archive) : undefined;
    if (!build || (banks.length && !animations)) {
      return undefined;
    }
    const previous = this.skin;
    if (
      previous?.declaration !== declaration ||
      previous.id !== id ||
      previous.value.build !== build.build ||
      previous.value.animations !== animations
    ) {
      this.skin = {
        declaration,
        id,
        value: {
          ...build,
          animations,
          symbols: declaration.symbols && new Set(declaration.symbols.map(smallHash)),
          baseSymbols: new Set(declaration.baseSymbols?.map(smallHash)),
          animationBanks: new Set(banks.map(smallHash)),
        },
      };
    }
    return this.skin!.value;
  }

  private async loadSkin(declaration: SkinJson, id: string): Promise<void> {
    const archive = declaration.archives[id];
    if (!archive) {
      throw new Error(`Unsupported skin ${id} for ${this.model.name || 'a sprite'}`);
    }
    await Promise.all([
      declaration.art.loadBuild(archive, declaration.materialOptions),
      declaration.animationBanks?.[id]?.length ? declaration.art.loadAnimation(archive) : undefined,
    ]);
  }

  /**
   * The entity's own AnimState and the slots other entities declared on it, merged in that order. Each names its art; what
   * has loaded is drawn now and the rest is loaded from that declaration's art source. Each load dresses whatever is declared
   * once it lands, so a declaration replaced meanwhile only leaves the art cached.
   */
  private dressAnimStates(json: SpriteJson): void {
    const declared = animStateDeclarations(json.appearance);
    if (declared.length === 0 && !this.animStateDressed) {
      return;
    }
    this.animStateDressed = declared.length > 0;
    this.engine.setAnimState?.(
      mergeAnimStates(
        declared.map(([key, op]) => {
          const snapshot = op.state.value,
            followed = this.animStates.get(key);
          if (followed?.op === op) {
            followed.drawn = snapshot;
          }
          const { state, missing } = resolveAnimState(snapshot, op.art);
          if (op.art) {
            this.loadAnimStateArt(key, op.art, missing);
          }
          return state;
        }),
      ),
    );
  }

  /**
   * Follows each declared AnimState's own signal, as FxAttachments follows an effect's `active`: a declaration that changes
   * redraws the merged state, and one taken away stops being followed. A frame also catches a change its effect has not run for yet.
   */
  private refreshAnimStates(json: SpriteJson): void {
    const declared = new Map(animStateDeclarations(json.appearance));
    let changed = false;
    for (const [key, entry] of [...this.animStates]) {
      if (declared.get(key) === entry.op) {
        continue;
      }
      entry.stop();
      this.animStates.delete(key);
      changed = true;
    }
    for (const [key, op] of declared) {
      const followed = this.animStates.get(key);
      if (followed) {
        changed ||= followed.drawn !== op.state.value;
        continue;
      }
      const entry: { op: typeof op; drawn?: AnimStateJson; stop(): void } = {
        op,
        drawn: op.state.value,
        stop: () => {},
      };
      this.animStates.set(key, entry);
      // The watched signal owns the effect that reads it: stopping the bridge stops both.
      const state = watchSignal(op.state, stop => {
        entry.stop = stop;
      });
      createEffect(() => {
        if (state.get() !== entry.drawn && !this.disposed) {
          this.dressAnimStates(this.json.value);
        }
      });
      changed = true;
    }
    if (changed) {
      this.dressAnimStates(json);
    }
  }

  /**
   * Lights other entities parent here (`LightState.declare`) stand at this model and go out while this entity is not active.
   * Each declared signal is followed as FxAttachments follows an effect's `active`; one taken away is unlisted.
   */
  private followParentedLights(light: LightState, status: ReadonlySignal<PrefabStatus>): void {
    const followed = new Map<
      string,
      { readonly source: ReadonlySignal<LightJson | undefined>; listed?: DisplayLight; stop(): void }
    >();
    const unlist = (key: string) => {
      const entry = followed.get(key)!;
      entry.stop();
      entry.listed = listDisplayLight(entry.listed, this.model, undefined);
      followed.delete(key);
    };
    const slots = watchSignal(light.slots, stop => this.cleanups.push(stop));
    this.cleanups.push(
      createEffect(() => {
        const declared = slots.get();
        for (const [key, entry] of [...followed]) {
          if (declared.get(key) !== entry.source) {
            unlist(key);
          }
        }
        for (const [key, source] of declared) {
          if (followed.has(key)) {
            continue;
          }
          const entry: { readonly source: typeof source; listed?: DisplayLight; stop(): void } = {
            source,
            stop: () => {},
          };
          followed.set(key, entry);
          // The watched signal owns the effect that reads it: stopping the bridge stops both.
          const json = watchSignal(source, stop => {
            entry.stop = stop;
          });
          createEffect(() => {
            entry.listed = listDisplayLight(
              entry.listed,
              this.model,
              status.get() === 'active' ? json.get() : undefined,
            );
          });
        }
      }),
    );
    this.cleanups.push(() => {
      for (const key of [...followed.keys()]) {
        unlist(key);
      }
    });
  }

  private stopAnimStates(): void {
    for (const entry of this.animStates.values()) {
      entry.stop();
    }
    this.animStates.clear();
  }

  private loadAnimStateArt(
    slot: string,
    art: AnimStateArt,
    missing: ReturnType<typeof resolveAnimState>['missing'],
  ): void {
    const load = (name: string, request: () => Promise<unknown>) => {
      const key = `${slot}:${name}`;
      if (this.loadingArt.has(key)) {
        return;
      }
      this.loadingArt.add(key);
      void request().then(
        () => {
          this.loadingArt.delete(key);
          if (!this.disposed && this.engine.loaded) {
            this.dressAnimStates(this.json.value);
          }
        },
        (error: unknown) => {
          this.loadingArt.delete(key);
          if (!this.disposed) {
            console.error(`Unable to load ${name} for ${this.model.name || 'a sprite'}`, error);
          }
        },
      );
    };
    for (const archive of missing.builds) {
      load(`build:${archive}`, () => art.loadBuild(archive));
    }
    for (const archive of missing.animations) {
      load(`anim:${archive}`, () => art.loadAnimation(archive));
    }
  }

  /** Settles once this entity's sprite source, the art its AnimState names, its follower effects and its declared FX entities have loaded. */
  async artLoaded(): Promise<void> {
    await this.sourceLoading;
    await this.engine.pending;
    this.updateSymbolFollowers(this.json.value);
    await Promise.all([...this.symbolNodes.values()].map(fx => fx?.loaded));
    // The FX of a fresh declaration reach their displays in a later task.
    await new Promise(resolve => setTimeout(resolve, 0));
    await Promise.all([
      ...[...this.state.peekFx().values()].map(fx => fx.display?.artLoaded()),
      this.fx?.framesLoaded(),
    ]);
    for (;;) {
      if (this.disposed) {
        return;
      }
      const json = this.json.value,
        skin = json.appearance.get('skin');
      const requests: Promise<unknown>[] = [];
      if (
        json.source &&
        json.source !== this.archiveDeclares &&
        'art' in json.source &&
        !this.resolveSource(json.source)
      ) {
        requests.push(this.loadSource(json.source));
      }
      if (skin?.kind === 'skin' && needsBaseBuild(skin.skin, json.skinId)) {
        const base = this.engine.loadBaseBuild?.();
        if (base) {
          requests.push(base);
        }
      }
      if (skin?.kind === 'skin' && json.skinId !== undefined) {
        const { art, archives, materialOptions, animationBanks } = skin.skin,
          archive = archives[json.skinId];
        if (!archive) {
          throw new Error(`Unsupported skin ${json.skinId}`);
        }
        if (!art.peekBuild(archive, materialOptions)) {
          requests.push(art.loadBuild(archive, materialOptions));
        }
        if (animationBanks?.[json.skinId]?.length && !art.peekAnimation(archive)) {
          requests.push(art.loadAnimation(archive));
        }
      }
      for (const [, op] of animStateDeclarations(json.appearance)) {
        const art = op.art;
        if (!art) {
          continue;
        }
        const { missing } = resolveAnimState(op.state.value, art);
        requests.push(
          ...[...missing.builds].map(archive => art.loadBuild(archive)),
          ...[...missing.animations].map(archive => art.loadAnimation(archive)),
        );
      }
      if (requests.length === 0) {
        this.applySprite(json);
        this.dress(json);
        return;
      }
      await Promise.all(requests);
      // The display's own load callbacks dress the sprite first.
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }

  /** Releases the drawn sprite and the model; the shared source stays with its owner. */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    displaysByModel.delete(this.model);
    this.asleep = false;
    this.home = undefined;
    this.model.removeEventListener('added', this.onAdded);
    for (const stop of this.cleanups.splice(0)) {
      stop();
    }
    this.stopAnimStates();
    this.frameSource?.stop();
    this.frameSource = undefined;
    this.follower.dispose();
    this.fx?.dispose();
    this.state.bind(undefined);
    this.engine.dispose();
    this.listed.dispose();
    for (const [node, fx] of this.symbolNodes) {
      fx?.dispose();
      node.removeFromParent();
    }
    this.symbolNodes.clear();
    this.model.removeFromParent();
    for (const dispose of this.disposalHandlers) {
      dispose();
    }
    this.disposalHandlers.clear();
  }
}
