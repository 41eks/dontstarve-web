import { createSignal, readonlySignal } from '../../signals/src';
import { STRINGS } from '../../prefab/src/strings';
import { ComponentTimer } from './timer';

/** tuning.lua DEFAULT_TALKER_DURATION / MAX_TALKER_DURATION. */
const DEFAULT_TALKER_DURATION = 2.5;
const MAX_TALKER_DURATION = 8;

export interface TalkerInst {
  PushEvent(name: string, data?: unknown): void;
  addTag?(tag: string): void;
  removeTag?(tag: string): void;
  readonly components?: object;
  /** inst:DoTaskInTime, for the end of a Chatter. */
  DoTaskInTime?(delay: number, fn: () => void): { Cancel(): void };
}

/** Lua 97-104: what MakeChatter networks of a line; there is one simulation, so plain values. */
interface TalkerChatter {
  strtbl: string;
  strid: number;
  strtime: number;
  forcetext: boolean;
  task?: { Cancel(): void };
}

/** talker.resolvechatterfn(inst, strid, strtbl): the line, which a prefab may word for the player who hears it. */
export type ResolveChatterFn = (inst: TalkerInst, strid: number, strtbl: string) => string | undefined;

/** Lua 26-46. Not ported (Lua 32): a dotted path into STRINGS, which no ported speaker passes. */
function ResolveChatterString(self: Talker, strid: number, strtbl: string): string | undefined {
  if (self.resolvechatterfn) {
    return self.resolvechatterfn(self.inst, strid, strtbl);
  }
  const line = STRINGS[strtbl]?.[strid - 1];
  return typeof line === 'string' ? line : undefined;
}

/** Lua 49-86. Not ported (Lua 60-79): the line echoed to the chat history, which the port has none of. */
function OnChatterDirty(self: Talker, chatter: TalkerChatter): void {
  if (chatter.strtbl.length > 0) {
    const str = ResolveChatterString(self, chatter.strid, chatter.strtbl);
    if (str !== undefined) {
      const t = chatter.strtime;
      const { forcetext } = chatter;
      self.Say(str, t > 0 ? t : undefined, forcetext, forcetext);
      return;
    }
  }
  self.ShutUp();
}

/** components/talker.lua for one line at a time: the text the HUD shows, and the ontalk / donetalking events. */
export class Talker {
  readonly inst: TalkerInst;
  private readonly lineState = createSignal<string | undefined>(undefined);
  /** The widget's string while the line is said. */
  readonly line = readonlySignal(this.lineState);
  private readonly task: ComponentTimer;
  /** Lua 293: the thread that says the line first runs on the next tick, where it pushes ontalk. */
  private readonly thread: ComponentTimer;
  private pending?: { readonly noanim?: boolean; readonly duration: number };
  /** talker.lua fontsize, font, colour and offset: how the line is drawn, as the prefab configures it. */
  fontsize?: number;
  font?: string;
  colour?: readonly [number, number, number];
  offset?: readonly [number, number, number];
  /** talker.lua resolvechatterfn. */
  resolvechatterfn?: ResolveChatterFn;
  private chatter?: TalkerChatter;

  constructor(inst: TalkerInst) {
    this.inst = inst;
    this.task = new ComponentTimer(() => this.finish());
    this.thread = new ComponentTimer(() => this.inst.PushEvent('ontalk', this.pending));
  }

  /** talker.lua ignoring: the sources that silence it. */
  private ignoring?: Set<unknown>;

  /** Lua 133-142. */
  IgnoreAll(source: unknown = this): void {
    if (this.ignoring === undefined) {
      this.ignoring = new Set([source]);
      this.inst.addTag?.('ignoretalking');
    } else {
      this.ignoring.add(source);
    }
  }

  /** Lua 144-155. */
  StopIgnoringAll(source: unknown = this): void {
    if (this.ignoring === undefined) {
      return;
    }
    this.ignoring.delete(source);
    if (this.ignoring.size === 0) {
      this.ignoring = undefined;
      this.inst.removeTag?.('ignoretalking');
    }
  }

  IsTalking(): boolean {
    return this.lineState.value !== undefined;
  }

  /** Lua 91-109: the inst says lines of STRINGS through Chatter. */
  MakeChatter(): void {
    if (this.chatter === undefined) {
      this.chatter = { strtbl: '', strid: 0, strtime: 0, forcetext: false };
    }
  }

  /** Lua 111-114: `local function OnCancelChatter`. */
  private OnCancelChatter(chatter: TalkerChatter): void {
    chatter.task = undefined;
    chatter.strtbl = '';
  }

  /**
   * Lua 118-137: line `strid` of STRINGS[strtbl]. NOTE: forcetext chatter translates to noanim + force say. Not ported:
   * echotochatpriority, as OnChatterDirty's.
   */
  Chatter(strtbl: string, strid?: number, time?: number, forcetext?: boolean): void {
    const { chatter } = this;
    if (chatter !== undefined) {
      chatter.strtbl = strtbl;
      chatter.strid = strid ?? 0;
      chatter.strtime = time ?? 0;
      chatter.forcetext = forcetext === true;
      if (chatter.task !== undefined) {
        chatter.task.Cancel();
      }
      chatter.task = this.inst.DoTaskInTime?.(1, () => this.OnCancelChatter(chatter));
      OnChatterDirty(this, chatter);
    }
  }

  /** Talker:Say(script, time, noanim, force); a script of several lines is not used by anything ported. */
  Say(script: string, time?: number, noanim?: boolean, force?: boolean): void {
    const { health, sleeper } = (this.inst.components ?? {}) as {
      health?: { IsDead(): boolean };
      sleeper?: { IsAsleep(): boolean };
    };
    if (!force && (this.ignoring !== undefined || health?.IsDead() || sleeper?.IsAsleep())) {
      return;
    }
    this.CancelSay();
    const duration = Math.min(time ?? DEFAULT_TALKER_DURATION, MAX_TALKER_DURATION);
    this.lineState.set(script);
    this.pending = { noanim, duration };
    this.thread.start(0);
    this.task.start(duration);
  }

  /** Lua 309-319: `function Talker:ShutUp`. */
  ShutUp(): void {
    this.CancelSay();
    if (this.chatter !== undefined) {
      this.chatter.strtbl = '';
      if (this.chatter.task !== undefined) {
        this.chatter.task.Cancel();
        this.chatter.task = undefined;
      }
    }
  }

  /** `local function CancelSay`: a line in progress ends now, with its donetalking. */
  private CancelSay(): void {
    if (!this.IsTalking()) {
      return;
    }
    this.thread.stop();
    this.task.stop();
    this.finish();
  }

  private finish(): void {
    this.lineState.set(undefined);
    this.inst.PushEvent('donetalking');
  }

  OnRemoveEntity(): void {
    this.CancelSay();
  }
}
