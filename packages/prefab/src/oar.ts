import type { SpriteResources } from '@dontstarve-web/display';
import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { createMemo, createRenderEffect, untrack } from '@dontstarve-web/signals';
import type { Burnable } from '../../componets/src/burnable';
import { Edible } from '../../componets/src/edible';
import { Equippable } from '../../componets/src/equippable';
import type { Floater } from '../../componets/src/floater';
import { Fuel } from '../../componets/src/fuel';
import type { Hauntable } from '../../componets/src/hauntable';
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
import type { ItemPrefabWorld } from './groundPrefab';
import { itemWorldServices, type ItemPrefabDefinition } from './groundItems';
import { ShouldEntitySink, SinkEntity } from './ocean_util';
import type { PrefabEntityFn } from './prefabInstance';
import {
  DefaultBurnFn,
  DefaultBurntFn,
  DefaultExtinguishFn,
  MakeHauntableLaunch,
  MakeInventoryFloatable,
} from './standardcomponents';
import { WORLD_SCALE } from './tile';
import { BurnableBinding } from './treeFire';

export const OAR_ID = CONFIG.prefab;
export const OAR_MAX_USES = CONFIG.finiteUses.maxUses;
export const OAR_USE_STEP = CONFIG.rowing.masterCrewmanMultiplier;
export const OAR_ARCHIVE = CONFIG.archive;
export const OAR_SKINS: Readonly<Record<string, string>> = CONFIG.skins;

export class OarInstance extends ItemEntity {
  scrapbook_specialinfo?: typeof CONFIG.scrapbookSpecialInfo;
  declare readonly components: ItemEntity['components'] & {
    edible: Edible;
    inventoryitemmoisture: InventoryItemMoisture;
    inventoryphysics: InventoryPhysics;
    floater: Floater;
    oar: Oar;
    weapon: Weapon<ItemEntity>;
    equippable: Equippable<ItemEntity>;
    burnable: Burnable;
    propagator: Propagator;
    fuel: Fuel;
    hauntable: Hauntable;
  };

  // conventions-allow instance-method: Native ItemEntity wetness writes through the installed moisture component.
  override MakeMoistureAtLeast(min: number): void {
    this.components.inventoryitemmoisture.MakeMoistureAtLeast(min);
  }
}
registerItemEntityClass(OAR_ID, (...item) => new OarInstance(...item));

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
  return inst.remove();
};

const UseModifier: ModifyUse = (uses, action, doer) =>
  Object.hasOwn(CONFIG.finiteUses.consumption, action) && doer?.hasTag('master_crewman')
    ? uses * CONFIG.rowing.masterCrewmanMultiplier
    : uses;

function makeInventoryPhysics(inst: ItemEntity, radius: number): void {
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
function fn(world: ItemPrefabWorld, sprites: SpriteResources): ReturnType<LuaFactory> {
  const { map, fire, spawnGroundItem } = world;
  if (!map || !fire || !spawnGroundItem) {
    throw new Error('The oar requires the item world map, fire effects and ground spawner');
  }
  const inst = world.newItem(OAR_ID);
  if (!(inst instanceof OarInstance)) {
    throw new Error('Expected the registered oar item entity');
  }
  inst.sprite.resetPresentation({ name: '', billboard: CONFIG.facings === 1 });
  inst.BindWorld(itemWorldServices(world));
  inst.AddSoundEmitter();
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  addComponent(inst, 'inventoryphysics', InventoryPhysics, world.componentUpdates, WORLD_SCALE);
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.idle].name, CONFIG.loop);
  const floater = MakeInventoryFloatable(inst, CONFIG.floater.size, undefined, CONFIG.floater.scale);
  floater.BindWorld({
    isOceanAtPoint: position => map.isOceanAtPoint(position) && inst.GetCurrentPlatform() === undefined,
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

  addComponent(inst, 'inventoryitemmoisture', InventoryItemMoisture, inst);
  inst.components.inventoryitem.BindLandingWorld({
    componentUpdates: world.componentUpdates,
    ShouldEntitySink: (item, sinks) => item.GetCurrentPlatform() === undefined && ShouldEntitySink(item, sinks, map),
    SinkEntity,
  });
  inst.ListenForEvent('enterlimbo', () => inst.components.inventoryphysics.Stop());
  addComponent(inst, 'oar', Oar, CONFIG.rowing.force, CONFIG.rowing.maxVelocity);

  const weapon = addComponent(inst, 'weapon', Weapon<ItemEntity>, item => item.components.finiteuses);
  weapon.SetDamage(CONFIG.weapon.damage);
  weapon.attackwear = CONFIG.weapon.attackWear;
  const equippable = addComponent(inst, 'equippable', Equippable<ItemEntity>, 'hand');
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
          spawnGroundItem,
          isOcean: position => map.isOceanAtPoint(position),
        }),
    },
    { fire, scheduler: world.scheduler },
  );
  inst.components.propagator.setWorldContent(world.getWatchWorldContent);
  inst.components.propagator.damagerange = CONFIG.propagator.damageRange;
  inst.components.propagator.damages = CONFIG.propagator.damages;
  addComponent(inst, 'fuel', Fuel).fuelvalue = CONFIG.fuel;

  const uses = inst.components.finiteuses;
  uses.setMaxUses(CONFIG.finiteUses.maxUses);
  uses.setOnFinished(onfiniteusesfinished);
  for (const [action, amount] of Object.entries(CONFIG.finiteUses.consumption)) {
    uses.setConsumption(action, amount);
  }
  uses.SetModifyUseConsumption(UseModifier);
  MakeHauntableLaunch(inst, world.scheduler, CONFIG.haunt);
  return inst;
}

export function oarPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  const oar: PrefabEntityFn<ReturnType<LuaOar>> = (_position, sprites) => fn(world, sprites);
  return {
    fn: oar,
    assets: { animationArchive: OAR_ARCHIVE, buildArchives: [OAR_ARCHIVE], bank: CONFIG.bank },
    skins: OAR_SKINS,
    physics: { make: makeInventoryPhysics, radius: CONFIG.physics.radius },
    onSpawned: inst => world.configureItem(inst),
  };
}
