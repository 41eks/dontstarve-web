import type { Vector3 } from 'three';
import { createSignal, type Signal } from './signal';

export type EquipmentSlot = 'HANDS' | 'HEAD' | 'BODY';

/** Structural identity only; signals has no dependency on inventory or prefabs. */
export interface EquipmentEntity {
  readonly id: string;
  readonly prefab: string;
  readonly isRemoved: boolean;
}

/** Stable for one equip lifetime; fuel and uses belong to the item entity. */
export interface Equipment<S extends EquipmentSlot = EquipmentSlot> {
  readonly itemId: string;
  readonly EQUIPSLOTS: S;
  readonly skinId?: string;
  readonly entity?: EquipmentEntity;
}

export type HandEquipment = Equipment<'HANDS'>;
export type HeadEquipment = Equipment<'HEAD'>;
export type BodyEquipment = Equipment<'BODY'>;

/** owner.components.sanity as equipment reads it; the mode is the wearer's, not the item's. */
export interface EquipmentSanity {
  IsInsanityMode(): boolean;
  GetPercent(): number;
  /** sanity.lua DoDelta: the ruins hat's forcefield drains sanity for the damage it absorbs. */
  DoDelta?(amount: number, overtime?: boolean): unknown;
}

/** The equipping actor's event sink (inventoryitem.owner:PushEvent); released on unequip. */
export interface EquipmentOwner {
  ListenForEvent?(name: string, listener: (inst: unknown, data: unknown) => void): () => void;
  PushEvent(name: string, data?: unknown): void;
  /** owner.sg: HasStateTag(tag), GoToState(name) and currentstate.name. */
  readonly sg?: {
    hasStateTag(tag: string): boolean;
    goToState(name: string, data?: unknown): void;
    readonly stateName?: string;
  };
  /** owner.Transform:GetWorldPosition(), as the ground-plane foot point. */
  getPosition?(): Vector3;
  /** owner.SoundEmitter */
  readonly SoundEmitter?: { PlaySound(path: string): unknown };
  /** owner.DynamicShadow */
  readonly DynamicShadow?: { SetSize(width: number, height: number): void };
  /** owner.components: the stats equipment reads and changes. */
  readonly components?: {
    readonly health?: { IsHurt(): boolean; DoDelta(amount: number, overtime?: boolean, cause?: string): number };
    readonly hunger?: { readonly current: number; DoDelta(delta: number): void };
    /** oldager (Wanda): amulet.lua healowner skips an owner that has one. No ported owner has it yet. */
    readonly oldager?: unknown;
    readonly sanity?: EquipmentSanity;
    /** inventory:GetEquippedItem(eslot): the worn inst, with the components equipment callbacks reach. */
    readonly inventory?: { GetEquippedItem(kind: 'hand' | 'body' | 'head'): EquippedItem | null };
  };
  /**
   * The owner as one inst's equip callbacks see it. Its `AnimState` is that inst's own slot over the owner's sprite;
   * equippable:Equip opens the view and equippable:Unequip closes it after onunequip.
   */
  OpenEquipmentView?(inst: object): EquipmentOwnerView;
}

export interface EquipmentOwnerView extends EquipmentOwner {
  /** Keeps the inst's slot drawn after the view closes, until the returned function runs. */
  Retain(): () => void;
  close(): void;
}

/** An equipped inst as another equipment callback sees it through the owner's inventory. */
export interface EquippedItem {
  readonly prefab?: string;
  readonly components: {
    readonly armor?: { SetAbsorption(absorbPercent: number): void };
    readonly useableitem?: { StopUsingItem(): void };
  };
}

/**
 * Creates an independent, initially empty equipment existence state.
 * Inventory publishes identity after committing a slot change; it is observed,
 * not a removal request. A depleted prefab removes its own entity through its
 * injected owner. Burning and fuel are separate state.
 */
export function createEquipmentExistenceState<S extends EquipmentSlot>(slot: S): Signal<Equipment<S> | null> {
  const state = createSignal<Equipment<S> | null>(null);
  // Validates writes; reads go to the inner signal.
  return {
    get: () => state.get(),
    get value() {
      return state.value;
    },
    set(value) {
      if (value !== null && value?.EQUIPSLOTS !== slot) {
        throw new TypeError(`Equipment must declare EQUIPSLOTS = "${slot}"`);
      }
      state.set(value);
    },
  };
}
