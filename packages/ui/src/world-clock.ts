import { TheSim } from '@dontstarve-web/prefab/TheSim';
import { loadImageAtlas } from '@dontstarve-web/animation/imageAtlas';
import { loadUiAnim, type UiAnimAsset } from '@dontstarve-web/animation/uiAnim';
import type { DecodedTexture } from '@dontstarve-web/animation/parseKtex';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { PrefabInstance } from '@dontstarve-web/prefab/prefabInstance';
import { UiAnimState } from '@dontstarve-web/display/uiAnimState';
import {
  UiDisplay,
  type CanvasSize,
  type UiImageJson,
  type UiNode,
  type UiTextJson,
} from '@dontstarve-web/display/uiDisplay';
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

interface DialAssets {
  readonly face: HTMLCanvasElement;
  readonly hand: HTMLCanvasElement;
  /** Day darkened and plain, then dusk darkened and plain. */
  readonly wedges: readonly HTMLCanvasElement[];
}
interface ClockAssets extends DialAssets {
  readonly clock: UiAnimAsset;
  readonly moon: UiAnimAsset;
  readonly moonPhases: UiAnimAsset;
  readonly rim: HTMLCanvasElement;
}
export interface CaveClockAssets extends DialAssets {
  /** cave_clock: the rim, whose shutters open and close. */
  readonly rim: UiAnimAsset;
}

/** DAY_COLOUR, DUSK_COLOUR, CAVE_DAY_COLOUR and CAVE_DUSK_COLOUR, of 255. */
const SEG_COLOURS = [
  [254, 212, 86],
  [165, 91, 82],
] as const;
const CAVE_SEG_COLOURS = [
  [174, 195, 108],
  [113, 127, 108],
] as const;
const DARKEN_PERCENT = 0.75;
const FRAMES = 1 / 30;

const TRANSITIONS: Record<ClockPhase, string> = {
  day: 'trans_night_day',
  dusk: 'trans_day_dusk',
  night: 'trans_dusk_night',
};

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

/** `load` once per data root; a failed load is retried by the next caller. */
function shared<T>(load: (dataRoot: string) => Promise<T>): (dataRoot: string) => Promise<T> {
  const requests = new Map<string, Promise<T>>();
  return dataRoot => {
    let request = requests.get(dataRoot);
    if (!request) {
      request = load(dataRoot);
      requests.set(dataRoot, request);
      void request.catch(() => requests.delete(dataRoot));
    }
    return request;
  };
}

const loadHud = (dataRoot: string) => loadImageAtlas(`${dataRoot}databundles/images.zip`, 'images/hud.xml');

function dialAssets(
  hud: Awaited<ReturnType<typeof loadHud>>,
  colours: readonly (readonly [number, number, number])[],
): DialAssets {
  const wedge = textureCanvas(hud.require('clock_wedge.tex'));
  const wedges = Array.from({ length: 4 }, (_, index) => {
    const canvas = document.createElement('canvas');
    canvas.width = wedge.width;
    canvas.height = wedge.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(wedge, 0, 0);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const color = colours[index < 2 ? 0 : 1];
    const darken = index % 2 === 0 ? DARKEN_PERCENT : 1;
    for (let pixel = 0; pixel < image.data.length; pixel += 4) {
      for (let channel = 0; channel < 3; channel++) {
        image.data[pixel + channel] *= (color[channel] / 255) * darken;
      }
    }
    context.putImageData(image, 0, 0);
    return canvas;
  });
  return {
    face: textureCanvas(hud.require('clock_NIGHT.tex')),
    hand: textureCanvas(hud.require('clock_hand.tex')),
    wedges,
  };
}

const loadClockAssets = shared(async (dataRoot): Promise<ClockAssets> => {
  const animRoot = `${dataRoot}anim`;
  const [clock, moon, moonPhases, hud] = await Promise.all([
    loadUiAnim(animRoot, 'clock_transitions'),
    loadUiAnim(animRoot, 'moon_phases_clock'),
    loadUiAnim(animRoot, 'moon_phases', false),
    loadHud(dataRoot),
  ]);
  return {
    ...dialAssets(hud, SEG_COLOURS),
    clock,
    moon,
    moonPhases,
    rim: textureCanvas(hud.require('clock_rim.tex')),
  };
});

const loadCaveClockAssets = shared(async (dataRoot): Promise<CaveClockAssets> => {
  const [rim, hud] = await Promise.all([loadUiAnim(`${dataRoot}anim`, 'cave_clock'), loadHud(dataRoot)]);
  return { ...dialAssets(hud, CAVE_SEG_COLOURS), rim };
});

