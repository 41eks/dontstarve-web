import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { LuaFn } from './luaFn';

declare module './entityEvents' {
  interface EntityEventData {
    startchannelcast: { readonly item?: PrefabInstance };
    stopchannelcast: { readonly item?: PrefabInstance };
  }
}

/** TUNING.CHANNELCAST_SPEED_MOD */
const CHANNELCAST_SPEED_MOD = 2 / 3;

/** The inst that channels: a player, or whatever has the component. */
export type ChannelCasterInst = PrefabInstance & {
  readonly components: {
    readonly channelcaster?: ChannelCaster;
    readonly locomotor?: {
      SetExternalSpeedMultiplier(source: object, key: string, multiplier: number): void;
      RemoveExternalSpeedMultiplier(source: object, key: string): void;
    };
  };
};
export type ChannelCasterFn = LuaFn<[inst: ChannelCasterInst, item?: PrefabInstance]>;

// Lua 36-40
function OnNewState(inst: ChannelCasterInst): void {
  // Lua 37
  const { sg } = inst;
  if (!['idle', 'running', 'keepchannelcasting'].some(tag => sg?.hasStateTag(tag))) {
    // Lua 38
    inst.components.channelcaster!.StopChanneling();
  }
}

/**
 * components/channelcaster.lua, without an item. Not ported: channelling with one (Lua 45-55, 74-82, IsChannelingItem),
 * as no ported item has the channelcastable component, and the setters (Lua 1-11), which only copy to player_classified.
 */
export class ChannelCaster {
  private readonly inst: ChannelCasterInst;
  private channeling = false;
  onstartchannelingfn?: ChannelCasterFn;
  onstopchannelingfn?: ChannelCasterFn;

  // Lua 13-19
  constructor(inst: ChannelCasterInst) {
    this.inst = inst;
  }

  /** Lua 26-28 */
  SetOnStartChannelingFn(fn: ChannelCasterFn | undefined): void {
    this.onstartchannelingfn = fn;
  }

  /** Lua 30-32 */
  SetOnStopChannelingFn(fn: ChannelCasterFn | undefined): void {
    this.onstopchannelingfn = fn;
  }

  /** The Lua's IsChanneling. */
  IsChanneling(): boolean {
    return this.channeling;
  }

  /** Lua's StartChanneling(item) with no item: whether it started. */
  StartChanneling(): boolean {
    if (this.channeling) {
      return false;
    }
    this.inst.components.locomotor?.SetExternalSpeedMultiplier(this.inst, 'channelcaster', CHANNELCAST_SPEED_MOD);
    this.inst.ListenForEvent('newstate', OnNewState);
    this.channeling = true;
    this.onstartchannelingfn?.(this.inst);
    this.inst.PushEvent('startchannelcast', {});
    return true;
  }

  /** The Lua's StopChanneling: whether it was channelling. */
  StopChanneling(): boolean {
    if (!this.channeling) {
      return false;
    }
    this.inst.components.locomotor?.RemoveExternalSpeedMultiplier(this.inst, 'channelcaster');
    this.inst.RemoveEventCallback('newstate', OnNewState);
    this.channeling = false;
    this.onstopchannelingfn?.(this.inst);
    this.inst.PushEvent('stopchannelcast', {});
    return true;
  }

  // ChannelCaster.OnRemoveFromEntity = ChannelCaster.StopChanneling
  OnRemoveFromEntity(): void {
    this.StopChanneling();
  }

  // ChannelCaster.OnRemoveEntity = ChannelCaster.StopChanneling
  OnRemoveEntity(): void {
    this.StopChanneling();
  }
}
