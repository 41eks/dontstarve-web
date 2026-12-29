import { Container } from '../../componets/src/container';
import { PrefabInstance } from '../../prefab/src/prefabInstance';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Leash } from '../../behaviours/src/leash';
import { ItemEntity } from '@dontstarve-web/inventory';
import { BufferedAction } from '../../stategraphs/src/bufferedaction';
import { performPickupAction } from '../../stategraphs/src/pickup';
import { DoAction } from '../../behaviours/src/doaction';
import { Follow } from '../../behaviours/src/follow';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';
import { BT, PriorityNode, WhileNode, EventNode, ActionNode, SequenceNode } from '../../behaviours/src/behaviourtree';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { RunAway } from '../../behaviours/src/runaway';
import { Wander } from '../../behaviours/src/wander';
import { luaFunction } from '../../componets/src/luaTrace';
import type { MonkeyInstance } from '../../prefab/src/monkey';
import { MONKEY_CONFIG } from '../../prefab/src/generated/monkey.schema';
import { WORLD_SCALE } from '../../prefab/src/tile';
import type { BrainEntity } from '../../behaviours/src/types';

const config = MONKEY_CONFIG.brain['brains/monkeybrain.lua'];
const ShouldRunFn = luaFunction(
  'ShouldRunFn',
  (inst: MonkeyInstance, hunter: BrainEntity) => inst.components.combat.target !== undefined && hunter.hasTag('player'),
);

const NO_LOOTING_TAGS = [
  'INLIMBO',
  'catchable',
  'fire',
  'irreplaceable',
  'heavy',
  'outofreach',
  'spider',
  'mineactive',
];
const NO_PICKUP_TAGS = [...NO_LOOTING_TAGS, '_container'];
const pickup = (inst: MonkeyInstance, item: ItemEntity) =>
  new BufferedAction(
    'PICKUP',
    () => performPickupAction(item, inst),
    () => inst.isValid() && item.isValid() && !item.components.inventoryitem.IsHeld(),
    { target: item, doer: inst },
  );