/** The clock's view, in UI units; the clock's origin sits 20 units right of its centre. */
const VIEW = { width: 182, height: 144 };
const ORIGIN_X = 20;
/** cave_clock's shutters swing outside the clock while they open; the canvas is centred on the clock's origin. */
const CAVE_VIEW = { width: 320, height: 160 };

function moonSymbol(moonPhase: WorldMoonPhase, waxing: boolean): string {
  if (moonPhase === 'full' || moonPhase === 'new') {
    return `moon_${moonPhase}`;
  }
  return `moon_${moonPhase === 'threequarter' ? 'three_quarter' : moonPhase}${waxing ? '_wax' : ''}`;
}

function centeredImage(
  image: HTMLCanvasElement,
  rotation?: number,
  [scaleX, scaleY]: readonly [number, number] = [1, 1],
): UiImageJson {
  const width = image.width * 0.5 * scaleX,
    height = image.height * 0.5 * scaleY;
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

/** The face, wedges and text that UIClock shows on the surface and in the caves alike. */
class ClockDial {
  private readonly daySegments: Memo<number>;
  private readonly segments: Memo<number>;
  /** The face and the day and dusk wedges, beneath the rim. */
  readonly dial: Memo<readonly UiImageJson[]>;
  readonly title: Memo<UiTextJson>;
  readonly dayText: Memo<UiTextJson>;

  constructor(assets: DialAssets, state: Memo<WorldClockState>, focused: ReadonlySignal<boolean>) {
    this.daySegments = createMemo(() => state.get().daySegments);
    this.segments = createMemo(() => state.get().daySegments + state.get().duskSegments);
    this.dial = createMemo(() => {
      const daySegments = this.daySegments.get();
      const wedges = Array.from({ length: this.segments.get() }, (_, index): UiImageJson => {
        const image = assets.wedges[(index < daySegments ? 0 : 2) + (index % 2)];
        const height = image.height * 0.4;
        return { image, x: 0, y: -height, width: image.width * 0.4, height, rotation: (index * Math.PI) / 8 };
      });
      return [centeredImage(assets.face), ...wedges];
    });
    this.title = createMemo(() => clockText(focused.get() ? '已生存' : '世界', -12, 16));
    this.dayText = createMemo(() => {
      const { cycles, playerAge } = state.get();
      const day = cycles + 1;
      return clockText(`${focused.get() ? (playerAge ?? day) : day}日`, 12, 20);
    });
  }

  dispose(): void {
    this.dial.dispose();
    this.title.dispose();
    this.dayText.dispose();
    this.segments.dispose();
    this.daySegments.dispose();
  }
}

/** One canvas of a clock: its children in drawing order and the UI units it shows. */
interface ClockLayer {
  readonly nodes: readonly UiNode[];
  readonly view: CanvasSize;
  readonly originX: number;
}

/**
 * widgets/uiclock.lua's children and what they show, declared from the world's clock. UIClock's child order is moon,
 * transition, face, wedges, rim, hand, text: the first two animate, and the rest change only with the clock's progress.
 */
class UIClock {
  readonly moonanim: UiAnimState;
  readonly anim: UiAnimState;
  /** Beneath the face's canvas, so an animation frame never repaints the wedges, hand and text. */
  readonly animated: ClockLayer;
  readonly face: ClockLayer;
  private readonly dial: ClockDial;
  private readonly hands: Memo<readonly UiImageJson[]>;
  private readonly assets: ClockAssets;
  private readonly stop: () => void;

  constructor(assets: ClockAssets, state: Memo<WorldClockState>, focused: ReadonlySignal<boolean>) {
    this.assets = assets;
    this.moonanim = new UiAnimState(assets.moon);
    this.anim = new UiAnimState(assets.clock);
    const dial = (this.dial = new ClockDial(assets, state, focused));
    this.hands = createMemo(() => [
      centeredImage(assets.rim),
      centeredImage(assets.hand, state.get().time * 2 * Math.PI),
    ]);
    const layout = { view: VIEW, originX: ORIGIN_X };
    this.animated = { ...layout, nodes: [this.moonanim, this.anim] };
    this.face = {
      ...layout,
      nodes: [{ images: dial.dial }, { images: this.hands }, { text: dial.title }, { text: dial.dayText }],
    };
    let previous: WorldClockState | undefined;
    this.stop = createEffect(() => {
      const next = state.get();
      this.selectAnimations(next, previous);
      previous = next;
    });
  }

  dispose(): void {
    this.stop();
    this.hands.dispose();
    this.dial.dispose();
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

/** easing.lua outQuad, inQuad and inOutQuad (t, b, c, d). */
const outQuad = (t: number, b: number, c: number, d: number) => -c * (t / d) * (t / d - 2) + b;
const inQuad = (t: number, b: number, c: number, d: number) => c * (t / d) ** 2 + b;
const inOutQuad = (t: number, b: number, c: number, d: number) => {
  const k = (t / d) * 2;
  return k < 1 ? (c / 2) * k * k + b : (-c / 2) * ((k - 1) * (k - 3) - 1) + b;
};

/** Lua 182-184, in world units. */
function CalculateLightRange(light: { readonly radius: number; readonly falloff: number }, iscaveclockopen: boolean) {
  // Light:GetCalculatedRadius is the engine's; the declared radius stands in for it, as in crop.ts.
  return light.radius * Math.sqrt(1 - light.falloff) + dstUnitsToWorld(iscaveclockopen ? 1 : -1);
}

/** Every "sinkhole" carries a light; the engine's "lightsource" tag is on it while that light is enabled. */
const CAVE_LIGHT_MUST_TAGS = ['sinkhole'];

/**
 * UIClock in a world tagged "cave": cave_clock's shuttered rim over the dial and no moon or phase transition. The
 * shutters open and the hand grows only near a lit sinkhole.
 */
export class CaveUIClock {
  readonly rim: UiAnimState;
  readonly face: ClockLayer;
  private readonly dial: ClockDial;
  private readonly hands: Memo<readonly UiImageJson[]>;
  /** _hands._img's scale; undefined while it is hidden. */
  readonly handScale = createSignal<readonly [number, number] | undefined>([1, 1]);
  private _caveopen?: boolean;
  private _lastsinkhole?: PrefabInstance;
  /** _hands._animtime: OnUpdate runs while it is set. */
  private _animtime?: number;

  constructor(assets: CaveClockAssets, state: Memo<WorldClockState>, focused: ReadonlySignal<boolean>) {
    this.rim = new UiAnimState(assets.rim);
    this.rim.PlayAnimation('on');
    const dial = (this.dial = new ClockDial(assets, state, focused));
    this.hands = createMemo(() => {
      const scale = this.handScale.get();
      return scale ? [centeredImage(assets.hand, state.get().time * 2 * Math.PI, scale)] : [];
    });
    this.face = {
      view: CAVE_VIEW,
      originX: 0,
      nodes: [{ images: dial.dial }, this.rim, { images: this.hands }, { text: dial.title }, { text: dial.dayText }],
    };
  }

  dispose(): void {
    this.hands.dispose();
    this.dial.dispose();
    this._lastsinkhole = undefined;
  }

  /** Lua 187-204. */
  UpdateCaveClock(owner: PrefabInstance): void {
    const lit = (guy: PrefabInstance): boolean => {
      const light = guy.light.peek();
      return light !== undefined && guy.IsNear(owner, CalculateLightRange(light, this._caveopen === true));
    };
    if (this._lastsinkhole !== undefined && !this._lastsinkhole.isRemoved && lit(this._lastsinkhole)) {
      // Still near last found sinkhole, can skip FindEntity.
      this.OpenCaveClock();
      return;
    }
    // simutil.lua FindEntity: the nearest visible one that passes the test.
    const { x, y, z } = owner.getPosition();
    this._lastsinkhole = TheSim.FindEntities(x, y, z, dstUnitsToWorld(20), CAVE_LIGHT_MUST_TAGS).find(
      guy => guy.IsVisible() && lit(guy),
    );
    if (this._lastsinkhole !== undefined) {
      this.OpenCaveClock();
    } else {
      this.CloseCaveClock();
    }
  }

  /** Lua 206-220. */
  private OpenCaveClock(): void {
    if (this._caveopen === true) {
      return;
    } else if (this._caveopen === undefined) {
      this.rim.PlayAnimation('on');
      this.handScale.set([1, 1]);
    } else {
      this.rim.PlayAnimation('open');
      this.rim.PushAnimation('on', false);
      this._animtime = 0;
    }
    this._caveopen = true;
  }

  /** Lua 222-235. */
  private CloseCaveClock(): void {
    if (this._caveopen === false) {
      return;
    } else if (this._caveopen === undefined) {
      this.rim.PlayAnimation('off');
      this.handScale.set(undefined);
    } else {
      this.rim.PlayAnimation('close');
      this.rim.PushAnimation('off', false);
      this._animtime = 0;
    }
    this._caveopen = false;
  }

  /** Lua 393-435. */
  OnUpdate(dt: number): void {
    if (this._animtime === undefined) {
      return;
    }
    let k = this._animtime + dt;
    this._animtime = k;
    if (this._caveopen) {
      const wait_time = 10 * FRAMES;
      const grow_time = 5 * FRAMES;
      const shrink_time = 3 * FRAMES;
      if (k >= wait_time) {
        k = k - wait_time;
        if (k < grow_time) {
          const scale = outQuad(k, 0, 1, grow_time);
          this.handScale.set([scale, scale * 1.15]);
        } else {
          k = k - grow_time;
          if (k < shrink_time) {
            this.handScale.set([1, inOutQuad(k, 1.1, -0.1, shrink_time)]);
          } else {
            this.handScale.set([1, 1]);
            this._animtime = undefined;
          }
        }
      }
    } else {
      const wait_time = 3 * FRAMES;
      const shrink_time = 6 * FRAMES;
      if (k >= wait_time) {
        k = k - wait_time;
        if (k < shrink_time) {
          const scale = inQuad(k, 1, -1, shrink_time);
          this.handScale.set([scale, scale]);
        } else {
          this.handScale.set(undefined);
          this._animtime = undefined;
        }
      }
    }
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
  private widget?: UIClock | CaveUIClock;
  private displays: readonly UiDisplay[] = [];
  private stops: readonly (() => void)[] = [];
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, faceCanvas: HTMLCanvasElement, dataRoot: string, cave = false) {
    this.canvas = canvas;
    this.faceCanvas = faceCanvas;
    canvas.dataset.state = 'loading';
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(faceCanvas);
    if (cave) {
      // CAVE_VIEW about the clock's origin, in the element that VIEW fills.
      faceCanvas.style.left = `${((VIEW.width / 2 + ORIGIN_X - CAVE_VIEW.width / 2) / VIEW.width) * 100}%`;
      faceCanvas.style.top = `${((VIEW.height - CAVE_VIEW.height) / 2 / VIEW.height) * 100}%`;
      faceCanvas.style.width = `${(CAVE_VIEW.width / VIEW.width) * 100}%`;
      faceCanvas.style.height = `${(CAVE_VIEW.height / VIEW.height) * 100}%`;
      faceCanvas.style.pointerEvents = 'none';
    }
    canvas.parentElement!.addEventListener('mouseenter', this.showSurvived);
    canvas.parentElement!.addEventListener('mouseleave', this.hideSurvived);
    canvas.parentElement!.addEventListener('focus', this.showSurvived);
    canvas.parentElement!.addEventListener('blur', this.hideSurvived);
    const { state, focused } = this;
    const load = cave
      ? loadCaveClockAssets(dataRoot).then(assets => () => new CaveUIClock(assets, state, focused))
      : loadClockAssets(dataRoot).then(assets => () => new UIClock(assets, state, focused));
    void load
      .then(create => {
        if (this.disposed) {
          return;
        }
        this.resize();
        this.show(create());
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
    const width = Math.max(1, Math.round(this.faceCanvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(this.faceCanvas.clientHeight * ratio));
    if (this.size.value.width !== width || this.size.value.height !== height) {
      this.size.set({ width, height });
    }
  }

  /** Only active game frames advance decorative animation, never clock progress. */
  advanceAnimation(dt: number): void {
    for (const display of this.displays) {
      display.update(dt * 1000);
    }
    if (this.widget instanceof CaveUIClock) {
      this.widget.OnUpdate(dt);
    }
  }

  /** Until the art has loaded there is no clock to open; the next call finds it. */
  UpdateCaveClock(owner: PrefabInstance): void {
    if (this.widget instanceof CaveUIClock) {
      this.widget.UpdateCaveClock(owner);
    }
  }

  private show(widget: UIClock | CaveUIClock): void {
    const { canvas, faceCanvas, size, state } = this;
    const face = new UiDisplay({ ...widget.face, size, canvas: faceCanvas });
    this.widget = widget;
    let picture: ReturnType<UiDisplay['picture']>;
    if (widget instanceof CaveUIClock) {
      this.displays = [face];
      picture = face.picture(widget.rim);
    } else {
      const animated = new UiDisplay({ ...widget.animated, size, canvas });
      this.displays = [animated, face];
      picture = animated.picture(widget.anim);
    }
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
