import { addComponent } from './components';
import { AnimState, type AnimStateArt } from '@dontstarve-web/animation/animState';
import type { HatArtDefinition, HatEquipMode } from '@dontstarve-web/animation/hatAssets';
import { SpriteResources } from '@dontstarve-web/display';
import type {
  ItemEntity,
  ItemRuntimeComponent,
  InventoryItemSpec,
  InventoryRecipeDefinition,
  InventorySkinSpec,
} from '@dontstarve-web/inventory';
import { createRenderEffect, untrack, type EquipmentOwner } from '@dontstarve-web/signals';
import { Equippable } from '../../componets/src/equippable';
import {
  createMemo,
  createSignal,
  readonlySignal,
  watchSignal,
  type Memo,
  type ReadonlySignal,
} from '@dontstarve-web/signals';
import type { ItemPrefabWorld } from './groundPrefab';
import { bindItemWorld, type ItemPrefabDefinition } from './groundItems';
import catalog from './hats.json' with { type: 'json' };
import { createArchiveEntity, type PrefabInstance } from './prefabInstance';
import { AlterguardianHatEquipped } from './alterguardian_hat_equipped';
import { spawnLightEntity, type PrefabLocalLight } from './localLight';
import { TILE_SIZE } from './tile';
import {
  ARMOR_DREADSTONEHAT,
  DREADSTONEHAT_ID,
  configureDreadstoneHatEntity,
  dreadstone_onequip,
  dreadstone_onunequip,
} from './dreadstonehat';
import { RUINSHAT_ID, configureRuinsHatEntity, ruins_onequip, ruins_onunequip } from './ruinshat';
import { MOLEHAT_ID, configureMoleHatEntity, moleSkinReplacesOnEquip, mole_onequip, mole_onunequip } from './molehat';
import { Heater } from '../../componets/src/heater';
import { Insulator, type InsulationType } from '../../componets/src/insulator';
import { MOLEHAT_CONFIG } from './generated/molehat.schema';
import { EYEBRELLAHAT_ID, configureEyebrellaHatEntity, eyebrella_onequip, eyebrella_onunequip } from './eyebrellahat';
import { EYEBRELLAHAT_CONFIG } from './generated/eyebrellahat.schema';

export type { HatEquipMode };

export interface HatDefinition extends HatArtDefinition {
  readonly name: string;
  readonly icon: string;
  readonly atlas: string;
  readonly archive: string;
  readonly equip: {
    readonly mode: HatEquipMode;
    readonly symbol: string;
    readonly activated?: {
      readonly archive: string;
      readonly symbol: string;
      readonly sanityThreshold: number;
      readonly light: PrefabLocalLight;
    };
    readonly follow?: {
      readonly animation: string;
      /** PlayAnimation's loop, true unless it is false. */
      readonly loop?: boolean;
      /** onequip clears the worn symbol instead of overriding it, and pushes no equipskinneditem. */
      readonly clearOverrideSymbol?: boolean;
      readonly extraBuilds?: readonly string[];
      /** The follow frame's SetLightOverride, SetSymbolLightOverride and SetSymbolBloom in hats.lua. */
      readonly lightOverride?: number;
      readonly symbolLightOverrides?: Readonly<Record<string, number>>;
      readonly symbolMultColours?: Readonly<Record<string, readonly number[]>>;
      readonly blooms?: readonly string[];
    };
  };
  readonly skinArchives: Readonly<Record<string, string>>;
  readonly skinEquipModes: Readonly<Record<string, HatEquipMode>>;
}

