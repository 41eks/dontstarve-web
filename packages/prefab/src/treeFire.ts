import type * as THREE from 'three';
import { getBoundWatchWorldContent } from '@dontstarve-web/signals';
import { prefabInstance, PrefabInstance } from './prefabInstance';
import { SpriteResources, type ArchiveSpriteSource } from '@dontstarve-web/display';
import { addComponent, removeComponent } from './components';
import { Burnable, type BurnableInst, type BurnFXData, type BurnSmoke } from '../../componets/src/burnable';
import { Propagator, PROPAGATOR_CANT_TAGS } from '../../componets/src/propagator';
import type { ComponentUpdates } from '../../componets/src/componentUpdates';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { CAMPFIREFIRE_ART, CampfireFire } from './campfirefire';
import { Fire, FIRE_ART, FIRE_ART_OPTIONS, FIRE_ID } from './fire';
import { NIGHTLIGHT_FLAME, NIGHTLIGHT_FLAME_ART } from './nightlight_flame';
import { SMOKE_PLANT_ART, spawnSmokePlant } from './smoke_plant';
import { TILE_SIZE } from './tile';

/** tuning.lua TREE_BURN_TIME. */
export const TREE_BURN_TIME = 45;

/** Owner of fire.lua's and campfirefire.lua's shared art; the world injects one to whatever burns. */
export class FireFxHost {
  readonly source: ArchiveSpriteSource;
  private readonly campfireSource: ArchiveSpriteSource;
  private readonly nightlightSource: ArchiveSpriteSource;
  private readonly smokeSource: ArchiveSpriteSource;
  private readonly fires = new Set<Fire | CampfireFire>();
  private readonly resources: SpriteResources;
  private disposed = false;
  private readonly updates?: ComponentUpdates;
  private constructor(assetBaseUrl?: string, updates?: ComponentUpdates) {
    this.updates = updates;
    this.resources = new SpriteResources(assetBaseUrl);
    this.source = this.resources.archive(FIRE_ART, FIRE_ART_OPTIONS);
    this.campfireSource = this.resources.archive(CAMPFIREFIRE_ART);
    this.nightlightSource = this.resources.archive(NIGHTLIGHT_FLAME_ART);
    this.smokeSource = this.resources.archive(SMOKE_PLANT_ART, FIRE_ART_OPTIONS);
  }

  /** Each fire is spawned at once; its display draws it when the shared art has loaded. */
  static create(assetBaseUrl?: string, updates?: ComponentUpdates): FireFxHost {
    return new FireFxHost(assetBaseUrl, updates);
  }

  /** SpawnPrefab("fire") for a Burnable:SpawnFX on `owner`. */
  spawn(owner: PrefabInstance): Fire {
    if (this.disposed) {
      throw new Error('Fire effects have been disposed');
    }
    return this.add(new Fire(this.source, owner, this.updates));
  }

  /** SpawnPrefab("campfirefire") for a Burnable:SpawnFX on `owner`. */
  spawnCampfire(owner: PrefabInstance, data: BurnFXData): CampfireFire {
    if (this.disposed) {
      throw new Error('Fire effects have been disposed');
    }
    return this.add(new CampfireFire(this.campfireSource, owner, data, this.updates));
  }

  /** SpawnPrefab("nightlight_flame") for a Burnable:SpawnFX on `owner`. */
  spawnNightlightFlame(owner: PrefabInstance, data: BurnFXData): CampfireFire {
    if (this.disposed) {
      throw new Error('Fire effects have been disposed');
    }
    return this.add(new CampfireFire(this.nightlightSource, owner, data, this.updates, NIGHTLIGHT_FLAME));
  }

  /** SpawnPrefab("smoke_plant") for a Burnable:StartWildfire on `owner`. */
  spawnSmoke(owner: PrefabInstance, data?: BurnFXData): BurnSmoke | undefined {
    return this.disposed ? undefined : spawnSmokePlant(this.smokeSource, owner, data);
  }

