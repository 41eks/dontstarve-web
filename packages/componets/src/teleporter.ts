import { createMemo, createSignal, readonlySignal, type ReadonlySignal } from '@dontstarve-web/signals';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { NO_TAGS, type DerivedTags } from './derivedTags';
import type { LuaFn } from './luaFn';
import { FindWalkableOffset } from '../../behaviours/src/simutil';
import { dstUnitsToWorld } from '../../animation/src/units';
import { IsPointNearHole } from '../../prefab/src/mapEntities';
import type { EntityQuery } from '../../prefab/src/prefabInstance';
import type { TurfMap } from '../../prefab/src/turfMap';
import type { WorldMigratorShard } from './worldmigrator';
import { Vector3 } from 'three';

/** The cancellable task inst:DoTaskInTime returns. */
interface Task {
  Cancel(): void;
}

/** An entity a teleporter moves: Physics:Teleport (or Transform:SetPosition) to the destination. */
export interface TeleporterTraveller {
  isValid(): boolean;
  hasTag(tag: string): boolean;
  /** Transform:SetPosition; with `physics` it is Physics:Teleport. */
  setPosition(x: number, y: number, z: number): void;
  readonly physics?: { Teleport(): void };
}

/** A player that ReceivePlayer fades out and sends to its stategraph's arrive state. */
export interface TeleporterPlayer extends TeleporterTraveller {
  /** inst:ScreenFade(isfadein, time) / inst:SnapCamera(), bound while the front end shows the player. */
  ScreenFade?(isfadein: boolean, time: number): void;
  SnapCamera?(): void;
  readonly sg?: {
    /** sg.statemem.teleportarrivestate, which the state the player jumped in from sets. */
    readonly statemem: { readonly teleportarrivestate?: string };
    GoToState(state: string): void;
  };
}

/** The entity that owns the teleporter: its position, its tasks and events, and its tags. */
export interface TeleporterInst {
  readonly position: ReadonlyVector3;
  readonly components: { readonly teleporter?: Teleporter };
  /** The saved entity ID OnSave writes as the GUID of its target. */
  readonly entityId?: string;
  DoTaskInTime(time: number, fn: () => void): Task;
  PushEvent(name: string, data?: unknown): void;
  /** inst:ListenForEvent("onremove", fn, doer); the returned function is RemoveEventCallback for it. */
  ListenForEvent(event: 'onremove', fn: () => void, source: TeleporterTraveller): () => void;
  /** TheSim of the world the entity is in. */
  readonly boundSim?: EntityQuery;
  /** TheWorld.Map, for the offset search, and TheShard with ms_playerdespawnandmigrate, for migration_data. */
  readonly worldServices?: {
    readonly groundMap?: Pick<TurfMap, 'isLandTileAtPoint'>;
    readonly shard?: WorldMigratorShard & { readonly worldid: string };
  };
}

/** Teleporter:MigrationTarget: where on another shard the teleporter leads. */
export interface TeleporterMigrationData {
  readonly worldid: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Teleporter:OnSave: the linked target's saved entity ID. Not ported: carried items, and migration_data, which Lua writes
 * only beside a target and never reads back.
 */
export interface TeleporterSave {
  target?: string;
}

export type TeleporterOnActivateFn = LuaFn<[inst: TeleporterInst, doer: TeleporterTraveller]>;
export type TeleporterOnActivateByOtherFn = LuaFn<
  [inst: TeleporterInst, source: TeleporterInst, doer: TeleporterTraveller]
>;
export type TeleporterOnDoneTeleportingFn = LuaFn<[inst: TeleporterInst, obj: TeleporterTraveller | undefined]>;

function isPlayer(doer: TeleporterTraveller): doer is TeleporterPlayer {
  return doer.hasTag('player');
}

/**
 * components/teleporter.lua for a pair of linked teleporters. The `teleporter` tag follows IsActive, as its property
 * setters add and remove it. Not ported: temporary exits and selfmanaged, item travel (ReceiveItem: nothing gives a
 * teleporter an item), the followers Activate brings along (no leader component), and the ocean branches of the offset
 * search: no ported teleporter leads out to sea and no ported traveller is aquatic.
 */
export class Teleporter implements DerivedTags {
  private readonly inst: TeleporterInst;
  private readonly targetState = createSignal<TeleporterInst | undefined>(undefined);
  private readonly enabledState = createSignal(true);
  private readonly migrationState = createSignal<TeleporterMigrationData | undefined>(undefined);
  readonly derivedTags: ReadonlySignal<readonly string[]>;
  onActivate?: TeleporterOnActivateFn;
  onActivateByOther?: TeleporterOnActivateByOtherFn;
  OnDoneTeleporting?: TeleporterOnDoneTeleportingFn;
  /** DST units. */
  offset = 2;
  /** Arrive on the exit itself when nobody and no hole is there. */
  trynooffset?: boolean;
  /** The state an arriving player goes to instead of its sg.statemem.teleportarrivestate. */
  overrideteleportarrivestate?: string;
  numteleporting = 0;
  private readonly teleportees = new Map<TeleporterTraveller, () => void>();
  /** This only toggles saving targetTeleporter. */
  saveenabled = true;
  travelcameratime = 3;
  travelarrivetime = 4;

