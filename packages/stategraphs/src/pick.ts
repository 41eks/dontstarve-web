import type { ItemEntity } from '@dontstarve-web/inventory';
import type { Combat } from '../../componets/src/combat';
import type { ItemPosition } from '../../componets/src/inventoryitem';

/** The picker inst that pickable:Pick and the prefabs' onpickedfn callbacks receive. */
export interface PickActor {
  hasTag(tag: string): boolean;
  PushEvent?(name: string, data?: unknown): void;
  readonly components: {
    sanity?: { DoDelta(delta: number): void };
    skilltreeupdater?: { IsActivated(skill: string): boolean };
    combat?: Pick<Combat, 'GetAttacked'>;
    inventory?: {
      EquipHasTag(tag: string): boolean | undefined;
      GiveItem(item: ItemEntity, source?: ItemPosition): boolean;
    };
  };
}

/** components/pickable.lua as the pick actions reach it. */
export interface PickableComponent {
  readonly canbepicked: boolean;
  readonly product?: string;
  readonly quickpick?: boolean;
  Pick(picker?: PickActor): boolean;
}
