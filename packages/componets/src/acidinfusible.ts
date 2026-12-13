import {
  createRenderEffect,
  createSignal,
  readonlySignal,
  untrack,
  WorldContentKey,
  type GetWatchWorldContent,
} from '../../signals/src';
import type { EventListening } from './entityEvents';
import type { Combat } from './combat';
import type { LocoMotor } from './locomotor';

const SOURCE_LIST_KEY = 'acidinfusible';
import type { GameTimeScheduler } from './gameTimeScheduler';
import { ComponentTimer } from './timer';

/** acidsmoke_fx as AcidInfusible:SpawnFX / KillFX use it. */
export interface AcidSmokeFx {
  SetLevel(level: number): void;
  /** KillFX: the smoke finishes its current clip (plus a frame) and removes itself. */
  Kill(): void;
}

/** inst:SpawnChild("acidsmoke_fx"); the prefab layer provides it, as burnable's fx spawner. */
export type AcidSmokeSpawner = () => AcidSmokeFx | undefined;

export interface AcidInfusibleInst {
  /** Whether components.rainimmunity is among them. */
  readonly components: {
    rainimmunity?: unknown;
    combat?: Pick<Combat, 'externaldamagemultipliers' | 'externaldamagetakenmultipliers'>;
    locomotor?: Pick<LocoMotor, 'SetExternalSpeedMultiplier' | 'RemoveExternalSpeedMultiplier'>;
  };
  ListenForEvent: EventListening['ListenForEvent'];
}

/**
 * components/acidinfusible.lua: infused while the world acid rains and rain immunity (when used) does not cover the
 * entity. Infusing spawns the acidsmoke_fx child at `fxlevel` and calls the prefab's on_infuse_fn; uninfusing kills the
 * smoke and calls on_uninfuse_fn. Its multipliers modify combat damage, damage taken and movement speed.
 */
export class AcidInfusible {
  private readonly inst: AcidInfusibleInst;
  private readonly infusedState = createSignal(false);
  /** IsInfused as state. */
  readonly infused = readonlySignal(this.infusedState);
  userainimmunity = true;
  fxlevel: number | undefined = 1;
  on_infuse_fn?: (inst: AcidInfusibleInst) => void;
  on_uninfuse_fn?: (inst: AcidInfusibleInst) => void;
  private spawnfx?: AcidSmokeSpawner;
  private fx?: AcidSmokeFx;
  private readonly isacidraining: () => boolean;
  private readonly initialize: ComponentTimer;
  private readonly cleanups: (() => void)[] = [];

  constructor(inst: AcidInfusibleInst, scheduler: GameTimeScheduler, getWatchWorldContent?: GetWatchWorldContent) {
    this.inst = inst;
    // WatchWorldState("isacidraining", on_is_acid_raining): called when it changes, not at registration.
    const acidraining = getWatchWorldContent?.(WorldContentKey.IsAcidRaining, stop => this.cleanups.push(stop));
    this.isacidraining = () => acidraining?.value ?? false;
    if (acidraining) {
      let raining = acidraining.value;
      this.cleanups.push(
        createRenderEffect(() => {
          const next = acidraining.get();
          if (next === raining) {
            return;
          }
          raining = next;
          untrack(() => this.OnInfusedDirty(next, this.hasRainImmunity()));
        }),
      );
    }
    this.cleanups.push(
      inst.ListenForEvent('gainrainimmunity', () => this.OnInfusedDirty(this.isacidraining(), true)),
      inst.ListenForEvent('loserainimmunity', () => this.OnInfusedDirty(this.isacidraining(), false)),
    );
    // DoTaskInTime(0, on_initialize): LoadPostPass without regard to save data.
    this.initialize = new ComponentTimer(scheduler, () =>
      this.OnInfusedDirty(this.isacidraining(), this.hasRainImmunity()),
    );
    this.initialize.start(0);
  }

  /** self.inst.components.rainimmunity ~= nil. */
  private hasRainImmunity(): boolean {
    const components: { readonly rainimmunity?: unknown } = this.inst.components;
    return components.rainimmunity !== undefined;
  }

  SetFXSpawner(spawn: AcidSmokeSpawner): void {
    this.spawnfx = spawn;
  }

  SetOnInfuseFn(fn: (inst: AcidInfusibleInst) => void): void {
    this.on_infuse_fn = fn;
  }

