// Scaffold from prefabs/foodbuffs.lua.
import { SpawnElectricHitSparks } from '../../componets/src/componentutil';
import { Debuff } from '../../componets/src/debuff';
import { ElectricAttacks } from '../../componets/src/electricattacks';
import type { EventData } from '../../componets/src/entityEvents';
import { MoistureImmunity } from '../../componets/src/moistureimmunity';
import type { SourceModifierList } from '../../componets/src/sourcemodifierlist';
import { Timer } from '../../componets/src/timer';
import { WorkMultiplier } from '../../componets/src/workmultiplier';
import { addComponent } from './components';
import type { ElectricChargedFxInstance } from './electric_charged_fx';
import { CreateEntity, type PrefabInstance } from './prefabInstance';
import { SpawnPrefab } from './SpawnPrefab';

/** tuning.lua: total_day_time is 480, day_time 300 and seg_time 30 seconds. */
const BUFF_ATTACK_DURATION = 480 * 0.5;
const BUFF_PLAYERABSORPTION_DURATION = 480 * 0.5;
const BUFF_WORKEFFECTIVENESS_DURATION = 480 * 0.5;
const BUFF_MOISTUREIMMUNITY_DURATION = 300;
const BUFF_ELECTRICATTACK_DURATION = 300;
const BUFF_ATTACK_MULTIPLIER = 1.2;
const BUFF_PLAYERABSORPTION_MODIFIER = 1 / 3;
const BUFF_WORKEFFECTIVENESS_MODIFIER = 2;
const SLEEPRESISTBUFF_TIME = 480;
const SLEEPRESISTBUFF_VALUE = 10;
const SLEEPIMMUNEBUFF_TIME = 30;

/** Whoever ate the food, as the attach and detach fns read it. */
export type FoodBuffTarget = PrefabInstance & {
  readonly components: {
    health?: { readonly externalabsorbmodifiers?: SourceModifierList };
    combat?: { readonly externaldamagemultipliers?: SourceModifierList };
    workmultiplier?: WorkMultiplier;
  };
};

export type FoodBuffInstance = PrefabInstance & {
  readonly components: { debuff: Debuff<FoodBuffInstance, FoodBuffTarget>; timer: Timer };
  /** buff_electricattack's listener on its target's attacks. */
  _onattackother?: (attacker: PrefabInstance, data: EventData<'onattackother'>) => void;
};

type BuffFn = (inst: FoodBuffInstance, target: FoodBuffTarget) => void;

/** Lua 5-9: `local function playerabsorption_attach`. */
function playerabsorption_attach(inst: FoodBuffInstance, target: FoodBuffTarget): void {
  // Lua 6-8
  target.components.health?.externalabsorbmodifiers?.SetModifier(inst, BUFF_PLAYERABSORPTION_MODIFIER);
}

/** Lua 11-15: `local function playerabsorption_detach`. */
function playerabsorption_detach(inst: FoodBuffInstance, target: FoodBuffTarget): void {
  // Lua 12-14
  target.components.health?.externalabsorbmodifiers?.RemoveModifier(inst);
}

/** Lua 17-21: `local function attack_attach`. */
function attack_attach(inst: FoodBuffInstance, target: FoodBuffTarget): void {
  // Lua 18-20
  target.components.combat?.externaldamagemultipliers?.SetModifier(inst, BUFF_ATTACK_MULTIPLIER);
}

/** Lua 23-27: `local function attack_detach`. */
function attack_detach(inst: FoodBuffInstance, target: FoodBuffTarget): void {
  // Lua 24-26
  target.components.combat?.externaldamagemultipliers?.RemoveModifier(inst);
}

/** Lua 29-36: `local function work_attach`. */
function work_attach(inst: FoodBuffInstance, target: FoodBuffTarget): void {
  // Lua 30-32
  const workmultiplier =
    target.components.workmultiplier ?? addComponent(target, 'workmultiplier', WorkMultiplier<object>);
  // Lua 33-35
  workmultiplier.AddMultiplier('CHOP', BUFF_WORKEFFECTIVENESS_MODIFIER, inst);
  workmultiplier.AddMultiplier('MINE', BUFF_WORKEFFECTIVENESS_MODIFIER, inst);
  workmultiplier.AddMultiplier('HAMMER', BUFF_WORKEFFECTIVENESS_MODIFIER, inst);
}

/** Lua 38-44: `local function work_detach`. */
function work_detach(inst: FoodBuffInstance, target: FoodBuffTarget): void {
  // Lua 39
  if (target.components.workmultiplier !== undefined) {
    // Lua 40-42
    target.components.workmultiplier.RemoveMultiplier('CHOP', inst);
    target.components.workmultiplier.RemoveMultiplier('MINE', inst);
    target.components.workmultiplier.RemoveMultiplier('HAMMER', inst);
  }
}

