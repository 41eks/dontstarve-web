import type { UiAnimAsset } from '@dontstarve-web/animation/uiAnim';
import { UiAnimState } from '@dontstarve-web/display/uiAnimState';
import type { UiNode } from '@dontstarve-web/display/uiDisplay';
import { createMemo, createSignal, readonlySignal } from '@dontstarve-web/signals';
import { PlaySound } from '@dontstarve-web/prefab/sound';
import { RATE_SCALE } from '../../../componets/src/sanity';
import { badgeText } from './badge';

export interface MoistureMeterArt {
  readonly meter: UiAnimAsset;
  readonly icon: UiAnimAsset;
  readonly arrow: UiAnimAsset;
}

// Lua 84-92
const RATE_SCALE_ANIM: Record<number, string> = {
  [RATE_SCALE.INCREASE_HIGH]: 'arrow_loop_increase_most',
  [RATE_SCALE.INCREASE_MED]: 'arrow_loop_increase_more',
  [RATE_SCALE.INCREASE_LOW]: 'arrow_loop_increase',
  [RATE_SCALE.DECREASE_HIGH]: 'arrow_loop_decrease_most',
  [RATE_SCALE.DECREASE_MED]: 'arrow_loop_decrease_more',
  [RATE_SCALE.DECREASE_LOW]: 'arrow_loop_decrease',
};

/** widgets/moisturemeter.lua: the separate wetness widget, with its opening and closing animations. */
export class MoistureMeter {
  private readonly activeState = createSignal(false);
  readonly active = readonlySignal(this.activeState);
  private readonly num = createSignal('');
  readonly numberSignal = readonlySignal(this.num);
  private readonly focusedState = createSignal(false);
  private readonly backing: UiAnimState;
  private readonly anim: UiAnimState;
  private readonly circleframe: UiAnimState;
  readonly arrowAnim: UiAnimState;
  private updating = false;
  /** The widget's children in drawing order. */
  readonly nodes: readonly UiNode[];

  /** Lua 5-54. The children share the status_meter bank, using status_wet as the backing build. */
  constructor(art: MoistureMeterArt) {
    this.backing = new UiAnimState({ ...art.icon, animations: art.meter.animations });
    this.backing.Hide('frame');
    this.backing.Hide('icon');
    this.anim = new UiAnimState(art.meter);
    this.anim.Hide('icon');
    this.anim.SetMultColour([48 / 255, 97 / 255, 169 / 255]);
    this.anim.setVisible(false);
    this.circleframe = new UiAnimState(art.meter);
    this.circleframe.Hide('bg');
    this.circleframe.OverrideSymbol('icon', art.icon, 'icon');
    this.arrowAnim = new UiAnimState(art.arrow);
    this.arrowAnim.PlayAnimation('neutral', true);
    const numShown = createMemo(() => this.activeState.get() && this.focusedState.get());
    this.nodes = [this.backing, this.anim, this.circleframe, this.arrowAnim, { text: badgeText(numShown, this.num) }];
  }

  get number(): string {
    return this.num.value;
  }

  get arrow(): string {
    return this.arrowAnim.playback.value!.clip.name;
  }

  /** Lua 74-82: OnGainFocus / OnLoseFocus. */
  set focused(value: boolean) {
    this.focusedState.set(value);
  }

  /** Lua 56-64. */
  private Activate(): void {
    this.backing.PlayAnimation('open');
    this.circleframe.PlayAnimation('open');
    this.updating = true;
    this.OnUpdate();
    // Lua 63
    PlaySound('dontstarve_DLC001/common/HUD_wet_open');
  }

  /** Lua 66-72. */
  private Deactivate(): void {
    this.backing.PlayAnimation('close');
    this.circleframe.PlayAnimation('close');
    this.updating = false;
    // Lua 71
    PlaySound('dontstarve_DLC001/common/HUD_wet_close');
  }

  /** Lua 94-126. */
  SetValue(moisture: number, max: number, ratescale: number): void {
    if (moisture > 0) {
      if (!this.activeState.value) {
        // Lua 97-98
        this.activeState.set(true);
        this.anim.setVisible(true);
        this.Activate();
      }
      // Lua 100-101
      this.anim.SetPercent('anim', 1 - moisture / max);
      this.num.set(String(Math.ceil(moisture)));
    } else if (this.activeState.value) {
      // Lua 103-104
      this.activeState.set(false);
      this.anim.setVisible(false);
      this.Deactivate();
    }

    // Lua 108-124
    let anim = 'neutral';
    if (
      ratescale === RATE_SCALE.INCREASE_LOW ||
      ratescale === RATE_SCALE.INCREASE_MED ||
      ratescale === RATE_SCALE.INCREASE_HIGH
    ) {
      if (moisture < max) {
        anim = RATE_SCALE_ANIM[ratescale];
      }
    } else if (
      ratescale === RATE_SCALE.DECREASE_LOW ||
      ratescale === RATE_SCALE.DECREASE_MED ||
      ratescale === RATE_SCALE.DECREASE_HIGH
    ) {
      if (moisture > 0) {
        anim = RATE_SCALE_ANIM[ratescale];
      }
    }
    if (this.arrow !== anim) {
      this.arrowAnim.PlayAnimation(anim, true);
    }
  }

  /** Lua 128-145. Only opening changes the fill scale. */
  private OnUpdate(): void {
    const curframe = this.circleframe.GetCurrentAnimationFrame();
    if (curframe < 1) {
      this.anim.SetScale(0.955, 0.096);
    } else if (curframe < 2) {
      this.anim.SetScale(0.977, 0.333);
    } else if (curframe < 3) {
      this.anim.SetScale(1.044, 1.044);
    } else if (curframe < 4) {
      this.anim.SetScale(1.019, 1.019);
    } else if (curframe < 5) {
      this.anim.SetScale(1.005, 1.005);
    } else {
      this.anim.SetScale(1, 1);
      this.updating = false;
    }
  }

  /** Runs the widget's OnUpdate, after the display has advanced the clips. */
  advance(): void {
    if (this.updating) {
      this.OnUpdate();
    }
  }
}
