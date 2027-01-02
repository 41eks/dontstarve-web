import { TheSim } from './TheSim';
import wholeSkins from './wholeSkins.json' with { type: 'json' };
import { MiniMapState } from '../../map/src/minimapState';
import { watchMiniMapEntity } from '../../map/src/minimapEntities';
import type * as CANNON from 'cannon-es';
import { type Object3D, Vector3, type Vector3Like } from 'three';
import {
  createMemo,
  createRenderEffect,
  createSignal,
  readonlySignal,
  untrack,
  GetTime,
  peekWorldContent,
  WorldContentKey,
  scheduler,
  type Memo,
  type ReadonlySignal,
  type Signal,
  type TileStateQuery,
} from '@dontstarve-web/signals';
import {
  LightState,
  PrefabDisplay,
  SpriteResources,
  SpriteState,
  type ArchiveSpriteCommands,
  type FacingMode,
  type PrefabDisplayGroup,
  type ArchiveSpriteSource,
  type PrefabDisplayArt,
  type PrefabStatus,
  type SpriteSourceJson,
} from '@dontstarve-web/display';
import type { PlatformEntity } from './walkablePlatformMap';
import { bindPhysics, type PhysicsBinding } from '../../componets/src/physicsBinding';
import { PhysicsState } from '../../componets/src/physicsState';
import type { TileTracker } from '../../componets/src/tileManager';
import { BrainManager, type Brain } from '../../brains/src/brain';
import type { BehaviourContext } from '../../behaviours/src/behaviourtree';
import type { StateGraphInstance } from '../../stategraphs/src/stategraph';
import type { BufferedAction } from '../../stategraphs/src/bufferedaction';
import type { ComponentActionEntity } from '../../stategraphs/src/componentactions';
import type { EntityPersistData, EntityPersistRecord, EntitySaveRecord, HeldEntityRecord } from './saveRecord';
import type { EventData, EventDataArgs } from '../../componets/src/entityEvents';
import type { DerivedTags } from '../../componets/src/derivedTags';
import { newItemEntityId } from '../../inventory/src/entityId';
import { registerActionEntity } from './actionEntity';
import { watchTileActivity } from './tileActivity';
import { TILE_SIZE, WORLD_SCALE } from './tile';
import { GetTileInfo, type TileInfo } from './groundTiles';
import { isLandTile } from './groundTileQuads';
import { DynamicShadow } from './dynamicShadow';
import { Transform, type ReadonlyVector3 } from './transform';
import { EntityGrid } from './entityGrid';
import {
  RegisterDeployExtraSpacing,
  RegisterDeploySmartRadius,
  RegisterGroundTargetBlocker,
  type MapEntities,
} from './mapEntities';
import type { PrefabWorldContext } from './worldContext';
import { SoundEmitter } from './soundEmitter';
import { Follower } from './follower';
import { InstanceAnimState } from './instanceAnimState';
import { PrefabDependencies } from './prefabDependencies';
import {
  NewUpdatingEnts,
  StopUpdatingComponents,
  UpdatingEnts,
  NewWallUpdatingEnts,
  WallUpdatingEnts,
  type UpdatingComponent,
  type WallUpdatingComponent,
} from './update';
import { TheWorld } from './TheWorld';

/** How far a body resting on the ground may leave it, in world units, and its entity still stand at y 0. */
const GROUND_CONTACT_HEIGHT = 0.1;

export type ActionComponents = ComponentActionEntity['components'];
/** An entity the player can act on: what action selection reads of it, whichever prefab it is. */
export type ActionEntity = PrefabInstance<ArchiveSpriteCommands, ActionComponents>;

/** Components owned by a world prefab, beyond the capabilities used to select actions. */
export interface PrefabComponents extends ActionComponents {
  deployhelper?: import('../../componets/src/deployhelper').DeployHelper;
  circuitnode?: import('../../componets/src/circuitnode').CircuitNode;
  powerload?: import('../../componets/src/powerload').PowerLoad;
  hunger?: import('../../componets/src/hunger').Hunger;
  /** debuffable.lua, which EntityScript:AddDebuff adds to any inst that lacks it. */
  debuffable?: import('./debuffs').EntityDebuffable;
  /** debuff.lua, on a buff entity a debuffable holds. */
  debuff?: import('../../componets/src/debuff').DebuffComponent;
  sanity?: import('../../componets/src/sanity').Sanity;
  moisture?: import('../../componets/src/moisture').Moisture;
  /** sleepingbaguser.lua, on whoever can sleep in a sleepingbag. */
  sleepingbaguser?: import('../../componets/src/sleepingbaguser').SleepingBagUser;
  raindome?: import('../../componets/src/raindome').RainDome;
  /** raindomewatcher.lua, which the active player has. */
  /** temperature.lua: a player's body temperature, or the thermal stone's. */
  temperature?: import('../../componets/src/temperature').Temperature;
  raindomewatcher?: import('../../componets/src/raindomewatcher').RainDomeWatcher;
  /** rainimmunity.lua, which a rain dome adds to any entity under it. */
  rainimmunity?: import('../../componets/src/rainimmunity').RainImmunity;
  areaaware?: import('../../componets/src/areaaware').AreaAware;
  /** The player's store, or a creature's or structure's Lua inventory component. */
  inventory?: import('@dontstarve-web/inventory').InventoryStore | import('../../componets/src/inventory').Inventory;
  playercontroller?: import('../../stategraphs/src/playercontroller').PlayerController;
  /** finiteuses.lua: a structure's, or an item's (whose uses are part of its stack record). */
  finiteuses?:
    | import('../../componets/src/finiteuses').FiniteUses
    | import('../../inventory/src/entity').FiniteUsesComponent;
  efficientuser?: import('../../componets/src/efficientuser').EfficientUser;
  /** locomotor.lua on a creature. Its speeds are in world units per second. */
  locomotor?: import('../../componets/src/locomotor').LocoMotor;
  knownlocations?: import('../../componets/src/knownlocations').KnownLocations;
  lootdropper?: import('../../componets/src/lootdropper').LootDropper;
  perishable?: import('../../componets/src/perishable').Perishable;
  preserver?: import('../../componets/src/preserver').Preserver;
  explosiveresist?: import('../../componets/src/explosiveresist').ExplosiveResist;
  /** age.lua, which every player has. */
  age?: import('../../componets/src/age').Age;
  /** grogginess.lua, which players have. */
  grogginess?: import('../../componets/src/grogginess').Grogginess;
  /** wisecracker.lua, which players have. */
  wisecracker?: import('../../componets/src/wisecracker').Wisecracker;
  electricattacks?: import('../../componets/src/electricattacks').ElectricAttacks;
  moistureimmunity?: import('../../componets/src/moistureimmunity').MoistureImmunity;
  growable?: import('../../componets/src/growable').Growable;
  pickable?: import('./components/pickable').Pickable;
  timer?: import('../../componets/src/timer').Timer;
  /** Its other members are typed by the prefab that owns it, which knows what it tracks. */
  entitytracker?: Pick<import('../../componets/src/entitytracker').EntityTracker<PrefabInstance>, 'TrackEntity'>;
  spawnfader?: import('../../componets/src/spawnfader').SpawnFader;
  shelf?: import('../../componets/src/shelf').Shelf<import('@dontstarve-web/inventory').ItemEntity, PrefabInstance>;
  sleeper?: import('../../componets/src/sleeper').Sleeper;
  /** freezable.lua, which TheSim queries such as mandrake doareasleep check on any entity they find. */
  freezable?: import('../../componets/src/freezable').Freezable;
  colouradder?: import('../../componets/src/colouradder').ColourAdder;
  colouraddersync?: import('../../componets/src/colouraddersync').ColourAdderSync;
  highlightchild?: import('../../componets/src/highlightchild').HighlightChild;
  updatelooper?: import('../../componets/src/updatelooper').UpdateLooper;
  planarentity?: import('../../componets/src/planarentity').PlanarEntity;
  planardamage?: import('../../componets/src/planardamage').PlanarDamage;
  phonograph?: import('./phonograph').PhonographController;
  sanityaura?: import('../../componets/src/sanityaura').SanityAura;
  inspectable?: import('../../componets/src/inspectable').Inspectable;
  talker?: import('../../componets/src/talker').Talker;
  playerprox?: import('../../componets/src/playerprox').PlayerProx;
  skilltreeupdater?: { IsActivated(skill: string): boolean };
  leader?: import('../../componets/src/leader').Leader;
  pointofinterest?: import('../../componets/src/statueglommerSignatures').PointOfInterest;
  objectspawner?: import('../../componets/src/objectspawner').ObjectSpawner<object, PrefabInstance>;
  heavyobstaclephysics?: import('../../componets/src/heavyobstaclephysics').HeavyObstaclePhysics;
  /** waterphysics.lua: the restitution a boat bounces off a water obstacle with. */
  waterphysics?: import('../../componets/src/waterphysics').WaterPhysics;
  moonaltarlinktarget?: import('../../componets/src/moonaltarlinktarget').MoonAltarLinkTarget;
  submersible?: import('../../componets/src/submersible').Submersible;
  symbolswapdata?: import('../../componets/src/symbolswapdata').SymbolSwapData;
  lunarhailbuildup?: import('../../componets/src/lunarhailbuildup').LunarHailBuildup;
  /** acidinfusible.lua: the acid smoke and infusion of a cave creature in acid rain. */
  acidinfusible?: import('../../componets/src/acidinfusible').AcidInfusible;
  roseinspectable?: import('../../componets/src/pandoraschestSignatures').RoseInspectable;
  floater?: import('../../componets/src/floater').Floater;
  furnituredecor?: import('../../componets/src/ruinsrelicSignatures').FurnitureDecor;
  furnituredecortaker?: import('../../componets/src/furnituredecortaker').FurnitureDecorTaker;
  inventoryitemmoisture?: import('../../componets/src/ruinsrelicSignatures').InventoryItemMoisture;
  /** firefx.lua on a fire fx entity (fire, campfirefire), which its owner's burnable or fueled drives. */
  firefx?: import('../../componets/src/firefx').FireFX;
  /** armor.lua, whose condition staff.lua destroystructure reads from an armor item. */
  armor?: import('../../componets/src/armor').Armor;
  /**
   * Fields that prefab functions read and write on an entity of any type. They are picked from the classes, whose inst type
   * parameter is the owning prefab's; the members that actions use are those of ActionComponents.
   */
  fueled?: ActionComponents['fueled'] &
    Pick<
      import('../../componets/src/fueled').Fueled,
      'rate' | 'sections' | 'bonusmult' | 'currentfuel' | 'maxfuel' | 'consuming' | 'fueltype' | 'accepting'
    >;
  inventoryitem?: ActionComponents['inventoryitem'] &
    Pick<
      import('../../componets/src/inventoryitem').InventoryItem<
        import('@dontstarve-web/inventory').ItemEntity,
        import('../../componets/src/inventoryitem').ItemHolder
      >,
      | 'owner'
      | 'SetLanded'
      | 'canbepickedup'
      | 'canbepickedupalive'
      | 'nobounce'
      | 'cangoincontainer'
      | 'pushlandedevents'
      | 'AddMoisture'
    >;
  equippable?: ActionComponents['equippable'] &
    Pick<
      import('../../componets/src/equippable').Equippable,
      'equipslot' | 'walkspeedmult' | 'dapperness' | 'is_magic_dapperness' | 'insulated' | 'isequipped'
    >;
  crop?: ActionComponents['crop'] &
    Pick<import('../../componets/src/crop').Crop, 'product_prefab' | 'growthpercent' | 'matured'>;
  grower?: ActionComponents['grower'] &
    Pick<import('../../componets/src/grower').Grower, 'level' | 'growrate' | 'cycles_left' | 'max_cycles_left'>;
  occupiable?: ActionComponents['occupiable'] &
    Pick<
      import('../../componets/src/occupiable').Occupiable<import('@dontstarve-web/inventory').ItemEntity>,
      'occupanttype'
    >;
  wateryprotection?: ActionComponents['wateryprotection'] &
    Pick<import('../../componets/src/wateryprotection').WateryProtection, 'addwetness' | 'protection_dist'>;
  /** homeseeker.lua, follower.lua, childspawner.lua and spawner.lua. Their callbacks take the children of one prefab, so they are left out. */
  homeseeker?: Pick<
    import('../../componets/src/homeseeker').HomeSeeker<PrefabInstance>,
    'home' | 'SetHome' | 'HasHome' | 'GetHomePos'
  >;
  follower?: Pick<
    import('../../componets/src/follower').Follower<PrefabInstance>,
    | 'leader'
    | 'GetLeader'
    | 'IsNearLeader'
    | 'keepleaderonattacked'
    | 'SetLeader'
    | 'StopFollowing'
    | 'canaccepttarget'
    | 'keepdeadleader'
  >;
  childspawner?: { GoHome(child: never): boolean; TakeOwnership(child: never): void } & Pick<
    import('../../componets/src/childspawner').ChildSpawner<
      PrefabInstance,
      import('../../componets/src/childspawner').ChildSpawnerChild<PrefabInstance>
    >,
    | 'childreninside'
    | 'maxchildren'
    | 'childname'
    | 'rarechild'
    | 'childrenoutside'
    | 'numchildrenoutside'
    | 'emergencychildname'
    | 'emergencychildrenperplayer'
    | 'emergencychildreninside'
    | 'canemergencyspawn'
    | 'spawnoffscreen'
    | 'allowboats'
    | 'spawning'
    | 'regening'
    | 'IsFull'
    | 'CanSpawn'
    | 'SetMaxChildren'
    | 'SetSpawnPeriod'
    | 'SetRegenPeriod'
    | 'SetRareChild'
    | 'SetMaxEmergencyChildren'
    | 'SetEmergencyRadius'
    | 'AddChildrenInside'
    | 'StartSpawning'
    | 'StopSpawning'
    | 'StartRegen'
    | 'StopRegen'
    | 'SpawnChild'
    | 'ReleaseAllChildren'
    | 'CountChildrenOutside'
  >;
  spawner?: { GoHome(child: never): boolean; TakeOwnership(child: never): void } & Pick<
    import('../../componets/src/spawner').Spawner<import('../../componets/src/spawner').SpawnerChild>,
    | 'child'
    | 'childname'
    | 'Configure'
    | 'SpawnWithDelay'
    | 'IsSpawnPending'
    | 'CancelSpawning'
    | 'SetQueueSpawning'
    | 'IsOccupied'
    | 'ReleaseChild'
  >;
  /** stackable.lua on an item inst, of which destroystructure removes one. */
  stackable?: import('../../componets/src/stackable').Stackable;
  /** What slipperyfeet's TheSim:FindEntities reads from each surface it finds, such as a frozen pond. */
  slipperyfeettarget?: import('../../componets/src/slipperyfeettarget').SlipperyFeetTarget;
  /** placer.lua on a placer entity, which follows the mouse while its player builds or deploys. */
  placer?: import('../../componets/src/placer').Placer<PrefabInstance>;
}