/** Lua 46-53: `local function moisture_attach`. */
function moisture_attach(inst: FoodBuffInstance, target: FoodBuffTarget): void {
  // Lua 47
  if (target.hasTag('wet')) {
    // Lua 48: --don't add the buff for perma-wet creatures
    return;
  }
  // Lua 49-52
  const moistureimmunity =
    target.components.moistureimmunity ?? addComponent(target, 'moistureimmunity', MoistureImmunity);
  moistureimmunity.AddSource(inst);
}

/** Lua 55-59: `local function moisture_detach`. */
function moisture_detach(inst: FoodBuffInstance, target: FoodBuffTarget): void {
  // Lua 56-58
  target.components.moistureimmunity?.RemoveSource(inst);
}

/** Lua 61-90: `local function electric_attach`. */
function electric_attach(inst: FoodBuffInstance, target: FoodBuffTarget): void {
  // Lua 62-65
  const electricattacks = target.components.electricattacks ?? addComponent(target, 'electricattacks', ElectricAttacks);
  electricattacks.AddSource(inst);
  // Lua 66
  if (inst._onattackother === undefined) {
    // Lua 67
    inst._onattackother = (attacker, data) => {
      // Lua 68
      if (data.weapon !== undefined) {
        // Lua 69-70: --in combat, this is when we're just launching a projectile, so don't do FX yet
        if (data.projectile === undefined) {
          // Lua 71-77
          if (data.weapon.components.projectile !== undefined) {
            return;
          } else if (data.weapon.components.complexprojectile !== undefined) {
            return;
          } else if (data.weapon.components.weapon!.CanRangedAttack()) {
            return;
          }
        }
        // Not ported (Lua 79-82): weapons with an electric stimuli, which do their own FX; no ported weapon has one.
        //   if data.weapon.components.weapon ~= nil and data.weapon.components.weapon.stimuli == "electric" then
        //     return
        //   end
      }
      // Lua 85
      const projectile = data.projectile as PrefabInstance | undefined;
      SpawnElectricHitSparks(projectile?.isValid() ? projectile : attacker, data.target as PrefabInstance, true);
    };
    // Lua 87
    inst.ListenForEvent('onattackother', inst._onattackother, target);
  }
  // Lua 89
  (SpawnPrefab('electricchargedfx') as ElectricChargedFxInstance | undefined)?.SetTarget(target);
}

/** Lua 92-94: `local function electric_extend`. */
function electric_extend(_inst: FoodBuffInstance, target: FoodBuffTarget): void {
  // Lua 93
  (SpawnPrefab('electricchargedfx') as ElectricChargedFxInstance | undefined)?.SetTarget(target);
}

/** Lua 96-104: `local function electric_detach`. */
function electric_detach(inst: FoodBuffInstance, target: FoodBuffTarget): void {
  // Lua 97-99
  target.components.electricattacks?.RemoveSource(inst);
  // Lua 100
  if (inst._onattackother !== undefined) {
    // Lua 101-102
    inst.RemoveEventCallback('onattackother', inst._onattackother, target);
    inst._onattackother = undefined;
  }
}

/** Lua 106-110: `local function sleepless_attach`. */
function sleepless_attach(inst: FoodBuffInstance, target: FoodBuffTarget): void {
  // Lua 107-109
  target.components.grogginess?.AddResistanceSource(inst, SLEEPRESISTBUFF_VALUE);
}

/** Lua 112-116: `local function sleepless_detach`. */
function sleepless_detach(inst: FoodBuffInstance, target: FoodBuffTarget): void {
  // Lua 113-115
  target.components.grogginess?.RemoveResistanceSource(inst);
}

/** Lua 118-122: `local function sleepimmunity_attach`. */
function sleepimmunity_attach(inst: FoodBuffInstance, target: FoodBuffTarget): void {
  // Lua 119-121
  target.components.grogginess?.AddImmunitySource(inst);
}

/** Lua 124-128: `local function sleepimmunity_detach`. */
function sleepimmunity_detach(inst: FoodBuffInstance, target: FoodBuffTarget): void {
  // Lua 125-127
  target.components.grogginess?.RemoveImmunitySource(inst);
}

/** Lua 134-138: `local function OnTimerDone`. */
function OnTimerDone(inst: FoodBuffInstance, data: EventData<'timerdone'>): void {
  // Lua 135
  if (data.name === 'buffover') {
    // Lua 136
    inst.components.debuff.Stop();
  }
}

