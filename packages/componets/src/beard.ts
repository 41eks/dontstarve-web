import { batch, createMemo, createSignal, readonlySignal } from '../../signals/src';
import type { GameTimeScheduler } from './gameTimeScheduler';
import { ComponentTimer } from './timer';

export type BeardVerdict = { ok: true } | { ok: false; reason?: string };
/** `canshavetest(inst, doer)`: Lua's `pass, reason`. */
export type BeardTest = (inst: BeardInst, shaver: unknown) => BeardVerdict;
/** An `AddCallback` callback. Lua also passes `self.skinname`; beard skins are not ported. */
export type BeardCallback = (inst: BeardInst) => void;

export interface BeardInst {
  PushEvent(name: string, data?: unknown): void;
  addTag(tag: string): void;
  removeTag(tag: string): void;
  getPosition(): { x: number; y: number; z: number };
}

export interface BeardSave {
  growth: number;
  growthaccumulator: number;
  bits: number;
}

/** What the beard needs from its world: the day boundary, and where its prize bits go. */
export interface BeardHost {
  /** The scene's game-time scheduler, shared with every other component timer. */
  readonly scheduler: GameTimeScheduler;
  /**
   * Seconds from the scheduler time `now` until the world's next day boundary, strictly positive.
   * The world owns the day length, so the beard never reads the clock or the tuning itself.
   */
  secondsUntilNextDay(now: number): number;
  /** beard.lua `SpawnPrefab(self.prize)` once per bit, set above the inst and launched (`Physics:SetVel`). */
  spawnPrize(prefab: string, count: number, position: { x: number; y: number; z: number }): void;
}

/** Lua 1-6. */
function DoCallbacksForDay(self: Beard): void {
  // Lua 2: local cb = self.callbacks[self.daysgrowth]
  const cb = self.callbacks.get(self.daysgrowth.value);
  if (
    // Lua 3: cb ~= nil
    cb !== undefined
  ) {
    // Lua 4: cb(self.inst, self.skinname)
    // Not ported (Lua 4): the self.skinname argument; beard skins are not ported.
    cb(self.inst);
  }
}

/** Lua 7-36. */
function OnDayComplete(self: Beard): void {
  if (
    // Lua 8: not self.pause
    !self.pause
  ) {
    // Lua 9: self.daysgrowth = self.daysgrowth + 1
    self.SetDaysGrowth(self.daysgrowth.value + 1);
    // Lua 10: DoCallbacksForDay(self)
    DoCallbacksForDay(self);
    // Not ported (Lua 12-32): Wilson's skill-tree bonus days; no skilltreeupdater component is ported.
    //   local bonusdays = 0
    //   local skilltreeupdater = self.inst.components.skilltreeupdater
    //   if skilltreeupdater then
    //       ...
    //   end
    // Not ported (Lua 34): self:UpdateBeardInventory(); see UpdateBeardInventory below.
  }
}

// /** Lua 38-40. */
// function OnRespawn(inst: unknown): void {
//   void [inst];
//   // Lua 39: inst.components.beard:Reset()
//   TODO<void>(39);
// }

/**
 * Lua 42-61: components/beard.lua `Beard`.
 *
 * `bits`, `daysgrowth` and `daysgrowthaccumulator` are private signals with read-only views; `hairy` is a pure memo
 * of them. Domain logic reads the signals' `value`, so it sees the value written inside an open batch.
 * `WatchWorldState("cycles", OnDayComplete)` is a discrete timer to the next day boundary on the shared scheduler
 * (packages/componets/AGENTS.md): each expiry runs OnDayComplete and arms the next boundary, so a long frame or a load
 * catches up one day at a time.
 */
export class Beard {
  readonly inst: BeardInst;
  private readonly daysgrowthState = createSignal(0);
  private readonly daysgrowthaccumulatorState = createSignal(0);
  private readonly bitsState = createSignal(0);
  readonly daysgrowth = readonlySignal(this.daysgrowthState);
  readonly daysgrowthaccumulator = readonlySignal(this.daysgrowthaccumulatorState);
  readonly bits = readonlySignal(this.bitsState);
  /** Whether any hair is left; the prefab derives its has_beard tag and hairy build from it. */
  readonly hairy = createMemo(() => this.bitsState.get() > 0);
  readonly callbacks = new Map<number, BeardCallback>();
  prize?: string;
  insulation_factor: number;
  pause?: boolean;
  onreset?: (inst: BeardInst) => void;
  canshavetest?: BeardTest;
  private isgrowing?: boolean;
  private readonly host: BeardHost;
  /** The `WatchWorldState("cycles")` registration: scheduled while growing, stopped otherwise. */
  private readonly dayTimer: ComponentTimer;
  /** Read-only view of the day timer: scheduled, stopped (growth disabled or removed) or expired. */
  readonly dayTimerState;