function validGround(inst: MonkeyInstance, item: ItemEntity) {
  const p = item.getPosition();
  return inst.world.isAboveGroundAtPoint(p.x, p.y, p.z);
}
const GetPoop = luaFunction('GetPoop', (inst: MonkeyInstance) => {
  if (inst.sg.hasStateTag('busy')) {
    return;
  }
  const enemy = inst.components.combat.target;
  const target = inst.world.findEntity(
    inst,
    config.SEE_ITEM_DISTANCE * WORLD_SCALE,
    item =>
      item instanceof ItemEntity &&
      item.prefab === MONKEY_CONFIG.spawn.prefab &&
      !!enemy &&
      item.getPosition().distanceToSquared(enemy.getPosition()) >= (config.RUN_AWAY_DIST * WORLD_SCALE) ** 2 &&
      validGround(inst, item),
    undefined,
    NO_PICKUP_TAGS,
  );
  return target instanceof ItemEntity ? pickup(inst, target) : undefined;
});
const ValidFoodsToPick = ['berries', 'cave_banana', 'carrot', 'red_cap', 'blue_cap', 'green_cap'];
function ItemIsInList(item: string | undefined, list: string[]) {
  return item !== undefined && list.includes(item);
}
const SetCurious = luaFunction('SetCurious', (inst: MonkeyInstance) => {
  inst._curioustask = undefined;
  inst.curious = true;
});
const EatFoodAction = luaFunction('EatFoodAction', (inst: MonkeyInstance) => {
  // Lua 85-98
  const { inventory, eater } = inst.components;
  if (
    inst.random() < 0.75 ||
    inst.sg.hasStateTag('busy') ||
    (eater.TimeSinceLastEating() ?? Infinity) < config.TIME_BETWEEN_EATING ||
    inventory.IsFull()
  ) {
    return;
  }
  const target = inventory.GetItems().find(item => eater.CanEat(item));
  if (target) {
    return CreateBufferedAction(inst, target, 'EAT');
  }
  const ents = inst.TheSim.FindEntities(
    inst.getPosition(),
    config.SEE_ITEM_DISTANCE * WORLD_SCALE,
    undefined,
    NO_PICKUP_TAGS,
    ['_inventoryitem', 'pickable', 'readyforharvest'],
  );
  const items = ents.filter(
    (item): item is ItemEntity =>
      item instanceof ItemEntity && item.components.inventoryitem.canbepickedup && validGround(inst, item),
  );
  if (!inventory.GetEquippedItem('head')) {
    for (const item of items) {
      if (item.components.equippable?.equipslot === 'head') {
        return pickup(inst, item);
      }
    }
  }
  for (const item of items) {
    if (item.GetTimeAlive() > 8 && eater.CanEat(item)) {
      return pickup(inst, item);
    }
  }
  for (const item of ents) {
    const p = item.components.pickable;
    // conventions-allow prefab-id-branch: monkeybrain.lua:136 explicitly includes worm regardless of its product.
    if (p?.caninteractwith && p.canbepicked && (item.prefab === 'worm' || ItemIsInList(p.product, ValidFoodsToPick))) {
      return new BufferedAction(
        'PICK',
        () =>
          p.Pick({
            picker: inst,
            giveItem: (itemId, count) => inventory.GiveItem(inst.spawnItem({ itemId, count })),
            giveEntity: entity => inventory.GiveItem(entity),
          }),
        () => item.isValid() && p.canbepicked,
        { target: item, doer: inst },
      );
    }
  }
  // Not ported (Lua 142-148): crop:IsReadyForHarvest() requires the legacy crop component.
  if (!inst.curious || inst.components.combat.HasTarget()) {
    return;
  }
  for (const item of items) {
    inst.curious = false;
    inst._curioustask?.Cancel();
    inst._curioustask = inst.DoTaskInTime(10, SetCurious);
    return pickup(inst, item);
  }
  return;
});
function OnLootingCooldown(inst: MonkeyInstance) {
  inst._canlootcheststask = undefined;
  inst.canlootchests = true;
}
function containerOf(owner: PrefabInstance) {
  const c = 'container' in owner.components ? owner.components.container : undefined;
  return c instanceof Container ? c : undefined;
}
const AnnoyLeader = luaFunction('AnnoyLeader', (inst: MonkeyInstance) => {
  if (inst.sg.hasStateTag('busy') || !inst.harassplayer) {
    return;
  }
  const lootchests = inst.canlootchests !== false;
  const player = inst.harassplayer;
  const ents = lootchests
    ? inst.TheSim.FindEntities(inst.getPosition(), 30 * WORLD_SCALE, undefined, NO_LOOTING_TAGS, [
        '_inventoryitem',
        '_container',
      ])
    : inst.TheSim.FindEntities(inst.getPosition(), 30 * WORLD_SCALE, ['_inventoryitem'], NO_PICKUP_TAGS);
  for (const v of ents) {
    if (
      v instanceof ItemEntity &&
      v.components.inventoryitem.canbepickedup &&
      !v.components.container &&
      v.GetTimeAlive() < 5
    ) {
      return pickup(inst, v);
    }
  }
  const ba = player.bufferedaction;
  if (ba?.action === 'PICKUP') {
    const tar = ba.target;
    if (
      tar instanceof ItemEntity &&
      tar.isValid() &&
      !tar.components.inventoryitem.IsHeld() &&
      !tar.components.container &&
      !['heavy', 'irreplaceable', 'outofreach'].some(tag => tar.hasTag(tag)) &&
      !tar.components.burnable?.IsBurning() &&
      !tar.components.projectile?.IsThrown()
    ) {
      return player.GetDistanceSqToInst(tar) > inst.GetDistanceSqToInst(tar) ? pickup(inst, tar) : undefined;
    }
  }
  if (lootchests) {
    const items: ItemEntity[] = [];
    for (const v of ents) {
      const c = containerOf(v);
      if (c?.canbeopened && !c.IsOpen() && v.GetDistanceSqToInst(player) < (15 * WORLD_SCALE) ** 2) {
        for (const item of c.GetAllItems()) {
          if (item instanceof ItemEntity) {
            items.push(item);
          }
        }
      }
    }
    if (items.length) {
      inst.canlootchests = false;
      inst._canlootcheststask?.Cancel();
      inst._canlootcheststask = inst.DoTaskInTime(15 + Math.floor(inst.random() * 16), OnLootingCooldown);
      const item = items[Math.floor(inst.random() * items.length)];
      return new BufferedAction(
        'STEAL',
        () => {
          const owner = item.components.inventoryitem.owner;
          return (
            owner instanceof PrefabInstance &&
            inst.GetDistanceSqToInst(item) < (4 * WORLD_SCALE) ** 2 &&
            inst.components.thief.StealItem(owner, item)
          );
        },
        () => {
          const owner = item.components.inventoryitem.owner;
          if (!(owner instanceof PrefabInstance)) {
            return false;
          }
          const container = containerOf(owner);
          return (
            !(owner instanceof ItemEntity && owner.components.inventoryitem.IsHeld()) &&
            !owner.components.burnable?.IsBurning() &&
            !!container?.canbeopened &&
            !container.IsOpen()
          );
        },
        { target: item, doer: inst },
      );
    }
  }
  return;
});
function GetFaceTargetFn(inst: MonkeyInstance) {
  const target = inst.components.combat.target;
  return target instanceof PrefabInstance ? target : undefined;
}
function KeepFaceTargetFn(inst: MonkeyInstance, target: BrainEntity) {
  return target === inst.components.combat.target;
}
function GoHome(inst: MonkeyInstance) {
  const home = inst.components.homeseeker?.home;
  if (home?.isValid() && !home.components.burnable?.IsBurning()) {
    return CreateBufferedAction(inst, home, 'GOHOME');
  }
  return;
}
const EquipWeapon = luaFunction('EquipWeapon', (inst: MonkeyInstance, weapon: ItemEntity) => {
  if (!weapon.components.equippable?.IsEquipped()) {
    inst.components.inventory.Equip(weapon);
  }
});
export class MonkeyBrain extends Brain<MonkeyInstance> {
  protected override OnStart() {
    OnStart(this);
  }
}
const OnStart = luaFunction('MonkeyBrain:OnStart', (self: MonkeyBrain) => {
  const inst = self.inst;
  const chase = () => new ChaseAndAttack(inst, config.MAX_CHASE_TIME, config.MAX_CHASE_DIST * WORLD_SCALE);
  const root = new PriorityNode(
    [
      PanicTrigger(inst),
      ElectricFencePanicTrigger(inst),
      new EventNode(inst, 'gohome', new DoAction(inst, () => GoHome(inst))),
      WhileNode(
        () => inst.acidRain?.value === true,
        'Acid Raining?',
        new DoAction(inst, () => GoHome(inst), 'Go Home', false),
      ),
      new RunAway(
        inst,
        'character',
        config.RUN_AWAY_DIST * WORLD_SCALE,
        config.STOP_RUN_AWAY_DIST * WORLD_SCALE,
        hunter => ShouldRunFn(inst, hunter),
      ),
      WhileNode(
        () => !!inst.components.combat.target?.hasTag('player') && inst.HasAmmo(inst),
        'Attack Player',
        new SequenceNode([new ActionNode(() => EquipWeapon(inst, inst.weaponitems.thrower), 'Equip Thrower'), chase()]),
      ),
      WhileNode(
        () => !!inst.components.combat.target?.hasTag('player') && !inst.HasAmmo(inst),
        'Pick Up Poop',
        new DoAction(inst, () => GetPoop(inst)),
      ),
      WhileNode(
        () => !inst.components.combat.target || inst.components.combat.target.hasTag('player'),
        'Should Eat',
        new DoAction(inst, () => EatFoodAction(inst)),
      ),

      WhileNode(
        () => !!inst.components.combat.target?.hasTag('player') && !inst.HasAmmo(inst),
        'Leash to Player',
        new PriorityNode([
          new Leash(
            inst,
            () => inst.components.combat.target?.getPosition(),
            config.LEASH_MAX_DIST * WORLD_SCALE,
            config.LEASH_RETURN_DIST * WORLD_SCALE,
          ),
          new FaceEntity(
            inst,
            () => GetFaceTargetFn(inst),
            (_, target) => KeepFaceTargetFn(inst, target),
          ),
        ]),
      ),
      WhileNode(
        () => !!inst.components.combat.target && !inst.components.combat.target.hasTag('player'),
        'Attack Other',
        new SequenceNode([new ActionNode(() => EquipWeapon(inst, inst.weaponitems.hitter), 'Equip hitter'), chase()]),
      ),
      WhileNode(() => !!inst.harassplayer, 'Annoy Leader', new DoAction(inst, () => AnnoyLeader(inst))),
      new Follow(
        inst,
        () => inst.harassplayer,
        config.MIN_FOLLOW_DIST * WORLD_SCALE,
        config.TARGET_FOLLOW_DIST * WORLD_SCALE,
        config.MAX_FOLLOW_DIST * WORLD_SCALE,
      ),
      WhileNode(
        () => !!inst.harassplayer,
        'Wander Around Leader',
        new Wander(inst, () => inst.harassplayer?.getPosition(), config.MAX_FOLLOW_DIST * WORLD_SCALE),
      ),

      WhileNode(
        () => !inst.harassplayer && !inst.components.combat.target,
        'Wander Around Home',
        new Wander(
          inst,
          () => inst.components.knownlocations.GetLocation('home'),
          config.MAX_WANDER_DIST * WORLD_SCALE,
        ),
      ),
    ],
    0.25,
  );
  self.bt = new BT(inst, root);
});
