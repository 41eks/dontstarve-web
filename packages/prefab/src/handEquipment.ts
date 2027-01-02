import { addComponent } from './components';
import type { ItemEntity, ItemRuntimeComponent } from '@dontstarve-web/inventory';
import type { EquipmentOwner } from '@dontstarve-web/signals';
import type { ActionDescription } from '@dontstarve-web/stategraphs';
import { Weapon } from '../../componets/src/weapon';
import { AXE_USES, configureAxeEntity, axeVisual } from './axe';
import { BUGNET_USES, configureBugNetEntity, bugnetVisual } from './bugnet';
import { configureFishingRodEntity, FISHINGROD_USES, fishingRodVisual } from './fishingrod';
import {
  wornOwner,
  type EquipmentAnimState,
  type EquipmentSprite,
  type EquipmentVisual,
  type EquipmentVisualFactory,
  type HeldEquipFunctions,
} from './equipmentVisual';
import { configureGlasscutterEntity, GLASSCUTTER_CONFIG, glasscutterVisual } from './glasscutter';
import { configureFarmHoeEntity, farmHoeVisual } from './farm_hoe';
import { configureHammerEntity, HAMMER_USES, hammerVisual } from './hammer';
import { configureLanternEntity, createLanternHandLifecycle, LANTERN_FUEL, lanternVisual } from './lantern';
import { configureMultitoolAxePickaxeEntity, multitoolAxePickaxeVisual } from './multitool_axe_pickaxe';
import { AddHandEquippable } from './handEquippable';
import { bombLunarplantVisual, configureBombLunarplantEntity } from './bomb_lunarplant';
import { configurePumpkinBombEntity, pumpkinBombVisual } from './pumpkin_bomb';
import {
  configurePickaxeLunarplantEntity,
  createPickaxeLunarplantLifecycle,
  pickaxeLunarplantVisual,
} from './pickaxe_lunarplant';
import { PICKAXE_LUNARPLANT_CONFIG } from './generated/pickaxe_lunarplant.schema';
import { MULTITOOL_AXE_PICKAXE_CONFIG } from './generated/multitool_axe_pickaxe.schema';
import {
  configureNightstickEntity,
  createNightstickLifecycle,
  NIGHTSTICK_CONFIG,
  nightstickVisual,
} from './nightstick';
import { configureNightswordEntity, nightswordVisual } from './nightsword';
import { configureLucyEntity, lucyVisual } from './lucy';
import { configurePickaxeEntity, PICKAXE_USES, pickaxeVisual } from './pickaxe';
import { GOLDENTOOLFACTOR, WILSON_ATTACK } from './handTool';
import { configurePitchforkEntity, pitchforkVisual } from './pitchfork';
import type { PlayerCarryItem } from './player_common';
import {
  configurePocketWatchWeaponEntity,
  createPocketWatchWeaponLifecycle,
  POCKETWATCH_WEAPON_FUEL,
  pocketWatchWeaponVisual,
} from './pocketwatch_weapon';
import type { PrefabInstance } from './prefabInstance';
import { configureReskinToolEntity, reskinToolVisual } from './reskin_tool';
import { configureShovelEntity, shovelVisual, SHOVEL_USES } from './shovel';
import { configureRuinsBatEntity, RUINS_BAT_CONFIG, ruinsBatVisual } from './ruins_bat';
import { configureStaffTornadoEntity, STAFF_TORNADO_CONFIG, staffTornadoVisual } from './staff_tornado';
import { configureTorchEntity, createTorchHandLifecycle, onattack as torchOnAttack, torchVisual } from './torch';
import { configureTridentEntity, tridentVisual, TRIDENT_DAMAGE, TRIDENT_USES } from './trident';
import {
  configureVoidclothUmbrellaEntity,
  createVoidclothUmbrellaLifecycle,
  voidclothUmbrellaVisual,
} from './voidcloth_umbrella';
import { VOIDCLOTH_UMBRELLA_CONFIG } from './generated/voidcloth_umbrella.schema';
import { configureWateringCanEntity, wateringcanVisual, WATERINGCAN_USES } from './wateringcan';
import {
  configureIceStaffEntity,
  iceStaffVisual,
  ICESTAFF_TAGS,
  ICESTAFF_USES,
  configureOrangeStaffEntity,
  orangeStaffVisual,
  ORANGESTAFF_USES,
  CANE_SPEED_MULT,
  configureTeleStaffEntity,
  FIRESTAFF_TAGS,
  FIRESTAFF_USES,
  fireStaffVisual,
  configureFireStaffEntity,
  configureGreenStaffEntity,
  configureLightStaffEntity,
  GREENSTAFF_USES,
  TELESTAFF_USES,
  teleStaffVisual,
  yellowstaffVisual,
} from './staff';