/** A catalog entry as JSON types it: equip modes are plain strings until they are checked. */
type HatActivation = NonNullable<HatDefinition['equip']['activated']>;
type HatCatalogEntry = Omit<HatDefinition, 'equip' | 'skinEquipModes'> & {
  readonly equip: Omit<HatDefinition['equip'], 'mode' | 'activated'> & {
    readonly mode: string;
    readonly activated?: Omit<HatActivation, 'light'> & {
      readonly light: Omit<PrefabLocalLight, 'colour'> & { readonly colour: readonly number[] };
    };
  };
  readonly skinEquipModes: Readonly<Record<string, string>>;
};
function rgb(hat: string, colour: readonly number[]): PrefabLocalLight['colour'] {
  if (colour.length !== 3) {
    throw new Error(`${hat}: light colour needs three channels`);
  }
  const [r, g, b] = colour;
  return [r, g, b];
}
const HAT_EQUIP_MODES: readonly HatEquipMode[] = ['normal', 'opentop', 'fullhelm'];
const isHatEquipMode = (mode: string): mode is HatEquipMode => HAT_EQUIP_MODES.some(known => known === mode);
function hatEquipMode(hat: string, mode: string): HatEquipMode {
  if (!isHatEquipMode(mode)) {
    throw new Error(`${hat}: unknown equip mode ${mode}`);
  }
  return mode;
}
const CATALOG_HATS: Readonly<Record<string, HatCatalogEntry>> = catalog.hats;
export const HAT_DEFINITIONS: Readonly<Record<string, HatDefinition>> = Object.fromEntries(
  Object.entries(CATALOG_HATS).map(
    ([
      id,
      {
        equip: { mode, activated, ...equip },
        skinEquipModes,
        ...hat
      },
    ]) => [
      id,
      {
        ...hat,
        equip: {
          ...equip,
          mode: hatEquipMode(id, mode),
          ...(activated
            ? { activated: { ...activated, light: { ...activated.light, colour: rgb(id, activated.light.colour) } } }
            : {}),
        },
        skinEquipModes: Object.fromEntries(
          Object.entries(skinEquipModes).map(([skin, skinMode]) => [skin, hatEquipMode(`${id} ${skin}`, skinMode)]),
        ),
      },
    ],
  ),
);
export const HAT_IDS: readonly string[] = Object.keys(HAT_DEFINITIONS);
export function isHatId(itemId: string): boolean {
  return Object.hasOwn(HAT_DEFINITIONS, itemId);
}

export const HAT_ITEM_SPECS: Readonly<Record<string, InventoryItemSpec>> = Object.fromEntries(
  Object.entries(HAT_DEFINITIONS).map(([id, hat]) => [
    id,
    {
      name: hat.name,
      icon: hat.icon,
      atlas: hat.atlas,
      maxStack: 1,
      equippable: 'head',
      configureEntity: configureHatEntity,
      ...(id === DREADSTONEHAT_ID ? { maxArmor: ARMOR_DREADSTONEHAT } : {}),
      // fns.mole: InitializeFuelLevel(TUNING.MOLEHAT_PERISHTIME), the most a stored hat can hold.
      ...(id === MOLEHAT_ID ? { maxFuel: MOLEHAT_CONFIG.fueled.maxFuel } : {}),
      // fns.eyebrella: InitializeFuelLevel(TUNING.EYEBRELLA_PERISHTIME).
      ...(id === EYEBRELLAHAT_ID ? { maxFuel: EYEBRELLAHAT_CONFIG.fueled.maxFuel } : {}),
    },
  ]),
);

export const HAT_SKIN_SPECS: Readonly<Record<string, InventorySkinSpec>> = catalog.skinSpecs;

/** Original requirements, including technology and character/skill restrictions. */
export const HAT_CRAFTING_DEFINITIONS = catalog.recipes;

export const HAT_RECIPES: Readonly<Record<string, InventoryRecipeDefinition>> = Object.fromEntries(
  HAT_CRAFTING_DEFINITIONS.flatMap(source => {
    const ingredients: Record<string, number> = {};
    const requiredItems: string[] = [];
    for (const ingredient of source.ingredients) {
      // Character resources (balloonhat's sanity) have no inventory-slot equivalent.
      if (
        typeof ingredient.type !== 'string' ||
        typeof ingredient.amount !== 'number' ||
        !Number.isSafeInteger(ingredient.amount) ||
        ingredient.amount < 0
      ) {
        return [];
      }
      if (ingredient.amount === 0) {
        requiredItems.push(ingredient.type);
      } else {
        ingredients[ingredient.type] = (ingredients[ingredient.type] ?? 0) + ingredient.amount;
      }
    }
    const config = source.config as { product?: string; numtogive?: number };
    return [
      [
        source.name,
        {
          recipeId: source.name,
          productId: config.product ?? source.name,
          productCount: config.numtogive ?? 1,
          ingredients,
          buffered: false,
          tech: source.tech,
          ...(requiredItems.length ? { requiredItems } : {}),
        },
      ],
    ];
  }),
);

