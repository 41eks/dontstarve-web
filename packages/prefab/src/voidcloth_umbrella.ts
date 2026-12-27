import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import {
  createRenderEffect,
  getBoundWatchWorldContent,
  untrack,
  WorldContentKey,
  type EquipmentOwner,
} from '@dontstarve-web/signals';
import { ColourAdderSync } from '../../componets/src/colouraddersync';
import type { FloaterSwapData } from '../../componets/src/floater';
import { HighlightChild } from '../../componets/src/highlightchild';
import { Insulator } from '../../componets/src/insulator';
import { Machine } from '../../componets/src/machine';
import { RainDome } from '../../componets/src/raindome';
import { SanityAura } from '../../componets/src/sanityaura';
import { ShadowLevel } from '../../componets/src/shadowlevel';
import { UpdateLooper } from '../../componets/src/updatelooper';
import { WaterProofer } from '../../componets/src/waterproofer';
import { backgroundMeshOrder } from './animSortOrder';
import { addComponent, removeComponent } from './components';
import type { DynamicShadow } from './dynamicShadow';
import type { EquipmentArtOwner, EquipmentVisualFactory, HeldEquipFunctions } from './equipmentVisual';
import { VOIDCLOTH_UMBRELLA_CONFIG as CONFIG } from './generated/voidcloth_umbrella.schema';
import type * as Lua from './generated/voidcloth_umbrella.schema';
import {
  bindItemWorld,
  GROUND_ITEM_DEFINITIONS,
  recordedFloatEffects,
  recordedFloatingArt,
  type ItemPrefabDefinition,
} from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import type { HandEquipmentContext } from './handEquipment';
import { AddHandEquippable } from './handEquippable';
import {
  createArchiveEntity,
  POPULATING,
  PrefabInstance,
  type EntityTask,
  type PrefabEntityDefinition,
} from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import { MakeForgeRepairable, MakeHauntableLaunch } from './standardcomponents';

/** prefabs/voidcloth_umbrella.lua: the umbrella, its rain dome, and the voidcloth_umbrella_fx its holder shows. */
export const VOIDCLOTH_UMBRELLA_ID = CONFIG.prefab;
/** The entities CreateWaveFX and CreateDomeFX make, which have no prefab name in Lua; c_spawn does not list them. */
export const VOIDCLOTH_UMBRELLA_WAVE_FX_ID = 'voidcloth_umbrella_wave_fx';
export const VOIDCLOTH_UMBRELLA_DOME_FX_ID = 'voidcloth_umbrella_dome_fx';

/** UmbrellaFn's inst: the fields its callbacks keep on it. */
export class VoidclothUmbrellaEntity extends ItemEntity {
  declare SoundEmitter: SoundEmitter;
  declare DynamicShadow: DynamicShadow;
  _fx?: VoidclothUmbrellaFxInstance;
  shadowtask?: EntityTask;
  /** net_bool "voidcloth_umbrella.isbroken"; nothing replicates it here. */
  isbroken = false;
  OnIsAcidRaining!: (isacidraining: boolean) => void;
  /** StopWatchingWorldState("isacidraining", inst.OnIsAcidRaining). */
  _stopwatchingacidrain?: () => void;
}
registerItemEntityClass(CONFIG.prefab, (...item) => new VoidclothUmbrellaEntity(...item));

function umbrellaEntity(entity: ItemEntity): VoidclothUmbrellaEntity {
  if (!(entity instanceof VoidclothUmbrellaEntity)) {
    throw new Error(`${entity.prefab} is not a voidcloth_umbrella entity`);
  }
  return entity;
}

/** FollowSymbolFxFn's inst, and the second entity FxOnEntityReplicated adds for the frames in front. */
export class VoidclothUmbrellaFxInstance extends PrefabInstance {
  fx?: PrefabInstance;
}

/** Lua 11-17. */
export const OnIsAcidRaining: Lua.OnIsAcidRaining = (inst, isacidraining) => {
  // Lua 12
  if (isacidraining) {
    // Lua 13
    inst.components.fueled!.rate_modifiers.SetModifier(inst, CONFIG.fueled.acidRainRate, 'acidrain');
  } else {
    // Lua 15
    inst.components.fueled!.rate_modifiers.RemoveModifier(inst, 'acidrain');
  }
};

