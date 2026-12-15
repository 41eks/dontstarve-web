import { TimeEvent } from './stategraph';
import {
  CalcEntityElectrocuteDuration,
  CanEntityBeElectrocuted,
  ELECTROCUTE_DEFAULT_DELAY,
  EntityHasCorpse,
  InventoryIsInsulated,
  IsEntityElectricImmune,
  type ElectrocuteInst,
} from '../../componets/src/componentutil';
import type { EventData } from '../../componets/src/entityEvents';
import { luaFunction } from '../../componets/src/luaTrace';
import type { SoundEventPath } from '../../prefab/src/sound';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import {
  EventHandler,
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
 * into a graph. Ported as far as a ported graph uses them (SGgrassgekko). Not ported: sink / wash-ashore, void fall
 * and the corpse states (no drownable, corpsepersistmanager or creature corpse prefabs); the electrocute_fx prefab
 * (spawn_electrocute_fx returns no fx); pinnable (no prefab ports it).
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
  /** EntityScript:GetDeathLootLevel: deathloothandler is not ported, so 0. */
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

/** onsleep: drownable's falling reason is not ported, so a jumping inst sleeps as any other. */
export const onsleep = luaFunction('onsleep', (inst: CommonStatesInst): void => {
  if (!((inst.components.health && inst.components.health.IsDead()) || inst.sg.hasStateTag('electrocute'))) {
    inst.sg.goToState(inst.sg.hasStateTag('sleeping') ? 'sleeping' : 'sleep');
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

export const onentersleeping = luaFunction('onentersleeping', (inst: AnimationStateHost): void => {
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
  inst.AnimState.OverrideSymbol('swap_frozen', 'frozen.zip', 'frozen');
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
  inst.AnimState.OverrideSymbol('swap_frozen', 'frozen.zip', 'frozen');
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

/** oncorpsedeathanimover: is_corpsing needs CanEntityBecomeCorpse, which is not ported, so it is never set. */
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
  return EventHandler<Inst, Name, E, Spec>(name, (sg, data) => fn(sg.context, data));
}

/** CommonHandlers.OnSleep, OnFreeze, OnElectrocute, OnAttacked() and OnDeath, in that order. */
export const CommonHandlers = {
  OnLocomote,
  TryElectrocuteOnAttacked: try_electrocute_onattacked,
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
  /** CommonHandlers.OnAttacked() with no parameters. */
  OnAttacked: <
    Inst extends CommonStatesInst,
    Name extends string,
    Spec extends StateGraphSpec = DefaultStateGraphSpec,
  >() => handler<Inst, Name, Spec, 'attacked'>('attacked', (inst, data) => onattacked(inst, asData(data))),
  OnDeath: <
    Inst extends CommonStatesInst,
    Name extends string,
    Spec extends StateGraphSpec = DefaultStateGraphSpec,
  >() => handler<Inst, Name, Spec, 'death'>('death', ondeath),
};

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
      onenter: sg => {
        const inst = sg.context;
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
      onenter: sg => onentersleeping(sg.context),
      timeline: timelines?.sleeptimeline,
      events: [on('animover', sleeponanimover), on('onwakeup', onwakeup)],
    }),
    State<Inst, Name, Spec>({
      name: 'wake' as Name,
      tags: ['busy', 'waking'],
      onenter: sg => {
        const inst = sg.context;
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
  readonly AnimState: AnimationStateHost['AnimState'] & { GetCurrentAnimationLength(): number };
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
 * CommonStates.AddWalkStates(states, timelines, anims, softstop, delaystart), Lua 677-759. Not ported: softstop's
 * PushAnimation of the stop clip (Lua 741-742) and the `fns` hooks (Lua 683-685, 694, 696, 711-713, 726, 728, 737-739,
 * 750, 752); no ported graph passes them.
 */
function AddWalkStates<Inst extends WalkHost, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  timelines: {
    starttimeline?: Timeline<Inst, Name, Spec>;
    walktimeline: Timeline<Inst, Name, Spec>;
    endtimeline?: Timeline<Inst, Name, Spec>;
  },
  anims?: { startwalk?: string; walk?: string; stopwalk?: string },
  _softstop?: undefined,
  delaystart = false,
): void {
  const walk_start_onenter = luaFunction('walk_start.onenter', (inst: Inst) => {
    // Lua 686-690.
    if (delaystart) {
      inst.components.locomotor.StopMoving();
    } else {
      inst.components.locomotor.WalkForward();
    }
    inst.AnimState.PlayAnimation(get_loco_anim(inst, anims?.startwalk, 'walk_pre'));
  });
  const walk_onenter = luaFunction('walk.onenter', (inst: Inst) => {
    inst.components.locomotor.WalkForward();
    inst.AnimState.PlayAnimation(get_loco_anim(inst, anims?.walk, 'walk_loop'), true);
    inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
  });
  const walk_stop_onenter = luaFunction('walk_stop.onenter', (inst: Inst) => {
    inst.components.locomotor.StopMoving();
    inst.AnimState.PlayAnimation(get_loco_anim(inst, anims?.stopwalk, 'walk_pst'));
  });
  states.push(
    State<Inst, Name, Spec>({
      name: 'walk_start' as Name,
      tags: ['moving', 'canrotate'],
      onenter: sg => walk_start_onenter(sg.context),
      timeline: timelines.starttimeline,
      events: [handler<Inst, Name, Spec, 'animover'>('animover', walkonanimover)],
    }),
    State<Inst, Name, Spec>({
      name: 'walk' as Name,
      tags: ['moving', 'canrotate'],
      onenter: sg => walk_onenter(sg.context),
      timeline: timelines.walktimeline,
      ontimeout: sg => walkontimeout(sg.context),
    }),
    State<Inst, Name, Spec>({
      name: 'walk_stop' as Name,
      tags: ['canrotate'],
      onenter: sg => walk_stop_onenter(sg.context),
      timeline: timelines.endtimeline,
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
  readonly AnimState: AnimationStateHost['AnimState'] & { GetCurrentAnimationLength(): number };
  readonly components: { locomotor: { RunForward(): void; StopMoving(): void } };
}

/**
 * CommonStates.AddRunStates(states, timelines, anims, softstop, delaystart), Lua 577-659. Not ported: softstop's
 * PushAnimation of the stop clip (Lua 641-642) and the `fns` hooks (Lua 583-585, 594, 596, 611-613, 622, 624, 637-639,
 * 650, 652); no ported graph passes them.
 */
function AddRunStates<Inst extends RunHost, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  timelines?: {
    starttimeline?: Timeline<Inst, Name, Spec>;
    runtimeline?: Timeline<Inst, Name, Spec>;
    endtimeline?: Timeline<Inst, Name, Spec>;
  },
  anims?: { startrun?: string; run?: string; stoprun?: string },
  _softstop?: undefined,
  delaystart = false,
): void {
  const run_start_onenter = luaFunction('run_start.onenter', (inst: Inst) => {
    // Lua 586-590.
    if (delaystart) {
      inst.components.locomotor.StopMoving();
    } else {
      inst.components.locomotor.RunForward();
    }
    inst.AnimState.PlayAnimation(get_loco_anim(inst, anims?.startrun, 'run_pre'));
  });
  const run_onenter = luaFunction('run.onenter', (inst: Inst) => {
    inst.components.locomotor.RunForward();
    inst.AnimState.PlayAnimation(get_loco_anim(inst, anims?.run, 'run_loop'), true);
    inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
  });
  const run_stop_onenter = luaFunction('run_stop.onenter', (inst: Inst) => {
    inst.components.locomotor.StopMoving();
    inst.AnimState.PlayAnimation(get_loco_anim(inst, anims?.stoprun, 'run_pst'));
  });
  states.push(
    // Lua 578-604.
    State<Inst, Name, Spec>({
      name: 'run_start' as Name,
      tags: ['moving', 'running', 'canrotate'],
      onenter: sg => run_start_onenter(sg.context),
      timeline: timelines?.starttimeline,
      events: [handler<Inst, Name, Spec, 'animover'>('animover', runonanimover)],
    }),
    // Lua 606-630.
    State<Inst, Name, Spec>({
      name: 'run' as Name,
      tags: ['moving', 'running', 'canrotate'],
      onenter: sg => run_onenter(sg.context),
      timeline: timelines?.runtimeline,
      ontimeout: sg => runontimeout(sg.context),
    }),
    // Lua 632-658.
    State<Inst, Name, Spec>({
      name: 'run_stop' as Name,
      tags: ['idle'],
      onenter: sg => run_stop_onenter(sg.context),
      timeline: timelines?.endtimeline,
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
  };
}

export const onsleepex = luaFunction('onsleepex', (inst: SleepExHost) => {
  inst.sg.mem.sleeping = true;
  if (!inst.components.health?.IsDead() && !inst.sg.hasAnyStateTag('nosleep', 'sleeping')) {
    inst.sg.goToState('sleep');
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

/** CommonStates.AddSleepExStates(states, timelines), for grounded creatures without custom hooks. */
function AddSleepExStates<Inst extends SleepExHost, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  timelines: { sleeptimeline: Timeline<Inst, Name, Spec> },
  anims = { sleep: 'sleep_pre', sleeping: 'sleep_loop', wake: 'sleep_pst' },
): void {
  const sleep_onenter = luaFunction('sleep.onenter', (inst: Inst) => {
    inst.components.locomotor?.StopMoving();
    inst.AnimState.PlayAnimation(anims.sleep);
  });
  const sleeping_onenter = luaFunction('sleeping.onenter', (inst: Inst) =>
    inst.AnimState.PlayAnimation(anims.sleeping),
  );
  const wake_onenter = luaFunction('wake.onenter', (inst: Inst) => {
    inst.components.locomotor?.StopMoving();
    inst.AnimState.PlayAnimation(anims.wake);
    if (inst.components.sleeper?.IsAsleep()) {
      inst.components.sleeper.WakeUp();
    }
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
      onenter: sg => sleep_onenter(sg.context),
      events: [handler<Inst, Name, Spec, 'animover'>('animover', sleepexonanimover)],
      onexit: sg => exitSleep(sg.context),
    }),
    State<Inst, Name, Spec>({
      name: 'sleeping' as Name,
      tags: ['busy', 'sleeping'],
      onenter: sg => sleeping_onenter(sg.context),
      timeline: timelines.sleeptimeline,
      events: [handler<Inst, Name, Spec, 'animover'>('animover', sleepingexonanimover)],
      onexit: sg => exitSleep(sg.context),
    }),
    State<Inst, Name, Spec>({
      name: 'wake' as Name,
      tags: ['busy', 'waking', 'nosleep'],
      onenter: sg => wake_onenter(sg.context),
      events: [handler<Inst, Name, Spec, 'animover'>('animover', wakeexonanimover)],
    }),
  );
}

/** CommonStates.AddFrozenStates(states): no symbol override hooks. */
function AddFrozenStates<Inst extends CommonStatesInst, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
): void {
  const on = <E extends string>(name: E, fn: (inst: Inst) => void) => handler<Inst, Name, Spec, E>(name, fn);
  states.push(
    State<Inst, Name, Spec>({
      name: 'frozen' as Name,
      tags: ['busy', 'frozen'],
      onenter: sg => onenterfrozen(sg.context),
      events: [on('unfreeze', onunfreeze), on('onthaw', onthaw)],
      onexit: sg => onexitfrozen(sg.context),
    }),
    State<Inst, Name, Spec>({
      name: 'thaw' as Name,
      tags: ['busy', 'thawing'],
      onenter: sg => onenterthaw(sg.context),
      events: [on('unfreeze', onunfreeze)],
      onexit: sg => onexitthaw(sg.context),
    }),
  );
}

/** CommonStates.AddCombatStates(states, timelines, nil, nil, data): the default hit / atk / death clips. */
function AddCombatStates<Inst extends CommonStatesInst, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  timelines?: {
    hittimeline?: Timeline<Inst, Name, Spec>;
    attacktimeline?: Timeline<Inst, Name, Spec>;
    deathtimeline?: Timeline<Inst, Name, Spec>;
  },
  data?: { has_corpse_handler?: boolean },
): void {
  const on = <E extends string>(name: E, fn: (inst: Inst) => void) => handler<Inst, Name, Spec, E>(name, fn);
  states.push(
    State<Inst, Name, Spec>({
      name: 'hit' as Name,
      tags: ['hit', 'busy'],
      onenter: sg => {
        const inst = sg.context;
        inst.components.locomotor?.StopMoving();
        inst.AnimState.PlayAnimation('hit');
        if (inst.SoundEmitter !== undefined && inst.sounds?.hit !== undefined) {
          inst.SoundEmitter.PlaySound(inst.sounds.hit);
        }
        update_hit_recovery_delay(inst);
      },
      timeline: timelines?.hittimeline,
      events: [on('animover', idleonanimover)],
    }),
    State<Inst, Name, Spec>({
      name: 'attack' as Name,
      tags: ['attack', 'busy'],
      onenter: (sg, target) => {
        const inst = sg.context;
        inst.components.locomotor?.StopMoving();
        inst.AnimState.PlayAnimation('atk');
        inst.components.combat?.StartAttack();
        // Cached to force the target to be the same one later in the timeline.
        (sg.statemem as { target?: unknown }).target = target;
      },
      timeline: timelines?.attacktimeline,
      events: [on('animover', idleonanimover)],
    }),
    State<Inst, Name, Spec>({
      name: 'death' as Name,
      tags: ['busy'],
      onenter: sg => {
        const inst = sg.context;
        inst.components.locomotor?.StopMoving();
        inst.AnimState.PlayAnimation('death');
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
      onenter: sg => {
        const inst = sg.context;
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
      onenter: sg => {
        const inst = sg.context;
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

/** CommonStates.AddElectrocuteStates(states, timelines): the default shock_loop / shock_pst clips, no `fns` hooks. */
function AddElectrocuteStates<Inst extends CommonStatesInst, Name extends string, Spec extends StateGraphSpec>(
  states: StateDefinition<Inst, Name, Spec>[],
  timelines?: { loop?: Timeline<Inst, Name, Spec>; pst?: Timeline<Inst, Name, Spec> },
): void {
  states.push(
    State<Inst, Name, Spec>({
      name: 'electrocute' as Name,
      tags: ['electrocute', 'hit', 'busy', 'noelectrocute', 'nosleep'],
      onenter: (sg, raw) => {
        const inst = sg.context;
        const data = asData(raw);
        ClearStatusAilments(inst);
        inst.components.sleeper?.WakeUp();
        inst.components.locomotor?.StopMoving();

        inst.sg.statemem.data = data;

        inst.AnimState.PlayAnimation('shock_loop', true);

        if (inst.SoundEmitter && inst.sounds?.hit) {
          inst.SoundEmitter.PlaySound(inst.sounds.hit);
        }

        const duration = CalcEntityElectrocuteDuration(inst, data && data.duration);

        update_hit_recovery_delay(inst);
        update_electrocute_recovery_delay(inst);
        inst.sg.statemem.fx = spawn_electrocute_fx(inst, data, duration);

        inst.sg.setTimeout(duration);

        inst.PushEvent('startelectrocute');
      },
      timeline: timelines?.loop,
      ontimeout: sg => {
        const inst = sg.context;
        inst.components.sleeper?.WakeUp();
        inst.sg.statemem.not_interrupted = true;
        inst.sg.goToState('electrocute_pst');
      },
      onexit: sg => {
        const inst = sg.context;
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
      },
    }),
    State<Inst, Name, Spec>({
      name: 'electrocute_pst' as Name,
      tags: ['electrocute', 'hit', 'busy', 'noelectrocute'],
      onenter: sg => {
        const inst = sg.context;
        inst.components.locomotor?.StopMoving();
        inst.AnimState.PlayAnimation('shock_pst');
      },
      timeline: timelines?.pst,
      events: [handler<Inst, Name, Spec, 'animover'>('animover', idleonanimover)],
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
      // The graph enters init as it is made, before SetStateGraph sets inst.sg.
      onenter: sg => {
        const graph: CommonStatesSG = sg;
        graph.goToState('is_corpse' in sg.context && sg.context.is_corpse ? 'corpse_idle' : default_state);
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
// commonstates.lua AddIdle, static anim_override and no custom timeline.
function AddIdle<I extends IdleHost, N extends string>(
  states: StateDefinition<I, N>[],
  funny: N,
  clip: string,
  random: () => number,
) {
  const next = () => (random() < 0.1 ? funny : ('idle' as N));
  states.push({
    name: 'idle' as N,
    tags: ['idle', 'canrotate'],
    onenter(sg, pushanim) {
      const inst = sg.context;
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
        sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
      }
    },
    ontimeout: sg => (sg as CommonStatesSG).goToState(next()),
    events: [
      {
        name: 'animover',
        fn: sg => {
          if (sg.context.AnimState.AnimDone()) {
            (sg as CommonStatesSG).goToState(next());
          }
        },
      },
    ],
  });
}
// Lua 487-521
const performbufferedaction = luaFunction('performbufferedaction', (inst: { PerformBufferedAction(): unknown }) => {
  inst.PerformBufferedAction();
});
function AddSimpleActionState<I extends IdleHost & { PerformBufferedAction(): unknown }, N extends string>(
  states: StateDefinition<I, N>[],
  name: N,
  anim: string,
  time: number,
  tags: string[],
) {
  states.push({
    name,
    tags,
    onenter({ context: inst }) {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(anim, false);
    },
    timeline: [TimeEvent<I, N>(time, sg => performbufferedaction(sg.context))],
    events: [
      {
        name: 'animover',
        fn: sg => {
          if (sg.context.AnimState.AnimDone()) {
            (sg as CommonStatesSG).goToState('idle');
          }
        },
      },
    ],
  });
}
export const CommonStates = {
  AddIdle,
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
  AddInitState,
};