/**
 * One owner per player of the shared archive art of the entities worn hats spawn (alterguardian_hat_equipped); their
 * displays load it when such an entity is drawn, and the owner removes those entities before releasing it.
 */
export class HatEquipmentAssets {
  readonly sprites: SpriteResources;
  constructor(assetBaseUrl: string) {
    this.sprites = new SpriteResources(assetBaseUrl);
  }
  dispose(): void {
    this.sprites.dispose();
  }
}

export interface HatActivationOptions {
  /** The resources the activated layers' sprites are drawn from: the owner's hat assets, or its world's. */
  readonly assets: Pick<HatEquipmentAssets, 'sprites'>;
  readonly sanityPercent?: ReadonlySignal<number>;
  /** The owner's art source, where the layers' display loads the skin build they name. */
  readonly art?: AnimStateArt;
  /** The worn swap_hat is hidden while the layers show and until the 8-frame restore. */
  onSwapHatHidden?(hidden: boolean): void;
}

/** hats.lua alterguardian_activate / alterguardian_deactivate: the two alterguardian_hat_equipped layers and the light. */
export class HatActivationController {
  private readonly owner: PrefabInstance;
  private readonly options: HatActivationOptions;
  private removeLight: (() => void) | null = null;
  private readonly hat = createSignal<{ readonly definition: HatDefinition; readonly skinId?: string } | null>(null);
  /** Derived from the equipped hat's threshold and the owner's sanity ratio (hats.lua's 85% boundary). */
  readonly activated: ReadonlySignal<boolean>;
  private readonly activatedMemo: Memo<boolean>;
  private readonly stopActivated: () => void;
  private stopSanity?: () => void;
  private readonly active = createSignal(false);
  private front: AlterguardianHatEquipped | undefined;
  private back: AlterguardianHatEquipped | undefined;
  /** Seconds since deactivation, until the 8-frame task restores the swap_hat. */
  private readonly restoring = createSignal<number | undefined>(undefined);
  private readonly hiddenMemo = createMemo(() => this.active.get() || this.restoring.get() !== undefined);
  private readonly stopHidden: () => void;

  constructor(owner: PrefabInstance, options: HatActivationOptions) {
    this.owner = owner;
    this.options = options;
    const sanity =
      options.sanityPercent &&
      watchSignal(options.sanityPercent, stop => {
        this.stopSanity = stop;
      });
    this.activatedMemo = createMemo(() => {
      const percent = sanity?.get() ?? 1;
      const config = this.hat.get()?.definition.equip.activated;
      return !!config && percent > config.sanityThreshold;
    });
    this.activated = readonlySignal(this.activatedMemo);
    let activated = this.activatedMemo.value;
    this.stopActivated = createRenderEffect(() => {
      const active = this.activatedMemo.get();
      if (active === activated) {
        return;
      }
      activated = active;
      untrack(() => this.apply(active));
    });
    let hidden = this.hiddenMemo.value;
    this.stopHidden = createRenderEffect(() => {
      const next = this.hiddenMemo.get();
      if (next === hidden) {
        return;
      }
      hidden = next;
      untrack(() => this.options.onSwapHatHidden?.(next));
    });
  }

  /** The swap_hat is redrawn each frame until it is restored. */
  get isAnimating(): boolean {
    return this.restoring.value !== undefined;
  }
  get hidesSwapHat(): boolean {
    return this.hiddenMemo.value;
  }
  /** The layers currently following the owner; a deactivated pair plays out on its own. */
  get layers(): { readonly front?: AlterguardianHatEquipped; readonly back?: AlterguardianHatEquipped } {
    return { front: this.front, back: this.back };
  }

  setHat(hat: { readonly definition: HatDefinition; readonly skinId?: string } | null): void {
    this.removeAll();
    this.hat.set(hat);
    this.apply(this.activatedMemo.value);
  }

  dispose(): void {
    this.stopActivated();
    if (this.stopSanity) {
      this.stopSanity();
    } else {
      this.activatedMemo.dispose();
    }
    this.removeAll();
    this.stopHidden();
    this.hiddenMemo.dispose();
  }

