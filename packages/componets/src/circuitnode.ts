import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { TheSim } from '../../prefab/src/TheSim';
import type { LuaFn } from './luaFn';

export type CircuitNodeFn<Inst extends PrefabInstance = PrefabInstance> = LuaFn<[inst: Inst, node: PrefabInstance]>;

/** components/circuitnode.lua: what is wired to what, as Winona's machines to her generators. */
export class CircuitNode<Inst extends PrefabInstance = PrefabInstance> {
  readonly inst: Inst;
  /** In DST units, as `footprint`: only their difference is scaled, which keeps nodes just within reach connected. */
  range: number;
  footprint: number;
  onconnectfn?: CircuitNodeFn<Inst>;
  ondisconnectfn?: CircuitNodeFn<Inst>;
  /** The nodes it is connected to, while it is enabled. */
  nodes?: Set<PrefabInstance>;
  numnodes: number;
  connectsacrossplatforms: boolean;
  rangeincludesfootprint: boolean;

  /** Lua 1-11. */
  constructor(inst: Inst) {
    this.inst = inst;
    this.range = 5;
    this.footprint = 0;
    this.numnodes = 0;
    this.connectsacrossplatforms = true;
    this.rangeincludesfootprint = false;
  }

  /** Lua 13-16. */
  OnRemoveEntity(): void {
    this.ondisconnectfn = undefined;
    this.Disconnect();
  }

  // Lua 18: CircuitNode.OnRemoveFromEntity = CircuitNode.OnRemoveEntity
  OnRemoveFromEntity(): void {
    this.OnRemoveEntity();
  }

  /** Lua 20-22. */
  IsEnabled(): boolean {
    return this.nodes !== undefined;
  }

  /** Lua 24-26. */
  IsConnected(): boolean {
    return this.numnodes > 0;
  }

  /** Lua 28-30. */
  NumConnectedNodes(): number {
    return this.numnodes;
  }

  /** Lua 32-57. Without a tag it only becomes enabled, for others to connect to. */
  ConnectTo(tag: string | undefined): void {
    // Lua 33-35
    this.nodes ??= new Set();
    // Lua 36
    if (tag !== undefined) {
      // Lua 37
      const position = this.inst.getPosition();
      const { x, y, z } = position;

      // Lua 39-42
      const my_platform = this.connectsacrossplatforms ? undefined : this.inst.GetCurrentPlatform();

      // Lua 44
      for (const v of TheSim.FindEntities(x, y, z, dstUnitsToWorld(this.range), [tag])) {
        const { circuitnode } = v.components;
        // Lua 45
        if (v !== this.inst && v.IsVisible() && circuitnode?.IsEnabled()) {
          // Lua 46-50
          let skip = false;
          if (this.rangeincludesfootprint) {
            const range = dstUnitsToWorld(this.range - circuitnode.footprint);
            skip = v.GetDistanceSqToPoint(position) > range * range;
          }
          // Lua 51-53
          if (!skip && (this.connectsacrossplatforms || v.GetCurrentPlatform() === my_platform)) {
            this.AddNode(v);
          }
        }
      }
    }
  }

  /** Lua 59-64. */
  Disconnect(): void {
    for (const node of this.nodes ?? []) {
      this.RemoveNode(node);
    }
    this.nodes = undefined;
  }

  /** Lua 66-68. */
  SetRange(range: number): void {
    this.range = range;
  }

  /** Lua 70-72. */
  SetFootprint(footprint: number): void {
    this.footprint = footprint;
  }

  /** Lua 74-76. */
  SetOnConnectFn(fn: CircuitNodeFn<Inst> | undefined): void {
    this.onconnectfn = fn;
  }

  /** Lua 78-80. */
  SetOnDisconnectFn(fn: CircuitNodeFn<Inst> | undefined): void {
    this.ondisconnectfn = fn;
  }

  /** Lua 82-91: both ends know of it. */
  AddNode(node: PrefabInstance): void {
    if (this.nodes !== undefined && !this.nodes.has(node)) {
      this.nodes.add(node);
      this.numnodes = this.numnodes + 1;
      this.onconnectfn?.(this.inst, node);
      node.components.circuitnode!.AddNode(this.inst);
    }
  }

  /** Lua 93-102. */
  RemoveNode(node: PrefabInstance): void {
    if (this.nodes?.has(node)) {
      this.nodes.delete(node);
      this.numnodes = this.numnodes - 1;
      this.ondisconnectfn?.(this.inst, node);
      node.components.circuitnode!.RemoveNode(this.inst);
    }
  }

  /** Lua 104-110. */
  ForEachNode(fn: CircuitNodeFn<Inst>): void {
    if (this.numnodes > 0) {
      for (const k of this.nodes!) {
        fn(this.inst, k);
      }
    }
  }
}
