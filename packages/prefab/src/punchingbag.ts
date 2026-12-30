import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat } from '../../componets/src/combat';
import type { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { Inventory } from '../../componets/src/inventory';
import { PlanarEntity } from '../../componets/src/planarentity';
import { LootDropper } from '../../componets/src/lootdropper';
import { Trader } from '../../componets/src/trader';
import { Workable } from '../../componets/src/workable';
import { Debuffable } from '../../componets/src/debuffable';
import { animationFrameRates, animationLengths } from './animationTimings';
import { buildingPlacer, buildingPrefab, SaveBuilding, type BuildingDeclaration } from './building';
import { addComponent, removeComponent } from './components';
import { debuffSpawner } from './debuffs';
import definitions from './definitions.json' with { type: 'json' };
import { createInventoryEquipmentViews } from './equipmentVisual';
import {
  PUNCHINGBAG_CONFIG,
  type basefn as BaseFn,
  type defaultfn as DefaultFn,
  type do_digits as DoDigitsFn,
  type lunarfn as LunarFn,
  type shadowfn as ShadowFn,
  type do_hit_presentation as DoHitPresentationFn,
  type on_blocked as OnBlockedFn,
  type on_burnt as OnBurntFn,
  type on_finished_hammering as OnFinishedHammeringFn,
  type on_get_item as OnGetItemFn,
  type on_hammered as OnHammeredFn,
  type on_health_delta as OnHealthDeltaFn,
  type on_load as OnLoadFn,
  type on_save as OnSaveFn,
  type onbuilt as OnBuiltFn,
  type onequipped as OnEquippedFn,
  type onhit as OnHitFn,
  type should_accept_item as ShouldAcceptItemFn,
} from './generated/punchingbag.schema';
import { PrefabInstance, type PrefabComponents, type PrefabEntityDefinition } from './prefabInstance';
import type { HeldEntityRecord } from './saveRecord';
import type { SoundEmitter } from './soundEmitter';
import { DefaultBurntStructureFn, MakeHauntable, MakeSmallObstaclePhysics, WORLD_SCALE } from './standardcomponents';
import { BurnableBinding } from './treeFire';
import type { PrefabWorldContext } from './worldContext';
import { SpawnPrefab } from './SpawnPrefab';

export const PUNCHINGBAG_ID = 'punchingbag' as const;
export const PUNCHINGBAG_LUNAR_ID = 'punchingbag_lunar' as const;
export const PUNCHINGBAG_SHADOW_ID = 'punchingbag_shadow' as const;
export type PunchingBagId = typeof PUNCHINGBAG_ID | typeof PUNCHINGBAG_LUNAR_ID | typeof PUNCHINGBAG_SHADOW_ID;
export const PUNCHINGBAG_IDS = [PUNCHINGBAG_ID, PUNCHINGBAG_LUNAR_ID, PUNCHINGBAG_SHADOW_ID] as const;
const CONFIG = PUNCHINGBAG_CONFIG;
/** The clips of the punchingbag bank, from its anim.bin. */
const CLIPS = CONFIG.clips;
/** The logical AnimState clock: each clip's length and frame rate from anim/punchingbag.zip's anim.bin. */
const CLIP_LENGTHS = animationLengths('punchingbag.zip');
const CLIP_FRAME_RATES = animationFrameRates('punchingbag.zip');
/** Each prefab's art: the bank of anim/punchingbag.zip with its own build. */
const declarationOf = (prefab: PunchingBagId): BuildingDeclaration => ({
  ...definitions.animatedBuildings[prefab],
  idleAnimation: CONFIG.idleAnimation,
});
/** MakePlacer(prefab .. "_placer", "punchingbag", prefab, "placer"), Lua 307-313. */
export const PUNCHINGBAG_PLACERS = {
  [PUNCHINGBAG_ID]: buildingPlacer(declarationOf(PUNCHINGBAG_ID), CONFIG.bank),
  [PUNCHINGBAG_LUNAR_ID]: buildingPlacer(declarationOf(PUNCHINGBAG_LUNAR_ID), CONFIG.bank),
  [PUNCHINGBAG_SHADOW_ID]: buildingPlacer(declarationOf(PUNCHINGBAG_SHADOW_ID), CONFIG.bank),
};

/** Lua 32: local NUM_DIGITS, MAX_NUM = 4, 9999 */
const NUM_DIGITS = CONFIG.digits.count;
const MAX_NUM = CONFIG.digits.max;

/** punchingbag.lua basefn's inst. */
export class PunchingBagInstance extends PrefabInstance {
  declare readonly components: PrefabComponents & {
    combat?: Combat;
    health?: Health;
    inspectable: Inspectable;
    lootdropper: LootDropper;
    inventory: Inventory;
    trader?: Trader<ItemEntity, PrefabInstance, PunchingBagInstance>;
    workable: Workable<PunchingBagInstance>;
    hauntable: Hauntable;
    planarentity?: PlanarEntity;
  };
  declare SoundEmitter: SoundEmitter;
  scrapbook_hidehealth?: boolean;
  /** The bag as an equipped inst's onequip sees it: a slot of its AnimState for the item's art. */
  OpenEquipmentView?: import('@dontstarve-web/signals').EquipmentOwner['OpenEquipmentView'];

  /** The entity's GUID, which its inventory's slot addresses name. */
  // conventions-allow instance-method: the inventory's host reads the inst's identity, not a Lua callback.
  get id(): string {
    return String(this.entityId);
  }
}

/** Lua 33-45. The scale sound (Lua 43) is not ported: sound.ts does not map farming/common/farm/veggie_scale. */
export const do_digits: DoDigitsFn = (inst, _number, initspawn) => {
  // Lua 34
  let number = Math.min(MAX_NUM, _number ?? 0);
  // Lua 36-40
  for (let digit_index = NUM_DIGITS; digit_index >= 1; digit_index--) {
    const digit = number % 10;
    number = Math.floor(number / 10);
    inst.AnimState.OverrideSymbol(
      CONFIG.digits.symbols[digit_index - 1],
      CONFIG.digits.build,
      CONFIG.digits.sourceSymbol.replace('%d', String(digit)),
    );
  }
  // Lua 42
  if (!initspawn && !inst.components.burnable?.IsBurning()) {
    // Not ported (Lua 43): sound.ts does not map this event.
    //   inst.SoundEmitter:PlaySound("farming/common/farm/veggie_scale/place")
  }
};

/** Lua 48-52. */
export const on_health_delta: OnHealthDeltaFn = (inst, data) => {
  // Lua 49
  if (data.amount <= 0) {
    // Lua 50
    do_digits(inst, Math.floor(Math.abs(data.amount)), undefined);
  }
};

/** Lua 54-56. */
export const on_blocked: OnBlockedFn = inst => {
  // Lua 55
  do_digits(inst, 0, undefined);
};

/** Lua 58-66. */
export const do_hit_presentation: DoHitPresentationFn = inst => {
  // Lua 59
  if (!inst.hasTag('burnt')) {
    // Lua 60
    if (!(inst.AnimState.IsCurrentAnimation(CLIPS.hit.name) && inst.AnimState.GetCurrentAnimationFrame() < 4)) {
      // Lua 61
      inst.AnimState.PlayAnimation(CLIPS.hit.name);
      // Lua 62
      inst.AnimState.PushAnimation(CLIPS.idle.name, false);
    }
    // Not ported (Lua 64): sound.ts does not map stageplay_set.
    //   inst.SoundEmitter:PlaySound("stageplay_set/mannequin/hit")
  }
};

/** Lua 68-70. */
export const onhit: OnHitFn = inst => {
  // Lua 69
  do_hit_presentation(inst);
};

/** Lua 72-77: EQUIPSLOTS.HEAD / BODY, as the project's equippable names them. */
export const should_accept_item: ShouldAcceptItemFn = (_inst, item) => {
  const equipslot = item.components.equippable?.equipslot;
  return equipslot !== undefined && CONFIG.trader.acceptSlots.some(slot => slot === equipslot)
    ? { ok: true }
    : { ok: false, reason: 'GENERIC' };
};

/** Lua 79-87. */
export const on_get_item: OnGetItemFn = (inst, _giver, item) => {
  // Lua 80
  const equipslot = item.components.equippable!.equipslot;
  // Lua 81
  const current = inst.components.inventory.GetEquippedItem(equipslot);
  // Lua 82
  if (current) {
    // Lua 83
    inst.components.inventory.DropItem(current, true, true);
  }
  // Lua 86
  inst.components.inventory.Equip(item);
};

/** Lua 90-99. */
export const on_finished_hammering: OnFinishedHammeringFn = inst => {
  // Lua 91
  const position = inst.getPosition();
  // Lua 92
  inst.components.lootdropper.DropLoot(position);
  // Lua 94-96: SpawnPrefab("collapse_big") at the position, SetMaterial("wood").
  SpawnPrefab('collapse_big', position)?.SetMaterial(CONFIG.collapseFx.material);
  // Lua 98
  inst.remove();
};

/** Lua 101-105. */
export const on_hammered: OnHammeredFn = inst => {
  // Lua 102
  do_hit_presentation(inst);
  // Lua 104
  inst.components.inventory.DropEverything(true);
};

/** Lua 108-112. */
export const onbuilt: OnBuiltFn = inst => {
  // Lua 109
  inst.AnimState.PlayAnimation(CLIPS.place.name);
  // Not ported (Lua 110): sound.ts does not map stageplay_set.
  //   inst.SoundEmitter:PlaySound("stageplay_set/mannequin/place")
  // Lua 111
  inst.AnimState.PushAnimation(CLIPS.idle.name, false);
};

/** Lua 114-118. */
export const onequipped: OnEquippedFn = inst => {
  // Lua 115
  if (!inst.components.inventory.isloading) {
    // Not ported (Lua 116): sound.ts does not map stageplay_set.
    //   inst.SoundEmitter:PlaySound("stageplay_set/mannequin/swap")
  }
};

/** Lua 121-142. */
export const on_burnt: OnBurntFn = inst => {
  // Lua 122
  if (inst.components.trader) {
    // Lua 123
    removeComponent(inst, 'trader');
  }
  // Not ported (Lua 125-127): no bag adds activatable.
  //   if inst.components.activatable then
  //     inst:RemoveComponent("activatable")
  //   end
  // Lua 128
  if (inst.components.inventory) {
    // Lua 129
    inst.components.inventory.DropEverything();
  }
  // Lua 131
  if (inst.components.combat !== undefined) {
    // Lua 132
    removeComponent(inst, 'combat');
  }
  // Lua 134
  if (inst.components.health !== undefined) {
    // Lua 135
    removeComponent(inst, 'health');
  }
  // Lua 137
  inst.RemoveEventCallback('attacked', onhit);
  // Lua 138
  inst.RemoveEventCallback('onbuilt', onbuilt);
  // Lua 139
  inst.RemoveEventCallback('healthdelta', on_health_delta);
  // Lua 140
  inst.RemoveEventCallback('equip', onequipped);
  // Lua 141
  DefaultBurntStructureFn(inst);
};

/** Lua 144-149: data.burnt is this project's building.burnt; every building record carries `building`. */
export const on_save: OnSaveFn = (inst, data) => {
  SaveBuilding(inst, data);
  // Lua 145-146
  if (inst.components.burnable?.IsBurning() || inst.hasTag('burnt')) {
    // Lua 147
    data.building!.burnt = true;
  }
};

/** Lua 151-157. */
export const on_load: OnLoadFn = (inst, data) => {
  // Lua 152
  if (data) {
    // Lua 153
    if (data.building?.burnt) {
      // Lua 154
      inst.components.burnable!.onburnt?.(inst);
    }
  }
};

/** `sprites` is the manager's shared resource cache: the worn items' builds load into its archives. */
function MakePunchingBag(world: PrefabWorldContext, sprites: SpriteResources): Record<PunchingBagId, DefaultFn> {
  /** Lua 160-266. */
  const basefn: BaseFn = (build, tags) => {
    const { fire } = world;
    if (!fire) {
      throw new Error("A punchingbag needs the world's fire effects");
    }
    const burnEnvironment: { fire: NonNullable<PrefabWorldContext['fire']> } = {
      fire,
    };
    // Lua 161
    build = build ?? CONFIG.build;
    // Lua 163-170, 183-185: the transform, AnimState (SetBank / SetBuild come from the definition's assets) and
    // PlayAnimation("idle"), not looping.
    const inst = new PunchingBagInstance(
      // Each prefab is named after its build.
      build,
      new SpriteState({ name: CONFIG.idleAnimation, held: true, billboard: true }),
    );
    inst.BindWorld(world);
    const playback = new AnimPlayback(CLIP_LENGTHS, () => {}, CLIP_FRAME_RATES);
    inst.AnimState.BindPlayback(playback);
    inst.onRemove(() => playback.dispose());
    inst.AnimState.PlayAnimation(CONFIG.idleAnimation);
    inst.AddSoundEmitter();
    // Lua 169, 179
    inst.AddDynamicShadow().SetSize(1.3, 0.6);
    // inst.AnimState: the bag's own declaration (the digits), beneath the slots its equipped items declare.
    inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
    // Lua 172
    inst.deploySmartRadius = CONFIG.deployRadius * WORLD_SCALE;
    // Lua 173: MakeSmallObstaclePhysics(inst, .25) is the prefab's `physics`; it adds the blocker tag.
    // Lua 175-177, with standardcomponents' blocker.
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }
    // Lua 181: MiniMapEntity:SetIcon is the definition's minimapIcon.
    // Lua 187
    do_digits(inst, 0, true);
    // Lua 189-193
    if (tags) {
      for (const tag of tags) {
        inst.addTag(tag);
      }
    }

    // Lua 200
    inst.scrapbook_hidehealth = CONFIG.scrapbookHidehealth;

    // Lua 203-204
    addComponent(inst, 'combat', Combat).hiteffectsymbol = CONFIG.combat.hiteffectsymbol;
    // Lua 207
    addComponent(inst, 'debuffable', Debuffable<PrefabInstance, HeldEntityRecord, PrefabInstance>, debuffSpawner(inst));
    // Not ported (Lua 210-211): AddComponent("colouradder") / ("bloomer"); the tint and bloom stacks are not ported.

    // Lua 214-217
    const health = addComponent(inst, 'health', Health, undefined);
    health.SetMaxHealth(CONFIG.health.max);
    health.SetMinHealth(CONFIG.health.min);
    health.StartRegen(CONFIG.health.regen.amount, CONFIG.health.regen.period);

    // Lua 220
    addComponent(inst, 'inspectable', Inspectable);
    // Lua 223
    addComponent(inst, 'lootdropper', LootDropper);
    // Lua 226-227
    addComponent(inst, 'inventory', Inventory, CONFIG.inventory.maxslots);
    // The equipped items' art goes on the bag's AnimState, as on a player's.
    inst.OpenEquipmentView = createInventoryEquipmentViews(inst, sprites);

    // Lua 230-234
    const trader = addComponent(inst, 'trader', Trader<ItemEntity, PrefabInstance, PunchingBagInstance>);
    trader.SetAbleToAcceptTest(should_accept_item);
    trader.SetOnAccept(on_get_item);
    trader.deleteitemonaccept = CONFIG.trader.deleteitemonaccept;
    trader.acceptsNonTradable = CONFIG.trader.acceptnontradable;

    // Lua 237-241
    const workable = addComponent(inst, 'workable', Workable<PunchingBagInstance>);
    workable.SetWorkAction(CONFIG.workable.action);
    workable.SetWorkLeft(CONFIG.workable.workLeft);
    workable.SetOnFinishCallback(on_finished_hammering);
    workable.SetOnWorkCallback(on_hammered);

    // Lua 244: MakeHauntable(inst)
    MakeHauntable(inst);
    // Lua 245-247: MakeMediumBurnable(inst, nil, nil, true), SetOnBurntFn(on_burnt) and MakeMediumPropagator. The
    // structure's DefaultBurnFn / DefaultExtinguishFn change nothing; RemoveComponent("burnable") is the binding's.
    const burn = new BurnableBinding(
      inst,
      {
        burnTime: CONFIG.burnfx.burnTime,
        fxLevel: CONFIG.burnfx.level,
        propagator: CONFIG.propagator,
        onBurnt: () => {
          on_burnt(inst);
          burn.dispose();
        },
      },
      burnEnvironment,
    );
    inst.onRemove(() => burn.dispose());

    // Lua 250-254
    inst.ListenForEvent('attacked', onhit);
    inst.ListenForEvent('onbuilt', onbuilt);
    inst.ListenForEvent('healthdelta', on_health_delta);
    inst.ListenForEvent('blocked', on_blocked);
    inst.ListenForEvent('equip', onequipped);

    // Lua 257-258
    inst.OnSave = on_save;
    inst.OnLoad = on_load;

    // Not ported (Lua 261-263): the server game mode is survival; lavaarena's damage tracking is not ported.
    //   if TheNet:GetServerGameMode() == "lavaarena" then
    //     TheWorld:PushEvent("ms_register_for_damage_tracking", { inst = inst })
    //   end
    // Lua 265
    return inst;
  };
  /** Lua 269-271. */
  const defaultfn: DefaultFn = () => basefn(undefined, undefined);
  /** Lua 275 */
  const LUNAR_BAG_TAGS = ['lunar_aligned'];
  /** Lua 276-288. */
  const lunarfn: LunarFn = () => {
    // Lua 277
    const inst = basefn(PUNCHINGBAG_LUNAR_ID, LUNAR_BAG_TAGS);
    // Lua 283
    addComponent(inst, 'planarentity', PlanarEntity);
    // Lua 285
    inst.components.inspectable.SetNameOverride(PUNCHINGBAG_ID);
    // Lua 287
    return inst;
  };
  /** Lua 291 */
  const SHADOW_BAG_TAGS = ['shadow_aligned'];
  /** Lua 292-304. */
  const shadowfn: ShadowFn = () => {
    // Lua 293
    const inst = basefn(PUNCHINGBAG_SHADOW_ID, SHADOW_BAG_TAGS);
    // Lua 299
    addComponent(inst, 'planarentity', PlanarEntity);
    // Lua 301
    inst.components.inspectable.SetNameOverride(PUNCHINGBAG_ID);
    // Lua 303
    return inst;
  };
  return { [PUNCHINGBAG_ID]: defaultfn, [PUNCHINGBAG_LUNAR_ID]: lunarfn, [PUNCHINGBAG_SHADOW_ID]: shadowfn };
}

/** The Prefabs punchingbag.lua returns; their placers are the building placers above. */
export function punchingBagPrefabs(
  world: PrefabWorldContext,
): Record<PunchingBagId, PrefabEntityDefinition<PunchingBagInstance>> {
  let bags: ReturnType<typeof MakePunchingBag> | undefined;
  const definition = (prefab: PunchingBagId): PrefabEntityDefinition<PunchingBagInstance> => ({
    ...buildingPrefab(declarationOf(prefab), CONFIG.bank, undefined, (_position, sprites) =>
      (bags ??= MakePunchingBag(world, sprites))[prefab](),
    ),
    // MakeSmallObstaclePhysics(inst, .25).
    physics: { make: MakeSmallObstaclePhysics, radius: CONFIG.physics.radius },
    // Lua 181: MiniMapEntity:SetIcon(build .. ".png").
    minimapIcon: `${prefab}.png`,
  });
  return {
    [PUNCHINGBAG_ID]: definition(PUNCHINGBAG_ID),
    [PUNCHINGBAG_LUNAR_ID]: definition(PUNCHINGBAG_LUNAR_ID),
    [PUNCHINGBAG_SHADOW_ID]: definition(PUNCHINGBAG_SHADOW_ID),
  };
}
