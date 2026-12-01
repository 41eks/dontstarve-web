import { definePrefabIds } from './prefabRegistration';
import { addComponent } from './components';
import type * as THREE from 'three';
import { SpriteState } from '@dontstarve-web/display';
import { createEffect, WorldContentKey } from '@dontstarve-web/signals';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { Inventory } from '../../componets/src/inventory';
import { Spawner } from '../../componets/src/spawner';
import { Workable } from '../../componets/src/workable';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import type { HeldEntityRecord } from './saveRecord';
import { ToolMouseTarget, type ToolMouseTargetWorld } from './toolMouseTarget';
import type { ReadonlyVector3 } from './transform';
import type { WorldFx } from './world_fx';
import { BindMoleWorld, Mole, OnHomeDugUp, configureMoleEntity, type MoleWorld } from './mole';

export const MOLEHILL_ID = 'molehill' as const;
// tuning.lua: day_time = 10 * 30; MOLE_RESPAWN_TIME = day_time * 4.
export const MOLE_RESPAWN_TIME = 1200;
/** spawner.lua OnSave: the occupant's GetSaveRecord, the GUID of a living child outside, or the spawn delay. */
export type SpawnerSave = import('../../componets/src/spawner').SpawnerSave<HeldEntityRecord>;

/** What the scene gives the moles and their hills; hills and move FX are spawned through the shared prefab manager. */
export interface MoleHabitatServices
  extends Omit<MoleWorld, 'getMoles' | 'makeHome' | 'registerMole' | 'spawnMoveFx'>,
    ToolMouseTargetWorld {
  showMole(entity: ItemEntity, position: THREE.Vector3): void;
  /** SpawnPrefab("molehill"). */
  spawnPrefab(prefab: typeof MOLEHILL_ID, position: THREE.Vector3): MolehillInstance;
  fx: Pick<WorldFx, 'spawn'>;
}

export interface MoleHabitat extends MoleWorld, ToolMouseTargetWorld {
  showMole(entity: ItemEntity, position: THREE.Vector3): void;
}

/** The world the moles share: TheSim's mole query, MAKEMOLEHILL's SpawnPrefab and SGmole's mole_move_fx. */
export function createMoleHabitat(services: MoleHabitatServices): MoleHabitat {
  const { spawnPrefab, fx, ...world } = services;
  const moles = new Set<Mole>();
  return {
    ...world,
    getMoles: () => [...moles],
    // actions.lua MAKEMOLEHILL: SpawnPrefab("molehill") at the doer, then molehill:AdoptChild(doer).
    makeHome: mole => {
      const hill = spawnPrefab(MOLEHILL_ID, mole.getPosition().clone());
      hill.AdoptChild(mole);
      return hill;
    },
    registerMole: mole => {
      moles.add(mole);
      return () => {
        moles.delete(mole);
      };
    },
    spawnMoveFx: position => fx.spawn('mole_move_fx', position),
  };
}

interface MolehillComponents {
  inventory: Inventory;
  spawner: Spawner<Mole>;
  workable: Workable;
}

/** molehill.lua fn: the dig callback, stored minerals and its one persistent child. Hauntable and inspectable are not ported. */
export class MolehillInstance extends PrefabInstance<SpriteState, MolehillComponents> {
  declare readonly prefab: typeof MOLEHILL_ID;
  private readonly world: MoleHabitat;
  private readonly cycle;