  update(dt: number): void {
    const restoring = this.restoring.value;
    if (restoring === undefined) {
      return;
    }
    this.restoring.set(restoring + dt >= 8 / 30 ? undefined : restoring + dt);
  }

  /** The swap_hat stays hidden across the switch: active turns on before a pending restore ends, and off after one starts. */
  private apply(active: boolean): void {
    if (active === this.active.value) {
      return;
    }
    if (active) {
      this.active.set(true);
      this.activate();
    } else {
      this.deactivate();
      this.active.set(false);
    }
  }

  private activate(): void {
    const { definition, skinId } = this.hat.value!;
    const config = definition.equip.activated!;
    const owner = this.owner;
    this.restoring.set(undefined);
    const skin = skinId === undefined ? undefined : definition.skinArchives[skinId];
    const art = {
      archive: config.archive,
      sprites: this.options.assets.sprites,
      ...(skin && this.options.art ? { skin: { archive: skin, art: this.options.art } } : {}),
    };
    for (const isFront of [true, false]) {
      const fx = new AlterguardianHatEquipped(art, owner);
      fx.OnActivated(isFront);
      fx.SetSkin();
      if (isFront) {
        this.front = fx;
      } else {
        this.back = fx;
      }
    }
    // alterguardianhatlight is parented to the owner.
    const light = spawnLightEntity('alterguardianhatlight', this.owner);
    light.instance.light.set({ ...config.light, radius: config.light.radius * (TILE_SIZE / 4) });
    this.removeLight = light.remove;
  }

  private deactivate(): void {
    this.removeLight?.();
    this.removeLight = null;
    if (this.front) {
      this.restoring.set(0);
    }
    this.front?.OnDeactivated();
    this.front = undefined;
    this.back?.OnDeactivated();
    this.back = undefined;
  }

  /** alterguardian_onunequip: the light and both layers go at once. */
  private removeAll(): void {
    this.restoring.set(undefined);
    this.active.set(false);
    this.removeLight?.();
    this.removeLight = null;
    this.front?.Remove();
    this.front = undefined;
    this.back?.Remove();
    this.back = undefined;
  }
}

/** hats.lua's rabbit custom_init: the ground rabbit is rabbit_build, with the hat's own build as its override build. */
const RABBITHAT_GROUND = { build: 'rabbit_build.zip', overrideBuild: 'hat_rabbit' } as const;

/** fns.eyebrella Lua 1339-1340: floater:SetSize("med") and SetScale(0.95) over simple()'s; no bank swap. */
const eyebrellaFloating = { floater: EYEBRELLAHAT_CONFIG.floater };

/**
 * hats.lua's simple(): SetBank(name.."hat") / SetBuild("hat_"..name) / PlayAnimation("anim"), independently of
 * swap_hat. Each hat is an item entity drawn by its display from the hat's shared archive, in the shared batches.
 */
export function hatPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return Object.fromEntries(
    Object.entries(HAT_DEFINITIONS).map(([id, hat]) => {
      const rabbit = id === 'rabbithat';
      // The rabbit's AddOverrideBuild("hat_rabbit") is drawn before its SetBuild("rabbit_build").
      const buildArchives = rabbit ? [`${RABBITHAT_GROUND.overrideBuild}.zip`, RABBITHAT_GROUND.build] : [hat.archive];
      const definition: ItemPrefabDefinition = {
        // The rabbit's animqueueover restarts its ground idle; other hats rest on anim's last frame.
        fn: () => {
          const inst = world.newItem(id);
          inst.sprite.resetPresentation({ name: 'anim', held: !rabbit, billboard: true });
          bindItemWorld(inst, world, id === EYEBRELLAHAT_ID ? eyebrellaFloating : undefined);
          return inst;
        },
        assets: { animationArchive: hat.archive, buildArchives, bank: id },
        assetOptions: { instancedAnimations: 'all' },
        ...(Object.keys(hat.skinArchives).length ? { skins: hat.skinArchives } : {}),
        onSpawned: inst => world.configureItem(inst),
      };
      return [id, definition];
    }),
  );
}

import {
  skinArchive,
  wornOwner,
  type EquipmentPresentation,
  type EquipmentVisual,
  type EquipmentVisualItem,
  type EquipmentArtOwner,
} from './equipmentVisual';

