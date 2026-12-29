import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { EntityTask, PrefabInstance } from '../../prefab/src/prefabInstance';
import type { SlipperyFeetTarget } from './slipperyfeettarget';
import { SourceModifierList } from './sourcemodifierlist';
import { TheSim } from '../../prefab/src/TheSim';

const SLIPPERY_MUST_TAGS = ['slipperyfeettarget'] as const;
/** In DST units, converted to world units at the query. */
export const SLIPPERY_CHECK_RADIUS = 12;
export const SLIPPERY_SLOWCHECK_FREQUENCY = 1;
/** TUNING.WILSON_RUN_SPEED, in DST units per second, as every speed here is. */
export const WILSON_RUN_SPEED = 6;

type UpdateReason = 'checkiceentity' | 'accumulate' | 'decay';

/** The entities SLIPPERY_MUST_TAGS finds. */
type SlipperyEntity = PrefabInstance & { readonly components: { readonly slipperyfeettarget?: SlipperyFeetTarget } };

/** The player, as slipperyfeet.lua reads it. */
export type SlipperyFeetInst = PrefabInstance & {
  readonly components: {
    readonly slipperyfeet?: SlipperyFeet;
    readonly inventory?: { EquipHasTag(tag: string): boolean };
  };
  /** Physics:GetMotorSpeed in DST units. */
  getMotorSpeed(): number;
  readonly sg?: { hasStateTag(tag: string): boolean; hasAnyStateTag(...tags: string[]): boolean };
};

// Not ported (Lua 7-22): OnOceanIce. areaaware does not watch tiles, so nothing pushes "on_OCEAN_ICE_tile".
// function OnOceanIce(inst: SlipperyFeetInst, on_ocean_ice: boolean): void {
//   // Lua 8: local self = inst.components.slipperyfeet
//   // Lua 9: if on_ocean_ice then
//   //   Lua 10: if not self.onicetile then
//   //     Lua 11: self.onicetile = true
//   //     Lua 12: if self._updating["checkice"] then
//   //       Lua 13: self:StopUpdating_Internal("checkice")
//   //     else
//   //       Lua 15: self:StartSlipperySource("ocean_ice")
//   //     end
//   //   end
//   // Lua 18: elseif self.onicetile then
//   //   Lua 19: self.onicetile = false
//   //   Lua 20: self:StartUpdating_Internal("checkice")
//   // end
// }

/** Lua 24-33 */
function OnInit(inst: SlipperyFeetInst): void {
  // Lua 25
  const self = inst.components.slipperyfeet!;
  // Lua 26
  self.inittask = undefined;
  // Not ported (Lua 27-29): ocean ice, see OnOceanIce.
  //   inst:ListenForEvent("on_OCEAN_ICE_tile", self.OnOceanIce)
  //   if TheWorld.Map:IsOceanIceAtPoint(inst.Transform:GetWorldPosition()) then
  //     self.OnOceanIce(inst, true)
  // Lua 31
  self.checknearbyentitytask = inst.DoTaskInTime(SLIPPERY_SLOWCHECK_FREQUENCY, SlowUpdateCheck);
}

/** Lua 35-51 */
function SlowUpdateCheck(inst: SlipperyFeetInst): void {
  // Lua 36
  const self = inst.components.slipperyfeet!;
  // Lua 37
  self.checknearbyentitytask = undefined;

  // Lua 39
  const [ent, nearbyent] = self.GetSlipperyAndNearbyEnts();
  // Lua 40
  if (ent === undefined && nearbyent === undefined) {
    // Lua 42: reschedule.
    self.checknearbyentitytask = inst.DoTaskInTime(SLIPPERY_SLOWCHECK_FREQUENCY, SlowUpdateCheck);
    // Lua 43
    return;
  }

  // Lua 47: use the faster updater to see when the player leaves the zone.
  if (ent !== undefined) {
    // Lua 48
    self.StartSlipperySource('ice_entity');
  }
  // Lua 50: always look harder near an entity, for more precision.
  self.StartUpdating_Internal('checkiceentity');
}

/** Lua 117-123 */
function OnNewState(inst: SlipperyFeetInst): void {
  // Lua 118-122
  inst.components.slipperyfeet!.SetAccumulating_Internal(
    !!inst.sg?.hasAnyStateTag('running', 'spinning') &&
      !inst.sg.hasStateTag('noslip') &&
      !inst.components.inventory?.EquipHasTag('noslip'),
  );
}

/**
 * components/slipperyfeet.lua: accumulates slipperiness while its inst runs over a slippery surface and pushes
 * "feetslipped" at the threshold.
 */
export class SlipperyFeet {
  readonly inst: SlipperyFeetInst;
  /** SourceModifierList.boolean: 1 while any source holds. */
  readonly _sources: SourceModifierList;
  readonly _updating: Set<UpdateReason>;
  started: boolean;
  threshold: number;
  decay_accel: number;
  decay_spd: number;
  slippiness: number;
  inittask?: EntityTask;
  checknearbyentitytask?: EntityTask;

