import { Vector3 } from 'three';
import type { DebuffComponent, DebuffTarget } from './debuff';

/** A buff entity a debuffable holds: its debuff component, and what the save records and removal read. */
export interface DebuffEntity<Record = unknown> {
  readonly prefab: string;
  persists: boolean;
  readonly components: { debuff?: DebuffComponent };
  GetSaveRecord(): Record;
  remove(): void;
}

export interface DebuffableInst extends DebuffTarget {
  addTag(tag: string): void;
  removeTag(tag: string): void;
  /** inst:ListenForEvent(event, fn, source), stopped by the returned function (RemoveEventCallback). */
  ListenForEvent(event: 'onremove', fn: (source: unknown) => void, source: object): () => void;
}

/** SpawnPrefab and SpawnSaveRecord of the buff entities, in the debuffable inst's world. */
export interface DebuffSpawner<Ent, Record> {
  SpawnPrefab(prefab: string): Ent | undefined;
  SpawnSaveRecord(record: Record): Ent | undefined;
}

/** debuffable.lua OnSave: each held debuff's GetSaveRecord, by its name. */
export interface DebuffableSave<Record> {
  debuffs: { [name: string]: Record };
}

export type DebuffAddedFn<Inst, Ent> = (
  inst: Inst,
  name: string,
  debuff: Ent,
  data?: unknown,
  buffer?: unknown,
) => void;
export type DebuffRemovedFn<Inst, Ent> = (inst: Inst, name: string, debuff: Ent) => void;

interface HeldDebuff<Ent> {
  inst: Ent;
  /** The onremove listener on the buff entity, stopped by RemoveEventCallback. */
  stop: () => void;
}

/**
 * Lua 1-7. The `enable` property setter. A setter and not a derived tag: the prefabs add "debuffable" in their pristine
 * state as well, and a disabled debuffable loses that tag too.
 */
function onenable(self: { readonly inst: DebuffableInst }, enable: boolean): void {
  // Lua 2-6
  if (enable) {
    self.inst.addTag('debuffable');
  } else {
    self.inst.removeTag('debuffable');
  }
}

/** Lua 9-22: components/debuffable.lua `Debuffable`. */
export class Debuffable<
  Inst extends DebuffableInst = DebuffableInst,
  Record = unknown,
  Ent extends DebuffEntity<Record> = DebuffEntity<Record>,
