import { TimeEvent } from './stategraph';
import {
  CalcEntityElectrocuteDuration,
  CanEntityBeElectrocuted,
  ELECTROCUTE_DEFAULT_DELAY,
  EntityHasCorpse,
  GetCreatureImpactSound,
  InventoryIsInsulated,
  IsEntityElectricImmune,
  TryEntityToCorpse,
  type ElectrocuteInst,
} from '../../componets/src/componentutil';
import type { EventData } from '../../componets/src/entityEvents';
import { luaFunction } from '../../componets/src/luaTrace';
import { COLLISION, type PhysicsState } from '../../componets/src/physicsState';
import type { SoundEventPath } from '../../prefab/src/sound';
import { Vector3 } from 'three';
import type { Drownable } from '../../componets/src/drownable';
import { DiffAngle } from '../../prefab/src/simutil';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { removeComponent } from '../../prefab/src/components';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { WORLD_SCALE } from '../../prefab/src/tile';
import {
  EventHandler,
  FRAMES,
  State,
  type DefaultStateGraphSpec,
  type StateDefinition,
  type StateGraphMem,
  type StateGraphSpec,
  type TimelineEvent,
} from './stategraph';

/**
 * stategraphs/commonstates.lua: the CommonHandlers and CommonStates a stategraph builds from, kept under their Lua
 * names with `inst` first. Each graph that uses one adds the states and handlers it builds; nothing here is copied
 * into a graph. Ported as far as a ported graph uses them (SGgrassgekko, SGspider). Of the creature
 * corpses only the hound's is ported (prefabs/corpses.lua), so the other graphs' mobs fade. Not ported: the electrocute_fx prefab (spawn_electrocute_fx returns
 * no fx); pinnable (no prefab ports it).
 */

/** tuning.lua DEFAULT_HIT_RECOVERY and the projectile multipliers hit_recovery_delay reads. */
const DEFAULT_HIT_RECOVERY = 0.75;
const DEFAULT_PROJECTILE_HIT_RECOVERY_MULTIPLIER = 2;
const DEFAULT_PROJECTILE_MAX_HITREACTS_MULTIPLIER = 0;

/** inst.sg as commonstates.lua drives it. */
export interface CommonStatesSG {
  readonly statemem: { thawing?: boolean; data?: unknown; fx?: unknown; not_interrupted?: boolean };
  readonly mem: StateGraphMem;
  readonly stateName: string;
  hasState(name: string): boolean;
  hasStateTag(tag: string): boolean;
  hasAnyStateTag(...tags: readonly string[]): boolean;
  goToState(name: string, data?: unknown): void;
  setTimeout(duration: number): void;
  removeStateTag(tag: string): void;
}

/** The skip_cooldown_fn a creature may give hit_recovery_delay. */
export type HitReactSkipCooldownFn = (inst: CommonStatesInst, lasttime: number | undefined, delay?: number) => boolean;

/** The inst commonstates.lua reads: its components, AnimState, SoundEmitter and the fields it keeps on it. */
export interface CommonStatesInst extends ElectrocuteInst {
  readonly sg: CommonStatesSG;
  readonly components: ElectrocuteInst['components'] & {
    health?: { IsDead(): boolean; readonly is_corpsing?: boolean };
    freezable?: { IsFrozen(): boolean; IsThawing(): boolean; Unfreeze(): void };
    pinnable?: { IsStuck(): boolean; Unstick(): void };
    drownable?: Pick<Drownable, 'GetFallingReason'>;
    sleeper?: { IsAsleep(): boolean; WakeUp(): void };
    locomotor?: { StopMoving(): void };
    burnable?: { IsBurning(): boolean; Ignite(immediate?: boolean, source?: unknown, doer?: unknown): void };
    combat?: {
      readonly lastattacktype?: string;
      readonly laststimuli?: string;
      InCooldown(): boolean;
      StartAttack(): void;
    };
  };
  readonly AnimState: {
    PlayAnimation(name: string, loop?: boolean): void;
    AnimDone(): boolean;
    OverrideSymbol(symbol: string, build: string, sourceSymbol: string): void;
    ClearOverrideSymbol(symbol: string): void;
  };
  readonly SoundEmitter?: { PlaySound(path: SoundEventPath, name?: string): void; KillSound(name: string): void };
  readonly sounds?: { readonly hit?: SoundEventPath };
  readonly physics: Parameters<typeof RemovePhysicsColliders>[0]['physics'];
  /** EntityScript:DropDeathLoot. */
  DropDeathLoot(): void;
  /** EntityScript:GetDeathLootLevel: 0 for the creatures whose corpse is not ported, which have no deathloothandler. */
  GetDeathLootLevel(): number;
  PushEvent(event: string, data?: unknown): void;
  /** GetTime(). */
  getTime(): number;
  /** math.random(). */
  random(): number;
  readonly is_corpse?: boolean;
  readonly hit_recovery?: number;
  readonly _max_hitreacts?: number;
  readonly _hitreact_skip_cooldown_fn?: HitReactSkipCooldownFn;
  readonly electrocute_delay?: { readonly min: number; readonly max: number };
  _last_hitreact_time?: number;
  _hitreact_count?: number;
  _electrocute_resist?: number;
  _last_electrocute_time?: number;
  _last_electrocute_delay?: number;
}

/** The data `attacked` and `electrocute` hand the electrocute checks. */
export interface ElectrocuteEventData {
  readonly attacker?: { readonly components: { electricattacks?: unknown } };
  readonly weapon?: {
    readonly inst?: unknown;
    readonly components: {
      weapon?: {
        readonly stimuli?: string;
        overridestimulifn?(weapon: unknown, attacker: unknown, target: unknown): string;
      };
    };
  };
  readonly stimuli?: string;
  readonly duration?: number;
  readonly noburn?: boolean;
  readonly noresist?: boolean;
  /** SGlunarthrall_plant.lua: the plant and its vines electrocute each other. */
  readonly synced?: boolean;
  readonly numforks?: number;
  readonly targets?: unknown;
  readonly attackdata?: ElectrocuteEventData;
}

/** GetRandomMinMax(min, max). */
const GetRandomMinMax = (inst: CommonStatesInst, min: number, max: number) => min + inst.random() * (max - min);

export const ClearStatusAilments = luaFunction('ClearStatusAilments', (inst: CommonStatesInst): void => {
  if (inst.components.freezable && inst.components.freezable.IsFrozen()) {
    inst.components.freezable.Unfreeze();
  }
  if (inst.components.pinnable && inst.components.pinnable.IsStuck()) {
    inst.components.pinnable.Unstick();
  }
});

// Lua 29-44
export const onsleep = luaFunction('onsleep', (inst: CommonStatesInst): void => {
  if (
    !(inst.components.health && inst.components.health.IsDead()) &&
    (!inst.sg.hasAnyStateTag('electrocute', 'knockback') || inst.sg.hasState('caninterrupt'))
  ) {
    const fallingreason = inst.components.drownable && inst.components.drownable.GetFallingReason();
    if (fallingreason !== undefined && inst.sg.hasStateTag('jumping')) {
      inst.sg.goToState(fallingreason === 'ocean' ? 'sink' : 'abyss_fall');
    } else {
      inst.sg.goToState(inst.sg.hasStateTag('sleeping') ? 'sleeping' : 'sleep');
    }
  }
});

export const onfreeze = luaFunction('onfreeze', (inst: CommonStatesInst): void => {
  if (inst.components.health !== undefined && !inst.components.health.IsDead()) {
    inst.sg.goToState('frozen');
  }
});

/** hit_recovery_delay: true while inst is still in a hit reaction cooldown. */
export const hit_recovery_delay = luaFunction(
  'hit_recovery_delay',
  (inst: CommonStatesInst, delay?: number, max_hitreacts?: number, skip_cooldown_fn?: HitReactSkipCooldownFn) => {
    let on_cooldown = false;
    let was_projectile = false,
      was_electric = false;
    const combat = inst.components.combat;
    if (combat) {
      was_projectile = combat.lastattacktype === 'projectile';
      was_electric = combat.laststimuli === 'electric';
    }

    let delaytime = delay ?? inst.hit_recovery ?? DEFAULT_HIT_RECOVERY;
    if (was_projectile && !(was_electric && !IsEntityElectricImmune(inst))) {
      delaytime = delaytime * DEFAULT_PROJECTILE_HIT_RECOVERY_MULTIPLIER;
    }

    if (inst._last_hitreact_time !== undefined && inst._last_hitreact_time + delaytime >= inst.getTime()) {
      let max: number | undefined = max_hitreacts ?? inst._max_hitreacts;
      if (max) {
        if (was_projectile) {
          const mult = DEFAULT_PROJECTILE_MAX_HITREACTS_MULTIPLIER;
          max = mult > 0 ? max * mult : undefined;
        }
        if (max) {
          if (inst._hitreact_count === undefined) {
            inst._hitreact_count = 2;
            return false;
          } else if (inst._hitreact_count < max) {
            inst._hitreact_count = inst._hitreact_count + 1;
            return false;
          }
        }
      }

      const skip = skip_cooldown_fn ?? inst._hitreact_skip_cooldown_fn;
      if (skip !== undefined) {
        on_cooldown = !skip(inst, inst._last_hitreact_time, delay);
      } else if (combat) {
        // Skip the hit react cooldown if the creature is idle but not ready to attack.
        on_cooldown = !(combat.InCooldown() && inst.sg.hasStateTag('idle'));
      } else {
        on_cooldown = true;
      }
    }

    if (inst._hitreact_count !== undefined && !on_cooldown) {
      inst._hitreact_count = 1;
    }
    return on_cooldown;
  },
);

export const electrocute_recovery_delay = luaFunction('electrocute_recovery_delay', (inst: CommonStatesInst) => {
  const delay = inst.electrocute_delay ?? ELECTROCUTE_DEFAULT_DELAY;
  const resist = inst._electrocute_resist ?? 0;
  const t = inst.getTime();
  if (
    inst._last_electrocute_time === undefined ||
    inst._last_electrocute_time + Math.max(10 * delay.max, delay.max + resist) < t
  ) {
    return false; // first hit, no delay
  } else if (inst._last_electrocute_delay === undefined) {
    inst._last_electrocute_delay = GetRandomMinMax(inst, delay.min, delay.max) + resist;
  }
  return inst._last_electrocute_time + inst._last_electrocute_delay > t;
});

export const update_hit_recovery_delay = luaFunction('update_hit_recovery_delay', (inst: CommonStatesInst): void => {
  inst._last_hitreact_time = inst.getTime();
});

/** CommonHandlers.ResetHitRecoveryDelay, Lua 184-187: the next hit reacts at once. */
export const ResetHitRecoveryDelay = (inst: object): void => {
  // Lua 185
  (inst as CommonStatesInst)._last_hitreact_time = undefined;
  // Not ported (Lua 186): nothing in the Lua reads _last_hitreact_count.
  //   inst._last_hitreact_count = nil
};

export const update_electrocute_recovery_delay = luaFunction(
  'update_electrocute_recovery_delay',
  (inst: CommonStatesInst): void => {
    const t = inst.getTime();
    if (inst._electrocute_resist !== undefined) {
      if (inst._last_electrocute_time !== undefined) {
        const delay = inst.electrocute_delay ?? ELECTROCUTE_DEFAULT_DELAY;
        const dt = t - inst._last_electrocute_time;
        if (dt > delay.max) {
          inst._electrocute_resist = Math.max(0, inst._electrocute_resist - (dt - delay.max) / 10);
        }
      }
      inst._electrocute_resist = inst._electrocute_resist + 1;
    } else if (inst.hasTag('epic')) {
      inst._electrocute_resist = 1;
    }
    inst._last_electrocute_time = t;
    inst._last_electrocute_delay = undefined;
  },
);

export const attack_can_electrocute = luaFunction(
  'attack_can_electrocute',
  (inst: CommonStatesInst, data: ElectrocuteEventData | undefined): boolean => {
    if (data && data.stimuli === 'electric') {
      if (data.weapon) {
        const weapon = data.weapon.components.weapon;
        if (
          weapon &&
          ((weapon.overridestimulifn && weapon.overridestimulifn(data.weapon, data.attacker, inst)) ||
            weapon.stimuli) === 'electric'
        ) {
          return true;
        }
      }
      if (data.attacker && data.attacker.components.electricattacks) {
        return true;
      }
    }
    return false;
  },
);

/**
 * spawn_electrocute_fx: the duration and the fx data are worked out as in Lua; the electrocute_fx prefab
 * (SpawnPrefab and fx:SetFxTarget) is not ported, so nothing is spawned and no fx is returned.
 */
export const spawn_electrocute_fx = luaFunction(
  'spawn_electrocute_fx',
  (inst: CommonStatesInst, data: ElectrocuteEventData | undefined, duration?: number): undefined => {
    duration = duration ?? CalcEntityElectrocuteDuration(inst, data && data.duration);
    void duration;
    return undefined;
  },
);

/** The data try_goto_electrocute_state enters the electrocute state with. */
function electrocuteStateData(data: ElectrocuteEventData | undefined): ElectrocuteEventData | undefined {
  return (
    (data &&
      data.stimuli === 'electric' && {
        attackdata: data,
        duration: data.duration,
        noburn: data.noburn,
        numforks: data.numforks, // pass 0 (not nil) for no forking
      }) ||
    data
  );
}

