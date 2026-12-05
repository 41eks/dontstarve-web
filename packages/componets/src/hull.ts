import { WORLD_SCALE } from '../../prefab/src/tile';

/** What hull.lua reads from the boat and from the entities it attaches. */
export interface HullInst {
  ListenForEvent(event: 'onremove', fn: () => void): void;
  DoTaskInTime(time: number, fn: () => void): unknown;
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  /** entity:SetParent(boat.entity): the child keeps its local offset and follows the boat. */
  AddChild(obj: HullAttachment): void;
}

export interface HullAttachment {
  readonly isRemoved: boolean;
  remove(): void;
  setPosition(x: number, y: number, z: number): void;
  addTag(tag: string): void;
  entityParent?: object;
  /** AnimState:SetScale. */
  setScale(x: number, y?: number, z?: number): void;
}

/** hull.lua OnSave: the plank's skin, when it has one. */
export interface HullSaveData {
  plank_skinname?: string;
  plank_skin_name?: string;
}

/**
 * components/hull.lua: the boat's radius, its lip and plank, and the entities attached to it. OnDeployed (the boat
 * kit's deploy, which plays place_lip and plank_place) is not ported: no boat item deploys a boat.
 */
export class Hull {
  private readonly inst: HullInst;
  radius?: number;
  boat_lip?: HullAttachment;
  plank?: HullAttachment & { readonly skinname?: string; readonly skin_id?: string };

  constructor(inst: HullInst) {
    this.inst = inst;
  }

  FinishRemovingEntity(entity: HullAttachment): void {
    if (!entity.isRemoved) {
      entity.remove();
    }
  }

  /** Offsets are in the source's units. */
  AttachEntityToBoat(obj: HullAttachment, offset_x: number, offset_z: number, parent_to_boat?: boolean): void {
    this.inst.ListenForEvent('onremove', () => this.FinishRemovingEntity(obj));
    if (parent_to_boat) {
      obj.entityParent = this.inst;
      this.inst.AddChild(obj);
      obj.setPosition(offset_x * WORLD_SCALE, 0, offset_z * WORLD_SCALE);
    } else {
      this.inst.DoTaskInTime(0, () => {
        const { x, y, z } = this.inst.position;
        obj.setPosition(x + offset_x * WORLD_SCALE, y, z + offset_z * WORLD_SCALE);
      });
    }
  }

  SetPlank(obj: NonNullable<Hull['plank']>): void {
    this.plank = obj;
  }

  /**
   * The source makes the lip a platform follower placed on the boat a frame later (AttachEntityToBoat without
   * parenting), so it moves with the boat. No boat moves here, so the lip is parented at the boat's origin, where the
   * follower stays.
   */
  SetBoatLip(obj: HullAttachment, scale?: number): void {
    this.boat_lip = obj;
    this.AttachEntityToBoat(obj, 0, 0, true);
    obj.addTag('ignoremouseover');
    if (scale !== undefined) {
      obj.setScale(scale, scale, scale);
    }
  }

  SetRadius(radius: number): void {
    this.radius = radius;
  }

  GetRadius(): number | undefined {
    return this.radius;
  }

  OnSave(): HullSaveData {
    // An unskinned plank leaves both nil, which GetPersistData drops with the empty table.
    return this.plank?.skinname !== undefined
      ? { plank_skinname: this.plank.skinname, plank_skin_name: this.plank.skin_id }
      : {};
  }

  /** TheSim:ReskinEntity of the plank: no plank skin is ported, so a save that names one is rejected on import. */
  LoadPostPass(_newents: unknown, data: HullSaveData): void {
    if (data.plank_skinname !== undefined && this.plank) {
      throw new Error(`Unsupported walkingplank skin ${data.plank_skinname}`);
    }
  }
}