  constructor(inst: TeleporterInst) {
    this.inst = inst;
    const active = createMemo(
      () =>
        this.enabledState.get() && (this.targetState.get() !== undefined || this.migrationState.get() !== undefined),
    );
    this.derivedTags = readonlySignal(createMemo(() => (active.get() ? TELEPORTER_TAGS : NO_TAGS)));
  }

  get targetTeleporter(): TeleporterInst | undefined {
    return this.targetState.value;
  }
  get migration_data(): TeleporterMigrationData | undefined {
    return this.migrationState.value;
  }
  get enabled(): boolean {
    return this.enabledState.value;
  }

  IsActive(): boolean {
    return this.enabled && (this.targetTeleporter !== undefined || this.migration_data !== undefined);
  }

  IsBusy(): boolean {
    return this.numteleporting > 0 || this.teleportees.size > 0;
  }

  IsTargetBusy(): boolean {
    return this.targetTeleporter?.components.teleporter?.IsBusy() ?? false;
  }

  /** Notifies ahead of time that someone will try to teleport soon. */
  RegisterTeleportee(doer: TeleporterTraveller): void {
    if (!this.teleportees.has(doer)) {
      this.teleportees.set(
        doer,
        this.inst.ListenForEvent('onremove', () => this.UnregisterTeleportee(doer), doer),
      );
    }
  }

  UnregisterTeleportee(doer: TeleporterTraveller): void {
    const stop = this.teleportees.get(doer);
    if (stop) {
      this.teleportees.delete(doer);
      stop();
    }
  }

  Activate(doer: TeleporterTraveller): boolean {
    if (!this.IsActive()) {
      return false;
    }
    this.onActivate?.(this.inst, doer);

    const data = this.migration_data;
    if (data !== undefined) {
      const shard = this.inst.worldServices?.shard;
      if (shard !== undefined && data.worldid !== shard.worldid && shard.isWorldAvailable(data.worldid)) {
        shard.migratePlayer(doer, undefined, data.worldid, { x: data.x, y: data.y, z: data.z });
        return true;
      }
      return false;
    }

    this.Teleport(doer);
    const targetTeleporter = this.targetTeleporter!;
    if (isPlayer(doer)) {
      targetTeleporter.components.teleporter?.ReceivePlayer(doer, this.inst);
    }
    return true;
  }

  /** You probably don't want this, call Activate instead. */
  Teleport(obj: TeleporterTraveller): void {
    const targetTeleporter = this.targetTeleporter;
    if (!targetTeleporter) {
      return;
    }
    const { x, y, z } = this.FindArrivalPoint(targetTeleporter);
    obj.setPosition(x, y, z);
    obj.physics?.Teleport();
  }