> {
  readonly inst: Inst;
  private readonly spawner: DebuffSpawner<Ent, Record>;
  private enableValue!: boolean;
  followsymbol = '';
  readonly followoffset = new Vector3(0, 0, 0);
  private readonly debuffs = new Map<string, HeldDebuff<Ent>>();
  ondebuffadded?: DebuffAddedFn<Inst, Ent>;
  ondebuffremoved?: DebuffRemovedFn<Inst, Ent>;

  constructor(inst: Inst, spawner: DebuffSpawner<Ent, Record>) {
    this.inst = inst;
    this.spawner = spawner;
    this.enable = true;
  }

  get enable(): boolean {
    return this.enableValue;
  }
  set enable(enable: boolean) {
    this.enableValue = enable;
    onenable(this, enable);
  }

  /** Lua 24-26. */
  IsEnabled(): boolean {
    return this.enable;
  }

  /** Lua 28-37: disabling removes every debuff. */
  Enable(enable: boolean): void {
    this.enable = enable;
    if (!enable) {
      for (let k = this.debuffs.keys().next(); !k.done; k = this.debuffs.keys().next()) {
        this.RemoveDebuff(k.value);
      }
    }
  }

  /** Lua 39-49: the debuffs whose debuff is not keepondespawn go when the inst despawns. */
  RemoveOnDespawn(): void {
    const toremove: string[] = [];
    for (const [k, v] of this.debuffs) {
      if (!v.inst.components.debuff?.keepondespawn) {
        toremove.push(k);
      }
    }
    for (const v of toremove) {
      this.RemoveDebuff(v);
    }
  }

  /** Lua 51-61. */
  SetFollowSymbol(symbol: string, x: number, y: number, z: number): void {
    this.followsymbol = symbol;
    this.followoffset.set(x, y, z);
    for (const v of this.debuffs.values()) {
      v.inst.components.debuff?.ChangeFollowSymbol(symbol, this.followoffset);
    }
  }

  /** Lua 63-65. */
  HasDebuff(name: string): boolean {
    return this.debuffs.has(name);
  }

  /** Lua 67-70. */
  GetDebuff(name: string): Ent | undefined {
    return this.debuffs.get(name)?.inst;
  }

  /** Lua 72-93, RegisterDebuff: an entity with a debuff is held and attached; any other is removed. */
  private RegisterDebuff(name: string, ent: Ent, data?: unknown, buffer?: unknown): void {
    const debuff = ent.components.debuff as DebuffComponent<Inst> | undefined;
    if (debuff !== undefined) {
      const onremove = () => {
        this.debuffs.delete(name);
        if (this.ondebuffremoved !== undefined) {
          this.ondebuffremoved(this.inst, name, ent);
        }
      };
      this.debuffs.set(name, { inst: ent, stop: this.inst.ListenForEvent('onremove', onremove, ent) });
      ent.persists = false;
      debuff.AttachTo(name, this.inst, this.followsymbol, this.followoffset, data, buffer);
      if (this.ondebuffadded !== undefined) {
        this.ondebuffadded(this.inst, name, ent, data, buffer);
      }
    } else {
      ent.remove();
    }
  }

  /** Lua 95-108: a new debuff spawns its prefab; one already held is extended. */
  AddDebuff(name: string, prefab: string, data?: unknown, buffer?: unknown): Ent | undefined {
    if (this.enable) {
      const held = this.debuffs.get(name);
      if (held === undefined) {
        const ent = this.spawner.SpawnPrefab(prefab);
        if (ent !== undefined) {
          this.RegisterDebuff(name, ent, data, buffer);
        }
        return ent;
      } else {
        held.inst.components.debuff?.Extend(this.followsymbol, this.followoffset, data, buffer);
        return held.inst;
      }
    }
    return undefined;
  }

  /** Lua 110-124. */
  RemoveDebuff(name: string): void {
    const debuff = this.debuffs.get(name);
    if (debuff !== undefined) {
      this.debuffs.delete(name);
      debuff.stop();
      if (this.ondebuffremoved !== undefined) {
        this.ondebuffremoved(this.inst, name, debuff.inst);
      }
      if (debuff.inst.components.debuff !== undefined) {
        debuff.inst.components.debuff.OnDetach();
      } else {
        debuff.inst.remove();
      }
    }
  }

  /** Lua 126-137. add_component_if_missing is the loader's: the player's debuffable always exists. */
  OnSave(): DebuffableSave<Record> | undefined {
    if (this.debuffs.size === 0) {
      return undefined;
    }

    const data: { [name: string]: Record } = {};
    for (const [k, v] of this.debuffs) {
      data[k] = v.inst.GetSaveRecord();
    }
    return { debuffs: data };
  }

  /** Lua 139-150. */
  OnLoad(data: DebuffableSave<Record> | undefined): void {
    if (data?.debuffs !== undefined) {
      for (const [k, v] of Object.entries(data.debuffs)) {
        if (!this.debuffs.has(k)) {
          const ent = this.spawner.SpawnSaveRecord(v);
          if (ent !== undefined) {
            this.RegisterDebuff(k, ent);
          }
        }
      }
    }
  }

  // /** Lua 152-162: TransferComponent; nothing in the port transfers components between entities. */
  // TransferComponent(newinst: unknown): void {
  //   void [newinst];
  //   // Lua 153: local data = self:OnSave()
  //   TODO<void>(153);
  //   if (
  //     // Lua 154: data
  //     TODO<boolean>(154)
  //   ) {
  //     // Lua 155: local newcomponent = newinst.components.debuffable
  //     TODO<void>(155);
  //     if (
  //       // Lua 156: not newcomponent
  //       TODO<boolean>(156)
  //     ) {
  //       // Lua 157: newinst:AddComponent("debuffable")
  //       TODO<void>(157);
  //       // Lua 158: newcomponent = newinst.components.debuffable
  //       TODO<void>(158);
  //     }
  //     // Lua 160: newcomponent:OnLoad(data)
  //     TODO<void>(160);
  //   }
  // }

  // /** Lua 164-172: GetDebugString; the project has no component debug view. */
  // GetDebugString(): unknown {
  //   // Lua 165: local str = "Num Buffs: " .. tostring(GetTableSize(self.debuffs))
  //   TODO<void>(165);
  //   // Lua 167-169: for k, v in pairs(self.debuffs) do
  //   //   str = str .. "\n  " .. tostring(v.inst.prefab)
  //   //   end
  //   TODO<void>(167);
  //   // Lua 171: return str
  //   return TODO<unknown>(171);
  // }
}
