import type { PrefabInstance } from '../../prefab/src/prefabInstance';

/** prefabs/attunable_classified.lua's entity: the link between one player and what it is attuned to. */
export interface AttunableProxy extends PrefabInstance {
  /** proxy.source_guid with Ents: the attunable entity itself. */
  source_guid?: PrefabInstance;
  IsAttunableType(tag: string): boolean;
  AttachToPlayer(player: PrefabInstance & { readonly components: { attuner?: Attuner } }, source: PrefabInstance): void;
}

declare module './entityEvents' {
  interface EntityEventData {
    /** attuner.lua RegisterAttunedSource / UnregisterAttunedSource. */
    gotnewattunement: { readonly proxy: AttunableProxy };
    attunementlost: { readonly proxy: AttunableProxy };
  }
}

/** Lua 4-8: components/attuner.lua, what a player is attuned to. ismastersim is always true. */
export class Attuner {
  readonly inst: PrefabInstance;
  /** self.attuned: the attunable entity → its proxy. Lua keys it by GUID and looks the entity up in Ents. */
  private readonly attuned = new Map<PrefabInstance, AttunableProxy>();

  constructor(inst: PrefabInstance) {
    this.inst = inst;
  }

  /** Lua 13-24. */
  IsAttunedTo(target: object): boolean {
    return this.attuned.has(target as PrefabInstance);
  }

  /** Lua 26-33. */
  HasAttunement(tag: string): boolean {
    for (const proxy of this.attuned.values()) {
      if (proxy.hasTag(tag)) {
        return true;
      }
    }
    return false;
  }

  /** Lua 38-46. */
  GetAttunedTarget(tag: string): PrefabInstance | undefined {
    for (const [target, proxy] of this.attuned) {
      if (proxy.hasTag(tag)) {
        return target;
      }
    }
    return undefined;
  }

  // Not ported (Lua 49-56): TransferComponent, which only seamlessplayerswapper calls.
  // TransferComponent(newinst: PrefabInstance): void {
  //   // Lua 50-55: for k, v in pairs(self.attuned) do
  //   //   attunable:UnlinkFromPlayer(self.inst, true); attunable:LinkToPlayer(newinst, true)
  // }

  /** Lua 67-72. */
  RegisterAttunedSource(proxy: AttunableProxy): void {
    const source = proxy.source_guid!;
    if (!this.attuned.has(source)) {
      this.attuned.set(source, proxy);
      this.inst.PushEvent('gotnewattunement', { proxy });
    }
  }

  /** Lua 74-79. */
  UnregisterAttunedSource(proxy: AttunableProxy): void {
    if (this.attuned.delete(proxy.source_guid!)) {
      this.inst.PushEvent('attunementlost', { proxy });
    }
  }

  // Not ported (Lua 84-96): GetDebugString.
}