/** WatchWorldState("isacidraining", inst.OnIsAcidRaining), then OnIsAcidRaining(TheWorld.state.isacidraining). */
function WatchAcidRain(inst: VoidclothUmbrellaEntity): void {
  StopWatchingAcidRain(inst);
  const watch = getBoundWatchWorldContent();
  if (!watch) {
    return;
  }
  const stops: (() => void)[] = [];
  inst._stopwatchingacidrain = () => stops.splice(0).forEach(stop => stop());
  const isacidraining = watch(WorldContentKey.IsAcidRaining, stop => stops.push(stop));
  stops.push(
    createRenderEffect(() => {
      const raining = isacidraining.get();
      untrack(() => inst.OnIsAcidRaining(raining));
    }),
  );
}

function StopWatchingAcidRain(inst: VoidclothUmbrellaEntity): void {
  inst._stopwatchingacidrain?.();
  inst._stopwatchingacidrain = undefined;
}

/** The owner's art of OnEquip (Lua 20-28) and OnUnequip (Lua 44-49). The item has no skins, so Lua 21-23 and 45-47 never run. */
export const voidclothUmbrellaVisual: EquipmentVisualFactory = () => {
  let wearer: EquipmentArtOwner | undefined;
  return {
    onequip(owner) {
      wearer = owner;
      // Lua 25
      owner.AnimState.OverrideSymbol(CONFIG.equip.symbol, CONFIG.build, CONFIG.equip.sourceSymbol);
      // Lua 27
      owner.AnimState.Show('ARM_carry');
      // Lua 28
      owner.AnimState.Hide('ARM_normal');
    },
    onunequip() {
      // Lua 48
      wearer?.AnimState.Hide('ARM_carry');
      // Lua 49
      wearer?.AnimState.Show('ARM_normal');
      wearer = undefined;
    },
  };
};

/** Lua 30-40, after voidclothUmbrellaVisual's art. */
function OnEquip(
  inst: VoidclothUmbrellaEntity,
  owner: EquipmentOwner | undefined,
  { lightParent, sprites }: HandEquipmentContext,
): void {
  // Lua 30
  owner?.DynamicShadow?.SetSize(...CONFIG.shadow.equipped);

  // Lua 32-34
  if (inst._fx !== undefined) {
    inst._fx.remove();
    inst._fx = undefined;
  }
  // An owner that draws no equipment has no entity to attach to.
  if (lightParent && sprites) {
    // Lua 35
    inst._fx = FollowSymbolFxFn(lightParent, sprites);
    // Lua 36
    FxAttachToOwner(inst._fx, lightParent, sprites);
  }

  // Lua 38
  inst.components.fueled!.StartConsuming();
  // Lua 39-40
  WatchAcidRain(inst);
}

/** Lua 51-60, before voidclothUmbrellaVisual's art. */
function OnUnequip(inst: VoidclothUmbrellaEntity, owner: EquipmentOwner | undefined): void {
  // Lua 51
  owner?.DynamicShadow?.SetSize(...CONFIG.shadow.unequipped);

  // Lua 53-56
  if (inst._fx !== undefined) {
    inst._fx.remove();
    inst._fx = undefined;
  }

  // Lua 58
  inst.components.fueled!.StopConsuming();
  // Lua 59
  StopWatchingAcidRain(inst);
  // Lua 60
  inst.OnIsAcidRaining(false);
}

// Not ported (Lua 63-69): OnEquipToModel. No equippable here equips to a model (equippable.lua SetOnEquipToModel).
// const OnEquipToModel: Lua.OnEquipToModel = (inst, owner, from_ground) => {
//   // Lua 64: inst.components.fueled
//   //   Lua 65: inst.components.fueled:StopConsuming()
//   // Lua 67: inst:StopWatchingWorldState("isacidraining", inst.OnIsAcidRaining)
//   // Lua 68: inst:OnIsAcidRaining(false)
// };

