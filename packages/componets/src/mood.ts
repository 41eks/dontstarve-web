import type { WorldSeason } from '@dontstarve-web/signals';
import { createRenderEffect, untrack, WorldContentKey } from '../../signals/src';
import { TheWorld } from '../../prefab/src/TheWorld';
import { GetTime } from './gameTimeScheduler';
import { ComponentTimer } from './timer';

/** seasons.lua is not ported: TheWorld.state.<season>length is TUNING's, the default world's. */
const SEASON_LENGTHS: Readonly<Record<WorldSeason, number>> = { autumn: 20, winter: 15, spring: 20, summer: 15 };

export interface MoodInst {
  /** EntityScript's removal, which ends its world-state watchers. */
  onRemove(fn: () => void): unknown;
  readonly components: { readonly mood?: Mood };
}

export interface MoodHost {
  /** Seconds from the game time `now` until the world's next day boundary, strictly positive. */
  secondsUntilNextDay(now: number): number;
}

/** mood.lua OnSave. */
export interface MoodSave {
  inmood: boolean;
  daysleft: number;
  moodseasons?: WorldSeason[];
  version?: 2;
}

type MoodFn = (inst: MoodInst) => void;

/** Lua 1-6. */
function OnDayComplete(self: Mood): void {
  if (self.worldsettingsenabled && self.daystomoodchange !== undefined) {
    self.daystomoodchange = self.daystomoodchange - 1;
    self.CheckForMoodChange();
  }
}

/** Lua 51-70. */
function OnSeasonChange(inst: MoodInst, season: WorldSeason): void {
  const mood = inst.components.mood!;
  if (!mood.enabled) {
    return;
  }
  const active = mood.moodseasons.includes(season);
  if (active) {
    mood.SetIsInMood(true, true);
  } else {
    mood.ResetMood();
  }
}

/** Lua 110-112. */
function GetSeasonLength(): number | undefined {
  return SEASON_LENGTHS[TheWorld.state.season.value];
}

/**
 * components/mood.lua: a mood that comes and goes by days, and lasts the whole of its seasons.
 * WatchWorldState("cycles", OnDayComplete) is a discrete timer to the next day boundary (packages/componets/AGENTS.md).
 */
export class Mood {
  readonly inst: MoodInst;
  enabled = true;
  readonly moodtimeindays: { length?: number; wait?: number } = {};
  forcemood = false;
  isinmood = false;
  /** Set for as long as the mood is that of its season. */
  seasonmood?: boolean;
  daystomoodchange?: number;
  onentermood?: MoodFn;
  onleavemood?: MoodFn;
  moodseasons: WorldSeason[] = [];
  firstseasonadded = false;
  worldsettingsmultiplier_inmood = 1;
  worldsettingsmultiplier_outmood = 1;
  worldsettingsenabled = true;
  private readonly host: MoodHost;
  private readonly dayTimer: ComponentTimer;
  readonly dayTimerState;

  /** Lua 8-27. */
  constructor(inst: MoodInst, host: MoodHost) {
    this.inst = inst;
    this.host = host;
    this.dayTimer = new ComponentTimer(() => {
      OnDayComplete(this);
      this.WatchCycles();
    });
    this.dayTimerState = this.dayTimer.snapshot;
    // Lua 26: self:WatchWorldState("cycles", OnDayComplete)
    this.WatchCycles();
    inst.onRemove(() => this.dayTimer.stop());
  }

  private WatchCycles(): void {
    this.dayTimer.start(this.host.secondsUntilNextDay(GetTime()));
  }

  /** Lua 33-36. */
  Enable(enabled: boolean): void {
    this.enabled = enabled;
    this.SetIsInMood(false, false);
  }

  /** Lua 38-49. */
  SetMoodTimeInDays(
    length: number,
    wait: number,
    forcemood: boolean,
    worldsettingsmultiplier_inmood?: number,
    worldsettingsmultiplier_outmood?: number,
    worldsettingsenabled?: boolean,
  ): void {
    this.moodtimeindays.length = length;
    this.moodtimeindays.wait = wait;
    this.daystomoodchange = wait;
    this.forcemood = forcemood;

    this.worldsettingsmultiplier_inmood = worldsettingsmultiplier_inmood ?? 1;
    this.worldsettingsmultiplier_outmood = worldsettingsmultiplier_outmood ?? 1;
    this.worldsettingsenabled = worldsettingsenabled !== false;

    this.isinmood = false;
  }

