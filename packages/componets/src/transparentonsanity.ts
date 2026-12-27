import type { UpdatingComponent } from '../../prefab/src/update';

/** ThePlayer as this component reads it: replica.sanity is the player's own sanity component here. */
export interface TransparentOnSanityPlayer {
  readonly components: { readonly sanity?: { IsInsanityMode(): boolean; GetPercent(): number } };
}

/** What transparentonsanity.lua reaches on its inst. */
export interface TransparentOnSanityInst {
  readonly AnimState: { OverrideMultColour(r: number, g: number, b: number, a: number): void };
  readonly SoundEmitter?: { OverrideVolumeMultiplier(multiplier: number): void };
  /** inst.replica.combat:GetTarget() is combat.target here. */
  readonly components: { readonly combat?: { readonly target?: object } };
  StartUpdatingComponent(cmp: UpdatingComponent): void;
  StopUpdatingComponent(cmp: UpdatingComponent): void;
}

/** Lua 4-12. */
function PushAlpha(self: TransparentOnSanity, alpha: number, most_alpha: number): void {
  self.inst.AnimState.OverrideMultColour(1, 1, 1, alpha);
  if (self.inst.SoundEmitter !== undefined) {
    self.inst.SoundEmitter.OverrideVolumeMultiplier(alpha / most_alpha);
  }
  if (self.onalphachangedfn !== undefined) {
    self.onalphachangedfn(self.inst, alpha, most_alpha);
  }
}

/**
 * components/transparentonsanity.lua: a shadow is as opaque as the viewing player is insane, and fully when it targets
 * them. NOTE: This is a client side component. No server logic should be driven off this component!
 */
export class TransparentOnSanity implements UpdatingComponent {
  readonly inst: TransparentOnSanityInst;
  private readonly ThePlayer: () => TransparentOnSanityPlayer | undefined;
  offset = Math.random();
  osc_speed = 0.25 + Math.random() * 2;
  osc_amp = 0.25; // amplitude
  alpha = 0;
  most_alpha = 0.4;
  target_alpha?: number;
  onalphachangedfn?: (inst: TransparentOnSanityInst, alpha: number, most_alpha: number) => void;
  /** The opacity share the prefab reads of the player itself; undefined falls back to their sanity. */
  calc_percent_fn?: (inst: TransparentOnSanityInst, player: TransparentOnSanityPlayer) => number | undefined;

  constructor(inst: TransparentOnSanityInst, ThePlayer: () => TransparentOnSanityPlayer | undefined) {
    this.inst = inst;
    this.ThePlayer = ThePlayer;

    PushAlpha(this, 0, 0.4);

    // Lua 25, AnimState:UsePointFiltering(true), is pointFiltering in the prefab's art definition.
  }

  /** Lua 28-30. */
  OnEntitySleep(): void {
    this.inst.StopUpdatingComponent(this);
  }

  /** Lua 32-35. */
  OnEntityWake(): void {
    this.inst.StartUpdatingComponent(this);
    this.ForceUpdate();
  }

  /** Lua 37-39. */
  OnUpdate(dt: number): void {
    this.DoUpdate(dt, false);
  }

  /** Lua 41-43. */
  ForceUpdate(): void {
    this.DoUpdate(0, true);
  }

  /** Lua 45-74. */
  CalcaulteTargetAlpha(): number {
    const player = this.ThePlayer();
    if (player === undefined) {
      return 0;
    }

    const combat = this.inst.components.combat;
    if (combat !== undefined && combat.target === player) {
      return this.most_alpha;
    }

    let pct: number | undefined;
    if (this.calc_percent_fn !== undefined) {
      pct = this.calc_percent_fn(this.inst, player);
    }

    if (pct === undefined) {
      const sanity = player.components.sanity;
      if (sanity?.IsInsanityMode()) {
        pct = 1 - sanity.GetPercent();
      }
    }

    if (pct !== undefined) {
      // variance
      return pct * this.most_alpha * (1 + this.osc_amp * (Math.sin(this.offset * this.osc_speed) - 1));
    }

    return 0;
  }

  /** Lua 76-89. */
  DoUpdate(dt: number, force: boolean): void {
    this.offset = this.offset + dt;
    this.target_alpha = this.CalcaulteTargetAlpha();

    if (force) {
      this.alpha = this.target_alpha;
      PushAlpha(this, this.alpha, this.most_alpha);
    } else if (this.alpha !== this.target_alpha) {
      this.alpha =
        this.alpha > this.target_alpha
          ? Math.max(this.target_alpha, this.alpha - dt)
          : Math.min(this.target_alpha, this.alpha + dt);
      PushAlpha(this, this.alpha, this.most_alpha);
    }
  }
}
