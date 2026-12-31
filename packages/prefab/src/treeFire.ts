import type * as THREE from 'three';
import { prefabInstance, PrefabInstance } from './prefabInstance';
import { addComponent, removeComponent } from './components';
import { Burnable, type BurnableInst } from '../../componets/src/burnable';
import type { Propagator } from '../../componets/src/propagator';
import { FIRE_ID } from './fire';
import { addPropagator, type PropagatorSize } from './standardcomponents';

/** tuning.lua TREE_BURN_TIME. */
export const TREE_BURN_TIME = 45;

export interface BurnSpec {
  /** The Make*Propagator called by this prefab. */
  readonly propagator: PropagatorSize;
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

  constructor(inst: BurnableInst, spec: BurnSpec) {
    const owner = inst instanceof PrefabInstance ? inst : prefabInstance((inst as { model?: THREE.Object3D }).model);
    if (!owner) {
      throw new Error('Burnable fire effects need a logical prefab owner');
    }
    this.inst = owner;
    this.burnable = addComponent(owner, 'burnable', Burnable);
    this.burnable.SetFXLevel(spec.fxLevel);
    this.burnable.SetBurnTime(spec.burnTime);
    const { prefab, offset } = spec.fx ?? { prefab: FIRE_ID, offset: { x: 0, y: 0, z: 0 } };
    this.burnable.AddBurnFX(prefab, offset);
    this.burnable.SetOnIgniteFn(spec.onIgnite ? () => spec.onIgnite!() : undefined);
    this.burnable.SetOnExtinguishFn(spec.onExtinguish ? () => spec.onExtinguish!() : undefined);
    this.burnable.SetOnBurntFn(() => spec.onBurnt());
    this.propagator = addPropagator(owner, spec.propagator, spec.propagatorValues);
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
