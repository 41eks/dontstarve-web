import { AssetElement } from './assets';
import { WorldClock } from './world-clock';
import type { EntityQuery, PrefabInstance } from '@dontstarve-web/prefab/prefabInstance';
import { StatusDisplays, loadOwnerStatusArt, loadStatusArt } from './badge/status-displays';
import type { BadgeBase } from './badge/badge';
import type { BoatMeter } from './badge/boat-meter';
import type { MoistureMeter } from './badge/moisture-meter';
import type { BadgeOwner } from './badge/owner';
import styles from './styles/status-hud.css?inline';
import { proportionalHudScale } from './hud-scale';
import { UiDisplay, type CanvasSize } from '@dontstarve-web/display/uiDisplay';
import { createAtlasImage } from '@dontstarve-web/animation/atlasImage';
import { registerUiImageAtlases } from './image-atlases';
import { createEffect, createSignal, type Signal } from '@dontstarve-web/signals';

export type { BadgeOwner, StatDeltaData } from './badge/owner';

// controls.lua: topright_root → sidepanel(-80, -60) → clock(0, 0) and StatusDisplays(0, -110);
// statusdisplays.lua: stomach (column2 -40, 20), heart (column4 40, 20), brain (column3 0, -40). Lua +y is up.
const SIDEPANEL = { x: -80, y: -60 };
const STATUS = { x: SIDEPANEL.x, y: SIDEPANEL.y - 110 };
type BadgeName = 'brain' | 'stomach' | 'heart' | 'moisturemeter' | 'boatmeter' | 'wereness';
/** Each badge canvas is a square `size` UI units wide, centred on the badge. */
const BADGES: Record<BadgeName, { x: number; y: number; size: number; label: string }> = {
  brain: { x: STATUS.x, y: STATUS.y - 40, size: 150, label: '精神值' },
  stomach: { x: STATUS.x - 40, y: STATUS.y + 20, size: 100, label: '饱食度' },
  heart: { x: STATUS.x + 40, y: STATUS.y + 20, size: 130, label: '生命值' },
  moisturemeter: { x: STATUS.x, y: STATUS.y - 115, size: 100, label: '湿度' },
  boatmeter: { x: STATUS.x - 80, y: STATUS.y - 40, size: 100, label: '船的耐久' },
  // Lua 477: at the stomach's position.
  wereness: { x: STATUS.x - 40, y: STATUS.y + 20, size: 130, label: '变身值' },
};
// StatusDisplays adds brain, stomach, heart, moisturemeter, boatmeter and Woodie's wereness in that order, and is added to the sidepanel before the clock.
const BADGE_ORDER: BadgeName[] = ['brain', 'stomach', 'heart', 'moisturemeter', 'boatmeter', 'wereness'];
/** WereBadge:SpawnShatterFX's UIAnim, at the badge's position. */
const WERE_FX_SIZE = 220;
/** WorldClock draws in a 182×144 unit canvas whose centre sits 20 units left of the clock's. */
const CLOCK = { x: SIDEPANEL.x - 20, y: SIDEPANEL.y, width: 182, height: 144 };
const BADGE_RADIUS = 34;
/** STRINGS.UI.HUD.ACTIVATE_RESURRECTION */
const ACTIVATE_RESURRECTION = '激活肉块雕像';
/** resurrectbutton and resurrectbuttonfx: at StatusDisplays' origin, SetScale(.75) of effigy_button.tex's 109 pixels. */
const REZ_BUTTON = { x: STATUS.x, y: STATUS.y, size: 109 * 0.75, fx: 200, scale: 0.75 };

