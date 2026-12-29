import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { LocoMotor, LocoMotorPoint, LocoMotorTarget } from '../../componets/src/locomotor';
import type { KnownLocations } from '../../componets/src/knownlocations';
import type { Pollinator } from '../../componets/src/pollinator';

export type Vec3 = LocoMotorPoint;

/** An entity as the brains see it: tags, a position and a component bag. */
export interface BrainEntity extends LocoMotorTarget {
  readonly prefab: string;
  readonly components: BrainComponents;
  /** EntityScript:Remove, which ACTIONS.PLANTWEED calls on the soil. */
  remove?(): unknown;
  /** ACTIONS.GOHOME tells a home that keeps nobody that its doer went into it. */
  PushEvent?(name: string, data?: unknown): void;
}

/** Component surface read by the ported brains and behaviours. */
export interface BrainComponents {
  pickable?: { readonly canbepicked: boolean };
  bait?: import('../../componets/src/bait').Bait;
  /** edible.lua and eater.lua, which ACTIONS.EAT and the rabbit brain's EatFoodAction read. */
  edible?: import('../../componets/src/edible').Edible;
  eater?: Pick<import('../../componets/src/eater').Eater, 'CanEat' | 'Eat'>;
  /** inventoryitem.owner: IsHeld() is owner ~= nil, which EatFoodAction's validfn tests on its food. */
  inventoryitem?: { readonly owner?: unknown };
  locomotor?: LocoMotor;
  pollinator?: Pollinator<BrainEntity>;
  knownlocations?: KnownLocations;
  health?: { takingfiredamage?: boolean; GetLunarBurnFlags?(): number; IsDead?(): boolean };
  hauntable?: { panic?: boolean };
  /** combat.lua DropTarget, and TryRetarget for ACTIONS.INVESTIGATE. */
  combat?: { DropTarget(): void; TryRetarget(): void };
  skilltreeupdater?: { IsActivated(skill: string): boolean };
  /** spawner.lua and childspawner.lua, which ACTIONS.GOHOME and the brains' FindHome call on a home. */
  spawner?: { GoHome(child: BrainInst): boolean };
  childspawner?: { GoHome(child: BrainInst): boolean; TakeOwnership(child: BrainInst): void };
  /** The farm plant's, which FindFarmPlant reads and ACTIONS.INTERACT_WITH calls. */
  farmplantstress?: {
    readonly stressors: Readonly<Record<string, boolean>>;
    SetStressed(name: string, stressed: boolean, doer?: unknown): void;
  };
  farmplanttendable?: { TendTo(doer?: unknown): boolean | undefined; SetTendable(tendable: boolean): void };
  growable?: { GetCurrentStageData(): { readonly tendable?: boolean } | undefined };
}

/** simutil.lua queries (TheSim:FindEntities, TheWorld.Map) used by the ported brains. */
export interface BrainWorld {
  readonly isDay: boolean;
  /** simutil.lua FindEntity: nearest visible entity other than `from` that passes the filters. */
  findEntity(
    from: BrainEntity,
    radius: number,
    fn?: (guy: BrainEntity, from: BrainEntity) => boolean,
    mustTags?: readonly string[],
    cantTags?: readonly string[],
    oneOfTags?: readonly string[],
  ): BrainEntity | undefined;
  /** simutil.lua GetClosestInstWithTag. */
  getClosestInstWithTag(tags: readonly string[], from: BrainEntity, radius: number): BrainEntity | undefined;
  /** Map:IsAboveGroundAtPoint(x, y, z, allow_water): land, and the ocean too when water is allowed. */
  isAboveGroundAtPoint(x: number, y: number, z: number, allow_water?: boolean): boolean;
  /** SpawnPrefab with its position, and weed_defs.lua's weighted_seed_table, for ACTIONS.PLANTWEED. */
  SpawnPrefab?(prefab: string, position: Vec3): PrefabInstance | undefined;
  readonly weighted_seed_table?: Readonly<Record<string, number>>;
}

/** The entity script a brain drives. */
export interface BrainInst extends BrainEntity {
  readonly world: BrainWorld;
  /** GetTime(): simulation seconds. */
  getTime(): number;
  /** math.random() */
  random(): number;
  GetAngleToPoint(x: number, y: number, z: number): number;
  IsNear(other: BrainEntity, distance: number): boolean;
  ListenForEvent(name: string, fn: (inst: unknown, data: unknown) => void): void;
  RemoveEventCallback(name: string, fn: (data?: unknown) => void): void;
  PushEvent(name: string, data?: unknown): void;
  /** EntityScript:Remove. */
  remove(): unknown;
  /** AvoidElectricFence: set by electric fields, read by BrainCommon. */
  panic_electric_field?: unknown;
  _has_electric_fence_panic_trigger?: boolean;
  /** FindFarmPlant: the farm plant it is heading to. */
  planttarget?: BrainEntity;
  brain?: { ForceUpdate(): void };
  /** inst.force_onwenthome_message: ACTIONS.GOHOME pushes onwenthome on the doer first. */
  readonly force_onwenthome_message?: boolean;
}