/** state & statedata are optional overrides if you don't want it to use the default electrocute or hit states. */
export const try_goto_electrocute_state = luaFunction(
  'try_goto_electrocute_state',
  (
    inst: CommonStatesInst,
    data: ElectrocuteEventData | undefined,
    state?: string,
    statedata?: unknown,
    ongotostatefn?: (inst: CommonStatesInst) => void,
  ): boolean => {
    if (state === undefined) {
      if (inst.hasTag('creaturecorpse') && inst.sg.hasState('corpse_hit')) {
        state = 'corpse_hit';
      } else if (inst.sg.hasState('electrocute')) {
        state = 'electrocute';
        statedata = electrocuteStateData(data);
      } else if (inst.sg.hasState('hit')) {
        state = 'hit';
      } else {
        return false;
      }
    }

    if (state !== 'electrocute') {
      update_electrocute_recovery_delay(inst);
      spawn_electrocute_fx(inst, data);
      ClearStatusAilments(inst);
      inst.components.sleeper?.WakeUp();
      if (
        inst.sg.mem.burn_on_electrocute &&
        !(data && data.noburn) &&
        inst.components.burnable &&
        !inst.components.burnable.IsBurning()
      ) {
        const attackdata = (data && data.attackdata) || data;
        inst.components.burnable.Ignite(
          undefined,
          attackdata && (attackdata.weapon || attackdata.attacker),
          attackdata && attackdata.attacker,
        );
      }
    }
    if (ongotostatefn) {
      ongotostatefn(inst);
    }
    inst.sg.goToState(state, statedata);
    return true;
  },
);

/** state & statedata are optional overrides if you don't want it to use the default electrocute or hit states. */
export const try_electrocute_onattacked = luaFunction(
  'try_electrocute_onattacked',
  (
    inst: CommonStatesInst,
    data: ElectrocuteEventData | undefined,
    state?: string,
    statedata?: unknown,
    ongotostatefn?: (inst: CommonStatesInst) => void,
  ): boolean =>
    CanEntityBeElectrocuted(inst) &&
    attack_can_electrocute(inst, data) &&
    !InventoryIsInsulated(inst.components.inventory) &&
    (!inst.sg.hasAnyStateTag('nointerrupt', 'noelectrocute') || inst.sg.hasStateTag('canelectrocute')) &&
    !electrocute_recovery_delay(inst) &&
    try_goto_electrocute_state(inst, data, state, statedata, ongotostatefn),
);

export const onattacked = luaFunction(
  'onattacked',
  (
    inst: CommonStatesInst,
    data: ElectrocuteEventData | undefined,
    hitreact_cooldown?: number,
    max_hitreacts?: number,
    skip_cooldown_fn?: HitReactSkipCooldownFn,
  ): void => {
    if (inst.components.health && !inst.components.health.IsDead()) {
      if (try_electrocute_onattacked(inst, data)) {
        return;
      } else if (
        !hit_recovery_delay(inst, hitreact_cooldown, max_hitreacts, skip_cooldown_fn) &&
        (!inst.sg.hasStateTag('busy') || inst.sg.hasAnyStateTag('caninterrupt', 'frozen'))
      ) {
        inst.sg.goToState('hit');
      }
    }
  },
);

/** state & statedata are optional overrides if you don't want it to use the default electrocute or hit states. */
export const try_electrocute_onevent = luaFunction(
  'try_electrocute_onevent',
  (
    inst: CommonStatesInst,
    data: ElectrocuteEventData | undefined,
    state?: string,
    statedata?: unknown,
    ongotostatefn?: (inst: CommonStatesInst) => void,
  ): boolean =>
    !InventoryIsInsulated(inst.components.inventory) &&
    !inst.sg.mem.noelectrocute &&
    (!inst.sg.hasAnyStateTag('dead', 'nointerrupt', 'noelectrocute') || inst.sg.hasStateTag('canelectrocute')) &&
    !(data && data.attacker && !data.noresist && electrocute_recovery_delay(inst)) &&
    try_goto_electrocute_state(inst, data, state, statedata, ongotostatefn),
);

export const onelectrocute = luaFunction(
  'onelectrocute',
  (inst: CommonStatesInst, data: ElectrocuteEventData | undefined): void => {
    if (!(inst.components.health && inst.components.health.IsDead())) {
      try_electrocute_onevent(inst, data);
    }
  },
);

export const should_use_corpse_state_on_load = luaFunction(
  'should_use_corpse_state_on_load',
  (inst: CommonStatesInst, cause: string | undefined): boolean =>
    cause === 'file_load' && EntityHasCorpse(inst) && inst.GetDeathLootLevel() > 0,
);

export const ondeath = luaFunction('ondeath', (inst: CommonStatesInst, data: EventData<'death'>): void => {
  if (!inst.sg.hasStateTag('dead')) {
    const use_corpse_state = should_use_corpse_state_on_load(inst, data?.cause);
    if (use_corpse_state) {
      inst.sg.goToState('corpse', true);
    } else {
      inst.sg.goToState('death', data);
    }
  }
});

/** What the animover and sleep helpers read: the clip state and the graph they move on. */
interface AnimationStateHost {
  readonly AnimState: { AnimDone(): boolean; PlayAnimation(name: string, loop?: boolean): void };
}
interface CommonStateHost<Name extends string> extends AnimationStateHost {
  readonly sg: { goToState(name: Name): void; hasStateTag(tag: string): boolean };
}

export const idleonanimover = luaFunction('idleonanimover', (inst: CommonStateHost<'idle'>): void => {
  if (inst.AnimState.AnimDone()) {
    inst.sg.goToState('idle');
  }
});

export const sleeponanimover = luaFunction('sleeponanimover', (inst: CommonStateHost<'sleeping'>): void => {
  if (inst.AnimState.AnimDone()) {
    inst.sg.goToState('sleeping');
  }
});

export const onwakeup = luaFunction('onwakeup', (inst: CommonStateHost<'wake'>): void => {
  if (!inst.sg.hasStateTag('nowake')) {
    inst.sg.goToState('wake');
  }
});

type SleepingHost = AnimationStateHost & {
  readonly components: { readonly locomotor?: { StopMoving(): void } };
};
export const onentersleeping = luaFunction('onentersleeping', (inst: SleepingHost): void => {
  // Lua 1197-1199
  inst.components.locomotor?.StopMoving();
  inst.AnimState.PlayAnimation('sleep_loop');
});

export const walkonanimover = luaFunction('walkonanimover', (inst: CommonStateHost<'walk'>): void => {
  if (inst.AnimState.AnimDone()) {
    inst.sg.goToState('walk');
  }
});

export const walkontimeout = luaFunction('walkontimeout', (inst: CommonStateHost<'walk'>): void => {
  inst.sg.goToState('walk');
});

export const onstep = luaFunction(
  'onstep',
  (inst: { readonly SoundEmitter?: { PlaySound(name: string): void } }): void => {
    inst.SoundEmitter?.PlaySound('dontstarve/movement/run_dirt');
  },
);

export const onunfreeze = luaFunction('onunfreeze', (inst: CommonStatesInst): void => {
  inst.sg.goToState(inst.sg.hasState('hit') ? 'hit' : 'idle');
});

export const onthaw = luaFunction('onthaw', (inst: CommonStatesInst): void => {
  inst.sg.statemem.thawing = true;
  inst.sg.goToState('thaw');
});

/** onenterfrozenpre: swap_frozen comes from frozen.zip, which a prefab with frozen states declares among its builds. */
export const onenterfrozenpre = luaFunction('onenterfrozenpre', (inst: CommonStatesInst): void => {
  inst.components.locomotor?.StopMoving();
  inst.AnimState.PlayAnimation('frozen', true);
  inst.SoundEmitter?.PlaySound('dontstarve/common/freezecreature');
  inst.AnimState.OverrideSymbol('swap_frozen', 'frozen', 'frozen');
});

/**
 * onenterfrozenpst: the freezable component and the SG need to match state, but messages to the SG are queued, so it
 * is not great when the freezable component tries to change state several times within one frame.
 */
export const onenterfrozenpst = luaFunction('onenterfrozenpst', (inst: CommonStatesInst): void => {
  if (inst.components.freezable === undefined) {
    onunfreeze(inst);
  } else if (inst.components.freezable.IsThawing()) {
    onthaw(inst);
  } else if (!inst.components.freezable.IsFrozen()) {
    onunfreeze(inst);
  }
});

export const onenterfrozen = luaFunction('onenterfrozen', (inst: CommonStatesInst): void => {
  onenterfrozenpre(inst);
  onenterfrozenpst(inst);
});

export const onexitfrozen = luaFunction('onexitfrozen', (inst: CommonStatesInst): void => {
  if (!inst.sg.statemem.thawing) {
    inst.AnimState.ClearOverrideSymbol('swap_frozen');
  }
});

export const onenterthawpre = luaFunction('onenterthawpre', (inst: CommonStatesInst): void => {
  inst.components.locomotor?.StopMoving();
  inst.AnimState.PlayAnimation('frozen_loop_pst', true);
  inst.SoundEmitter?.PlaySound('dontstarve/common/freezethaw', 'thawing');
  inst.AnimState.OverrideSymbol('swap_frozen', 'frozen', 'frozen');
});

export const onenterthawpst = luaFunction('onenterthawpst', (inst: CommonStatesInst): void => {
  if (inst.components.freezable === undefined || !inst.components.freezable.IsFrozen()) {
    onunfreeze(inst);
  }
});

export const onenterthaw = luaFunction('onenterthaw', (inst: CommonStatesInst): void => {
  onenterthawpre(inst);
  onenterthawpst(inst);
});

export const onexitthaw = luaFunction('onexitthaw', (inst: CommonStatesInst): void => {
  inst.SoundEmitter?.KillSound('thawing');
  inst.AnimState.ClearOverrideSymbol('swap_frozen');
});

/** oncorpsedeathanimover. */
export const oncorpsedeathanimover = luaFunction('oncorpsedeathanimover', (inst: CommonStatesInst): void => {
  const is_corpsing = inst.components.health?.is_corpsing;
  if (inst.AnimState.AnimDone() && is_corpsing) {
    inst.sg.goToState('corpse');
  }
});

// The builders: what a graph's CommonHandlers.* / CommonStates.* calls add, over the graph's own state names.

type Timeline<Inst, Name extends string, Spec extends StateGraphSpec> = readonly TimelineEvent<Inst, Name, Spec>[];

/** EventHandler(name, fn) calling a commonstates function with inst and the event's data. */
function handler<Inst, Name extends string, Spec extends StateGraphSpec, E extends string>(
  name: E,
  fn: (inst: Inst, data: EventData<E>) => void,
) {
  return EventHandler<Inst, Name, E, Spec>(name, fn);
}

/** What CommonHandlers.OnHop reaches on its inst. */
interface HopHost {
  readonly sg: Pick<CommonStatesSG, 'goToState' | 'hasStateTag' | 'hasAnyStateTag'>;
  readonly components: {
    health?: { IsDead(): boolean };
    embarker?: { readonly antic?: boolean; Cancel(): void };
  };
  hasTag(tag: string): boolean;
}

/** CommonHandlers.OnHop, Lua 767-782: the locomotor's onhop. */
export const onhop = luaFunction('onhop', (inst: HopHost): void => {
  if (
    // Lua 770
    (inst.components.health === undefined || !inst.components.health.IsDead()) &&
    inst.sg.hasAnyStateTag('moving', 'idle')
  ) {
    if (
      // Lua 771
      !inst.sg.hasStateTag('jumping')
    ) {
      if (
        // Lua 772
        inst.components.embarker !== undefined &&
        inst.components.embarker.antic &&
        inst.hasTag('swimming')
      ) {
        // Lua 773
        inst.sg.goToState('hop_antic');
      } else {
        // Lua 775
        inst.sg.goToState('hop_pre');
      }
    }
  } else if (
    // Lua 778
    inst.components.embarker !== undefined
  ) {
    // Lua 779
    inst.components.embarker.Cancel();
  }
});

/** CommonHandlers.OnSleep, OnFreeze, OnElectrocute, OnAttacked() and OnDeath, in that order. */
// Lua 344-355
export const onattack = luaFunction('onattack', (inst: CommonStatesInst): void => {
  if (
    inst.components.health !== undefined &&
    !inst.components.health.IsDead() &&
    (!inst.sg.hasStateTag('busy') || (inst.sg.hasStateTag('hit') && !inst.sg.hasStateTag('electrocute')))
  ) {
    inst.sg.goToState('attack');
  }
});

// Lua 2901-2905
export const oncorpsechomped = luaFunction('oncorpsechomped', (inst: CommonStatesInst, data: EventData<'chomped'>) => {
  if (inst.sg.hasStateTag('corpse') && !inst.sg.hasStateTag('hit')) {
    inst.sg.goToState('corpse_hit', data);
  }
});

