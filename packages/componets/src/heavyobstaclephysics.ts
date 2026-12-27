import { WORLD_SCALE } from '../../prefab/src/tile';
import { COLLISION, type PhysicsState } from './physicsState';

type PhysicsStateName = 'ITEM' | 'OBSTACLE' | 'FALLING';

interface Task {
  Cancel(): void;
}

interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A character TheSim:FindEntities returns to OnUpdateObstacleSize. */
interface HeavyObstacleCharacter {
  IsVisible(): boolean;
  readonly position: { distanceTo(point: Point): number };
  /** v.Physics:GetRadius(), in world units; undefined without Physics. */
  getPhysicsRadius<T extends number | undefined>(fallback: T): number | T;
}

/** The inst heavyobstaclephysics.lua drives: its Physics, its tasks and the characters around it. */
export interface HeavyObstacleInst {
  readonly physics: Pick<
    PhysicsState,
    'SetCapsule' | 'SetMass' | 'SetDamping' | 'SetCollisionGroup' | 'SetCollisionMask' | 'CollidesWith' | 'Teleport'
  >;
  readonly position: Point;
  isValid(): boolean;
  ListenForEvent(event: 'onputininventory' | 'ondropped', fn: () => void): () => void;
  DoTaskInTime(time: number, fn: () => void): Task;
  DoPeriodicTask(time: number, fn: () => void): Task;
  /** TheSim:FindEntities(x, y, z, radius, musttags, canttags), radius in world units. */
  readonly TheSim: {
    FindEntities(
      position: Point,
      radius: number,
      mustTags: readonly string[],
      cantTags: readonly string[],
    ): readonly HeavyObstacleCharacter[];
  };
}

const CHARACTER_MUST_TAGS = ['character', 'locomotor'];
const CHARACTER_CANT_TAGS = ['INLIMBO', 'NOCLICK', 'flying', 'ghost'];

/**
 * heavyobstaclephysics.lua: a heavy obstacle that is an item while held and an obstacle again half a second after it
 * is dropped. AddFallingStates / AddPushingStates, the state-change callbacks, OnEntityWake's floating fix and the
 * deprecated_floating_exploit save belong to sources that are not ported.
 */
export class HeavyObstaclePhysics {
  private readonly inst: HeavyObstacleInst;
  maxradius?: number;
  currentradius?: number;
  issmall?: boolean;
  private physicsstate?: PhysicsStateName;
  private ischaracterpassthrough?: boolean;
  private task?: Task;
  private readonly listeners: (() => void)[] = [];

  constructor(inst: HeavyObstacleInst) {
    this.inst = inst;
  }

  /** SetCurrentRadius */
  private SetCurrentRadius(radius: number): void {
    if (this.currentradius !== radius) {
      this.currentradius = radius;
      this.inst.physics.SetCapsule(radius, 2);
    }
  }

  /** CancelObstacleTask */
  private CancelObstacleTask(): void {
    if (this.task) {
      this.task.Cancel();
      this.task = undefined;
      this.ischaracterpassthrough = undefined;
    }
  }

  /** ChangeToItem, on onputininventory. */
  private readonly ChangeToItem = (): void => {
    this.CancelObstacleTask();
    if (this.physicsstate !== 'ITEM') {
      const physics = this.inst.physics;
      if (this.physicsstate !== 'FALLING') {
        this.SetCurrentRadius(this.maxradius!);
        physics.SetMass(1);
        physics.SetDamping(0);
        physics.SetCollisionGroup(COLLISION.ITEMS);
      }
      physics.SetCollisionMask(COLLISION.WORLD, COLLISION.OBSTACLES, COLLISION.SMALLOBSTACLES);
      this.physicsstate = 'ITEM';
    }
  };

  /** OnUpdateObstacleSize: the obstacle grows back to its radius as the characters inside it walk out. */
  private OnUpdateObstacleSize(): void {
    const inst = this.inst;
    let mindist = Infinity;
    for (const v of inst.TheSim.FindEntities(
      inst.position,
      2 * WORLD_SCALE,
      CHARACTER_MUST_TAGS,
      CHARACTER_CANT_TAGS,
    )) {
      if (v.IsVisible()) {
        let d = v.position.distanceTo(inst.position);
        const radius = v.getPhysicsRadius(undefined);
        d = d > 0 ? (radius !== undefined ? d - radius : d) / WORLD_SCALE : 0;
        if (d < mindist) {
          if (d <= 0) {
            mindist = 0;
            break;
          }
          mindist = d;
        }
      }
    }
    const radius = Math.min(Math.max(mindist, 0), this.maxradius!);
    if (radius > 0) {
      this.SetCurrentRadius(radius);
      if (this.ischaracterpassthrough) {
        this.ischaracterpassthrough = undefined;
        inst.physics.CollidesWith(COLLISION.CHARACTERS);
      }
      if (radius >= this.maxradius!) {
        this.CancelObstacleTask();
      }
    }
  }

  /** OnChangeToObstacle */
  private OnChangeToObstacle(): void {
    const physics = this.inst.physics;
    physics.SetMass(0);
    if (this.issmall) {
      physics.SetCollisionGroup(COLLISION.SMALLOBSTACLES);
      physics.SetCollisionMask(COLLISION.ITEMS);
    } else {
      physics.SetCollisionGroup(COLLISION.OBSTACLES);
      physics.SetCollisionMask(COLLISION.ITEMS, COLLISION.GIANTS);
    }
    this.physicsstate = 'OBSTACLE';
    if (!this.inst.isValid()) {
      return;
    }
    this.ischaracterpassthrough = true;
    this.task = this.inst.DoPeriodicTask(0.5, () => this.OnUpdateObstacleSize());
    this.OnUpdateObstacleSize();
    physics.Teleport();
  }

  /** ChangeToObstacle, on ondropped. */
  private readonly ChangeToObstacle = (): void => {
    this.CancelObstacleTask();
    if (this.physicsstate !== 'OBSTACLE') {
      this.task = this.inst.DoTaskInTime(0.5, () => this.OnChangeToObstacle());
    }
  };

  SetRadius(radius: number): void {
    this.maxradius = radius;
    this.currentradius = radius;
    this.physicsstate = 'OBSTACLE';
    this.listeners.push(
      this.inst.ListenForEvent('onputininventory', this.ChangeToItem),
      this.inst.ListenForEvent('ondropped', this.ChangeToObstacle),
    );
  }

  MakeSmallObstacle(): void {
    this.issmall = true;
  }

  GetPhysicsState(): PhysicsStateName | undefined {
    return this.physicsstate;
  }
  IsItem(): boolean {
    return this.physicsstate === 'ITEM';
  }
  IsObstacle(): boolean {
    return this.physicsstate === 'OBSTACLE';
  }
  IsFalling(): boolean {
    return this.physicsstate === 'FALLING';
  }

  /** ForceDropPhysics */
  ForceDropPhysics(): void {
    this.ChangeToItem();
    this.ChangeToObstacle();
  }

  /** OnRemoveFromEntity */
  dispose(): void {
    this.CancelObstacleTask();
    this.listeners.splice(0).forEach(stop => stop());
  }
}