/** The vanilla top-right HUD: UIClock above StatusDisplays' sanity, hunger and health badges. */
export class DstStatusHudElement extends AssetElement {
  private isCave = false;
  private clock?: WorldClock;
  private owner?: BadgeOwner;
  private status?: StatusDisplays;
  private art?: ReturnType<typeof loadStatusArt>;
  private observer?: ResizeObserver;
  private readonly canvases = new Map<BadgeName, HTMLCanvasElement>();
  private readonly hits = new Map<BadgeName, HTMLElement>();
  /** Each badge canvas's size in pixels, which layout sets and the badge's display applies. */
  private readonly canvasSizes = new Map<BadgeName, Signal<CanvasSize>>(
    BADGE_ORDER.map(name => [name, createSignal<CanvasSize>({ width: 1, height: 1 })]),
  );
  private readonly displays: UiDisplay[] = [];
  private stopBadges: (() => void)[] = [];
  private readonly wereFxSize = createSignal<CanvasSize>({ width: 1, height: 1 });
  private readonly rezFxSize = createSignal<CanvasSize>({ width: 1, height: 1 });

  /** TheWorld:HasTag("cave"): UIClock's cave style. */
  get cave(): boolean {
    return this.isCave;
  }
  set cave(cave: boolean) {
    if (this.isCave !== cave) {
      this.isCave = cave;
      if (this.isConnected) {
        this.render();
      }
    }
  }

