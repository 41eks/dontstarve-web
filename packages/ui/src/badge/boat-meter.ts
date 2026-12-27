import type { Rgb, UiAnimAsset } from '@dontstarve-web/animation/uiAnim';
import { UiAnimState } from '@dontstarve-web/display/uiAnimState';
import type { UiNode } from '@dontstarve-web/display/uiDisplay';
import { createMemo, createSignal, readonlySignal } from '@dontstarve-web/signals';
import { BoatMeterStateGraph, type BoatMeterStateInst } from '../../../stategraphs/src/SGboatmeter';
import { badgeText } from './badge';

const BOAT_TINT: Rgb = [21 / 255, 102 / 255, 117 / 255];
const WHITE: Rgb = [1, 1, 1];
/** Lua 143: PulseRed's task, in badge milliseconds. */
const PULSE_TIME = 200;

export interface BoatMeterArt {
  readonly meter: UiAnimAsset;
  readonly boat: UiAnimAsset;
}

/** The boat, as the meter reads it. */
export interface MeterBoat {
  hasTag(tag: string): boolean;
  readonly components: { readonly healthsyncer?: { readonly max_health: number; GetPercent(): number } };
}

/** A UIAnim child with Widget's Show and Hide. */
function child(anim: UiAnimState) {
  return { Show: () => anim.setVisible(true), Hide: () => anim.setVisible(false) };
}

/** widgets/boatmeter.lua: the health of the boat the player stands on. SGboatmeter opens and closes it. */
export class BoatMeter {
  readonly backing: UiAnimState;
  readonly badge: UiAnimState;
  readonly icon: UiAnimState;
  readonly leak_anim: UiAnimState;
  readonly anim: UiAnimState;
  /** The widget's children in drawing order. */
  readonly nodes: readonly UiNode[];
  private readonly num = createSignal('');
  readonly numberSignal = readonlySignal(this.num);
  private readonly focusedState = createSignal(false);
  /** The clickable children are shown. */
  readonly active: ReturnType<typeof createMemo<boolean>>;
  private readonly inst: BoatMeterStateInst;
  private readonly sg: ReturnType<typeof BoatMeterStateGraph>;
  private boat?: MeterBoat;
  private previous_health_percent = 1;
  private is_leaking = false;
  private time = 0;
  /** Badge time at which the red pulse ends. */
  private pulsetask?: number;

  /** Lua 10-62. */
  constructor({ meter, boat }: BoatMeterArt) {
    this.backing = new UiAnimState(meter);
    this.backing.PlayAnimation('bg');
    this.badge = new UiAnimState(meter);
    this.badge.SetMultColour(BOAT_TINT);
    // Lua 32-34: bank status_meter, build status_boat.
    this.icon = new UiAnimState({ ...boat, animations: meter.animations });
    this.icon.Hide('frame');
    this.leak_anim = new UiAnimState(boat);
    this.anim = new UiAnimState(boat);
    this.anim.OverrideSymbol('frame_circle', meter, 'frame_circle');
    this.active = createMemo(() => this.backing.look.get().visible);
    const numShown = createMemo(() => this.active.get() && this.focusedState.get());
    this.nodes = [
      this.backing,
      this.badge,
      this.icon,
      this.leak_anim,
      this.anim,
      { text: badgeText(numShown, this.num) },
    ];
    this.inst = {
      widget: {
        backing: child(this.backing),
        badge: child(this.badge),
        icon: child(this.icon),
        leak_anim: child(this.leak_anim),
        // Lua 49
        PlayAnimation: name => this.anim.PlayAnimation(name, false, () => this.inst.PushEvent('animover')),
        UpdateLeak: () => this.UpdateLeak(),
      },
      // SGboatmeter's states have no tags.
      addTag: () => {},
      removeTag: () => {},
      PushEvent: (event, data) => {
        if (this.sg?.isListeningForEvent(event)) {
          this.sg.pushEvent(event, data);
        }
      },
    };
    // Lua 56
    this.sg = BoatMeterStateGraph(this.inst);
  }

  dispose(): void {
    this.sg.dispose();
  }

  get number(): string {
    return this.num.value;
  }

  /** The stategraph's state. */
  get stateName(): string {
    return this.sg.stateName;
  }

  /** Lua 64-72: OnGainFocus and OnLoseFocus. */
  set focused(value: boolean) {
    this.focusedState.set(value);
  }

  /** Lua 74-82. */
  Enable(platform: MeterBoat): void {
    this.boat = platform;
    this.inst.PushEvent('open_meter');
    this.RefreshHealth();
  }

  /** Lua 84-92. */
  Disable(instant?: boolean): void {
    if (this.boat) {
      this.inst.PushEvent('close_meter', { instant });
      this.boat = undefined;
    }
  }

  /** Lua 99-111. */
  private UpdateLeak(): void {
    if (!this.boat) {
      return;
    }
    const is_leaking = this.boat.hasTag('is_leaking');
    if (this.is_leaking !== is_leaking) {
      if (is_leaking) {
        this.leak_anim.PlayAnimation('arrow_pre');
        // PushAnimation loops by default.
        this.leak_anim.PushAnimation('arrow_loop');
      } else {
        this.leak_anim.PlayAnimation('arrow_pst');
      }
      this.is_leaking = is_leaking;
    }
  }

  /** Lua 113-125. */
  private RefreshHealth(): void {
    const healthsyncer = this.boat!.components.healthsyncer!;
    const new_health_percent = healthsyncer.GetPercent();
    if (this.previous_health_percent !== new_health_percent) {
      this.PulseRed();
      this.previous_health_percent = new_health_percent;
    }
    const pct = 1 - new_health_percent;
    this.badge.SetPercent('anim', pct);
    this.icon.SetPercent('frame', pct);
    this.num.set(String(Math.ceil(healthsyncer.max_health * new_health_percent)));
  }

  /** Lua 127-133. */
  private OnPulseOver(): void {
    this.pulsetask = undefined;
    this.backing.SetMultColour(WHITE);
    this.badge.SetMultColour(BOAT_TINT);
    this.icon.SetMultColour(WHITE);
    this.leak_anim.SetMultColour(WHITE);
  }

  /** Lua 135-144. */
  private PulseRed(): void {
    this.backing.SetMultColour([1, 0, 0]);
    this.badge.SetMultColour([BOAT_TINT[0], 0, 0]);
    this.icon.SetMultColour([1, 0, 0]);
    this.leak_anim.SetMultColour([1, 0, 0]);
    this.pulsetask = this.time + PULSE_TIME;
  }

  /** Advances badge time by `dt` milliseconds and runs OnUpdate (Lua 94-97) while there is a boat. */
  advance(dt: number): void {
    this.time += dt;
    if (this.pulsetask !== undefined && this.time >= this.pulsetask) {
      this.OnPulseOver();
    }
    if (this.boat) {
      this.RefreshHealth();
    }
  }
}