export const CommonHandlers = {
  OnLocomote,
  OnAttack: <
    Inst extends CommonStatesInst,
    Name extends string,
    Spec extends StateGraphSpec = DefaultStateGraphSpec,
  >() => handler<Inst, Name, Spec, 'doattack'>('doattack', onattack),
  OnHop: <Inst extends HopHost, Name extends string, Spec extends StateGraphSpec = DefaultStateGraphSpec>() =>
    handler<Inst, Name, Spec, 'onhop'>('onhop', onhop),
  TryElectrocuteOnAttacked: try_electrocute_onattacked,
  OnKnockback: <
    Inst extends KnockbackHost,
    Name extends string,
    Spec extends StateGraphSpec = DefaultStateGraphSpec,
  >() => handler<Inst, Name, Spec, 'knockback'>('knockback', (inst, data) => onknockback(inst, data)),
  OnSink: <Inst extends FallHost, Name extends string, Spec extends StateGraphSpec = DefaultStateGraphSpec>() =>
    handler<Inst, Name, Spec, 'onsink'>('onsink', onsink),
  OnFallInVoid: <Inst extends FallHost, Name extends string, Spec extends StateGraphSpec = DefaultStateGraphSpec>() =>
    handler<Inst, Name, Spec, 'onfallinvoid'>('onfallinvoid', onfallinvoid),
  OnSleepEx: <Inst extends SleepExHost, Name extends string, Spec extends StateGraphSpec>() =>
    handler<Inst, Name, Spec, 'gotosleep'>('gotosleep', onsleepex),
  OnWakeEx: <Inst extends SleepExHost, Name extends string, Spec extends StateGraphSpec>() =>
    handler<Inst, Name, Spec, 'onwakeup'>('onwakeup', onwakeex),
  OnSleep: <
    Inst extends CommonStatesInst,
    Name extends string,
    Spec extends StateGraphSpec = DefaultStateGraphSpec,
  >() => handler<Inst, Name, Spec, 'gotosleep'>('gotosleep', onsleep),
  OnFreeze: <
    Inst extends CommonStatesInst,
    Name extends string,
    Spec extends StateGraphSpec = DefaultStateGraphSpec,
  >() => handler<Inst, Name, Spec, 'freeze'>('freeze', onfreeze),
  OnElectrocute: <
    Inst extends CommonStatesInst,
    Name extends string,
    Spec extends StateGraphSpec = DefaultStateGraphSpec,
  >() => handler<Inst, Name, Spec, 'electrocute'>('electrocute', (inst, data) => onelectrocute(inst, asData(data))),
  /** CommonHandlers.OnAttacked(hitreact_cooldown, max_hitreacts, skip_cooldown_fn), Lua 311-323: all optional. */
  OnAttacked: <Inst extends CommonStatesInst, Name extends string, Spec extends StateGraphSpec = DefaultStateGraphSpec>(
    hitreact_cooldown?: number,
    max_hitreacts?: number,
    skip_cooldown_fn?: HitReactSkipCooldownFn,
  ) =>
    handler<Inst, Name, Spec, 'attacked'>('attacked', (inst, data) =>
      onattacked(inst, asData(data), hitreact_cooldown, max_hitreacts, skip_cooldown_fn),
    ),
  /** CommonHandlers.HitRecoveryDelay(inst, delay, max_hitreacts, skip_cooldown_fn). */
  HitRecoveryDelay: hit_recovery_delay,
  UpdateHitRecoveryDelay: update_hit_recovery_delay,
  ResetHitRecoveryDelay,
  /** CommonHandlers.OnNoSleepTimeEvent(t, fn), Lua 1688-1696. */
  OnNoSleepTimeEvent,
  OnNoSleepAnimOver,
  /** CommonHandlers.OnNoSleepFrameEvent(frame, fn), Lua 1698-1700. */
  OnNoSleepFrameEvent: <Inst extends SleepExHost, Name extends string, Spec extends StateGraphSpec>(
    frame: number,
    fn?: TimelineEvent<Inst, Name, Spec>['fn'],
  ) => OnNoSleepTimeEvent<Inst, Name, Spec>(frame * FRAMES, fn),
  OnDeath: <
    Inst extends CommonStatesInst,
    Name extends string,
    Spec extends StateGraphSpec = DefaultStateGraphSpec,
  >() => handler<Inst, Name, Spec, 'death'>('death', ondeath),
  OnCorpseChomped: <
    Inst extends CommonStatesInst,
    Name extends string,
    Spec extends StateGraphSpec = DefaultStateGraphSpec,
  >() => handler<Inst, Name, Spec, 'chomped'>('chomped', oncorpsechomped),
};

/** CommonHandlers.OnNoSleepAnimOver(nextstate), Lua 1664-1676. */
function OnNoSleepAnimOver<Inst extends SleepExHost, Name extends string, Spec extends StateGraphSpec>(
  nextstate: Name | ((inst: Inst) => void),
) {
  return handler<Inst, Name, Spec, 'animover'>('animover', inst => {
    const host: SleepExHost = inst;
    if (host.AnimState.AnimDone()) {
      if (host.sg.mem.sleeping) {
        host.sg.goToState('sleep');
      } else if (typeof nextstate === 'string') {
        host.sg.goToState(nextstate);
      } else {
        nextstate(inst);
      }
    }
  });
}

/** Lua 1688-1696: a request to sleep made during a "nosleep" state is taken here instead of `fn`. */
function OnNoSleepTimeEvent<Inst extends SleepExHost, Name extends string, Spec extends StateGraphSpec>(
  t: number,
  fn?: TimelineEvent<Inst, Name, Spec>['fn'],
): TimelineEvent<Inst, Name, Spec> {
  return TimeEvent<Inst, Name, Spec>(t, inst => {
    const host: SleepExHost = inst;
    if (host.sg.mem.sleeping && !host.components.health?.IsDead()) {
      host.sg.goToState('sleep');
    } else if (fn !== undefined) {
      fn(inst);
    }
  });
}

/** An event's data as the electrocute checks read it. */
function asData(data: unknown): ElectrocuteEventData | undefined {
  return data === undefined || data === null ? undefined : (data as ElectrocuteEventData);
}

/**
 * CommonStates.AddSleepStates(states, timelines, fns), Lua 1199-1264. Not ported: fns.onsleepexit (Lua 1229); no
 * ported graph passes it.
 */
function AddSleepStates<Inst extends CommonStatesInst, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  timelines?: {
    starttimeline?: Timeline<Inst, Name, Spec>;
    sleeptimeline?: Timeline<Inst, Name, Spec>;
    waketimeline?: Timeline<Inst, Name, Spec>;
  },
  fns?: { onsleep?: (inst: Inst) => void; onwake?: (inst: Inst) => void },
): void {
  const on = <E extends string>(name: E, fn: (inst: Inst) => void) => handler<Inst, Name, Spec, E>(name, fn);
  states.push(
    State<Inst, Name, Spec>({
      name: 'sleep' as Name,
      tags: ['busy', 'sleeping'],
      onenter: inst => {
        inst.components.locomotor?.StopMoving();
        inst.AnimState.PlayAnimation('sleep_pre');
        // Lua 1208-1210.
        if (fns !== undefined && fns.onsleep !== undefined) {
          fns.onsleep(inst);
        }
      },
      timeline: timelines?.starttimeline,
      events: [on('animover', sleeponanimover), on('onwakeup', onwakeup)],
    }),
    State<Inst, Name, Spec>({
      name: 'sleeping' as Name,
      tags: ['busy', 'sleeping'],
      onenter: onentersleeping,
      timeline: timelines?.sleeptimeline,
      events: [on('animover', sleeponanimover), on('onwakeup', onwakeup)],
    }),
    State<Inst, Name, Spec>({
      name: 'wake' as Name,
      tags: ['busy', 'waking'],
      onenter: inst => {
        inst.components.locomotor?.StopMoving();
        inst.AnimState.PlayAnimation('sleep_pst');
        if (inst.components.sleeper !== undefined && inst.components.sleeper.IsAsleep()) {
          inst.components.sleeper.WakeUp();
        }
        // Lua 1251-1253.
        if (fns !== undefined && fns.onwake !== undefined) {
          fns.onwake(inst);
        }
      },
      timeline: timelines?.waketimeline,
      events: [on('animover', idleonanimover)],
    }),
  );
}

/** OnLocomote's movement intent and the three destinations shared by the walk and run state sets. */
interface LocomoteHost {
  readonly sg: Pick<CommonStatesSG, 'hasStateTag' | 'goToState'>;
  readonly components: {
    locomotor: { WantsToMoveForward(): boolean; WantsToRun(): boolean };
  };
}

function OnLocomote<Inst extends LocomoteHost, Name extends string, Spec extends StateGraphSpec>(
  can_run: boolean,
  can_walk: boolean,
) {
  return handler<Inst, Name, Spec, 'locomote'>(
    'locomote',
    luaFunction('OnLocomote', (inst: Inst) => {
      const {
        sg,
        components: { locomotor },
      } = inst;
      const is_moving = sg.hasStateTag('moving');
      const is_running = sg.hasStateTag('running');
      const is_idling = sg.hasStateTag('idle');
      const should_move = locomotor.WantsToMoveForward();
      const should_run = locomotor.WantsToRun();

      if (is_moving && !should_move) {
        sg.goToState(is_running ? 'run_stop' : 'walk_stop');
      } else if (should_move && (is_idling || (is_moving && is_running !== should_run && can_run && can_walk))) {
        if (can_run && (should_run || !can_walk)) {
          sg.goToState('run_start');
        } else if (can_walk) {
          sg.goToState('walk_start');
        }
      }
    }),
  );
}

interface WalkHost extends CommonStateHost<'walk' | 'idle'> {
  readonly sg: CommonStateHost<'walk' | 'idle'>['sg'] & Pick<CommonStatesSG, 'setTimeout'>;
  readonly AnimState: AnimationStateHost['AnimState'] & {
    GetCurrentAnimationLength(): number;
    PushAnimation(name: string, loop?: boolean): void;
  };
  readonly components: { locomotor: { WalkForward(): void; StopMoving(): void } };
}

/** Lua 560-564: `local function get_loco_anim`; an override clip is a name or a function of the inst. */
const get_loco_anim = luaFunction(
  'get_loco_anim',
  <Inst>(inst: Inst, override: string | ((inst: Inst) => string) | undefined, defaultAnim: string): string => {
    if (override === undefined) {
      return defaultAnim;
    }
    return typeof override !== 'function' ? override : override(inst);
  },
);

/**
 * CommonStates.AddWalkStates(states, timelines, anims, softstop, delaystart, fns), Lua 677-759. Not ported: a softstop
 * function (Lua 741) and the onupdate `fns` hooks (Lua 696, 725, 750); no ported graph passes them.
 */
function AddWalkStates<Inst extends WalkHost, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  timelines?: {
    starttimeline?: Timeline<Inst, Name, Spec>;
    walktimeline?: Timeline<Inst, Name, Spec>;
    endtimeline?: Timeline<Inst, Name, Spec>;
  },
  anims?: { startwalk?: string; walk?: string; stopwalk?: string },
  softstop = false,
  delaystart = false,
  fns?: {
    startonenter?: (inst: Inst) => void;
    startonexit?: (inst: Inst) => void;
    walkonenter?: (inst: Inst) => void;
    walkonexit?: (inst: Inst) => void;
    endonenter?: (inst: Inst) => void;
    endonexit?: (inst: Inst) => void;
  },
): void {
  const walk_start_onenter = luaFunction('walk_start.onenter', (inst: Inst) => {
    // Lua 683-685: this has to run before WalkForward so that startonenter has a chance to update the walk speed
    fns?.startonenter?.(inst);
    // Lua 686-690.
    if (delaystart) {
      inst.components.locomotor.StopMoving();
    } else {
      inst.components.locomotor.WalkForward();
    }
    inst.AnimState.PlayAnimation(get_loco_anim(inst, anims?.startwalk, 'walk_pre'));
  });
  const walk_onenter = luaFunction('walk.onenter', (inst: Inst) => {
    fns?.walkonenter?.(inst);
    inst.components.locomotor.WalkForward();
    inst.AnimState.PlayAnimation(get_loco_anim(inst, anims?.walk, 'walk_loop'), true);
    inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
  });
  const walk_stop_onenter = luaFunction('walk_stop.onenter', (inst: Inst) => {
    fns?.endonenter?.(inst);
    inst.components.locomotor.StopMoving();
    // Lua 741-745
    if (softstop) {
      inst.AnimState.PushAnimation(get_loco_anim(inst, anims?.stopwalk, 'walk_pst'), false);
    } else {
      inst.AnimState.PlayAnimation(get_loco_anim(inst, anims?.stopwalk, 'walk_pst'));
    }
  });
  states.push(
    State<Inst, Name, Spec>({
      name: 'walk_start' as Name,
      tags: ['moving', 'canrotate'],
      onenter: walk_start_onenter,
      timeline: timelines?.starttimeline,
      onexit: fns?.startonexit,
      events: [handler<Inst, Name, Spec, 'animover'>('animover', walkonanimover)],
    }),
    State<Inst, Name, Spec>({
      name: 'walk' as Name,
      tags: ['moving', 'canrotate'],
      onenter: walk_onenter,
      timeline: timelines?.walktimeline,
      onexit: fns?.walkonexit,
      ontimeout: walkontimeout,
    }),
    State<Inst, Name, Spec>({
      name: 'walk_stop' as Name,
      tags: ['canrotate'],
      onenter: walk_stop_onenter,
      timeline: timelines?.endtimeline,
      onexit: fns?.endonexit,
      events: [handler<Inst, Name, Spec, 'animqueueover'>('animqueueover', idleonanimover)],
    }),
  );
}

export const runonanimover = luaFunction('runonanimover', (inst: CommonStateHost<'run'>): void => {
  if (inst.AnimState.AnimDone()) {
    inst.sg.goToState('run');
  }
});

export const runontimeout = luaFunction('runontimeout', (inst: CommonStateHost<'run'>): void => {
  inst.sg.goToState('run');
});

interface RunHost extends CommonStateHost<'run' | 'idle'> {
  readonly sg: CommonStateHost<'run' | 'idle'>['sg'] & Pick<CommonStatesSG, 'setTimeout'>;
  readonly AnimState: AnimationStateHost['AnimState'] & {
    GetCurrentAnimationLength(): number;
    PushAnimation(name: string, loop?: boolean): void;
  };
  readonly components: { locomotor: { RunForward(): void; StopMoving(): void } };
}

/**
 * CommonStates.AddRunStates(states, timelines, anims, softstop, delaystart, fns), Lua 577-659. Not ported: a softstop
 * function (Lua 641) and the onupdate `fns` hooks (Lua 596, 625, 650); no ported graph passes them.
 */