  /** UIClock:UpdateCaveClock(owner): the clock opens in the light of a sinkhole. */
  UpdateCaveClock(owner: PrefabInstance, world: EntityQuery): void {
    this.clock?.UpdateCaveClock(owner, world);
  }

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
  }

  disconnectedCallback(): void {
    this.dispose();
  }

  dispose(): void {
    this.clock?.dispose();
    this.clock = undefined;
    this.disposeStatus();
    this.observer?.disconnect();
    this.observer = undefined;
  }

  /** The HUD's owner: StatusDisplays listens to its stat events and the badges read its components. */
  setOwner(owner: BadgeOwner | undefined): void {
    this.owner = owner;
    this.disposeStatus();
    const art = this.art;
    if (!owner || !art) {
      return;
    }
    void Promise.all([art, loadOwnerStatusArt(this.dataAsset('anim'), owner)]).then(([loaded, ownerArt]) => {
      if (this.owner === owner && this.art === art && !this.status) {
        this.status = new StatusDisplays({ ...loaded, ...ownerArt }, owner);
        this.bindBadges(this.status);
        this.bindWereFx(this.status);
        this.bindResurrectButton(this.status);
        this.shadowRoot!.querySelector('.survival-hud')!.setAttribute('data-state', 'ready');
      }
    }, this.reportArtError(art));
  }

  /** Marks the HUD failed, unless `art` belongs to an earlier render. */
  private reportArtError(art: ReturnType<typeof loadStatusArt>): (error: unknown) => void {
    return error => {
      if (this.art === art) {
        const hud = this.shadowRoot!.querySelector('.survival-hud')!;
        hud.setAttribute('data-state', 'error');
        hud.setAttribute('data-error', error instanceof Error ? error.message : String(error));
      }
    };
  }

  /** Only active game frames advance the HUD's animation (dont_update_while_paused), never clock progress. */
  advanceAnimation(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) {
      return;
    }
    this.clock?.advanceAnimation(dt);
    // The clips advance before the widgets' OnUpdate, which may ask for their current frame.
    for (const display of this.displays) {
      display.update(dt * 1000);
    }
    this.status?.advance(dt * 1000);
  }

  private badge(name: BadgeName): BadgeBase | MoistureMeter | BoatMeter | undefined {
    return this.status?.[name];
  }

  private disposeStatus(): void {
    this.stopBadges.splice(0).forEach(stop => stop());
    this.displays.splice(0).forEach(display => display.dispose());
    this.status?.dispose();
    this.status = undefined;
  }

  /** Each badge declares its children; a UiDisplay plays and draws them on the badge's canvas. */
  private bindBadges(status: StatusDisplays): void {
    for (const name of BADGE_ORDER) {
      const badge = status[name];
      const canvas = this.canvases.get(name)!;
      const hit = this.hits.get(name)!;
      if (!badge) {
        canvas.hidden = hit.hidden = true;
        continue;
      }
      const { size } = BADGES[name];
      this.displays.push(
        new UiDisplay({
          canvas,
          nodes: badge.nodes,
          size: this.canvasSizes.get(name)!,
          view: { width: size, height: size },
        }),
      );
      this.stopBadges.push(
        createEffect(() => {
          if ('arrowAnim' in badge) {
            canvas.dataset.arrow = badge.arrowAnim.playback.get()!.clip.name;
          }
        }),
        createEffect(() => {
          if ('warning' in badge) {
            canvas.dataset.warning = badge.warning.look.get().visible ? 'on' : 'off';
          }
        }),
        createEffect(() => {
          hit.setAttribute('aria-label', `${BADGES[name].label} ${badge.numberSignal.get()}`);
          if ('active' in badge) {
            hit.hidden = !badge.active.get();
          } else {
            canvas.hidden = hit.hidden = !badge.shownSignal.get();
          }
        }),
      );
    }
  }

  /** WereBadge:SpawnShatterFX's UIAnim, a sibling of the badge that plays while the badge is hidden. */
  private bindWereFx({ wereness }: StatusDisplays): void {
    if (wereness) {
      this.displays.push(
        new UiDisplay({
          canvas: this.shadowRoot!.querySelector<HTMLCanvasElement>('.were-shatter-fx')!,
          nodes: [wereness.shatterfx],
          size: this.wereFxSize,
          view: { width: WERE_FX_SIZE, height: WERE_FX_SIZE },
        }),
      );
    }
  }

  /** resurrectbutton and its breaking fx, and the badges they replace while the owner is a ghost. */
  private bindResurrectButton(status: StatusDisplays): void {
    const root = this.shadowRoot!.querySelector<HTMLElement>('.survival-hud')!;
    const button = root.querySelector<HTMLButtonElement>('.resurrect-button')!;
    const fx = root.querySelector<HTMLCanvasElement>('.resurrect-button-fx')!;
    const view = REZ_BUTTON.fx / REZ_BUTTON.scale;
    this.displays.push(
      new UiDisplay({
        canvas: fx,
        nodes: [status.resurrectbuttonfx],
        size: this.rezFxSize,
        view: { width: view, height: view },
      }),
    );
    this.stopBadges.push(
      createEffect(() => {
        button.hidden = !status.resurrectbuttonShown.get();
      }),
      createEffect(() => {
        root.toggleAttribute('data-ghost', status.isghostmode.get());
      }),
    );
  }

  /** SCALEMODE_PROPORTIONAL with SetMaxPropUpscale(MAX_HUD_SCALE), positioned from the top-right anchor. */
  private layout(): void {
    const root = this.shadowRoot!.querySelector<HTMLElement>('.survival-hud')!;
    const width = root.clientWidth,
      height = root.clientHeight;
    const k = proportionalHudScale(width, height);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const place = (element: HTMLElement, x: number, y: number, w: number, h: number) => {
      element.style.left = `${width + x * k - (w * k) / 2}px`;
      element.style.top = `${-y * k - (h * k) / 2}px`;
      element.style.width = `${w * k}px`;
      element.style.height = `${h * k}px`;
    };
    place(root.querySelector<HTMLElement>('.world-clock')!, CLOCK.x, CLOCK.y, CLOCK.width, CLOCK.height);
    const { x: rezX, y: rezY, size: rezSize, fx: rezFx } = REZ_BUTTON;
    place(root.querySelector<HTMLElement>('.resurrect-button')!, rezX, rezY, rezSize, rezSize);
    place(root.querySelector<HTMLElement>('.resurrect-button-fx')!, rezX, rezY, rezFx, rezFx);
    const rezPixels = Math.max(1, Math.round(rezFx * k * ratio));
    if (this.rezFxSize.value.width !== rezPixels) {
      this.rezFxSize.set({ width: rezPixels, height: rezPixels });
    }
    const { x: wereX, y: wereY } = BADGES.wereness;
    place(root.querySelector<HTMLElement>('.were-shatter-fx')!, wereX, wereY, WERE_FX_SIZE, WERE_FX_SIZE);
    const werePixels = Math.max(1, Math.round(WERE_FX_SIZE * k * ratio));
    if (this.wereFxSize.value.width !== werePixels) {
      this.wereFxSize.set({ width: werePixels, height: werePixels });
    }
    for (const name of BADGE_ORDER) {
      const { x, y, size } = BADGES[name];
      const canvas = this.canvases.get(name)!;
      place(canvas, x, y, size, size);
      const pixels = Math.max(1, Math.round(size * k * ratio));
      const canvasSize = this.canvasSizes.get(name)!;
      if (canvasSize.value.width !== pixels) {
        canvasSize.set({ width: pixels, height: pixels });
      }
      place(this.hits.get(name)!, x, y, BADGE_RADIUS * 2, BADGE_RADIUS * 2);
    }
  }

  protected render(): void {
    this.dispose();
    const root = this.shadowRoot!;
    const canvases = BADGE_ORDER.map(
      name => `<canvas class="status-badge status-badge--${name}" aria-hidden="true"></canvas>`,
    ).join('');
    const hits = BADGE_ORDER.map(
      name => `<div class="status-badge__hit status-badge__hit--${name}" role="img" tabindex="0"></div>`,
    ).join('');
    root.innerHTML = `
      <style>${styles}</style>
      <section class="survival-hud" aria-label="生存状态" data-state="loading">
        ${canvases}
        <div class="world-clock" role="img" tabindex="0">
          <canvas class="world-clock__animation" aria-hidden="true"></canvas>
          <canvas class="world-clock__face" aria-hidden="true"></canvas>
        </div>
        ${hits}
        <canvas class="were-shatter-fx" aria-hidden="true"></canvas>
        <canvas class="resurrect-button-fx" aria-hidden="true"></canvas>
        <button class="resurrect-button" type="button" title="${ACTIVATE_RESURRECTION}" aria-label="${ACTIVATE_RESURRECTION}" hidden></button>
      </section>
    `;
    this.canvases.clear();
    this.hits.clear();
    for (const name of BADGE_ORDER) {
      this.canvases.set(name, root.querySelector<HTMLCanvasElement>(`.status-badge--${name}`)!);
      const hit = root.querySelector<HTMLElement>(`.status-badge__hit--${name}`)!;
      this.hits.set(name, hit);
      if (name === 'moisturemeter' || name === 'boatmeter' || name === 'wereness') {
        hit.hidden = true;
      }
      // Badge:OnGainFocus / OnLoseFocus show and hide the number.
      const focus = (focused: boolean) => () => {
        const badge = this.badge(name);
        if (badge) {
          badge.focused = focused;
        }
      };
      hit.addEventListener('mouseenter', focus(true));
      hit.addEventListener('mouseleave', focus(false));
      hit.addEventListener('focus', focus(true));
      hit.addEventListener('blur', focus(false));
    }
    const button = root.querySelector<HTMLButtonElement>('.resurrect-button')!;
    registerUiImageAtlases(['images/hud.xml'], this.asset('atlases/'));
    button.append(createAtlasImage('resurrect-button__image', 'images/hud.xml', 'effigy_button_mouseover.tex'));
    // resurrectbutton.lua DoResurrect: the owner's playercontroller decides.
    button.addEventListener('click', () => {
      button.blur();
      this.dispatchEvent(new CustomEvent('game:resurrect-request', { bubbles: true, composed: true }));
    });
    this.clock = new WorldClock(
      root.querySelector<HTMLCanvasElement>('.world-clock__animation')!,
      root.querySelector<HTMLCanvasElement>('.world-clock__face')!,
      this.dataAsset(''),
      this.isCave,
    );
    const art = loadStatusArt(this.dataAsset('anim'));
    this.art = art;
    art.catch(this.reportArtError(art));
    this.observer = new ResizeObserver(() => this.layout());
    this.observer.observe(root.querySelector('.survival-hud')!);
    this.setOwner(this.owner);
  }
}
