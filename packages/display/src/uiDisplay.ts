import { loadAnim, smallHash, type Animation } from '@dontstarve-web/animation/animationAssets';
import { drawFrame, loadUiAnim, type SymbolOverride, type UiAnimAsset } from '@dontstarve-web/animation/uiAnim';
import { UiAnimPlayer, type UiAnimPicture } from '@dontstarve-web/animation/uiAnimPlayer';
import {
  createEffect,
  createMemo,
  createRenderEffect,
  createSignal,
  untrack,
  watchSignal,
  type ReadonlySignal,
} from '@dontstarve-web/signals';
import { UiAnimState } from './uiAnimState';
import { UiArchiveAnimState, type UiArchiveArtJson } from './uiArchiveAnimState';

export interface UiTextJson {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly font: string;
  readonly colour: string;
  readonly shadowColour: string;
  readonly shadowBlur: number;
}

/** An image drawn at (x, y), after turning by `rotation` radians about the widget's origin. */
export interface UiImageJson {
  readonly image: HTMLCanvasElement;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rotation?: number;
}

/** A widget's child: a UIAnim, or the texts and images it declares (undefined while hidden). */
export type UiNode =
  | UiAnimState
  | UiArchiveAnimState
  | { readonly text: ReadonlySignal<UiTextJson | undefined> }
  | { readonly images: ReadonlySignal<readonly UiImageJson[]> };

export interface CanvasSize {
  readonly width: number;
  readonly height: number;
}

export interface UiDisplayOptions {
  readonly canvas: HTMLCanvasElement;
  /** Children in drawing order. */
  readonly nodes: readonly UiNode[];
  /** The canvas's size in pixels. */
  readonly size: ReadonlySignal<CanvasSize>;
  /** The UI units the canvas shows, fitted to its size. */
  readonly view: CanvasSize;
  /** The widget origin's offset from the canvas centre, in UI units. */
  readonly originX?: number;
  readonly originY?: number;
}

function drawText(context: CanvasRenderingContext2D, json: UiTextJson): void {
  context.save();
  context.fillStyle = json.colour;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.shadowColor = json.shadowColour;
  context.shadowBlur = json.shadowBlur;
  context.font = json.font;
  context.fillText(json.text, json.x, json.y);
  context.restore();
}

function drawImages(context: CanvasRenderingContext2D, images: readonly UiImageJson[]): void {
  for (const { image, x, y, width, height, rotation } of images) {
    context.save();
    if (rotation) {
      context.rotate(rotation);
    }
    context.drawImage(image, x, y, width, height);
    context.restore();
  }
}

/**
 * Draws one HUD widget's declared children on its canvas. It follows their signals and plays each UIAnim's clips; the
 * canvas repaints in an effect that reads only what is shown, so it reruns when the picture changes, not every frame.
 */
export class UiDisplay {
  private readonly players = new Map<UiAnimState | UiArchiveAnimState, UiAnimPlayer>();
  private readonly stops: (() => void)[] = [];

  constructor({ canvas, nodes, size, view, originX = 0, originY = 0 }: UiDisplayOptions) {
    const paints = nodes.map(node => this.bind(node));
    const canvasSize = this.follow(size);
    const context = canvas.getContext('2d')!;
    this.stops.push(
      createEffect(() => {
        const { width, height } = canvasSize.get();
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        const scale = Math.min(width / view.width, height / view.height);
        context.resetTransform();
        context.clearRect(0, 0, width, height);
        context.setTransform(scale, 0, 0, scale, width / 2 + originX * scale, height / 2 + originY * scale);
        for (const paint of paints) {
          paint(context);
        }
      }),
    );
  }

  private follow<T>(source: ReadonlySignal<T>): ReadonlySignal<T> {
    return watchSignal(source, stop => this.stops.push(stop));
  }

  /** Follows one child and returns its drawing, which reads the child's signals. */
  private bind(node: UiNode): (context: CanvasRenderingContext2D) => void {
    if (node instanceof UiArchiveAnimState) {
      return this.bindArchive(node);
    }
    if (node instanceof UiAnimState) {
      const player = new UiAnimPlayer(node.art);
      this.players.set(node, player);
      node.bindProbe(player);
      const playback = this.follow(node.playback);
      // A widget may ask for the frame of the clip it has just played, so the player follows within the same task.
      this.stops.push(
        createRenderEffect(() => {
          const json = playback.get();
          untrack(() => player.set(json));
        }),
      );
      const look = this.follow(node.look);
      return context => {
        const options = look.get();
        if (!options.visible) {
          return;
        }
        const picture = player.picture.get();
        if (picture) {
          drawFrame(context, node.art, picture.animation, picture.frame, options);
        }
      };
    }
    if ('text' in node) {
      const text = this.follow(node.text);
      return context => {
        const json = text.get();
        if (json) {
          drawText(context, json);
        }
      };
    }
    const images = this.follow(node.images);
    return context => drawImages(context, images.get());
  }