  constructor(inst: BeardInst, host: BeardHost) {
    this.host = host;
    this.dayTimer = new ComponentTimer(host.scheduler, () => {
      OnDayComplete(this);
      if (this.isgrowing) {
        this.WatchCycles();
      }
    });
    this.dayTimerState = this.dayTimer.snapshot;
    // Lua 43: self.inst = inst
    this.inst = inst;
    // Lua 46: inst:AddTag("bearded")
    inst.addTag('bearded');
    // Lua 48-52: daysgrowth, daysgrowthaccumulator and bits start at 0 in their signals, callbacks empty and prize nil.
    // Lua 53: self.insulation_factor = 1
    this.insulation_factor = 1;
    // Lua 54-55: pause and onreset start nil.
    // Lua 57: inst:ListenForEvent("ms_respawnedfromghost", OnRespawn)
    // Not ported (Lua 57): the player's respawn reset; no bearded player is ported.
    // Lua 59: self.isgrowing = nil
    // Lua 60: self:EnableGrowth(true)
    this.EnableGrowth(true);
  }

  /** Direct assignment of `self.bits` by the owning prefab (beefalo.lua, SGBeefalo.lua). */
  SetBits(bits: number): void {
    this.bitsState.set(bits);
  }

  /** Direct assignment of `self.daysgrowth` by the owning prefab (beefalo.lua). */
  SetDaysGrowth(days: number): void {
    this.daysgrowthState.set(days);
  }

  /** Lua 63-67. Also releases the `hairy` memo. */
  OnRemoveFromEntity(): void {
    // Lua 64: self:EnableGrowth(false)
    this.EnableGrowth(false);
    // Lua 65: self.inst:RemoveTag("bearded")
    this.inst.removeTag('bearded');
    // Lua 66: self.inst:RemoveEventCallback("ms_respawnedfromghost", OnRespawn)
    // Not ported (Lua 66): the listener is not registered (Lua 57).
    this.hairy.dispose();
  }

  /** Lua 69-79. */
  EnableGrowth(enable: boolean): void {
    if (
      // Lua 70: enable
      enable
    ) {
      if (
        // Lua 71: not self.isgrowing
        !this.isgrowing
      ) {
        // Lua 72: self.isgrowing = true
        this.isgrowing = true;
        // Lua 73: self:WatchWorldState("cycles", OnDayComplete)
        this.WatchCycles();
      }
    } else if (
      // Lua 75: self.isgrowing
      this.isgrowing
    ) {
      // Lua 76: self.isgrowing = nil
      this.isgrowing = undefined;
      // Lua 77: self:StopWatchingWorldState("cycles", OnDayComplete)
      this.dayTimer.stop();
    }
  }

  /** `WatchWorldState("cycles")`: wait for the next day boundary. */
  private WatchCycles(): void {
    this.dayTimer.start(this.host.secondsUntilNextDay(this.host.scheduler.now));
  }

  // /** Lua 81-93. */
  // GetInsulation(): unknown {
  //   // Lua 82: local skill_mod = 1
  //   TODO<void>(82);
  //   if (
  //     // Lua 84: self.inst.components.skilltreeupdater:IsActivated("wilson_beard_3")
  //     TODO<boolean>(84)
  //   ) {
  //     // Lua 85: skill_mod = TUNING.SKILLS.WILSON_BEARD_3
  //     TODO<void>(85);
  //   } else if (
  //     // Lua 86: self.inst.components.skilltreeupdater:IsActivated("wilson_beard_2")
  //     TODO<boolean>(86)
  //   ) {
  //     // Lua 87: skill_mod = TUNING.SKILLS.WILSON_BEARD_2
  //     TODO<void>(87);
  //   } else if (
  //     // Lua 88: self.inst.components.skilltreeupdater:IsActivated("wilson_beard_1")
  //     TODO<boolean>(88)
  //   ) {
  //     // Lua 89: skill_mod = TUNING.SKILLS.WILSON_BEARD_1
  //     TODO<void>(89);
  //   }
  //   // Lua 92: return self.bits * TUNING.INSULATION_PER_BEARD_BIT * self.insulation_factor * skill_mod
  //   return TODO<unknown>(92);
  // }