/** The equippable's SetOnEquip / SetOnUnequip for one equip. */
export function createVoidclothUmbrellaLifecycle(
  entity: ItemEntity,
  context: HandEquipmentContext,
): HeldEquipFunctions {
  const inst = umbrellaEntity(entity);
  let owner: EquipmentOwner | undefined;
  return {
    onequip(equipper) {
      owner = equipper;
      OnEquip(inst, owner, context);
    },
    onunequip() {
      OnUnequip(inst, owner);
      owner = undefined;
    },
    flush: () => inst.components.fueled?.Settle(),
  };
}

/** Lua 71-79. */
export const SetupEquippable: Lua.SetupEquippable = inst => {
  // Lua 72, 75-76
  const equippable = AddHandEquippable(inst);
  // Lua 73
  equippable.dapperness = CONFIG.equippable.dapperness;
  // Lua 74
  equippable.is_magic_dapperness = CONFIG.equippable.is_magic_dapperness;
  // Not ported (Lua 77): SetOnEquipToModel(OnEquipToModel).
};

/** Lua 81-82, 95-96: the floater settings and the bank swap, whole or broken. */
const floatSwap = (isbroken: boolean) => {
  const { size, verticalOffset, scale, bankSwap } = isbroken ? CONFIG.broken.floater : CONFIG.floater;
  const { floating } = recordedFloatingArt({ floating: CONFIG.floating, skins: {} });
  const swap: FloaterSwapData = {
    sym_build: bankSwap.build,
    sym_name: bankSwap.symbol,
    bank: bankSwap.bank,
    ...('anim' in bankSwap ? { anim: bankSwap.anim } : {}),
    floating,
  };
  return { size, verticalOffset, scale, floatIndex: bankSwap.floatIndex, swap };
};

/** Lua 83-93. */
export const OnIsBrokenDirty: Lua.OnIsBrokenDirty = entity => {
  const inst = umbrellaEntity(entity);
  const { floater } = inst.components;
  if (floater) {
    const { size, verticalOffset, scale } = floatSwap(inst.isbroken);
    // Lua 85 and 89
    floater.SetSize(size);
    // Lua 86 and 90
    floater.SetVerticalOffset(verticalOffset);
    // Lua 87 and 91
    floater.SetScale(scale);
  }
};

/** Lua 98-106. */
export const SetIsBroken: Lua.SetIsBroken = (entity, isbroken) => {
  const inst = umbrellaEntity(entity);
  const { floatIndex, swap } = floatSwap(isbroken);
  // Lua 100 and 102
  inst.components.floater?.SetBankSwapOnFloat(true, floatIndex, swap);
  // Lua 104
  inst.isbroken = isbroken;
  // Lua 105
  OnIsBrokenDirty(inst);
};

/** What OnPerish reaches on the owner's inventory. */
interface PerishInventory {
  Unequip(slot: string): ItemEntity | null;
  GiveItem(item: ItemEntity): boolean;
}

/** Lua 108-142. */
export const OnPerish: Lua.OnPerish = inst => {
  const machine = inst.components.machine!;
  // Lua 109
  if (machine.IsOn()) {
    // Lua 110
    machine.TurnOff();
  }

  // Lua 113
  const equippable = inst.components.equippable;
  // Lua 114
  if (equippable !== undefined) {
    // Lua 115
    inst.AnimState.PlayAnimation(CONFIG.clips.broken.name);

    // Lua 117
    if (equippable.IsEquipped()) {
      // Lua 118
      const owner = inst.components.inventoryitem.owner;
      // Lua 119
      if (owner) {
        // Lua 120-124
        const data = { prefab: inst.prefab, equipslot: equippable.equipslot };
        const inventory = (owner.components as { readonly inventory?: PerishInventory } | undefined)?.inventory;
        // Lua 125
        if (inventory !== undefined) {
          // Lua 126
          const item = inventory.Unequip(equippable.equipslot);
          // Lua 127
          if (item) {
            // Lua 128: the position only aims the pickup animation.
            inventory.GiveItem(item);
          }
        }
        // Lua 131
        removeComponent(inst, 'equippable');
        // Lua 132
        SetIsBroken(inst, true);
        // Lua 133
        owner.PushEvent(CONFIG.broken.event, data);
        // Lua 134
        return;
      }
    }
    // Lua 137
    removeComponent(inst, 'equippable');
    // Lua 138
    SetIsBroken(inst, true);
    // Lua 139
    inst.addTag(CONFIG.broken.tag);
    // Lua 140
    inst.components.inspectable?.SetNameOverride(CONFIG.broken.nameoverride);
  }
};

