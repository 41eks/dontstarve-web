// Scaffold from prefabs/bookstation.lua.
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { EventData } from '../../componets/src/entityEvents';
import { Hauntable, HAUNT_TINY } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { Prototyper } from '../../componets/src/prototyper';
import { CreateTechTree } from '../../componets/src/techtree';
import { Workable, type Worker } from '../../componets/src/workable';
import { animationLengths } from './animationTimings';
import { BOOK_USE_STEP, BOOKSTATION_RESTORE_AMOUNT } from './books';
import { buildingPlacer, buildingPrefab, MakeBuildingContainer, SaveBuilding } from './building';
import { addComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import { PrefabInstance, type EntityTask } from './prefabInstance';
import type { EntityPersistData } from './saveRecord';
import { FindPlayersInRange } from './simutil';
import {
  MakeSnowCoveredPristine,
  MakeSnowCovered,
  SetLunarHailBuildupAmountLarge,
  MakeLargeBurnable,
  MakeLargePropagator,
} from './standardcomponents';
import { spawnStructureLoot } from './structureLoot';
import type { PrefabWorldContext } from './worldContext';
import { SpawnPrefab } from './SpawnPrefab';

export const BOOKSTATION_ID = 'bookstation' as const;
export type BookstationId = typeof BOOKSTATION_ID;

// Lua 3-12: bookstation.zip, ui_bookstation_4x5.zip and collapse_small.
const declaration = definitions.animatedBuildings.bookstation;
export const BOOKSTATION_SKIN_ARCHIVES: Readonly<Record<string, string>> = declaration.skinArchives;
const CLIP_LENGTHS = animationLengths('bookstation.zip');
const FRAMES = 1 / 30;
const BOOKSTATION_RESTORE_TIME = 30;
const BOOKSTATION_BONUS_RANGE = dstUnitsToWorld(12);
const BOOKSTATION_WICKER_BONUS = 2;

export class BookstationInstance extends PrefabInstance {
  _activecount!: number;
  _activetask?: EntityTask;
  RestoreTask?: EntityTask;
}

/** Lua 14-28: `local function onhammered`. */
function onhammered(inst: BookstationInstance, worker: Worker): void {
  void worker;
  if (
    // Lua 15: inst.components.burnable ~= nil and inst.components.burnable:IsBurning()
    inst.components.burnable !== undefined &&
    inst.components.burnable.IsBurning()
  ) {
    // Lua 16: inst.components.burnable:Extinguish()
    inst.components.burnable.Extinguish();
  }
  if (
    // Lua 19: inst.components.container ~= nil
    inst.components.container !== undefined
  ) {
    // Lua 20: inst.components.container:DropEverything()
    inst.components.container.DropEverything();
  }
  // Lua 23: inst.components.lootdropper:DropLoot()
  inst.components.lootdropper!.DropLoot();
  // Lua 24: local fx = SpawnPrefab("collapse_small")
  // Lua 25: fx.Transform:SetPosition(inst.Transform:GetWorldPosition())
  // Lua 26: fx:SetMaterial("wood")
  SpawnPrefab('collapse_small', inst.position)?.SetMaterial('wood');
  // Lua 27: inst:Remove()
  inst.remove();
}

/** Lua 30-35: `local function onhit`. */
function onhit(inst: PrefabInstance): void {
  if (
    // Lua 31: not inst:HasTag("burnt")
    !inst.hasTag('burnt')
  ) {
    // Lua 32: inst.AnimState:PlayAnimation("hit")
    inst.AnimState.PlayAnimation('hit');
    // Lua 33: inst.AnimState:PushAnimation(inst.components.prototyper.on and "proximity_loop" or "idle", inst.components.prototyper.on)
    inst.AnimState.PushAnimation(
      inst.components.prototyper!.on ? 'proximity_loop' : 'idle',
      inst.components.prototyper!.on,
    );
  }
}

/** Lua 37-45: `local function doonact`. */
function doonact(inst: BookstationInstance): void {
  if (
    // Lua 38: inst._activecount > 1
    inst._activecount > 1
  ) {
    // Lua 39: inst._activecount = inst._activecount - 1
    inst._activecount -= 1;
  } else {
    // Lua 41: inst._activecount = 0
    inst._activecount = 0;
    // Lua 42: inst.SoundEmitter:KillSound("sound")
    inst.SoundEmitter!.KillSound('sound');
  }
}

/** Lua 48-52: `local function onsave`. */
function onsave(inst: BookstationInstance, data: EntityPersistData): void {
  SaveBuilding(inst, data);
  if (
    // Lua 49: inst:HasTag("burnt") or (inst.components.burnable ~= nil and inst.components.burnable:IsBurning())
    inst.hasTag('burnt') ||
    (inst.components.burnable !== undefined && inst.components.burnable.IsBurning())
  ) {
    // Lua 50: data.burnt = true
    data.building!.burnt = true;
  }
}

/** Lua 54-58: `local function onload`. */
function onload(inst: BookstationInstance, data: EntityPersistData): void {
  if (
    // Lua 55: data ~= nil and data.burnt
    data !== undefined &&
    data.building?.burnt
  ) {
    // Lua 56: inst.components.burnable.onburnt(inst)
    inst.components.burnable!.onburnt!(inst);
  }
}

/** Lua 60-69: `local function onturnon`. */
function onturnon(inst: BookstationInstance): void {
  if (
    // Lua 61: inst._activetask == nil and not inst:HasTag("burnt")
    inst._activetask === undefined &&
    !inst.hasTag('burnt')
  ) {
    if (
      // Lua 62: inst.AnimState:IsCurrentAnimation("place")
      inst.AnimState.IsCurrentAnimation('place')
    ) {
      // Lua 63: inst.AnimState:PushAnimation("proximity_loop", true)
      inst.AnimState.PushAnimation('proximity_loop', true);
    } else {
      // Lua 65: inst.AnimState:PlayAnimation("proximity_loop", true)
      inst.AnimState.PlayAnimation('proximity_loop', true);
    }
    // Lua 67: inst.SoundEmitter:KillSound("idlesound")
    inst.SoundEmitter!.KillSound('idlesound');
  }
}

/** Lua 71-76: `local function onturnoff`. */
function onturnoff(inst: BookstationInstance): void {
  if (
    // Lua 72: inst._activetask == nil and not inst:HasTag("burnt")
    inst._activetask === undefined &&
    !inst.hasTag('burnt')
  ) {
    // Lua 73: inst.AnimState:PlayAnimation("idle", true)
    inst.AnimState.PlayAnimation('idle', true);
    // Lua 74: inst.SoundEmitter:KillSound("proximity_loop")
    inst.SoundEmitter!.KillSound('proximity_loop');
  }
}

/** Lua 78-87: `local function doneact`. */
function doneact(inst: BookstationInstance): void {
  // Lua 79: inst._activetask = nil
  inst._activetask = undefined;
  if (
    // Lua 80: not inst:HasTag("burnt")
    !inst.hasTag('burnt')
  ) {
    if (
      // Lua 81: inst.components.prototyper.on
      inst.components.prototyper!.on
    ) {
      // Lua 82: onturnon(inst)
      onturnon(inst);
    } else {
      // Lua 84: onturnoff(inst)
      onturnoff(inst);
    }
  }
}

/** Lua 89-104: `local function onactivate`. */
function onactivate(inst: BookstationInstance): void {
  if (
    // Lua 90: not inst:HasTag("burnt")
    !inst.hasTag('burnt')
  ) {
    // Lua 91: inst.AnimState:PlayAnimation("craft")
    inst.AnimState.PlayAnimation('craft');
    // Lua 92: inst.AnimState:PushAnimation("idle", true)
    inst.AnimState.PushAnimation('idle', true);
    if (
      // Lua 93: not inst.SoundEmitter:PlayingSound("sound")
      !inst.SoundEmitter!.PlayingSound('sound')
    ) {
      // Lua 94: inst.SoundEmitter:PlaySound("wickerbottom_rework/bookstation/craft", "sound")
      inst.SoundEmitter!.PlaySound('wickerbottom_rework/bookstation/craft', 'sound');
      // Lua 95: inst.SoundEmitter:SetVolume("sound", 0.5)
      inst.SoundEmitter!.SetVolume('sound', 0.5);
    }
    // Lua 97: inst._activecount = inst._activecount + 1
    inst._activecount += 1;
    // Lua 98: inst:DoTaskInTime(1.5, doonact)
    inst.DoTaskInTime(1.5, doonact);
    if (
      // Lua 99: inst._activetask ~= nil
      inst._activetask !== undefined
    ) {
      // Lua 100: inst._activetask:Cancel()
      inst._activetask.Cancel();
    }
    // Lua 102: inst._activetask = inst:DoTaskInTime(inst.AnimState:GetCurrentAnimationLength() + 2 * FRAMES, doneact)
    inst._activetask = inst.DoTaskInTime(inst.AnimState.GetCurrentAnimationLength() + 2 * FRAMES, doneact);
  }
}

/** Lua 106-110: `local function onbuilt`. */
function onbuilt(inst: BookstationInstance, data: EventData<'onbuilt'>): void {
  void data;
  // Lua 107: inst.AnimState:PlayAnimation("place")
  inst.AnimState.PlayAnimation('place');
  // Lua 108: inst.AnimState:PushAnimation("idle", false)
  inst.AnimState.PushAnimation('idle', false);
  // Lua 109: inst.SoundEmitter:PlaySound("wickerbottom_rework/bookstation/place")
  inst.SoundEmitter!.PlaySound('wickerbottom_rework/bookstation/place');
}

/** Lua 112-118: `local function onopen`. */
function onopen(inst: BookstationInstance): void {
  if (
    // Lua 113: not inst:HasTag("burnt")
    !inst.hasTag('burnt')
  ) {
    // Lua 114: inst.AnimState:PlayAnimation("hit")
    inst.AnimState.PlayAnimation('hit');
    // Lua 115: inst.AnimState:PushAnimation(inst.components.prototyper.on and "proximity_loop" or "idle", inst.components.prototyper.on)
    inst.AnimState.PushAnimation(
      inst.components.prototyper!.on ? 'proximity_loop' : 'idle',
      inst.components.prototyper!.on,
    );
    // Lua 116: inst.SoundEmitter:PlaySound("dontstarve/wilson/chest_open")
    inst.SoundEmitter!.PlaySound('dontstarve/wilson/chest_open');
  }
}

/** Lua 120-126: `local function onclose`. */
function onclose(inst: BookstationInstance): void {
  if (
    // Lua 121: not inst:HasTag("burnt")
    !inst.hasTag('burnt')
  ) {
    // Lua 122: inst.AnimState:PlayAnimation("hit")
    inst.AnimState.PlayAnimation('hit');
    // Lua 123: inst.AnimState:PushAnimation(inst.components.prototyper.on and "proximity_loop" or "idle", inst.components.prototyper.on)
    inst.AnimState.PushAnimation(
      inst.components.prototyper!.on ? 'proximity_loop' : 'idle',
      inst.components.prototyper!.on,
    );
    // Lua 124: inst.SoundEmitter:PlaySound("dontstarve/wilson/chest_close")
    inst.SoundEmitter!.PlaySound('dontstarve/wilson/chest_close');
  }
}

/** Lua 128-149: `local function RestoreBooks`. */
function RestoreBooks(inst: BookstationInstance): void {
  // Lua 130: local wicker_bonus = 1
  let wicker_bonus = 1;
  // Lua 131: local x, y, z = inst.Transform:GetWorldPosition()
  const position = inst.getPosition();
  // Lua 132: local players = FindPlayersInRange(x, y, z, TUNING.BOOKSTATION_BONUS_RANGE, true)
  const players = FindPlayersInRange(position, BOOKSTATION_BONUS_RANGE, true, inst.worldServices);
  // Lua 134: ipairs(players)
  for (const player of players) {
    if (
      // Lua 135: player:HasTag("bookbuilder")
      player.hasTag('bookbuilder')
    ) {
      // Lua 136: wicker_bonus = TUNING.BOOKSTATION_WICKER_BONUS
      wicker_bonus = BOOKSTATION_WICKER_BONUS;
      // Lua 137: break
      break;
    }
  }
  // Lua 141: pairs(inst.components.container.slots)
  for (const v of inst.components.container!.GetAllItems()) {
    if (
      // Lua 142: v:HasTag("book") and v.components.finiteuses
      v.hasTag('book') &&
      v.components.finiteuses !== undefined
    ) {
      // Lua 143: local percent = v.components.finiteuses:GetPercent()
      const percent = v.components.finiteuses.GetPercent();
      if (
        // Lua 144: percent < 1
        percent < 1
      ) {
        // Lua 145: v.components.finiteuses:SetPercent(math.min(1, percent + (TUNING.BOOKSTATION_RESTORE_AMOUNT * wicker_bonus)))
        v.components.finiteuses.setPercent(
          Math.min(1, percent + BOOKSTATION_RESTORE_AMOUNT * wicker_bonus),
          BOOK_USE_STEP,
        );
      }
    }
  }
}

/** Lua 151-154: `local function CountBooks`. */
function CountBooks(inst: BookstationInstance): number {
  // Lua 152: local cmp = inst.components.container
  const cmp = inst.components.container;
  // Lua 153: return cmp and (cmp:NumItems() / cmp:GetNumSlots()) or 0
  return cmp ? cmp.NumItems() / cmp.GetNumSlots() : 0;
}
// Lua 156-158
const BOOKS_SOME = 'empty';
const BOOKS_MORE = 'mid';
const BOOKS_FULL = 'full';

/** Lua 160-179: `local function UpdateBookAesthetics`. */
function UpdateBookAesthetics(inst: BookstationInstance, countoverride?: number): void {
  // Lua 161: local count = countoverride or CountBooks(inst)
  const count = countoverride ?? CountBooks(inst);
  if (
    // Lua 162: count == 0
    count === 0
  ) {
    // Lua 163: inst.AnimState:Hide(BOOKS_SOME)
    inst.AnimState.Hide(BOOKS_SOME);
    // Lua 164: inst.AnimState:Hide(BOOKS_MORE)
    inst.AnimState.Hide(BOOKS_MORE);
    // Lua 165: inst.AnimState:Hide(BOOKS_FULL)
    inst.AnimState.Hide(BOOKS_FULL);
  } else if (
    // Lua 166: count < 0.5
    count < 0.5
  ) {
    // Lua 167: inst.AnimState:Show(BOOKS_SOME)
    inst.AnimState.Show(BOOKS_SOME);
    // Lua 168: inst.AnimState:Hide(BOOKS_MORE)
    inst.AnimState.Hide(BOOKS_MORE);
    // Lua 169: inst.AnimState:Hide(BOOKS_FULL)
    inst.AnimState.Hide(BOOKS_FULL);
  } else if (
    // Lua 170: count < 1
    count < 1
  ) {
    // Lua 171: inst.AnimState:Show(BOOKS_SOME)
    inst.AnimState.Show(BOOKS_SOME);
    // Lua 172: inst.AnimState:Show(BOOKS_MORE)
    inst.AnimState.Show(BOOKS_MORE);
    // Lua 173: inst.AnimState:Hide(BOOKS_FULL)
    inst.AnimState.Hide(BOOKS_FULL);
  } else {
    // Lua 175: inst.AnimState:Show(BOOKS_SOME)
    inst.AnimState.Show(BOOKS_SOME);
    // Lua 176: inst.AnimState:Show(BOOKS_MORE)
    inst.AnimState.Show(BOOKS_MORE);
    // Lua 177: inst.AnimState:Show(BOOKS_FULL)
    inst.AnimState.Show(BOOKS_FULL);
  }
}

/** Lua 181-188: `local function ItemGet`. */
function ItemGet(inst: BookstationInstance): void {
  if (
    // Lua 182: inst.RestoreTask == nil
    inst.RestoreTask === undefined
  ) {
    if (
      // Lua 183: inst.components.container:HasItemWithTag("book", 1)
      inst.components.container!.HasItemWithTag('book', 1)[0]
    ) {
      // Lua 184: inst.RestoreTask = inst:DoPeriodicTask(TUNING.BOOKSTATION_RESTORE_TIME, RestoreBooks)
      inst.RestoreTask = inst.DoPeriodicTask(BOOKSTATION_RESTORE_TIME, RestoreBooks);
    }
  }
  // Lua 187: UpdateBookAesthetics(inst)
  UpdateBookAesthetics(inst);
}

/** Lua 190-198: `local function ItemLose`. */
function ItemLose(inst: BookstationInstance): void {
  if (
    // Lua 191: not inst.components.container:HasItemWithTag("book", 1)
    !inst.components.container!.HasItemWithTag('book', 1)[0]
  ) {
    if (
      // Lua 192: inst.RestoreTask ~= nil
      inst.RestoreTask !== undefined
    ) {
      // Lua 193: inst.RestoreTask:Cancel()
      inst.RestoreTask.Cancel();
      // Lua 194: inst.RestoreTask = nil
      inst.RestoreTask = undefined;
    }
  }
  // Lua 197: UpdateBookAesthetics(inst)
  UpdateBookAesthetics(inst);
}

/** Lua 200-277: `local function fn`. `world` is TheWorld, a global in the Lua. */
function fn(world: PrefabWorldContext, sprites: SpriteResources): BookstationInstance {
  // Lua 201: local inst = CreateEntity()
  const inst = new BookstationInstance(BOOKSTATION_ID, new SpriteState({ name: '', none: true, billboard: true }));
  inst.BindWorld(world);
  // Lua 203: inst.entity:AddTransform() is part of PrefabInstance construction.
  // Lua 204: inst.entity:AddAnimState()
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  const playback = new AnimPlayback(CLIP_LENGTHS, event => inst.PushEvent(event));
  inst.AnimState.BindPlayback(playback);
  inst.onRemove(() => playback.dispose());
  // Lua 205: inst.entity:AddMiniMapEntity() is provided by PrefabInstance.
  // Lua 206: inst.entity:AddSoundEmitter()
  inst.AddSoundEmitter();
  // Not ported (Lua 207): single simulation. inst.entity:AddNetwork()
  // Lua 209: MakeObstaclePhysics(inst, .4)
  // Declared by buildingPrefab below, as is the minimap icon.
  // Lua 211: inst.MiniMapEntity:SetPriority(5)
  inst.minimap.SetPriority(5);
  // Lua 212: inst.MiniMapEntity:SetIcon("bookstation.png")
  // Lua 214: inst.AnimState:SetBank ("bookstation")
  // Lua 215: inst.AnimState:SetBuild("bookstation")
  // The fixed bank and build are the assets of buildingPrefab.
  // Lua 216: inst.AnimState:PlayAnimation("idle")
  inst.AnimState.PlayAnimation('idle');
  // Lua 217: UpdateBookAesthetics(inst, 0)
  UpdateBookAesthetics(inst, 0);
  // Lua 219: inst:AddTag("structure")
  inst.addTag('structure');
  // Lua 220: inst:AddTag("giftmachine")
  inst.addTag('giftmachine');
  // Lua 223: inst:AddTag("prototyper")
  inst.addTag('prototyper');
  // Lua 225: MakeSnowCoveredPristine(inst)
  MakeSnowCoveredPristine(inst);
  // Not ported (Lua 227-231): single simulation.
  // inst.entity:SetPristine()
  // if not TheWorld.ismastersim then return inst end
  // Lua 234: inst._activecount = 0
  inst._activecount = 0;
  // Lua 235: inst._activetask = nil
  inst._activetask = undefined;
  // Lua 237: inst:AddComponent("inspectable")
  addComponent(inst, 'inspectable', Inspectable);
  // Lua 238: inst:AddComponent("prototyper")
  const prototyper = addComponent(inst, 'prototyper', Prototyper<BookstationInstance>, dstUnitsToWorld(4));
  // Lua 239: inst.components.prototyper.onturnon = onturnon
  prototyper.onturnon = onturnon;
  // Lua 240: inst.components.prototyper.onturnoff = onturnoff
  prototyper.onturnoff = onturnoff;
  // Lua 241: inst.components.prototyper.trees = TUNING.PROTOTYPER_TREES.BOOKCRAFT
  prototyper.trees = CreateTechTree({ BOOKCRAFT: 1 });
  // Lua 242: inst.components.prototyper.onactivate = onactivate
  prototyper.onactivate = onactivate;
  // Lua 244: inst:ListenForEvent("onbuilt", onbuilt)
  inst.ListenForEvent('onbuilt', onbuilt);
  // Lua 269: inst.OnLoad = onload. MakeBuildingContainer registers the loaded slots before invoking this callback.
  inst.OnLoad = onload;
  // Lua 246: inst:AddComponent("container")
  // Lua 247: inst.components.container:WidgetSetup("bookstation")
  const container = MakeBuildingContainer(inst, BOOKSTATION_ID, world);
  // Lua 248: inst.components.container.onopenfn = onopen
  container.onopenfn = onopen;
  // Lua 249: inst.components.container.onclosefn = onclose
  container.onclosefn = onclose;
  // Lua 250: inst.components.container.skipclosesnd = true
  container.skipclosesnd = true;
  // Lua 251: inst.components.container.skipopensnd = true
  container.skipopensnd = true;
  // Lua 253: inst:AddComponent("lootdropper")
  addComponent(inst, 'lootdropper', LootDropper, spawnStructureLoot(inst));
  // Lua 254: inst:AddComponent("workable")
  addComponent(inst, 'workable', Workable);
  // Lua 255: inst.components.workable:SetWorkAction(ACTIONS.HAMMER)
  inst.components.workable!.SetWorkAction('HAMMER');
  // Lua 256: inst.components.workable:SetWorkLeft(4)
  inst.components.workable!.SetWorkLeft(4);
  // Lua 257: inst.components.workable:SetOnFinishCallback(onhammered)
  inst.components.workable!.SetOnFinishCallback(onhammered);
  // Lua 258: inst.components.workable:SetOnWorkCallback(onhit)
  inst.components.workable!.SetOnWorkCallback(onhit);
  // Lua 260: inst:AddComponent("hauntable")
  addComponent(inst, 'hauntable', Hauntable);
  // Lua 261: inst.components.hauntable:SetHauntValue(TUNING.HAUNT_TINY)
  inst.components.hauntable!.SetHauntValue(HAUNT_TINY);
  // Lua 263: MakeSnowCovered(inst)
  MakeSnowCovered(inst);
  // Lua 264: SetLunarHailBuildupAmountLarge(inst)
  SetLunarHailBuildupAmountLarge(inst);
  // Lua 265: MakeLargeBurnable(inst, nil, nil, true)
  MakeLargeBurnable(inst, undefined, undefined, true);
  // Lua 266: MakeLargePropagator(inst)
  MakeLargePropagator(inst);
  // Lua 268: inst.OnSave = onsave
  inst.OnSave = onsave;
  inst.onRemove(container.ListenForItemEvents());
  // Lua 271: inst:ListenForEvent("itemget", ItemGet)
  inst.ListenForEvent('itemget', ItemGet);
  // Lua 272: inst:ListenForEvent("itemlose", ItemLose)
  inst.ListenForEvent('itemlose', ItemLose);
  // Lua 274: inst:ListenForEvent("ms_giftopened", onactivate)
  inst.ListenForEvent('ms_giftopened', onactivate);
  // Lua 276: return inst
  return inst;
}

// Lua 281-282: Prefab("bookstation", fn, assets, prefabs), MakePlacer("bookstation_placer", "bookstation", "bookstation", "idle")
export const BOOKSTATION_PLACER = buildingPlacer(declaration, 'bookstation');

export function bookstationPrefabs(world: PrefabWorldContext) {
  const {
    fn: create,
    skins,
    physics,
    onSpawned,
  } = buildingPrefab(declaration, 'bookstation', 0.4, (_position, sprites) => fn(world, sprites));
  return {
    [BOOKSTATION_ID]: {
      fn: create,
      skins,
      physics,
      onSpawned,
      // MakeSnowCoveredPristine's OverrideSymbol("snow", "snow", "snow") is snow.zip.
      assets: {
        animationArchive: declaration.archive,
        buildArchives: [declaration.archive, 'snow.zip'],
        bank: 'bookstation',
      },
      // MiniMapEntity:SetIcon("bookstation.png").
      minimapIcon: 'bookstation.png',
    },
  };
}