  /** Lua 95-105. `item` is the razor; beard.lua does not read it. */
  ShouldTryToShave(doer: unknown, item?: unknown): BeardVerdict {
    void item;
    if (
      // Lua 96: self.bits == 0
      this.bitsState.value === 0
    ) {
      // Lua 97: return false, "NOBITS"
      return { ok: false, reason: 'NOBITS' };
    } else if (
      // Lua 98: self.canshavetest ~= nil
      this.canshavetest !== undefined
    ) {
      // Lua 99: local pass, reason = self.canshavetest(self.inst, doer)
      const verdict = this.canshavetest(this.inst, doer);
      if (
        // Lua 100: not pass
        !verdict.ok
      ) {
        // Lua 101: return false, reason
        return verdict;
      }
    }
    // Lua 104: return true
    return { ok: true };
  }

  /** Lua 107-166. `item` is the razor; beard.lua does not read it. */
  Shave(doer: unknown, item?: unknown): BeardVerdict {
    void item;
    if (
      // Lua 108: self.bits == 0
      this.bitsState.value === 0
    ) {
      // Lua 109: return false, "NOBITS"
      return { ok: false, reason: 'NOBITS' };
    } else if (
      // Lua 110: self.canshavetest ~= nil
      this.canshavetest !== undefined
    ) {
      // Lua 111: local pass, reason = self.canshavetest(self.inst, doer)
      const verdict = this.canshavetest(this.inst, doer);
      if (
        // Lua 112: not pass
        !verdict.ok
      ) {
        // Lua 113: return false, reason
        return verdict;
      }
    }
    // Lua 118: local oldbits = self.bits
    const oldbits = this.bitsState.value;
    // Lua 119: local currentflag = true
    let currentflag = true;
    // Lua 120: local daysback = 0
    let daysback = 0;
    // Lua 123: for k = self.daysgrowth, 0, -1 do
    for (let k = this.daysgrowthState.value; k >= 0; k--) {
      // Lua 125: local cb = self.callbacks[k]
      const cb = this.callbacks.get(k);
      if (
        // Lua 126: cb ~= nil
        cb !== undefined
      ) {
        if (
          // Lua 128: currentflag == true
          currentflag
        ) {
          // Lua 129: currentflag = false
          currentflag = false;
        } else {
          // Lua 131: cb(self.inst, self.skinname)
          // Not ported (Lua 131): the self.skinname argument; beard skins are not ported.
          cb(this.inst);
          // Lua 132: break
          break;
        }
      }
      // Lua 135: daysback = daysback +1
      daysback = daysback + 1;
    }
    // Lua 138: self.daysgrowth = self.daysgrowth - daysback
    this.daysgrowthState.set(this.daysgrowthState.value - daysback);
    if (
      // Lua 140: self.daysgrowth <= 0
      this.daysgrowthState.value <= 0
    ) {
      // Lua 141: self:Reset()
      this.Reset();
    }
    // Lua 144: local dropbits = oldbits - self.bits
    const dropbits = oldbits - this.bitsState.value;
    if (
      // Lua 146: self.prize ~= nil
      this.prize !== undefined
    ) {
      // Lua 147-154: for k = 1 , dropbits do
      //   local bit = SpawnPrefab(self.prize)
      //   local x, y, z = self.inst.Transform:GetWorldPosition()
      //   bit.Transform:SetPosition(x, y + 2, z)
      //   local speed = 1 + math.random()
      //   local angle = math.random() * TWOPI
      //   bit.Physics:SetVel(speed * math.cos(angle), 2 + math.random() * 3, speed * math.sin(angle))
      //   end
      // The host spawns, places and launches the bits; like the loop, it spawns none when dropbits <= 0.
      if (dropbits > 0) {
        this.host.spawnPrize(this.prize, dropbits, this.inst.getPosition());
      }
    }
    // Not ported (Lua 157-159): the sanity gain for shaving oneself; no bearded player is ported.
    //   if doer == self.inst and doer.components.sanity ~= nil then
    //       doer.components.sanity:DoDelta(TUNING.SANITY_SMALL)
    //   end
    // Not ported (Lua 161): self:UpdateBeardInventory(); see UpdateBeardInventory below.
    // Lua 163: self.inst:PushEvent("shaved")
    this.inst.PushEvent('shaved');
    // Lua 165: return true
    return { ok: true };
  }