function AddRunStates<Inst extends RunHost, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  timelines?: {
    starttimeline?: Timeline<Inst, Name, Spec>;
    runtimeline?: Timeline<Inst, Name, Spec>;
    endtimeline?: Timeline<Inst, Name, Spec>;
  },
  anims?: { startrun?: string; run?: string; stoprun?: string },
  softstop = false,
  delaystart = false,
  fns?: {
    startonenter?: (inst: Inst) => void;
    startonexit?: (inst: Inst) => void;
    runonenter?: (inst: Inst) => void;
    runonexit?: (inst: Inst) => void;
    endonenter?: (inst: Inst) => void;
    endonexit?: (inst: Inst) => void;
  },
): void {
  const run_start_onenter = luaFunction('run_start.onenter', (inst: Inst) => {
    // Lua 583-585: this has to run before RunForward so that startonenter has a chance to update the run speed
    fns?.startonenter?.(inst);
    // Lua 586-590.
    if (delaystart) {
      inst.components.locomotor.StopMoving();
    } else {
      inst.components.locomotor.RunForward();
    }
    inst.AnimState.PlayAnimation(get_loco_anim(inst, anims?.startrun, 'run_pre'));
  });
  const run_onenter = luaFunction('run.onenter', (inst: Inst) => {
    fns?.runonenter?.(inst);
    inst.components.locomotor.RunForward();
    inst.AnimState.PlayAnimation(get_loco_anim(inst, anims?.run, 'run_loop'), true);
    inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
  });
  const run_stop_onenter = luaFunction('run_stop.onenter', (inst: Inst) => {
    fns?.endonenter?.(inst);
    inst.components.locomotor.StopMoving();
    // Lua 641-645
    if (softstop) {
      inst.AnimState.PushAnimation(get_loco_anim(inst, anims?.stoprun, 'run_pst'), false);
    } else {
      inst.AnimState.PlayAnimation(get_loco_anim(inst, anims?.stoprun, 'run_pst'));
    }
  });
  states.push(
    // Lua 578-604.
    State<Inst, Name, Spec>({
      name: 'run_start' as Name,
      tags: ['moving', 'running', 'canrotate'],
      onenter: run_start_onenter,
      timeline: timelines?.starttimeline,
      onexit: fns?.startonexit,
      events: [handler<Inst, Name, Spec, 'animover'>('animover', runonanimover)],
    }),
    // Lua 606-630.
    State<Inst, Name, Spec>({
      name: 'run' as Name,
      tags: ['moving', 'running', 'canrotate'],
      onenter: run_onenter,
      timeline: timelines?.runtimeline,
      onexit: fns?.runonexit,
      ontimeout: runontimeout,
    }),
    // Lua 632-658.
    State<Inst, Name, Spec>({
      name: 'run_stop' as Name,
      tags: ['idle'],
      onenter: run_stop_onenter,
      timeline: timelines?.endtimeline,
      onexit: fns?.endonexit,
      events: [handler<Inst, Name, Spec, 'animqueueover'>('animqueueover', idleonanimover)],
    }),
  );
}

interface SleepExHost extends AnimationStateHost {
  readonly sg: Pick<CommonStatesSG, 'goToState' | 'hasStateTag' | 'hasAnyStateTag'> & {
    readonly mem: { sleeping?: boolean };
    readonly statemem: { continuesleeping?: boolean; exitingSleep?: boolean };
  };
  readonly components: {
    health?: { IsDead(): boolean };
    locomotor?: { StopMoving(): void };
    sleeper?: { IsAsleep(): boolean; WakeUp(): void };
    drownable?: Pick<Drownable, 'GetFallingReason'>;
  };
}

export const onsleepex = luaFunction('onsleepex', (inst: SleepExHost) => {
  inst.sg.mem.sleeping = true;
  if (!inst.components.health?.IsDead()) {
    const fallingreason = inst.components.drownable && inst.components.drownable.GetFallingReason();
    if (fallingreason !== undefined && inst.sg.hasStateTag('jumping')) {
      inst.sg.goToState(fallingreason === 'ocean' ? 'sink' : 'abyss_fall');
    } else if (!inst.sg.hasAnyStateTag('nosleep', 'sleeping')) {
      inst.sg.goToState('sleep');
    }
  }
});

export const onwakeex = luaFunction('onwakeex', (inst: SleepExHost) => {
  inst.sg.mem.sleeping = false;
  if (
    !inst.sg.statemem.exitingSleep &&
    inst.sg.hasStateTag('sleeping') &&
    !inst.sg.hasStateTag('nowake') &&
    !inst.components.health?.IsDead()
  ) {
    inst.sg.statemem.continuesleeping = true;
    inst.sg.goToState('wake');
  }
});

export const sleepexonanimover = luaFunction('sleepexonanimover', (inst: SleepExHost) => {
  if (inst.AnimState.AnimDone()) {
    inst.sg.statemem.continuesleeping = true;
    inst.sg.goToState(inst.sg.mem.sleeping ? 'sleeping' : 'wake');
  }
});

export const sleepingexonanimover = luaFunction('sleepingexonanimover', (inst: SleepExHost) => {
  if (inst.AnimState.AnimDone()) {
    inst.sg.statemem.continuesleeping = true;
    inst.sg.goToState('sleeping');
  }
});

export const wakeexonanimover = luaFunction('wakeexonanimover', (inst: SleepExHost) => {
  if (inst.AnimState.AnimDone()) {
    inst.sg.goToState(inst.sg.mem.sleeping ? 'sleep' : 'idle');
  }
});

/**
 * CommonStates.AddSleepExStates(states, timelines, fns), Lua 1722-1812. Not ported: every `fns` hook but onsleep (Lua
 * 1749-1751, 1761-1763, 1779-1781, 1799-1801, 1812); no ported graph passes them.
 */
function AddSleepExStates<Inst extends SleepExHost, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  timelines?: {
    starttimeline?: Timeline<Inst, Name, Spec>;
    sleeptimeline?: Timeline<Inst, Name, Spec>;
    waketimeline?: Timeline<Inst, Name, Spec>;
  },
  fns?: {
    onsleep?: (inst: Inst) => void;
    onexitsleep?: (inst: Inst) => void;
    onsleeping?: (inst: Inst) => void;
    onexitsleeping?: (inst: Inst) => void;
    onwake?: (inst: Inst) => void;
    onexitwake?: (inst: Inst) => void;
  },
): void {
  const sleep_onenter = luaFunction('sleep.onenter', (inst: Inst) => {
    inst.components.locomotor?.StopMoving();
    inst.AnimState.PlayAnimation('sleep_pre');
    // Lua 1732-1734
    fns?.onsleep?.(inst);
  });
  const sleeping_onenter = luaFunction('sleeping.onenter', (inst: Inst) => {
    // Lua 1763-1765
    inst.components.locomotor?.StopMoving();
    inst.AnimState.PlayAnimation('sleep_loop');
    // Lua 1758-1760
    fns?.onsleeping?.(inst);
  });
  const wake_onenter = luaFunction('wake.onenter', (inst: Inst) => {
    inst.components.locomotor?.StopMoving();
    inst.AnimState.PlayAnimation('sleep_pst');
    if (inst.components.sleeper?.IsAsleep()) {
      inst.components.sleeper.WakeUp();
    }
    // Lua 1791-1793
    fns?.onwake?.(inst);
  });
  const exitSleep = (inst: Inst) => {
    if (!inst.sg.statemem.continuesleeping && inst.components.sleeper?.IsAsleep()) {
      // Entity events are synchronous in TS. WakeUp clears mem.sleeping while the old state is still current.
      inst.sg.statemem.exitingSleep = true;
      inst.components.sleeper.WakeUp();
    }
  };
  states.push(
    State<Inst, Name, Spec>({
      name: 'sleep' as Name,
      tags: ['busy', 'sleeping', 'nowake'],
      onenter: sleep_onenter,
      timeline: timelines?.starttimeline,
      events: [handler<Inst, Name, Spec, 'animover'>('animover', sleepexonanimover)],
      onexit: inst => {
        exitSleep(inst);
        // Lua 1745-1747
        fns?.onexitsleep?.(inst);
      },
    }),
    State<Inst, Name, Spec>({
      name: 'sleeping' as Name,
      tags: ['busy', 'sleeping'],
      onenter: sleeping_onenter,
      timeline: timelines?.sleeptimeline,
      events: [handler<Inst, Name, Spec, 'animover'>('animover', sleepingexonanimover)],
      onexit: inst => {
        exitSleep(inst);
        // Lua 1773-1775
        fns?.onexitsleeping?.(inst);
      },
    }),
    State<Inst, Name, Spec>({
      name: 'wake' as Name,
      tags: ['busy', 'waking', 'nosleep'],
      onenter: wake_onenter,
      timeline: timelines?.waketimeline,
      events: [handler<Inst, Name, Spec, 'animover'>('animover', wakeexonanimover)],
      // Lua 1803
      onexit: fns?.onexitwake,
    }),
  );
}

/** CommonStates.AddFrozenStates(states, onoverridesymbols, onclearsymbols), Lua 1339-1382. */
function AddFrozenStates<Inst extends CommonStatesInst, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  onoverridesymbols?: (inst: Inst) => void,
  onclearsymbols?: (inst: Inst) => void,
): void {
  const on = <E extends string>(name: E, fn: (inst: Inst) => void) => handler<Inst, Name, Spec, E>(name, fn);
  states.push(
    State<Inst, Name, Spec>({
      name: 'frozen' as Name,
      tags: ['busy', 'frozen'],
      onenter:
        onoverridesymbols !== undefined
          ? inst => {
              onenterfrozenpre(inst);
              onoverridesymbols(inst);
              onenterfrozenpst(inst);
            }
          : onenterfrozen,
      events: [on('unfreeze', onunfreeze), on('onthaw', onthaw)],
      onexit:
        onclearsymbols !== undefined
          ? inst => {
              onexitfrozen(inst);
              onclearsymbols(inst);
            }
          : onexitfrozen,
    }),
    State<Inst, Name, Spec>({
      name: 'thaw' as Name,
      tags: ['busy', 'thawing'],
      onenter:
        onoverridesymbols !== undefined
          ? inst => {
              onenterthawpre(inst);
              onoverridesymbols(inst);
              onenterthawpst(inst);
            }
          : onenterthaw,
      events: [on('unfreeze', onunfreeze)],
      onexit:
        onclearsymbols !== undefined
          ? inst => {
              onexitthaw(inst);
              onclearsymbols(inst);
            }
          : onexitthaw,
    }),
  );
}

/**
 * CommonStates.AddCombatStates(states, timelines, anims, fns, data), Lua 1385-1468. Not ported: anims.attack and
 * anims.death, and the fns attackanimfn, attackexit, deathenter and deathexit, which no ported graph passes.
 */
function AddCombatStates<Inst extends CommonStatesInst, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  timelines?: {
    hittimeline?: Timeline<Inst, Name, Spec>;
    attacktimeline?: Timeline<Inst, Name, Spec>;
    deathtimeline?: Timeline<Inst, Name, Spec>;
  },
  anims?: { hit?: string | ((inst: Inst) => string) },
  fns?: {
    deathanimfn?: (inst: Inst, data: unknown) => string | undefined;
    onhitanimover?: (inst: Inst) => void;
  },
  data?: { has_corpse_handler?: boolean },
): void {
  const on = <E extends string>(name: E, fn: (inst: Inst) => void) => handler<Inst, Name, Spec, E>(name, fn);
  states.push(
    State<Inst, Name, Spec>({
      name: 'hit' as Name,
      tags: ['hit', 'busy'],
      onenter: inst => {
        inst.components.locomotor?.StopMoving();
        const hit = anims?.hit ?? 'hit';
        inst.AnimState.PlayAnimation(typeof hit === 'function' ? hit(inst) : hit);
        if (inst.SoundEmitter !== undefined && inst.sounds?.hit !== undefined) {
          inst.SoundEmitter.PlaySound(inst.sounds.hit);
        }
        update_hit_recovery_delay(inst);
      },
      timeline: timelines?.hittimeline,
      events: [on('animover', fns?.onhitanimover ?? idleonanimover)],
    }),
    State<Inst, Name, Spec>({
      name: 'attack' as Name,
      tags: ['attack', 'busy'],
      onenter: (inst, target) => {
        inst.components.locomotor?.StopMoving();
        inst.AnimState.PlayAnimation('atk');
        inst.components.combat?.StartAttack();
        // Cached to force the target to be the same one later in the timeline.
        (inst.sg.statemem as { target?: unknown }).target = target;
      },
      timeline: timelines?.attacktimeline,
      events: [on('animover', idleonanimover)],
    }),
    State<Inst, Name, Spec>({
      name: 'death' as Name,
      tags: ['busy'],
      onenter: (inst, params) => {
        inst.components.locomotor?.StopMoving();
        inst.AnimState.PlayAnimation(fns?.deathanimfn?.(inst, params) ?? 'death');
        RemovePhysicsColliders(inst);
        inst.DropDeathLoot();
      },
      events: data?.has_corpse_handler ? [on('animover', oncorpsedeathanimover)] : undefined,
      timeline: timelines?.deathtimeline,
    }),
  );
}

/** CommonStates.AddHitState(states, timeline, anim), Lua 1471-1502. Not ported: an `anim` function (Lua 1482). */
function AddHitState<Inst extends CommonStatesInst, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  timeline?: Timeline<Inst, Name, Spec>,
  anim?: string,
): void {
  states.push(
    State<Inst, Name, Spec>({
      name: 'hit' as Name,
      tags: ['hit', 'busy'],
      onenter: inst => {
        inst.components.locomotor?.StopMoving();

        const hitanim = anim === undefined ? 'hit' : anim;

        inst.AnimState.PlayAnimation(hitanim);

        if (inst.SoundEmitter !== undefined && inst.sounds !== undefined && inst.sounds.hit !== undefined) {
          inst.SoundEmitter.PlaySound(inst.sounds.hit);
        }

        update_hit_recovery_delay(inst);
      },
      timeline,
      events: [handler<Inst, Name, Spec, 'animover'>('animover', idleonanimover)],
    }),
  );
}

