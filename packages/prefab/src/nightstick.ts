import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import type { EquipmentOwner } from '@dontstarve-web/signals';
import { BatteryUser } from '../../componets/src/batteryuser';
import { Burnable } from '../../componets/src/burnable';
import { SpawnElectricHitSparks } from '../../componets/src/componentutil';
import { Weapon } from '../../componets/src/weapon';
import { addComponent } from './components';
import {
  handEquipmentVisual,
  skinArchive,
  type EquipmentVisualFactory,
  type HeldEquipFunctions,
} from './equipmentVisual';
import type * as Lua from './generated/nightstick.schema';
import { NIGHTSTICK_CONFIG as CONFIG } from './generated/nightstick.schema';
import { bindItemWorld, GROUND_ITEM_DEFINITIONS, recordedFloatingArt, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import type { HandEquipmentContext } from './handEquipment';
import { spawnLightEntity, type LightEntity } from './localLight';
import { fn as nightstickfire, type NightstickFireInstance } from './nightstickfire';
import type { PrefabInstance } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import { MakeHauntableLaunch } from './standardcomponents';

/** prefabs/nightstick.lua, the morning star: an electric weapon that lights its wearer while its fuel lasts. */
export const NIGHTSTICK_ID = CONFIG.prefab;
export { NIGHTSTICK_CONFIG } from './generated/nightstick.schema';

/** fn's inst. */
export class NightstickEntity extends ItemEntity {
  declare SoundEmitter: SoundEmitter;
  /** inst.fire: nightstickfire, the light on its wearer while it is held. */
  fire?: LightEntity<NightstickFireInstance>;
}
registerItemEntityClass(CONFIG.prefab, (...item) => new NightstickEntity(...item));

function nightstickEntity(entity: ItemEntity): NightstickEntity {
  if (!(entity instanceof NightstickEntity)) {
    throw new Error(`${entity.prefab} is not a nightstick entity`);
  }
  return entity;
}

// Lua 14-16
const onpocket: Lua.onpocket = inst => {
  inst.components.burnable!.Extinguish();
};

// Lua 18-20
const onremovefire: Lua.onremovefire = fire => {
  fire.nightstick!.fire = undefined;
};

/** The art of onequip (Lua 25-34) and onunequip (Lua 48-51, 58-59). */
export const nightstickVisual: EquipmentVisualFactory = item =>
  handEquipmentVisual(
    item,
    skinArchive(CONFIG.prefab, CONFIG.skins, item.skinId),
    CONFIG.swapBuild,
    CONFIG.equip.sourceSymbol,
  );

/** Lua 23 and 36-44, after nightstickVisual's art. */
function onequip(inst: NightstickEntity, { lightParent }: HandEquipmentContext): void {
  // Lua 23
  inst.components.burnable!.Ignite();

  // Lua 36
  inst.SoundEmitter.PlaySound(CONFIG.sound.event, CONFIG.sound.name);

  // Lua 39
  if (inst.fire === undefined) {
    // Lua 40
    inst.fire = spawnLightEntity(nightstickfire());
    // Lua 41
    inst.fire.instance.nightstick = inst;
    // Lua 42
    inst.ListenForEvent('onremove', onremovefire, inst.fire.instance);
  }
  // Lua 44
  inst.fire.setParent(lightParent);
}

/** Lua 53-57 and 60, before nightstickVisual's art. */
function onunequip(inst: NightstickEntity): void {
  // Lua 53-55
  inst.fire?.remove();

  // Lua 57
  inst.components.burnable!.Extinguish();
  // Lua 60
  inst.SoundEmitter.KillSound(CONFIG.sound.name);
}

// Not ported (Lua 63-70): onequiptomodel. No equippable here equips to a model (equippable.lua SetOnEquipToModel).
// const onequiptomodel: Lua.onequiptomodel = (inst, owner, from_ground) => {
//   if inst.fire ~= nil then
//       inst.fire:Remove()
//   end
//
//   inst.components.burnable:Extinguish()
//   inst.SoundEmitter:KillSound("torch")
// };

// Lua 72-76
const OnRemoveEntity: Lua.OnRemoveEntity = inst => {
  // Lua 73-75
  inst.fire?.remove();
};

// Lua 78-101
const onfuelchange: Lua.onfuelchange = (newsection, _oldsection, inst) => {
  // Lua 79
  if (newsection <= 0) {
    // Lua 80-83: --when we burn out
    inst.components.burnable?.Extinguish();
    // Lua 84
    const equippable = inst.components.equippable;
    // Lua 85
    if (equippable !== undefined && equippable.IsEquipped()) {
      // Lua 86
      const owner = inst.components.inventoryitem.owner;
      // Lua 87
      if (owner) {
        // Lua 88-93
        const data = { prefab: inst.prefab, equipslot: equippable.equipslot, announce: 'ANNOUNCE_TORCH_OUT' };
        // Lua 94
        inst.remove();
        // Lua 95
        owner.PushEvent('itemranout', data);
        // Lua 96
        return;
      }
    }
    // Lua 99
    inst.remove();
  }
};

// Lua 103-105
const onattack: Lua.onattack = (_inst, attacker, target) => {
  SpawnElectricHitSparks(attacker as unknown as PrefabInstance, target as unknown as PrefabInstance, true);
};

// Lua 107-110
const CalcBatteryChargeMult: Lua.CalcBatteryChargeMult = inst => {
  // Lua 108
  const pct = inst.components.fueled!.GetPercent();
  // Lua 109
  return Math.min(Math.max(1 - pct, 0), 1);
};

// Lua 112-122
const OnBatteryUsed: Lua.OnBatteryUsed = (inst, battery, mult) => {
  const fueled = inst.components.fueled!;
  // Lua 113: CalcBatteryChargeMult always gives one.
  if (mult! <= 0 || fueled.IsFull()) {
    // Lua 114
    return [false, 'CHARGE_FULL'];
  }

  // Lua 117
  const newpercent = Math.min(Math.max(fueled.GetPercent() + mult!, 0), 1);
  // Lua 118
  fueled.SetPercent(newpercent);
  // Lua 119
  SpawnElectricHitSparks(inst, battery as unknown as PrefabInstance, true);

  // Lua 121
  return [true];
};

/** fn's components, Lua 129 and 154-194. The shared item config owns inventoryitem, equippable and inspectable. */
export function configureNightstickEntity(entity: ItemEntity): void {
  const inst = nightstickEntity(entity);
  if (inst.components.fueled) {
    return;
  }
  // Lua 129
  inst.AddSoundEmitter();

  // Lua 154-157
  const weapon = addComponent(inst, 'weapon', Weapon<NightstickEntity>);
  weapon.SetDamage(CONFIG.damage);
  weapon.SetOnAttack(onattack);
  weapon.SetElectric();

  // Lua 163. Not ported (Lua 166): SetOnEquipToModel(onequiptomodel).
  inst.components.equippable!.SetOnPocket(() => onpocket(inst));

  // Lua 174-176
  const burnable = addComponent(inst, 'burnable', Burnable);
  burnable.canlight = false;
  burnable.fxprefab = undefined;

  // Lua 180-184
  const fueled = inst.AddFueled();
  fueled.SetSectionCallback((newsection, oldsection) => onfuelchange(newsection, oldsection, inst));
  fueled.InitializeFuelLevel(CONFIG.fueled.maxFuel);
  fueled.SetDepletedFn(inst => inst.remove());
  fueled.SetFirstPeriod(CONFIG.fueled.firstPeriod, CONFIG.fueled.firstPeriodFull);

  // Lua 186-189
  const batteryuser = addComponent(inst, 'batteryuser', BatteryUser<NightstickEntity>);
  batteryuser.SetChargeMultFn(CalcBatteryChargeMult);
  batteryuser.SetOnBatteryUsedFn(OnBatteryUsed);
  batteryuser.SetAllowPartialCharge(true);

  // Lua 193
  inst.onRemove(() => {
    burnable.OnRemoveEntity();
    OnRemoveEntity(inst);
  });
}

/** The equippable's SetOnEquip / SetOnUnequip for one equip. */
export function createNightstickLifecycle(entity: ItemEntity, context: HandEquipmentContext): HeldEquipFunctions {
  const inst = nightstickEntity(entity);
  return {
    onequip: (_owner?: EquipmentOwner) => onequip(inst, context),
    onunequip: () => onunequip(inst),
    flush: () => inst.components.fueled?.Settle(),
  };
}

/** Prefab("nightstick", fn, assets, prefabs), Lua 198. */
export function nightstickPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  const floatingArt = recordedFloatingArt(CONFIG);
  const fn: Lua.fn = () => {
    const inst = nightstickEntity(world.newItem(CONFIG.prefab));
    const clip = CONFIG.clips[CONFIG.idle].name;
    inst.sprite.resetPresentation({ name: clip, billboard: true });
    inst.AnimState.DeclareAnimationAssets([CONFIG.archive, CONFIG.floating.archive], world.sprites.archives);
    inst.sprite.setAnimState(inst.AnimState.json, world.sprites.archives);
    // Lua 132-134
    inst.AnimState.SetBank(CONFIG.bank);
    inst.AnimState.SetBuild(CONFIG.archive);
    inst.AnimState.PlayAnimation(clip, CONFIG.loop);
    // Lua 138-144
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }
    // Lua 136 and 146
    bindItemWorld(inst, world, floatingArt);
    return inst;
  };
  return {
    fn,
    assets: GROUND_ITEM_DEFINITIONS[CONFIG.prefab],
    assetOptions: { instancedAnimations: 'all' },
    skins: CONFIG.skins,
    onSpawned(inst) {
      world.configureItem(inst);
      // Lua 191
      MakeHauntableLaunch(inst);
    },
  };
}
