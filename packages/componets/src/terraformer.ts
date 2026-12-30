import type { Vector3 } from 'three';
import { TheWorld } from '../../prefab/src/TheWorld';

interface TerraformerInst {
  PushEvent(name: string, data?: unknown): void;
}

/** components/terraformer.lua for the non-plow tools ported here. */
export class Terraformer {
  private readonly inst: TerraformerInst;
  constructor(inst: TerraformerInst) {
    this.inst = inst;
  }

  /** Terraform: the tile at the point becomes the ground underneath, then onterraform reaches the tool and the doer. */
  Terraform(pt: Vector3, doer?: { PushEvent?(name: string, data?: unknown): void }): boolean {
    if (!TheWorld.Map.CanTerraformAtPoint(pt.x, pt.y, pt.z)) {
      return false;
    }
    TheWorld.Map.dig(pt);
    this.inst.PushEvent('onterraform');
    doer?.PushEvent?.('onterraform');
    return true;
  }
}
