import { SpriteState } from '@dontstarve-web/display';
import { Debuff } from '../../componets/src/debuff';
import { addComponent } from './components';
import { PrefabInstance, type EntityTask } from './prefabInstance';
import type { SpiderInstance } from './spider';

/**
 * prefabs/spider_buffs.lua: bedazzle_buff, which a den's bedazzlement gives the spiders around it, and
 * spider_summoned_buff, which a den gives the spiders SummonChildren releases.
 * Not ported (Lua 30-71, 156): spider_whistle_buff, which only spider_whistle.lua adds.
 */
export const BEDAZZLE_BUFF_ID = 'bedazzle_buff' as const;
export const SPIDER_SUMMONED_BUFF_ID = 'spider_summoned_buff' as const;

/** tuning.lua BEDAZZLEMENT_DURATION and SPIDER_SUMMON_TIME, in seconds. */
const BEDAZZLEMENT_DURATION = 2;
const SPIDER_SUMMON_TIME = 12;

/** A spider as a debuff's target: its components with the debuffable AddDebuff gives it. */
export type SpiderBuffTarget = SpiderInstance & {
  readonly components: SpiderInstance['components'] & Pick<PrefabInstance['components'], 'debuffable'>;
};

export class SpiderBuffInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    debuff: Debuff<SpiderBuffInstance, SpiderBuffTarget>;
  };
  duration = 0;
  extendedfn?: (buff: SpiderBuffInstance, target: SpiderBuffTarget) => void;
  detachfn?: (buff: SpiderBuffInstance, target: SpiderBuffTarget | undefined) => void;
  decaytimer?: EntityTask;
}

/** target.sg:GoToState("hit"), a state of SGspider and the water spider's graph alike. */
function GoToHit(target: SpiderBuffTarget): void {
  const sg: { goToState(statename: 'hit'): void } = target.sg;
  sg.goToState('hit');
}

/** Lua 1-11. */
function OnExtended(inst: SpiderBuffInstance, target: SpiderBuffTarget | undefined): void {
  // Lua 2-4
  if (inst.decaytimer !== undefined) {
    inst.decaytimer.Cancel();
  }

  // Lua 6-8
  if (inst.extendedfn !== undefined && target !== undefined) {
    inst.extendedfn(inst, target);
  }

  // Lua 10
  inst.decaytimer = inst.DoTaskInTime(inst.duration, () => inst.components.debuff.Stop());
}

/** Lua 13-15. */
function OnAttached(inst: SpiderBuffInstance, target: SpiderBuffTarget): void {
  OnExtended(inst, target);
}

/** Lua 17-28. */
function OnDetached(inst: SpiderBuffInstance, target: SpiderBuffTarget | undefined): void {
  // Lua 18-21
  if (inst.decaytimer !== undefined) {
    inst.decaytimer.Cancel();
    inst.decaytimer = undefined;
  }

  // Lua 23-25
  if (inst.detachfn !== undefined) {
    inst.detachfn(inst, target);
  }

  // Lua 27
  inst.remove();
}

/** The part bedazzle_fn and summon_fn share: a hidden, unsaved, non-networked entity with a debuff. */
function buff(prefab: string): SpiderBuffInstance {
  const inst = new SpiderBuffInstance(prefab, new SpriteState({ name: '', billboard: false }));
  inst.Hide();
  inst.persists = false;

  inst.addTag('CLASSIFIED');

  const debuff = addComponent(inst, 'debuff', Debuff<SpiderBuffInstance, SpiderBuffTarget>);
  debuff.SetAttachedFn(OnAttached);
  debuff.SetDetachedFn(OnDetached);
  debuff.SetExtendedFn(OnExtended);
  return inst;
}

/** Lua 73-119. */
export function bedazzleBuff(): SpiderBuffInstance {
  const inst = buff(BEDAZZLE_BUFF_ID);

  // Lua 92
  inst.duration = BEDAZZLEMENT_DURATION;
  // Lua 93-101
  inst.extendedfn = (_buff, target) => {
    if (!target.bedazzled && target.components.follower.GetLeader() === undefined) {
      GoToHit(target);
      target.SetHappyFace(target, true);
    }

    target.bedazzled = true;
  };
  // Lua 102-111
  inst.detachfn = (_buff, target) => {
    if (target !== undefined && target.isValid() && !target.components.health.IsDead()) {
      if (target.components.follower.GetLeader() === undefined) {
        GoToHit(target);
        target.SetHappyFace(target, false);
      }

      target.bedazzled = false;
    }
  };

  return inst;
}

/** Lua 121-154. */
export function spiderSummonedBuff(): SpiderBuffInstance {
  const inst = buff(SPIDER_SUMMONED_BUFF_ID);

  // Lua 140
  inst.duration = SPIDER_SUMMON_TIME + Math.random() * 2;
  // Lua 141-143
  inst.extendedfn = (_buff, target) => {
    target.summoned = true;
  };
  // Lua 144-146
  inst.detachfn = (_buff, target) => {
    if (target !== undefined) {
      target.summoned = false;
    }
  };

  return inst;
}
