import { UiArchiveAnimState } from '@dontstarve-web/display/uiArchiveAnimState';
import { UiDisplay } from '@dontstarve-web/display/uiDisplay';
import { createSignal } from '@dontstarve-web/signals';
import { Widget } from './widget';

/** The folder of the game's anim archives, which the front end sets before it shows a UIAnim. */
let animRoot: string | undefined;

/** The application tells the UIAnims where anim/ is, as the engine resolves Asset("ANIM", ...) paths. */
export function SetUIAnimRoot(root: string): void {
  animRoot = root;
}

/** The UI units a UIAnim's canvas covers, and where its origin sits from the canvas centre. */
export interface UIAnimView {
  readonly width: number;
  readonly height: number;
  readonly originX?: number;
  readonly originY?: number;
  /**
   * The canvas's pixels per UI unit before the device's ratio, 1 unless given. A UIAnim the screen draws scaled down
   * holds fewer pixels.
   */
  readonly resolution?: number;
}

/** The engine updates every UIAnim with the front end, also while the simulation is paused. */
const live = new Set<UIAnim>();

/** The front end's update: advances every live UIAnim's clips by `dt` seconds of real time. */
export function UpdateUIAnims(dt: number): void {
  for (const anim of live) {
    anim.update(dt);
  }
}

/** Widget:Kill of a tree: releases the UIAnims under `root`, which the parent's Kill removes with it. */
export function KillUIAnimsWithin(root: HTMLElement): void {
  for (const anim of [...live]) {
    if (root.contains(anim.element)) {
      anim.Kill();
    }
  }
}

/**
 * widgets/uianim.lua: a Widget with an AnimState. The AnimState names its art; the widget's UiDisplay loads it and
 * draws on the widget's canvas.
 */
export class UIAnim extends Widget {
  private readonly animstate: UiArchiveAnimState;
  private readonly display: UiDisplay;
  /** The anim's origin is the widget's position: the canvas is centred on the origin less its offset. */
  private readonly anchor: string;

  /** `animationArchives` are the archives the bank's clips are searched in, as the screen's Assets declare them. */
  constructor(animationArchives: readonly string[], view: UIAnimView) {
    super('UIAnim', document.createElement('div'));
    this.element.className = 'widget-uianim';
    this.element.style.width = `${view.width}px`;
    this.element.style.height = `${view.height}px`;
    this.anchor = `calc(-50% - ${view.originX ?? 0}px) calc(-50% - ${view.originY ?? 0}px)`;
    this.element.style.translate = this.anchor;
    // SetScale scales about the anim's origin, as the engine does.
    this.element.style.transformOrigin = `calc(50% + ${view.originX ?? 0}px) calc(50% + ${view.originY ?? 0}px)`;
    // The widget's children are drawn over the canvas that holds its AnimState.
    const canvas = document.createElement('canvas');
    canvas.className = 'widget-uianim-canvas';
    this.element.append(canvas);
    if (animRoot === undefined) {
      throw new Error("A UIAnim needs the front end's anim root: call SetUIAnimRoot first");
    }
    this.animstate = new UiArchiveAnimState(animRoot, animationArchives);
    const ratio = (globalThis.devicePixelRatio || 1) * (view.resolution ?? 1);
    this.display = new UiDisplay({
      canvas,
      nodes: [this.animstate],
      size: createSignal({ width: Math.ceil(view.width * ratio), height: Math.ceil(view.height * ratio) }),
      view,
      originX: view.originX,
      originY: view.originY,
    });
    live.add(this);
  }

  override SetPosition(x: number, y: number): void {
    super.SetPosition(x, y);
    this.element.style.translate = this.anchor;
  }

  /** UIAnim:GetAnimState() */
  GetAnimState(): UiArchiveAnimState {
    return this.animstate;
  }

  /** UIAnim:SetFacing(facing), a FACING bit. */
  SetFacing(facing: number): void {
    this.animstate.SetFacing(facing);
  }

  update(dt: number): void {
    this.display.update(dt * 1000);
  }

  override Kill(): void {
    live.delete(this);
    this.display.dispose();
    super.Kill();
  }
}
