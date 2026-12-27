import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { EventData } from './entityEvents';
import type { Health } from './health';

type Inst = PrefabInstance & {
  readonly components: { readonly health?: Health; readonly healthsyncer?: HealthSyncer };
};

// Not ported: the over-time status (OnStatusDirty, _status, GetOverTime, OnUpdate), which only the lavaarena's team
// health badges read.
// Not ported (Lua 1-3): the over-time status.
//   local function OnStatusDirty(inst)
//       inst:PushEvent("clienthealthstatusdirty")
//   end

/** Lua 5-7. */
function OnHealthPctDirty(inst: Inst): void {
  // Lua 6: inst:PushEvent("clienthealthdirty", { percent = inst.components.healthsyncer._healthpct:value() })
  inst.PushEvent('clienthealthdirty', { percent: inst.components.healthsyncer!.GetPercent() });
}

/** Lua 9-15. */
function OnHealthDelta(inst: Inst, data: Pick<EventData<'healthdelta'>, 'newpercent'>): void {
  // Lua 10: local self = inst.components.healthsyncer
  const self = inst.components.healthsyncer!;
  // Lua 11: self._healthpct:value() ~= data.newpercent
  if (self._healthpct !== data.newpercent) {
    // Lua 12: self._healthpct:set(data.newpercent)
    self._healthpct = data.newpercent;
    // Lua 13: OnHealthPctDirty(inst)
    OnHealthPctDirty(inst);
  }
}

/** Lua 17-19. */
function InitServer(inst: Inst): void {
  // Lua 18
  OnHealthDelta(inst, { newpercent: inst.components.health?.GetPercent() ?? 1 });
}

/** Lua 21-77: components/healthsyncer.lua `HealthSyncer`: the health percentage a boat shows its players. */
export class HealthSyncer {
  readonly inst: Inst;
  /** A net variable in Lua; there is one simulation. */
  _healthpct: number;
  /** Set by the prefab: boat.lua's max_health. */
  max_health!: number;

  constructor(inst: Inst) {
    // Lua 22: self.inst = inst
    this.inst = inst;
    // Not ported (Lua 24): self._status, the over-time status.
    // Lua 25-26: self._healthpct:set(1)
    this._healthpct = 1;
    // Lua 29: inst:ListenForEvent("healthdelta", OnHealthDelta)
    inst.ListenForEvent('healthdelta', OnHealthDelta);
    // Lua 30: inst:DoTaskInTime(0, InitServer)
    inst.DoTaskInTime(0, InitServer);
    // Not ported (Lua 32-71): the over-time status.
    //   self.corrosives = {}
    //   self._onremovecorrosive = function(debuff)
    //       self.corrosives[debuff] = nil
    //   end
    //   inst:ListenForEvent("startcorrosivedebuff", function(inst, debuff)
    //       if self.corrosives[debuff] == nil then
    //           self.corrosives[debuff] = true
    //           inst:ListenForEvent("onremove", self._onremovecorrosive, debuff)
    //       end
    //   end)
    //
    //   self.hots = {}
    //   self._onremovehots = function(debuff)
    //       self.hots[debuff] = nil
    //   end
    //   inst:ListenForEvent("starthealthregen", function(inst, debuff)
    //       if self.hots[debuff] == nil then
    //           self.hots[debuff] = true
    //           inst:ListenForEvent("onremove", self._onremovehots, debuff)
    //       end
    //   end)
    //
    //   self.small_hots = {}
    //   self._onremovesmallhots = function(debuff)
    //       self.small_hots[debuff] = nil
    //   end
    //   inst:ListenForEvent("startsmallhealthregen", function(inst, debuff)
    //       if self.small_hots[debuff] == nil then
    //           self.small_hots[debuff] = true
    //           inst:ListenForEvent("onremove", self._onremovesmallhots, debuff)
    //       end
    //   end)
    //   inst:ListenForEvent("stopsmallhealthregen", function(inst, debuff)
    //       if self.small_hots[debuff] ~= nil then
    //           self._onremovesmallhots(debuff)
    //           inst:RemoveEventCallback("onremove", self._onremovesmallhots, debuff)
    //       end
    //   end)
    //
    //   inst:StartUpdatingComponent(self)
  }

  /** Lua 82-84. */
  GetPercent(): number {
    // Lua 83: return self._healthpct:value()
    return this._healthpct;
  }

  // /** Lua 86-92. */
  // GetOverTime(): number {
  //   // Lua 88: local val = self._status:value()
  //   let val = TODO<number | undefined>(88);
  //   void [val];
  //   // Lua 89-91: return ((val <= 0 or val >= 5) and 0)
  //   //   or (val <= 2 and val)
  //   //   or val - 5
  //   return TODO<number>(89);
  // }

  // Not ported (Lua 97-123): the over-time status.
  //   function HealthSyncer:OnUpdate(dt)
  //       local down =
  //           (self.inst.IsFreezing ~= nil and self.inst:IsFreezing()) or
  //           (self.inst.IsOverheating ~= nil and self.inst:IsOverheating()) or
  //           (self.inst.components.hunger ~= nil and self.inst.components.hunger:IsStarving()) or
  //           (self.inst.components.health ~= nil and self.inst.components.health.takingfiredamage) or
  //           next(self.corrosives) ~= nil
  //
  //       -- Show the up-arrow when we're sleeping (but not in a straw roll: that doesn't heal us)
  //       local up = not down and
  //           (   (self.inst.player_classified ~= nil and self.inst.player_classified.issleephealing:value()) or
  //               next(self.hots) ~= nil or next(self.small_hots) ~= nil or
  //               (self.inst.components.inventory ~= nil and self.inst.components.inventory:EquipHasTag("regen"))
  //           ) and
  //           self.inst.components.health ~= nil and self.inst.components.health:IsHurt()
  //
  //       local status =
  //           (down and 3) or
  //           (not up and 0) or
  //           (next(self.hots) ~= nil and 2) or
  //           1
  //
  //       if self._status:value() ~= status then
  //           self._status:set(status)
  //           OnStatusDirty(self.inst)
  //       end
  //   end
}
