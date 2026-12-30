import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { EntityEventData } from './entityEvents';
import { GetString } from './stringutil';

/**
 * Lua 3-573: components/wisecracker.lua `Wisecracker`: what a player says about what happens to them. Only the food buff
 * lines are ported.
 */
export class Wisecracker {
  readonly inst: PrefabInstance;
  // Not ported (Lua 5-6): the light the player is in (OnUpdate).
  //   self.time_in_lightstate = 0
  //   self.inlight = true
  private foodbuffname?: string;
  private foodbuffpriority?: number;

  constructor(inst: PrefabInstance) {
    // Lua 4
    this.inst = inst;
    // Not ported (Lua 10-58): the lines about eaten food.
    //   inst:ListenForEvent("oneat", function(inst, data) ... end)
    // Lua 60
    inst.StartUpdatingComponent(this);
    // Not ported (Lua 68-305): the lines about other events: itemranout, accomplishment, attacked, snared, repelled,
    // grue, thorns, burnt, hunger, temperature, inventory, bees, wormholes, hunts, boats, tools and Wortox's souls.
    //   inst:ListenForEvent("itemranout", function(inst, data)
    //     inst.components.talker:Say(GetString(inst, data.announce))
    //   end)
    //   ...
    // Lua 307-319
    const OnFoodBuff = (_inst: PrefabInstance, data: EntityEventData['foodbuffattached']): void => {
      // Lua 308-313
      if (
        data.buff !== undefined &&
        (this.foodbuffname === undefined ||
          this.foodbuffpriority === undefined ||
          (data.priority !== undefined && data.priority > this.foodbuffpriority))
      ) {
        // Lua 314-315
        this.foodbuffname = data.buff;
        this.foodbuffpriority = data.priority;
      }
    };
    inst.ListenForEvent('foodbuffattached', OnFoodBuff);
    inst.ListenForEvent('foodbuffdetached', OnFoodBuff);
    // Not ported (Lua 321-572): the lines about burning chairs, otter boats, fish buffs, gelblobs, shadow thralls, Yoth
    // cooldowns, Woby, mist, the vault, dreadstone and ice skates.
    //   inst:ListenForEvent("sittableonfire", function(inst, chair)
    //     inst:DoTaskInTime(0.5, dochaironfire, chair)
    //   end)
    //   ...
  }

  /** Lua 575-609. */
  OnUpdate(): void {
    // Not ported (Lua 576-593): the lines for entering light and dark, which set is_talker_busy; nothing times the light
    // a player is in (LightWatcher).
    //   local nightvision = CanEntitySeeInDark(self.inst)
    //   local is_talker_busy = false
    //   if nightvision or self.inst:IsInLight() then
    //     ...
    //   end
    // Lua 595
    if (this.foodbuffname !== undefined) {
      // Lua 596-598: the application adds the player's talker after the player.
      const line = GetString(this.inst, this.foodbuffname);
      if (line !== undefined) {
        this.inst.components.talker?.Say(line);
      }
      // Lua 599-600
      this.foodbuffname = undefined;
      this.foodbuffpriority = undefined;
    }
    // Not ported (Lua 601-607): fish buffs.
    //   elseif self.fishbuffname ~= nil then
    //     if not is_talker_busy then
    //       self.inst.components.talker:Say(GetString(self.inst, self.fishbuffname))
    //     end
    //     self.fishbuffname = nil
    //     self.fishbuffpriority = nil
  }
}