  private add<Effect extends Fire | CampfireFire>(fire: Effect): Effect {
    for (const other of this.fires) {
      if (other.instance.status.value === 'removed') {
        this.fires.delete(other);
      }
    }
    this.fires.add(fire);
    return fire;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const fire of this.fires) {
      fire.Remove();
    }
    this.fires.clear();
    this.resources.dispose();
  }
}

export interface BurnEnvironment {
  readonly scheduler: GameTimeScheduler;
  readonly fire: FireFxHost;
}

export interface BurnSpec {
  /** MakeSmallPropagator / MakeMediumPropagator. */
  readonly propagator: 'small' | 'medium' | 'large';
  readonly propagatorValues?: { flashpoint?: number; propagaterange?: number; heatoutput?: number };
  readonly burnTime: number;
  readonly fxLevel: number;
  readonly fx?: { prefab: string; offset: Parameters<Burnable['AddBurnFX']>[1] };
  readonly onIgnite?: () => void;
  readonly onExtinguish?: () => void;
  readonly onBurnt: () => void;
}

/** MakeXBurnable + MakeXPropagator on an inst; its Burnable:SpawnFX adds fire.lua while it burns. */
export class BurnableBinding {
  readonly burnable: Burnable;
  readonly propagator: Propagator;
  private readonly inst: PrefabInstance;
  private disposed = false;

  constructor(
    inst: BurnableInst,
    spec: BurnSpec,
    env: Pick<BurnEnvironment, 'fire'> & Partial<Pick<BurnEnvironment, 'scheduler'>>,
  ) {
    const owner = inst instanceof PrefabInstance ? inst : prefabInstance((inst as { model?: THREE.Object3D }).model);
    if (!owner) {
      throw new Error('Burnable fire effects need a logical prefab owner');
    }
    this.inst = owner;
    this.burnable = addComponent(owner, 'burnable', Burnable, env.scheduler);
    this.burnable.SetFXLevel(spec.fxLevel);
    this.burnable.SetBurnTime(spec.burnTime);
    this.burnable.SetFXSpawner(data => (data.prefab === FIRE_ID ? env.fire.spawn(owner) : undefined));
    this.burnable.SetSmokeSpawner(data => env.fire.spawnSmoke(owner, data));
    const { prefab, offset } = spec.fx ?? { prefab: FIRE_ID, offset: { x: 0, y: 0, z: 0 } };
    this.burnable.AddBurnFX(prefab, offset);
    this.burnable.SetOnIgniteFn(spec.onIgnite ? () => spec.onIgnite!() : undefined);
    this.burnable.SetOnExtinguishFn(spec.onExtinguish ? () => spec.onExtinguish!() : undefined);
    this.burnable.SetOnBurntFn(() => spec.onBurnt());
    // propagator.lua OnUpdate: TheSim:FindEntities(x, y, z, prop_range, nil, TARGET_CANT_TAGS).
    this.propagator = addComponent(
      owner,
      'propagator',
      Propagator,
      spec.propagator,
      radius => owner.TheSim.FindEntities(owner.position, radius, undefined, PROPAGATOR_CANT_TAGS),
      TILE_SIZE / 4,
      env.scheduler,
      getBoundWatchWorldContent(),
      spec.propagatorValues,
    );
  }

  /** StartUpdatingComponent of the fire's firefx: its light flickers each frame. */
  update(dt: number): void {
    this.burnable.UpdateFX(dt);
  }

  /** RemoveComponent("burnable") / RemoveComponent("propagator"): extinguishes, without the extinguish callback. */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.burnable.SetOnExtinguishFn(undefined);
    if (this.inst.components.burnable === this.burnable) {
      removeComponent(this.inst, 'burnable');
    }
    if (this.inst.components.propagator === this.propagator) {
      removeComponent(this.inst, 'propagator');
    }
  }
}