/** CommonStates.AddDeathState(states, timeline, anim, fns, data), Lua 1595-1622. Not ported: the `fns` hooks (Lua 1606-1608, 1620). */
function AddDeathState<Inst extends CommonStatesInst, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  timeline?: Timeline<Inst, Name, Spec>,
  anim?: string,
  _fns?: undefined,
  data?: { has_corpse_handler?: boolean },
): void {
  states.push(
    State<Inst, Name, Spec>({
      name: 'death' as Name,
      tags: ['busy'],
      onenter: inst => {
        inst.components.locomotor?.StopMoving();
        inst.AnimState.PlayAnimation(anim ?? 'death');
        RemovePhysicsColliders(inst);
        inst.DropDeathLoot();
      },
      timeline,
      events: data?.has_corpse_handler
        ? [handler<Inst, Name, Spec, 'animover'>('animover', oncorpsedeathanimover)]
        : undefined,
    }),
  );
}

/** An electrocute clip: a name, or a function of the inst that may leave the default. */
type ElectrocuteAnim<Inst> = string | ((inst: Inst) => string | undefined);

/** CommonStates.AddElectrocuteStates(states, timelines, anims, fns), Lua 1505-1594. */
function AddElectrocuteStates<Inst extends CommonStatesInst, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  timelines?: { loop?: Timeline<Inst, Name, Spec>; pst?: Timeline<Inst, Name, Spec> },
  anims?: { loop?: ElectrocuteAnim<Inst>; pst?: ElectrocuteAnim<Inst> },
  fns?: {
    loop_onenter?: (inst: Inst) => void;
    loop_onexit?: (inst: Inst) => void;
    pst_onenter?: (inst: Inst) => void;
    pst_onexit?: (inst: Inst) => void;
    onanimover?: (inst: Inst) => void;
  },
): void {
  const animOf = (inst: Inst, anim: ElectrocuteAnim<Inst> | undefined, fallback: string): string =>
    (typeof anim === 'function' ? anim(inst) : anim) ?? fallback;
  states.push(
    State<Inst, Name, Spec>({
      name: 'electrocute' as Name,
      tags: ['electrocute', 'hit', 'busy', 'noelectrocute', 'nosleep'],
      onenter: (inst, raw) => {
        const data = asData(raw);
        ClearStatusAilments(inst);
        inst.components.sleeper?.WakeUp();
        inst.components.locomotor?.StopMoving();

        inst.sg.statemem.data = data;

        inst.AnimState.PlayAnimation(animOf(inst, anims?.loop, 'shock_loop'), true);

        if (inst.SoundEmitter && inst.sounds?.hit) {
          inst.SoundEmitter.PlaySound(inst.sounds.hit);
        }

        const duration = CalcEntityElectrocuteDuration(inst, data && data.duration);

        update_hit_recovery_delay(inst);
        update_electrocute_recovery_delay(inst);
        inst.sg.statemem.fx = spawn_electrocute_fx(inst, data, duration);

        inst.sg.setTimeout(duration);

        fns?.loop_onenter?.(inst);
        inst.PushEvent('startelectrocute');
      },
      timeline: timelines?.loop,
      ontimeout: inst => {
        inst.components.sleeper?.WakeUp();
        inst.sg.statemem.not_interrupted = true;
        inst.sg.goToState('electrocute_pst');
      },
      onexit: inst => {
        if (inst.sg.mem.burn_on_electrocute) {
          const data = asData(inst.sg.statemem.data);
          if (!(data && data.noburn) && inst.components.burnable && !inst.components.burnable.IsBurning()) {
            const attackdata = (data && data.attackdata) || data;
            inst.components.burnable.Ignite(
              undefined,
              attackdata && (attackdata.weapon || attackdata.attacker),
              attackdata && attackdata.attacker,
            );
          }
        }
        fns?.loop_onexit?.(inst);
      },
    }),
    State<Inst, Name, Spec>({
      name: 'electrocute_pst' as Name,
      tags: ['electrocute', 'hit', 'busy', 'noelectrocute'],
      onenter: inst => {
        inst.components.locomotor?.StopMoving();
        inst.AnimState.PlayAnimation(animOf(inst, anims?.pst, 'shock_pst'));
        fns?.pst_onenter?.(inst);
      },
      timeline: timelines?.pst,
      events: [handler<Inst, Name, Spec, 'animover'>('animover', fns?.onanimover ?? idleonanimover)],
      onexit: fns?.pst_onexit,
    }),
  );
}

/** The data `knockback` carries. The radius is in DST units. */
export interface KnockbackData {
  readonly knocker?: {
    isValid(): boolean;
    getPosition(): Vector3;
    readonly rotation: number;
  };
  readonly radius?: number;
  readonly strengthmult?: number;
  readonly forcelanded?: boolean;
}

/** What the knockback states keep in statemem, speeds in DST units per second, and read from sg.mem. */
export interface KnockbackMem {
  sleeping?: boolean;
  noknockback?: boolean;
  reverse?: boolean;
  speed?: number;
  dspeed?: number;
  limitmask?: number;
  needstoland?: boolean;
  landed?: boolean;
}

/** What the knockback states reach on their inst. */
export interface KnockbackHost extends AnimationStateHost {
  readonly sg: Pick<CommonStatesSG, 'goToState' | 'hasState' | 'hasStateTag' | 'hasAnyStateTag' | 'stateName'> & {
    readonly mem: KnockbackMem;
    readonly statemem: KnockbackMem & SleepExHost['sg']['statemem'];
    addStateTag(tag: string): void;
    removeStateTag(tag: string): void;
  };
  readonly components: {
    readonly health?: { IsDead(): boolean };
    readonly locomotor?: { StopMoving(): void };
    readonly sleeper?: { IsAsleep(): boolean; WakeUp(): void };
    readonly amphibiouscreature?: { CheckSwimming(): void };
    readonly drownable?: Pick<Drownable, 'CheckDrownable' | 'GetFallingReason'>;
    readonly inventoryitem?: { SetLanded(is_landed: boolean, should_poll_for_landing: boolean): void };
  };
  readonly physics: Pick<
    PhysicsState,
    'Stop' | 'SetMotorVelOverride' | 'ClearMotorVelOverride' | 'CollidesWith' | 'ClearCollidesWith' | 'GetCollisionMask'
  >;
  readonly SoundEmitter?: { PlaySound(path: SoundEventPath): void };
  readonly rotation: number;
  isValid(): boolean;
  setRotation(degrees: number): void;
  getPosition(): Vector3;
  setPosition(x: number, y: number, z: number): void;
  hasTag(tag: string): boolean;
}

// Lua 3124-3150
export const try_knockback_onevent = luaFunction(
  'try_knockback_onevent',
  (inst: KnockbackHost, data: KnockbackData | undefined, ongotostatefn?: (inst: KnockbackHost) => void): void => {
    // Lua 3126-3127
    if (!(inst.sg.hasAnyStateTag('nointerrupt', 'noknockback') || inst.sg.mem.noknockback)) {
      // Lua 3129
      let state: string | undefined;
      // Lua 3130
      const swimming = inst.hasTag('swimming');
      if (
        // Lua 3131-3136. Not ported (Lua 3135): no creature with these states wears heavyarmor.
        //   (inst.components.inventory and inst.components.inventory:EquipHasTag("heavyarmor"))
        inst.sg.hasState('knockbacklanded') &&
        (data?.forcelanded || swimming || inst.hasTag('heavybody'))
      ) {
        // Lua 3138
        state = 'knockbacklanded';
      } else if (
        // Lua 3139
        inst.sg.hasState('knockback') &&
        !swimming
      ) {
        // Lua 3140
        state = 'knockback';
      }
      // Lua 3143-3147
      if (state !== undefined) {
        ongotostatefn?.(inst);
        inst.sg.goToState(state, data);
      }
    }
  },
);

// Lua 3152-3156
export const onknockback = luaFunction(
  'onknockback',
  (inst: KnockbackHost, data: EventData<'knockback'> | undefined): void => {
    // Lua 3153-3154
    if (!inst.components.health?.IsDead()) {
      try_knockback_onevent(inst, data);
    }
  },
);

// Lua 3221-3232
const _knockback_onexit = luaFunction('_knockback_onexit', (inst: KnockbackHost): void => {
  // Lua 3222-3225
  if (inst.sg.statemem.speed !== undefined) {
    inst.physics.ClearMotorVelOverride();
    inst.physics.Stop();
  }
  // Lua 3226-3228
  if (inst.sg.statemem.limitmask) {
    inst.physics.CollidesWith(inst.sg.statemem.limitmask);
  }
  // Lua 3229-3231
  if (inst.sg.statemem.needstoland && inst.components.inventoryitem) {
    inst.components.inventoryitem.SetLanded(true, false);
  }
});

/** The knocker's push both states' onenter start with (Lua 3245-3269, 3382-3404); `strength` is their 10 and 9. */
function KnockbackSpeed(
  inst: KnockbackHost,
  data: KnockbackData | undefined,
  strength: number,
  speedmult: number,
): number {
  let speed = 0;
  if (data && data.radius !== undefined && data.knocker && data.knocker.isValid()) {
    const from = data.knocker.getPosition();
    const at = inst.getPosition();
    const dx = from.x - at.x;
    const dz = from.z - at.z;
    const dsq = dx * dx + dz * dz;
    const rangesq = (data.radius * WORLD_SCALE) ** 2;
    const k = dsq < rangesq ? (0.3 * dsq) / rangesq - 1 : -0.7;
    speed = (data.strengthmult ?? 1) * strength * k;
    if (speed < 0) {
      const rot = inst.rotation;
      const rot1 = dsq > 0 ? (Math.atan2(-dz, dx) * 180) / Math.PI : data.knocker.rotation + 180;
      if (DiffAngle(rot, rot1) > 90) {
        inst.sg.statemem.reverse = true;
        inst.setRotation(rot1 + 180);
        inst.physics.SetMotorVelOverride(-speed * speedmult * WORLD_SCALE, 0, 0);
      } else {
        inst.setRotation(rot1);
        inst.physics.SetMotorVelOverride(speed * speedmult * WORLD_SCALE, 0, 0);
      }
    }
  }
  if (speed < 0) {
    inst.sg.statemem.speed = speed;
    inst.sg.statemem.dspeed = 0;
  }
  return speed;
}

/** Both states' onupdate (Lua 3298-3322, 3416-3433): slow down by a growing step, then `stopped`. */
function KnockbackUpdate(
  inst: KnockbackHost,
  acceleration: number,
  speedmult: number,
  stopped: (inst: KnockbackHost) => void,
): void {
  const { statemem } = inst.sg;
  if (statemem.speed === undefined) {
    return;
  }
  const speed = statemem.speed + statemem.dspeed!;
  if (speed < 0) {
    statemem.speed = speed;
    statemem.dspeed! += acceleration;
    inst.physics.SetMotorVelOverride((statemem.reverse ? -speed : speed) * speedmult * WORLD_SCALE, 0, 0);
  } else {
    statemem.speed = undefined;
    statemem.dspeed = undefined;
    inst.physics.ClearMotorVelOverride();
    inst.physics.Stop();
    stopped(inst);
  }
}

