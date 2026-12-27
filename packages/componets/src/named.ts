import { createSignal, readonlySignal, type ReadonlySignal } from '@dontstarve-web/signals';

/** Named:OnSave. */
export interface NamedSave {
  name: string;
}

/**
 * Lua 1-7: components/named.lua `Named`: the inst's own display name. inst.name (Lua 9-13) is this component's `name`,
 * a signal so that an item's tile follows it. Not ported: nameformat and name_author_netid, which no ported prefab sets.
 */
export class Named {
  readonly inst: object;
  possiblenames?: readonly string[];
  private readonly nameState = createSignal<string | undefined>(undefined);
  readonly displayname: ReadonlySignal<string | undefined> = readonlySignal(this.nameState);

  constructor(inst: object) {
    // Lua 2
    this.inst = inst;
  }

  get name(): string | undefined {
    return this.nameState.value;
  }

  /** Lua 15-20. */
  PickNewName(): void {
    // Lua 16
    if (this.possiblenames !== undefined && this.possiblenames.length > 0) {
      // Lua 17-18
      this.nameState.set(this.possiblenames[Math.floor(Math.random() * this.possiblenames.length)]);
    }
  }

  /** Lua 22-31. Without a name the inst goes back to its prefab's. */
  SetName(name: string | undefined): void {
    this.nameState.set(name);
  }

  /** Lua 33-42. */
  OnSave(): NamedSave | undefined {
    return this.name !== undefined ? { name: this.name } : undefined;
  }

  /** Lua 44-51. */
  OnLoad(data: NamedSave | undefined): void {
    // Lua 45
    if (data?.name !== undefined) {
      // Lua 47, 49
      this.SetName(data.name);
    }
  }
}