  /** Lua 168-170. */
  AddCallback(day: number, cb: BeardCallback): void {
    // Lua 169: self.callbacks[day] = cb
    this.callbacks.set(day, cb);
  }

  /** Lua 172-180. */
  Reset(): void {
    batch(() => {
      // Lua 173: self.daysgrowth = 0
      this.daysgrowthState.set(0);
      // Lua 174: self.daysgrowthaccumulator = 0
      this.daysgrowthaccumulatorState.set(0);
      // Lua 175: self.bits = 0
      this.bitsState.set(0);
    });
    if (
      // Lua 176: self.onreset ~= nil
      this.onreset !== undefined
    ) {
      // Lua 177: self.onreset(self.inst)
      this.onreset(this.inst);
    }
    // Not ported (Lua 179): self:UpdateBeardInventory(); see UpdateBeardInventory below.
  }

  /** Lua 182-190. */
  OnSave(): BeardSave {
    // Lua 183-189: return { growth = self.daysgrowth, growthaccumulator = self.daysgrowthaccumulator, bits = self.bits, skinname = self.skinname }
    // Not ported (Lua 188): skinname; beard skins are not ported.
    return {
      growth: this.daysgrowthState.value,
      growthaccumulator: this.daysgrowthaccumulatorState.value,
      bits: this.bitsState.value,
    };
  }

  /** Lua 192-214. */
  OnLoad(data: Partial<BeardSave>): void {
    batch(() => {
      if (
        // Lua 196: data.bits ~= nil
        data.bits !== undefined
      ) {
        // Lua 197: self.bits = data.bits
        this.bitsState.set(data.bits);
      }
      if (
        // Lua 199: data.growth ~= nil
        data.growth !== undefined
      ) {
        // Lua 200: self.daysgrowth = data.growth
        this.daysgrowthState.set(data.growth);
      }
      if (
        // Lua 202: data.growthaccumulator ~= nil
        data.growthaccumulator !== undefined
      ) {
        // Lua 203: self.daysgrowthaccumulator = data.growthaccumulator
        this.daysgrowthaccumulatorState.set(data.growthaccumulator);
      }
      // Not ported (Lua 205-207): data.skinname; beard skins are not ported.
      //   if data.skinname ~= nil then
      //       self.skinname = data.skinname
      //   end
    });
    // Lua 208: for k = 0, self.daysgrowth do
    for (let k = 0; k <= this.daysgrowthState.value; k++) {
      // Lua 209: local cb = self.callbacks[k]
      const cb = this.callbacks.get(k);
      if (
        // Lua 210: cb ~= nil
        cb !== undefined
      ) {
        // Lua 211: cb(self.inst, self.skinname)
        // Not ported (Lua 211): the self.skinname argument; beard skins are not ported.
        cb(this.inst);
      }
    }
  }

  // /** Lua 216-218. */
  // LoadPostPass(newents: unknown, data: unknown): void {
  //   void [newents, data];
  //   // Lua 217: self:UpdateBeardInventory()
  //   TODO<void>(217);
  // }

  // /** Lua 220-228. */
  // SetSkin(skinname: unknown): void {
  //   void [skinname];
  //   // Lua 221: self.skinname = skinname
  //   TODO<void>(221);
  //   // Lua 222-227: for k = 0, self.daysgrowth do
  //   //   local cb = self.callbacks[k]
  //   //   if cb ~= nil then
  //   //   cb(self.inst, self.skinname)
  //   //   end
  //   //   end
  //   TODO<void>(222);
  // }

