import { FRAMES } from '../../stategraphs/src/stategraph';
import { STRINGS } from '../../prefab/src/strings';
import { BehaviourNode, RUNNING } from './behaviourtree';
import type { BrainInst } from './types';

/** Lua 4-10: the name of a STRINGS table with how to present its lines. */
export interface ChatterLines {
  readonly name: string;
  readonly chatterparams: { readonly time?: number; readonly forcetext?: boolean };
}

/**
 * behaviours/chattynode.lua: runs its child and, while that runs, has the inst say a line of STRINGS[chatlines] every
 * so often. Not ported: npc_talker (Lua 59-69), a list of lines (Lua 74-82), echotochatpriority, since the port has no
 * chat history, and data (Lua 25-28), which no ported brain passes.
 */
export class ChattyNode extends BehaviourNode {
  private readonly inst: BrainInst;
  private readonly chatlines: string;
  private readonly chatter_time?: number;
  private readonly chatter_forcetext?: boolean;
  private nextchattime = 0;
  private readonly delay?: number;
  private readonly rand_delay?: number;
  private readonly enter_delay?: number;
  private readonly enter_delay_rand?: number;

  constructor(
    inst: BrainInst,
    chatlines: string | ChatterLines,
    child: BehaviourNode,
    delay?: number,
    rand_delay?: number,
    enter_delay?: number,
    enter_delay_rand?: number,
  ) {
    super('ChattyNode', [child]);
    this.inst = inst;
    if (typeof chatlines === 'object') {
      this.chatlines = chatlines.name;
      this.chatter_time = chatlines.chatterparams.time;
      this.chatter_forcetext = chatlines.chatterparams.forcetext;
    } else {
      this.chatlines = chatlines;
    }
    this.delay = delay;
    this.rand_delay = rand_delay;
    this.enter_delay = enter_delay;
    this.enter_delay_rand = enter_delay_rand;
  }

  // Lua 32-107
  override Visit(): void {
    const child = this.children![0];
    child.Visit();
    const prev_status = this.status;
    this.status = child.status;

    if (this.status === RUNNING) {
      const t = this.now;

      if (prev_status !== RUNNING) {
        // Allow for an initial delay when entering the node.
        const enter_delay_rand =
          this.enter_delay_rand !== undefined ? this.context.random() * this.enter_delay_rand : 0;
        this.nextchattime = t + (this.enter_delay ?? 0) + enter_delay_rand - FRAMES;
      }

      if (t > this.nextchattime) {
        const strtbl = STRINGS[this.chatlines];
        if (strtbl !== undefined) {
          const strid = Math.floor(this.context.random() * strtbl.length) + 1;
          this.inst.components.talker!.Chatter(this.chatlines, strid, this.chatter_time, this.chatter_forcetext);
        }
        this.nextchattime = t + (this.delay ?? 10) + this.context.random() * (this.rand_delay ?? 10);
      }
      this.Sleep(this.nextchattime - t);
    }
  }
}
