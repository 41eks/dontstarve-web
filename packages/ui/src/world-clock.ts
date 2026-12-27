import { loadImageAtlas } from '@dontstarve-web/animation/imageAtlas';
import { loadUiAnim, type UiAnimAsset } from '@dontstarve-web/animation/uiAnim';
import type { DecodedTexture } from '@dontstarve-web/animation/parseKtex';
import { UiAnimState } from '@dontstarve-web/display/uiAnimState';
import { UiDisplay, type CanvasSize, type UiImageJson, type UiTextJson } from '@dontstarve-web/display/uiDisplay';
import {
  createMemo,
  createEffect,
  createSignal,
  clockstate,
  moonphasestate,
  type Memo,
  type ReadonlySignal,
  type WorldPhase,
  type WorldMoonPhase,
} from '@dontstarve-web/signals';

type ClockPhase = WorldPhase;
interface WorldClockState {
  cycles: number;
  phase: ClockPhase;
  /** Fraction of the complete day, as in clocktick.time. */
  time: number;
  daySegments: number;
  duskSegments: number;
  moonPhase: WorldMoonPhase;
  waxing: boolean;
  playerAge?: number;
}

type ClockAssets = {
  clock: UiAnimAsset;
  moon: UiAnimAsset;
  moonPhases: UiAnimAsset;
  face: HTMLCanvasElement;
  rim: HTMLCanvasElement;
  hand: HTMLCanvasElement;
  wedges: HTMLCanvasElement[];
};

const TRANSITIONS: Record<ClockPhase, string> = {
  day: 'trans_night_day',
  dusk: 'trans_day_dusk',
  night: 'trans_dusk_night',
};
const requests = new Map<string, Promise<ClockAssets>>();

function textureCanvas(texture: DecodedTexture): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = texture.width;
  canvas.height = texture.height;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(texture.width, texture.height);
  image.data.set(texture.pixels);
  context.putImageData(image, 0, 0);
  return canvas;
}

function loadClockAssets(dataRoot: string): Promise<ClockAssets> {
  let request = requests.get(dataRoot);
  if (request) {
    return request;
  }
  request = (async () => {
    const animRoot = `${dataRoot}anim`;
    const [clock, moon, moonPhases, hud] = await Promise.all([
      loadUiAnim(animRoot, 'clock_transitions'),
      loadUiAnim(animRoot, 'moon_phases_clock'),
      loadUiAnim(animRoot, 'moon_phases', false),
      loadImageAtlas(`${dataRoot}databundles/images.zip`, 'images/hud.xml'),
    ]);
    const wedge = textureCanvas(hud.require('clock_wedge.tex'));
    const wedges = Array.from({ length: 4 }, (_, index) => {
      const canvas = document.createElement('canvas');
      canvas.width = wedge.width;
      canvas.height = wedge.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(wedge, 0, 0);
      const image = context.getImageData(0, 0, canvas.width, canvas.height);
      const color = index < 2 ? [254, 212, 86] : [165, 91, 82];
      const darken = index % 2 === 0 ? 0.75 : 1;
      for (let pixel = 0; pixel < image.data.length; pixel += 4) {
        for (let channel = 0; channel < 3; channel++) {
          image.data[pixel + channel] *= (color[channel] / 255) * darken;
        }
      }
      context.putImageData(image, 0, 0);
      return canvas;
    });
    return {
      clock,
      moon,
      moonPhases,
      face: textureCanvas(hud.require('clock_NIGHT.tex')),
      rim: textureCanvas(hud.require('clock_rim.tex')),
      hand: textureCanvas(hud.require('clock_hand.tex')),
      wedges,
    };
  })();
  requests.set(dataRoot, request);
  void request.catch(() => requests.delete(dataRoot));
  return request;
}

/** The clock's view, in UI units; the clock's origin sits 20 units right of its centre. */
const VIEW = { width: 182, height: 144 };
const ORIGIN_X = 20;

function moonSymbol(moonPhase: WorldMoonPhase, waxing: boolean): string {
  if (moonPhase === 'full' || moonPhase === 'new') {
    return `moon_${moonPhase}`;
  }
  return `moon_${moonPhase === 'threequarter' ? 'three_quarter' : moonPhase}${waxing ? '_wax' : ''}`;
}

function centeredImage(image: HTMLCanvasElement, rotation?: number): UiImageJson {
  const width = image.width * 0.5,
    height = image.height * 0.5;
  return { image, x: -width / 2, y: -height / 2, width, height, rotation };
}