/** CommonStates.AddKnockbackStates(states, timelines, anims, fns, speedmult), Lua 3234-3454. */
function AddKnockbackStates<Inst extends KnockbackHost, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  timelines?: { knockback?: Timeline<Inst, Name, Spec>; knockbacklanded?: Timeline<Inst, Name, Spec> },
  anims?: { knockback?: ElectrocuteAnim<Inst>; knockbacklanded?: ElectrocuteAnim<Inst> },
  fns?: {
    knockback_onenter?: (inst: Inst, data: KnockbackData | undefined) => void;
    knockback_onexit?: (inst: Inst) => void;
    knockback_onanimover?: string | ((inst: Inst) => void);
    knockbacklanded_onenter?: (inst: Inst, data: KnockbackData | undefined) => void;
    knockbacklanded_onexit?: (inst: Inst) => void;
    knockbacklanded_onanimover?: Name | ((inst: Inst) => void);
  },
  // Lua 3235
  speedmult = 1,
): void {
  const animOf = (inst: Inst, anim: ElectrocuteAnim<Inst> | undefined, fallback: string): string =>
    (typeof anim === 'function' ? anim(inst) : anim) ?? fallback;
  const frame = (at: number, fn: (inst: Inst) => void) => TimeEvent<Inst, Name, Spec>(at * FRAMES, fn);
  states.push(
    // Lua 3237-3372
    State<Inst, Name, Spec>({
      name: 'knockback' as Name,
      tags: ['knockback', 'busy', 'nosleep', 'nofreeze', 'noelectrocute', 'jumping'],
      onenter: (inst, raw) => {
        const data = raw as KnockbackData | undefined;
        const host: KnockbackHost = inst;
        // Lua 3242-3243
        inst.components.locomotor?.StopMoving();
        inst.AnimState.PlayAnimation(animOf(inst, anims?.knockback, 'knockback'));
        // Lua 3245-3273
        const speed = KnockbackSpeed(inst, data, 10, speedmult);
        // Lua 3275-3281. Not ported: IsPointInWalledOffVRS, as no virtual room is walled off here.
        if (speed < 0 && !inst.hasTag('companion')) {
          const limitmask = inst.physics.GetCollisionMask() & COLLISION.LIMITS;
          if (limitmask !== 0) {
            inst.physics.ClearCollidesWith(limitmask);
            host.sg.statemem.limitmask = limitmask;
          }
        }
        // Lua 3283-3291
        if (inst.components.inventoryitem && !inst.hasTag('flying')) {
          const { x, z } = inst.getPosition();
          inst.setPosition(x, 0, z);
          inst.components.inventoryitem.SetLanded(false, false);
          host.sg.statemem.needstoland = true;
        }
        // Lua 3293-3295
        fns?.knockback_onenter?.(inst, data);
      },
      // Lua 3298-3322
      onupdate: luaFunction('knockback.onupdate', (inst: Inst): void =>
        KnockbackUpdate(inst, 0.075, speedmult, ({ sg, physics }) => {
          if (sg.statemem.landed) {
            sg.removeStateTag('jumping');
          }
          if (sg.statemem.limitmask) {
            physics.CollidesWith(sg.statemem.limitmask);
            sg.statemem.limitmask = undefined;
          }
        }),
      ),
      // Lua 3164-3206, 3324-3327
      timeline: [
        ...(timelines?.knockback ?? []),
        frame(12, inst => {
          const { sg }: KnockbackHost = inst;
          // Lua 3167-3172
          if (inst.components.drownable) {
            inst.components.drownable.CheckDrownable();
            if (!inst.isValid() || sg.stateName !== 'knockback') {
              return;
            }
          }
          // Lua 3173-3178
          if (inst.components.amphibiouscreature) {
            inst.components.amphibiouscreature.CheckSwimming();
            if (sg.stateName !== 'knockback') {
              return;
            }
          }
          // Lua 3179-3182
          if (sg.statemem.limitmask) {
            inst.physics.CollidesWith(sg.statemem.limitmask);
            sg.statemem.limitmask = undefined;
          }
          // Lua 3183-3189
          if (sg.statemem.needstoland) {
            sg.statemem.needstoland = undefined;
            inst.SoundEmitter?.PlaySound('dontstarve/movement/bodyfall_dirt');
            inst.components.inventoryitem?.SetLanded(true, false);
          }
          // Lua 3190
          sg.statemem.landed = true;
        }),
        frame(14, inst => {
          const { sg }: KnockbackHost = inst;
          sg.removeStateTag('nofreeze');
          sg.removeStateTag('noelectrocute');
        }),
        frame(32, inst => {
          const { sg }: KnockbackHost = inst;
          inst.components.sleeper?.WakeUp();
          sg.removeStateTag('nosleep');
          sg.addStateTag('caninterrupt');
        }),
        frame(35, inst => (inst as KnockbackHost).sg.removeStateTag('busy')),
      ],
      events: [
        // Lua 3331-3341
        handler<Inst, Name, Spec, 'ms_enterwater'>('ms_enterwater', inst => {
          const { sg }: KnockbackHost = inst;
          // Not ported (Lua 3332, 3334): GetCombatFxSize's splash_green_small and splash_green_large.
          SpawnPrefab('splash_green', inst.getPosition().clone().setY(0));
          sg.goToState(sg.mem.sleeping ? 'sleep' : 'idle');
        }),
        handler<Inst, Name, Spec, 'animover'>('animover', inst => {
          const { sg }: KnockbackHost = inst;
          // Lua 3343
          if (inst.AnimState.AnimDone()) {
            // Lua 3344-3349
            if (inst.components.drownable) {
              inst.components.drownable.CheckDrownable();
              if (sg.stateName !== 'knockback') {
                return;
              }
            }
            // Lua 3350-3359
            if (sg.mem.sleeping) {
              sg.goToState('sleep');
            } else {
              const nextstate = fns?.knockback_onanimover ?? 'idle';
              if (typeof nextstate === 'string') {
                sg.goToState(nextstate);
              } else {
                nextstate(inst);
              }
            }
          }
        }),
      ],
      // Lua 3365-3371
      onexit: inst => {
        _knockback_onexit(inst);
        fns?.knockback_onexit?.(inst);
      },
    }),
    // Lua 3374-3453
    State<Inst, Name, Spec>({
      name: 'knockbacklanded' as Name,
      tags: ['knockback', 'busy', 'nosleep', 'nofreeze', 'noelectrocute', 'jumping'],
      onenter: (inst, raw) => {
        const data = raw as KnockbackData | undefined;
        // Lua 3379-3380
        inst.components.locomotor?.StopMoving();
        inst.AnimState.PlayAnimation(animOf(inst, anims?.knockbacklanded, 'hit'));
        // Lua 3382-3409
        KnockbackSpeed(inst, data, 9, speedmult);
        // Lua 3411-3413
        fns?.knockbacklanded_onenter?.(inst, data);
      },
      // Lua 3416-3433
      onupdate: inst => KnockbackUpdate(inst, 0.15, speedmult, ({ sg }) => sg.removeStateTag('jumping')),
      // Lua 3208-3219, 3435-3438
      timeline: [
        ...(timelines?.knockbacklanded ?? []),
        frame(6, inst => {
          const { sg }: KnockbackHost = inst;
          sg.removeStateTag('nofreeze');
          sg.removeStateTag('noelectrocute');
          inst.components.sleeper?.WakeUp();
          sg.removeStateTag('nosleep');
          sg.addStateTag('caninterrupt');
        }),
      ],
      // Lua 3440-3443
      events: [CommonHandlers.OnNoSleepAnimOver<Inst, Name, Spec>(fns?.knockbacklanded_onanimover ?? ('idle' as Name))],
      // Lua 3445-3452
      onexit: inst => {
        _knockback_onexit(inst);
        fns?.knockbacklanded_onexit?.(inst);
      },
    }),
  );
}

/** CommonStates.AddInitState(states, default_state). */
function AddInitState<Inst extends object, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  default_state: Name,
): void {
  states.push(
    State<Inst, Name, Spec>({
      name: 'init' as Name,
      onenter: inst => {
        const graph: CommonStatesSG = inst.sg;
        graph.goToState('is_corpse' in inst && inst.is_corpse ? 'corpse_idle' : default_state);
      },
    }),
  );
}

interface IdleHost {
  AnimState: {
    PlayAnimation(clip: string, loop: boolean): void;
    PushAnimation(clip: string, loop: boolean): void;
    IsCurrentAnimation(clip: string): boolean;
    AnimDone(): boolean;
    GetCurrentAnimationLength(): number;
  };
  components: { locomotor: { StopMoving(): void } };
}
// commonstates.lua AddIdle, with a static anim_override.
function AddIdle<I extends IdleHost, N extends string, Spec extends StateGraphSpec = DefaultStateGraphSpec>(
  states: StateDefinition<I, N, Spec>[],
  funny: N,
  clip: string,
  random: () => number,
  timeline?: StateDefinition<I, N, Spec>['timeline'],
  // SGpig.lua and SGbunnyman.lua write this state out themselves, ending on animqueueover.
  over: 'animover' | 'animqueueover' = 'animover',
) {
  const next = () => (random() < 0.1 ? funny : ('idle' as N));
  states.push({
    name: 'idle' as N,
    tags: ['idle', 'canrotate'],
    onenter(inst, pushanim) {
      inst.components.locomotor.StopMoving();
      if (pushanim) {
        if (typeof pushanim === 'string') {
          inst.AnimState.PlayAnimation(pushanim, false);
        }
        inst.AnimState.PushAnimation(clip, true);
      } else {
        if (!inst.AnimState.IsCurrentAnimation(clip)) {
          inst.AnimState.PlayAnimation(clip, true);
        }
        inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
      }
    },
    timeline,
    ontimeout: inst => (inst.sg as CommonStatesSG).goToState(next()),
    events: [
      {
        name: over,
        fn: inst => {
          if (inst.AnimState.AnimDone()) {
            (inst.sg as CommonStatesSG).goToState(next());
          }
        },
      },
    ],
  });
}
/** CommonStates.AddSimpleState's fns; only onenter is ported, the one a ported graph passes. */
export interface SimpleStateFns<I> {
  readonly onenter?: (inst: I, params?: unknown) => void;
}
// Lua 457-484
function AddSimpleState<I extends IdleHost, N extends string>(
  states: StateDefinition<I, N>[],
  name: N,
  anim: string,
  tags?: string[],
  finishstate?: N,
  timeline?: TimelineEvent<I, N>[],
  fns?: SimpleStateFns<I>,
) {
  states.push({
    name,
    tags: tags ?? [],
    onenter(inst, params) {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(anim, false);
      fns?.onenter?.(inst, params);
    },
    timeline,
    events: [
      {
        name: 'animover',
        fn: inst => {
          if (inst.AnimState.AnimDone()) {
            (inst.sg as CommonStatesSG).goToState(finishstate ?? 'idle');
          }
        },
      },
    ],
  });
}

/** Lua 2464-2485: the spark and the sound of a pick on `target`. */
export const PlayMiningFX = luaFunction(
  'PlayMiningFX',
  (
    inst: { readonly SoundEmitter?: { PlaySound(sound: SoundEventPath): void } },
    target:
      | {
          isValid(): boolean;
          hasTag(tag: string): boolean;
          HasOneOfTags(tags: readonly string[]): boolean;
          getPosition(): Vector3;
        }
      | undefined,
    nosound?: boolean,
  ): void => {
    if (target !== undefined && target.isValid()) {
      const frozen = target.hasTag('frozen');
      const moonglass = target.HasOneOfTags(['moonglass', 'LunarBuildup']);
      const crystal = target.hasTag('crystal');
      SpawnPrefab(
        (frozen && 'mining_ice_fx') ||
          (moonglass && 'mining_moonglass_fx') ||
          (crystal && 'mining_crystal_fx') ||
          'mining_fx',
        target.getPosition(),
      );
      if (!nosound && inst.SoundEmitter !== undefined) {
        inst.SoundEmitter.PlaySound(
          (frozen && 'dontstarve_DLC001/common/iceboulder_hit') ||
            ((moonglass || crystal) && 'turnoftides/common/together/moon_glass/mine') ||
            'dontstarve/wilson/use_pick_rock',
        );
      }
    }
  },
);

// Lua 487-521
const performbufferedaction = luaFunction('performbufferedaction', (inst: { PerformBufferedAction(): unknown }) => {
  inst.PerformBufferedAction();
});
function AddSimpleActionState<
  I extends IdleHost & { PerformBufferedAction(): unknown },
  N extends string,
  Spec extends StateGraphSpec = DefaultStateGraphSpec,
>(states: StateDefinition<I, N, Spec>[], name: N, anim: string, time: number, tags: string[]) {
  states.push({
    name,
    tags,
    onenter(inst) {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(anim, false);
    },
    timeline: [TimeEvent<I, N>(time, inst => performbufferedaction(inst))],
    events: [
      {
        name: 'animover',
        fn: inst => {
          if (inst.AnimState.AnimDone()) {
            (inst.sg as CommonStatesSG).goToState('idle');
          }
        },
      },
    ],
  });
}
/** The inst AddCorpseStates' corpse state reads besides CommonStatesInst. */
export interface CorpseInst extends CommonStatesInst {
  persists: boolean;
  addTag(tag: string): void;
  readonly AnimState: CommonStatesInst['AnimState'] & { GetCurrentAnimationNumFrames(): number };
  readonly components: CommonStatesInst['components'] & {
    health?: { readonly destroytime?: number };
    locomotor?: { Stop(): void };
  };
  /** The inst's ErodeAway, which DoCorpseErode starts now. */
  readonly erosion: { start(delay?: number): void };
}

/**
 * CommonStates.AddCorpseStates(states, anims, fns, overridecorpseprefab), Lua 2521-2636: the mob's `corpse` state, and
 * its corpse prefab's corpse_idle and corpse_hit. A graph here has no name, so `overridecorpseprefab` is given for
 * `inst.sg.sg.name.."corpse"` too, where that prefab is ported.
 */