  SetOnUninfuseFn(fn: (inst: AcidInfusibleInst) => void): void {
    this.on_uninfuse_fn = fn;
  }

  SetUseRainImmunity(userainimmunity: boolean): void {
    if (userainimmunity !== this.userainimmunity) {
      this.userainimmunity = userainimmunity;
      this.OnInfusedDirty(this.isacidraining(), this.hasRainImmunity());
    }
  }

  /** SetFXLevel(level); SetFXLevel() spawns no smoke. */
  SetFXLevel(level?: number): void {
    this.fxlevel = level;
    if (this.fx && level !== undefined) {
      this.fx.SetLevel(level);
    }
  }

  /** acidinfusible.lua multipliers: kept for when combat and locomotor expose external multipliers. */
  damagemult?: number;
  damagetakenmult?: number;
  speedmult?: number;

  SetDamageMultiplier(n: number | undefined): void {
    this.damagemult = n;
    if (this.IsInfused()) {
      this.inst.components.combat?.externaldamagemultipliers.SetModifier(this.inst, n, SOURCE_LIST_KEY);
    }
  }

  SetDamageTakenMultiplier(n: number | undefined): void {
    this.damagetakenmult = n;
    if (this.IsInfused()) {
      this.inst.components.combat?.externaldamagetakenmultipliers.SetModifier(this.inst, n, SOURCE_LIST_KEY);
    }
  }

  SetSpeedMultiplier(n: number | undefined): void {
    this.speedmult = n;
    if (this.IsInfused()) {
      this.ApplySpeedMultiplier(n);
    }
  }

  /** SetMultipliers(tuning): the three multipliers, cleared when no tuning is given. */
  SetMultipliers(tuning?: { DAMAGE?: number; DAMAGE_TAKEN?: number; SPEED?: number }): void {
    this.SetDamageMultiplier(tuning?.DAMAGE);
    this.SetDamageTakenMultiplier(tuning?.DAMAGE_TAKEN);
    this.SetSpeedMultiplier(tuning?.SPEED);
  }

  IsInfused(): boolean {
    return this.infusedState.value;
  }

  private ApplySpeedMultiplier(value?: number): void {
    const { locomotor } = this.inst.components;
    if (value === undefined) {
      locomotor?.RemoveExternalSpeedMultiplier(this.inst, SOURCE_LIST_KEY);
    } else {
      locomotor?.SetExternalSpeedMultiplier(this.inst, SOURCE_LIST_KEY, value);
    }
  }

  private RemoveModifiers(): void {
    this.ApplySpeedMultiplier();
    this.inst.components.combat?.externaldamagemultipliers.RemoveModifier(this.inst, SOURCE_LIST_KEY);
    this.inst.components.combat?.externaldamagetakenmultipliers.RemoveModifier(this.inst, SOURCE_LIST_KEY);
  }

  private OnInfuse(): void {
    this.ApplySpeedMultiplier(this.speedmult);
    this.inst.components.combat?.externaldamagemultipliers.SetModifier(this.inst, this.damagemult, SOURCE_LIST_KEY);
    this.inst.components.combat?.externaldamagetakenmultipliers.SetModifier(
      this.inst,
      this.damagetakenmult,
      SOURCE_LIST_KEY,
    );
    if (this.fxlevel !== undefined) {
      this.SpawnFX();
    }
    this.on_infuse_fn?.(this.inst);
  }

  private OnUninfuse(): void {
    this.RemoveModifiers();
    this.KillFX();
    this.on_uninfuse_fn?.(this.inst);
  }

  OnInfusedDirty(acidraining: boolean, hasrainimmunity: boolean): void {
    const infused = acidraining && !(this.userainimmunity && hasrainimmunity);
    if (infused && !this.infusedState.value) {
      this.OnInfuse();
      this.infusedState.set(true);
    } else if (!infused && this.infusedState.value) {
      this.OnUninfuse();
      this.infusedState.set(false);
    }
  }

  private SpawnFX(): void {
    this.KillFX();
    this.fx = this.spawnfx?.();
    if (this.fx && this.fxlevel !== undefined) {
      this.fx.SetLevel(this.fxlevel);
    }
  }

  private KillFX(): void {
    this.fx?.Kill();
    this.fx = undefined;
  }

  OnRemoveFromEntity(): void {
    this.cleanups.splice(0).forEach(stop => stop());
    this.initialize.stop();
    this.RemoveModifiers();
    this.KillFX();
  }
}