function clockText(text: string, y: number, size: number): UiTextJson {
  return {
    text,
    x: 5,
    y,
    font: `700 ${size}px Georgia, 'Noto Sans SC', serif`,
    colour: '#ece4ce',
    shadowColour: '#17140f',
    shadowBlur: 2,
  };
}

/**
 * widgets/uiclock.lua's children and what they show, declared from the world's clock. UIClock's child order is moon,
 * transition, face, wedges, rim, hand, text: the first two animate, and the rest change only with the clock's progress.
 */
class UIClock {
  readonly moonanim: UiAnimState;
  readonly anim: UiAnimState;
  readonly images: Memo<readonly UiImageJson[]>;
  readonly title: Memo<UiTextJson>;
  readonly dayText: Memo<UiTextJson>;
  private readonly assets: ClockAssets;
  private readonly stop: () => void;

  constructor(assets: ClockAssets, state: Memo<WorldClockState>, focused: ReadonlySignal<boolean>) {
    this.assets = assets;
    this.moonanim = new UiAnimState(assets.moon);
    this.anim = new UiAnimState(assets.clock);
    this.images = createMemo(() => {
      const { time, daySegments, duskSegments } = state.get();
      const wedges = Array.from({ length: daySegments + duskSegments }, (_, index): UiImageJson => {
        const image = assets.wedges[(index < daySegments ? 0 : 2) + (index % 2)];
        const height = image.height * 0.4;
        return { image, x: 0, y: -height, width: image.width * 0.4, height, rotation: (index * Math.PI) / 8 };
      });
      return [
        centeredImage(assets.face),
        ...wedges,
        centeredImage(assets.rim),
        centeredImage(assets.hand, time * 2 * Math.PI),
      ];
    });
    this.title = createMemo(() => clockText(focused.get() ? '已生存' : '世界', -12, 16));
    this.dayText = createMemo(() => {
      const { cycles, playerAge } = state.get();
      const day = cycles + 1;
      return clockText(`${focused.get() ? (playerAge ?? day) : day}日`, 12, 20);
    });
    let previous: WorldClockState | undefined;
    this.stop = createEffect(() => {
      const next = state.get();
      this.selectAnimations(next, previous);
      previous = next;
    });
  }

  dispose(): void {
    this.stop();
    this.images.dispose();
    this.title.dispose();
    this.dayText.dispose();
  }

  private selectAnimations(state: WorldClockState, previous?: WorldClockState): void {
    this.moonanim.OverrideSymbol('swap_moon', this.assets.moonPhases, moonSymbol(state.moonPhase, state.waxing));
    const idle = `idle_${state.phase}`;
    if (!previous) {
      this.anim.PlayAnimation(idle, true);
      if (state.phase === 'night') {
        this.moonanim.PlayAnimation('idle', true);
      } else {
        this.moonanim.PlayAnimation('hidden');
      }
      return;
    }
    const phaseChanged = previous.phase !== state.phase;
    if (phaseChanged) {
      this.playTransition(TRANSITIONS[state.phase], idle);
      if (previous.phase === 'night') {
        this.moonanim.PlayAnimation('trans_in');
      }
    }
    if (
      state.phase === 'night' &&
      (phaseChanged || previous.moonPhase !== state.moonPhase || previous.waxing !== state.waxing)
    ) {
      this.moonanim.PlayAnimation('trans_out');
      this.moonanim.PushAnimation('idle', true);
    }
    const prevSegment = Math.floor(previous.time * 16);
    const nextSegment = Math.floor(state.time * 16);
    // uiclock.lua OnClockTick: pulse only when crossing a daytime wedge.
    if (prevSegment < state.daySegments && prevSegment !== nextSegment && nextSegment < state.daySegments) {
      this.playTransition('pulse_day', idle);
    }
  }

  private playTransition(name: string, idle: string): void {
    this.anim.PlayAnimation(name);
    this.anim.PushAnimation(idle, true);
  }
}

/**
 * UIClockPage's layered DST clock, fitted to the survival HUD. The animated children and the face have a canvas each,
 * so an animation frame never repaints the wedges, hand and text, and the clock's progress never repaints the moon.
 */
