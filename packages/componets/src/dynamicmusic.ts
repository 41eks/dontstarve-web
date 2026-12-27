import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import { createEffect, GetTime, watchSignal, type ReadonlySignal } from '../../signals/src';
import { ComponentTimer } from './timer';

const MOONBASE_MUSIC = [
  'dontstarve/music/music_epicfight_moonbase',
  'dontstarve/music/music_epicfight_moonbase_b',
] as const;

/** Lua 204-225, of which only the sailing theme is ported. */
const BUSYTHEMES = { OCEAN: 4 } as const;

/**
 * components/dynamicmusic.lua: the danger music of nearby moonbases (StartTriggeredDanger's moonbase branch) and the
 * sailing music (StartOcean). Not ported: the other danger and busy themes, the pirates, the inspiration layer and the
 * stingers. Its sounds play on TheFocalPoint.SoundEmitter.
 */
export class DynamicMusic {
  private readonly _soundemitter: SoundEmitter;
  /** TheWorld:HasTag("cave"): a cave watches no phase. */
  private readonly _iscave: boolean;
  /** Lua 236. */
  private _isenabled = true;
  private _isday = false;
  private _triggeredlevel?: number;
  private _busytheme?: (typeof BUSYTHEMES)[keyof typeof BUSYTHEMES];
  private _extendtime = 0;
  /** _dangertask, whose last run is StopDanger. */
  private readonly _dangertask = new ComponentTimer(() => this.StopDanger());
  readonly timer = this._dangertask.snapshot;
  /** _busytask. */
  private readonly _busytask = new ComponentTimer(() => this.StopBusy(true));
  readonly busytimer = this._busytask.snapshot;
  private readonly stops: (() => void)[] = [];

  /** `phase` is TheWorld.state.phase, undefined in a cave. */
  constructor(soundemitter: SoundEmitter, phase: ReadonlySignal<string> | undefined) {
    this._soundemitter = soundemitter;
    this._iscave = phase === undefined;
    // Lua 821-824
    if (phase) {
      let last = phase.value;
      this._isday = last === 'day';
      const watched = watchSignal(phase, stop => this.stops.push(stop));
      this.stops.push(
        createEffect(() => {
          const value = watched.get();
          if (value !== last) {
            last = value;
            this.OnPhase(value);
          }
        }),
      );
    }
  }

  /** Lua 736-761, for the ported themes. */
  StartPlayerListeners(player: PrefabInstance): void {
    // Lua 746
    this.stops.push(player.ListenForEvent('playboatmusic', inst => this.StartTriggeredWater(inst)));
  }

  private get dangerous(): boolean {
    return this.timer.value.status === 'scheduled';
  }

  private get busy(): boolean {
    return this.busytimer.value.status === 'scheduled';
  }

  /** Lua 272-293. As the task runs out (`istimeout`), a pushed back _extendtime runs it again. */
  private StopBusy(istimeout?: boolean): void {
    // Lua 273
    if (istimeout || this.busy) {
      if (!istimeout) {
        // Lua 275
        this._busytask.stop();
      } else if (this._extendtime > 0) {
        // Lua 277-282
        const time = GetTime();
        if (time < this._extendtime) {
          this._busytask.start(this._extendtime - time);
          this._extendtime = 0;
          return;
        }
      }
      // Not ported (Lua 284-286): the stageplay themes, which stop at once.
      // Lua 288
      this._soundemitter.SetParameter('busy', 'intensity', 0);
      // Lua 291
      this._extendtime = 0;
    }
  }

  /** Lua 338-355. */
  private StartOcean(): void {
    // Lua 339
    if (!(this._iscave || this._isday)) {
      return;
    }
    // Lua 341
    if (this.busy) {
      // Lua 342
      this._extendtime = GetTime() + 15;
      // Lua 343
    } else if (!this.dangerous && (this._extendtime === 0 || GetTime() >= this._extendtime) && this._isenabled) {
      // Lua 345-348
      if (this._busytheme !== BUSYTHEMES.OCEAN) {
        this._soundemitter.KillSound('busy');
        this._soundemitter.PlaySound('turnoftides/music/sailing', 'busy');
      }
      // Lua 349
      this._busytheme = BUSYTHEMES.OCEAN;
      // Lua 351
      this._soundemitter.SetParameter('busy', 'intensity', 1);
      // Lua 352
      this._busytask.start(30);
      // Lua 353
      this._extendtime = 0;
    }
  }

  /** Lua 667-671. */
  private StartTriggeredWater(player: PrefabInstance): void {
    // Lua 668
    if (player.GetCurrentPlatform()) {
      this.StartOcean();
    }
  }

  /** Lua 788-811. */
  private OnPhase(phase: string): void {
    // Lua 789
    this._isday = phase === 'day';
    // Lua 790
    if (this.dangerous || !this._isenabled) {
      return;
    }
    // Lua 795-800
    if (!this.busy && this._extendtime !== 0 && GetTime() < this._extendtime) {
      return;
    }
    // Not ported (Lua 801-805): the dawn and dusk stingers.
    if (phase !== 'day' && phase !== 'dusk') {
      return;
    }
    // Lua 808
    this.StopBusy();
    // Lua 810: a delay before stingers or busy can start again.
    this._extendtime = GetTime() + 15;
  }

  /** Lua 643-665, for a moonbase; each call keeps the music for 10 more seconds. */
  TriggerMoonbase(level: 1 | 2): void {
    if (level !== this._triggeredlevel) {
      // Lua 648
      if (!this._isenabled) {
        return;
      }
      // Lua 649-650
      this.StopBusy();
      this.StopDanger();
      // Lua 655
      this._soundemitter.PlaySound(MOONBASE_MUSIC[level - 1], 'danger');
      // Lua 662-663
      this._triggeredlevel = level;
      this._extendtime = 0;
    }
    this._dangertask.start(10);
  }

  /** Lua 590-607. */
  private StopDanger(): void {
    if (this._triggeredlevel !== undefined) {
      if (this.dangerous) {
        this._dangertask.stop();
      }
      this._triggeredlevel = undefined;
      this._extendtime = 0;
      this._soundemitter.KillSound('danger');
    }
  }

  /** Lua 868-878: `local function OnEnableDynamicMusic`. */
  OnEnableDynamicMusic(enable: boolean): void {
    if (this._isenabled !== enable) {
      if (!enable) {
        this.StopDanger();
        this.StopBusy();
        this._soundemitter.KillSound('busy');
        this._busytheme = undefined;
      }
      this._isenabled = enable;
    }
  }

  /** Lua 829-842: StopSoundEmitter, with the player's and the world's listeners. */
  dispose(): void {
    this.stops.splice(0).forEach(stop => stop());
    this.StopDanger();
    this.StopBusy();
    this._soundemitter.KillSound('busy');
  }
}