  /** Lua 53-69 */
  constructor(inst: SlipperyFeetInst) {
    // Lua 54
    this.inst = inst;
    // Lua 55
    this._sources = new SourceModifierList(0, Math.max);
    // Lua 56
    this._updating = new Set();
    // Not ported (Lua 57): self.onicetile = false, see OnOceanIce.
    // Lua 58
    this.started = false;
    // Lua 59
    this.threshold = WILSON_RUN_SPEED * 4;
    // Lua 60
    this.decay_accel = WILSON_RUN_SPEED * 2;
    // Lua 61
    this.decay_spd = 0;
    // Lua 62
    this.slippiness = 0;
    // Lua 64-66 expose the local functions for mods to replace.
    // Lua 68: delayed so the inst is in position.
    this.inittask = inst.DoTaskInTime(0, OnInit);
  }

  // Not ported (Lua 71-76): OnLoad. The component saves nothing, so a record never has data for it.
  // OnLoad(): void {
  //   // Lua 72: if self.inittask then
  //   //   Lua 73: self.inittask:Cancel()
  //   //   Lua 74: self.OnInit(self.inst)
  //   // end
  // }

  /** Lua 78-90 */
  OnRemoveFromEntity(): void {
    // Lua 79
    if (this.inittask) {
      // Lua 80
      this.inittask.Cancel();
      // Lua 81
      this.inittask = undefined;
    }
    // Not ported (Lua 83): RemoveEventCallback("on_OCEAN_ICE_tile", self.OnOceanIce), see OnOceanIce.
    // Lua 85
    if (this.checknearbyentitytask !== undefined) {
      // Lua 86
      this.checknearbyentitytask.Cancel();
      // Lua 87
      this.checknearbyentitytask = undefined;
    }
    // Lua 89
    this.Stop_Internal();
  }

  /** The inst's own removal has already dropped its tasks, listeners and updates; the Lua component does nothing then. */
  OnRemoveEntity(): void {
    this._updating.clear();
  }

  /** Lua 92-95 */
  StartSlipperySource(src: unknown, key?: unknown): void {
    // Lua 93
    this._sources.SetModifier(src, 1, key);
    // Lua 94
    this.Start_Internal();
  }

  /** Lua 97-102 */
  StopSlipperySource(src: unknown, key?: unknown): void {
    // Lua 98
    this._sources.RemoveModifier(src, key);
    // Lua 99
    if (this._sources.Get() === 0) {
      // Lua 100
      this.Stop_Internal();
    }
  }

  /** Lua 104-115 */
  GetSlipperyAndNearbyEnts(): [ent: SlipperyEntity | undefined, nearbyent: SlipperyEntity | undefined] {
    // Lua 105
    const position = this.inst.getPosition();
    // Lua 106
    const ents: readonly SlipperyEntity[] = TheSim.FindEntities(
      position.x,
      position.y,
      position.z,
      dstUnitsToWorld(SLIPPERY_CHECK_RADIUS),
      SLIPPERY_MUST_TAGS,
    );
    // Lua 107
    for (const ent of ents) {
      // Lua 108-109
      if (ent.components.slipperyfeettarget?.IsSlipperyAtPosition(position.x, position.z)) {
        // Lua 110
        return [ent, ents[0]];
      }
    }

    // Lua 114
    return [undefined, ents[0]];
  }

  /** Lua 125-131 */
  Start_Internal(): void {
    // Lua 126
    if (!this.started) {
      // Lua 127
      this.started = true;
      // Lua 128
      this.inst.ListenForEvent('newstate', OnNewState);
      // Lua 129
      OnNewState(this.inst);
    }
  }

  /** Lua 133-139 */
  Stop_Internal(): void {
    // Lua 134
    if (this.started) {
      // Lua 135
      this.started = false;
      // Lua 136
      this.inst.RemoveEventCallback('newstate', OnNewState);
      // Lua 137
      this.SetAccumulating_Internal(false);
    }
  }

  /** Lua 141-151 */
  SetAccumulating_Internal(accumulating: boolean): void {
    // Lua 142
    if (accumulating) {
      // Lua 143
      if (!this._updating.has('accumulate')) {
        // Lua 144
        this.decay_spd = 0;
        // Lua 145
        this.StartUpdating_Internal('accumulate');
      }
    } else if (this._updating.has('accumulate')) {
      // Lua 148
      this.decay_spd = 0;
      // Lua 149
      this.StopUpdating_Internal('accumulate');
    }
  }

  /** Lua 153-164 */
  SetCurrent(val: number): void {
    // Lua 154
    this.slippiness = val;
    // Lua 155
    if (val > 0) {
      // Lua 156
      this.StartUpdating_Internal('decay');
      // Lua 157
      if (val >= this.threshold) {
        // Lua 158
        this.inst.PushEvent('feetslipped');
      }
    } else {
      // Lua 161
      this.decay_spd = 0;
      // Lua 162
      this.StopUpdating_Internal('decay');
    }
  }

  /** Lua 166-173 */
  DoDelta(delta: number): void {
    // Lua 167
    if (delta > 0) {
      // Lua 168
      this.decay_spd = 0;
      // Lua 169
      this.SetCurrent(this.slippiness + delta);
    } else {
      // Lua 171
      this.SetCurrent(Math.max(0, this.slippiness + delta));
    }
  }

