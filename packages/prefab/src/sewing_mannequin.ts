import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { Activatable } from '../../componets/src/activatable';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { Inventory } from '../../componets/src/inventory';
import { LootDropper } from '../../componets/src/lootdropper';
import { SavedRotation } from '../../componets/src/savedrotation';
import { Talker } from '../../componets/src/talker';
import { Trader } from '../../componets/src/trader';
import { Workable } from '../../componets/src/workable';
import type { EquipmentInventory } from '../../inventory/src/creatureInventory';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { buildingPlacer, buildingPrefab, SaveBuilding, type BuildingDeclaration } from './building';
import { addComponent, removeComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import { createEquipmentViews, type EquipmentPresentation } from './equipmentVisual';
import {
  SEWING_MANNEQUIN_CONFIG,
  type CanSwap as CanSwapFn,
  type OnActivate as OnActivateFn,
  type become_inactive as BecomeInactiveFn,
  type fn as Fn,
  type get_activate_verb as GetActivateVerbFn,
  type has_any_equipment as HasAnyEquipmentFn,
  type mannequin_onburnt as MannequinOnBurntFn,
  type on_get_item as OnGetItemFn,
  type onacting as OnActingFn,
  type onbuilt as OnBuiltFn,
  type onequipped as OnEquippedFn,
  type onhammered as OnHammeredFn,
  type onhit as OnHitFn,
  type onload as OnLoadFn,
  type onsave as OnSaveFn,
  type ontalk as OnTalkFn,
  type should_accept_item as ShouldAcceptItemFn,
} from './generated/sewing_mannequin.schema';
import { PrefabInstance, type EntityTask, type PrefabComponents, type PrefabEntityDefinition } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import { DefaultBurntStructureFn, onloadBurnt, onsaveBurnt, WORLD_SCALE } from './standardcomponents';
import { spawnStructureLoot, STRUCTURE_LOOT_RECIPES } from './structureLoot';
import { BurnableBinding } from './treeFire';
import type { PrefabWorldContext } from './worldContext';

export const SEWING_MANNEQUIN_ID = 'sewing_mannequin' as const;
const CONFIG = SEWING_MANNEQUIN_CONFIG;
/** The clips of the sewing_mannequin bank, from its anim.bin; a clip the Lua plays that the bank lacks is not here. */
const CLIPS = CONFIG.clips;
/** skinprefabs.lua's sewing_mannequin skins, as recorded: each init_fn is basic_init_fn's SetSkin of the mannequin. */
export const SEWING_MANNEQUIN_SKIN_ARCHIVES: Readonly<Record<string, string>> = CONFIG.skins;
const declaration: BuildingDeclaration = {
  ...definitions.animatedBuildings.sewing_mannequin,
  archive: CONFIG.archive,
  idleAnimation: CONFIG.idleAnimation,
  skinArchives: SEWING_MANNEQUIN_SKIN_ARCHIVES,
};
/**
 * MakePlacer("sewing_mannequin_placer", "sewing_mannequin", "sewing_mannequin", "placer", nil, nil, nil, nil, 12.5): it
 * turns against the camera, but no facing is set, so it draws its default facing.
 */
export const SEWING_MANNEQUIN_PLACER = {
  ...buildingPlacer(declaration, CONFIG.bank),
  fixedcameraoffset: 12.5,
} as const;

/** Who gives to or swaps with the mannequin: an inventory that wears equipment (the player's). */
export interface SewingMannequinDoer {
  readonly components?: { readonly inventory?: EquipmentInventory };
}

/** sewing_mannequin.lua fn's inst, with the fields the Lua sets on it. */
export class SewingMannequinInstance extends PrefabInstance {
  declare readonly components: PrefabComponents & {
    talker: Talker;
    inspectable: Inspectable;
    lootdropper: LootDropper;
    inventory: Inventory;
    trader?: Trader<ItemEntity, SewingMannequinDoer, SewingMannequinInstance>;
    workable: Workable<SewingMannequinInstance>;
    activatable?: Activatable<SewingMannequinInstance, SewingMannequinDoer>;
    savedrotation: SavedRotation;
    hauntable: Hauntable;
  };
  declare SoundEmitter: SoundEmitter;
  GetActivateVerb?: GetActivateVerbFn;
  make_inactive_task?: EntityTask;
  scrapbook_specialinfo?: string;
  scrapbook_hide?: readonly string[];
  scrapbook_facing?: number;
  /** The mannequin as an equipped inst's onequip sees it: a slot of its AnimState for the item's art. */
  OpenEquipmentView?: import('@dontstarve-web/signals').EquipmentOwner['OpenEquipmentView'];

  /** The entity's GUID, which its inventory's slot addresses name. */
  // conventions-allow instance-method: the inventory's host reads the inst's identity, not a Lua callback.
  get id(): string {
    return String(this.entityId);
  }

  /** Transform:SetRotation of a four-faced inst: the heading SetFourFaced draws with four facings. */
  // conventions-allow instance-method: the engine's Transform:SetRotation, which savedrotation calls on inst.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

/** EQUIPSLOTS.HANDS / HEAD / BODY, as the project's equippable names them. */
const MANNEQUIN_EQUIPSLOTS = ['hand', 'head', 'body'] as const;

const should_accept_item: ShouldAcceptItemFn = (_inst, item) => {
  const equipslot = item.components.equippable?.equipslot;
  return equipslot !== undefined && MANNEQUIN_EQUIPSLOTS.some(slot => slot === equipslot)
    ? { ok: true }
    : { ok: false, reason: 'GENERIC' };
};

const on_get_item: OnGetItemFn = (inst, _giver, item) => {
  const equipslot = item.components.equippable!.equipslot;
  const current = inst.components.inventory.GetEquippedItem(equipslot);
  if (current) {
    inst.components.inventory.DropItem(current);
  }
  inst.components.inventory.Equip(item);
};

/** fx:SetMaterial("wood") on the collapse_small spawned at the mannequin. */
const onhammered: OnHammeredFn = inst => {
  inst.components.lootdropper.DropLoot();
  inst.worldServices?.fx?.collapse?.('small', inst.position, 'wood');
  inst.remove();
};

/** SoundEmitter:PlaySound("stageplay_set/mannequin/hit") is not ported: sound.ts does not map stageplay_set. */
const onhit: OnHitFn = inst => {
  if (!inst.hasTag('burnt')) {
    inst.AnimState.PlayAnimation(CLIPS.hit.name);
    inst.AnimState.PushAnimation(CLIPS.idle.name, false);
    inst.components.inventory.DropEverything(true);
  }
};

const has_any_equipment: HasAnyEquipmentFn = inst => {
  const inventory = inst.components?.inventory;
  return MANNEQUIN_EQUIPSLOTS.some(slot => inventory?.GetEquippedItem(slot));
};

/** We can perform a swap if any of our slots are filled, or any of the doer's are. */
const CanSwap: CanSwapFn = (inst, doer) =>
  has_any_equipment(inst) || (doer.components?.inventory !== undefined && has_any_equipment(doer));

const become_inactive: BecomeInactiveFn = inst => {
  inst.components.activatable!.inactive = true;
};

/** SoundEmitter:PlaySound("stageplay_set/mannequin/swap") is not ported. */
const OnActivate: OnActivateFn = (inst, doer) => {
  inst.make_inactive_task?.Cancel();
  inst.make_inactive_task = inst.DoTaskInTime(5 * FRAMES, become_inactive);

  if (CanSwap(inst, doer)) {
    const inventory = inst.components.inventory;
    const handswap_success = inventory.SwapEquipment(doer, 'hand');
    const headswap_success = inventory.SwapEquipment(doer, 'head');
    const bodyswap_success = inventory.SwapEquipment(doer, 'body');
    if (handswap_success || headswap_success || bodyswap_success) {
      inst.AnimState.PlayAnimation(CLIPS.swap.name);
      inst.AnimState.PushAnimation(CLIPS.idle.name, false);
      return true;
    }
    return { ok: false, msg: 'MANNEQUIN_EQUIPSWAPFAILED' };
  }
  // This should be exceedingly rare because we shouldn't have been activatable if we didn't have anything to swap.
  return false;
};

const mannequin_onburnt: MannequinOnBurntFn = inst => {
  if (inst.components.trader) {
    removeComponent(inst, 'trader');
  }
  if (inst.components.activatable) {
    removeComponent(inst, 'activatable');
  }
  inst.components.inventory?.DropEverything();
  DefaultBurntStructureFn(inst);
};

/** SoundEmitter:PlaySound("stageplay_set/mannequin/place") is not ported. */
const onbuilt: OnBuiltFn = inst => {
  inst.AnimState.PlayAnimation(CLIPS.place.name);
  inst.AnimState.PushAnimation(CLIPS.idle.name, false);
};

/**
 * Its only statement, SoundEmitter:PlaySound("stageplay_set/mannequin/swap") when the inventory is not loading, is not
 * ported: sound.ts does not map stageplay_set.
 */
const onequipped: OnEquippedFn = () => {};

/** `acting` comes from stageactor's play performances, which are not ported. */
const onacting: OnActingFn = inst => {
  inst.AnimState.PlayAnimation(CLIPS.swap.name);
  inst.AnimState.PushAnimation(CLIPS.idle.name, false);
};

/** SoundEmitter:PlaySound("stageplay_set/mannequin/speaking") is not ported. */
const ontalk: OnTalkFn = () => {};

/** data.burnt is this project's building.burnt; every building record carries `building`. */
const onsave: OnSaveFn = (inst, data) => {
  SaveBuilding(inst, data);
  onsaveBurnt(inst, data);
};

const onload: OnLoadFn = (inst, data) => {
  onloadBurnt(inst, data);
};

const get_activate_verb: GetActivateVerbFn = () => 'EQUIPMENTSWAP';

/** `sprites` is the manager's shared resource cache: the worn items' builds load into its archives. */
function MakeMannequin(world: PrefabWorldContext, sprites: SpriteResources): { fn: Fn } {
  const fn: Fn = () => {
    const { fire, scheduler } = world;
    if (!fire || !scheduler) {
      throw new Error("A sewing_mannequin needs the world's fire effects and scheduler");
    }
    const burnEnvironment: { fire: NonNullable<PrefabWorldContext['fire']>; scheduler: GameTimeScheduler } = {
      fire,
      scheduler,
    };
    // AnimState:PlayAnimation("idle"), not looping; SetBank / SetBuild come from the definition's assets.
    const inst = new SewingMannequinInstance(
      SEWING_MANNEQUIN_ID,
      new SpriteState({ name: CONFIG.idleAnimation, held: true, billboard: true }),
    );
    inst.BindWorld(world);
    inst.BindScheduler(scheduler);
    inst.AddSoundEmitter();
    // inst.AnimState: the mannequin's own declaration, beneath the slots its equipped items declare.
    inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);

    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }
    inst.deploySmartRadius = CONFIG.deployRadius * WORLD_SCALE;
    // DynamicShadow:SetSize is not ported.
    // Transform:SetFourFaced.
    inst.setRotation(0);
    for (const layer of CONFIG.hiddenLayers) {
      inst.AnimState.Hide(layer);
    }
    inst.GetActivateVerb = get_activate_verb;

    const talker = addComponent(inst, 'talker', Talker, scheduler);
    talker.fontsize = CONFIG.talker.fontsize;
    talker.font = CONFIG.talker.font;
    talker.colour = CONFIG.talker.colour;
    talker.offset = CONFIG.talker.offset;

    inst.scrapbook_specialinfo = CONFIG.scrapbookSpecialInfo;
    inst.scrapbook_hide = CONFIG.scrapbookHide;
    inst.scrapbook_facing = CONFIG.scrapbookFacing;

    addComponent(inst, 'inspectable', Inspectable);
    addComponent(inst, 'lootdropper', LootDropper, spawnStructureLoot(inst), STRUCTURE_LOOT_RECIPES);
    // AddComponent("stageactor"): the stage play's actor is not ported; its tag is the pristine one above.

    addComponent(inst, 'inventory', Inventory, CONFIG.inventory.maxslots, (item, position) => {
      world.dropItem?.(item, position);
    });
    // The equipped items' art goes on the mannequin's AnimState, as on a player's.
    const presentation: EquipmentPresentation = {
      sprite: { sprite: inst.sprite, art: sprites.archives },
      assets: sprites.archives,
      hats: { sprites },
      lightParent: inst,
      soundPosition: inst.transform.position,
    };
    inst.OpenEquipmentView = createEquipmentViews(inst, presentation);

    const trader = addComponent(inst, 'trader', Trader<ItemEntity, SewingMannequinDoer, SewingMannequinInstance>);
    trader.SetAbleToAcceptTest(should_accept_item);
    trader.SetOnAccept(on_get_item);
    trader.deleteitemonaccept = CONFIG.trader.deleteitemonaccept;
    trader.acceptsNonTradable = CONFIG.trader.acceptnontradable;

    const workable = addComponent(inst, 'workable', Workable<SewingMannequinInstance>);
    workable.SetWorkAction(CONFIG.workable.action);
    workable.SetWorkLeft(CONFIG.workable.workLeft);
    workable.SetOnFinishCallback(onhammered);
    workable.SetOnWorkCallback(onhit);

    const activatable = addComponent(inst, 'activatable', Activatable<SewingMannequinInstance, SewingMannequinDoer>);
    activatable.OnActivate = OnActivate;
    activatable.quickaction = CONFIG.activatable.quickaction;

    addComponent(inst, 'savedrotation', SavedRotation).dodelayedpostpassapply =
      CONFIG.savedrotation.dodelayedpostpassapply;

    // AddComponent("colouradder") / ("bloomer"): the tint and bloom stacks are not ported.

    // MakeMediumBurnable(inst, nil, nil, true) with SetOnBurntFn(mannequin_onburnt), and MakeMediumPropagator. The
    // structure's DefaultBurnFn / DefaultExtinguishFn change nothing; RemoveComponent("burnable") is the binding's.
    const burn = new BurnableBinding(
      inst,
      {
        burnTime: CONFIG.burnfx.burnTime,
        fxLevel: CONFIG.burnfx.level,
        propagator: CONFIG.propagator,
        onBurnt: () => {
          mannequin_onburnt(inst);
          burn.dispose();
        },
      },
      burnEnvironment,
    );
    inst.onRemove(() => burn.dispose());

    // MakeHauntable(inst): DefaultOnHauntFn, cooldown HAUNT_COOLDOWN_SMALL and haunt value HAUNT_TINY.
    const hauntable = addComponent(inst, 'hauntable', Hauntable, scheduler);
    hauntable.SetCooldown(CONFIG.hauntable.cooldown);
    hauntable.SetHauntValue(CONFIG.hauntable.hauntValue);

    inst.ListenForEvent('onbuilt', () => onbuilt(inst));
    inst.ListenForEvent('equip', (_inst, data) => onequipped(inst, data));
    inst.ListenForEvent('acting', (_inst, data) => onacting(inst, data));
    inst.ListenForEvent('ontalk', (_inst, data) => ontalk(inst, data));

    inst.OnSave = onsave;
    inst.OnLoad = onload;
    return inst;
  };
  return { fn };
}

/** The Prefab sewing_mannequin.lua returns for sewing_mannequin; the placer is the building placer above. */
export function sewingMannequinPrefabs(world: PrefabWorldContext): {
  readonly [SEWING_MANNEQUIN_ID]: PrefabEntityDefinition<SewingMannequinInstance>;
} {
  let mannequin: ReturnType<typeof MakeMannequin> | undefined;
  return {
    [SEWING_MANNEQUIN_ID]: {
      ...buildingPrefab(declaration, CONFIG.bank, undefined, (_position, sprites) =>
        (mannequin ??= MakeMannequin(world, sprites)).fn(),
      ),
      // MiniMapEntity:SetIcon("sewing_mannequin.png").
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}