/** Lua 144-152. */
export const OnRepaired: Lua.OnRepaired = inst => {
  // Lua 145
  if (inst.components.equippable === undefined) {
    // Lua 146
    SetupEquippable(inst);
    // Lua 147
    inst.AnimState.PlayAnimation(CONFIG.clips.idle.name);
    // Lua 148
    SetIsBroken(inst, false);
    // Lua 149
    inst.removeTag(CONFIG.broken.tag);
    // Lua 150
    inst.components.inspectable?.SetNameOverride(undefined);
  }
};

/** CreateWaveFX's and CreateDomeFX's inst. */
class WaveFxInstance extends PrefabInstance {
  t = 0;
  scalemult?: number;
}

/** Lua 154 */
const WAVE_FX_LEN = 0.5;
/** Lua 155-167. */
export function WaveFxOnUpdate(inst: WaveFxInstance, dt: number): void {
  // Lua 156
  inst.t = inst.t + dt;

  // Lua 158
  if (inst.t < WAVE_FX_LEN) {
    // Lua 159
    let k = 1 - inst.t / WAVE_FX_LEN;
    // Lua 160
    k = k * k;
    // Lua 161
    inst.AnimState.SetMultColour(1, 1, 1, k);
    // Lua 162
    k = (2 - 1.7 * k) * (inst.scalemult ?? 1);
    // Lua 163
    inst.AnimState.SetScale(k, k);
  } else {
    // Lua 165
    inst.remove();
  }
}

/** Lua 169-194. Its SetBank / SetBuild (Lua 180-181) and SetCanSleep(false) (Lua 174) are its definition's. */
export const CreateWaveFX: Lua.CreateWaveFX = () => {
  const clip = CONFIG.clips.barrier_rim.name;
  // Lua 170, 177-178
  const inst = new WaveFxInstance(VOIDCLOTH_UMBRELLA_WAVE_FX_ID, new SpriteState({ name: clip }));

  // Lua 172
  inst.addTag('FX');
  // Lua 175
  inst.persists = false;

  // Lua 182
  inst.AnimState.PlayAnimation(clip);
  // Lua 183
  inst.sprite.setGround(0);
  // Lua 184-185: LAYER_BACKGROUND, SetSortOrder(3)
  inst.sprite.setMeshOrder(backgroundMeshOrder(3));

  // Lua 187-188
  addComponent(inst, 'updatelooper', UpdateLooper).AddOnUpdateFn(WaveFxOnUpdate);
  // Lua 189
  inst.t = 0;
  // Lua 190
  inst.scalemult = 0.75;
  // Lua 191
  WaveFxOnUpdate(inst, 0);

  // Lua 193
  return inst;
};

/** Lua 196-219. Its SetBank / SetBuild (Lua 208-209) and SetCanSleep(false) (Lua 201) are its definition's. */
export const CreateDomeFX: Lua.CreateDomeFX = () => {
  const clip = CONFIG.clips.barrier_dome.name;
  // Lua 197, 204-205
  const inst = new WaveFxInstance(VOIDCLOTH_UMBRELLA_DOME_FX_ID, new SpriteState({ name: clip, billboard: true }));

  // Lua 199
  inst.addTag('FX');
  // Lua 202
  inst.persists = false;
  // Lua 206
  inst.AddSoundEmitter();

  // Lua 210
  inst.AnimState.PlayAnimation(clip);
  // Lua 211: SetFinalOffset(7)
  inst.sprite.setDepthOffset(true);

  // Lua 213-214
  addComponent(inst, 'updatelooper', UpdateLooper).AddOnUpdateFn(WaveFxOnUpdate);
  // Lua 215
  inst.t = 0;
  // Lua 216
  WaveFxOnUpdate(inst, 0);

  // Lua 218
  return inst;
};

