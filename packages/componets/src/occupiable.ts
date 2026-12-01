import { createSignal, readonlySignal } from '../../signals/src';

export interface OccupiableInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
}

/** What components/occupiable.lua reads from an occupant: tags, events and the occupier component. */
export interface OccupantItem<Owner = OccupiableInst> {
  readonly isRemoved: boolean;
  hasTag(tag: string): boolean;
  ListenForEvent(name: string, listener: (inst: unknown, data: unknown) => void): () => void;
  readonly components: { occupier?: Occupier<Owner> };
  /** Settle against the current holder before the occupier's owner changes. */
  flush(): void;
  /** occupier:Remove(): the occupant is destroyed after it perished. */
  destroy(): void;
  /** EntityScript:GetSaveRecord, which Occupiable:OnSave writes. */
  GetSaveRecord(): unknown;
  /** EntityScript:RemoveFromScene / ReturnToScene, for an occupant that has a scene. */
  RemoveFromScene?(): void;
  ReturnToScene?(): void;
}

/** The record an occupant's GetSaveRecord writes, which SpawnSaveRecord reads back. */
export type OccupantRecord<Item extends { GetSaveRecord(): unknown }> = ReturnType<Item['GetSaveRecord']>;

/** occupiable.lua OnSave: the occupant's GetSaveRecord. */
export interface OccupiableSave<Record> {
  occupant?: Record;
}

/** components/occupier.lua: only remembers the cage that owns the occupant. */
export class Occupier<Owner = unknown> {
  private ownerRef: Owner | undefined;
  /** Lua's occupier.onoccupied(occupier, cage). */
  onoccupied?: (cage: Owner | undefined) => void;
  GetOwner(): Owner | undefined {
    return this.ownerRef;
  }
  SetOwner(owner: Owner | undefined): void {
    this.ownerRef = owner;
  }
  dispose(): void {
    this.ownerRef = undefined;
    this.onoccupied = undefined;
  }
}

/** components/occupiable.lua: one occupant that leaves when it perishes, is removed or is harvested. */
export class Occupiable<Item extends OccupantItem<OccupiableInst>, Inst extends OccupiableInst = OccupiableInst> {
  private readonly occupantState = createSignal<Item | undefined>(undefined);
  /** The current occupant; absent after Harvest and after the occupant leaves for any reason. */
  readonly occupant = readonlySignal(this.occupantState);
  private stopListening: (() => void) | undefined;
  private type: string | undefined;
  onoccupied?: (inst: Inst, occupant: Item) => void;
  onemptied?: (inst: Inst) => void;
  onperishfn?: (inst: Inst, occupant: Item) => void;
  private readonly inst: Inst;
  /** SpawnSaveRecord, for OnLoad's occupant: the owner's world spawns it. */
  private readonly spawnSaveRecord?: (record: OccupantRecord<Item>) => Item | undefined;

  constructor(inst: Inst, spawnSaveRecord?: (record: OccupantRecord<Item>) => Item | undefined) {
    this.inst = inst;
    this.spawnSaveRecord = spawnSaveRecord;
  }

  get occupanttype(): string | undefined {
    return this.type;
  }
  set occupanttype(value: string | undefined) {
    const old = this.type;
    this.type = value;
    if (this.occupantState.value) {
      return;
    }
    if (old !== undefined) {
      this.inst.removeTag(`${old}_occupiable`);
    }
    if (value !== undefined) {
      this.inst.addTag(`${value}_occupiable`);
    }
  }

  IsOccupied(): boolean {
    return this.occupantState.value !== undefined;
  }
  GetOccupant(): Item | undefined {
    return this.occupantState.value;
  }

  CanOccupy(occupier: Item): boolean {
    return (
      !this.IsOccupied() &&
      this.type !== undefined &&
      occupier.hasTag(this.type) &&
      occupier.components.occupier !== undefined
    );
  }

  /** The caller has already removed the item from its previous owner (inventoryitem:RemoveFromOwner). */
  Occupy(occupier: Item | undefined): boolean {
    const occupierComponent = occupier?.components.occupier;
    if (this.IsOccupied() || !occupier || !occupierComponent || occupier.isRemoved) {
      return false;
    }
    occupier.flush();
    if (occupier.isRemoved || this.IsOccupied()) {
      return false;
    }
    // occupiableonperish / occupiableonremove are registered after the callbacks, as in Lua.
    this.setOccupant(occupier);
    occupierComponent.SetOwner(this.inst);
    occupierComponent.onoccupied?.(this.inst);
    this.onoccupied?.(this.inst, occupier);
    // AddChild(occupier) and RemoveFromScene: the cage holds and saves its occupant.
    occupier.RemoveFromScene?.();
    const stopPerish = occupier.ListenForEvent('perished', () => {
      stop();
      this.onemptied?.(this.inst);
      this.onperishfn?.(this.inst, occupier);
      this.setOccupant(undefined);
      occupier.destroy();
    });
    const stopRemove = occupier.ListenForEvent('onremove', () => {
      stop();
      this.onemptied?.(this.inst);
      this.setOccupant(undefined);
    });
    const stop = () => {
      stopPerish();
      stopRemove();
      if (this.stopListening === stop) {
        this.stopListening = undefined;
      }
    };
    this.stopListening = stop;
    return true;
  }

  /** Occupiable:OnSave: a valid occupant's save record. */
  OnSave(): OccupiableSave<OccupantRecord<Item>> {
    const occupant = this.occupantState.value;
    return occupant !== undefined && !occupant.isRemoved
      ? { occupant: occupant.GetSaveRecord() as OccupantRecord<Item> }
      : {};
  }

  /** Occupiable:OnLoad: SpawnSaveRecord of the saved occupant, which then occupies. */
  OnLoad(data: OccupiableSave<OccupantRecord<Item>>): void {
    if (data.occupant !== undefined) {
      const occupant = this.spawnSaveRecord?.(data.occupant);
      if (occupant !== undefined) {
        this.Occupy(occupant);
      }
    }
  }

  /** The occupant leaves alive; the caller gives it to the harvester. */
  Harvest(): Item | undefined {
    const item = this.occupantState.value;
    if (!item) {
      return undefined;
    }
    item.flush();
    if (item.isRemoved || this.occupantState.value !== item) {
      return undefined;
    }
    item.components.occupier?.SetOwner(undefined);
    this.stopListening?.();
    this.setOccupant(undefined);
    this.onemptied?.(this.inst);
    item.ReturnToScene?.();
    return item;
  }

  dispose(): void {
    this.stopListening?.();
    if (this.type !== undefined) {
      this.inst.removeTag(`${this.type}_occupiable`);
    }
    this.inst.removeTag('occupied');
    this.occupantState.set(undefined);
  }

  /** onoccupant: the occupied tag replaces the type's _occupiable tag. */
  private setOccupant(item: Item | undefined): void {
    this.occupantState.set(item);
    if (item) {
      this.inst.addTag('occupied');
      if (this.type !== undefined) {
        this.inst.removeTag(`${this.type}_occupiable`);
      }
    } else {
      this.inst.removeTag('occupied');
      if (this.type !== undefined) {
        this.inst.addTag(`${this.type}_occupiable`);
      }
    }
  }
}
