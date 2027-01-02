/** What stalkerinspectable.lua reads from its inst. */
export interface StalkerInspectableInst {
  readonly prefab: string;
}

type NameOverride = string | ((inst: StalkerInspectableInst, viewer: unknown) => string | undefined);

/** components/stalkerinspectable.lua: what the shadow stalker (stalkerbrain.lua, not ported) stops to talk about. */
export class StalkerInspectable {
  readonly inst: StalkerInspectableInst;
  nameoverride?: NameOverride;

  constructor(inst: StalkerInspectableInst) {
    // Lua 2
    this.inst = inst;
  }

  /** Lua 10-12. */
  SetNameOverride(nameoverride: NameOverride | undefined): void {
    // Lua 11
    this.nameoverride = nameoverride;
  }

  /** Lua 14-17. */
  GetName(viewer: unknown): string {
    // Lua 15-16: FunctionOrValue
    const { nameoverride } = this;
    return (typeof nameoverride === 'function' ? nameoverride(this.inst, viewer) : nameoverride) ?? this.inst.prefab;
  }
}
