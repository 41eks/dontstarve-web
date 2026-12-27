import { createMemo, createSignal, readonlySignal, type ReadonlySignal } from '@dontstarve-web/signals';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { NO_TAGS, type DerivedTags } from './derivedTags';
import type { LuaFn } from './luaFn';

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
}

/** Teleporter:OnSave: the linked target's saved entity ID. Carried items and migration_data are not ported. */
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
 * setters add and remove it. Not ported: migration_data (no shard migration through a teleporter), temporary exits and
 * selfmanaged, item travel (ReceiveItem: nothing gives a teleporter an item), the followers Activate brings along (no
 * leader component), overrideteleportarrivestate, and the offset search (FindWalkableOffset), as every ported
 * teleporter sets offset 0, and the ocean checks that follow it.
 */
export class Teleporter implements DerivedTags {
  private readonly inst: TeleporterInst;
  private readonly targetState = createSignal<TeleporterInst | undefined>(undefined);
  private readonly enabledState = createSignal(true);
  readonly derivedTags: ReadonlySignal<readonly string[]>;
  onActivate?: TeleporterOnActivateFn;
  onActivateByOther?: TeleporterOnActivateByOtherFn;
  OnDoneTeleporting?: TeleporterOnDoneTeleportingFn;
  offset = 2;
  numteleporting = 0;
  private readonly teleportees = new Map<TeleporterTraveller, () => void>();
  /** This only toggles saving targetTeleporter. */
  saveenabled = true;
  travelcameratime = 3;
  travelarrivetime = 4;

  constructor(inst: TeleporterInst) {
    this.inst = inst;
    const active = createMemo(() => this.enabledState.get() && this.targetState.get() !== undefined);
    this.derivedTags = readonlySignal(createMemo(() => (active.get() ? TELEPORTER_TAGS : NO_TAGS)));
  }

  get targetTeleporter(): TeleporterInst | undefined {
    return this.targetState.value;
  }
  get enabled(): boolean {
    return this.enabledState.value;
  }

  IsActive(): boolean {
    return this.enabled && this.targetTeleporter !== undefined;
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
    const { x, y, z } = targetTeleporter.position;
    obj.setPosition(x, y, z);
    obj.physics?.Teleport();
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
      const state = doer.sg?.statemem.teleportarrivestate;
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
