import { DRAGONFLY_ID } from './dragonfly';
import { definePrefabIds } from './prefabRegistration';
import { SpriteState } from '@dontstarve-web/display';
import { Vector3 } from 'three';
import { createEffect, watchSignal } from '@dontstarve-web/signals';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { ChildSpawner, type ChildSpawnerSave } from '../../componets/src/childspawner';
import { Timer, type NamedTimerSave } from '../../componets/src/timer';
import { addComponent } from './components';
import { DragonflyInstance } from './dragonfly';
import { PrefabInstance, type NewEnts, type PrefabEntityDefinition } from './prefabInstance';
import { clearPersistData, type EntityPersistData } from './saveRecord';
import { WORLD_SCALE } from './tile';
import { SpawnPrefab } from './SpawnPrefab';

export const DRAGONFLY_SPAWNER_ID = 'dragonfly_spawner' as const;
/** TUNING.DRAGONFLY_SPAWN_TIME. */
const SPAWN_PERIOD = 1;
/** TUNING.DRAGONFLY_RESPAWN_TIME. */
const RESPAWN_TIME = 480 * 20;
const DRAGONFLY_SPAWNTIMER = 'regen_dragonfly';

/** The record keeps childspawner.lua's and worldsettingstimer.lua's OnSave under one field. */
export interface DragonflySpawnerSaveState {
  childspawner: ChildSpawnerSave;
  worldsettingstimer?: NamedTimerSave;
}
export interface DragonflySpawnerWorld {
  isPassable(position: Vector3): boolean;
}

/** dragonfly_spawner.lua fn: an invisible CLASSIFIED home with one queued child and a world-settings respawn timer.
 * Not ported: Disengage, Engage and OnDragonflyEngaged (Lua 36-71) with the ponds' registration (Lua 124-139), which only
 * tell the lava ponds to play the dragonfly's music; DynamicMusic has no triggeredevent. */
export class DragonflySpawnerInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    childspawner: ChildSpawner<DragonflySpawnerInstance, DragonflyInstance>;
  };
  /** inst.components.worldsettingstimer; saved with the childspawner under data.dragonflySpawner. */
  readonly worldsettingstimer: Timer;

  constructor(world: DragonflySpawnerWorld, position: ReadonlyVector3) {
    super(DRAGONFLY_SPAWNER_ID, new SpriteState({ name: '', billboard: false }));
    this.setPosition(position.x, 0, position.z);
    this.addTag('CLASSIFIED');

    const childspawner = addComponent(
      this as DragonflySpawnerInstance,
      'childspawner',
      ChildSpawner<DragonflySpawnerInstance, DragonflyInstance>,
    );
    childspawner.ConfigureSpawning(() => spawnChild(this, world), SPAWN_PERIOD, 0);
    childspawner.onchildkilled = () => StartSpawning(this);
    childspawner.StartSpawning();
    childspawner.StopRegen();
    this.worldsettingstimer = new Timer(this, [DRAGONFLY_SPAWNTIMER]);
    const stopTimerDone = this.ListenForEvent('timerdone', (_inst, data) => {
      if (data.name === DRAGONFLY_SPAWNTIMER) {
        GenerateNewDragon(this);
      }
    });

    this.OnSave = (_inst, data) => {
      const timer = this.worldsettingstimer.OnSave();
      clearPersistData(data);
      data.dragonflySpawner = { childspawner: childspawner.OnSave(), ...(timer ? { worldsettingstimer: timer } : {}) };
    };
    this.OnLoad = (_inst, data) => {
      const saved = data.dragonflySpawner;
      if (!saved) {
        return;
      }
      childspawner.OnLoad(saved.childspawner);
      this.worldsettingstimer.OnLoad(saved.worldsettingstimer);
    };
    this.OnLoadPostPass = OnLoadPostPass;
    // OnEntitySleep / OnEntityWake.
    let stopStatus: (() => void) | undefined;
    const status = watchSignal(this.status, stop => {
      stopStatus = stop;
    });
    const stopWake = createEffect(() => {
      const value = status.get();
      if (value === 'active') {
        childspawner.OnEntityWake();
      } else if (value === 'asleep') {
        childspawner.OnEntitySleep();
      }
    });
    this.onRemove(() => {
      stopWake();
      stopStatus?.();
      this.worldsettingstimer.dispose();
      stopTimerDone();
    });
  }
}

function StartSpawning(inst: DragonflySpawnerInstance): void {
  inst.worldsettingstimer.StartTimer(DRAGONFLY_SPAWNTIMER, RESPAWN_TIME);
}

function GenerateNewDragon(inst: DragonflySpawnerInstance): void {
  inst.components.childspawner.AddChildrenInside(1);
  inst.components.childspawner.StartSpawning();
}

/**
 * EntityScript:LoadPostPass: childspawner's, which takes ownership of the saved children outside found in newents, then
 * OnLoadPostPass.
 */
function OnLoadPostPass(inst: DragonflySpawnerInstance, newents: NewEnts, data: EntityPersistData): void {
  const { childspawner } = inst.components;
  childspawner.TakeSavedChildren(id => {
    const child = newents(id);
    return child instanceof DragonflyInstance ? child : undefined;
  }, data.dragonflySpawner?.childspawner.childrenoutside ?? []);
  if (
    childspawner.childreninside + childspawner.numchildrenoutside === 0 &&
    !inst.worldsettingstimer.TimerExists(DRAGONFLY_SPAWNTIMER)
  ) {
    StartSpawning(inst);
  }
}

/** childspawner SpawnChild at a free point .5 units out, then onspawned. */
function spawnChild(inst: DragonflySpawnerInstance, world: DragonflySpawnerWorld): DragonflyInstance | undefined {
  const origin = inst.position;
  const start = Math.random() * Math.PI * 2;
  for (let i = 0; i < 8; i++) {
    const angle = start + (i * Math.PI) / 4;
    const point = new Vector3(
      origin.x + Math.cos(angle) * 0.5 * WORLD_SCALE,
      0,
      origin.z + Math.sin(angle) * 0.5 * WORLD_SCALE,
    );
    if (world.isPassable(point)) {
      const child = SpawnPrefab(DRAGONFLY_ID, point) as DragonflyInstance;
      onspawned(child);
      return child;
    }
  }
  return undefined;
}

// Lua 27-34
function onspawned(child: DragonflyInstance): void {
  const { x, z } = child.getPosition();

  child.setPosition(x, 20 * WORLD_SCALE, z);
  child.physics.Teleport();
  child.sg.goToState('land');

  child.components.knownlocations.RememberLocation('spawnpoint', new Vector3(x, 0, z));
}

/** The Prefab dragonfly_spawner.lua returns: no assets, a transform only. */
export function dragonflySpawnerPrefabs(
  world: DragonflySpawnerWorld,
): Readonly<Record<typeof DRAGONFLY_SPAWNER_ID, PrefabEntityDefinition<DragonflySpawnerInstance>>> {
  return {
    [DRAGONFLY_SPAWNER_ID]: { fn: position => new DragonflySpawnerInstance(world, position), targetable: false },
  };
}

export const dragonflySpawnerRegistration = {
  create: dragonflySpawnerPrefabs,
  families: { dragonflySpawners: definePrefabIds([DRAGONFLY_SPAWNER_ID], true) },
};