function AddCorpseStates<Inst extends CorpseInst, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  anims?: {
    corpse?: (inst: Inst) => readonly [anim: string, loop: boolean] | undefined;
    corpse_hit?: string;
  },
  fns?: { corpseonenter?: (inst: Inst) => void; corpseonerode?: (inst: Inst) => void },
  overridecorpseprefab?: string,
): void {
  // Lua 2524-2530
  const DoCorpseErode = (inst: Inst): void => {
    inst.erosion.start();
    fns?.corpseonerode?.(inst);
  };
  // Lua 2509-2527
  const TryReplaceWithCorpsePrefab = (inst: Inst): void => {
    const corpse =
      overridecorpseprefab === undefined
        ? undefined
        : TryEntityToCorpse(inst as unknown as PrefabInstance, overridecorpseprefab);
    if (corpse !== undefined) {
      // Not ported (Lua 2548-2549): fns.corpseoncreate, which no ported graph passes.
      return;
    }
    inst.addTag('NOCLICK');
    inst.persists = false;
    RemovePhysicsColliders(inst);
    // time since death anim started
    const delay =
      (inst.components.health?.destroytime ?? 2) - (inst.sg.statemem as { deathtimeelapsed: number }).deathtimeelapsed;
    if (delay > 0) {
      inst.sg.setTimeout(delay);
    } else {
      DoCorpseErode(inst);
    }
  };
  // Lua 2529-2563
  states.push(
    State<Inst, Name, Spec>({
      name: 'corpse' as Name,
      tags: ['dead', 'busy', 'noattack', 'noknockback'],
      onenter: inst => {
        // Lua 2534-2536
        fns?.corpseonenter?.(inst);
        // Assuming the death animation is one animation. Is there a case where it's split up?
        (inst.sg.statemem as { deathtimeelapsed?: number }).deathtimeelapsed =
          (inst.AnimState.GetCurrentAnimationNumFrames() + 1) * FRAMES;
        if (inst.components.locomotor !== undefined) {
          inst.components.locomotor.Stop();
        }
        if (inst.components.health?.is_corpsing) {
          // Lua 2546-2547: FunctionOrValue(anims.corpse, inst).
          const [anim, loop] = anims?.corpse?.(inst) ?? [undefined, undefined];
          inst.AnimState.PlayAnimation(anim ?? 'corpse', loop);
        }
      },
      events: [
        // For sleep cases.
        handler<Inst, Name, Spec, 'forcecorpsereplace'>('forcecorpsereplace', TryReplaceWithCorpsePrefab),
      ],
      timeline: [TimeEvent<Inst, Name, Spec>(1 * FRAMES, TryReplaceWithCorpsePrefab)], // a 1 frame delay in case we are loading
      ontimeout: DoCorpseErode,
    }),
    // For corpse prefab
    // Lua 2585-2601
    State<Inst, Name, Spec>({
      name: 'corpse_idle' as Name,
      tags: ['corpse', 'noknockback'],
      // Not ported (Lua 2592-2594): start_anim, which no ported corpse is entered with.
      onenter: inst => {
        const [anim, loop] = anims?.corpse?.(inst) ?? [undefined, undefined];
        inst.AnimState.PlayAnimation(anim ?? 'corpse', loop);
      },
    }),
    // Lua 2603-2636
    State<Inst, Name, Spec>({
      name: 'corpse_hit' as Name,
      tags: ['corpse', 'hit', 'noknockback'],
      // Not ported (Lua 2610-2612): data.weapon_sound_modifier, which no source of `chomped` sends.
      onenter: inst => {
        inst.AnimState.PlayAnimation(anims?.corpse_hit ?? 'corpse_hit');
        inst.SoundEmitter?.PlaySound(GetCreatureImpactSound(inst, 'dull') as SoundEventPath);
      },
      timeline: [
        // Allow being hit again.
        TimeEvent<Inst, Name, Spec>(6 * FRAMES, inst => (inst.sg as CommonStatesSG).removeStateTag('hit')),
      ],
      events: [
        handler<Inst, Name, Spec, 'animover'>('animover', inst => {
          if (inst.AnimState.AnimDone()) {
            (inst.sg as CommonStatesSG).goToState('corpse_idle');
          }
        }),
      ],
    }),
  );
}

/** What the mutant AddLunarPreRiftMutationStates spawns may have. */
type MutantInst = PrefabInstance & {
  sg?: { goToState(name: 'corpse_prerift_mutate_pst'): void };
  OnMutatePost?(): void;
  LoadCorpseData?(corpse: PrefabInstance): void;
};

/** What the corpse's side of the mutation reaches on its inst. */
interface MutatingCorpse extends PrefabInstance {
  DropCorpseLoot(): void;
}

/**
 * CommonStates.AddLunarPreRiftMutationStates(states, timelines, anims, fns, data), Lua 2657-2745. Not ported, as no
 * ported graph passes them: fns.mutate_createmutant, mutatepst_onenter and mutatepst_onanimover.
 */
function AddLunarPreRiftMutationStates<Inst extends CorpseInst, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  timelines: { mutate_timeline?: Timeline<Inst, Name, Spec>; mutatepst_timeline?: Timeline<Inst, Name, Spec> },
  anims: { mutate?: string; mutate_pst?: string },
  fns: { mutate_onenter?: (inst: Inst) => void },
  data: { mutated_spawn_timing: number; post_mutate_state?: Name },
): void {
  states.push(
    // These states are played on the corpse
    State<Inst, Name, Spec>({
      name: 'corpse_prerift_mutate' as Name,
      tags: ['prerift_mutating'],
      onenter: (inst: Inst, mutantprefab?: unknown) => {
        fns.mutate_onenter?.(inst);
        inst.AnimState.PlayAnimation(anims.mutate ?? 'reviving');
        (inst.sg as CommonStatesSG).setTimeout(data.mutated_spawn_timing);
        (inst.sg.statemem as { mutantprefab?: string }).mutantprefab = mutantprefab as string;
      },
      ontimeout: inst => {
        const corpse = inst as unknown as MutatingCorpse;
        const { mutantprefab } = inst.sg.statemem as { mutantprefab: string };
        const mutant = SpawnPrefab(mutantprefab, corpse.getPosition()) as unknown as MutantInst;
        mutant.setRotation(corpse.rotation);

        if (mutant.sg !== undefined) {
          mutant.sg.goToState('corpse_prerift_mutate_pst');
        } else {
          mutant.OnMutatePost?.(); // For special cases like the moon spider den
        }

        mutant.LoadCorpseData?.(corpse);

        corpse.addTag('NOCLICK');
        corpse.addTag('NOBLOCK');
        corpse.removeTag('creaturecorpse');
        removeComponent(corpse, 'inspectable');
        removeComponent(corpse, 'burnable');
        removeComponent(corpse, 'propagator');
        corpse.DropCorpseLoot();
        corpse.DynamicShadow!.Enable(false);

        (inst.sg as CommonStatesSG).removeStateTag('prerift_mutating');
        corpse.OnEntitySleep = () => corpse.remove();
        corpse.persists = false;
      },
      events: [handler<Inst, Name, Spec, 'animover'>('animover', inst => (inst as unknown as MutatingCorpse).remove())],
      timeline: timelines.mutate_timeline,
    }),
    // These states are played on the actual mutation mob
    State<Inst, Name, Spec>({
      name: 'corpse_prerift_mutate_pst' as Name,
      tags: ['prerift_mutating', 'busy'],
      onenter: inst => {
        inst.components.locomotor!.Stop();
        inst.AnimState.PlayAnimation(anims.mutate_pst ?? 'mutated_spawn');
      },
      timeline: timelines.mutatepst_timeline,
      events: [
        handler<Inst, Name, Spec, 'animover'>('animover', inst => {
          if (inst.AnimState.AnimDone()) {
            (inst.sg as CommonStatesSG).goToState(data.post_mutate_state ?? 'idle');
          }
        }),
      ],
    }),
  );
}
/** What AddAmphibiousCreatureHopStates reaches on its inst. Positions are world units. */
export interface AmphibiousHopHost extends AnimationStateHost {
  readonly sg: Pick<CommonStatesSG, 'goToState' | 'setTimeout'> & {
    readonly statemem: { swimming?: boolean; timeout?: boolean; tryexit?: boolean; embarked?: boolean };
  };
  readonly AnimState: AnimationStateHost['AnimState'] & { IsCurrentAnimation(name: string): boolean };
  readonly components: {
    readonly embarker: { HasDestination(): boolean; StartMoving(): void; Embark(): void; Cancel(): void };
    readonly locomotor: {
      runspeed: number;
      readonly dest?: unknown;
      RunForward(): void;
      StopMoving(): void;
      WantsToMoveForward(): boolean;
    };
    readonly amphibiouscreature: { OnEnterOcean(): void; OnExitOcean(): void };
  };
  readonly physics: { ClearCollidesWith(group: number): void; CollidesWith(group: number): void };
  /** inst.landspeed: the run speed hop_pre sets when it has no destination. */
  readonly landspeed?: number;
  hasTag(tag: string): boolean;
  getPosition(): { readonly x: number; readonly y: number; readonly z: number };
  GetCurrentPlatform(): unknown;
  /** TheWorld.Map:IsVisualGroundAtPoint(x, y, z). */
  IsVisualGroundAtPoint(point: { readonly x: number; readonly y: number; readonly z: number }): boolean;
}

type HopStateName = 'hop_pre' | 'hop_pst' | 'hop_antic';

/**
 * CommonStates.AddAmphibiousCreatureHopStates(states, config, anims, timelines, updates), Lua 1012-1180. `updates` is
 * a parameter the Lua never reads.
 */
function AddAmphibiousCreatureHopStates<
  Inst extends AmphibiousHopHost,
  Name extends string,
  Spec extends StateGraphSpec,
>(
  states: StateDefinition<Inst, Name, Spec>[],
  config?: {
    swimming_clear_collision_frame?: number;
    onenters?: Partial<Record<HopStateName, (inst: Inst) => void>>;
    onexits?: Partial<Record<HopStateName, (inst: Inst) => void>>;
  },
  anims?: { pre?: string; loop?: string; pst?: string; antic?: string },
  timelines?: Partial<Record<HopStateName, Timeline<Inst, Name, Spec>>>,
  updates?: unknown,
): void {
  void updates;
  // Lua 1013-1015
  config = config ?? {};
  anims = anims ?? {};
  timelines = { ...(timelines ?? {}) };
  // Lua 1017-1018
  const onenters = config.onenters;
  const onexits = config.onexits;
  // Lua 1020-1026
  const base_hop_pre_timeline = [
    TimeEvent<Inst, Name, Spec>(config.swimming_clear_collision_frame ?? 0, inst => {
      if (inst.sg.statemem.swimming) {
        inst.physics.ClearCollidesWith(COLLISION.LIMITS);
      }
    }),
  ];
  // Lua 1027
  timelines.hop_pre =
    timelines.hop_pre === undefined ? base_hop_pre_timeline : [...timelines.hop_pre, ...base_hop_pre_timeline];
  const { pre = 'jump', loop = 'jump_loop', pst = 'jump_pst', antic = 'jump_antic' } = anims;
  const landing = (inst: Inst) => {
    const p = inst.getPosition();
    return !inst.IsVisualGroundAtPoint(p) && inst.GetCurrentPlatform() === undefined;
  };

  // Lua 1029-1114
  states.push(
    State<Inst, Name, Spec>({
      name: 'hop_pre' as Name,
      tags: ['doing', 'busy', 'jumping', 'canrotate'],
      onenter: inst => {
        inst.sg.statemem.swimming = inst.hasTag('swimming');
        inst.AnimState.PlayAnimation(pre);
        if (!inst.sg.statemem.swimming) {
          inst.physics.ClearCollidesWith(COLLISION.LIMITS);
        }
        if (inst.components.embarker.HasDestination()) {
          inst.sg.setTimeout(18 * FRAMES);
          inst.components.embarker.StartMoving();
        } else {
          inst.sg.setTimeout(18 * FRAMES);
          if (inst.landspeed) {
            inst.components.locomotor.runspeed = inst.landspeed;
          }
          inst.components.locomotor.RunForward();
        }

        if (onenters?.hop_pre !== undefined) {
          onenters.hop_pre(inst);
        }
      },
      onupdate: luaFunction('hop_pre.onupdate', (inst: Inst, _dt?: number) => {
        if (inst.components.embarker.HasDestination()) {
          if (inst.sg.statemem.embarked) {
            inst.components.embarker.Embark();
            inst.sg.goToState('hop_pst', false);
          } else if (inst.sg.statemem.timeout) {
            inst.components.embarker.Cancel();

            inst.sg.goToState('hop_pst', landing(inst));
          }
        } else if (
          inst.sg.statemem.timeout ||
          (inst.sg.statemem.tryexit && inst.sg.statemem.swimming === inst.IsVisualGroundAtPoint(inst.getPosition())) ||
          (!inst.components.locomotor.dest && !inst.components.locomotor.WantsToMoveForward())
        ) {
          inst.components.embarker.Cancel();
          inst.sg.goToState('hop_pst', landing(inst));
        }
      }),
      timeline: timelines.hop_pre,
      ontimeout: inst => {
        inst.sg.statemem.timeout = true;
      },
      events: [
        EventHandler<Inst, Name, 'done_embark_movement', Spec>('done_embark_movement', inst => {
          if (!inst.AnimState.IsCurrentAnimation('jump_loop')) {
            inst.AnimState.PlayAnimation(loop, false);
            inst.components.amphibiouscreature.OnExitOcean();
          }
          inst.sg.statemem.embarked = true;
        }),
        EventHandler<Inst, Name, 'animover', Spec>('animover', inst => {
          if (!inst.AnimState.IsCurrentAnimation('jump_loop')) {
            if (inst.AnimState.AnimDone()) {
              if (!inst.components.embarker.HasDestination()) {
                inst.sg.statemem.tryexit = true;
              }
            }
            inst.AnimState.PlayAnimation(loop, false);

            inst.components.amphibiouscreature.OnExitOcean();
          }
        }),
      ],
      onexit: inst => {
        inst.physics.CollidesWith(COLLISION.LIMITS);
        if (inst.components.embarker.HasDestination()) {
          inst.components.embarker.Cancel();
        }

        if (onexits?.hop_pre !== undefined) {
          onexits.hop_pre(inst);
        }
      },
    }),
    // Lua 1116-1150
    State<Inst, Name, Spec>({
      name: 'hop_pst' as Name,
      tags: ['busy', 'jumping'],
      onenter: (inst, land_in_water) => {
        if (land_in_water) {
          inst.components.amphibiouscreature.OnEnterOcean();
        } else {
          inst.components.amphibiouscreature.OnExitOcean();
        }

        if (onenters?.hop_pst !== undefined) {
          onenters.hop_pst(inst);
        }

        inst.AnimState.PlayAnimation(pst);
      },
      timeline: timelines.hop_pst,
      events: [
        EventHandler<Inst, Name, 'animover', Spec>('animover', inst => {
          if (inst.AnimState.AnimDone()) {
            inst.sg.goToState('idle');
          }
        }),
      ],
      onexit: inst => {
        if (onexits?.hop_pst !== undefined) {
          onexits.hop_pst(inst);
        }
      },
    }),
    // Lua 1152-1179
    State<Inst, Name, Spec>({
      name: 'hop_antic' as Name,
      tags: ['doing', 'busy', 'jumping', 'canrotate'],
      onenter: inst => {
        inst.components.locomotor.StopMoving();
        inst.sg.statemem.swimming = inst.hasTag('swimming');

        inst.AnimState.PlayAnimation(antic);

        inst.sg.setTimeout(30 * FRAMES);

        if (onenters?.hop_antic !== undefined) {
          onenters.hop_antic(inst);
        }
      },
      timeline: timelines.hop_antic,
      ontimeout: inst => {
        inst.sg.goToState('hop_pre');
      },
      onexit: inst => {
        if (onexits?.hop_antic !== undefined) {
          onexits.hop_antic(inst);
        }
      },
    }),
  );
}