/** Golden tools' saved uses move in 1 / GOLDENTOOLFACTOR steps. */
const GOLDEN_USE_STEP = 1 / GOLDENTOOLFACTOR;

/** The owner's presentation services used while an item is equipped. */
export interface HandEquipmentContext {
  soundPosition?: import('../../animation/src/transformRoot').ReadonlyVector3;
  /** The holder: torchfire is its child, at its swap_object, and lights it while burning. */
  lightParent?: PrefabInstance;
  /** The holder's sprite: the held item declares its art in a slot of its own there. */
  sprite?: EquipmentSprite;
  /** The art the fx entities the item attaches to its holder load from. */
  sprites?: import('@dontstarve-web/display').SpriteResources;
}
export interface HandEquipmentDefinition {
  /** Item spec metadata the inventory and save validation read before an inst exists; the prefab's fn sets the component. */
  readonly maxUses?: number;
  readonly useStep?: number;
  /** The item stays when its uses run out (a finiteuses without onfinished). */
  readonly keepsDepleted?: true;
  readonly maxFuel?: number;
  /** The prefab's weapon component: SetDamage and attackwear, for a prefab whose configureEntity does not add it. */
  readonly weapon?: { readonly damage: number; readonly attackwear?: number; readonly onattack?: Weapon['onattack'] };
  /** equippable.walkspeedmult. */
  readonly walkspeedmult?: number;
  /** Source tags read by SGwilson's attack branches ("light", "nopunch"). */
  readonly tags?: readonly string[];
  configureEntity?(entity: ItemEntity): void;
  readonly handAction?: ActionDescription;
  readonly visual: EquipmentVisualFactory;
  /** `context.AnimState` is the item's own slot on the holder, the owner.AnimState its equip functions write. */
  createLifecycle?(
    entity: ItemEntity,
    context: HandEquipmentContext & { AnimState?: EquipmentAnimState['AnimState'] },
  ): HeldEquipFunctions | undefined;
}