export class WorldClock {
  private readonly state = createMemo<WorldClockState>(() => {
    const clock = clockstate.get();
    const daySegments = clock.daySegments ?? 10,
      duskSegments = clock.duskSegments ?? 4;
    const phaseStart = clock.phase === 'day' ? 0 : clock.phase === 'dusk' ? daySegments : daySegments + duskSegments;
    const phaseSegments =
      clock.phase === 'day' ? daySegments : clock.phase === 'dusk' ? duskSegments : 16 - daySegments - duskSegments;
    return {
      cycles: clock.cycles ?? 0,
      phase: clock.phase,
      time: clock.time ?? (phaseStart + ('timeinphase' in clock ? clock.timeinphase : 0) * phaseSegments) / 16,
      daySegments,
      duskSegments,
      moonPhase: moonphasestate.get(),
      waxing: clock.waxing ?? true,
      playerAge: clock.playerAge,
    };
  });
  private readonly focused = createSignal(false);
  private readonly size = createSignal<CanvasSize>({ width: 1, height: 1 });
  private readonly canvas: HTMLCanvasElement;
  private readonly faceCanvas: HTMLCanvasElement;
  private readonly observer: ResizeObserver;
  private widget?: UIClock;
  private displays: readonly UiDisplay[] = [];
  private stops: readonly (() => void)[] = [];
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, faceCanvas: HTMLCanvasElement, dataRoot: string) {
    this.canvas = canvas;
    this.faceCanvas = faceCanvas;
    canvas.dataset.state = 'loading';
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    canvas.parentElement!.addEventListener('mouseenter', this.showSurvived);
    canvas.parentElement!.addEventListener('mouseleave', this.hideSurvived);
    canvas.parentElement!.addEventListener('focus', this.showSurvived);
    canvas.parentElement!.addEventListener('blur', this.hideSurvived);
    void loadClockAssets(dataRoot)
      .then(assets => {
        if (this.disposed) {
          return;
        }
        this.resize();
        this.show(assets);
        canvas.dataset.state = 'ready';
      })
      .catch((error: unknown) => {
        if (this.disposed) {
          return;
        }
        canvas.dataset.state = 'error';
        canvas.dataset.error = error instanceof Error ? error.message : String(error);
      });
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stops.forEach(stop => stop());
    this.displays.forEach(display => display.dispose());
    this.widget?.dispose();
    this.state.dispose();
    this.observer.disconnect();
    this.canvas.parentElement!.removeEventListener('mouseenter', this.showSurvived);
    this.canvas.parentElement!.removeEventListener('mouseleave', this.hideSurvived);
    this.canvas.parentElement!.removeEventListener('focus', this.showSurvived);
    this.canvas.parentElement!.removeEventListener('blur', this.hideSurvived);
  }

  private readonly showSurvived = () => this.focused.set(true);
  private readonly hideSurvived = () => this.focused.set(false);

  private resize(): void {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(this.canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(this.canvas.clientHeight * ratio));
    if (this.size.value.width !== width || this.size.value.height !== height) {
      this.size.set({ width, height });
    }
  }

  /** Only active game frames advance decorative animation, never clock progress. */
  advanceAnimation(dt: number): void {
    for (const display of this.displays) {
      display.update(dt * 1000);
    }
  }

  private show(assets: ClockAssets): void {
    const { canvas, faceCanvas, size, state } = this;
    const widget = new UIClock(assets, state, this.focused);
    const layout = { size, view: VIEW, originX: ORIGIN_X };
    const animated = new UiDisplay({ ...layout, canvas, nodes: [widget.moonanim, widget.anim] });
    const face = new UiDisplay({
      ...layout,
      canvas: faceCanvas,
      nodes: [{ images: widget.images }, { text: widget.title }, { text: widget.dayText }],
    });
    this.widget = widget;
    this.displays = [animated, face];
    const picture = animated.picture(widget.anim);
    this.stops = [
      createEffect(() => {
        const name = picture.get()!.animation.name;
        if (canvas.dataset.animation !== name) {
          canvas.dataset.animation = name;
        }
      }),
      createEffect(() => this.describe(state.get())),
    ];
  }

  private describe({ phase, time, cycles, moonPhase, waxing }: WorldClockState): void {
    const day = cycles + 1;
    const target = this.canvas;
    target.dataset.phase = phase;
    target.dataset.moon = phase === 'night' ? 'visible' : 'hidden';
    target.dataset.rotation = (time * 360).toFixed(2);
    target.dataset.day = String(day);
    target.dataset.moonPhase = moonPhase;
    target.dataset.moonSymbol = moonSymbol(moonPhase, waxing);
    target.parentElement!.setAttribute(
      'aria-label',
      `世界第 ${day} 日，${{ day: '白天', dusk: '黄昏', night: '夜晚' }[phase]}`,
    );
  }
}