/** The two local FX as the scene spawns them. */
export function voidclothUmbrellaFxPrefabs(): Record<
  typeof VOIDCLOTH_UMBRELLA_WAVE_FX_ID | typeof VOIDCLOTH_UMBRELLA_DOME_FX_ID,
  PrefabEntityDefinition<PrefabInstance>
> {
  const shared = {
    assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
    targetable: false,
    alwaysActive: true,
    loadsWithDependents: true,
  } as const;
  return {
    [VOIDCLOTH_UMBRELLA_WAVE_FX_ID]: { fn: () => CreateWaveFX(), ...shared },
    [VOIDCLOTH_UMBRELLA_DOME_FX_ID]: { fn: () => CreateDomeFX(), ...shared },
  };
}

/** Lua 221-227. */
export const CLIENT_TriggerFX: Lua.CLIENT_TriggerFX = inst => {
  // Lua 222
  const position = inst.getPosition();
  const spawn = inst.worldServices?.spawnPrefab;
  // Lua 223
  spawn?.(VOIDCLOTH_UMBRELLA_WAVE_FX_ID, position);
  // Lua 224-225
  const fx = spawn?.(VOIDCLOTH_UMBRELLA_DOME_FX_ID, position);
  // Lua 226
  fx?.SoundEmitter!.PlaySound(CONFIG.dome.sounds.activate);
};

/** Lua 229-234. */
export const SERVER_TriggerFX: Lua.SERVER_TriggerFX = inst => {
  // Lua 230: triggerfx:push() tells remote clients.
  // Lua 231-233: this is never a dedicated server.
  CLIENT_TriggerFX(inst);
};

/** Lua 236-238. */
export const SetShadow: Lua.SetShadow = (inst, enable) => {
  // Lua 237
  umbrellaEntity(inst).DynamicShadow.Enable(enable);
};

/** Lua 240-271. */
export const turnon: Lua.turnon = entity => {
  const inst = umbrellaEntity(entity);
  const fueled = inst.components.fueled!;
  // Lua 241
  if (!fueled.IsEmpty()) {
    // Lua 242
    inst.components.inventoryitem.canbepickedup = false;
    // Lua 243
    fueled.rate = CONFIG.dome.rate;
    // Lua 244
    fueled.StartConsuming();
    // Lua 245
    inst.components.raindome!.Enable();

    // Lua 247
    if (inst.components.sanityaura === undefined) {
      // Lua 248
      const sanityaura = addComponent(inst, 'sanityaura', SanityAura);
      // Lua 249
      sanityaura.aura = CONFIG.dome.sanityaura.aura;
      // Lua 250: sanityaura.ts keeps max_distsq in DST units.
      sanityaura.max_distsq = CONFIG.dome.sanityaura.max_distsq;
    }

    // Lua 253-256
    inst.shadowtask?.Cancel();
    inst.shadowtask = undefined;

    // Lua 258
    if (inst.IsAsleep() || POPULATING) {
      // Lua 259
      inst.DynamicShadow.Enable(true);
      // Lua 260
      inst.AnimState.PlayAnimation(CONFIG.clips.barrier_loop.name, true);
    } else {
      // Lua 262
      inst.DynamicShadow.Enable(false);
      // Lua 263
      inst.shadowtask = inst.DoTaskInTime(CONFIG.dome.shadowDelay.on, () => SetShadow(inst, true));
      // Lua 264
      inst.AnimState.PlayAnimation(CONFIG.clips.barrier_pre.name);
      // Lua 265: the source leaves `loop` out; the dome keeps this clip until it closes, as Lua 260 loops it.
      inst.AnimState.PushAnimation(CONFIG.clips.barrier_loop.name, true);
      // Lua 266
      SERVER_TriggerFX(inst);
    }

    // Lua 269
    inst.SoundEmitter.PlaySound(CONFIG.dome.sounds.loop, 'loop');
  }
};