  constructor(world: MoleHabitat, position: ReadonlyVector3) {
    super(MOLEHILL_ID, new SpriteState({ name: 'mound_idle', billboard: true }));
    this.world = world;
    this.setPosition(position.x, 0, position.z);
    // LAYER_BACKGROUND, sort order 3: the mound stays upright, above the turf and behind what stands on it.
    this.sprite.setLayer('background');
    this.sprite.setMeshOrder(-0.5);
    this.cycle = world.getWatchWorldContent(WorldContentKey.Cycle, stop => this.onRemove(stop));
    this.BindWorld({ restoreItem: record => world.restoreItem(record) });
    const inventory = addComponent(this, 'inventory', Inventory, 50, world.dropItem, world.itemSpecs);
    const spawner = addComponent(
      this,
      'spawner',
      Spawner<Mole>,
      this.cycle.scheduler,
      () => {
        const mole = world.spawnItem({ itemId: 'mole', count: 1 });
        if (!(mole instanceof Mole)) {
          throw new Error('SpawnPrefab("mole") made no mole');
        }
        configureMoleEntity(mole);
        BindMoleWorld(mole, world);
        // Dropping a spawned child does not invoke mole.lua's inventory-drop stun.
        world.showMole(mole, this.getPosition());
        return mole;
      },
      MOLE_RESPAWN_TIME,
      {
        // spawner:OnLoad's SpawnSaveRecord of the mole inside: a mole of this world, at its hill.
        SpawnSaveRecord: record => {
          const child = world.restoreItem(record);
          if (!(child instanceof Mole)) {
            throw new Error('SpawnPrefab("mole") made no mole');
          }
          configureMoleEntity(child);
          BindMoleWorld(child, world);
          const position = this.getPosition();
          child.setPosition(position.x, position.y, position.z);
          world.showMole(child, position);
          return child;
        },
        childOf: entity => (entity instanceof Mole ? entity : undefined),
      },
    );
    spawner.onoccupied = () => {
      if (this.cycle.value !== 'day') {
        this.startspawning();
      }
    };
    spawner.onvacate = () => this.stopspawning();
    // WorldSettings_Spawner_SpawnDelay: a new hill releases its first mole at once.
    spawner.SpawnWithDelay(0);
    const workable = addComponent(this, 'workable', Workable);
    workable.SetWorkAction('DIG');
    workable.SetWorkLeft(1);
    workable.SetOnFinishCallback(() => this.dig_up());

    this.onRemove(() => {
      spawner.dispose();
      inventory.dispose();
      workable.dispose();
    });
  }

  get id(): string {
    return String(this.entityId);
  }
  override isValid(): boolean {
    return !this.isRemoved;
  }

  /** OnInit, DoTaskInTime(0): WatchWorldState("iscaveday", OnIsDay). */
  OnInit(): void {
    const spawner = this.components.spawner;
    createEffect(() => {
      if (this.cycle.get() !== 'day' && spawner.IsOccupied()) {
        this.startspawning();
      } else {
        this.stopspawning();
      }
    });
  }

  AdoptChild(child: Mole): void {
    const spawner = this.components.spawner;
    spawner.CancelSpawning();
    spawner.TakeOwnership(child);
    this.stopspawning();
  }

  private startspawning(): void {
    const spawner = this.components.spawner;
    spawner.SetQueueSpawning(false);
    if (!spawner.IsSpawnPending()) {
      spawner.SpawnWithDelay(5 + Math.floor(Math.random() * 16));
    }
  }
  private stopspawning(): void {
    this.components.spawner.SetQueueSpawning(true, 5 + Math.floor(Math.random() * 11));
  }

  private dig_up(): void {
    const spawner = this.components.spawner;
    if (spawner.child) {
      spawner.child.needs_home_time = this.cycle.scheduler.now;
      if (spawner.IsOccupied()) {
        spawner.SetQueueSpawning(false);
        spawner.onvacate = OnHomeDugUp;
        spawner.ReleaseChild();
      }
    }
    // lootdropper: one random loot by weight.
    let roll = Math.random() * 7.5;
    for (const [prefab, weight] of [
      ['rocks', 4],
      ['nitre', 1.5],
      ['goldnugget', 0.5],
      ['flint', 1.5],
    ] as const) {
      roll -= weight;
      if (roll <= 0) {
        this.world.dropLoot(prefab, this.getPosition().clone());
        break;
      }
    }
    this.components.inventory.DropEverything();
    this.remove();
  }
}

/** The Prefab molehill.lua returns. */
export function molehillPrefabs(
  world: MoleHabitat,
): Readonly<Record<typeof MOLEHILL_ID, PrefabEntityDefinition<MolehillInstance>>> {
  return {
    [MOLEHILL_ID]: {
      fn: position => new MolehillInstance(world, position),
      assets: { animationArchive: 'mole_basic.zip', buildArchives: ['mole_build.zip'], bank: 'mole' },
      onSpawned: inst => {
        inst.OnInit();
        new ToolMouseTarget(inst, world.handEquipment);
      },
    },
  };
}

export const molehillRegistration = {
  create: molehillPrefabs,
  families: { molehills: definePrefabIds([MOLEHILL_ID], true) },
};