  /** The offset search of Teleporter:Teleport around the target. */
  private FindArrivalPoint(targetTeleporter: TeleporterInst): ReadonlyVector3 {
    const pt = targetTeleporter.position;
    const map = this.inst.worldServices?.groundMap;
    const sim = this.inst.boundSim;
    const { offset = 0, trynooffset } = targetTeleporter.components.teleporter ?? {};
    if (offset === 0 || map === undefined || sim === undefined) {
      return pt;
    }
    const NoHoles = (point: Vector3) => !IsPointNearHole(sim, point);
    const NoPlayersOrHoles = (point: Vector3) =>
      sim.FindEntities(point, dstUnitsToWorld(2), ['player']).length === 0 && NoHoles(point);
    const world = {
      isAboveGroundAtPoint: (x: number, y: number, z: number) => map.isLandTileAtPoint(new Vector3(x, y, z)),
    };
    const find = (angle: number, radius: number, attempts: number, check: (point: Vector3) => boolean) =>
      FindWalkableOffset(world, pt, angle, radius, attempts, ({ x, y, z }) => check(new Vector3(x, y, z)));

    if (trynooffset && find(0, 0, 1, NoPlayersOrHoles) !== undefined) {
      return pt;
    }
    const angle = Math.random() * Math.PI * 2;
    const radius = dstUnitsToWorld(offset);
    const found =
      find(angle, radius, 8, NoPlayersOrHoles) ??
      find(angle, radius * 0.5, 6, NoPlayersOrHoles) ??
      find(angle, radius, 8, NoHoles) ??
      find(angle, radius * 0.5, 6, NoHoles);
    return found === undefined ? pt : new Vector3(pt.x + found.offset.x, pt.y, pt.z + found.offset.z);
  }

  PushDoneTeleporting(obj: TeleporterTraveller | undefined): void {
    this.inst.PushEvent('doneteleporting', obj);
    this.OnDoneTeleporting?.(this.inst, obj);
  }

  ReceivePlayer(doer: TeleporterPlayer, source: TeleporterInst): void {
    this.onActivateByOther?.(this.inst, source, doer);
    this.numteleporting += 1;
    doer.ScreenFade?.(false, 0);
    // V2C: can reach here even if doer goes invalid because this is not a task or event handler on the doer.
    this.inst.DoTaskInTime(this.travelcameratime, () => oncameraarrive(doer));
    this.inst.DoTaskInTime(this.travelarrivetime, () => this.ondoerarrive(doer));
  }

  private ondoerarrive(doer: TeleporterPlayer): void {
    let arrived: TeleporterPlayer | undefined = doer;
    if (!doer.isValid()) {
      arrived = undefined;
    } else {
      const state = this.overrideteleportarrivestate ?? doer.sg?.statemem.teleportarrivestate;
      if (state !== undefined) {
        doer.sg!.GoToState(state);
      }
    }
    this.numteleporting -= 1;
    this.PushDoneTeleporting(arrived);
  }

  Target(otherTeleporter: TeleporterInst | undefined): void {
    this.targetState.set(otherTeleporter);
  }

  MigrationTarget(worldid: string | undefined, x = 0, y = 0, z = 0): void {
    this.migrationState.set(worldid === undefined ? undefined : { worldid, x, y, z });
  }

  GetTarget(): TeleporterInst | undefined {
    return this.targetTeleporter;
  }

  SetEnabled(enabled: boolean): void {
    this.enabledState.set(enabled);
  }

  GetEnabled(): boolean {
    return this.enabled;
  }

  OnSave(): TeleporterSave {
    const target = this.targetTeleporter?.entityId;
    return this.saveenabled && target !== undefined ? { target } : {};
  }

  LoadPostPass(
    newents: (entityId: string) => { readonly components: object } | undefined,
    savedata: TeleporterSave,
  ): void {
    if (savedata.target === undefined) {
      return;
    }
    const targEnt = newents(savedata.target);
    if (targEnt && isTeleporterInst(targEnt)) {
      this.Target(targEnt);
    }
  }

  /** Teleporter:OnRemoveFromEntity: the tag goes with the component's derived tags; pending teleportees are released. */
  OnRemoveEntity(): void {
    for (const stop of this.teleportees.values()) {
      stop();
    }
    this.teleportees.clear();
  }

  GetDebugString(): string {
    return `Enabled: ${this.enabled ? 'T' : 'F'} Target:${this.targetTeleporter?.entityId ?? 'nil'}`;
  }
}

const TELEPORTER_TAGS: readonly string[] = Object.freeze(['teleporter']);

function isTeleporterInst(entity: { readonly components: object }): entity is TeleporterInst {
  return Reflect.get(entity.components, 'teleporter') instanceof Teleporter;
}

function oncameraarrive(doer: TeleporterPlayer): void {
  // V2C: can reach here even if doer goes invalid because this is not a task or event handler on the doer.
  if (doer.isValid()) {
    doer.SnapCamera?.();
    doer.ScreenFade?.(true, 2);
  }
}