/** Lua 273-310. */
export const turnoff: Lua.turnoff = entity => {
  const inst = umbrellaEntity(entity);
  const fueled = inst.components.fueled!;
  // Lua 274
  inst.components.inventoryitem.canbepickedup = true;
  // Lua 275
  fueled.StopConsuming();
  // Lua 276
  fueled.rate = 1;
  // Lua 277
  inst.components.raindome!.Disable();

  // Lua 279
  if (inst.components.sanityaura !== undefined) {
    // Lua 280
    removeComponent(inst, 'sanityaura');
  }

  // Lua 283-286
  inst.shadowtask?.Cancel();
  inst.shadowtask = undefined;

  // Lua 288
  let shouldsfx = false;
  // Lua 289
  if (fueled.IsEmpty()) {
    // Lua 290
    inst.DynamicShadow.Enable(false);
    // Lua 291
    inst.AnimState.PlayAnimation(CONFIG.clips.broken.name);
    // Lua 292
    shouldsfx = true;
  } else if (
    // Lua 293: machine:OnLoad turns a saved umbrella off while the world populates, when every entity is asleep in the
    // engine; here its tile decides that only after the load.
    inst.components.inventoryitem.IsHeld() ||
    inst.IsAsleep() ||
    POPULATING
  ) {
    // Lua 294
    inst.DynamicShadow.Enable(false);
    // Lua 295
    inst.AnimState.PlayAnimation(CONFIG.clips.idle.name);
  } else {
    // Lua 297
    inst.DynamicShadow.Enable(true);
    // Lua 298
    inst.shadowtask = inst.DoTaskInTime(CONFIG.dome.shadowDelay.off, () => SetShadow(inst, false));
    // Lua 299
    inst.AnimState.PlayAnimation(CONFIG.clips.barrier_pst.name);
    // Lua 300
    inst.AnimState.PushAnimation(CONFIG.clips.idle.name, false);
    // Lua 301
    shouldsfx = true;
  }

  // Lua 304
  if (inst.SoundEmitter.PlayingSound('loop')) {
    // Lua 305
    inst.SoundEmitter.KillSound('loop');
    // Lua 306
    if (shouldsfx) {
      // Lua 307
      inst.SoundEmitter.PlaySound(CONFIG.dome.sounds.close);
    }
  }
};

/** Lua 312-320. */
export const topocket: Lua.topocket = inst => {
  const machine = inst.components.machine!;
  // Lua 313
  if (machine.IsOn()) {
    // Lua 314
    machine.TurnOff();
  }
  // Lua 316
  const anim = inst.components.fueled!.IsEmpty() ? CONFIG.clips.broken.name : CONFIG.clips.idle.name;
  // Lua 317
  if (!inst.AnimState.IsCurrentAnimation(anim)) {
    // Lua 318
    inst.AnimState.PlayAnimation(anim);
  }
};

/** Lua 322-327. */
export const OnExitLimbo: Lua.OnExitLimbo = inst => {
  // Lua 323: unfortunately returning to scene always re-enables shadow
  // Lua 324
  if (!inst.components.machine!.IsOn()) {
    // Lua 325
    umbrellaEntity(inst).DynamicShadow.Enable(false);
  }
};

/** Lua 329-333. */
export const OnLoad: Lua.OnLoad = inst => {
  // Lua 330
  if (inst.components.fueled!.IsEmpty()) {
    // Lua 331
    OnPerish(inst);
  }
};

/**
 * UmbrellaFn after its art and floater. It runs once per inst, for one the inventory configures as well as for one of
 * the scene.
 */