/** What the sink and void fall states keep in statemem. */
export interface FallMem {
  collisionmask?: number;
  has_anim?: boolean;
  isteleporting?: boolean;
}

/** What the sink and void fall states reach on their inst. */
export interface FallHost extends AnimationStateHost {
  readonly sg: Pick<CommonStatesSG, 'goToState' | 'hasStateTag'> & { readonly statemem: FallMem };
  readonly components: CommonStatesInst['components'] & {
    readonly health?: { IsDead(): boolean; SetInvincible(invincible: boolean): void };
    readonly locomotor: { Stop(): void; Clear(): void };
    readonly drownable?: Drownable;
    readonly herdmember?: { Leave(): void };
    readonly combat?: { DropTarget(): void };
  };
  readonly AnimState: AnimationStateHost['AnimState'] & { PushAnimation(name: string, loop?: boolean): void };
  readonly physics: Pick<PhysicsState, 'GetCollisionMask' | 'SetCollisionMask'>;
  readonly DynamicShadow?: { Enable(enabled: boolean): void };
  ClearBufferedAction(): void;
  StopBrain(reason?: string): void;
  RestartBrain(reason?: string): void;
  Hide(): void;
  Show(): void;
  getPosition(): Vector3;
}

/** anims.washashore and anims.voiddrop: one clip, or a queue of them. */
type LandedAnims = string | readonly string[];

// Lua 2109-2113
export const onsink = luaFunction('onsink', (inst: FallHost, data: EventData<'onsink'>): void => {
  if (
    (inst.components.health === undefined || !inst.components.health.IsDead()) &&
    !inst.sg.hasStateTag('drowning') &&
    inst.components.drownable !== undefined &&
    inst.components.drownable.ShouldDrown()
  ) {
    inst.sg.goToState('sink', data);
  }
});

// Lua 2119-2130
const DoWashAshore = luaFunction('DoWashAshore', (inst: FallHost, skip_splash?: boolean): void => {
  // Lua 2120-2122
  if (!skip_splash) {
    SpawnPrefab('splash_green', inst.getPosition());
  }
  // Lua 2124-2129
  inst.sg.statemem.isteleporting = true;
  inst.Hide();
  if (inst.components.health !== undefined) {
    inst.components.health.SetInvincible(true);
  }
  inst.components.drownable!.WashAshore();
});

// Lua 2289-2293
export const onfallinvoid = luaFunction('onfallinvoid', (inst: FallHost, data: EventData<'onfallinvoid'>): void => {
  if (
    (inst.components.health === undefined || !inst.components.health.IsDead()) &&
    !inst.sg.hasStateTag('falling') &&
    inst.components.drownable !== undefined &&
    inst.components.drownable.ShouldFallInVoid()
  ) {
    inst.sg.goToState('abyss_fall', data);
  }
});

// Lua 2299-2315
const DoVoidFall = luaFunction('DoVoidFall', (inst: FallHost, skip_vfx?: boolean): void => {
  // Lua 2300-2304
  if (!skip_vfx) {
    SpawnPrefab('fallingswish_clouds', inst.getPosition());
    // Not ported (Lua 2303): fallingswish_lines, which draws in LAYER_BELOW_GROUND (fx.lua 3205).
    //   SpawnPrefab("fallingswish_lines").Transform:SetPosition(x, y, z)
  }
  // Lua 2305-2309
  inst.sg.statemem.isteleporting = true;
  inst.Hide();
  if (inst.components.health !== undefined) {
    inst.components.health.SetInvincible(true);
  }
  // Lua 2310-2314. Not ported (Lua 2313): inst:PutBackOnGround(); only a drownable inst gets here.
  inst.components.drownable!.VoidArrive();
});

/** The start of both falls (Lua 2143-2149, 2321-2327): it stops, and collides with the ground alone. */
function FallOnEnter(inst: FallHost): void {
  inst.ClearBufferedAction();
  inst.components.locomotor.Stop();
  inst.components.locomotor.Clear();
  inst.sg.statemem.collisionmask = inst.physics.GetCollisionMask();
  inst.physics.SetCollisionMask(COLLISION.GROUND);
}

/** Their arrival (Lua 2188-2191, 2365-2368). */
function FallOnArrive(inst: FallHost): void {
  if (inst.components.sleeper && inst.components.sleeper.IsAsleep()) {
    inst.components.sleeper.WakeUp();
  }
  ClearStatusAilments(inst as unknown as CommonStatesInst);
}

/** What both leave (Lua 2196-2217, 2373-2394). */
function FallOnExit(inst: FallHost): void {
  if (inst.sg.statemem.collisionmask !== undefined) {
    inst.physics.SetCollisionMask(inst.sg.statemem.collisionmask);
  }
  if (inst.sg.statemem.isteleporting) {
    if (inst.components.health !== undefined) {
      inst.components.health.SetInvincible(false);
    }
    inst.Show();
  }
  if (inst.DynamicShadow !== undefined) {
    inst.DynamicShadow.Enable(true);
  }
  if (inst.components.herdmember !== undefined) {
    inst.components.herdmember.Leave();
  }
  if (inst.components.combat !== undefined) {
    inst.components.combat.DropTarget();
  }
}

/** The clips it lies with once landed (Lua 2233-2246, 2414-2428). */
function PlayLandedAnims(inst: FallHost, anims: LandedAnims = ['sleep_loop', 'sleep_pst']): void {
  const [first, ...rest] = typeof anims === 'string' ? [anims] : anims;
  inst.AnimState.PlayAnimation(first);
  for (const v of rest) {
    inst.AnimState.PushAnimation(v, false);
  }
}

/** CommonStates.AddSinkAndWashAshoreStates(states, anims, timelines, fns, data), Lua 2132-2282. */
function AddSinkAndWashAshoreStates<Inst extends FallHost, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  anims: { readonly sink?: string; readonly washashore?: LandedAnims } = {},
  timelines: { sink?: Timeline<Inst, Name, Spec>; washashore?: Timeline<Inst, Name, Spec> } = {},
  fns: {
    sink_onenter?: (inst: Inst) => void;
    sink_onexit?: (inst: Inst) => void;
    washashore_onenter?: (inst: Inst) => void;
    washashore_onexit?: (inst: Inst) => void;
  } = {},
  data: { readonly skip_splash?: boolean } = {},
): void {
  states.push(
    // Lua 2138-2225
    State<Inst, Name, Spec>({
      name: 'sink' as Name,
      tags: ['busy', 'nopredict', 'nomorph', 'drowning', 'nointerrupt', 'nosleep'],
      onenter: (inst, raw) => {
        const data = raw as EventData<'onsink'>;
        // Lua 2143-2149
        FallOnEnter(inst);
        // Lua 2151-2155
        inst.components.drownable!.OnFallInOcean(data?.shore_pt);
        // Lua 2157-2161
        if (inst.DynamicShadow !== undefined) {
          inst.DynamicShadow.Enable(false);
        }
        inst.StopBrain('sinking');
        // Lua 2163-2169
        const skip_anim = data?.noanim;
        if (anims.sink !== undefined && !skip_anim) {
          (inst as FallHost).sg.statemem.has_anim = true;
          inst.AnimState.PlayAnimation(anims.sink);
        } else {
          DoWashAshore(inst, skip_anim);
        }
        // Lua 2171-2173
        fns.sink_onenter?.(inst);
      },
      timeline: timelines.sink,
      events: [
        // Lua 2180-2184
        handler<Inst, Name, Spec, 'animover'>('animover', inst => {
          if ((inst as FallHost).sg.statemem.has_anim && inst.AnimState.AnimDone()) {
            DoWashAshore(inst, data.skip_splash);
          }
        }),
        // Lua 2186-2192
        handler<Inst, Name, Spec, 'on_washed_ashore'>('on_washed_ashore', inst => {
          FallOnArrive(inst);
          (inst as FallHost).sg.goToState('washed_ashore');
        }),
      ],
      onexit: inst => {
        // Lua 2196-2217
        FallOnExit(inst);
        // Lua 2219-2223
        fns.sink_onexit?.(inst);
        inst.RestartBrain('sinking');
      },
    }),
    // Lua 2227-2281
    State<Inst, Name, Spec>({
      name: 'washed_ashore' as Name,
      tags: ['doing', 'busy', 'nopredict', 'silentmorph'],
      onenter: inst => {
        // Lua 2232-2246
        inst.components.locomotor.Stop();
        PlayLandedAnims(inst, anims.washashore);
        // Lua 2248-2252
        inst.StopBrain('washed_ashore');
        if (inst.components.drownable !== undefined) {
          inst.components.drownable.TakeDrowningDamage();
        }
        // Lua 2254-2256. Not ported (Lua 2255): washashore_puddle_fx, which lies in LAYER_WORLD_BACKGROUND (fx.lua 1623).
        //   SpawnPrefab("washashore_puddle_fx").Transform:SetPosition(x, 0, z)
        const { x, z } = inst.getPosition();
        SpawnPrefab('splash_green', new Vector3(x, 0, z));
        // Lua 2258-2260
        fns.washashore_onenter?.(inst);
      },
      timeline: timelines.washashore,
      events: [
        // Lua 2267-2271
        handler<Inst, Name, Spec, 'animqueueover'>('animqueueover', idleonanimover),
      ],
      // Lua 2274-2280
      onexit: inst => {
        fns.washashore_onexit?.(inst);
        inst.RestartBrain('washed_ashore');
      },
    }),
  );
}

/** CommonStates.AddVoidFallStates(states, anims, timelines, fns, options), Lua 2317-2459. */
function AddVoidFallStates<Inst extends FallHost, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  anims?: { readonly fallinvoid?: string; readonly voiddrop?: LandedAnims },
  timelines?: { fallinvoid?: Timeline<Inst, Name, Spec>; voiddrop?: Timeline<Inst, Name, Spec> },
  fns?: {
    fallinvoid_onenter?: (inst: Inst) => void;
    fallinvoid_onexit?: (inst: Inst) => void;
    voiddrop_onenter?: (inst: Inst) => void;
    voiddrop_onexit?: (inst: Inst) => void;
  },
  options?: { readonly skip_vfx?: boolean },
): void {
  states.push(
    // Lua 2318-2402
    State<Inst, Name, Spec>({
      name: 'abyss_fall' as Name,
      tags: ['busy', 'nopredict', 'nomorph', 'falling', 'nointerrupt', 'nosleep'],
      onenter: (inst, raw) => {
        const data = raw as EventData<'onfallinvoid'>;
        // Lua 2323-2329
        FallOnEnter(inst);
        // Lua 2331-2335
        inst.components.drownable!.OnFallInVoid(data?.teleport_pt);
        // Lua 2337-2341
        if (inst.DynamicShadow !== undefined) {
          inst.DynamicShadow.Enable(false);
        }
        inst.StopBrain('abyss_fall');
        // Lua 2343-2350
        const skip_anim = data?.noanim;
        if (!skip_anim && anims?.fallinvoid !== undefined) {
          (inst as FallHost).sg.statemem.has_anim = true;
          inst.AnimState.PlayAnimation(anims.fallinvoid);
        } else {
          DoVoidFall(inst, options?.skip_vfx || skip_anim);
        }
        // Lua 2352-2354
        fns?.fallinvoid_onenter?.(inst);
      },
      timeline: timelines?.fallinvoid,
      events: [
        // Lua 2361-2365
        handler<Inst, Name, Spec, 'animover'>('animover', inst => {
          if ((inst as FallHost).sg.statemem.has_anim && inst.AnimState.AnimDone()) {
            DoVoidFall(inst, options?.skip_vfx);
          }
        }),
        // Lua 2367-2373
        handler<Inst, Name, Spec, 'on_void_arrive'>('on_void_arrive', inst => {
          FallOnArrive(inst);
          (inst as FallHost).sg.goToState('abyss_drop');
        }),
      ],
      onexit: inst => {
        FallOnExit(inst);
        inst.RestartBrain('abyss_fall');
        fns?.fallinvoid_onexit?.(inst);
      },
    }),
    // Lua 2404-2458
    State<Inst, Name, Spec>({
      name: 'abyss_drop' as Name,
      tags: ['doing', 'busy', 'nopredict', 'silentmorph'],
      onenter: inst => {
        inst.components.locomotor.Stop();
        PlayLandedAnims(inst, anims?.voiddrop);
        inst.StopBrain('abyss_drop');
        if (!options?.skip_vfx) {
          SpawnPrefab('fallingswish_clouds_fast', inst.getPosition());
        }
        fns?.voiddrop_onenter?.(inst);
      },
      timeline: timelines?.voiddrop,
      events: [handler<Inst, Name, Spec, 'animqueueover'>('animqueueover', idleonanimover)],
      onexit: inst => {
        inst.RestartBrain('abyss_drop');
        fns?.voiddrop_onexit?.(inst);
      },
    }),
  );
}

export const CommonStates = {
  AddAmphibiousCreatureHopStates,
  AddIdle,
  AddSimpleState,
  AddSimpleActionState,
  AddWalkStates,
  AddRunStates,
  AddHitState,
  AddDeathState,
  AddSleepStates,
  AddSleepExStates,
  AddFrozenStates,
  AddCombatStates,
  AddElectrocuteStates,
  AddKnockbackStates,
  AddSinkAndWashAshoreStates,
  AddVoidFallStates,
  AddInitState,
  AddCorpseStates,
  AddLunarPreRiftMutationStates,
};