// tuning.lua
const INSULATION_SMALL = 60;
const INSULATION_MED = 120;
const INSULATION_LARGE = 240;
const ICEHAT_COOLER = 40;
const WATERMELON_COOLER = 55;
/**
 * The insulator each hat's fns.<name> adds (hats.lua 255-257, 319-320, 343-344, 640-641, 666-667, 1536-1537, 1643-1645,
 * 1689-1691, 1732-1733, 1763-1765, 1976-1978, 2235-2237, 3108-3110, 3148-3150). eyebrellahat.ts adds its own. Not ported
 * (Lua 1545, 1552): Walter's skill, which changes his hat's.
 */
const HAT_INSULATORS: Readonly<Partial<Record<string, readonly [insulation: number, type: InsulationType]>>> = {
  strawhat: [INSULATION_SMALL, 'summer'],
  earmuffshat: [INSULATION_SMALL, 'winter'],
  winterhat: [INSULATION_MED, 'winter'],
  beefalohat: [INSULATION_LARGE, 'winter'],
  walrushat: [INSULATION_MED, 'winter'],
  wathgrithr_improvedhat: [INSULATION_SMALL, 'winter'],
  walterhat: [INSULATION_SMALL, 'summer'],
  icehat: [INSULATION_LARGE, 'summer'],
  catcoonhat: [INSULATION_SMALL, 'winter'],
  watermelonhat: [INSULATION_MED, 'summer'],
  red_mushroomhat: [INSULATION_SMALL, 'summer'],
  green_mushroomhat: [INSULATION_SMALL, 'summer'],
  blue_mushroomhat: [INSULATION_SMALL, 'summer'],
  moon_mushroomhat: [INSULATION_SMALL, 'summer'],
  deserthat: [INSULATION_MED, 'summer'],
  plantregistryhat: [INSULATION_SMALL, 'summer'],
  nutrientsgoggleshat: [INSULATION_SMALL, 'summer'],
};
/** The endothermic heater worn on the head: hats.lua 1681-1683 and 1756-1758. */
const HAT_COOLERS: Readonly<Partial<Record<string, number>>> = {
  icehat: ICEHAT_COOLER,
  watermelonhat: WATERMELON_COOLER,
};
function configureHatTemperature(entity: ItemEntity): void {
  const cooler = HAT_COOLERS[entity.prefab];
  if (cooler !== undefined) {
    const heater = addComponent(entity, 'heater', Heater);
    heater.SetThermics(false, true);
    heater.SetEquippedHeat(cooler);
  }
  const insulation = HAT_INSULATORS[entity.prefab];
  if (insulation) {
    const insulator = addComponent(entity, 'insulator', Insulator);
    insulator.SetInsulation(insulation[0]);
    if (insulation[1] === 'summer') {
      insulator.SetSummer();
    }
  }
}

/** Lua 1659-1669: `local function ice_custom_init`. */
function ice_custom_init(inst: ItemEntity): void {
  inst.addTag('show_spoilage');
  inst.addTag('frozen');
  inst.addTag('icebox_valid');
  inst.addTag('HASHEATER');
  inst.addTag('waterproofer');
}

/** Lua 1738-1747: `fns.watermelon_custom_init`. */
function watermelon_custom_init(inst: ItemEntity): void {
  inst.addTag('show_spoilage');
  inst.addTag('icebox_valid');
  inst.addTag('HASHEATER');
  inst.addTag('waterproofer');
}

/** `fns.pumpkin_custom_init`. Not ported: waxing and carving, which take the tags away again. */
function pumpkin_custom_init(inst: ItemEntity): void {
  inst.addTag('show_spoilage');
  inst.addTag('icebox_valid');
  inst.addTag('goggles');
  inst.addTag('spook_protection');
  inst.addTag('fullhelm_hat');
  inst.addTag('waterproofer');
  inst.addTag('waxable');
}

/** Lua 6637-6651: `fns.bat_bosscorpse_custom_init`. */
function bat_bosscorpse_custom_init(inst: ItemEntity): void {
  inst.addTag('bathat');
  inst.addTag('show_spoilage');
  inst.addTag('icebox_valid');
  inst.addTag('monsterhat');
  inst.addTag('mufflehat');
  inst.addTag('acidrainimmune');
  inst.addTag('small_livestock');
  inst.addTag('nodangermusic');
  inst.addTag('waterproofer');
}