export function configureVoidclothUmbrellaEntity(entity: ItemEntity): void {
  const inst = umbrellaEntity(entity);
  if (inst.components.machine) {
    return;
  }
  // Lua 340
  inst.AddSoundEmitter();
  // Lua 341, 346-347
  inst.AddDynamicShadow().SetSize(...CONFIG.shadow.ground);
  inst.DynamicShadow.Enable(false);

  // Lua 353-368
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 377, 395
  addComponent(inst, 'raindome', RainDome).SetRadius(dstUnitsToWorld(CONFIG.dome.radius));

  // Not ported (Lua 379): scrapbook_specialinfo. There is one simulation (Lua 383-391).
  // Lua 397: tradable is tradable.ts's. Lua 398-399: the inventory adds inspectable and inventoryitem.

  // Lua 401-402
  addComponent(inst, 'waterproofer', WaterProofer).SetEffectiveness(CONFIG.waterproofer.effectiveness);

  // Lua 404-406
  const insulator = addComponent(inst, 'insulator', Insulator);
  insulator.SetSummer();
  insulator.SetInsulation(CONFIG.insulator.insulation);

  // Lua 408-410
  const fueled = inst.AddFueled();
  fueled.fueltype = CONFIG.fueled.fuelType;
  fueled.InitializeFuelLevel(CONFIG.fueled.maxFuel);

  // Lua 412
  SetupEquippable(inst);

  // Lua 414-418
  const machine = addComponent(inst, 'machine', Machine);
  machine.SetGroundOnlyMachine(CONFIG.machine.groundonly);
  machine.turnonfn = () => turnon(inst);
  machine.turnofffn = () => turnoff(inst);
  machine.cooldowntime = CONFIG.machine.cooldowntime;

  // Lua 420-421
  addComponent(inst, 'shadowlevel', ShadowLevel).SetDefaultLevel(CONFIG.shadowlevel);

  // Lua 423
  MakeForgeRepairable(inst, CONFIG.repairMaterial, undefined, OnRepaired);
  // Lua 425-426: handled by the prefab itself rather than passed to MakeForgeRepairable.
  fueled.SetDepletedFn(OnPerish);

  // Lua 428
  MakeHauntableLaunch(inst);

  // Lua 430
  inst.OnIsAcidRaining = isacidraining => OnIsAcidRaining(inst, isacidraining);

  // Lua 432-434
  inst.ListenForEvent('onputininventory', () => topocket(inst));
  inst.ListenForEvent('floater_startfloating', () => topocket(inst));
  inst.ListenForEvent('exitlimbo', () => OnExitLimbo(inst));

  // Lua 436
  inst.OnLoad = () => OnLoad(inst);
}

export function voidclothUmbrellaPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  const floatingArt = {
    ...recordedFloatingArt({ floating: CONFIG.floating, skins: {} }),
  };
  const effects = recordedFloatEffects(CONFIG.floating.effects);
  const brokenEffects = recordedFloatEffects(CONFIG.broken.floating.effects);
  /** Lua 335-374. */
  const UmbrellaFn: Lua.UmbrellaFn = () => {
    const inst = umbrellaEntity(world.newItem(CONFIG.prefab));
    const clip = CONFIG.clips.idle.name;
    inst.sprite.resetPresentation({ name: clip, billboard: true });
    // The floater switches to the floating_item bank of its declared archive.
    inst.AnimState.DeclareAnimationAssets([CONFIG.archive, CONFIG.floating.archive], world.sprites.archives);
    inst.sprite.setAnimState(inst.AnimState.json, world.sprites.archives);
    // Lua 349-351
    inst.AnimState.SetBank(CONFIG.bank);
    inst.AnimState.SetBuild(CONFIG.archive);
    inst.AnimState.PlayAnimation(clip);
    // Lua 344, 373: MakeInventoryPhysics and the floater
    bindItemWorld(inst, world, { ...floatingArt, effects: () => (inst.isbroken ? brokenEffects : effects) });
    // Lua 374
    SetIsBroken(inst, false);
    return inst;
  };
  return {
    fn: UmbrellaFn,
    assets: GROUND_ITEM_DEFINITIONS[CONFIG.prefab],
    assetOptions: { instancedAnimations: 'all' },
    onSpawned: inst => world.configureItem(inst),
  };
}

/** SetBank, SetBuild, PlayAnimation and SetSymbolLightOverride, which both held FX declare alike. */
function createFollowFx<Instance extends PrefabInstance>(inst: Instance, sprites: SpriteResources): Instance {
  const { instance, display } = createArchiveEntity<Instance>(
    inst.prefab,
    sprites.archive({ animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank }),
    { name: CONFIG.fx.clip, instance: inst },
    inst.prefab,
    fx => {
      fx.sprite.setAnimState(fx.AnimState.json);
      fx.AnimState.PlayAnimation(CONFIG.fx.clip, CONFIG.fx.loop);
      for (const [symbol, light] of Object.entries(CONFIG.fx.symbolLightOverride)) {
        fx.AnimState.SetSymbolLightOverride(symbol, light);
      }
    },
  );
  instance.onRemove(() => display.dispose());
  return instance;
}

