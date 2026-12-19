/** What EntityScript:StartUpdatingComponent takes: a component, or any table, whose OnUpdate(dt) runs each update. */
export interface UpdatingComponent {
  OnUpdate?(dt: number): void;
}

/** The entity side of an update: PrefabInstance. */
export interface UpdatingEntity {
  updatecomponents?: Map<UpdatingComponent, string>;
  StopUpdatingComponent_Deferred(cmp: UpdatingComponent): void;
}

/** main.lua UpdatingEnts: the entities whose updatecomponents the update visits. */
export const UpdatingEnts = new Set<UpdatingEntity>();
/** main.lua NewUpdatingEnts: entities that started updating, visited from the next update on. */
export const NewUpdatingEnts = new Set<UpdatingEntity>();
/** entityscript.lua StopUpdatingComponents: stops asked for, applied after the update visited every entity. */
export const StopUpdatingComponents = new Map<UpdatingComponent, UpdatingEntity>();

/**
 * brain.lua BrainManager's updaters, which update.lua runs after the components in the same Update, so a brain started
 * this frame runs this frame. A creature port adds its brain's frame here, with the locomotor that brain drives, until
 * BrainManager and LocoMotor's own StartUpdatingComponent are ported.
 */
export const BrainUpdaters = new Map<UpdatingEntity, (dt: number) => void>();

/** BrainManager:AddInstance for a creature port's brain frame; EntityScript:Remove takes it out. */
export function AddBrainUpdater(
  inst: UpdatingEntity & { onRemove(fn: () => void): () => void },
  update: (dt: number) => void,
): void {
  BrainUpdaters.set(inst, update);
  inst.onRemove(() => BrainUpdaters.delete(inst));
}

/**
 * update.lua Update(dt)'s "updating components" pass. The caller has run the scheduler up to this frame first, as
 * RunScheduler does; the stategraphs and brains run on the scheduler's ticks.
 */
export function Update(dt: number): void {
  // Lua 256-268: each updating entity's components, skipping those asked to stop.
  for (const v of UpdatingEnts) {
    if (v.updatecomponents) {
      for (const cmp of v.updatecomponents.keys()) {
        if (cmp.OnUpdate && !StopUpdatingComponents.has(cmp)) {
          cmp.OnUpdate(dt);
        }
      }
    }
  }
  // Lua 270-275: the entities that started updating join for the next update.
  if (NewUpdatingEnts.size > 0) {
    for (const v of NewUpdatingEnts) {
      UpdatingEnts.add(v);
    }
    NewUpdatingEnts.clear();
  }
  // Lua 277-282: the deferred stops.
  if (StopUpdatingComponents.size > 0) {
    const stops = [...StopUpdatingComponents];
    StopUpdatingComponents.clear();
    for (const [k, v] of stops) {
      v.StopUpdatingComponent_Deferred(k);
    }
  }
  // Lua 287: BrainManager:Update(tick).
  for (const update of BrainUpdaters.values()) {
    update(dt);
  }
}

/** main.lua starts a world session with empty tables, as it does for the scheduler. */
export function ResetUpdatingEnts(): void {
  for (const set of [UpdatingEnts, NewUpdatingEnts]) {
    for (const inst of set) {
      inst.updatecomponents = undefined;
    }
    set.clear();
  }
  StopUpdatingComponents.clear();
  BrainUpdaters.clear();
}