/** hats.lua simple()'s custom_init of the hats that spoil. Not ported: their perishable component. */
const HAT_CUSTOM_INITS: Readonly<Record<string, (inst: ItemEntity) => void>> = {
  icehat: ice_custom_init,
  watermelonhat: watermelon_custom_init,
  pumpkinhat: pumpkin_custom_init,
  bat_bosscorpsehat: bat_bosscorpse_custom_init,
};

/** hats.lua simple(): the head equippable and its onequip/onunequip; dreadstone's wrap them as fns.dreadstone does. */
export function configureHatEntity(entity: ItemEntity): void {
  if (entity.prefab === DREADSTONEHAT_ID) {
    configureDreadstoneHatEntity(entity);
  }
  if (entity.prefab === RUINSHAT_ID) {
    configureRuinsHatEntity(entity);
  }
  if (entity.prefab === MOLEHAT_ID) {
    configureMoleHatEntity(entity);
  }
  if (entity.getComponent('hat')) {
    return;
  }
  const hat = entity.component('hat', () => new WornHat(entity));
  const equippable = addComponent(entity, 'equippable', Equippable<ItemEntity>, 'head');
  equippable.SetOnEquip((_inst, owner) => hat.onequip(owner));
  equippable.SetOnUnequip((_inst, owner) => hat.onunequip(owner));
  HAT_CUSTOM_INITS[entity.prefab]?.(entity);
  configureHatTemperature(entity);
  if (entity.prefab === EYEBRELLAHAT_ID) {
    configureEyebrellaHatEntity(entity);
  }
}

/**
 * The hat's equip functions for one equip: its art on the owner's AnimState and _base_onequip's fuel, then the hat's
 * own (dreadstone's regeneration, the ruins forcefield, the mole goggles' sound).
 */
class WornHat implements ItemRuntimeComponent {
  private readonly inst: ItemEntity;
  private visual?: EquipmentVisual;
  /** The owner of the current equip, until its unequip. */
  private owner?: EquipmentOwner;
  constructor(inst: ItemEntity) {
    this.inst = inst;
  }
  onequip(owner: EquipmentOwner): void {
    // An equip without its unequip first: the previous art and fuel stop, without the owner's sound.
    this.onunequip(undefined);
    this.owner = owner;
    const worn = wornOwner(owner);
    if (worn) {
      this.visual = hatVisual(
        { id: this.inst.id, prefab: this.inst.prefab, skinId: this.inst.skinId },
        worn.presentation,
      );
      this.visual.onequip(worn);
    }
    // _base_onequip Lua 39-41: if inst.components.fueled ~= nil then inst.components.fueled:StartConsuming() end
    this.inst.components.fueled?.StartConsuming();
    if (this.inst.prefab === DREADSTONEHAT_ID) {
      dreadstone_onequip(this.inst, owner);
    }
    if (this.inst.prefab === RUINSHAT_ID) {
      ruins_onequip(this.inst, owner);
    }
    if (this.inst.prefab === MOLEHAT_ID && !moleSkinReplacesOnEquip(this.inst.skinId)) {
      mole_onequip(this.inst, owner);
    }
    if (this.inst.prefab === EYEBRELLAHAT_ID) {
      eyebrella_onequip(this.inst, owner);
    }
  }
  onunequip(owner: EquipmentOwner | undefined): void {
    if (!this.owner) {
      return;
    }
    this.owner = undefined;
    if (this.inst.prefab === DREADSTONEHAT_ID) {
      dreadstone_onunequip(this.inst);
    }
    this.visual?.onunequip();
    this.visual = undefined;
    // _onunequip Lua 100-102: if inst.components.fueled ~= nil then inst.components.fueled:StopConsuming() end
    this.inst.components.fueled?.StopConsuming();
    if (this.inst.prefab === RUINSHAT_ID) {
      ruins_onunequip(this.inst);
    }
    if (this.inst.prefab === MOLEHAT_ID && owner) {
      mole_onunequip(this.inst, owner);
    }
    if (this.inst.prefab === EYEBRELLAHAT_ID && owner) {
      eyebrella_onunequip(this.inst, owner);
    }
  }
  /**
   * The inst's removal while worn: inventoryitem's OnRemoveEntity removes it from the owner's inventory, whose Unequip
   * runs onunequip with the owner. The store's later unequip of the removed inst finds it already done.
   */
  dispose(): void {
    this.onunequip(this.owner);
  }
}