/** Lua 437-457. `owner` and `sprites` are what its display needs: it sleeps with the owner and loads from its art. */
export function CreateFxFollowFrame(owner: PrefabInstance, sprites: SpriteResources): PrefabInstance {
  // Lua 438-448
  const inst = createFollowFx(
    new PrefabInstance(`${CONFIG.fx.prefab}_frame`, new SpriteState({ name: CONFIG.fx.clip }), undefined, owner.status),
    sprites,
  );
  // Lua 445
  inst.addTag('FX');
  // Lua 452
  addComponent(inst, 'highlightchild', HighlightChild);
  // Lua 454
  inst.persists = false;
  // Lua 456
  return inst;
}

/** Lua 459-461. */
export function FxOnRemoveEntity(inst: VoidclothUmbrellaFxInstance): void {
  // Lua 460
  inst.fx!.remove();
}

/** Lua 463-465. */
export function FxColourChanged(
  inst: VoidclothUmbrellaFxInstance,
  ...[r, g, b, a]: [r: number, g: number, b: number, a: number]
): void {
  // Lua 464
  inst.fx!.AnimState.SetAddColour(r, g, b, a);
}

/** Follower:FollowSymbol(owner.GUID, "swap_object", nil, nil, nil, true, nil, first, last). */
function followHand(fx: PrefabInstance, owner: PrefabInstance, [first, last]: readonly [number, number]): void {
  fx.AddFollower().FollowSymbol(owner, CONFIG.fx.symbol, undefined, undefined, undefined, true, undefined, first, last);
}

/** Lua 467-477. */
export function FxOnEntityReplicated(
  inst: VoidclothUmbrellaFxInstance,
  owner: PrefabInstance,
  sprites: SpriteResources,
): void {
  // Lua 468-469: inst.entity:GetParent() is the owner FxAttachToOwner has just set.
  // Lua 470
  const fx = (inst.fx = CreateFxFollowFrame(owner, sprites));
  // Lua 471
  owner.AddChild(fx);
  // Lua 472
  followHand(fx, owner, CONFIG.fx.frames[1]);
  // Lua 473
  fx.components.highlightchild!.SetOwner(owner);
  // Lua 474
  inst.components.colouraddersync!.SetColourChangedFn((_inst, ...colour) => FxColourChanged(inst, ...colour));
  // Lua 475
  inst.OnRemoveEntity = () => FxOnRemoveEntity(inst);
}

/** Lua 479-491. */
export function FxAttachToOwner(
  inst: VoidclothUmbrellaFxInstance,
  owner: PrefabInstance,
  sprites: SpriteResources,
): void {
  // Lua 480
  owner.AddChild(inst);
  // Lua 481
  followHand(inst, owner, CONFIG.fx.frames[0]);
  // Lua 482
  inst.components.highlightchild!.SetOwner(owner);
  // Lua 483
  if (owner.components.colouradder !== undefined) {
    // Lua 484
    owner.components.colouradder.AttachChild(inst);
  }

  // Lua 488-490: this is never a dedicated server.
  FxOnEntityReplicated(inst, owner, sprites);
}

/** Lua 493-524: voidcloth_umbrella_fx, spawned by OnEquip for `owner`. */
export function FollowSymbolFxFn(owner: PrefabInstance, sprites: SpriteResources): VoidclothUmbrellaFxInstance {
  // Lua 494-506
  const inst = createFollowFx(
    new VoidclothUmbrellaFxInstance(
      CONFIG.fx.prefab,
      new SpriteState({ name: CONFIG.fx.clip }),
      undefined,
      owner.status,
    ),
    sprites,
  );
  // Lua 501
  inst.addTag('FX');
  // Lua 508
  addComponent(inst, 'highlightchild', HighlightChild);
  // Lua 509
  addComponent(inst, 'colouraddersync', ColourAdderSync);
  // Lua 520: AttachToOwner is FxAttachToOwner, which OnEquip calls. Lua 521
  inst.persists = false;
  // Lua 523
  return inst;
}