/** Lua 140-214: `local function MakeBuff`; its `prefabs` are in prefabDependencies.json. */
function MakeBuff(
  name: string,
  onattachedfn: BuffFn | undefined,
  onextendedfn: BuffFn | undefined,
  ondetachedfn: BuffFn | undefined,
  duration: number,
  priority: number,
  nospeech?: boolean,
): () => FoodBuffInstance {
  // Lua 141-144
  const ATTACH_BUFF_DATA = {
    buff: nospeech ? undefined : `ANNOUNCE_ATTACH_BUFF_${name.toUpperCase()}`,
    priority,
  };
  // Lua 145-148
  const DETACH_BUFF_DATA = {
    buff: nospeech ? undefined : `ANNOUNCE_DETACH_BUFF_${name.toUpperCase()}`,
    priority,
  };

  /** Lua 150-161. */
  function OnAttached(inst: FoodBuffInstance, target: FoodBuffTarget): void {
    // Lua 151-152
    inst.entityParent = target;
    inst.setPosition(0, 0, 0);
    // Lua 153-155
    inst.ListenForEvent('death', () => inst.components.debuff.Stop(), target);

    // Lua 157
    target.PushEvent('foodbuffattached', ATTACH_BUFF_DATA);
    // Lua 158-160
    onattachedfn?.(inst, target);
  }

  /** Lua 163-171. */
  function OnExtended(inst: FoodBuffInstance, target: FoodBuffTarget | undefined): void {
    // Lua 164-165
    inst.components.timer.StopTimer('buffover');
    inst.components.timer.StartTimer('buffover', duration);

    // Lua 167: a debuff is extended only while its debuffable holds it.
    target!.PushEvent('foodbuffattached', ATTACH_BUFF_DATA);
    // Lua 168-170
    onextendedfn?.(inst, target!);
  }

  /** Lua 173-180. */
  function OnDetached(inst: FoodBuffInstance, target: FoodBuffTarget | undefined): void {
    // Lua 174-176
    ondetachedfn?.(inst, target!);

    // Lua 178-179
    target!.PushEvent('foodbuffdetached', DETACH_BUFF_DATA);
    inst.remove();
  }

  /** Lua 182-211. */
  function fn(): FoodBuffInstance {
    // Lua 183
    const inst = CreateEntity() as FoodBuffInstance;
    inst.SetPrefabName(`buff_${name}`);
    // Not ported (Lua 185-189): single simulation.

    // Lua 191-196
    inst.AddTransform();
    inst.Hide();
    inst.persists = false;

    // Lua 198
    inst.addTag('CLASSIFIED');

    // Lua 200-204
    const debuff = addComponent(inst, 'debuff', Debuff<FoodBuffInstance, FoodBuffTarget>);
    debuff.SetAttachedFn(OnAttached);
    debuff.SetDetachedFn(OnDetached);
    debuff.SetExtendedFn(OnExtended);
    debuff.keepondespawn = true;

    // Lua 206-208
    const timer = addComponent(inst, 'timer', Timer);
    timer.StartTimer('buffover', duration);
    inst.ListenForEvent('timerdone', OnTimerDone);

    // Lua 210
    return inst;
  }

  // Lua 213
  return fn;
}

/** Lua 219-225. */
export const FOOD_BUFF_PREFABS = {
  buff_attack: MakeBuff('attack', attack_attach, undefined, attack_detach, BUFF_ATTACK_DURATION, 1),
  buff_playerabsorption: MakeBuff(
    'playerabsorption',
    playerabsorption_attach,
    undefined,
    playerabsorption_detach,
    BUFF_PLAYERABSORPTION_DURATION,
    1,
  ),
  buff_workeffectiveness: MakeBuff(
    'workeffectiveness',
    work_attach,
    undefined,
    work_detach,
    BUFF_WORKEFFECTIVENESS_DURATION,
    1,
  ),
  buff_moistureimmunity: MakeBuff(
    'moistureimmunity',
    moisture_attach,
    undefined,
    moisture_detach,
    BUFF_MOISTUREIMMUNITY_DURATION,
    2,
  ),
  buff_electricattack: MakeBuff(
    'electricattack',
    electric_attach,
    electric_extend,
    electric_detach,
    BUFF_ELECTRICATTACK_DURATION,
    2,
  ),
  buff_sleepresistance: MakeBuff(
    'sleepresistance',
    sleepless_attach,
    undefined,
    sleepless_detach,
    SLEEPRESISTBUFF_TIME,
    2,
  ),
  buff_sleepimmunity: MakeBuff(
    'sleepimmunity',
    sleepimmunity_attach,
    undefined,
    sleepimmunity_detach,
    SLEEPIMMUNEBUFF_TIME,
    0,
    true,
  ),
} as const;
export type FoodBuffId = keyof typeof FOOD_BUFF_PREFABS;

/** The debuff names that differ from the buff they are of (preparedfoods.lua shroomcake 875-876); others share its name. */
export const FOOD_DEBUFF_NAMES = {
  shroomsleepresist: 'buff_sleepresistance',
  shroomsleepimmunity: 'buff_sleepimmunity',
} as const satisfies Record<string, FoodBuffId>;
