import { SpriteState } from '@dontstarve-web/display';
import type { GameTimeScheduler, GetWatchWorldContent } from '@dontstarve-web/signals';
import { Burnable } from '../../componets/src/burnable';
import { Edible } from '../../componets/src/edible';
import { Equippable } from '../../componets/src/equippable';
import { FiniteUses } from '../../componets/src/finiteuses';
import { Fuel } from '../../componets/src/fuel';
import { Hauntable, HAUNT_COOLDOWN_SMALL } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { InventoryItem, type ItemHolder } from '../../componets/src/inventoryitem';
import { InventoryItemMoisture } from '../../componets/src/inventoryitemmoisture';
import { Oar } from '../../componets/src/oar';
import { COLLISION } from '../../componets/src/physicsState';
import { Propagator, PROPAGATOR_CANT_TAGS } from '../../componets/src/propagator';
import { Weapon } from '../../componets/src/weapon';
import { addComponent } from './components';
import { groundArtArchive } from './groundItems';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { MakeInventoryFloatable } from './standardcomponents';
import { WORLD_SCALE } from './tile';

export const OAR_ID = 'oar' as const;
/** TUNING.BOAT.OARS.BASIC.USES. */
export const OAR_MAX_USES = 500;
const OAR_ART = groundArtArchive(OAR_ID);
export const OAR_ARCHIVE = OAR_ART.animationArchive;
export const OAR_SKINS = OAR_ART.skinArchives;

interface OarWorld {
  scheduler: GameTimeScheduler;
  getWatchWorldContent?: GetWatchWorldContent;
}

export class OarInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    edible: Edible;
    inventoryitem: InventoryItem<OarInstance, ItemHolder>;
    inventoryitemmoisture: InventoryItemMoisture;
    oar: Oar;
    inspectable: Inspectable;
    weapon: Weapon;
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
}

/** MakeInventoryPhysics(inst) with its default mass and radius. */
function makeInventoryPhysics(inst: OarInstance, radius: number): void {
  const physics = inst.physics;
  physics.SetMass(1);
  physics.SetFriction(0.1);
  physics.SetDamping(0);
  physics.SetRestitution(0.5);
  physics.SetCollisionGroup(COLLISION.ITEMS);
  physics.SetCollisionMask(COLLISION.WORLD, COLLISION.OBSTACLES, COLLISION.SMALLOBSTACLES);
  physics.SetSphere(radius);
}

/** oar.lua fn(TUNING.BOAT.OARS.BASIC, "oar", "swap_oar", TUNING.MED_FUEL, true). */
function fn(world: OarWorld): OarInstance {
  const inst = new OarInstance(OAR_ID, new SpriteState({ name: '', billboard: true }));
  inst.AddSoundEmitter();
  inst.addTag('allow_action_on_impassable');
  inst.AnimState.PlayAnimation('idle');
  MakeInventoryFloatable(inst, 'small', undefined, 0.68);

  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = 'WOOD';
  edible.healthvalue = 0;
  edible.hungervalue = 0;

  addComponent(inst, 'inventoryitem', InventoryItem<OarInstance, ItemHolder>);
  // inventoryitem.lua enables moisture when the item has no waterproofer.
  addComponent(inst, 'inventoryitemmoisture', InventoryItemMoisture);
  addComponent(inst, 'oar', Oar);
  addComponent(inst, 'inspectable', Inspectable);

  const weapon = addComponent(inst, 'weapon', Weapon);
  weapon.SetDamage(34 * 0.5);
  weapon.attackwear = 25;
  addComponent(inst, 'equippable', Equippable<OarInstance>, 'hand');

  const burnable = addComponent(inst, 'burnable', Burnable, world.scheduler);
  burnable.SetFXLevel(2);
  burnable.SetBurnTime(10);
  const propagator = addComponent(
    inst,
    'propagator',
    Propagator,
    'small',
    radius => inst.TheSim.FindEntities(inst.position, radius, undefined, PROPAGATOR_CANT_TAGS),
    WORLD_SCALE,
    world.scheduler,
    world.getWatchWorldContent,
  );
  propagator.damagerange = 2;
  propagator.damages = true;

  addComponent(inst, 'fuel', Fuel).fuelvalue = 30 * 1.5;

  const uses = addComponent(inst, 'finiteuses', FiniteUses);
  uses.SetMaxUses(OAR_MAX_USES);
  uses.SetUses(OAR_MAX_USES);
  uses.SetDoesNotStartFull(false);
  uses.SetConsumption('ROW', 1);
  uses.SetConsumption('ROW_CONTROLLER', 1);
  uses.SetConsumption('ROW_FAIL', 25);
  addComponent(inst, 'hauntable', Hauntable, world.scheduler).SetCooldown(HAUNT_COOLDOWN_SMALL);
  return inst;
}

export function oarPrefabs(world: OarWorld): Readonly<Record<typeof OAR_ID, PrefabEntityDefinition<OarInstance>>> {
  return {
    [OAR_ID]: {
      fn: () => fn(world),
      assets: { animationArchive: OAR_ARCHIVE, buildArchives: OAR_ART.buildArchives, bank: OAR_ART.bank },
      skins: OAR_SKINS,
      physics: { make: makeInventoryPhysics, radius: 0.5 },
      targetable: false,
    },
  };
}

export const oarRegistration = {
  create: oarPrefabs,
  families: { oars: definePrefabIds([OAR_ID], true) },
};
