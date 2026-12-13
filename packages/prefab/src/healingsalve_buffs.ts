import { Debuff } from '../../componets/src/debuff';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { SourceModifierList } from '../../componets/src/sourcemodifierlist';
import { GetString } from '../../componets/src/stringutil';
import { SpriteState } from '@dontstarve-web/display';
import { addComponent } from './components';
import { GetTaskRemaining, PrefabInstance, type EntityTask } from './prefabInstance';
import type { EntityPersistData } from './saveRecord';

export const HEALINGSALVE_ACIDBUFF_ID = 'healingsalve_acidbuff' as const;
export const HEALINGSALVE_FUMAROLEBUFF_ID = 'healingsalve_fumarolebuff' as const;

/** tuning.lua HEALINGSALVE_ACIDBUFF_DURATION (total_day_time / 2): every salve buff\x27s buff_OnExtended reads it. */
export const HEALINGSALVE_ACIDBUFF_DURATION = 480 / 2;
/**
 * tuning.lua HEALINGSALVE_FUMAROLEBUFF_DURATION (seg_time * 4): MakeHealingSalveBuff keeps it as data.duration but
 * never reads it; buff_OnExtended times the fumarole buff with the acid duration too.
 */
export const HEALINGSALVE_FUMAROLEBUFF_DURATION = 30 * 4;

/** The entity a salve buff is on: its tags, health, talker and death, as the attach and detach fns read them. */
export type SalveBuffTarget = PrefabInstance & {
  readonly components: PrefabInstance['components'] & {
    health?: { IsDead(): boolean; readonly externalfiredamagemultipliers?: SourceModifierList };
    talker?: { Say(script: string): void };
  };
};

interface SalveBuffData {
  readonly onattachedfn?: (inst: HealingSalveBuffInstance, target: SalveBuffTarget) => void;
  readonly ondetachedfn?: (inst: HealingSalveBuffInstance, target: SalveBuffTarget | undefined) => void;
}

/** MakeHealingSalveBuff bufffn: a hidden, unsaved entity that holds its debuff until its expiry task. */
export class HealingSalveBuffInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    debuff: Debuff<HealingSalveBuffInstance, SalveBuffTarget>;
  };
  task?: EntityTask;
}

/** componentutil.lua IsEntityDead. */
function IsEntityDead(inst: SalveBuffTarget): boolean {
  return inst.components.health?.IsDead() ?? false;
}

function buff_Expire(inst: HealingSalveBuffInstance): void {
  inst.components.debuff?.Stop();
}

function buff_OnSave(inst: HealingSalveBuffInstance, data: EntityPersistData): void {
  if (inst.task !== undefined) {
    data.remaining = GetTaskRemaining(inst.task, inst.GetTime());
  }
}

function buff_OnLoad(inst: HealingSalveBuffInstance, data: EntityPersistData | undefined): void {
  if (data === undefined) {
    return;
  }

  if (data.remaining !== undefined) {
    if (inst.task !== undefined) {
      inst.task.Cancel();
      inst.task = undefined;
    }
    inst.task = inst.DoTaskInTime(data.remaining, buff_Expire);
  }
}

function MakeHealingSalveBuff(
  name: string,
  data: SalveBuffData,
): (scheduler: GameTimeScheduler) => HealingSalveBuffInstance {
  function buff_OnAttached(inst: HealingSalveBuffInstance, target: SalveBuffTarget): void {
    inst.entityParent = target;
    inst.setPosition(0, 0, 0);
    inst.ListenForEvent(
      'death',
      () => {
        inst.components.debuff.Stop();
      },
      target,
    );

    data.onattachedfn?.(inst, target);
  }

  function buff_OnDetached(inst: HealingSalveBuffInstance, target: SalveBuffTarget | undefined): void {
    data.ondetachedfn?.(inst, target);
    inst.remove();
  }

  function buff_OnExtended(inst: HealingSalveBuffInstance): void {
    if (inst.task !== undefined) {
      inst.task.Cancel();
      inst.task = undefined;
    }
    inst.task = inst.DoTaskInTime(HEALINGSALVE_ACIDBUFF_DURATION, buff_Expire);
  }

  /** bufffn, on its target\x27s world scheduler (the non-networked entity is never drawn). */
  return scheduler => {
    const inst = new HealingSalveBuffInstance(name, new SpriteState({ name: '', billboard: false }));
    inst.BindWorld({ scheduler });
    inst.Hide();
    inst.persists = false;

    inst.addTag('CLASSIFIED');

    const debuff = addComponent(inst, 'debuff', Debuff<HealingSalveBuffInstance, SalveBuffTarget>);
    debuff.SetAttachedFn(buff_OnAttached);
    debuff.SetDetachedFn(buff_OnDetached);
    debuff.SetExtendedFn(buff_OnExtended);
    debuff.keepondespawn = true;

    buff_OnExtended(inst);

    inst.OnSave = buff_OnSave;
    inst.OnLoad = buff_OnLoad;

    return inst;
  };
}

/** The target says its line when the buff wears off, unless it is dead. */
function AnnounceDone(target: SalveBuffTarget, line: string): void {
  if (target.components.talker !== undefined && !IsEntityDead(target)) {
    const script = GetString(target, line);
    if (script !== undefined) {
      target.components.talker.Say(script);
    }
  }
}

// Health over time is not applied for these buffs, because of the healerbuffs tag.
function acidbuff_OnAttached(_inst: HealingSalveBuffInstance, target: SalveBuffTarget): void {
  target.addTag('acidrainimmune');
}

function acidbuff_OnDetached(_inst: HealingSalveBuffInstance, target: SalveBuffTarget | undefined): void {
  if (target !== undefined && target.isValid()) {
    target.removeTag('acidrainimmune');
    AnnounceDone(target, 'ANNOUNCE_HEALINGSALVE_ACIDBUFF_DONE');
  }
}

function fumarolebuff_OnAttached(inst: HealingSalveBuffInstance, target: SalveBuffTarget): void {
  target.components.health?.externalfiredamagemultipliers?.SetModifier(inst, 0);
  // Not ported (Lua 237-239): no target a salve heals has a temperature component here.
  // if target.components.temperature ~= nil then
  //     target.components.temperature:SetInsulationModifier(SEASONS.SUMMER, inst, TUNING.INSULATION_SMALL)
  // end
}

function fumarolebuff_OnDetached(inst: HealingSalveBuffInstance, target: SalveBuffTarget | undefined): void {
  if (target !== undefined && target.isValid()) {
    // The entity is deleted anyway, but just in case.
    target.components.health?.externalfiredamagemultipliers?.RemoveModifier(inst);
    // Not ported (Lua 249-251): no temperature component, as in fumarolebuff_OnAttached.
    // if target.components.temperature ~= nil then
    //     target.components.temperature:RemoveInsulationModifier(SEASONS.SUMMER, inst)
    // end
    AnnounceDone(target, 'ANNOUNCE_HEALINGSALVE_FUMAROLEBUFF_DONE');
  }
}

export const healingsalveAcidbuff = MakeHealingSalveBuff(HEALINGSALVE_ACIDBUFF_ID, {
  onattachedfn: acidbuff_OnAttached,
  ondetachedfn: acidbuff_OnDetached,
});
export const healingsalveFumarolebuff = MakeHealingSalveBuff(HEALINGSALVE_FUMAROLEBUFF_ID, {
  onattachedfn: fumarolebuff_OnAttached,
  ondetachedfn: fumarolebuff_OnDetached,
});