/** Source hand prefabs declare their presentation and equip lifecycle together. */
const definitions: Record<PlayerCarryItem, HandEquipmentDefinition> = {
  torch: {
    visual: torchVisual,
    weapon: { damage: WILSON_ATTACK * 0.5, onattack: torchOnAttack },
    configureEntity: configureTorchEntity,
    createLifecycle: createTorchHandLifecycle,
  },
  lantern: {
    visual: lanternVisual,
    tags: ['light'],
    maxFuel: LANTERN_FUEL,
    configureEntity: configureLanternEntity,
    createLifecycle: createLanternHandLifecycle,
  },
  yellowstaff: { visual: yellowstaffVisual, tags: ['nopunch'], configureEntity: configureLightStaffEntity },
  opalstaff: { visual: yellowstaffVisual, tags: ['nopunch'], configureEntity: configureLightStaffEntity },
  // staff.lua green(): its spellcaster is configured at spawn and reads TheWorld's loot spawn at the cast.
  greenstaff: {
    visual: yellowstaffVisual,
    tags: ['nopunch'],
    maxUses: GREENSTAFF_USES,
    configureEntity: configureGreenStaffEntity,
  },
  // staff.lua red(): its weapon (damage 0, the projectile only lights) is configured at spawn; ranged lighter tags.
  firestaff: {
    visual: fireStaffVisual,
    maxUses: FIRESTAFF_USES,
    tags: FIRESTAFF_TAGS,
    configureEntity: configureFireStaffEntity,
  },
  // staff.lua purple(): its spellcaster is configured at spawn, as casting from the inventory needs it unequipped too.
  telestaff: {
    visual: teleStaffVisual,
    tags: ['nopunch'],
    maxUses: TELESTAFF_USES,
    configureEntity: configureTeleStaffEntity,
  },
  // staff.lua blue_common("blue", 1): its weapon (damage 0, a projectile that adds coldness) is configured at spawn.
  icestaff: {
    visual: iceStaffVisual,
    maxUses: ICESTAFF_USES,
    tags: ICESTAFF_TAGS,
    configureEntity: configureIceStaffEntity,
  },
  // staff.lua orange(): a cane (CANE_DAMAGE, CANE_SPEED_MULT) that blinks to the point it is cast at.
  orangestaff: {
    visual: orangeStaffVisual,
    maxUses: ORANGESTAFF_USES,
    walkspeedmult: CANE_SPEED_MULT,
    configureEntity: configureOrangeStaffEntity,
  },
  // trident.lua: TRIDENT.DAMAGE over ground (OCEAN_DAMAGE applies only while the wielder stands on a boat or the sea).
  trident: {
    visual: tridentVisual,
    maxUses: TRIDENT_USES,
    tags: ['pointy', 'sharp'],
    weapon: { damage: TRIDENT_DAMAGE },
    configureEntity: configureTridentEntity,
  },
  // Hand tools: configureEntity is the source prefab's fn (tags, weapon, tool, finiteuses).
  bugnet: { visual: bugnetVisual, maxUses: BUGNET_USES, configureEntity: configureBugNetEntity },
  fishingrod: {
    visual: fishingRodVisual,
    maxUses: FISHINGROD_USES,
    configureEntity: configureFishingRodEntity,
  },
  hammer: { visual: hammerVisual, maxUses: HAMMER_USES, configureEntity: configureHammerEntity },
  // nightsword.lua: NIGHTSWORD_DAMAGE = wilson_attack * 2, NIGHTSWORD_USES = 100.
  nightsword: {
    visual: nightswordVisual,
    maxUses: 100,
    tags: ['shadow', 'sharp'],
    weapon: { damage: WILSON_ATTACK * 2 },
    configureEntity: configureNightswordEntity,
  },
  // nightstick.lua: its electric weapon, fuel and charging are configured at spawn; the last of its fuel removes it.
  nightstick: {
    visual: nightstickVisual,
    maxFuel: NIGHTSTICK_CONFIG.fueled.maxFuel,
    configureEntity: configureNightstickEntity,
    createLifecycle: createNightstickLifecycle,
  },
  // pocketwatch_weapon.lua: only a pocketwatchcaster equips it; its weapon and nightmare fuel are configured at spawn.
  pocketwatch_weapon: {
    visual: pocketWatchWeaponVisual,
    maxFuel: POCKETWATCH_WEAPON_FUEL,
    configureEntity: configurePocketWatchWeaponEntity,
    createLifecycle: createPocketWatchWeaponLifecycle,
  },
  glasscutter: {
    visual: glasscutterVisual,
    maxUses: GLASSCUTTER_CONFIG.weapon.uses,
    useStep: GLASSCUTTER_CONFIG.weapon.shadowWear,
    configureEntity: configureGlasscutterEntity,
  },
  // ruins_bat.lua: its weapon and shadow level are configured at spawn; the last use removes it.
  ruins_bat: {
    visual: ruinsBatVisual,
    maxUses: RUINS_BAT_CONFIG.uses,
    walkspeedmult: RUINS_BAT_CONFIG.walkspeedmult,
    configureEntity: configureRuinsBatEntity,
  },
  // staff_tornado.lua: its spellcaster is configured at spawn; the last use removes it.
  staff_tornado: {
    visual: staffTornadoVisual,
    maxUses: STAFF_TORNADO_CONFIG.uses,
    configureEntity: configureStaffTornadoEntity,
  },
  multitool_axe_pickaxe: {
    visual: multitoolAxePickaxeVisual,
    maxUses: MULTITOOL_AXE_PICKAXE_CONFIG.uses,
    configureEntity: configureMultitoolAxePickaxeEntity,
  },
  // pickaxe_lunarplant.lua: MakeForgeRepairable keeps it, broken, when its uses run out.
  pickaxe_lunarplant: {
    visual: pickaxeLunarplantVisual,
    maxUses: PICKAXE_LUNARPLANT_CONFIG.uses,
    useStep: PICKAXE_LUNARPLANT_CONFIG.useStep,
    keepsDepleted: true,
    configureEntity: configurePickaxeLunarplantEntity,
    createLifecycle: createPickaxeLunarplantLifecycle,
  },
  // bomb_lunarplant.lua: a stack in the hand (equipstack); its weapon and complexprojectile are configured at spawn.
  bomb_lunarplant: { visual: bombLunarplantVisual, configureEntity: configureBombLunarplantEntity },
  // pumpkin_bomb.lua: as bomb_lunarplant.
  pumpkin_bomb: { visual: pumpkinBombVisual, configureEntity: configurePumpkinBombEntity },
  // voidcloth_umbrella.lua: out of fuel it breaks and loses its equippable until it is repaired.
  voidcloth_umbrella: {
    visual: voidclothUmbrellaVisual,
    maxFuel: VOIDCLOTH_UMBRELLA_CONFIG.fueled.maxFuel,
    configureEntity: configureVoidclothUmbrellaEntity,
    createLifecycle: createVoidclothUmbrellaLifecycle,
  },
  // wateringcan.lua: its uses are water, kept when they run out; its weapon is configured at spawn.
  wateringcan: {
    visual: wateringcanVisual,
    maxUses: WATERINGCAN_USES,
    keepsDepleted: true,
    configureEntity: configureWateringCanEntity,
  },
  reskin_tool: {
    visual: reskinToolVisual,
    tags: ['nopunch'],
    configureEntity: configureReskinToolEntity,
  },
  pickaxe: { visual: pickaxeVisual, maxUses: PICKAXE_USES, configureEntity: configurePickaxeEntity },
  goldenpickaxe: {
    visual: pickaxeVisual,
    maxUses: PICKAXE_USES,
    useStep: GOLDEN_USE_STEP,
    configureEntity: configurePickaxeEntity,
  },
  axe: { visual: axeVisual, maxUses: AXE_USES, configureEntity: configureAxeEntity },
  lucy: { visual: lucyVisual, configureEntity: configureLucyEntity },
  goldenaxe: { visual: axeVisual, maxUses: AXE_USES, useStep: GOLDEN_USE_STEP, configureEntity: configureAxeEntity },
  moonglassaxe: { visual: axeVisual, maxUses: AXE_USES, configureEntity: configureAxeEntity },
  pitchfork: {
    visual: pitchforkVisual,
    configureEntity: configurePitchforkEntity,
  },
  goldenpitchfork: {
    visual: pitchforkVisual,
    configureEntity: configurePitchforkEntity,
  },
  farm_hoe: {
    visual: farmHoeVisual,
    configureEntity: configureFarmHoeEntity,
  },
  golden_farm_hoe: {
    visual: farmHoeVisual,
    configureEntity: configureFarmHoeEntity,
  },
  shovel: { visual: shovelVisual, maxUses: SHOVEL_USES, configureEntity: configureShovelEntity },
  goldenshovel: {
    visual: shovelVisual,
    maxUses: SHOVEL_USES,
    useStep: GOLDEN_USE_STEP,
    configureEntity: configureShovelEntity,
  },
};
const isCarryItem = (itemId: string): itemId is PlayerCarryItem => Object.hasOwn(definitions, itemId);