  /**
   * A UIAnim that names its art: the display loads the bank's anim.bin archives, the build and every build its overrides
   * name, and draws once they have loaded. The player is made with the first loaded art and keeps its clips' time when a
   * later SetBank or SetBuild changes the art.
   */
  private bindArchive(node: UiArchiveAnimState): (context: CanvasRenderingContext2D) => void {
    const art = this.follow(node.art);
    const json = this.follow(node.json);
    const playback = this.follow(node.playback);
    const look = this.follow(node.look);
    const loads = createSignal(0);
    const builds = new Map<string, UiAnimAsset | null>();
    const anims = new Map<string, readonly Animation[] | null>();
    const loaded = () => loads.set(loads.value + 1);
    const build = (root: string, archive: string): UiAnimAsset | undefined => {
      const key = `${root}/${archive}`;
      if (!builds.has(key)) {
        builds.set(key, null);
        loadUiAnim(root, archive.replace(/\.zip$/, ''), false).then(asset => {
          builds.set(key, asset);
          loaded();
        }, console.error);
      }
      return builds.get(key) ?? undefined;
    };
    const animations = (root: string, archive: string): readonly Animation[] | undefined => {
      const key = `${root}/${archive}`;
      if (!anims.has(key)) {
        anims.set(key, null);
        loadAnim(archive, root).then(parsed => {
          anims.set(key, parsed.animations);
          loaded();
        }, console.error);
      }
      return anims.get(key) ?? undefined;
    };
    // The bank's clips over the build: AnimState:PlayAnimation finds a clip of the bank in whichever archive holds it, the
    // facing's own when the bank has one per facing.
    const asset = createMemo((): UiAnimAsset | undefined => {
      loads.get();
      const { animRoot, animationArchives, bank, build: buildArchive, facing }: UiArchiveArtJson = art.get();
      if (bank === undefined || buildArchive === undefined) {
        return undefined;
      }
      const base = untrack(() => build(animRoot, buildArchive));
      const lists = untrack(() => animationArchives.map(archive => animations(animRoot, archive)));
      if (!base || lists.some(list => !list)) {
        return undefined;
      }
      const bankHash = smallHash(bank);
      const clips = new Map<string, Animation>();
      for (const animation of lists.flatMap(list => list!)) {
        if (animation.bankHash !== bankHash) {
          continue;
        }
        const held = clips.get(animation.name);
        if (!held || ((held.facing & facing) === 0 && (animation.facing & facing) !== 0)) {
          clips.set(animation.name, animation);
        }
      }
      return { ...base, animations: clips };
    });
    // The builds the overrides name, resolved to the first source whose build has the symbol.
    const resolved = createMemo(() => {
      loads.get();
      const { animRoot } = art.get();
      const { overrides, overrideBuilds = [], hiddenLayers, hiddenSymbols } = json.get();
      return untrack(() => {
        const symbolOverrides = new Map<number, SymbolOverride>();
        for (const [hash, { sources }] of overrides) {
          for (const source of sources) {
            const asset = build(animRoot, source.archive);
            if (asset?.buildPackage.build.symbols.has(source.symbol)) {
              symbolOverrides.set(hash, { asset, symbol: source.symbol });
              break;
            }
          }
        }
        const below = overrideBuilds
          .map(archive => build(animRoot, archive))
          .filter((asset): asset is UiAnimAsset => asset !== undefined);
        return { overrides: symbolOverrides, overrideBuilds: below, hiddenLayers, hiddenSymbols };
      });
    });
    const player = createSignal<UiAnimPlayer | undefined>(undefined);
    this.stops.push(
      createRenderEffect(() => {
        const current = asset.get();
        untrack(() => {
          if (!current) {
            return;
          }
          const existing = player.value;
          if (existing) {
            existing.setArt(current);
            return;
          }
          const made = new UiAnimPlayer(current);
          this.players.set(node, made);
          node.bindProbe(made);
          made.set(playback.value);
          player.set(made);
        });
      }),
      createRenderEffect(() => {
        const json = playback.get();
        untrack(() => player.value?.set(json));
      }),
    );
    return context => {
      const options = look.get();
      const playing = player.get();
      const current = asset.get();
      if (!options.visible || !playing || !current) {
        return;
      }
      const picture = playing.picture.get();
      if (picture) {
        drawFrame(context, current, picture.animation, picture.frame, { ...options, ...resolved.get() });
      }
    };
  }

  /** What a child UIAnim currently draws. */
  picture(state: UiAnimState | UiArchiveAnimState): ReadonlySignal<UiAnimPicture | undefined> {
    return this.players.get(state)!.picture;
  }

  /** Advances the children's clips by `dt` milliseconds of active game frames. */
  update(dt: number): void {
    for (const [state, player] of this.players) {
      if (!(state instanceof UiArchiveAnimState && state.paused)) {
        player.update(dt);
      }
    }
  }

  dispose(): void {
    this.stops.splice(0).forEach(stop => stop());
    for (const state of this.players.keys()) {
      state.bindProbe(undefined);
    }
    this.players.clear();
  }
}