/**
 * inst.sg as other code reads and drives it, and the lifecycle EntityScript runs on it: stopped in limbo (Stop),
 * started again on ReturnToScene (Start), hibernated and woken with the entity's tile, and released with the entity (dispose).
 */
type EntityStateGraph = Pick<
  StateGraphInstance<unknown, string>,
  'stateName' | 'hasStateTag' | 'pushEvent' | 'handleEvent' | 'isListeningForEvent' | 'statemem'
> &
  Partial<
    Pick<StateGraphInstance<unknown, string>, 'Start' | 'Stop' | 'Hibernate' | 'Wake' | 'dispose' | 'startAction'>
  > & {
    /** inst.sg:GoToState(name, data) from outside the graph, which does not know the graph's declared state data. */
    goToState(name: string, data?: unknown): void;
  };

/** What EntityScript's distance methods read from the other inst: whether it is valid, and where it is. */
type PositionedEntity = { readonly prefab?: string; isValid(): boolean; getPosition(): Vector3Like };

/** A buffered action's target has a Transform when it is an entity with a position, as PerformBufferedAction checks. */
function hasTransform(target: object): target is PositionedEntity {
  return (
    'isValid' in target &&
    typeof target.isValid === 'function' &&
    'getPosition' in target &&
    typeof target.getPosition === 'function'
  );
}

/** An entity whose events others listen for. */
export type EventEntity = PrefabInstance<ArchiveSpriteCommands, object>;
/**
 * EntityScript:ListenForEvent's fn(inst, data): `inst` is the entity that pushed the event. Method-typed, as Lua does not
 * check it, so a listener written for a narrower inst can be registered.
 */
export type EntityEventListener<Inst = EventEntity, Data = unknown> = { call(inst: Inst, data: Data): void }['call'];
type StoredListener = EntityEventListener;
/** event_listeners / event_listening: per event, per entity on the other side, its fns in registration order. */
type ListenerTable = Map<string, Map<EventEntity, StoredListener[]>>;

function addListener(table: ListenerTable, event: string, entity: EventEntity, fn: StoredListener): void {
  let listeners = table.get(event);
  if (!listeners) {
    table.set(event, (listeners = new Map()));
  }
  let fns = listeners.get(entity);
  if (!fns) {
    listeners.set(entity, (fns = []));
  }
  fns.push(fn);
}

function removeListener(
  table: ListenerTable | undefined,
  event: string,
  entity: EventEntity,
  fn: StoredListener,
): void {
  const listeners = table?.get(event);
  if (!listeners) {
    return;
  }
  const fns = listeners.get(entity);
  if (fns) {
    // util.lua RemoveByValue: every registration of fn.
    for (let index = fns.length - 1; index >= 0; index--) {
      if (fns[index] === fn) {
        fns.splice(index, 1);
      }
    }
    if (!fns.length) {
      listeners.delete(entity);
    }
  }
  if (!listeners.size) {
    table!.delete(event);
  }
}

/**
 * scheduler.lua's Periodic as DoTaskInTime / DoPeriodicTask / PushEventInTime return it: `Cancel()` and `NextTime()`.
 * It runs on the global scheduler.
 */
export class EntityTask {
  /** Periodic.period: the repeat interval of a DoPeriodicTask, undefined for a one-shot task. */
  readonly period: number | undefined;
  private readonly fn: () => void;
  private readonly finish: (task: EntityTask) => void;
  private cancelScheduled?: () => void;
  private nextTime?: number;

  /** @internal Made by the entity's DoTaskInTime / DoPeriodicTask. */
  constructor(delay: number, period: number | undefined, fn: () => void, finish: (task: EntityTask) => void) {
    this.period = period;
    this.fn = fn;
    this.finish = finish;
    this.arm(delay);
  }

  /** Periodic:NextTime: the game time it next runs, undefined once it has finished or been cancelled. */
  NextTime(): number | undefined {
    return this.nextTime;
  }

  /** Periodic:Cancel. */
  Cancel(): void {
    if (this.nextTime === undefined) {
      return;
    }
    this.cancelScheduled?.();
    this.cancelScheduled = this.nextTime = undefined;
    this.finish(this);
  }

  private arm(delay: number): void {
    this.nextTime = scheduler.GetTimeFromNow(delay);
    // conventions-allow prefab-timer: EntityTask is the scheduler.lua Periodic that DoTaskInTime / DoPeriodicTask hand out.
    this.cancelScheduled = scheduler.schedule(delay, () => {
      if (this.period === undefined) {
        this.cancelScheduled = this.nextTime = undefined;
        this.finish(this);
      } else {
        this.arm(this.period);
      }
      this.fn();
    });
  }
}

/** util.lua GetTaskRemaining(task): the game seconds until it runs, or -1 without a pending task. */
export function GetTaskRemaining(task: EntityTask | undefined): number {
  const next = task?.NextTime();
  return next === undefined || next < GetTime() ? -1 : next - GetTime();
}

/** A component as EntityScript's persist loops see it: OnSave and OnLoad looked up by the component's name. */
interface PersistentComponent {
  OnSave?(): unknown;
  OnLoad?(saved: unknown): void;
  LoadPostPass?(newents: NewEnts, saved: unknown): void;
}

/** A component's OnEntitySleep / OnEntityWake, which the engine calls on each component of a sleeping or waking entity. */
/** Whether components/prophider.lua has taken the entity out of the scene. */
const hiddenByProp = (entity: PrefabInstance): boolean =>
  (entity.components as { prophider?: { hiding?: boolean } }).prophider?.hiding === true;

interface SleepingComponent {
  OnEntitySleep?(): void;
  OnEntityWake?(): void;
  /**
   * The engine sleeps and wakes an entity in limbo with its tile as any other. Here one in limbo is asleep throughout,
   * so a component that works on in limbo is told of its tile by these.
   */
  OnLimboSleep?(): void;
  OnLimboWake?(): void;
}

/** A newents entry: an entity this load restored and its record's data. */
export interface NewEnt {
  entity: AnyPrefabInstance;
  data: EntityPersistData;
}

/** PopulateWorld's `newents`: an entity this load restored, by its saved entity ID. */
export type NewEnts = (entityId: string) => AnyPrefabInstance | undefined;
function persistentComponent(component: unknown): PersistentComponent | undefined {
  return component !== null && typeof component === 'object' ? component : undefined;
}

/** A record SpawnSaveRecord places: the persisted identity and data, and the record's skin. */
export type SpawnedRecord = EntityPersistRecord & { skinname?: string };

/** spawnAs: the spawned entity, checked to be of the class the caller expects. */
function checkedAs<Spawned>(
  type: abstract new (...args: never[]) => Spawned,
  prefabId: string,
  instance: unknown,
): Spawned {
  if (!(instance instanceof type)) {
    throw new TypeError(`${prefabId} does not spawn a ${type.name}`);
  }
  return instance;
}

const EMPTY_TAGS: ReadonlySet<string> = new Set();

type DerivedTagState = {
  readonly own: Signal<ReadonlySet<string>>;
  readonly sources: Signal<readonly DerivedTags[]>;
  readonly combined: Memo<ReadonlySet<string>>;
};

/** Most entities can publish their own tags directly. Component-derived tags use a memo while registered. */
class EntityTags implements ReadonlySignal<ReadonlySet<string>> {
  private readonly state = createSignal<ReadonlySet<string> | DerivedTagState>(EMPTY_TAGS);

  get own(): ReadonlySet<string> {
    const state = this.state.value;
    return 'combined' in state ? state.own.value : state;
  }

  set own(value: ReadonlySet<string>) {
    const state = this.state.value;
    if ('combined' in state) {
      state.own.set(value);
    } else {
      this.state.set(value);
    }
  }

  get value(): ReadonlySet<string> {
    const state = this.state.value;
    return 'combined' in state ? state.combined.value : state;
  }

  get(): ReadonlySet<string> {
    const state = this.state.get();
    return 'combined' in state ? state.combined.get() : state;
  }

  addSource(source: DerivedTags): () => void {
    const current = this.state.value;
    let derived: DerivedTagState;
    if ('combined' in current) {
      derived = current;
      derived.sources.set([...derived.sources.value, source]);
    } else {
      const own = createSignal(current);
      const sources = createSignal<readonly DerivedTags[]>([source]);
      const combined = createMemo(() => {
        const tags = new Set(own.get());
        for (const entry of sources.get()) {
          for (const tag of entry.derivedTags.get()) {
            tags.add(tag);
          }
        }
        return tags;
      });
      derived = { own, sources, combined };
      this.state.set(derived);
    }
    return () => {
      if (this.state.value !== derived) {
        return;
      }
      const previous = derived.sources.value;
      const remaining = previous.filter(other => other !== source);
      if (remaining.length === previous.length) {
        return;
      }
      if (remaining.length) {
        derived.sources.set(remaining);
      } else {
        this.state.set(derived.own.value);
        derived.combined.dispose();
      }
    };
  }
}

/**
 * The logical entity behind a placed prefab: identity, save record, skin, persistence, lifecycle `status` and the
 * `sprite` json. Its Transform owns the stable root borrowed by its display. The sprite json carries `status`, bound
 * at construction, and a `PrefabDisplay` subscribes to that json alone and draws it: asleep releases the visual and takes the model out of the scene, removed releases the display’s resources.
 * `physics` is declared the same way; a `PhysicsBinding` keeps its body until the entity is removed.
 */
export class PrefabInstance<
  Sprite extends ArchiveSpriteCommands = SpriteState,
  Components extends object = PrefabComponents,