  // /** Lua 230-238. */
  // GetDebugString(): unknown {
  //   // Lua 231: local nextevent = math.huge
  //   TODO<void>(231);
  //   // Lua 232-236: for k, v in pairs(self.callbacks) do
  //   //   if k >= self.daysgrowth and k < nextevent then
  //   //   nextevent = k
  //   //   end
  //   //   end
  //   TODO<void>(232);
  //   // Lua 237: return string.format("Bits: %d Daysgrowth: %d Next Event: %d", self.bits, self.daysgrowth, nextevent)
  //   return TODO<unknown>(237);
  // }

  // /** Lua 241-251. */
  // GetBeardSkinAndLength(): unknown {
  //   // Lua 242: local length = 0
  //   TODO<void>(242);
  //   // Lua 243-248: for k = 0, self.daysgrowth do
  //   //   --assume that every callback equals 1 length, this works out nicely for webber and wilson, if this doesn't hold true, adjust this logic.
  //   //   if self.callbacks[k] then
  //   //   length = length + 1
  //   //   end
  //   //   end
  //   TODO<void>(243);
  //   if (
  //     // Lua 249: length == 0
  //     TODO<boolean>(249)
  //   ) {
  //     // Lua 249: return
  //     return;
  //   }
  //   // Lua 250: return self.skinname, length
  //   return TODO<unknown>(250);
  // }

  // /** Lua 253-290. */
  // UpdateBeardInventory(): void {
  //   // Lua 254: local level = nil
  //   TODO<void>(254);
  //   if (
  //     // Lua 256: self.inst.components.skilltreeupdater and self.inst.components.skilltreeupdater:IsActivated("wilson_beard_7")
  //     TODO<boolean>(256)
  //   ) {
  //     if (
  //       // Lua 257: self.bits >= TUNING.WILSON_BEARD_BITS.LEVEL3
  //       TODO<boolean>(257)
  //     ) {
  //       // Lua 258: level = "beard_sack_3"
  //       TODO<void>(258);
  //     } else if (
  //       // Lua 259: self.bits >= TUNING.WILSON_BEARD_BITS.LEVEL2
  //       TODO<boolean>(259)
  //     ) {
  //       // Lua 260: level = "beard_sack_2"
  //       TODO<void>(260);
  //     } else if (
  //       // Lua 261: self.bits >= TUNING.WILSON_BEARD_BITS.LEVEL1
  //       TODO<boolean>(261)
  //     ) {
  //       // Lua 262: level = "beard_sack_1"
  //       TODO<void>(262);
  //     }
  //   }
  //   // Lua 266: local beardsack = self.inst.components.inventory and self.inst.components.inventory:GetEquippedItem(EQUIPSLOTS.BEARD)
  //   TODO<void>(266);
  //   if (
  //     // Lua 267: level
  //     TODO<boolean>(267)
  //   ) {
  //     if (
  //       // Lua 268: not beardsack
  //       TODO<boolean>(268)
  //     ) {
  //       // Lua 270: local newsack = SpawnPrefab(level)
  //       TODO<void>(270);
  //       // Lua 271: self.inst.components.inventory:Equip(newsack)
  //       TODO<void>(271);
  //     } else if (
  //       // Lua 272: not beardsack:HasTag(level)
  //       TODO<boolean>(272)
  //     ) {
  //       // Lua 274: local bearditems = beardsack.components.container:RemoveAllItems()
  //       TODO<void>(274);
  //       // Lua 275: beardsack.components.container:Close(self.inst)
  //       TODO<void>(275);
  //       // Lua 276: beardsack:Remove()
  //       TODO<void>(276);
  //       // Lua 277: local newsack = SpawnPrefab(level)
  //       TODO<void>(277);
  //       // Lua 278: self.inst.components.inventory:Equip(newsack)
  //       TODO<void>(278);
  //       // Lua 279-281: for slot, item in ipairs(bearditems) do
  //       //   newsack.components.container:GiveItem(item, slot, nil, true)
  //       //   end
  //       TODO<void>(279);
  //     }
  //   } else {
  //     if (
  //       // Lua 284: beardsack
  //       TODO<boolean>(284)
  //     ) {
  //       // Lua 286: beardsack.components.container:DropEverything()
  //       TODO<void>(286);
  //       // Lua 287: beardsack:Remove()
  //       TODO<void>(287);
  //     }
  //   }
  // }
}