  /** Lua 72-75: the mood of the current season, for a herd whose first season is spring. */
  ValidateMood(): void {
    OnSeasonChange(this.inst, TheWorld.state.season.value);
  }

  /** Lua 77-83. */
  SetMoodSeason(activeseason: WorldSeason): void {
    this.moodseasons.push(activeseason);
    if (!this.firstseasonadded) {
      // self.inst:WatchWorldState("season", OnSeasonChange), which runs as the season changes.
      const season = TheWorld.state.watch(WorldContentKey.Season, stop => this.inst.onRemove(stop));
      let last = season.value.season;
      this.inst.onRemove(
        createRenderEffect(() => {
          const { season: current } = season.get();
          if (current !== last) {
            last = current;
            untrack(() => OnSeasonChange(this.inst, current));
          }
        }),
      );
      this.firstseasonadded = true;
    }
  }

  /** Lua 85-89. */
  CheckForMoodChange(): void {
    if (this.daystomoodchange! <= 0) {
      this.SetIsInMood(!this.IsInMood() || this.forcemood);
    }
  }

  /** Lua 91-93. */
  SetInMoodFn(fn: MoodFn): void {
    this.onentermood = fn;
  }

  /** Lua 95-97. */
  SetLeaveMoodFn(fn: MoodFn): void {
    this.onleavemood = fn;
  }

  /** Lua 99-108. */
  ResetMood(): void {
    if (this.seasonmood) {
      this.seasonmood = false;
      this.isinmood = false;
      this.daystomoodchange = this.moodtimeindays.wait;
      this.onleavemood?.(this.inst);
    }
  }

  /** Lua 114-143. */
  SetIsInMood(inmood: boolean, entireseason?: boolean): void {
    if (inmood && !(this.enabled && this.worldsettingsenabled)) {
      return;
    }

    if (this.isinmood !== inmood || entireseason) {
      this.isinmood = inmood;
      if (this.isinmood) {
        if (entireseason) {
          this.seasonmood = true;
          this.daystomoodchange = GetSeasonLength() ?? this.moodtimeindays.length;
        } else {
          this.seasonmood = false;
          this.daystomoodchange = this.moodtimeindays.length;
        }
        this.onentermood?.(this.inst);
      } else {
        if (!entireseason) {
          this.seasonmood = false;
          this.daystomoodchange = this.moodtimeindays.wait;
        }
        this.onleavemood?.(this.inst);
      }
    }
  }

  /** Lua 145-147. */
  IsInMood(): boolean {
    return this.isinmood;
  }

  private worldsettingsmultiplier(): number {
    return this.isinmood ? this.worldsettingsmultiplier_inmood : this.worldsettingsmultiplier_outmood;
  }

  /** Lua 149-152. */
  OnSave(): MoodSave {
    const multiplier = this.worldsettingsmultiplier();
    return {
      inmood: this.isinmood,
      daysleft: this.daystomoodchange !== 0 ? this.daystomoodchange! / multiplier : 0,
      moodseasons: [...this.moodseasons],
      version: 2,
    };
  }

  /** Lua 154-175. */
  OnLoad(data: MoodSave): void {
    this.moodseasons = data.moodseasons !== undefined ? [...data.moodseasons] : this.moodseasons;
    this.isinmood = !data.inmood;
    const active = this.moodseasons.includes(TheWorld.state.season.value);
    this.SetIsInMood(data.inmood, active);
    if (!data.version) {
      this.daystomoodchange = Math.min(data.daysleft, this.worldsettingsmultiplier());
    } else if (data.version === 2) {
      // RoundBiasedUp
      this.daystomoodchange = Math.floor(data.daysleft * this.worldsettingsmultiplier() + 0.5);
    }
  }

  // Not ported (Lua 29-31): GetDebugString.
}