> {
  /** inst.prefab: written only by EntityScript:SetPrefabName, which spawning calls after the prefab fn. */
  readonly prefab: string;
  private readonly lifecycle = createSignal<PrefabStatus>('active');
  /**
   * The entity's lifecycle: its own, and asleep while the owner it was spawned as a child of is not active. A child's
   * is derived from both, so nothing writes it into the child.
   */
  readonly status: ReadonlySignal<PrefabStatus>;
  /** Stops a child's status following its owner, once it has derived `removed`. */
  private readonly releaseStatus?: () => void;
  /** What the prefab may tell the sprite; an archive entity is narrowed to what an archive can draw. */
  readonly sprite: Sprite;
  readonly transform: Transform;
  /** AnimState:SetRayTestOnBB chooses the drawn bounding box for mouse hits. */
  rayTestOnBB = false;
  entityId?: string;
  saveRecord?: EntitySaveRecord;
  get skinId(): string | undefined {
    return this.sprite.sprite.value.skinId;
  }
  set skinId(skinId: string | undefined) {
    this.sprite.setSkinId(skinId);
  }
  /** simutil.lua ErodeAway: it is on its way out. */
  _eroding_away?: boolean;
  /** inst.persists: false keeps the entity out of the save. */
  private persistsState: boolean | Signal<boolean> = true;
  get persistence(): ReadonlySignal<boolean> {
    const state = this.persistsState;
    return typeof state === 'boolean' ? (this.persistsState = createSignal(state)) : state;
  }
  get persists(): boolean {
    const state = this.persistsState;
    return typeof state === 'boolean' ? state : state.value;
  }
  set persists(value: boolean) {
    const state = this.persistsState;
    if (typeof state === 'boolean') {
      this.persistsState = value;
    } else {
      state.set(value);
    }
  }
  private engineParent?: EventEntity;
  /** The entities parented to this one with entity:SetParent, which retire with it. */
  private engineChildren?: Set<EventEntity>;
  /**
   * inst.entity:GetParent / SetParent: the save loop skips a child, whose parent recreates it, and the child retires with
   * its parent. The engine's own removal is not in the scripts; that it removes parented entities is read from them:
   * vault_pillar's CreateBottom, pond's plants and lava_pond's rocks are parented and never removed by script.
   */
  get entityParent(): EventEntity | undefined {
    return this.engineParent;
  }
  set entityParent(parent: EventEntity | undefined) {
    this.engineParent?.engineChildren?.delete(this);
    this.engineParent = parent;
    if (parent) {
      (parent.engineChildren ??= new Set()).add(this);
    }
  }
  /** inst.parent: the entity whose AddChild made this one its child; its Remove removes this one. */
  parent?: EventEntity;
  /** inst.children: AddChild's children. */
  private childSet?: Set<EventEntity>;
  get children(): ReadonlySet<EventEntity> | undefined {
    return this.childSet;
  }
  private physicsState?: PhysicsState;
  /** inst.Physics: the collider the entity declares. */
  get physics(): PhysicsState {
    return (this.physicsState ??= new PhysicsState());
  }
  /** moonbeastspawner.lua: the busy hound is to be morphed once it is free (true), or its morph is due. */
  _morphmoonbeast?: true | EntityTask;
  /** lunarthrall_plant.lua infest: the deadly brightshade on this plant, until it dies. */
  lunarthrall_plant?: PrefabInstance;
  /** EntityScript components belong to the logical entity, including while its display sleeps. */
  readonly components: Components = {} as Components;
  private boundWorld?: Partial<PrefabWorldContext>;
  /**
   * TheWorld's services, as the prefab's callbacks reach them. Like TheWorld, one object is shared by reference by the
   * world's entities; it is set only through BindWorld.
   */
  get worldServices(): Partial<PrefabWorldContext> | undefined {
    return this.boundWorld;
  }
  /** inst.OnSave(inst, data): the prefab writes its own state into the record's components. */
  OnSave?(inst: this, data: EntityPersistData): void;
  /** inst.OnPreLoad(inst, data): the prefab prepares its state and components before their saved data is read. */
  OnPreLoad?(inst: this, data: EntityPersistData): void;
  /** inst.OnLoad(inst, data): the prefab restores its own state from the record's components. */
  OnLoad?(inst: this, data: EntityPersistData): void;
  /** inst.OnLoadPostPass(inst, newents, data): once every saved entity of the load exists. */
  OnLoadPostPass?(inst: this, newents: NewEnts, data: EntityPersistData): void;
  /** EntityScript:GetPersistData: each component's OnSave under its name, then inst.OnSave. */
  GetPersistData(): EntityPersistData {
    const data: Record<string, unknown> = {};
    for (const [name, component] of Object.entries(this.components)) {
      const saved = persistentComponent(component)?.OnSave?.();
      if (saved && typeof saved === 'object' && Object.keys(saved).length) {
        data[name] = saved;
      }
    }
    this.OnSave?.(this, data);
    return data;
  }
  /** EntityScript:SetPersistData: prefab preload, saved components, then prefab load. */
  SetPersistData(data: EntityPersistData): void {
    this.OnPreLoad?.(this, data);
    this.LoadPersistedData(data);
  }

  /** Items can finish loading component records after their configuration attaches those components. */
  protected LoadPersistedData(data: EntityPersistData): void {
    for (const [name, saved] of Object.entries(data)) {
      this.LoadPersistedComponent(name, saved);
    }
    this.OnLoad?.(this, data);
  }

  protected LoadPersistedComponent(name: string, saved: unknown): void {
    persistentComponent(Reflect.get(this.components, name))?.OnLoad?.(saved);
  }

  /** EntityScript:LoadPostPass: each saved component's LoadPostPass, then inst.OnLoadPostPass. */
  LoadPostPass(newents: NewEnts, savedata: EntityPersistData): void {
    for (const [name, saved] of Object.entries(savedata)) {
      persistentComponent(Reflect.get(this.components, name))?.LoadPostPass?.(newents, saved);
    }
    this.OnLoadPostPass?.(this, newents, savedata);
  }
  /** EntityScript:GetSaveRecord of an inst another one holds: its prefab, record.skinname and GetPersistData, without a position. */
  GetSaveRecord(): HeldEntityRecord {
    const skinname = this.skinId;
    return {
      id: String(this.entityId),
      prefab: this.prefab,
      ...(skinname === undefined ? {} : { skinname }),
      components: this.GetPersistData(),
    };
  }
  private readonly removedState = createSignal(false);
  readonly removal: ReadonlySignal<boolean> = readonlySignal(this.removedState);
  /** inst.Light: the light the entity declares; its display lists it while the entity is active. */
  readonly light = new LightState();
  /** inst.entity:AddTransform(): does nothing, as the constructor made the Transform. It keeps the Lua line in a port. */
  AddTransform(): void {}
  /** inst.entity:AddAnimState(): does nothing, as `AnimState` is made on first use. It keeps the Lua line in a port. */
  AddAnimState(): void {}
  /** inst.SoundEmitter, once AddSoundEmitter made it. */
  SoundEmitter?: SoundEmitter;
  /**
   * inst.entity:AddSoundEmitter(): sounds keep following the transform while the display sleeps. The player passes
   * `atListener`: the listener is at the player in the source, while here it is published once per 60 frames.
   */
  AddSoundEmitter({
    atListener = false,
    position = () => this.getPosition(),
  }: { atListener?: boolean; position?: () => ReadonlyVector3 } = {}): SoundEmitter {
    if (this.SoundEmitter) {
      return this.SoundEmitter;
    }
    const emitter = (this.SoundEmitter = new SoundEmitter(atListener ? undefined : position));
    this.onRemove(() => emitter.OnRemoveEntity());
    return emitter;
  }
  /** inst.DynamicShadow, once AddDynamicShadow made it. */
  DynamicShadow?: DynamicShadow;
  /** inst.entity:AddDynamicShadow(). */
  AddDynamicShadow(): DynamicShadow {
    return (this.DynamicShadow ??= new DynamicShadow(this.sprite));
  }
  /** inst.highlightchildren: the entities drawn as part of this one, which highlightchild.lua also adds to. */
  highlightchildren?: PrefabInstance[];
  /** inst.Follower, once AddFollower made it. */
  Follower?: Follower;
  /** inst.entity:AddFollower(). */
  AddFollower(): Follower {
    return (this.Follower ??= new Follower(this));
  }
  /** EntityScript:Hide(): entity:Hide() stops drawing the entity until Show(). */
  Hide(): void {
    this.sprite.setVisible(false);
  }
  /** EntityScript:Show() */
  Show(): void {
    this.sprite.setVisible(true);
  }
  /** inst.entity:IsVisible(): false while inst:Hide() holds. */
  IsVisible(): boolean {
    return this.sprite.sprite.value.visible !== false;
  }
  /** inst.MiniMapEntity: map settings stay declared while the world sprite sleeps. */
  readonly minimap = new MiniMapState();
  /** The entity owns its movement notifications; map consumers receive this tracker with its icon declaration. */
  get tileTracker(): TileTracker {
    return this.transform.tileTracker;
  }
  /** inst.physicsradiusoverride, in DST units. */
  physicsRadiusOverride?: number;
  #deploySmartRadius?: number;
  /** inst.deploy_smart_radius, in world units; setting it is EntityScript:SetDeploySmartRadius. */
  get deploySmartRadius(): number | undefined {
    return this.#deploySmartRadius;
  }
  set deploySmartRadius(radius: number | undefined) {
    this.#deploySmartRadius = radius;
    if (radius !== undefined) {
      RegisterDeploySmartRadius(radius);
    }
  }
  #deployExtraSpacing?: number;
  /** inst.deploy_extra_spacing, in world units; setting it is EntityScript:SetDeployExtraSpacing. */
  get deployExtraSpacing(): number | undefined {
    return this.#deployExtraSpacing;
  }
  set deployExtraSpacing(spacing: number | undefined) {
    this.#deployExtraSpacing = spacing;
    if (spacing !== undefined) {
      RegisterDeployExtraSpacing(spacing);
    }
  }
  #groundTargetBlockerRadius?: number;
  /** inst.ground_target_blocker_radius, in world units; setting it is EntityScript:SetGroundTargetBlockerRadius. */
  get ground_target_blocker_radius(): number | undefined {
    return this.#groundTargetBlockerRadius;
  }
  set ground_target_blocker_radius(radius: number | undefined) {
    this.#groundTargetBlockerRadius = radius;
    if (radius !== undefined) {
      this.addTag('groundtargetblocker');
      RegisterGroundTargetBlocker(radius);
    } else {
      this.removeTag('groundtargetblocker');
    }
  }
  /** inst._groundhole_*: the ring map.lua's IsGroundTargetBlocked refuses, in world units. */
  _groundhole_innerradius?: number;
  _groundhole_outerradius?: number;
  _groundhole_rangeoverride?: number;
  private physicsBinding?: PhysicsBinding;
  /** inst.sg: SetStateGraph's instance, as other code reads and drives it; cleared by ClearStateGraph. */
  sg?: EntityStateGraph;

  /**
   * EntityScript:SetStateGraph: the previous stategraph stops and `create` makes the new one for the inst. The new
   * graph enters its first state itself, as each SG module's constructor does in place of Lua's `defaultstate`; in
   * limbo it starts stopped.
   */
  SetStateGraph<SG extends EntityStateGraph>(create: (inst: this) => SG): SG {
    this.ClearStateGraph();
    const sg = create(this);
    if (this.inlimbo) {
      sg.Stop?.();
    }
    return sg;
  }

  /** EntityScript:ClearStateGraph: the stategraph stops and leaves the inst. */
  ClearStateGraph(): void {
    const sg = this.sg;
    this.sg = undefined;
    sg?.dispose?.();
  }
  /** inst.bufferedaction: the action PushBufferedAction handed to the stategraph, until it is done or fails. */
  bufferedaction?: BufferedAction;

  /**
   * EntityScript:PushBufferedAction: the same action again is ignored unless the stategraph is idle, any other one fails,
   * and the new one starts in the stategraph. Instant actions are not pushed by a ported caller yet.
   */
  PushBufferedAction(bufferedaction: BufferedAction): void {
    const current = this.bufferedaction;
    if (
      current &&
      bufferedaction.target === current.target &&
      bufferedaction.action === current.action &&
      bufferedaction.invobject === current.invobject &&
      !this.sg?.hasStateTag('idle')
    ) {
      return;
    }
    this.ClearBufferedAction();
    // bufferedaction:TestForStart
    if (!bufferedaction.isValid()) {
      this.PushEvent('actionfailed', { action: bufferedaction });
      return;
    }
    // walkto is kind of a nil action - the locomotor will have put us at the destination by now if we get to here
    if (bufferedaction.action === 'WALKTO') {
      this.PushEvent('performaction', { action: bufferedaction });
      bufferedaction.succeed();
      return;
    }
    this.bufferedaction = bufferedaction;
    if (!this.sg) {
      this.PushEvent('startaction', { action: bufferedaction });
    } else if (!this.sg.startAction?.(bufferedaction)) {
      this.PushEvent('performaction', { action: bufferedaction });
      this.ClearBufferedAction();
    }
  }

  /** EntityScript:PerformBufferedAction: face the target, do the action, and fail it if it does not succeed. */
  PerformBufferedAction(): true | undefined {
    const bufferedaction = this.bufferedaction;
    if (!bufferedaction) {
      return undefined;
    }
    const { target } = bufferedaction;
    if (target && hasTransform(target) && target.isValid()) {
      this.FacePoint(target.getPosition());
    }
    this.PushEvent('performaction', { action: bufferedaction });
    // Cached, as the source does: inst.bufferedaction may change during Do().
    if (bufferedaction.do()) {
      if (this.bufferedaction === bufferedaction) {
        this.bufferedaction = undefined;
      }
      return true;
    }
    this.PushEvent('actionfailed', { action: bufferedaction });
    bufferedaction.fail();
    if (this.bufferedaction === bufferedaction) {
      this.bufferedaction = undefined;
    }
    return undefined;
  }

  /** EntityScript:GetBufferedAction: the pending action, or the one the locomotor is walking to. */
  GetBufferedAction(): BufferedAction | undefined {
    return this.bufferedaction ?? (this.components as PrefabComponents).locomotor?.bufferedaction;
  }

  /** EntityScript:ClearBufferedAction: the pending action fails. */
  ClearBufferedAction(): void {
    const bufferedaction = this.bufferedaction;
    if (!bufferedaction) {
      return;
    }
    bufferedaction.fail();
    this.bufferedaction = undefined;
  }

  /** inst.brain: the brain SetBrain made, absent while the entity sleeps or is in limbo. */
  brain?: Brain<BehaviourContext>;
  /** inst.brainfn: SetBrain's constructor, which makes a new brain each time the entity wakes. */
  private brainfn?: () => Brain<BehaviourContext>;
  /** inst._braindisabled: the entity has a brainfn but no brain while it sleeps or is in limbo. */
  private braindisabled = false;
  /** inst._brainstopped: the reasons StopBrain holds the brain stopped for. */
  private brainstopped?: Set<string>;

  /**
   * EntityScript:SetBrain(brainfn): the brain is made now unless the entity sleeps or is in limbo, and started unless
   * StopBrain holds it. `brainfn` constructs the brain for the inst, as Lua's brainfn() followed by brain.inst = inst.
   */
  SetBrain(brainfn: ((inst: this) => Brain<BehaviourContext>) | undefined): void {
    const make = brainfn && (() => brainfn(this));
    this.brainfn = make;
    this.braindisabled = !!make && (this.inlimbo || this.IsAsleep());
    this.brain?._Stop_Internal();
    this.brain = make && !this.braindisabled ? make() : undefined;
    if (this.brain && !this.brainstopped) {
      this.brain._Start_Internal();
    }
  }

  /** EntityScript:StopBrain(reason): the brain stops until every reason given here has been restarted. */
  StopBrain(reason = ''): void {
    if (this.brainstopped) {
      this.brainstopped.add(reason);
      return;
    }
    this.brainstopped = new Set([reason]);
    this.brain?._Stop_Internal();
  }

  /** EntityScript:RestartBrain(reason): drops `reason`; the brain starts again once no reason holds it. */
  RestartBrain(reason = ''): void {
    if (!this.brainstopped?.delete(reason) || this.brainstopped.size) {
      return;
    }
    this.brainstopped = undefined;
    this.brain?._Start_Internal();
  }

  /** EntityScript:_DisableBrain_Internal, as OnEntitySleep and RemoveFromScene call it: the brain is dropped. */
  private disableBrain(): void {
    if (!this.brainfn) {
      return;
    }
    this.braindisabled = true;
    this.brain?._Stop_Internal();
    this.brain = undefined;
  }

  /** EntityScript:_EnableBrain_Internal, as OnEntityWake and ReturnToScene call it: a new brain from brainfn. */
  private enableBrain(): void {
    if (!this.braindisabled || !this.brainfn) {
      return;
    }
    this.braindisabled = false;
    this.brain = this.brainfn();
    if (!this.brainstopped) {
      this.brain._Start_Internal();
    }
  }
  private readonly tagState = new EntityTags();
  /** Every tag of the entity, its own and those derived from its components. */
  readonly tags: ReadonlySignal<ReadonlySet<string>> = this.tagState;
  private readonly removalHandlers = new Set<() => void>();
  /** inst.event_listeners: who listens for this entity's events. Events belong to the logical entity, not to its model. */
  private event_listeners?: ListenerTable;
  /** inst.event_listening: the entities whose events this one listens for, so Remove can drop both sides. */
  private event_listening?: ListenerTable;
  /** inst.pendingtasks: DoTaskInTime / DoPeriodicTask tasks Remove cancels. */
  private pendingtasks?: Set<EntityTask>;
  /** self.updatecomponents: what StartUpdatingComponent added, by its component name or "component". */
  updatecomponents?: Map<UpdatingComponent, string>;
  /** EntityScript:StartWallUpdatingComponent, for updates independent of game pause. */
  wallupdatecomponents?: Map<WallUpdatingComponent, string>;
  deployhelper_key?: string;
  /** Set as Remove starts; the entity stays valid until it retires at the end, as in EntityScript:Remove. */
  private removing = false;

  private animState?: InstanceAnimState;
  /** inst.AnimState: playback on `sprite`, and the symbol overrides and layers the entity declares with `sprite.setAnimState`. */
  get AnimState(): InstanceAnimState {
    return (this.animState ??= new InstanceAnimState(this.sprite));
  }

  /**
   * `sprite` is the entity's sprite state, typed by what its display can draw. `ownerStatus` is the lifecycle of the
   * entity this one is a child of: it sleeps and wakes with its owner, and sleeps once its owner is removed.
   */
  constructor(prefab: string, sprite: Sprite, transform = new Transform(), ownerStatus?: ReadonlySignal<PrefabStatus>) {
    this.prefab = prefab;
    this.sprite = sprite;
    if (ownerStatus) {
      const lifecycle = this.lifecycle;
      const status = createMemo<PrefabStatus>(() => {
        const own = lifecycle.get();
        return own !== 'active' || ownerStatus.get() === 'active' ? own : 'asleep';
      });
      this.status = status;
      // The owner falling asleep or waking crosses this entity's status too: the engine sleeps and wakes it with its owner.
      let dispatched = status.value;
      const stopDispatch = createRenderEffect(() => {
        const next = status.get();
        if (next === dispatched) {
          return;
        }
        dispatched = next;
        untrack(() => this.dispatchSleepWake());
      });
      this.releaseStatus = () => {
        stopDispatch();
        status.dispose();
      };
    } else {
      this.status = readonlySignal(this.lifecycle);
    }
    // The display draws the entity from its sprite json, in this lifecycle.
    sprite.bindStatus(this.status);
    this.transform = transform;
  }

  /** The world position, as `getPosition()`, to read. `transform.position` is the local one Transform:SetPosition wrote. */
  get position(): ReadonlyVector3 {
    return this.getPosition();
  }
  get scale(): ReadonlyVector3 {
    return this.transform.scale;
  }
  get rotation(): number {
    return this.transform.rotation;
  }

  /**
   * Transform:SetPosition. Every entity root is a TransformRoot whose matrices are recomputed only when marked, so
   * transforms are written through these methods and never through the model's vectors.
   */
  setPosition(x: number, y: number, z: number): void {
    const { x: fromX, y: fromY, z: fromZ } = this.transform.position;
    this.transform.setPosition(x, y, z);
    this.SoundEmitter?.UpdatePosition();
    for (const child of this.platformfollowers ?? []) {
      const { position } = child.transform;
      child.setPosition(position.x + x - fromX, position.y + y - fromY, position.z + z - fromZ);
      child.physicsState?.Carry(x - fromX, y - fromY, z - fromZ);
    }
  }

  /** Transform:SetPosition(pt:Get()). */
  copyPosition(point: Vector3Like): void {
    this.setPosition(point.x, point.y, point.z);
  }

  /** Transform:SetScale, marked as `setPosition()` is. */
  setScale(x: number, y = x, z = x): void {
    this.transform.setScale(x, y, z);
  }

  /** Transform:SetRotation: the heading in degrees, counter-clockwise about +Y, on the entity-owned root. */
  setRotation(degrees: number): void {
    const turn = degrees - this.transform.rotation;
    this.transform.setRotation(degrees);
    if (turn === 0 || !this.platformfollowers?.size) {
      return;
    }
    // The followers keep their place on the platform: they turn with it, about its origin.
    const { x, z } = this.transform.position;
    const radians = (turn * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    for (const child of this.platformfollowers) {
      const { position } = child.transform;
      const dx = position.x - x;
      const dz = position.z - z;
      const toX = x + dx * cos + dz * sin;
      const toZ = z - dx * sin + dz * cos;
      child.setPosition(toX, position.y, toZ);
      child.physicsState?.Carry(toX - x - dx, 0, toZ - z - dz);
      child.setRotation(child.transform.rotation + turn);
    }
  }

  /** The heading of a save record, in radians (Transform.setSavedRotation), drawn with the facings fn has set. */
  setSavedRotation(radians: number): void {
    this.transform.setSavedRotation(radians);
  }

  /** Transform:SetNoFaced: one view, whatever the heading. */
  SetNoFaced(): void {
    this.setFacings(0);
  }
  /** Transform:SetTwoFaced. */
  SetTwoFaced(): void {
    this.setFacings(2);
  }
  /** Transform:SetFourFaced. */
  SetFourFaced(): void {
    this.setFacings(4);
  }
  /** Transform:SetSixFaced. */
  SetSixFaced(): void {
    this.setFacings(6);
  }
  /** Transform:SetEightFaced. */
  SetEightFaced(): void {
    this.setFacings(8);
  }

  private setFacings(facings: 0 | FacingMode): void {
    this.transform.facing.setFaces(facings, this.transform.rotation);
  }

  /**
   * Transform:LoadRotation. The engine's body is not in the scripts; savedrotation.lua says of it "this only affects the
   * rotation of platform followers, not the translation", so a platform's followers take its turn without moving. The
   * write itself is `setRotation`.
   */
  LoadRotation(degrees: number): void {
    const turn = degrees - this.transform.rotation;
    const followers = this.platformfollowers;
    this.platformfollowers = undefined;
    this.setRotation(degrees);
    this.platformfollowers = followers;
    if (turn !== 0) {
      for (const child of followers ?? []) {
        child.setRotation(child.transform.rotation + turn);
      }
    }
  }

  /** EntityScript:IsValid: the entity has not been removed. */
  isValid(): boolean {
    return !this.isRemoved;
  }
  get isRemoved(): boolean {
    return this.lifecycle.value === 'removed';
  }
  /** EntityScript:GetPosition, which is Transform:GetWorldPosition; a held item overrides it with its holder's. */
  getPosition(): Vector3 {
    return this.Follower?.getPosition() ?? this.transform.model.position;
  }

  /** EntityScript:GetDistanceSqToInst: both entities must be valid, as the source asserts. */
  GetDistanceSqToInst(inst: PositionedEntity): number {
    if (!this.isValid() || !inst.isValid()) {
      throw new Error(`GetDistanceSqToInst between ${this.prefab} and ${inst.prefab} needs two valid entities`);
    }
    return this.GetDistanceSqToPoint(inst.getPosition());
  }
  /** EntityScript:GetDistanceSqToPoint. */
  GetDistanceSqToPoint(point: Vector3Like): number {
    return this.getPosition().distanceToSquared(point);
  }
  /** entityscript.lua 748-768 GetWetMultiplier: how wet the entity is for electric damage, from 0 to 1. */
  GetWetMultiplier(): number {
    // Lua 749
    if (this.hasTag('wet')) {
      return 1;
    }
    // Lua 751
    if (this.hasTag('moistureimmunity')) {
      return 0;
    }
    // Not ported (Lua 753-754): inventoryitem:IsWet, for items; items have no combat.
    // Lua 757-759. Not ported: temp_moisture.
    const { moisture } = this.components as { moisture?: { GetMoisturePercent(): number } };
    if (moisture) {
      return moisture.GetMoisturePercent();
    }
    // Lua 761-765
    return (peekWorldContent(WorldContentKey.IsWet) && !this.hasTag('rainimmunity')) ||
      (this.hasTag('swimming') && !this.hasTag('likewateroffducksback'))
      ? 1
      : 0;
  }
  /** EntityScript:IsNear: closer than `dist`. */
  IsNear(otherinst: PositionedEntity | undefined, dist: number): boolean {
    return otherinst !== undefined && this.GetDistanceSqToInst(otherinst) < dist * dist;
  }
  /** EntityScript:GetAngleToPoint in degrees; at the entity's own position it is the current rotation. */
  GetAngleToPoint(x: number, y: number, z: number): number;
  GetAngleToPoint(point: Vector3Like): number;
  GetAngleToPoint(x: number | Vector3Like, _y?: number, z?: number): number {
    const target = typeof x === 'number' ? { x, z: z! } : x;
    const { x: x1, z: z1 } = this.position;
    return x1 === target.x && z1 === target.z
      ? this.rotation
      : (Math.atan2(z1 - target.z, target.x - x1) * 180) / Math.PI;
  }
  /** EntityScript:ForceFacePoint. */
  ForceFacePoint(x: number, y: number, z: number): void;
  ForceFacePoint(point: Vector3Like): void;
  ForceFacePoint(x: number | Vector3Like, y?: number, z?: number): void {
    this.setRotation(typeof x === 'number' ? this.GetAngleToPoint(x, y!, z!) : this.GetAngleToPoint(x));
  }
  /** EntityScript:FacePoint: as ForceFacePoint, except while the stategraph is busy. */
  FacePoint(x: number, y: number, z: number): void;
  FacePoint(point: Vector3Like): void;
  FacePoint(x: number | Vector3Like, y?: number, z?: number): void {
    if (this.sg?.hasStateTag('busy')) {
      return;
    }
    if (typeof x === 'number') {
      this.ForceFacePoint(x, y!, z!);
    } else {
      this.ForceFacePoint(x);
    }
  }
  /** EntityScript:FaceAwayFromPoint(dest, force): as FacePoint, but facing away, and turning while busy when forced. */
  FaceAwayFromPoint(dest: Vector3Like, force?: boolean): void {
    if (!force && this.sg?.hasStateTag('busy')) {
      return;
    }
    const { x, z } = this.position;
    if (x === dest.x && z === dest.z) {
      return;
    }
    this.setRotation((Math.atan2(z - dest.z, dest.x - x) * 180) / Math.PI + 180);
  }
  /**
   * EntityScript:PushEvent: every fn listening for it, called fn(inst, data) from a copy of the list, then the stategraph
   * when it listens for the event, which handles it on SGManager's next tick, then the brain. Listeners run whether or not
   * a display draws the entity.
   */
  PushEvent<E extends string>(event: E, ...[data]: EventDataArgs<E>): void {
    this.callListeners(event, data);
    if (this.sg?.isListeningForEvent(event)) {
      // conventions-allow sg-forward: EntityScript:PushEvent's own forward to inst.sg.
      this.sg.pushEvent(event, data);
    }
    this.brain?.PushEvent(event, data);
  }
  /** EntityScript:PushEventImmediate: as PushEvent, but the stategraph handles the event before this returns. */
  PushEventImmediate<E extends string>(event: E, ...[data]: EventDataArgs<E>): void {
    this.callListeners(event, data);
    this.sg?.handleEvent(event, data);
    this.brain?.PushEvent(event, data);
  }
  private callListeners(event: string, data: unknown): void {
    const listeners = this.event_listeners?.get(event);
    if (listeners) {
      for (const fn of [...listeners.values()].flat()) {
        fn(this, data);
      }
    }
  }

  /**
   * EntityScript:ListenForEvent(event, fn, source): fn(source, data) whenever `source` (this entity by default) pushes the
   * event. Both entities record it, so removing either drops it. The returned function is RemoveEventCallback for it.
   */
  ListenForEvent<E extends string>(event: E, fn: EntityEventListener<this, EventData<E>>): () => void;
  ListenForEvent<E extends string, Source extends EventEntity>(
    event: E,
    fn: EntityEventListener<Source, EventData<E>>,
    source: Source,
  ): () => void;
  ListenForEvent(event: string, fn: EntityEventListener<never>, source: EventEntity = this): () => void {
    addListener((source.event_listeners ??= new Map()), event, this, fn);
    addListener((this.event_listening ??= new Map()), event, source, fn);
    return () => this.RemoveEventCallback(event, fn, source);
  }

  /** EntityScript:RemoveEventCallback(event, fn, source). */
  RemoveEventCallback(event: string, fn: EntityEventListener<never>, source: EventEntity = this): void {
    removeListener(source.event_listeners, event, this, fn);
    removeListener(this.event_listening, event, source, fn);
  }

  /** EntityScript:RemoveAllEventCallbacks: what this entity listens for elsewhere, and what listens for it. */
  RemoveAllEventCallbacks(): void {
    for (const [event, sources] of this.event_listening ?? []) {
      for (const source of sources.keys()) {
        source.event_listeners?.get(event)?.delete(this);
      }
    }
    this.event_listening = undefined;
    for (const [event, listeners] of this.event_listeners ?? []) {
      for (const listener of listeners.keys()) {
        listener.event_listening?.get(event)?.delete(this);
      }
    }
    this.event_listeners = undefined;
  }

  /** entityscript.lua 439-472. */
  StartUpdatingComponent(cmp: UpdatingComponent): void {
    if (
      // Lua 440: not self:IsValid()
      !this.isValid()
    ) {
      // Lua 441: return
      return;
    }
    if (
      // Lua 444: not self.updatecomponents
      !this.updatecomponents
    ) {
      // Lua 445: self.updatecomponents = {}
      this.updatecomponents = new Map();
      // Lua 446: NewUpdatingEnts[self.GUID] = self
      NewUpdatingEnts.add(this);
      // Not ported (Lua 447): num_updating_ents = num_updating_ents + 1 — only the debug view reads it.
    }
    // Not ported (Lua 450-455, 470-472): do_static_update — static updates run only while the server is paused.
    if (
      // Lua 457: StopUpdatingComponents[cmp] == self
      StopUpdatingComponents.get(cmp) === this
    ) {
      // Lua 458: StopUpdatingComponents[cmp] = nil
      StopUpdatingComponents.delete(cmp);
    }
    // Lua 461: local cmpname = nil
    let cmpname: string | undefined = undefined;
    // Lua 462: for k,v in pairs(self.components) do
    for (const [k, v] of Object.entries(this.components)) {
      if (
        // Lua 463: v == cmp
        v === cmp
      ) {
        // Lua 464: cmpname = k
        cmpname = k;
        // Lua 465: break
        break;
      }
    }
    // Lua 468: self.updatecomponents[cmp] = cmpname or "component"
    this.updatecomponents.set(cmp, cmpname ?? 'component');
  }

  /** entityscript.lua 504-523. */
  StartWallUpdatingComponent(cmp: WallUpdatingComponent): void {
    // Lua 505-507: if not self:IsValid() then return end
    if (!this.isValid()) {
      return;
    }
    if (
      // Lua 509: not self.wallupdatecomponents
      !this.wallupdatecomponents
    ) {
      // Lua 510: self.wallupdatecomponents = {}
      this.wallupdatecomponents = new Map();
      // Lua 511: NewWallUpdatingEnts[self.GUID] = self
      NewWallUpdatingEnts.add(this);
    }
    // Lua 514: local cmpname = nil
    let cmpname: string | undefined;
    // Lua 515: pairs(self.components)
    for (const [k, v] of Object.entries(this.components)) {
      if (
        // Lua 516: v == cmp
        v === cmp
      ) {
        // Lua 517: cmpname = k
        cmpname = k;
        // Lua 518: break
        break;
      }
    }
    // Lua 522: self.wallupdatecomponents[cmp] = cmpname or "component"
    this.wallupdatecomponents.set(cmp, cmpname ?? 'component');
  }

  /** entityscript.lua 527-544. */
  StopWallUpdatingComponent(cmp: WallUpdatingComponent): void {
    if (
      // Lua 529: self.wallupdatecomponents
      this.wallupdatecomponents
    ) {
      // Lua 530: self.wallupdatecomponents[cmp] = nil
      this.wallupdatecomponents.delete(cmp);
      // Lua 532-538: num == 0, after checking whether the table has any entries.
      if (this.wallupdatecomponents.size === 0) {
        // Lua 539: self.wallupdatecomponents = nil
        this.wallupdatecomponents = undefined;
        // Lua 540: WallUpdatingEnts[self.GUID] = nil
        WallUpdatingEnts.delete(this);
        // Lua 541: NewWallUpdatingEnts[self.GUID] = nil
        NewWallUpdatingEnts.delete(this);
      }
    }
  }

  /** entityscript.lua 474-479. */
  StopUpdatingComponent(cmp: UpdatingComponent): void {
    if (
      // Lua 476: self.updatecomponents or self.updatestaticcomponents
      this.updatecomponents
    ) {
      // Lua 477: StopUpdatingComponents[cmp] = self
      StopUpdatingComponents.set(cmp, this);
    }
  }

  /** entityscript.lua 481-501: what the update applies after visiting every entity. */
  StopUpdatingComponent_Deferred(cmp: UpdatingComponent): void {
    if (
      // Lua 482: self.updatecomponents
      this.updatecomponents
    ) {
      // Lua 483: self.updatecomponents[cmp] = nil
      this.updatecomponents.delete(cmp);
      if (
        // Lua 485: IsTableEmpty(self.updatecomponents)
        this.updatecomponents.size === 0
      ) {
        // Lua 486: self.updatecomponents = nil
        this.updatecomponents = undefined;
        // Lua 487: UpdatingEnts[self.GUID] = nil
        UpdatingEnts.delete(this);
        // Lua 488: NewUpdatingEnts[self.GUID] = nil
        NewUpdatingEnts.delete(this);
        // Not ported (Lua 489): num_updating_ents = num_updating_ents - 1.
      }
    }
    // Not ported (Lua 493-501): updatestaticcomponents.
  }

  /** EntityScript:DoTaskInTime(time, fn): fn(inst) after `time` game seconds on the scheduler; Remove cancels it. */
  DoTaskInTime(time: number, fn: (inst: this) => void): EntityTask {
    return this.addTask(time, undefined, fn);
  }

  /** EntityScript:DoPeriodicTask(time, fn, initialdelay): fn(inst) every `time` game seconds, first after `initialdelay`. */
  DoPeriodicTask(time: number, fn: (inst: this) => void, initialdelay = time): EntityTask {
    return this.addTask(initialdelay, time, fn);
  }

  /** EntityScript:PushEventInTime(time, eventname, data): inst:PushEvent(eventname, data) after `time`; Remove cancels it. */
  PushEventInTime(time: number, eventname: string, data?: unknown): EntityTask {
    return this.addTask(time, undefined, inst => inst.PushEvent(eventname, data));
  }

  /** EntityScript:CancelAllPendingTasks. */
  CancelAllPendingTasks(): void {
    const tasks = this.pendingtasks;
    this.pendingtasks = undefined;
    for (const task of tasks ?? []) {
      task.Cancel();
    }
  }

  /** entityscript.lua 220: inst.spawntime = GetTime(), when CreateEntity makes the entity. */
  private readonly spawntime = GetTime();
  /** EntityScript:GetTimeAlive. */
  GetTimeAlive(): number {
    return GetTime() - this.spawntime;
  }

  /** The entity joins a world: `world` is assigned by reference, so the world's entities share it. */
  BindWorld(world: Partial<PrefabWorldContext> | undefined): void {
    this.boundWorld = world;
  }

  private inEnts = false;
  /**
   * EntityScript:SetPrefabName (Lua 814-818). Spawning calls it with the prefab ID after the fn, as SpawnPrefabFromSim
   * does; once the entity is in a world, its prefab indexes it and cannot change.
   */
  SetPrefabName(name: string): void {
    if (this.inEnts && name !== this.prefab) {
      throw new Error(`${this.prefab} is in a world: its prefab name cannot change to ${name}`);
    }
    (this as { prefab: string }).prefab = name;
    // Not ported (Lua 816-817): self.entity:SetPrefabName(name), the engine's debug name, and self.name from
    // STRINGS.NAMES; there is no display-name field.
  }
  /** The PrefabEntityManager that spawns or tracks the entity has put it in Ents, where TheSim finds it. */
  EnterEnts(): void {
    this.inEnts = true;
  }

  /**
   * EntityScript:GetCurrentPlatform: the parent's platform, else the entity's own, which walkableplatform's
   * SetEntitiesOnPlatform gives it at the end of the frame it comes to stand there.
   */
  GetCurrentPlatform(): PlatformEntity | undefined {
    // Lua 1833-1834
    return (this.parent instanceof PrefabInstance ? this.parent.GetCurrentPlatform() : undefined) ?? this.platform;
  }

  /** inst.platform: the platform this entity follows. */
  private platform?: PlatformEntity;
  /** inst.platformfollowers: the entities `setPosition` and `setRotation` carry along with this one. */
  private platformfollowers?: Set<PrefabInstance>;

  /** EntityScript:RemovePlatformFollower: `child` stays where it is and no longer moves with this entity. */
  RemovePlatformFollower(child: PrefabInstance): void {
    // Lua 912
    if (child.platform !== (this as unknown)) {
      // Lua 913
      return;
    }
    // Lua 916, 920
    child.platform = undefined;
    // Lua 917-918
    this.platformfollowers?.delete(child);
    // Not ported (Lua 922-924): OnRemovePlatformFollower, which only abysspillar sets.
    // if self.OnRemovePlatformFollower then
    //     self:OnRemovePlatformFollower(child)
    // end
  }

  /**
   * EntityScript:AddPlatformFollower: `child` leaves its old platform and moves with this one. entity:SetPlatform, which
   * makes the engine carry it, is `setPosition` and `setRotation` moving `platformfollowers`.
   */
  AddPlatformFollower(child: PrefabInstance): void {
    // Lua 928
    child.parent = undefined;
    // Lua 930-932
    child.platform?.RemovePlatformFollower(child);
    // Lua 934, 940
    child.platform = this as unknown as PlatformEntity;
    // Lua 935-939
    (this.platformfollowers ??= new Set()).add(child);
    // Not ported (Lua 942-944): OnAddPlatformFollower, which only abysspillar sets.
    // if self.OnAddPlatformFollower then
    //     self:OnAddPlatformFollower(child)
    // end
  }

  /**
   * EntityScript:IsOnValidGround (Lua 1814-1816): TheWorld.Map:IsVisualGroundAtPoint under the entity.
   */
  IsOnValidGround(): boolean {
    return TheWorld.Map.IsVisualGroundAtPoint(this.position.x, this.position.y, this.position.z);
  }

  /** EntityScript:IsOnPassablePoint (Lua 1851-1854): TheWorld.Map:IsPassableAtPoint under the entity. */
  IsOnPassablePoint(include_water = false, floating_platforms_are_not_passable = false): boolean {
    const { x, y, z } = this.position;
    return TheWorld.Map.IsPassableAtPoint(x, y, z, include_water, floating_platforms_are_not_passable);
  }

  /**
   * EntityScript:GetCurrentTileType: the tile under the entity and its GetTileInfo. Off land, the highest tile id among
   * the neighbours the entity is within a sixth of a tile of.
   */
  GetCurrentTileType(): readonly [tile: number, tileinfo: TileInfo | undefined] {
    // Lua 1844
    const map = TheWorld.Map;
    // Lua 1845-1848
    const { x: ptx, z: ptz } = this.position;
    const [tilecenter_x, , tilecenter_z] = map.GetTileCenterPoint(ptx, 0, ptz);
    const [tx, ty] = map.GetTileCoordsAtPoint(ptx, 0, ptz);
    let actual_tile = map.GetTile(tx, ty);

    // Lua 1851
    if (!isLandTile(actual_tile)) {
      // Lua 1852-1853: TILE_SCALE is a tile's side.
      const xpercent = (tilecenter_x - ptx) / TILE_SIZE;
      const ypercent = (tilecenter_z - ptz) / TILE_SIZE;

      // Lua 1855-1858
      const x_min = xpercent > 0.166 ? -1 : 0;
      const x_max = xpercent < -0.166 ? 1 : 0;
      const y_min = ypercent > 0.166 ? -1 : 0;
      const y_max = ypercent < -0.166 ? 1 : 0;

      // Lua 1863-1872
      for (let x = x_min; x <= x_max; x++) {
        for (let y = y_min; y <= y_max; y++) {
          const tile = map.GetTile(tx + x, ty + y);
          if (tile > actual_tile) {
            actual_tile = tile;
          }
        }
      }
    }

    // Lua 1875
    return [actual_tile, GetTileInfo(actual_tile)];
  }

  private addTask(delay: number, period: number | undefined, fn: (inst: this) => void): EntityTask {
    const tasks = (this.pendingtasks ??= new Set());
    // task_finish: a finished or cancelled task leaves inst.pendingtasks.
    const task = new EntityTask(
      delay,
      period,
      () => fn(this),
      done => this.pendingtasks?.delete(done),
    );
    tasks.add(task);
    return task;
  }

  /** The body the binding keeps for `physics` while it is in the world: none while asleep, a new one after each wake. */
  get physicsBody(): CANNON.Body | undefined {
    return this.physicsBinding?.body;
  }

  /** Hands `physics` to the host world; `ground` is the collider's origin when the model is drawn above it. */
  bindPhysics(
    world: CANNON.World,
    ground: () => Vector3Like = () => this.position,
    followBody = false,
    followHeight = false,
  ): void {
    if (this.physicsBinding || this.lifecycle.value === 'removed') {
      return;
    }
    this.physicsBinding = bindPhysics(
      world,
      this.physics,
      ground,
      this.transform,
      followBody
        ? (x, z, bodyHeight) => {
            // A body on the ground settles a little into it; one that rests there is at y 0.
            const y = !followHeight ? this.position.y : bodyHeight < GROUND_CONTACT_HEIGHT ? 0 : bodyHeight;
            if (x !== this.position.x || y !== this.position.y || z !== this.position.z) {
              this.setPosition(x, y, z);
            }
          }
        : undefined,
      this,
      this.status,
    );
  }

  /** EntityScript:GetPositionAdjacentTo: the point `distance` world units from the target, towards this entity. */
  GetPositionAdjacentTo(target: Pick<PrefabInstance, 'getPosition'>, distance: number): Vector3 {
    const p2 = target.getPosition();
    return this.getPosition().clone().sub(p2).normalize().multiplyScalar(distance).add(p2);
  }

  /** EntityScript:GetPhysicsRadius(default), in world units. */
  getPhysicsRadius(): number;
  getPhysicsRadius<T extends number | undefined>(fallback: T): number | T;
  getPhysicsRadius(...args: [fallback?: number]): number | undefined {
    const radius = this.physicsRadiusOverride ?? this.physicsState?.GetRadius();
    if (radius !== undefined) {
      return radius * WORLD_SCALE;
    }
    // An explicit undefined asks whether the inst has a body at all.
    return args.length === 0 ? 0 : args[0];
  }

  /** inst:HasTag: the entity's own tags and those its components derive from their state. */
  hasTag(tag: string): boolean {
    return this.tags.value.has(tag);
  }
  addTag(tag: string): void {
    const tags = this.tagState.own;
    if (!tags.has(tag)) {
      this.tagState.own = new Set(tags).add(tag);
    }
  }
  removeTag(tag: string): void {
    const tags = this.tagState.own;
    if (!tags.has(tag)) {
      return;
    }
    const next = new Set(tags);
    next.delete(tag);
    this.tagState.own = next;
  }
  /** EntityScript:AddOrRemoveTag. */
  AddOrRemoveTag(tag: string, condition: boolean): void {
    if (condition) {
      this.addTag(tag);
    } else {
      this.removeTag(tag);
    }
  }
  /** EntityScript:HasTags (HasAllTags): every one of the tags. */
  HasTags(tags: readonly string[]): boolean {
    return tags.every(tag => this.hasTag(tag));
  }
  /** EntityScript:HasOneOfTags (HasAnyTag): at least one of the tags. */
  HasOneOfTags(tags: readonly string[]): boolean {
    return tags.some(tag => this.hasTag(tag));
  }
  /** The current tags, own ones first in the order they were added, then the components' derived ones. */
  listTags(): readonly string[] {
    return Object.freeze([...this.tags.value]);
  }
  /** addComponent's registration of a component that derives tags, until the returned stop. */
  addTagSource(source: DerivedTags): () => void {
    return this.tagState.addSource(source);
  }

  /** Whether the entity's tile is in the ticking area; the entity is awake while it is and the entity is not in limbo. */
  private tileAwake = true;
  /** inst.inlimbo: set by RemoveFromScene, cleared by ReturnToScene. */
  get inlimbo(): boolean {
    return this.hasTag('INLIMBO');
  }

  /** EntityScript:IsAsleep: the entity's tile is outside the ticking area or it is in limbo. */
  IsAsleep(): boolean {
    return this.status.value === 'asleep';
  }

  /** The entity's tile enters or leaves the ticking area, which sleeps or wakes it; a removed entity stays removed. */
  setActive(active: boolean): void {
    const changed = active !== this.tileAwake;
    this.tileAwake = active;
    this.syncAwake();
    if (changed && this.inlimbo) {
      this.forEachComponent(component => (active ? component.OnLimboWake?.() : component.OnLimboSleep?.()));
    }
  }

  /** EntityScript:RemoveFromScene: INLIMBO, hidden with its art and minimap icon, then `enterlimbo`. */
  RemoveFromScene(): void {
    if (this.isRemoved || this.tagState.own.has('INLIMBO')) {
      return;
    }
    this.addTag('INLIMBO');
    this.DynamicShadow?.Enable(false);
    this.minimap.SetEnabled(false);
    // entity:RemoveFromScene takes the body out of the physics world.
    if (this.physicsState?.json.value) {
      this.physicsState.SetActive(false);
    }
    this.syncAwake();
    this.sg?.Stop?.();
    this.PushEvent('enterlimbo');
  }

  /** EntityScript:ReturnToScene: shown again where its tile lets it wake, then `exitlimbo`. */
  ReturnToScene(): void {
    if (this.isRemoved || !this.tagState.own.has('INLIMBO')) {
      return;
    }
    this.removeTag('INLIMBO');
    this.DynamicShadow?.Enable(true);
    this.minimap.SetEnabled(true);
    if (this.physicsState?.json.value) {
      this.physicsState.SetActive(true);
    }
    this.syncAwake();
    this.sg?.Start?.();
    this.PushEvent('exitlimbo');
  }

  private syncAwake(): void {
    if (this.lifecycle.value === 'removed') {
      return;
    }
    const awake = this.tileAwake && !this.tagState.own.has('INLIMBO');
    if (!awake) {
      this.sprite.settleUndrawn();
    }
    this.lifecycle.set(awake ? 'active' : 'asleep');
    this.dispatchSleepWake();
  }

  /** inst.OnEntitySleep(inst): the prefab's own handler, after `entitysleep` and before the brain and components sleep. */
  OnEntitySleep?(inst: this): void;
  /** inst.OnEntityWake(inst): the prefab's own handler, after `entitywake` and before the brain and components wake. */
  OnEntityWake?(inst: this): void;
  /**
   * inst.CanMouseThrough(inst): input.lua asks the entity under the mouse whether it lets the mouse through to the next
   * one. Lua reaches ThePlayer's action picker; here the asking picker is passed in.
   */
  CanMouseThrough?(
    inst: this,
    picker: import('./mouseTargets').MouseThroughPicker,
  ): import('./mouseTargets').MouseThrough | undefined;
  /** Whether the last dispatch woke the entity; undefined until the engine first finds a new entity awake or asleep. */
  private dispatchedAwake?: boolean;

  /** The engine calls OnEntitySleep / OnEntityWake once each time the entity's status crosses between active and asleep. */
  private dispatchSleepWake(): void {
    const status = this.status.value;
    if (status === 'removed' || this.removing || (status === 'active') === this.dispatchedAwake) {
      return;
    }
    this.dispatchedAwake = status === 'active';
    if (this.dispatchedAwake) {
      this.EntityWake();
    } else {
      this.EntitySleep();
    }
  }

  /**
   * mainfunctions.lua OnEntitySleep, in its order: `entitysleep`, inst.OnEntitySleep, the brain is dropped, the
   * stategraph hibernates, then each component's OnEntitySleep. The entity is already asleep (IsAsleep) throughout.
   */
  private EntitySleep(): void {
    this.PushEvent('entitysleep');
    this.OnEntitySleep?.(this);
    this.disableBrain();
    this.sg?.Hibernate?.();
    this.forEachComponent(component => component.OnEntitySleep?.());
  }

  /**
   * mainfunctions.lua OnEntityWake, in its order: `entitywake`, inst.OnEntityWake, a new brain and the stategraph's
   * wake unless the entity is in limbo, then each component's OnEntityWake. The entity is already awake throughout.
   */
  private EntityWake(): void {
    this.PushEvent('entitywake');
    this.OnEntityWake?.(this);
    if (!this.inlimbo) {
      this.enableBrain();
      this.sg?.Wake?.();
    }
    this.forEachComponent(component => component.OnEntityWake?.());
  }

  /** `for k, v in pairs(inst.components)`: each component still on the entity when its turn comes, until it is removed. */
  private forEachComponent(fn: (component: SleepingComponent) => void): void {
    for (const [name, component] of Object.entries(this.components)) {
      if (this.isRemoved) {
        return;
      }
      if (component !== null && typeof component === 'object' && Reflect.get(this.components, name) === component) {
        fn(component);
      }
    }
  }

  /** inst.OnRemoveEntity(inst): the prefab's own teardown, after its components' and its children's. */
  OnRemoveEntity?(inst: this): void;

  /** EntityScript:AddChild: `child` leaves its old parent, is parented here and is removed with this entity. */
  AddChild(child: EventEntity): void {
    child.parent?.RemoveChild(child);
    child.parent = this;
    (this.childSet ??= new Set()).add(child);
    child.entityParent = this;
  }

  /** EntityScript:RemoveChild. */
  RemoveChild(child: EventEntity): void {
    child.parent = undefined;
    this.childSet?.delete(child);
    child.entityParent = undefined;
  }

  /**
   * EntityScript:Remove, in its order: it leaves its parent, pushes `onremove`, then both sides of its event callbacks and
   * its pending tasks go, then its components' OnRemoveEntity, its children, inst.OnRemoveEntity, and it stops persisting.
   * It is valid until it retires last, taking the entities parented to it with entity:SetParent.
   */
  remove(): void {
    if (this.removing || this.lifecycle.value === 'removed') {
      return;
    }
    this.removing = true;
    this.parent?.RemoveChild(this);
    // Lua 1710-1712
    this.platform?.RemovePlatformFollower(this as unknown as PrefabInstance);
    this.PushEvent('onremove');
    this.RemoveAllEventCallbacks();
    this.CancelAllPendingTasks();
    // The engine's MiniMapEntity goes with the entity; what lists it unsubscribes among the removal handlers below.
    this.minimap.SetEnabled(false);
    // addComponent registers each component's OnRemoveEntity here, beside the prefab's other teardown, in order.
    for (const remove of this.removalHandlers) {
      remove();
    }
    this.removalHandlers.clear();
    // entityscript.lua 1735-1740: the entity leaves the updating entities.
    if (this.updatecomponents) {
      this.updatecomponents = undefined;
      UpdatingEnts.delete(this);
    }
    NewUpdatingEnts.delete(this);
    // entityscript.lua 1748-1752: remove the entity from both wall-update sets.
    if (this.wallupdatecomponents) {
      this.wallupdatecomponents = undefined;
      WallUpdatingEnts.delete(this);
    }
    NewWallUpdatingEnts.delete(this);
    const children = this.childSet;
    this.childSet = undefined;
    for (const child of children ?? []) {
      child.parent = undefined;
      child.remove();
    }
    this.OnRemoveEntity?.(this);
    this.persists = false;
    // entity:Retire
    this.engineParent?.engineChildren?.delete(this);
    const engineChildren = this.engineChildren;
    this.engineChildren = undefined;
    for (const child of engineChildren ?? []) {
      child.remove();
    }
    // mainfunctions.lua OnRemoveEntity: BrainManager:OnRemoveEntity, then SGManager:OnRemoveEntity, where the
    // stategraph no longer runs; inst.sg stays readable, as in the source.
    BrainManager.OnRemoveEntity(this);
    this.sg?.dispose?.();
    this.removedState.set(true);
    this.lifecycle.set('removed');
    this.releaseStatus?.();
    this.physicsBinding?.dispose();
    this.transform.dispose();
    // inst.tags stays live: an item's runtime components still remove their tags after this. It only reads the
    // entity's and its components' own signals, so it goes with them.
  }

  /** Entity-owned components and logical controllers stop when the inst is permanently removed. */
  onRemove(remove: () => void): () => void {
    if (this.removing || this.lifecycle.value === 'removed') {
      remove();
      return () => {};
    }
    this.removalHandlers.add(remove);
    return () => {
      this.removalHandlers.delete(remove);
    };
  }
}

/** The display's model can be looked up without storing its logical entity in userData. */
export type AnyPrefabInstance = PrefabInstance<ArchiveSpriteCommands, object>;
// conventions-allow model-keyed-state: the one model → instance lookup prefabInstance(model) is, instead of userData.
const instancesByModel = new WeakMap<Object3D, AnyPrefabInstance>();

/** Bind the display's model to its logical entity; metadata remains on the instance. */
export function bindInstance(model: Object3D, instance: AnyPrefabInstance): void {
  if (model !== instance.transform.model) {
    throw new Error('Display must use the prefab transform root');
  }
  instancesByModel.set(model, instance);
  instance.onRemove(watchMiniMapEntity(instance));
}

export function prefabInstance<Instance extends AnyPrefabInstance = PrefabInstance<ArchiveSpriteCommands>>(
  model: Object3D | null | undefined,
): Instance | undefined {
  return (model ? instancesByModel.get(model) : undefined) as Instance | undefined;
}

/** A new entity and the display that borrows its transform root. */
/**
 * The first clip drawn by a display. `instance` reuses a logical entity, including its identity, components, tags,
 * events and sprite declarations; creating another ground display does not create another logical entity.
 */
export type EntityClip<Instance extends PrefabInstance<SpriteState, object> = PrefabInstance> = ConstructorParameters<
  typeof SpriteState
>[0] & { readonly instance?: Instance };

function entityInstance<Instance extends PrefabInstance<SpriteState, object>>(
  prefab: string,
  clip: EntityClip<Instance>,
  ownerStatus: ReadonlySignal<PrefabStatus> | undefined,
): Instance {
  if (clip.instance) {
    if (clip.instance.isRemoved || clip.instance.prefab !== prefab) {
      throw new Error('Cannot display a removed or different prefab instance');
    }
    // Whose child an entity is belongs to the entity, not to one presentation of it.
    if (ownerStatus) {
      throw new Error('Cannot give an existing prefab instance an owner');
    }
    clip.instance.sprite.resetPresentation(clip);
    return clip.instance;
  }
  return new PrefabInstance(prefab, new SpriteState(clip), undefined, ownerStatus) as Instance;
}

/** A new entity drawn with a shared archive sprite; `clip.held` is a one-shot clip that rests on its last frame. */
export function createArchiveEntity<Instance extends PrefabInstance<SpriteState, object> = PrefabInstance>(
  prefab: string,
  archive: ArchiveSpriteSource,
  clip: EntityClip<Instance>,
  name?: string,
  initialize?: (instance: Instance) => void,
  ownerStatus?: ReadonlySignal<PrefabStatus>,
): { instance: Instance; display: PrefabDisplay } {
  const instance = entityInstance(prefab, clip, ownerStatus);
  initialize?.(instance);
  return { instance, display: createArchiveDisplay(instance, archive, name) };
}

/** Present an initialized prefab without resetting the sprite declarations made by its factory. */
export function createArchiveDisplay(
  instance: PrefabInstance<SpriteState, object>,
  archive: ArchiveSpriteSource,
  name?: string,
): PrefabDisplay {
  const display = new PrefabDisplay({
    root: instance.transform.model,
    name,
    art: { archive },
    sprite: instance.sprite,
    light: instance.light,
    facing: instance.transform.facing,
  });
  bindInstance(display.model, instance);
  return display;
}

/** Transform-only prefab with the same entity-owned root and display lifecycle; a billboard display turns its visual to the camera. */
/**
 * mainfunctions.lua CreateEntity(): an entity with no prefab name until spawning calls SetPrefabName, whose Transform
 * is its root and whose AnimState faces the camera (the engine's default orientation) with no animation playing yet.
 * The prefab fn's SetBank / SetBuild / PlayAnimation give it its art. Not ported: the `name` argument, the entity's
 * display name, which PrefabInstance does not have.
 *
 * `world` is the Lua's global TheWorld, bound at once so that what the fn calls finds it in `inst.worldServices`. Without
 * it the entity has no world until BindWorld.
 */
export function CreateEntity(world?: Partial<PrefabWorldContext>): PrefabInstance {
  const inst = new PrefabInstance('', new SpriteState({ name: '', none: true, billboard: true }));
  if (world) {
    inst.BindWorld(world);
  }
  return inst;
}

export function createEmptyEntity<Instance extends PrefabInstance<SpriteState, object> = PrefabInstance>(
  prefab: string,
  ownerStatus?: ReadonlySignal<PrefabStatus>,
  { billboard = false, instance: original }: { billboard?: boolean; instance?: Instance } = {},
): { instance: Instance; display: PrefabDisplay } {
  const instance = entityInstance(prefab, { name: '', billboard, instance: original }, ownerStatus);
  const display = new PrefabDisplay({
    root: instance.transform.model,
    name: prefab,
    art: { empty: true },
    sprite: instance.sprite,
    light: instance.light,
    facing: instance.transform.facing,
  });
  bindInstance(display.model, instance);
  return { instance, display };
}

/**
 * The global POPULATING: true while a saved entity's SetPersistData runs, so the callbacks its components' OnLoad
 * call settle into their pose instead of playing a transition.
 */
export let POPULATING = false;

/** Runs `load` with POPULATING set to `populating`: the part of a saved entity's load that its prefab finishes later. */
export function RunPopulating(populating: boolean, load: () => void): void {
  const wasPopulating = POPULATING;
  POPULATING = populating;
  try {
    load();
  } finally {
    POPULATING = wasPopulating;
  }
}

/**
 * PopulateWorld's post pass, once every saved entity of the load exists: each one's EntityScript:LoadPostPass with
 * its own record, in load order, under POPULATING. An entity its OnLoad already removed is skipped.
 */
export function LoadPostPass(newents: ReadonlyMap<string, NewEnt>): void {
  const lookup: NewEnts = id => newents.get(id)?.entity;
  const wasPopulating = POPULATING;
  POPULATING = true;
  try {
    for (const { entity, data } of newents.values()) {
      if (!entity.isRemoved) {
        entity.LoadPostPass(lookup, data);
      }
    }
  } finally {
    POPULATING = wasPopulating;
  }
}

/** import-whole-skins.py: the skins whose build has every symbol of the prefab's base build. */
const WHOLE_SKINS: Readonly<Record<string, readonly string[]>> = wholeSkins;

/** The `fn` of a prefab definition: Prefab(name, fn, assets)'s constructor. */
export type PrefabEntityFn<Instance> = (position: ReadonlyVector3, sprites: SpriteResources) => Instance;

/** What every prefab definition declares, whichever art it is drawn with. */
interface PrefabEntityCommon<Instance extends PrefabInstance<SpriteState, object>> {
  /** Source skin names and their shared build archives; the display loads the selected one. */
  skins?: Readonly<Record<string, string>>;
  /** The symbols a skin build replaces, when it replaces only some of the base build's (OverrideItemSkinSymbol). */
  skinSymbols?: readonly string[];
  /** Symbols the source keeps from the base build under every skin, such as researchlab's FX symbols. */
  baseSymbols?: readonly string[];
  /** Per skin, the animation banks of its archive drawn over the clip's frame, such as researchlab2_pod's pod FX. */
  skinAnimationBanks?: Readonly<Record<string, readonly string[]>>;
  /** How the builds' materials are made (multColour, point filtering), with or without skins. */
  materialOptions?: import('@dontstarve-web/animation/animationAssets').SpriteMaterialOptions;
  /** AnimState:SetRayTestOnBB: the mouse hits the art's bounding box rather than its opaque pixels. */
  rayTestOnBB?: boolean;
  /** False for what is only ever looked at, such as a transient effect: not a mouse target or an entity that queries find. */
  targetable?: boolean;
  /** Transient effects which must draw even outside the ticking area. */
  alwaysActive?: boolean;
  /**
   * What other prefabs spawn, as fx.lua's effects or a staff's star: its art loads with each prefab whose Lua names it,
   * as the engine loads a Prefab's `prefabs` with it, so that it is drawn from the frame it is spawned; its archives
   * are downloaded before play.
   */
  loadsWithDependents?: boolean;
  /**
   * Make*Physics(inst, radius, height) in DST units, or `{ declared: true }` when fn already called its Make*Physics;
   * the body is bound when the world has physics.
   */
  physics?: (
    | { make(inst: Instance, radius: number, height?: number): unknown; radius: number; height?: number }
    | { readonly declared: true }
  ) & {
    /** Use the moving body’s ground position for the entity's transform. */
    followBody?: boolean;
    /** With followBody, its height too: a flyer whose motor lifts it off the ground or lands it. */
    followHeight?: boolean;
  };
  /** MiniMapEntity:SetIcon. */
  minimapIcon?: string;
  /** Runs once the entity has its position and saved state, for what the source starts from there. */
  onSpawned?(instance: Instance): void;
}

/** The art fields, of which a definition declares at most one; the others are absent. */
interface NoArt {
  assets?: never;
  assetOptions?: never;
}

/**
 * Archive art: a shared archive sprite in the world's resources. An entity whose bank or build depends on its state
 * declares them itself with `inst.AnimState` SetBank / SetBuild in fn or OnLoad, as in Lua; the display then draws that
 * bank and build, with the rest of `assets` (its extra builds, hidden layers and symbols).
 */
interface ArchiveArt<Instance extends PrefabInstance<SpriteState, object>>
  extends Omit<NoArt, 'assets' | 'assetOptions'> {
  /** `sprites` is the world's shared resource cache, for the sources of the fx children the prefab draws; declaring one performs no IO. */
  fn(position: ReadonlyVector3, sprites: SpriteResources): Instance;
  assets: Parameters<SpriteResources['archive']>[0];
  /** How the display builds this art's sprites, such as a plant's instanced batches. */
  assetOptions?: Parameters<SpriteResources['archive']>[1];
}

type ArchiveDefinition = Parameters<SpriteResources['archive']>[0];

/**
 * The shared archive for the bank and build the entity declared with AnimState SetBank / SetBuild: every ANIM asset it
 * declared, as the engine finds the bank's clips in any of them, its build in place of the definition's first one, and
 * the definition's other builds, layers and symbols. Without a declaration the definition's own archive.
 */
function declaredArchive(assets: ArchiveDefinition, declared: SpriteSourceJson | undefined): ArchiveDefinition {
  if (!declared || !('art' in declared)) {
    return assets;
  }
  const [animationArchive, ...extraAnimationArchives] = declared.animationArchives;
  return {
    ...assets,
    animationArchive: animationArchive!,
    extraAnimationArchives,
    bank: declared.bank,
    buildArchives: [declared.buildArchive, ...(declared.fallbackBuilds ?? []), ...assets.buildArchives.slice(1)],
  };
}

/** No assets: only a transform and what the instance declares on it, as FX lights do; nothing to draw or click. */
interface NoArtDefinition<Instance extends PrefabInstance<SpriteState, object>> extends NoArt {
  fn(position: ReadonlyVector3, sprites: SpriteResources): Instance;
}

/** Prefab(name, fn, assets): how one source prefab is built and the archive art its display declares, if any. */
export type PrefabEntityDefinition<Instance extends PrefabInstance<SpriteState, object>> =
  PrefabEntityCommon<Instance> & (ArchiveArt<Instance> | NoArtDefinition<Instance>);

/**
 * The application's shared SpawnPrefab owner and save loop over Ents: one collection and shared texture cache
 * and each entity's display, tile activity and save record. What a prefab is stays in its `fn` and its components.
 * The entities stand on the ground: a position's height is dropped.
 */
export class PrefabEntityManager<Id extends string, Instance extends PrefabInstance<SpriteState, object>>
  implements MapEntities
{
  private readonly resources: SpriteResources;
  private readonly entities = new Set<Instance>();
  /** Entities spawned elsewhere which FindEntities still searches, such as the player. */
  private readonly tracked = new Map<Instance, () => void>();
  private readonly byEntityId = new Map<string, Instance>();
  private readonly byPrefab = new Map<string, Set<Instance>>();
  private disposed = false;
  get isDisposed(): boolean {
    return this.disposed;
  }
  private readonly displays: PrefabDisplayGroup;
  private readonly tickingarea?: TileStateQuery;
  private readonly physicsWorld?: CANNON.World;
  private readonly prefabs: Record<Id, PrefabEntityDefinition<Instance>>;

  /**
   * `displays` is the display-layer owner of the entities' scene membership, injected and disposed by the application.
   * The manager holds the world's Ents: TheSim searches it from now on.
   */
  constructor(
    displays: PrefabDisplayGroup,
    animationBaseUrl: string | undefined,
    world: {
      readonly tickingarea?: TileStateQuery;
      readonly physics?: CANNON.World;
      /** Loads a prefab's sounds (sound.ts LoadPrefabSounds); without it nothing is loaded. */
      readonly loadSounds?: (prefab: string) => void;
    },
    prefabs: Readonly<Record<Id, PrefabEntityDefinition<Instance>>> = {} as Record<
      Id,
      PrefabEntityDefinition<Instance>
    >,
  ) {
    this.displays = displays;
    this.loadSounds = world.loadSounds;
    this.resources = new SpriteResources(animationBaseUrl);
    this.tickingarea = world.tickingarea;
    this.physicsWorld = world.physics;
    this.prefabs = { ...prefabs };
    TheSim.BindEnts(this);
  }

  /** Register source prefab declarations in this world's one collection and resource cache. */
  register(prefabs: Readonly<Record<Id, PrefabEntityDefinition<Instance>>>): void {
    if (this.disposed) {
      throw new Error('Cannot register prefabs after disposal');
    }
    for (const id of Object.keys(prefabs)) {
      if (Object.hasOwn(this.prefabs, id)) {
        throw new Error(`Duplicate prefab: ${id}`);
      }
    }
    Object.assign(this.prefabs, prefabs);
  }

  has(prefabId: string): boolean {
    return Object.hasOwn(this.prefabs, prefabId);
  }
  /** An entity's prefab, which it was spawned by, as one of this manager's registered ids. */
  private registeredId(prefab: string): Id {
    if (!this.isRegistered(prefab)) {
      throw new Error(`Unregistered prefab: ${prefab}`);
    }
    return prefab;
  }
  private isRegistered(prefab: string): prefab is Id {
    return Object.hasOwn(this.prefabs, prefab);
  }

  /** OnLoadPostPass's `newents`: a live entity by its saved entity ID. */
  get(entityId: string): Instance | undefined {
    return this.byEntityId.get(entityId);
  }

  /** The live entities of one prefab, as Ents filtered by prefab, without visiting the others. */
  *instances(prefabId: string): IterableIterator<Instance> {
    for (const instance of this.byPrefab.get(prefabId) ?? []) {
      if (!instance.isRemoved) {
        yield instance;
      }
    }
  }

  /**
   * SpawnPrefab for a caller that needs the prefab's own instance class, such as a prefab spawning its own children:
   * the entity is checked to be one, and a prefab that spawns another class is an error.
   */
  spawnAs<Spawned extends Instance>(
    type: abstract new (...args: never[]) => Spawned,
    prefabId: Id,
    position: ReadonlyVector3,
    saved?: SpawnedRecord,
    skinId?: string,
  ): Spawned {
    return checkedAs(type, prefabId, this.spawn(prefabId, position, saved, skinId));
  }

  /**
   * SpawnPrefab and SetPosition, then SetPersistData of `saved` when the entity keeps an earlier identity and state, such
   * as an item dropped from a container: the entity exists now and its display loads the art.
   */
  spawn(prefabId: Id, position: ReadonlyVector3, saved?: SpawnedRecord, skinId?: string): Instance {
    return this.create(prefabId, position, 0, saved, skinId);
  }

  /** SpawnSaveRecord: a save's `world.entities[prefab]` record, placed where and as it was saved. */
  restore(prefabId: Id, record: EntitySaveRecord): Instance {
    return this.create(prefabId, new Vector3(...record.transform.position), record.transform.rotationY, record);
  }

  private create(
    prefabId: Id,
    position: ReadonlyVector3,
    rotationY: number,
    saved: SpawnedRecord | undefined,
    skinId?: string,
  ): Instance {
    if (this.disposed) {
      throw new Error(`Cannot spawn ${prefabId}: its manager has been disposed`);
    }
    if (![position.x, position.y, position.z].every(Number.isFinite)) {
      throw new RangeError(`Invalid ${prefabId} position`);
    }
    if (!this.has(prefabId)) {
      throw new Error(`Unknown prefab: ${prefabId}`);
    }
    const {
      fn,
      assets,
      assetOptions,
      rayTestOnBB,
      targetable = true,
      physics,
      minimapIcon,
      onSpawned,
      skins,
      skinSymbols,
      baseSymbols,
      skinAnimationBanks,
      alwaysActive,
      materialOptions,
    } = this.prefabs[prefabId];
    // An item whose skin has no art on the ground declares none, and its inst only records the skin.
    if (skinId !== undefined && skins && !skins[skinId]) {
      throw new Error(`Unsupported ${prefabId} skin: ${skinId}`);
    }
    const instance = fn(position, this.resources);
    // SpawnPrefabFromSim: inst:SetPrefabName(inst.prefab or name); an fn that made its entity with CreateEntity() has none.
    instance.SetPrefabName(instance.prefab || prefabId);
    // Its display starts after OnLoad; what OnLoad plays waits for it, which draws or settles it as its art has loaded.
    instance.sprite.bindPendingDisplay();
    instance.EnterEnts();
    if (skins || materialOptions) {
      instance.sprite.setSkinSource({
        art: this.resources.archives,
        archives: skins ?? {},
        materialOptions,
        ...(skinSymbols ? { symbols: skinSymbols } : {}),
        ...(baseSymbols ? { baseSymbols } : {}),
        ...(Object.hasOwn(WHOLE_SKINS, prefabId) ? { wholeSkins: WHOLE_SKINS[prefabId] } : {}),
        ...(skinAnimationBanks ? { animationBanks: skinAnimationBanks } : {}),
      });
    }
    if (physics && 'make' in physics) {
      physics.make(instance, physics.radius, physics.height);
    }
    if (minimapIcon) {
      instance.minimap.SetIcon(minimapIcon);
    }
    bindInstance(instance.transform.model, instance);
    if (rayTestOnBB) {
      instance.rayTestOnBB = true;
    }
    instance.setPosition(position.x, 0, position.z);
    if (rotationY) {
      instance.setSavedRotation(rotationY);
    }
    if (physics && this.physicsWorld) {
      instance.bindPhysics(this.physicsWorld, undefined, physics.followBody, physics.followHeight);
    }
    instance.entityId = saved?.id ?? newItemEntityId();
    if (saved) {
      instance.saveRecord = {
        id: saved.id,
        components: saved.components,
        transform: { position: [position.x, 0, position.z], rotationY },
        ...(saved.skinname === undefined ? {} : { skinname: saved.skinname }),
      };
      // SpawnSaveRecord's SpawnPrefab(record.prefab, record.skinname): the skin is the inst's before SetPersistData.
      if (saved.skinname !== undefined) {
        instance.skinId = saved.skinname;
      }
      const wasPopulating = POPULATING;
      POPULATING = true;
      try {
        instance.SetPersistData(saved.components);
      } finally {
        POPULATING = wasPopulating;
      }
    }
    if (skinId !== undefined) {
      instance.skinId = skinId;
    }
    onSpawned?.(instance);
    // OnLoad may replace the entity, as a burnt tree turns to ash: a removed one gets no display or registration.
    if (instance.isRemoved) {
      return instance;
    }
    // The display starts once fn, OnLoad and onSpawned have declared the entity's clip and its AnimState SetBank /
    // SetBuild, so its first sprite is drawn from the bank and build the entity is in, from its first frame.
    const declared = instance.sprite.sprite.value.source;
    const archive = assets && declaredArchive(assets, declared);
    const art: PrefabDisplayArt = archive
      ? { archive: this.resources.archive(archive, assetOptions), declares: archive !== assets ? declared : undefined }
      : { empty: true };
    const stopActivity = watchTileActivity(
      instance.transform.model,
      alwaysActive ? undefined : this.tickingarea,
      active => instance.setActive(active),
    );
    if (instance.isRemoved) {
      stopActivity();
      return instance;
    }
    try {
      this.displays.add({
        root: instance.transform.model,
        name: prefabId,
        art,
        sprite: instance.sprite,
        light: instance.light,
        facing: instance.transform.facing,
      });
    } catch (error) {
      stopActivity();
      throw error;
    }
    if (assets && targetable) {
      registerActionEntity(instance);
    }
    this.entities.add(instance);
    const entityId = String(instance.entityId);
    this.byEntityId.set(entityId, instance);
    let ofPrefab = this.byPrefab.get(prefabId);
    if (!ofPrefab) {
      this.byPrefab.set(prefabId, (ofPrefab = new Set()));
    }
    ofPrefab.add(instance);
    const stopIndex = this.index(instance);
    instance.onRemove(() => {
      stopActivity();
      stopIndex();
      this.entities.delete(instance);
      ofPrefab.delete(instance);
      if (this.byEntityId.get(entityId) === instance) {
        this.byEntityId.delete(entityId);
      }
    });
    return instance;
  }

  /** The spatial hash FindEntities reads, kept current by each entity's position writes. */
  private readonly grid = new EntityGrid<Instance>();
  private readonly revision = createSignal(0);
  /** Changes to what FindEntities can return: an entity joining or leaving Ents, or a tag change. Moves are not included. */
  readonly entitiesChanged = readonlySignal(this.revision);
  private readonly changed = () => {
    this.revision.set(this.revision.value + 1);
  };
  private index(instance: Instance): () => void {
    this.grid.insert(instance);
    const stopMoved = instance.transform.onMoved(() => {
      // inventoryitem.lua 347-350: the held item's world position is its holder's, including in a backpack.
      if (this.grid.move(instance) && instance.children) {
        for (const child of instance.children) {
          child.transform.parentMoved();
        }
      }
    });
    const stopTags = createRenderEffect(() => {
      instance.tags.get();
      untrack(this.changed);
    });
    const stopAssets = this.loadAssetsWhenAwake(instance);
    return () => {
      stopMoved();
      stopTags();
      stopAssets();
      this.grid.remove(instance);
      this.changed();
    };
  }

  /** Prefabs whose assets this world has asked for: once one entity of a prefab wakes, the rest need not listen. */
  private readonly awakePrefabs = new Set<string>();
  private readonly loadSounds?: (prefab: string) => void;

  /**
   * A prefab's assets load when the first of its entities is active, near enough to be seen and heard soon, or is held
   * by an active grand owner (inventoryitem:GetGrandOwner): a held item sleeps in limbo, yet its holder can use it at
   * once. Its sounds load then, and with them the art of what its Lua names and spawns (a book's fx), as the engine
   * loads a Prefab's `prefabs` with it.
   */
  private loadAssetsWhenAwake(instance: Instance): () => void {
    return createRenderEffect(() => {
      if (this.awakePrefabs.has(instance.prefab)) {
        return;
      }
      const owner = (instance.components as PrefabComponents).inventoryitem?.GetGrandOwner();
      const awake =
        instance.status.get() === 'active' || (owner instanceof PrefabInstance && owner.status.get() === 'active');
      if (awake) {
        this.awakePrefabs.add(instance.prefab);
        untrack(() => {
          this.loadSounds?.(instance.prefab);
          this.loadDependentArt(instance.prefab);
        });
      }
    });
  }

  /** Prefabs whose dependencies have been visited for art to load. */
  private readonly visitedDependencies = new Set<string>();

  /**
   * Loads the art of each registered prefab that loads with its dependents among the prefab's, and theirs in turn; the
   * scene loads the player's character's this way, as the player is not one of this world's entities.
   */
  loadDependentArt(prefab: string): void {
    const pending = [prefab];
    for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
      if (this.visitedDependencies.has(name)) {
        continue;
      }
      this.visitedDependencies.add(name);
      for (const dependency of PrefabDependencies(name)) {
        if (this.isRegistered(dependency) && this.prefabs[dependency].loadsWithDependents) {
          void this.preloadArt(dependency);
        }
        pending.push(dependency);
      }
    }
  }

  /**
   * Loads a registered prefab's archive art ahead of its first spawn, so that it is drawn from the frame it is spawned;
   * settles once loaded, or at once without archive art. One that loads with its dependents loads so as they wake.
   */
  preloadArt(prefab: Id): Promise<void> {
    const definition = this.prefabs[prefab];
    if (!definition.assets) {
      return Promise.resolve();
    }
    const archive = this.resources.archive(definition.assets, definition.assetOptions);
    return archive.preload?.({ withoutBaseBuild: false }) ?? Promise.resolve();
  }

  /**
   * Downloads the archives of every registered prefab that loads with its dependents, before play: loading one as a
   * dependent wakes then waits on no request.
   */
  prefetchDependentArt(): void {
    this.resources.archives.prefetch(this.dependentArchives());
  }

  private dependentArchives(): string[] {
    const archives = new Set<string>();
    for (const definition of Object.values<PrefabEntityDefinition<Instance>>(this.prefabs)) {
      if (definition.loadsWithDependents && definition.assets) {
        const { animationArchive, extraAnimationArchives = [], buildArchives } = definition.assets;
        for (const archive of [animationArchive, ...extraAnimationArchives, ...buildArchives]) {
          archives.add(archive);
        }
      }
    }
    return [...archives];
  }

  /**
   * Put an entity this manager did not spawn, such as the player, in the Ents that FindEntities searches.
   * It is not saved or looked up by entity ID here: its owner keeps those, and it leaves when it is removed.
   */
  track(instance: Instance): void {
    if (this.disposed) {
      throw new Error(`Cannot track ${instance.prefab}: its manager has been disposed`);
    }
    if (instance.isRemoved || this.entities.has(instance) || this.tracked.has(instance)) {
      return;
    }
    const stopIndex = this.index(instance);
    this.tracked.set(instance, stopIndex);
    instance.EnterEnts();
    instance.onRemove(() => {
      this.tracked.get(instance)?.();
      this.tracked.delete(instance);
    });
  }

  /**
   * TheSim:FindEntities(x, y, z, radius, musttags, canttags, mustoneoftags): every valid entity, awake or asleep,
   * within `radius`, nearest first. As in the engine nothing else is left out: the querying entity and INLIMBO
   * entities are returned unless the caller excludes them, as the source does with `v ~= inst` and its cant tags.
   */
  FindEntities(
    x: number,
    y: number,
    z: number,
    radius: number,
    mustTags: readonly string[] = [],
    cantTags: readonly string[] = [],
    oneOfTags: readonly string[] = [],
  ): Instance[] {
    if (!Number.isFinite(radius) || radius < 0) {
      throw new RangeError('Invalid entity query radius');
    }
    // A world being disposed has nothing left to find: removal handlers (a sinking platform's) then touch no entity.
    if (this.disposed || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      return [];
    }
    const position = { x, y, z };
    const radiusSquared = radius * radius;
    const found: { entity: Instance; distanceSquared: number }[] = [];
    this.grid.visit(position, radius, entity => {
      if (entity.isRemoved) {
        return;
      }
      const distanceSquared = entity.getPosition().distanceToSquared(position);
      if (!(distanceSquared <= radiusSquared)) {
        return;
      }
      if (
        mustTags.some(tag => !entity.hasTag(tag)) ||
        cantTags.some(tag => entity.hasTag(tag)) ||
        (oneOfTags.length > 0 && !oneOfTags.some(tag => entity.hasTag(tag)))
      ) {
        return;
      }
      found.push({ entity, distanceSquared });
    });
    return found.sort((a, b) => a.distanceSquared - b.distanceSquared).map(({ entity }) => entity);
  }

  animationArchive(prefab: string): string | undefined {
    return this.isRegistered(prefab) ? this.prefabs[prefab].assets?.animationArchive : undefined;
  }

  /** TheSim:FindFirstEntityWithTag: an entity anywhere in the world, awake or asleep. */
  FindFirstEntityWithTag(tag: string): Instance | undefined {
    for (const ents of [this.entities, this.tracked.keys()]) {
      for (const entity of ents) {
        if (!entity.isRemoved && entity.hasTag(tag)) {
          return entity;
        }
      }
    }
    return undefined;
  }

  /** Map:GetEntitiesOnTileAtPoint: every entity whose position is on the tile under `position`. */
  GetEntitiesOnTileAtPoint(position: ReadonlyVector3): Instance[] {
    const col = Math.floor(position.x / TILE_SIZE),
      row = Math.floor(position.z / TILE_SIZE);
    const center = { x: (col + 0.5) * TILE_SIZE, z: (row + 0.5) * TILE_SIZE };
    const found: Instance[] = [];
    this.grid.visit(center, TILE_SIZE / 2, entity => {
      const at = entity.getPosition();
      if (!entity.isRemoved && Math.floor(at.x / TILE_SIZE) === col && Math.floor(at.z / TILE_SIZE) === row) {
        found.push(entity);
      }
    });
    return found;
  }

  /** The awake entities' displays, as the display group lists those in the scene. */
  get renderEntities() {
    return this.displays.renderEntities;
  }

  /**
   * The save loop's `persists` and GetParent checks, and GetSaveRecord. A held inst is its holder's child
   * (OnPutInInventory's AddChild and RemoveFromScene), so its holder saves it; one that prophider.lua hides has none.
   */
  exportRecords(): { prefabId: Id; record: EntitySaveRecord }[] {
    return [...this.entities]
      .filter(entity => entity.persists && !entity.entityParent && (!entity.inlimbo || hiddenByProp(entity)))
      .map(entity => ({
        prefabId: this.registeredId(entity.prefab),
        record: {
          id: String(entity.entityId),
          transform: {
            position: [entity.position.x, 0, entity.position.z],
            rotationY: entity.transform.model.rotation.y,
          },
          components: entity.GetPersistData(),
          // EntityScript:GetSaveRecord's record.skinname, whatever the entity.
          ...(entity.skinId === undefined ? {} : { skinname: entity.skinId }),
        },
      }));
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const entity of [...this.entities]) {
      entity.remove();
    }
    // A tracked entity belongs to its own owner, which removes it; it only leaves this index.
    for (const stopIndex of [...this.tracked.values()]) {
      stopIndex();
    }
    this.tracked.clear();
    this.grid.clear();
    // Every entity's display is released above, before the shared resources.
    this.resources.dispose();
  }
}
