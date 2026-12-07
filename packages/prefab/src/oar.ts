import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import {
  createMemo,
  createRenderEffect,
  untrack,
  type GameTimeScheduler,
  type GetWatchWorldContent,
} from '@dontstarve-web/signals';
import type { Burnable } from '../../componets/src/burnable';
import type { ComponentUpdates } from '../../componets/src/componentUpdates';
import { Edible } from '../../componets/src/edible';
import { Equippable } from '../../componets/src/equippable';
import { FiniteUses } from '../../componets/src/finiteuses';
import type { Floater } from '../../componets/src/floater';
import { Fuel } from '../../componets/src/fuel';
import type { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { InventoryItem, type ItemHolder } from '../../componets/src/inventoryitem';
import { InventoryItemMoisture } from '../../componets/src/inventoryitemmoisture';
import { InventoryPhysics } from '../../componets/src/inventoryphysics';
import { Oar } from '../../componets/src/oar';
import type { Propagator } from '../../componets/src/propagator';
import { Weapon } from '../../componets/src/weapon';
import { addComponent } from './components';
import { skinArchive, wornOwner } from './equipmentVisual';
import { bindFloatFx } from './float_fx';
import {
  OAR_CONFIG as CONFIG,
  type fn as LuaFactory,
  type oar as LuaOar,
  type onequip as OnEquip,
  type onunequip as OnUnequip,
  type onfiniteusesfinished as OnFiniteUsesFinished,
  type UseModifier as ModifyUse,
} from './generated/oar.schema';
import type { GroundFx, SpawnGroundItem } from './groundPrefab';
import { ShouldEntitySink, SinkEntity, type OceanMap } from './ocean_util';
import { PrefabInstance, type PrefabEntityDefinition, type PrefabEntityFn } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import {
  DefaultBurnFn,
  DefaultBurntFn,
  DefaultExtinguishFn,
  MakeHauntableLaunch,
  MakeInventoryFloatable,
} from './standardcomponents';
import { WORLD_SCALE } from './tile';
import { BurnableBinding, type FireFxHost } from './treeFire';

export const OAR_ID = CONFIG.prefab;
export const OAR_MAX_USES = CONFIG.finiteUses.maxUses;
export const OAR_ARCHIVE = CONFIG.archive;
export const OAR_SKINS: Readonly<Record<string, string>> = CONFIG.skins;

interface OarWorld {
  scheduler: GameTimeScheduler;
  componentUpdates: ComponentUpdates;
  fire: FireFxHost;
  getWatchWorldContent?: GetWatchWorldContent;
  map: OceanMap;
  fx?: GroundFx;
  spawnGroundItem: SpawnGroundItem;
}

export class OarInstance extends PrefabInstance {
  scrapbook_specialinfo?: typeof CONFIG.scrapbookSpecialInfo;
  declare readonly components: PrefabInstance['components'] & {
    edible: Edible;
    inventoryitem: InventoryItem<OarInstance, ItemHolder>;
    inventoryitemmoisture: InventoryItemMoisture;
    inventoryphysics: InventoryPhysics;
    floater: Floater;
    oar: Oar;
    inspectable: Inspectable;
    weapon: Weapon<OarInstance>;
    equippable: Equippable<OarInstance>;
    burnable: Burnable;
    propagator: Propagator;
    fuel: Fuel;
    finiteuses: FiniteUses;
    hauntable: Hauntable;
  };

  // conventions-allow instance-method: EntityScript:GetIsWet is a native entity method used by Equippable.
  GetIsWet(): boolean {
    return this.hasTag('wet') || (!this.hasTag('moistureimmunity') && this.components.inventoryitemmoisture.iswet);
  }

  // conventions-allow instance-method: Native world entity bridge from inventoryitem to inventoryitemmoisture.
  MakeMoistureAtLeast(min: number): void {
    this.components.inventoryitemmoisture.MakeMoistureAtLeast(min);
  }
}

const onequip: OnEquip = (inst, owner, swap_build, swap_symbol) => {
  const visual = wornOwner(owner);
  const skin = skinArchive(OAR_ID, OAR_SKINS, inst.skinId);
  if (skin && inst.skinId) {
    owner.PushEvent(CONFIG.equip.equipEvent, inst.skinId);
    visual?.AnimState.OverrideItemSkinSymbol(
      CONFIG.equip.symbol,
      skin,
      swap_build,
      String(inst.entityId),
      CONFIG.swapArchive,
    );
  } else {
    visual?.AnimState.OverrideSymbol(CONFIG.equip.symbol, CONFIG.swapArchive, swap_symbol ?? swap_build);
  }
  visual?.AnimState.Show(CONFIG.equip.showOnEquip);
  visual?.AnimState.Hide(CONFIG.equip.hideOnEquip);
};

const onunequip: OnUnequip = (_inst, owner) => {
  const visual = wornOwner(owner);
  visual?.AnimState.Hide(CONFIG.equip.hideOnUnequip);
  visual?.AnimState.Show(CONFIG.equip.showOnUnequip);
};

const onfiniteusesfinished: OnFiniteUsesFinished = inst => {
  inst.components.inventoryitem?.owner?.PushEvent('toolbroke', { tool: inst });
  inst.remove();
};

const UseModifier: ModifyUse = (uses, action, doer) =>
  Object.hasOwn(CONFIG.finiteUses.consumption, action) && doer?.hasTag('master_crewman')
    ? uses * CONFIG.rowing.masterCrewmanMultiplier
    : uses;

function makeInventoryPhysics(inst: OarInstance, radius: number): void {
  const { mass, friction, damping, restitution, group, mask } = CONFIG.physics;
  const physics = inst.physics;
  physics.SetMass(mass);
  physics.SetFriction(friction);
  physics.SetDamping(damping);
  physics.SetRestitution(restitution);
  physics.SetCollisionGroup(group);
  physics.SetCollisionMask(...mask);
  physics.SetSphere(radius);
}

const [front, back] = CONFIG.floater.effects;
const rippleEffects = [
  { ...front, clip: front.clips[front.clip].name },
  { ...back, clip: back.clips[back.clip].name },
];

/** The wooden variant of oar.lua's shared fn. */
function fn(world: OarWorld, sprites: SpriteResources): ReturnType<LuaFactory> {
  const inst = new OarInstance(OAR_ID, new SpriteState({ name: '', billboard: CONFIG.facings === 1 }));
  inst.AddSoundEmitter();
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  addComponent(inst, 'inventoryphysics', InventoryPhysics, world.componentUpdates, WORLD_SCALE);
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.idle].name, CONFIG.loop);
  const floater = MakeInventoryFloatable(inst, CONFIG.floater.size, undefined, CONFIG.floater.scale);
  floater.BindWorld({
    isOceanAtPoint: position => world.map.isOceanAtPoint(position) && inst.GetCurrentPlatform() === undefined,
    SpawnSplash: position => world.fx?.spawn('splash', position),
  });
  bindFloatFx(inst, floater, sprites, WORLD_SCALE, rippleEffects);
  inst.scrapbook_specialinfo = CONFIG.scrapbookSpecialInfo;

  // prefabskin.lua basic_init_fn/basic_clear_fn force the default animation again on a floating skinned item.
  const skin = createMemo(() => inst.sprite.sprite.get().skinId);
  const stopSkin = createRenderEffect(() => {
    skin.get();
    if (untrack(() => floater.floating.get())) {
      inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.idle].name, CONFIG.loop);
    }
  });
  inst.onRemove(() => {
    stopSkin();
    skin.dispose();
  });

  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = CONFIG.edible.foodType;
  edible.healthvalue = CONFIG.edible.health;
  edible.hungervalue = CONFIG.edible.hunger;

  const inventoryitem = addComponent(inst, 'inventoryitem', InventoryItem<OarInstance, ItemHolder>);
  addComponent(inst, 'inventoryitemmoisture', InventoryItemMoisture);
  inventoryitem.BindLandingWorld({
    componentUpdates: world.componentUpdates,
    ShouldEntitySink: (item, sinks) =>
      item.GetCurrentPlatform() === undefined && ShouldEntitySink(item, sinks, world.map),
    SinkEntity,
  });
  inst.ListenForEvent('enterlimbo', () => inst.components.inventoryphysics.Stop());
  addComponent(inst, 'oar', Oar, CONFIG.rowing.force, CONFIG.rowing.maxVelocity);
  addComponent(inst, 'inspectable', Inspectable);

  const weapon = addComponent(inst, 'weapon', Weapon<OarInstance>, item => item.components.finiteuses);
  weapon.SetDamage(CONFIG.weapon.damage);
  weapon.attackwear = CONFIG.weapon.attackWear;
  const equippable = addComponent(inst, 'equippable', Equippable<OarInstance>, 'hand');
  equippable.SetOnEquip((item, owner) => onequip(item, owner, CONFIG.equip.swapBuild, undefined));
  equippable.SetOnUnequip(onunequip);

  new BurnableBinding(
    inst,
    {
      ...CONFIG.burnable,
      fx: CONFIG.burnable,
      propagator: CONFIG.propagator.preset,
      onIgnite: () => DefaultBurnFn(inst),
      onExtinguish: () => DefaultExtinguishFn(inst),
      onBurnt: () =>
        DefaultBurntFn(inst, {
          spawnGroundItem: world.spawnGroundItem,
          isOcean: position => world.map.isOceanAtPoint(position),
        }),
    },
    world,
  );
  inst.components.propagator.setWorldContent(world.getWatchWorldContent);
  inst.components.propagator.damagerange = CONFIG.propagator.damageRange;
  inst.components.propagator.damages = CONFIG.propagator.damages;
  addComponent(inst, 'fuel', Fuel).fuelvalue = CONFIG.fuel;

  const uses = addComponent(inst, 'finiteuses', FiniteUses);
  uses.SetMaxUses(CONFIG.finiteUses.maxUses);
  uses.SetUses(CONFIG.finiteUses.initialUses);
  uses.SetDoesNotStartFull(false);
  uses.SetOnFinished(onfiniteusesfinished);
  for (const [action, amount] of Object.entries(CONFIG.finiteUses.consumption)) {
    uses.SetConsumption(action, amount);
  }
  uses.SetModifyUseConsumption(UseModifier);
  MakeHauntableLaunch(inst, world.scheduler, CONFIG.haunt);
  return inst;
}

export function oarPrefabs(world: OarWorld): Readonly<Record<typeof OAR_ID, PrefabEntityDefinition<OarInstance>>> {
  const oar: PrefabEntityFn<ReturnType<LuaOar>> = (_position, sprites) => fn(world, sprites);
  return {
    [OAR_ID]: {
      fn: oar,
      assets: { animationArchive: OAR_ARCHIVE, buildArchives: [OAR_ARCHIVE], bank: CONFIG.bank },
      skins: OAR_SKINS,
      physics: { make: makeInventoryPhysics, radius: CONFIG.physics.radius },
      targetable: false,
    },
  };
}

export const oarRegistration = {
  create: oarPrefabs,
  families: { oars: definePrefabIds([OAR_ID], true) },
};