/**
 * hats.lua's <hat>_CreateFxFollowFrame(i): the hat's own animation for frame i of the symbol it is worn on. The wearer's
 * display draws it and, as colouraddersync does, gives it the wearer's added colour.
 */
function CreateFxFollowFrame(
  i: number,
  hat: {
    readonly prefab: string;
    readonly skinId?: string;
    readonly definition: HatDefinition;
    readonly follow: NonNullable<HatDefinition['equip']['follow']>;
  },
  { hats: { sprites }, lightParent: owner }: Pick<EquipmentPresentation, 'hats' | 'lightParent'>,
): PrefabInstance {
  const { prefab, skinId, definition, follow } = hat;
  const anim = new AnimState();
  const { instance: inst } = createArchiveEntity(
    `${prefab}_fx`,
    sprites.archive({
      animationArchive: definition.archive,
      buildArchives: [definition.archive, ...(follow.extraBuilds ?? [])],
      bank: prefab,
    }),
    { name: `${follow.animation}${i}` },
    `${prefab}_fx`,
    inst => {
      inst.addTag('FX');
      if (follow.loop === false) {
        inst.sprite.playOnce(`${follow.animation}${i}`);
      }
      inst.sprite.setAnimState(anim.json);
      for (const symbol of follow.blooms ?? []) {
        anim.SetSymbolBloom(symbol);
      }
      for (const [symbol, light] of Object.entries(follow.symbolLightOverrides ?? {})) {
        anim.SetSymbolLightOverride(symbol, light);
      }
      // Lua 6932: inst.AnimState:SetSymbolMultColour("float_top", 1, 1, 1, .6)
      for (const [symbol, colour] of Object.entries(follow.symbolMultColours ?? {})) {
        if (colour.length !== 4) {
          throw new Error(`${prefab}: ${symbol} needs four colour channels`);
        }
        anim.SetSymbolMultColour(symbol, colour[0], colour[1], colour[2], colour[3]);
      }
      if (follow.lightOverride !== undefined) {
        inst.sprite.setLightOverride(follow.lightOverride);
      }
      // <hat>_fx_skinhashdirty: AnimState:SetSkin(skinbuildhash, "hat_<name>")
      if (skinId !== undefined) {
        inst.sprite.setSkinSource({ art: sprites.archives, archives: definition.skinArchives });
        inst.sprite.setSkinId(skinId);
      }
      // Not ported (Lua 6809): AddComponent("highlightchild"), as no highlight reaches what the wearer draws.
      inst.persists = false;
    },
    owner.status,
  );
  return inst;
}

/** hats.lua SpawnFollowFxForOwner: framebegin 1 and frameend 3 of every ported hat, one frame of `follow_symbol` each. */
function SpawnFollowFxForOwner(
  owner: PrefabInstance,
  follow_symbol: string,
  createfn: (i: number) => PrefabInstance,
): readonly PrefabInstance[] {
  // math.random(fx.AnimState:GetCurrentAnimationNumFrames()) - 1, once for all: the clips have one length.
  const frame = Math.random();
  return [1, 2, 3].map(i => {
    const fx = createfn(i);
    owner.AddChild(fx);
    fx.AddFollower().FollowSymbol(owner, follow_symbol, undefined, undefined, undefined, true, undefined, i - 1);
    fx.sprite.setFrameAt(frame);
    return fx;
  });
}

