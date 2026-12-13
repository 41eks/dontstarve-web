import { Debuff } from '../../componets/src/debuff';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Timer } from '../../componets/src/timer';
import { addComponent } from './components';
import { PrefabInstance, type EntityTask } from './prefabInstance';
import { SpriteState } from '@dontstarve-web/display';

export const TILLWEEDSALVE_BUFF_ID = 'tillweedsalve_buff' as const;

const FRAMES = 1 / 30;
/** tuning.lua TILLWEEDSALVE_DURATION (seg_time * 2), TILLWEEDSALVE_TICK_RATE and TILLWEEDSALVE_HEALTH_DELTA. */
const TILLWEEDSALVE_DURATION = 30 * 2;
const TILLWEEDSALVE_TICK_RATE = 3;
const TILLWEEDSALVE_HEALTH_DELTA = 1;
/** One frame more, since the timer lines up with the tick timer: without it the regen sometimes heals 27 instead of 28. */
export const TILLWEEDSALVE_BUFF_DURATION = TILLWEEDSALVE_DURATION + FRAMES;
const BUFF_DURATION = TILLWEEDSALVE_BUFF_DURATION;

/** The entity the buff heals: its health, and its death that stops the buff. */
export type TillweedSalveTarget = PrefabInstance & {
  readonly components: PrefabInstance['components'] & {
    health?: Pick<import('../../componets/src/health').Health, 'IsDead' | 'DoDelta'>;
  };
};

/** tillweedsalve.lua buff_fn: a hidden, unsaved entity on its target that heals it every tick until regenover. */
export class TillweedSalveBuffInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    debuff: Debuff<TillweedSalveBuffInstance, TillweedSalveTarget>;
    timer: Timer;
  };
  task?: EntityTask;
}

/** OnTick: a living, non-ghost target gains health; otherwise the buff stops. */
function OnTick(inst: TillweedSalveBuffInstance, target: TillweedSalveTarget): void {
  const health = target.components.health;
  if (health !== undefined && !health.IsDead() && !target.hasTag('playerghost')) {
    health.DoDelta(TILLWEEDSALVE_HEALTH_DELTA, undefined, 'tillweedsalve');
  } else {
    inst.components.debuff.Stop();
  }
}

/** OnAttached: parented to the target (the transform at its origin, in case of loading), ticking, and stopped by death. */
function OnAttached(inst: TillweedSalveBuffInstance, target: TillweedSalveTarget): void {
  inst.entityParent = target;
  inst.setPosition(0, 0, 0);
  inst.task = inst.DoPeriodicTask(TILLWEEDSALVE_TICK_RATE, () => OnTick(inst, target));
  inst.ListenForEvent(
    'death',
    () => {
      inst.components.debuff.Stop();
    },
    target,
  );
}

function OnTimerDone(inst: TillweedSalveBuffInstance, data: { readonly name: string }): void {
  if (data.name === 'regenover') {
    inst.components.debuff.Stop();
  }
}

/** OnExtended: a new regenover timer and tick task. */
function OnExtended(inst: TillweedSalveBuffInstance, target: TillweedSalveTarget | undefined): void {
  inst.components.timer.StopTimer('regenover');
  inst.components.timer.StartTimer('regenover', BUFF_DURATION);
  inst.task?.Cancel();
  if (target !== undefined) {
    inst.task = inst.DoPeriodicTask(TILLWEEDSALVE_TICK_RATE, () => OnTick(inst, target));
  }
}

/** tillweedsalve.lua buff_fn, on its target\x27s world scheduler (the non-networked entity is never drawn). */
export function tillweedsalveBuff(scheduler: GameTimeScheduler): TillweedSalveBuffInstance {
  const inst = new TillweedSalveBuffInstance(TILLWEEDSALVE_BUFF_ID, new SpriteState({ name: '', billboard: false }));
  inst.BindWorld({ scheduler });
  inst.Hide();
  inst.persists = false;

  inst.addTag('CLASSIFIED');

  const debuff = addComponent(inst, 'debuff', Debuff<TillweedSalveBuffInstance, TillweedSalveTarget>);
  debuff.SetAttachedFn(OnAttached);
  debuff.SetDetachedFn(buff => buff.remove());
  debuff.SetExtendedFn(OnExtended);
  debuff.keepondespawn = true;

  addComponent(inst, 'timer', Timer, scheduler).StartTimer('regenover', BUFF_DURATION);
  inst.ListenForEvent('timerdone', (_inst, data) => OnTimerDone(inst, data));

  return inst;
}
