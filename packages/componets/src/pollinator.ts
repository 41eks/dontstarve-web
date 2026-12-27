import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { Vector3 } from 'three';

/**
 * The pollinator's inst. CreateFlower and CheckFlowerDensity also read its position, TheSim, the ground under it and
 * SpawnPrefab; an inst that never calls them (the butterfly) need not have them.
 */
export interface PollinatorInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
  getPosition?(): Vector3;
  IsOnValidGround?(): boolean;
  readonly TheSim?: {
    FindEntities(
      position: Vector3,
      radius: number,
      mustTags?: readonly string[],
      cantTags?: readonly string[],
    ): unknown[];
  };
  readonly worldServices?: {
    readonly spawnPrefab?: (prefab: string, position: Vector3) => object | undefined;
  };
}

export interface PollinationFlower {
  hasTag(tag: string): boolean;
  readonly prefab?: string;
}

// Lua 42
const FLOWERDENSITY_ONEOF_TAGS = ['FX', 'NOBLOCK', 'INLIMBO', 'DECOR'];

/** components/pollinator.lua: flowers visited so far and the flower currently being approached. */
export class Pollinator<Flower extends PollinationFlower = PollinationFlower> {
  flowers: Flower[] = [];
  readonly distance = 5;
  readonly maxdensity = 4;
  collectcount = 5;
  target: Flower | undefined;
  private readonly inst: PollinatorInst;

  constructor(inst: PollinatorInst) {
    this.inst = inst;
    inst.addTag('pollinator');
  }

  Pollinate(flower: Flower): void {
    if (this.CanPollinate(flower)) {
      this.flowers.push(flower);
      this.target = undefined;
    }
  }

  CanPollinate(flower: Flower | undefined): boolean {
    return flower !== undefined && flower.hasTag('flower') && !this.flowers.includes(flower);
  }

  HasCollectedEnough(): boolean {
    return this.flowers.length > this.collectcount;
  }

  /** Lua 32-40. */
  CreateFlower(): void {
    // Lua 33
    if (this.HasCollectedEnough() && this.inst.IsOnValidGround!()) {
      // Lua 34: GetRandomItem(self.flowers)
      const parentFlower = this.flowers[Math.floor(Math.random() * this.flowers.length)]!;
      // Lua 35-37: SpawnPrefab(parentFlower.prefab) at the pollinator's position.
      const flower = this.inst.worldServices?.spawnPrefab?.(parentFlower.prefab!, this.inst.getPosition!()) as
        | { planted?: boolean }
        | undefined;
      if (flower === undefined) {
        throw new Error(`Unable to spawn ${parentFlower.prefab}`);
      }
      flower.planted = true;
      // Lua 38
      this.flowers = [];
    }
  }

  /** Lua 43-47. FindEntities' sixth argument is its cant tags, so FLOWERDENSITY_ONEOF_TAGS are left out. */
  CheckFlowerDensity(): boolean {
    // Lua 44-45
    const nearbyentities = this.inst.TheSim!.FindEntities(
      this.inst.getPosition!(),
      dstUnitsToWorld(this.distance),
      undefined,
      FLOWERDENSITY_ONEOF_TAGS,
    );
    // Lua 46
    return nearbyentities.length < this.maxdensity;
  }

  dispose(): void {
    this.inst.removeTag('pollinator');
  }
}