/** Prefab configuration for a hand inst: its own configureEntity, source tags, weapon and equippable onequip/onunequip. */
export function configureEquipmentEntity(entity: ItemEntity): void {
  const entry = getHandEquipmentDefinition(entity.prefab);
  if (!entry) {
    return;
  }
  const { definition } = entry;
  // The equippable comes first, once: a configureEntity that removes it (a broken pickaxe_lunarplant) keeps it off.
  if (!entity.getComponent('handequipment')) {
    entity.component('handequipment', () => new HeldEquipment(entity, definition));
    AddHandEquippable(entity, definition.walkspeedmult);
  }
  definition.configureEntity?.(entity);
  for (const tag of definition.tags ?? []) {
    entity.addTag(tag);
  }
  if (definition.weapon && !entity.components.weapon) {
    // weapon.lua adds the "weapon" tag; weapon:OnAttack wears finiteuses only when the inst has them.
    const weapon = addComponent(entity, 'weapon', Weapon, () =>
      definition.maxUses === undefined ? undefined : entity.components.finiteuses,
    );
    weapon.SetDamage(definition.weapon.damage);
    if (definition.weapon.attackwear !== undefined) {
      weapon.attackwear = definition.weapon.attackwear;
    }
    if (definition.weapon.onattack) {
      weapon.SetOnAttack(definition.weapon.onattack);
    }
    entity.addTag('weapon');
  }
}

export function getHandEquipmentDefinition(
  itemId: string,
): { carryItem: PlayerCarryItem; definition: HandEquipmentDefinition } | undefined {
  if (!isCarryItem(itemId)) {
    return undefined;
  }
  return { carryItem: itemId, definition: definitions[itemId] };
}

/**
 * A hand prefab's onequip/onunequip: the held art on the owner's AnimState (the inst's own slot), then the prefab's
 * equip functions with TheWorld's services and the owner's presentation. They last for one equip.
 */
class HeldEquipment implements ItemRuntimeComponent {
  private readonly inst: ItemEntity;
  private readonly definition: HandEquipmentDefinition;
  private visual?: EquipmentVisual;
  private domain?: HeldEquipFunctions;
  constructor(inst: ItemEntity, definition: HandEquipmentDefinition) {
    this.inst = inst;
    this.definition = definition;
  }

  onequip(owner: EquipmentOwner): void {
    this.onunequip();
    const worn = wornOwner(owner),
      presentation = worn?.presentation;
    if (worn) {
      this.visual = this.definition.visual({ id: this.inst.id, prefab: this.inst.prefab, skinId: this.inst.skinId });
      this.visual.onequip(worn);
    }
    this.domain = this.definition.createLifecycle?.(this.inst, {
      ...(presentation
        ? {
            lightParent: presentation.lightParent,
            soundPosition: presentation.soundPosition,
            sprite: presentation.sprite,
            sprites: presentation.hats.sprites,
          }
        : {}),
      AnimState: worn?.AnimState,
    });
    this.domain?.onequip(owner);
  }

  onunequip(): void {
    this.domain?.onunequip();
    this.domain = undefined;
    this.visual?.onunequip();
    this.visual = undefined;
  }

  /** Settles the held item's consumption before a save or transfer reads it. */
  flush(): void {
    this.domain?.flush?.();
  }
  dispose(): void {
    this.onunequip();
  }
}