/** hats.lua's simple/opentop/fullhelm equip branches and their owned follower FX; builds are named for the owner's display. */
export function hatVisual(
  item: EquipmentVisualItem,
  context: Pick<EquipmentPresentation, 'assets' | 'hats' | 'lightParent' | 'sanityPercent'>,
): EquipmentVisual {
  const definition = Object.hasOwn(HAT_DEFINITIONS, item.prefab) ? HAT_DEFINITIONS[item.prefab] : undefined;
  if (!definition) {
    throw new Error(`Unknown hat: ${item.prefab}`);
  }
  const skin = skinArchive(item.prefab, definition.skinArchives, item.skinId);
  const mode =
    (item.skinId !== undefined ? definition.skinEquipModes[item.skinId] : undefined) ?? definition.equip.mode;
  const symbol = mode === 'fullhelm' ? 'headbase_hat' : 'swap_hat';
  const follow = definition.equip.follow;
  // hats.lua fname: the build in the hat's own archive.
  const fname = definition.archive.replace(/\.zip$/, '');
  let owner: EquipmentArtOwner | undefined;
  const stops: (() => void)[] = [];
  let activation: HatActivationController | undefined;
  return {
    onequip(equipper) {
      owner = equipper;
      const anim = owner.AnimState;
      if (follow?.clearOverrideSymbol) {
        anim.ClearOverrideSymbol(symbol);
      } else if (skin && item.skinId) {
        owner.PushEvent('equipskinneditem', item.skinId);
        anim.OverrideItemSkinSymbol(symbol, skin, definition.equip.symbol, item.id, fname);
      } else {
        anim.OverrideSymbol(symbol, fname, definition.equip.symbol);
      }
      if (mode !== 'fullhelm') {
        anim.ClearOverrideSymbol('headbase_hat');
      }
      for (const layer of [
        'HAT',
        'HAIR_HAT',
        'HAIR_NOHAT',
        'HAIR',
        'HEAD',
        'HEAD_HAT',
        'HEAD_HAT_NOHELM',
        'HEAD_HAT_HELM',
      ]) {
        const visible =
          layer === 'HAT'
            ? mode !== 'fullhelm'
            : layer === 'HAIR_HAT'
              ? mode === 'normal'
              : layer === 'HAIR_NOHAT' || layer === 'HAIR' || layer === 'HEAD'
                ? mode === 'opentop'
                : layer === 'HEAD_HAT'
                  ? mode !== 'opentop'
                  : layer === 'HEAD_HAT_NOHELM'
                    ? mode === 'normal'
                    : mode === 'fullhelm';
        if (visible) {
          anim.Show(layer);
        } else {
          anim.Hide(layer);
        }
      }
      if (mode === 'fullhelm') {
        for (const name of ['face', 'swap_face', 'beard', 'cheeks']) {
          anim.HideSymbol(name);
        }
      }
      if (follow) {
        const fx = SpawnFollowFxForOwner(context.lightParent, symbol, i =>
          CreateFxFollowFrame(i, { ...item, definition, follow }, context),
        );
        stops.push(() => fx.forEach(inst => inst.remove()));
      }
      if (definition.equip.activated) {
        const current = (activation = new HatActivationController(context.lightParent, {
          assets: context.hats,
          sanityPercent: context.sanityPercent,
          art: context.assets,
          onSwapHatHidden: hidden => {
            if (hidden) {
              anim.HideSymbol(symbol);
            } else {
              anim.ShowSymbol(symbol);
            }
          },
        }));
        current.setHat({ definition, skinId: item.skinId });
        stops.push(
          anim.AddAttachment({
            get isAnimating() {
              return current.isAnimating;
            },
            update(dt) {
              current.update(dt);
            },
          }),
        );
      }
    },
    onunequip() {
      if (!owner) {
        return;
      }
      for (const stop of stops) {
        stop();
      }
      stops.length = 0;
      activation?.dispose();
      activation = undefined;
      const anim = owner.AnimState;
      if (item.skinId) {
        owner.PushEvent('unequipskinneditem', item.skinId);
      }
      anim.ClearOverrideSymbol('headbase_hat');
      anim.ClearOverrideSymbol('swap_hat');
      for (const layer of ['HAT', 'HAIR_HAT', 'HEAD_HAT', 'HEAD_HAT_NOHELM', 'HEAD_HAT_HELM']) {
        anim.Hide(layer);
      }
      for (const layer of ['HAIR_NOHAT', 'HAIR', 'HEAD']) {
        anim.Show(layer);
      }
      if (mode === 'fullhelm') {
        for (const name of ['face', 'swap_face', 'beard', 'cheeks']) {
          anim.ShowSymbol(name);
        }
      }
      owner = undefined;
    },
  };
}