  /** Lua 175-181 */
  CalcAccumulatingSpeed(): number {
    // Lua 176
    const speed = this.inst.getMotorSpeed();
    // Not ported (Lua 177-179): WX-78's spin; no ported state has the "spinning" tag.
    //   if self.inst.sg:HasStateTag("spinning") then
    //     speed = math.max(speed / TUNING.WX78_SPIN_RUNSPEED_MULT, TUNING.WX78_SPIN_SLIPPERY)
    //   end
    // Lua 180: curved
    return (speed * speed) / WILSON_RUN_SPEED;
  }

  /** Lua 183-193 */
  StartUpdating_Internal(reason: UpdateReason): void {
    // Lua 184
    const wasupdating = this._updating.size > 0;
    // Lua 185
    this._updating.add(reason);
    // Lua 186
    if (!wasupdating) {
      // Lua 187
      this.inst.StartUpdatingComponent(this);
      // Lua 188
      if (this.checknearbyentitytask !== undefined) {
        // Lua 189
        this.checknearbyentitytask.Cancel();
        // Lua 190
        this.checknearbyentitytask = undefined;
      }
    }
  }

  /** Lua 195-203 */
  StopUpdating_Internal(reason: UpdateReason): void {
    // Lua 196
    this._updating.delete(reason);
    // Lua 197
    if (this._updating.size === 0) {
      // Lua 198
      this.inst.StopUpdatingComponent(this);
      // Lua 199: not once the component is removed, which also gets here.
      if (this.checknearbyentitytask === undefined && this.inst.components.slipperyfeet !== undefined) {
        // Lua 200
        this.checknearbyentitytask = this.inst.DoTaskInTime(SLIPPERY_SLOWCHECK_FREQUENCY, SlowUpdateCheck);
      }
    }
  }

  /** Lua 205-210 */
  DoDecay(dt: number): void {
    // Lua 206
    let speed = this.decay_spd;
    // Lua 207
    this.decay_spd = this.decay_spd + this.decay_accel * dt;
    // Lua 208: avg
    speed = (speed + this.decay_spd) / 2;
    // Lua 209
    this.DoDelta(-speed * dt);
  }

  /** Lua 213-263 */
  OnUpdate(dt: number): void {
    // Not ported (Lua 214-221): the "checkice" reason, see OnOceanIce.
    //   if self._updating["checkice"] then
    //     local x, y, z = self.inst.Transform:GetWorldPosition()
    //     if not (TheWorld.Map:IsOceanTileAtPoint(x, y, z) and TheWorld.Map:IsVisualGroundAtPoint(x, y, z)) then
    //       self:StopUpdating_Internal("checkice")
    //       self:StopSlipperySource("ocean_ice")
    //     end
    //   end

    // Lua 223
    let rate_ice_entity = 1;
    // Lua 224
    if (this._updating.has('checkiceentity')) {
      // Lua 226: there is an ice entity nearby that may still apply.
      const [ent, nearbyent] = this.GetSlipperyAndNearbyEnts();
      // Lua 227
      if (ent === undefined) {
        // Lua 228
        this.StopSlipperySource('ice_entity');
      } else {
        // Lua 230
        this.StartSlipperySource('ice_entity');
        // Lua 231
        rate_ice_entity = ent.components.slipperyfeettarget!.GetSlipperyRate(this.inst);
      }
      // Lua 233
      if (nearbyent === undefined) {
        // Lua 234
        this.StopUpdating_Internal('checkiceentity');
      }
    }

    // Lua 238
    if (this._updating.has('accumulate')) {
      // Not ported (Lua 239-256): nonslipgritpool and nonslipgrituser; neither component is ported.
      //   local ents = TheSim:FindEntities(x, y, z, SLIPPERY_CHECK_RADIUS, POOL_MUST_TAGS)
      //   ...
      //   if nonslipgrituser or hasgritatposition then
      //     if not hasgritatposition then nonslipgrituser:DoDelta(dt) end
      //     if self.slippiness > 0 then self:DoDecay(dt) end
      // Lua 258
      this.DoDelta(this.CalcAccumulatingSpeed() * dt * rate_ice_entity * (0.7 + 0.3 * Math.random()));
    } else if (this.slippiness > 0) {
      // Lua 261
      this.DoDecay(dt);
    }
  }

  // Not ported (Lua 265-274): LongUpdate; the world has no long update.
  // LongUpdate(dt: number): void {
  //   // Lua 268: if self._updating["accumulate"] then
  //   //   Lua 270: self:DoDelta(self:CalcAccumulatingSpeed() * FRAMES)
  //   // Lua 271: elseif self.slippiness > 0 then
  //   //   Lua 272: self:DoDecay(dt)
  //   // end
  // }

  // Not ported (Lua 276-278): GetDebugString; there is no debug string view.
  // GetDebugString(): string {
  //   // Lua 277: return string.format("%.1f/%.1f (%+.1f/s)", self.slippiness, self.threshold,
  //   //   self._updating["accumulate"] and self:CalcAccumulatingSpeed() or -self.decay_spd)
  // }
}
