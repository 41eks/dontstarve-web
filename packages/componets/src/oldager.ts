import type { PrefabInstance } from '../../prefab/src/prefabInstance';

/** tuning.lua OLDAGE_HEALTH_SCALE: WANDA_OLDAGER / WILSON_HEALTH. */
export const OLDAGE_HEALTH_SCALE = 60 / 150;

// Not ported (Lua 3-7): replica only. The badge reads damage_per_second itself, for player_classified's GetOldagerRate.
// function onset_damage_per_second(self: OldAger, dps: number): void {
//   // Lua 4: self.inst.player_classified ~= nil
//   // Lua 5: self.inst.player_classified:SetOldagerRate(dps)
// }

/**
 * Lua 9-27: components/oldager.lua `OldAger`. Health counts the years left; damage becomes years that pass over time.
 */
export class OldAger {
  readonly inst: PrefabInstance;
  /** Years per second. */
  readonly base_rate = 1 / 40;
  rate = 1;
  year_timer = 0;
  damage_remaining = 0;
  damage_per_second = 0;
  private readonly valid_healing_causes = new Set<string>();
  private _taking_time_damage = false;

  constructor(inst: PrefabInstance) {
    this.inst = inst;
    // Lua 22
    this.inst.StartUpdatingComponent(this);
  }

  /** Lua 29-31. */
  AddValidHealingCause(cause_name: string): void {
    this.valid_healing_causes.add(cause_name);
  }

  /** Lua 33-53: what health.redirect calls. False lets health take the delta itself. */
  OnTakeDamage(
    amount: number,
    _overtime?: boolean,
    cause?: string,
    _ignore_invincible?: boolean,
    _afflicter?: unknown,
    _ignore_absorb?: boolean,
  ): boolean {
    // Lua 34
    if (this._taking_time_damage) {
      return false;
    }
    // Lua 37
    if (amount < 0 || (cause !== undefined && this.valid_healing_causes.has(cause))) {
      // Lua 38: because aging is reversed from health
      amount = -amount;
      // Lua 40-43
      let damage_remaining = this.damage_remaining;
      if ((damage_remaining > 0 && amount < 0) || (damage_remaining < 0 && amount > 0)) {
        damage_remaining = 0;
      }
      // Lua 45-49
      this.damage_remaining = damage_remaining + amount * OLDAGE_HEALTH_SCALE;
      this.damage_per_second = Math.min(Math.ceil(Math.sqrt(Math.abs(this.damage_remaining)) * 1.5), 30);
      if (this.damage_remaining < 0) {
        this.damage_per_second = -this.damage_per_second;
      }
    }
    // Lua 52
    return true;
  }

  /** Lua 55-113. */
  OnUpdate(dt: number): void {
    const { health } = this.inst.components;
    // Lua 56
    let frame_age_delta = this.damage_remaining >= 0 && !health!.IsDead() ? dt * (this.base_rate * this.rate) : 0;
    // Not ported (Lua 58, 69, 80-82, 99, 103-110): sync_percent and player_classified.oldager_yearpercent, which send
    // year_timer to the client. The badge reads GetCurrentYearPercent.
    // Lua 60
    if (this.damage_remaining !== 0) {
      // Lua 61-63
      let frame_damage = this.damage_per_second * dt;
      const prev_damage_remaining = this.damage_remaining;
      this.damage_remaining = this.damage_remaining - frame_damage;
      // Lua 65-70
      if (
        (prev_damage_remaining > 0 && this.damage_remaining < 0) ||
        (prev_damage_remaining < 0 && this.damage_remaining > 0)
      ) {
        frame_damage = prev_damage_remaining;
        this.damage_remaining = 0;
        this.damage_per_second = 0;
      }
      // Lua 72
      frame_age_delta = frame_age_delta + frame_damage;
    }
    // Lua 75-77
    const year_timer_delta = this.year_timer + frame_age_delta;
    const years_delta = Math.floor(year_timer_delta);
    this.year_timer = year_timer_delta - years_delta;
    // Lua 79
    if (years_delta !== 0 && health !== undefined) {
      // Lua 84-86
      if (years_delta < 0 && health.currenthealth === health.GetMaxWithPenalty()) {
        this.year_timer = 0;
        this.StopDamageOverTime();
      } else {
        // Lua 88-90
        this._taking_time_damage = true;
        health.DoDelta(-years_delta, false, 'oldager_component');
        this._taking_time_damage = false;
        // Lua 92-96
        if (health.IsDead()) {
          this.year_timer = 0;
          this.damage_remaining = 0;
          this.damage_per_second = 0;
        }
      }
    } else if (this.year_timer < 0 && health!.currenthealth === health!.GetMaxWithPenalty()) {
      // Lua 100-102
      this.year_timer = 0;
      this.StopDamageOverTime();
    }
  }

  /** Lua 115-122. */
  StopDamageOverTime(): void {
    this.damage_remaining = 0;
    this.damage_per_second = 0;
    // Lua 119-121: force an update event (mainly so the badge can refresh)
    this._taking_time_damage = true;
    this.inst.components.health!.DoDelta(0, false, 'oldager_component', true, undefined, true);
    this._taking_time_damage = false;
  }

  /** Lua 124-126. */
  GetCurrentYearPercent(): number {
    return this.year_timer;
  }

  /** Lua 128-130. */
  LongUpdate(dt: number): void {
    this.OnUpdate(dt);
  }

  // Not ported: only pocketwatch.lua calls it.
  // /** Lua 132-139. */
  // FastForwardDamageOverTime(): void {
  //   if (
  //     // Lua 133: self.damage_per_second <= 0 or self.damage_remaining <= 0
  //     this.damage_per_second <= 0 ||
  //     this.damage_remaining <= 0
  //   ) {
  //     // Lua 134: return
  //     return;
  //   }
  //   // Lua 137: self:OnUpdate(self.damage_remaining / self.damage_per_second)
  //   this.OnUpdate(TODO<number>(137));
  //   // Lua 138: self:StopDamageOverTime()
  //   this.StopDamageOverTime();
  // }

  // Not ported: a diagnostic string.
  // /** Lua 141-143. */
  // GetDebugString(): string {
  //   // Lua 142: return string.format("Year timer: %0.3f", self.year_timer) .. string.format(", Meter: %0.2f, DPS: %0.3f, Rate: %0.3f, delta %0.05f", self.damage_remaining, self.damage_per_second, self.rate, self.base_rate * self.rate)
  //   return TODO<string>(142);
  // }
}
