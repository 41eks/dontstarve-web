import { WORLD_SCALE } from '../../prefab/src/tile';
import { PushAwayItemsOnBoatPlace, type BoatPlaceInst } from './componentutil';
import type { BOAT_CONFIG } from '../../prefab/src/generated/boat.schema';

/** What hull.lua reads from the boat and from the entities it attaches. */
export interface HullInst extends BoatPlaceInst {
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

/** The boat lip's AnimState, playing clips of the lip's clip table. */
export interface HullLip extends HullAttachment {
  readonly AnimState: {
    PlayAnimation(clip: keyof typeof BOAT_CONFIG.lip.clips, loop?: boolean): void;
    PushAnimation(clip: keyof typeof BOAT_CONFIG.lip.clips, loop?: boolean): void;
  };
}

/** The plank as do_plank_deploy and the plank's reskin reach it. */
export interface HullPlank extends HullAttachment {
  /** inst.skinname; TheSim:ReskinEntity writes it. The skin_id ownership token is not kept, as for any entity. */
  skinId?: string;
  Hide(): void;
  Show(): void;
  DoTaskInTime(time: number, fn: () => void): unknown;
  /** AnimState:PlayAnimation, on the plank's AnimState and the clock its stategraph reads. */
  playAnimation(clip: keyof typeof BOAT_CONFIG.plank.clips): void;
}

/** hull.lua OnSave: the plank's skin, when it has one. Its plank_skin_name (the skin_id) is not kept. */
export interface HullSaveData {
  plank_skinname?: string;
}

/** components/hull.lua: the boat's radius, its lip and plank, and the entities attached to it. */
export class Hull {
  private readonly inst: HullInst;
  radius?: number;
  boat_lip?: HullLip;
  plank?: HullPlank;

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
  SetBoatLip(obj: HullLip, scale?: number): void {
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

  /** OnDeployed: the boat kit placed the boat. */
  OnDeployed(): void {
    if (this.inst.components.walkableplatform) {
      PushAwayItemsOnBoatPlace(this.inst);
    }
    if (this.boat_lip) {
      this.boat_lip.AnimState.PlayAnimation('place_lip');
      this.boat_lip.AnimState.PushAnimation('lip', true);
    }
    const plank = this.plank;
    if (plank) {
      plank.Hide();
      // do_plank_deploy.
      plank.DoTaskInTime(1.25, () => {
        plank.Show();
        plank.playAnimation('plank_place');
      });
    }
  }

  OnSave(): HullSaveData {
    // An unskinned plank leaves it nil, which GetPersistData drops with the empty table.
    return this.plank?.skinId !== undefined ? { plank_skinname: this.plank.skinId } : {};
  }

  /** TheSim:ReskinEntity(self.plank.GUID, nil, data.plank_skinname, data.plank_skin_name). */
  LoadPostPass(_newents: unknown, data: HullSaveData): void {
    if (data.plank_skinname !== undefined && this.plank) {
      this.plank.skinId = data.plank_skinname;
    }
  }
}
