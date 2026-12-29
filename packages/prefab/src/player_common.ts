import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { CameraShakeMode } from './followcamera';
import type { ReadonlyVector3 } from './transform';
import { Age, type AgeSave } from '../../componets/src/age';
import { WorkMultiplier } from '../../componets/src/workmultiplier';
import { Attuner, type AttunableProxy } from '../../componets/src/attuner';
import { WalkablePlatformPlayer } from '../../componets/src/walkableplatformplayer';
import { ColourTweener } from '../../componets/src/colourtweener';
import type { EntityEventData } from '../../componets/src/entityEvents';
import { addComponent, removeComponent } from './components';
import { SpriteResources, SpriteState, type PrefabDisplay } from '@dontstarve-web/display';
import { clockstate, createMemo, createSignal, readonlySignal, type ReadonlySignal } from '@dontstarve-web/signals';
import {
  BufferedAction,
  WilsonStateGraph,
  type WilsonAction,
  type WilsonFishingHost,
  type WilsonMovementState,
  type WilsonOneShotState,
  type WilsonDeathHost,
} from '@dontstarve-web/stategraphs';
import type * as CANNON from 'cannon-es';
import * as THREE from 'three';
import type { InventoryStore } from '@dontstarve-web/inventory';
import type { AxeTool } from './axe';
import { BookFxController } from './book_fx';
import { EMOTES, type EmoteName, type EmoteDefinition } from './emotes';
import type { EquipmentPresentation } from './equipmentVisual';
import type { FarmHoeTool } from './farm_hoe';
import { GroundItemAssets } from './groundItems';
import { HatEquipmentAssets } from './hats';
import type { PickaxeTool } from './pickaxe';
import type { PitchforkTool } from './pitchfork';
import {
  GivePlayerStartingItems,
  OnMakePlayerGhost,
  OnPlayerDeath,
  SetupBaseSymbolVisibility,
  SetupOverrideBuilds,
  ConfigurePlayerLocomotor,
  OnRespawnFromGhost,
  setGhostLight,
  PlayerBuild,
} from './player_common_extensions';
import { HeavyLiftingActionFilter } from '../../stategraphs/src/actions';
import type { ShovelTool } from './shovel';
import type { SoundEventPath } from './sound';
import type { SoundEmitter } from './soundEmitter';
import { MakeCharacterPhysics, WORLD_SCALE } from './standardcomponents';
import { COLLISION } from '../../componets/src/physicsState';
import type { TurfMap } from './turfMap';
import { PlayerCollisionAllows } from './walkablePlatformMap';
import type { PhysicsState } from '../../componets/src/physicsState';
import { registerActionEntity } from './actionEntity';
import { createArchiveDisplay, PrefabInstance, prefabInstance, type EntityTask } from './prefabInstance';
import { Debuffable } from '../../componets/src/debuffable';
import { debuffSpawner } from './debuffs';
import type { EntityPersistData, HeldEntityRecord } from './saveRecord';
import { Builder, type BuilderWorld } from '../../componets/src/builder';
import type { WilsonSoulHopHost } from '../../stategraphs/src/SGwilson';
import type { PlayerAction } from '../../stategraphs/src/actionfns';
import { SlipperyFeet, WILSON_RUN_SPEED } from '../../componets/src/slipperyfeet';
import { Combat } from '../../componets/src/combat';
import { LocoMotor } from '../../componets/src/locomotor';
import { Embarker } from '../../componets/src/embarker';
import type { Locomotor, PlatformHopMap } from './locomotor';
import { SleepingBagUser } from '../../componets/src/sleepingbaguser';
import { Health } from '../../componets/src/health';
import { Hunger } from '../../componets/src/hunger';
import { Skinner } from '../../componets/src/skinner';
import type { PopupInst, PopupManagerWidget } from '../../componets/src/popupmanager';
import { GetActionFailString } from '../../componets/src/stringutil';
import { Leader } from '../../componets/src/leader';
import { Moisture } from '../../componets/src/moisture';
import { Temperature } from '../../componets/src/temperature';
import { Sanity, type SanityMode } from '../../componets/src/sanity';
import { Eater } from '../../componets/src/eater';
import { Inspectable } from '../../componets/src/inspectable';
import { RainDomeWatcher } from '../../componets/src/raindomewatcher';
import { AreaAware, type AreaAwareWorld } from '../../componets/src/areaaware';
import { PlayerVision } from '../../componets/src/playervision';
import { TheWorld } from './TheWorld';
import { TheSim } from './TheSim';

/** tuning.lua WILSON_HEALTH / WILSON_HUNGER / WILSON_SANITY, the player_common.lua defaults. Older saves may omit all stats. */
export const WILSON_HEALTH = 150;
export const WILSON_HUNGER = 150;
export const WILSON_SANITY = 200;
/** sanity.lua SANITYRECALC_CANT_TAGS */
const SANITYRECALC_CANT_TAGS = ['FX', 'NOCLICK', 'DECOR', 'INLIMBO'];
export interface PlayerStats {
  readonly health: Health;
  readonly hunger: Hunger;
  readonly sanity: Sanity;
}
export interface PlayerStatsSave {
  health?: number;
  hunger?: number;
  sanity?: number;
  moisture?: number;
  penalty?: number;
  sanitySane?: boolean;
  sanityMode?: SanityMode;
  /** debuffable.lua OnSave: the buffs the player holds. */
  debuffable?: import('../../componets/src/debuffable').DebuffableSave<import('./saveRecord').HeldEntityRecord>;
}

/** player_common.lua: assemble the player's authoritative stats and eater components. */
export function createPlayerStats(inst: PrefabInstance, saved: PlayerStatsSave = {}): PlayerStats {
  addComponent(inst, 'moisture', Moisture);
  const stats = addPlayerStats(inst);
  addPlayerDebuffable(inst);
  loadPlayerStats(inst, stats, saved);
  return stats;
}

function addPlayerStats(inst: PrefabInstance) {
  // Lua 2768-2770
  const health = addComponent(inst, 'health', Health, WILSON_HEALTH);
  health.nofadeout = true;
  // Not ported (Lua 2771-2773): default damage multiplier.
  //   if TUNING.PLAYER_DAMAGE_TAKEN_MOD ~= 1 then
  //   inst.components.health.externalabsorbmodifiers:SetModifier(inst, TUNING.PLAYER_DAMAGE_TAKEN_MOD, "worldsettings")
  //   end
  // Lua 2775-2778
  const hunger = addComponent(inst, 'hunger', Hunger, WILSON_HUNGER);
  hunger.SetRate(75 / 480);
  hunger.SetKillRate(WILSON_HEALTH / 120);
  // Not ported (Lua 2779-2781): survival mode enables hunger.
  //   if GetGameModeProperty("no_hunger") then
  //   inst.components.hunger:Pause()
  //   end
  // Lua 2783-2785
  const sanity = addComponent(inst, 'sanity', Sanity, WILSON_SANITY, {
    observer: inst,
    findSanityAuras: radius =>
      TheSim.FindEntities(
        inst.position.x,
        inst.position.y,
        inst.position.z,
        radius * WORLD_SCALE,
        ['sanityaura'],
        SANITYRECALC_CANT_TAGS,
      ),
  });
  // Not ported (Lua 2787-2787): the world supplies builder queries in bindPlayerBuilder.
  //   inst:AddComponent("builder")
  // Not ported (Lua 2791-2802): player speech, catch, lightning and trading.
  //   inst:AddComponent("wisecracker")
  //   inst:AddComponent("distancetracker")
  //   inst:AddComponent("catcher")
  //   inst:AddComponent("playerlightningtarget")
  //   inst:AddComponent("trader")
  //   inst.components.trader:SetAcceptTest(ShouldAcceptItem)
  //   inst.components.trader.onaccept = OnGetItem
  //   inst.components.trader.deleteitemonaccept = false
  //   inst.components.trader.acceptsmimics = true
  // Lua 2806-2808. Eating is enabled in survival mode.
  addComponent(inst, 'eater', Eater);
  return { health, hunger, sanity };
}

// Lua 2828-2829
function addPlayerDebuffable(inst: PrefabInstance) {
  const debuffable = addComponent(
    inst,
    'debuffable',
    Debuffable<PrefabInstance, HeldEntityRecord, PrefabInstance>,
    debuffSpawner(inst),
  );
  debuffable.SetFollowSymbol('headbase', 0, -200, 0);
}

// Restore only after the character has set its maxima in master_postinit.
function loadPlayerStats(inst: PrefabInstance, { health, hunger, sanity }: PlayerStats, saved: PlayerStatsSave = {}) {
  health.OnLoad({ health: saved.health ?? health.maxhealth, penalty: saved.penalty ?? 0 });
  hunger.OnLoad({ hunger: saved.hunger });
  sanity.OnLoad({ current: saved.sanity, sane: saved.sanitySane, mode: saved.sanityMode });
  inst.components.moisture?.OnLoad({ moisture: saved.moisture ?? 0 });
  inst.components.debuffable?.OnLoad(saved.debuffable);
}

/** Lua 612-623: `fns.OnItemRanOut`. */
export function fns_OnItemRanOut(
  inst: {
    readonly components: {
      readonly inventory?: Pick<InventoryStore, 'GetEquippedItem' | 'FindItem' | 'EquipFromInventory'>;
    };
  },
  data: EntityEventData['itemranout'],
): void {
  const inventory = inst.components.inventory;
  // Lua 613
  if (inventory && !inventory.GetEquippedItem(data.equipslot)) {
    // Lua 614-618
    const sameTool = inventory.FindItem(
      item =>
        item.prefab === data.prefab &&
        item.components.equippable !== undefined &&
        item.components.equippable.equipslot === data.equipslot,
    );
    // Lua 619-621
    if (sameTool) {
      inventory.EquipFromInventory(sameTool);
    }
  }
}

/** Lua 625-636: `fns.OnUmbrellaRanOut`. */
export function fns_OnUmbrellaRanOut(
  inst: Parameters<typeof fns_OnItemRanOut>[0],
  data: EntityEventData['umbrellaranout'],
): void {
  const inventory = inst.components.inventory;
  // Lua 626: inst.components.inventory:GetEquippedItem(data.equipslot) == nil
  if (inventory && !inventory.GetEquippedItem(data.equipslot)) {
    // Lua 627-631: local sameTool = inst.components.inventory:FindItem(function(item)
    const sameTool = inventory.FindItem(
      item =>
        // Lua 628-630
        item.hasTag('umbrella') &&
        item.components.equippable !== undefined &&
        item.components.equippable.equipslot === data.equipslot,
    );
    // Lua 632: sameTool ~= nil
    if (sameTool) {
      // Lua 633: inst.components.inventory:Equip(sameTool)
      inventory.EquipFromInventory(sameTool);
    }
  }
}

/** player_common.lua AddComponent("builder"); the scene supplies spatial queries. */
export function bindPlayerBuilder(model: THREE.Group, world: Omit<BuilderWorld, 'researchMachineDistance'>): Builder {
  const inst = playerInst(model);
  registerActionEntity(inst);
  removeComponent(inst, 'builder');
  return addComponent(inst, 'builder', Builder, { ...world, researchMachineDistance: 4 * WORLD_SCALE });
}

/** player_common.lua AddComponent("slipperyfeet"): frozen ponds are its slipperyfeettarget entities. */
export function AddSlipperyFeet(inst: PlayerInstance): void {
  addComponent(inst, 'slipperyfeet', SlipperyFeet);
}

/** playeractionpicker.lua ACTION_FILTER_PRIORITIES.heavylifting */
const HEAVYLIFTING_ACTION_FILTER_PRIORITY = 10;

/**
 * inventory_replica.lua _OnHeavyLiftingDirty: while the player carries a heavy item, its picker offers only
 * encumbered_valid actions. The front end calls it again once it binds the picker.
 */
export function OnHeavyLiftingDirty(inst: PlayerInstance): void {
  const picker = inst.components.playeractionpicker;
  if (!picker) {
    return;
  }
  picker.PopActionFilter(HeavyLiftingActionFilter);
  if (inst.components.inventory?.IsHeavyLifting()) {
    picker.PushActionFilter(HeavyLiftingActionFilter, HEAVYLIFTING_ACTION_FILTER_PRIORITY);
  }
}

export interface SymbolFollower {
  readonly node: THREE.Object3D;
  remove(): void;
}

export type PlayerCarryItem =
  | 'torch'
  | 'lantern'
  | 'yellowstaff'
  | 'opalstaff'
  | 'greenstaff'
  | 'firestaff'
  | 'telestaff'
  | 'orangestaff'
  | 'icestaff'
  | 'ruins_bat'
  | 'staff_tornado'
  | 'trident'
  | 'bugnet'
  | 'fishingrod'
  | 'hammer'
  | 'nightsword'
  | 'pocketwatch_weapon'
  | 'lucy'
  | 'glasscutter'
  | 'multitool_axe_pickaxe'
  | 'pickaxe_lunarplant'
  | 'bomb_lunarplant'
  | 'voidcloth_umbrella'
  | 'wateringcan'
  | 'reskin_tool'
  | PickaxeTool
  | AxeTool
  | PitchforkTool
  | FarmHoeTool
  | ShovelTool;

/**
 * The ANIM assets MakePlayerCharacter and global.lua (player_idles) declare for every player, plus the emotes':
 * AnimState:PlayAnimation finds each clip of the current bank in whichever of them, or of the character's assets, holds it.
 */
const PLAYER_ANIMATION_ARCHIVES: readonly string[] = [
  'player_idles.zip',
  // SGwilson's funnyidle.
  'player_idles_lunacy.zip',
  'player_idles_shiver.zip',
  'player_basic.zip',
  'player_actions.zip',
  'player_actions_axe.zip',
  'player_actions_pickaxe.zip',
  'player_actions_shovel.zip',
  'player_actions_eat.zip',
  'player_actions_item.zip',
  'player_actions_uniqueitem.zip',
  'player_actions_bugnet.zip',
  // SGwilson's throw.
  'player_actions_boomerang.zip',
  // SGwilson's use_beef_bell.
  'player_actions_cowbell.zip',
  'player_actions_fishing.zip',
  'player_actions_till.zip',
  'player_actions_farming.zip',
  'player_attacks.zip',
  'player_jump.zip',
  'player_amulet_resurrect.zip',
  // SGwilson's rebirth, from a meat effigy.
  'player_rebirth.zip',
  'player_slurtle_armor.zip',
  'player_staff.zip',
  'player_strum.zip',
  'player_slip.zip',
  'player_ghost_withhat.zip',
  'player_boat_jump.zip',
  'player_oar.zip',
  // player_common.lua: the heavy-lifting idle, walk, talk and lift clips.
  'player_encumbered.zip',
  'player_wardrobe.zip',
  // player_common.lua: SGwilson's bundle states' wrap_pre, wrap_loop and wrap_pst.
  'player_wrap_bundle.zip',
  'player_channel.zip',
  // player_common.lua: SGwilson's pocket watch states, their portal and rewindtime_rebirth.
  'player_actions_useitem.zip',
  'player_actions_reversedeath.zip',
  'player_pocketwatch_portal.zip',
  ...Object.values(EMOTES).map(definition => definition.archive),
];
/** tuning.lua */
const UNARMED_DAMAGE = 10;
const WILSON_ATTACK_PERIOD = 0.4;
const DEFAULT_ATTACK_RANGE = 2;

export type PlayerBody = CANNON.Body & { canJump: boolean };

export interface PlayerPrefab {
  /** inst.Physics: player_common.lua MakeCharacterPhysics(inst, 75, .5), swapped for ghost physics on death. */
  physics: PhysicsState;
  /** The bound body the movement and stategraphs drive. */
  body: PlayerBody;
  readonly instance: PlayerInstance;
  readonly display: PrefabDisplay;
  model: PlayerModel;
}

export type PlayerModel = THREE.Group;

interface ActiveEmote {
  id: EmoteName;
  clips: readonly string[];
  loop: boolean;
}

/**
 * The player inst: the fields player_common.lua and SGwilson keep on it, assigned in MakePlayerCharacter's fn.
 * Its behaviour is the module functions below, each taking the inst first.
 */
export class PlayerInstance extends PrefabInstance {
  readonly userid = 'local';
  isplayer!: boolean;
  ghostenabled!: boolean;
  /** Undefined for a character that leaves no skeleton. */
  skeleton_prefab?: string;
  /** SGwilson's voice: the character's own path, and the sounds that stand for its talk and hurt events. */
  talker_path_override?: string;
  talksoundoverride?: SoundEventPath;
  hurtsoundoverride?: SoundEventPath;
  /** SGwilson funnyidle's and death's clips of the character's own. */
  customidleanim?: string | (() => string | undefined);
  deathanimoverride?: string;
  deathsoundoverride?: SoundEventPath;
  /** player_common_extensions.lua DoActualRez: the skin mode it comes back to life in, and its health's scale. */
  overrideskinmode?: string;
  /** player_common_extensions.lua OnMakePlayerGhost: the skin mode of its ghost. */
  overrideghostskinmode?: string;
  /** woodie.lua net_tinybyte("woodie.weremode"): the were form he is in, 0 as a human. */
  readonly weremode = createSignal(0);
  fullmoontriggered?: boolean;
  stopwatchingfullmoon?: () => void;
  /** The character's "playeractivated" listener, run once the player is in the world; the returned stop is its deactivation. */
  OnPlayerActivated?: (inst: PlayerInstance) => () => void;
  _getstatus?: (inst?: unknown, viewer?: unknown) => string | undefined;
  hasgetwerestatus?: boolean;
  _beaverworking?: EntityTask;
  _beaverworkinglevel?: number;
  _moosefighting?: EntityTask;
  _moosefightinglevel?: number;
  _gooserunning?: EntityTask;
  _gooserunninglevel?: number;
  gooserippletask?: EntityTask;
  /** drownable.enabled == false: he may cross the water. */
  _overwater?: boolean;
  CustomSetSkinMode?: (skinmode: string) => void;
  CustomSetShadowForSkinMode?: (skinmode: string) => void;
  CustomSetDebuffSymbolForSkinMode?: (skinmode: string) => void;
  /** Nil lets the player examine. */
  CanExamine?: () => boolean;
  /** playeractionpicker.leftclickoverride and rightclickoverride, which the picker reads from its player. */
  clickoverrides?: import('../../stategraphs/src/playeractionpicker').ClickOverrides;
  /** drownable:IsOverWater() */
  // conventions-allow instance-method: components/drownable.lua IsOverWater, whose component players do not have yet
  IsOverWater(): boolean {
    return !TheWorld.Map.IsVisualGroundAtPoint(this.position.x, this.position.y, this.position.z);
  }
  resurrect_multiplier?: number;
  /** player_common_extensions.lua OnPlayerDeath: where a second chance watch takes the ghost. */
  last_death_position?: THREE.Vector3;
  last_death_shardid?: string;
  /** wanda.lua: the age she is drawn and heard at, and her pending change of skin. */
  age_state?: 'young' | 'normal' | 'old';
  queued_skinmode?: string;
  updateskinmodetask?: EntityTask;
  _no_healing?: boolean;
  _wasnomorph?: boolean;
  /** Lua 2944-2947. The character callbacks captured after master_postinit. */
  _OnSave?: typeof OnSave;
  _OnPreLoad?: typeof OnPreLoad;
  _OnLoad?: typeof OnLoad;
  OnNewSpawn?: typeof OnNewSpawn;
  _OnNewSpawn?: typeof OnNewSpawn;
  starting_inventory?: readonly string[];
  _despawning?: boolean;
  SaveForReroll!: () => RerollData;
  LoadForReroll!: (data: RerollData) => void;
  /** player_common.lua fn: inst.entity:AddSoundEmitter(). */
  declare SoundEmitter: SoundEmitter;
  declare readonly components: PrefabInstance['components'] &
    PlayerStats & {
      age?: Age;
      /** player_common.lua AddComponent("attuner"): what the player is attuned to. */
      attuner?: Attuner;
      /** player_common.lua AddComponent("walkableplatformplayer"): the platform the player is on. */
      walkableplatformplayer?: WalkablePlatformPlayer;
      colourtweener?: ColourTweener<PlayerInstance>;
      inventory?: InventoryStore;
      areaaware?: AreaAware;
      /** player_common.lua AddComponent("playervision"): the vision colourcube.lua and ambientlighting.lua follow. */
      playervision?: PlayerVision;
      /** The input's action picker: the ghost pushes and pops its action filter on it. */
      playeractionpicker?: Pick<
        import('../../stategraphs/src/playeractionpicker').PlayerActionPicker,
        'PushActionFilter' | 'PopActionFilter'
      >;
      /** player_common.lua master_postinit AddComponent("sleepingbaguser"), on game time. */
      sleepingbaguser?: SleepingBagUser;
      slipperyfeet?: SlipperyFeet;
      /** player_common.lua AddComponent("workmultiplier"). */
      workmultiplier?: WorkMultiplier<PlayerInstance>;
      /** wanda.lua master_postinit AddComponent("positionalwarp") and AddComponent("staffsanity"). */
      positionalwarp?: import('../../componets/src/positionalwarp').PositionalWarp;
      staffsanity?: import('../../componets/src/staffsanity').StaffSanity;
      /** wanda.lua master_postinit AddComponent("oldager"). */
      oldager?: import('../../componets/src/oldager').OldAger;
      /** woodie.lua master_postinit. */
      wereness?: import('../../componets/src/wereness').Wereness;
      wereeater?: import('../../componets/src/wereeater').WereEater<PlayerInstance>;
      tackler?: import('../../componets/src/tackler').Tackler<PlayerInstance>;
      beard?: import('../../componets/src/beard').Beard;
      /** woodie.lua SetWereWorker, while he is a beaver. */
      worker?: import('../../componets/src/worker').Worker;
      /** player_common.lua master_postinit AddComponent("embarker"): moves the player across a platform hop. */
      embarker?: Embarker;
      /** player_common.lua master_postinit AddComponent("skinner"): the base skin and clothing it wears. */
      skinner?: Skinner;
      /** player_common.lua AddComponent("combat"). */
      combat?: import('../../componets/src/combat').Combat;
      /** reader.lua, which ACTIONS.READ reaches on the doer; bound by the scene with the books' world services. */
      reader?: import('../../componets/src/reader').Reader<PlayerInstance, import('./books').BookWorld>;
      /** player_common.lua master_postinit AddComponent("bundler"), bound by the scene with the shared manager. */
      bundler?: import('../../componets/src/bundler').Bundler<
        import('@dontstarve-web/inventory').ItemEntity,
        import('./bundle').BundleContainerInstance,
        import('./bundle').BundleInstance
      >;
      /**
       * player_common.lua AddComponent("locomotor"), constructed before the stategraph: its `locomotor` tag and its
       * configuration. The player's walking is the scene's `locomotor` below, so nothing updates this component.
       */
      locomotor?: LocoMotor;
    };
  /** TheWorld.Map, as ACTIONS.DEPLOY reaches it through the doer while the scene binds one. */
  Map?: import('../../componets/src/deployable').DeployMap;
  /** equippable:Equip(owner): each equipped inst draws on its own slot of the player's sprite. */
  OpenEquipmentView?: import('@dontstarve-web/signals').EquipmentOwner['OpenEquipmentView'];
  /** wortox.lua: CanSoulhop / CanBlinkTo / CanBlinkFromWithMap on the inst, read by ACTIONS.BLINK and BLINK_MAP. */
  CanSoulhop?: () => boolean;
  CanBlinkTo?: (position: THREE.Vector3) => boolean;
  CanBlinkFromWithMap?: (position: THREE.Vector3) => boolean;
  /** PlayerController:GetMapActions sets these while it asks for the map's actions. */
  checkingmapactions?: boolean;
  checkingmapactions_pos?: THREE.Vector3;
  /** wortox.lua inst._freesoulhop_counter */
  get _freesoulhop_counter(): number | undefined {
    return this.wortox?.freeHops.value;
  }
  /** inst:SetStateGraph("SGwilson"). */
  declare sg: WilsonStateGraph;
  /** EntityScript:GetIsWet: the wet tag, else the moisture component's. */
  // conventions-allow instance-method: EntityScript's own method, as temperature.lua calls it on the player
  GetIsWet(): boolean {
    return this.hasTag('wet') || this.components.moisture?.IsWet() === true;
  }
  /** The components installed at Lua 2768-2785, also used by the HUD and stategraph. */
  get stats(): PlayerStats {
    return this.components;
  }
  controllerEnabled = true;
  /** The scene's locomotor, which walks the player; bound by the scene. */
  locomotor?: Locomotor;
  runSpeed = 0;
  motorSpeed?: number;
  currentMotorSpeed = 0;
  /**
   * Physics:SetMotorVel(speed), as the locomotor component calls it. The player moves with the scene's locomotor, so a
   * stop (locomotor:Stop / StopMoving) stops that; the component is not updated, so it never drives the motor forward.
   */
  // conventions-allow instance-method: the engine's Physics:SetMotorVel, which the locomotor component calls on inst.
  setMotorSpeed(speed: number): void {
    if (speed !== 0) {
      throw new Error("The player's locomotor component does not drive its motor");
    }
    this.locomotor?.stop();
  }
  /** Physics:GetMotorSpeed, as slipperyfeet and the surfaces' slippery rates read it. */
  // conventions-allow instance-method: the engine's Physics:GetMotorSpeed, not a Lua local function
  getMotorSpeed(): number {
    return this.currentMotorSpeed;
  }
  wantsToMoveForward = false;
  worldHeading = 0;
  /** wortox.lua master_postinit: the portal hop counters behind inst.TryToPortalHop / FinishPortalHop. */
  wortox?: import('./wortox').Wortox;
  /** player_classified isghostmode (SetGhostMode) drives playervision and the HUD. */
  readonly ghostMode = createSignal(false);
  /** player_common.lua OnPlayerDeath: inst.deathcause, for the skeleton's description. */
  deathcause = 'unknown';
  /** OnRespawnFromGhost: the ghost is resurrecting at what it is attuned to, so losing the attunement has no fx. */
  remoterezsource = false;
  /** OnGotNewAttunement / OnAttunementLost: attuned to a resurrector, as the last attunement fx showed. */
  _isrezattuned = false;
  /** SpawnPrefab: the scene's registry, for what the player's states and death spawn. */
  SpawnPrefab?: (prefab: string, position: THREE.Vector3) => PrefabInstance | undefined;
  /** The scene takes the display of an FX entity that left the player, such as book_fx after its SetParent(nil). */
  mountFx?: (display: PrefabDisplay) => void;
  /** inst.HUD, set by the front end while the player has one. */
  HUD?: PopupInst['HUD'] & {
    Show(): void;
    Hide(): void;
    /** HUD.controls: inventory:Hide() / Show() hide and show crafting and the inventory bar. */
    controls?: { HideCraftingAndInventory(): void; ShowCraftingAndInventory(): void };
  };
  /** bernie_active.lua / berniebigbrain.lua: the big Bernies this player leads, and the brief block after one grows. */
  bigbernies?: Set<object>;
  blockbigbernies?: EntityTask;
  /** inst:ScreenFade(isfadein, time) / inst:SnapCamera(), bound by the front end while it shows this player. */
  ScreenFade?: (isfadein: boolean, time: number) => void;
  SnapCamera?: () => void;
  /** inst.Light:Enable(enabled) while the player is a ghost. */
  EnableGhostLight!: (enabled: boolean) => void;
  /** inst:ShowHUD(show) */
  ShowHUD!: (show: boolean) => void;
  /** inst:ShakeCamera(mode, duration, speed, scale, source_or_pt, maxDist) */
  ShakeCamera!: (
    mode: CameraShakeMode,
    duration: number,
    speed: number,
    scale: number,
    source_or_pt?: PrefabInstance | ReadonlyVector3,
    maxDist?: number,
  ) => void;
  /** inst:ShowPopUp(popup, show, ...) */
  ShowPopUp!: (popup: PopupManagerWidget, show: boolean, target?: object) => void;
  /** The emote SGwilson's emote state is playing, with the art it was chosen with. */
  emote: ActiveEmote | null = null;
  /** The archive and dynamic builds the player's display loads. */
  resources!: SpriteResources;
  /** What the player draws its equipment with; the player's OpenEquipmentView gives each equipped inst a slot of it. */
  equipmentAssets!: GroundItemAssets;
  hatAssets!: HatEquipmentAssets;
  equipmentPresentation!: EquipmentPresentation;
  /** The book reading FX the player's states spawn, on their own frame clock. */
  bookFx!: BookFxController;
  /** SGwilson's soul hop, death and fishing reach the application through these while they are bound. */
  soulHopHost?: WilsonSoulHopHost;
  deathHost?: WilsonDeathHost;
  fishingHost?: WilsonFishingHost;
}

/** The player inst once the application has given it its inventory, as it is whenever it acts. */
export type PlayerWithInventory = PlayerInstance & { readonly components: { readonly inventory: InventoryStore } };
export function hasPlayerInventory(inst: PlayerInstance): inst is PlayerWithInventory {
  return inst.components.inventory !== undefined;
}

/** Lua 443-452: `local function OnGotNewAttunement`. */
function OnGotNewAttunement(inst: PlayerInstance, data: { readonly proxy: AttunableProxy }): void {
  // Can safely assume we are attuned if we just "got" an attunement
  if (
    !inst._isrezattuned &&
    (data.proxy.IsAttunableType('remoteresurrector') || data.proxy.IsAttunableType('gravestoneresurrector'))
  ) {
    inst.worldServices?.fx?.attach?.('attune_out_fx', { parent: inst });
    inst._isrezattuned = true;
  }
}

/** Lua 454-470: `local function OnAttunementLost`. */
function OnAttunementLost(inst: PlayerInstance, data: { readonly proxy: AttunableProxy }): void {
  const attuner = inst.components.attuner!;
  // Cannot assume that we are no longer attuned to a type when we lose a single attunement!
  if (
    (inst._isrezattuned &&
      data.proxy.IsAttunableType('remoteresurrector') &&
      !attuner.HasAttunement('remoteresurrector')) ||
    (data.proxy.IsAttunableType('gravestoneresurrector') && !attuner.HasAttunement('gravestoneresurrector'))
  ) {
    // remoterezsource flag means we're currently performing remote resurrection, so we will lose attunement in the
    // process, but we don't really want an fx!
    if (!inst.remoterezsource) {
      const fx = inst.hasTag('playerghost') ? 'attune_ghost_in_fx' : 'attune_in_fx';
      inst.worldServices?.fx?.attach?.(fx, { parent: inst });
    }
    inst._isrezattuned = false;
  }
}

// Lua 843-868
export function OnPlayerJoined(inst: PlayerInstance) {
  inst.worldServices?.worldEvents?.emit('ms_playerjoined', inst);
  // Lua 863-866: loading an attunement above has no fx.
  inst.ListenForEvent('gotnewattunement', OnGotNewAttunement);
  inst.ListenForEvent('attunementlost', OnAttunementLost);
  const attuner = inst.components.attuner!;
  inst._isrezattuned = attuner.HasAttunement('remoteresurrector') || attuner.HasAttunement('gravestoneresurrector');
}

/** Lua 1213-1253: `local function OnSave`. */
function OnSave(inst: PlayerInstance, data: EntityPersistData): void {
  // Lua 1214: data.is_ghost = inst:HasTag("playerghost") or nil
  if (inst.hasTag('playerghost')) {
    data.is_ghost = true;
  } else {
    delete data.is_ghost;
  }
  // Not ported (Lua 1217-1217): shard migration is stored separately.
  //   data.migration = inst.migration
  // Not ported (Lua 1221-1248): sleeping items, event skins, wormlight, death coordinates and console progress.
  //   if inst._sleepinghandsitem ~= nil then
  //       data.sleepinghandsitem = inst._sleepinghandsitem:GetSaveRecord()
  //   end
  //   if inst._sleepingactiveitem ~= nil then
  //       data.sleepingactiveitem = inst._sleepingactiveitem:GetSaveRecord()
  //   end
  //   if inst.yotb_skins_sets then
  //       data.yotb_skins_sets = inst.yotb_skins_sets:value()
  //   end
  //   if inst.wormlight ~= nil then
  //       data.wormlight = inst.wormlight:GetSaveRecord()
  //   end
  //   if inst.last_death_position ~= nil then
  //       data.death_posx = inst.last_death_position.x
  //       data.death_posy = inst.last_death_position.y
  //       data.death_posz = inst.last_death_position.z
  //       data.death_shardid = inst.last_death_shardid
  //   end
  //   if IsConsole() then
  //       TheGameService:NotifyProgress("flush",inst.components.age:GetDisplayAgeInDays(), inst.userid)
  //       TheGameService:NotifyProgress("dayssaved",inst.components.age:GetDisplayAgeInDays(), inst.userid)
  //   end
  // Lua 1250-1252
  if (inst._OnSave !== undefined) {
    inst._OnSave(inst, data);
  }
}

/** Lua 1255-1263: `local function OnPreLoad`. */
function OnPreLoad(inst: PlayerInstance, data: EntityPersistData): void {
  // Not ported (Lua 1257-1258): the shard loader handles migration before creating the player.
  //   inst.migration = data ~= nil and data.migration or nil
  //   inst.migrationpets = inst.migration ~= nil and {} or nil
  // Lua 1260-1262
  if (inst._OnPreLoad !== undefined) {
    inst._OnPreLoad(inst, data);
  }
}

/** Lua 1265-1355: `local function OnLoad`. */
function OnLoad(inst: PlayerInstance, data: EntityPersistData): void {
  // Lua 1267-1269
  delete inst.OnNewSpawn;
  delete inst._OnNewSpawn;
  delete inst.starting_inventory;
  // Lua 1270
  if (data !== undefined) {
    // Lua 1271
    if (data.is_ghost) {
      // Not ported (Lua 1272-1275): death position across shards.
      //   if data.death_posx ~= nil and data.death_posy ~= nil and data.death_posz ~= nil then
      //       inst.last_death_position = Vector3(data.death_posx, data.death_posy, data.death_posz)
      //       inst.last_death_shardid = data.death_shardid
      //   end
      // Lua 1277
      OnMakePlayerGhost(inst, { loading: true });
    }
    // Not ported (Lua 1281-1316): sleeping item records, wormlight and special events.
    //   if data.sleepinghandsitem ~= nil then
    //       local item = SpawnSaveRecord(data.sleepinghandsitem)
    //       if item ~= nil then
    //           inst.components.inventory.silentfull = true
    //           inst.components.inventory:Equip(item)
    //           inst.components.inventory.silentfull = false
    //       end
    //   end
    //   if data.sleepingactiveitem ~= nil then
    //       local item = SpawnSaveRecord(data.sleepingactiveitem)
    //       if item ~= nil then
    //           inst.components.inventory.silentfull = true
    //           inst.components.inventory:GiveItem(item)
    //           inst.components.inventory.silentfull = false
    //       end
    //   end
    //   if data.wormlight ~= nil and inst.wormlight == nil then
    //       local wormlight = SpawnSaveRecord(data.wormlight)
    //       if wormlight ~= nil and wormlight.components.spell ~= nil then
    //           wormlight.components.spell:SetTarget(inst)
    //           if wormlight:IsValid() then
    //               if wormlight.components.spell.target == nil then
    //                   wormlight:Remove()
    //               else
    //                   wormlight.components.spell:ResumeSpell()
    //               end
    //           end
    //       end
    //   end
    //   if data.yotb_skins_sets and IsSpecialEventActive(SPECIAL_EVENTS.YOTB) then
    //       inst.yotb_skins_sets:set(data.yotb_skins_sets)
    //   end
  }
  // Not ported (Lua 1319-1321): console progress.
  //   if IsConsole() then
  //       TheGameService:NotifyProgress("dayssaved",inst.components.age:GetDisplayAgeInDays(), inst.userid)
  //   end
  // Lua 1323-1325
  if (inst._OnLoad !== undefined) {
    inst._OnLoad(inst, data);
  }
  // Not ported (Lua 1327-1354): post-load drowning and floater checks.
  //   inst:DoTaskInTime(0, function()
  //       local item = inst.components.inventory:GetEquippedItem(EQUIPSLOTS.HANDS)
  //       local playerfloater = item and item.components.playerfloater
  //       if inst.components.drownable ~= nil and inst.components.drownable.enabled ~= false then
  //           local my_x, my_y, my_z = inst.Transform:GetWorldPosition()
  //           if not TheWorld.Map:IsPassableAtPoint(my_x, my_y, my_z) then
  //               if playerfloater then
  //                   playerfloater = nil --clear this so it doens't get reset below
  //                   inst.sg:GoToState("float")
  //               else
  //                   for k, v in pairs(Ents) do
  //                       if v:HasTag("multiplayer_portal") then
  //                           inst.Transform:SetPosition(v.Transform:GetWorldPosition())
  //                           inst:SnapCamera()
  //                           break
  //                       end
  //                   end
  //               end
  //           end
  //       end
  //       if playerfloater then
  //           playerfloater:Reset(inst)
  //       end
  //   end)
}

/** Lua 1480-1502: `local function OnNewSpawn`. */
function OnNewSpawn(inst: PlayerWithInventory, starting_item_skins?: Readonly<Record<string, string>>) {
  // Lua 1481
  GivePlayerStartingItems(inst, inst.starting_inventory, starting_item_skins);
  // Not ported (Lua 1483-1492): the local player enters here on reroll, after the initial spawn.
  //   if TheWorld.components.playerspawner ~= nil and TheWorld.components.playerspawner:IsPlayersInitialSpawn(inst) then
  //       local extra_starting_items = TUNING.EXTRA_STARTING_ITEMS[TheWorld.state.season]
  //       if extra_starting_items ~= nil and TheWorld.state.cycles >= TUNING.EXTRA_STARTING_ITEMS_MIN_DAYS then
  //           ex_fns.GivePlayerStartingItems(inst, extra_starting_items, starting_item_skins)
  //       end
  //       local seasonal_starting_items = TUNING.SEASONAL_STARTING_ITEMS[TheWorld.state.season]
  //       if seasonal_starting_items ~= nil and TheWorld.state.cycles > TheWorld.state.elapseddaysinseason then
  //           ex_fns.GivePlayerStartingItems(inst, seasonal_starting_items, starting_item_skins)
  //       end
  //   end
  // Lua 1494-1497
  if (inst._OnNewSpawn !== undefined) {
    inst._OnNewSpawn(inst);
    delete inst._OnNewSpawn;
  }
  // Lua 1498-1500
  delete inst.OnNewSpawn;
  delete inst.starting_inventory;
  inst.worldServices?.worldEvents?.emit('ms_newplayerspawned', inst);
}

export interface RerollData {
  age?: AgeSave;
  builder?: { buffered_builds: ReturnType<InventoryStore['exportSaved']>['bufferedBuilds'] };
  curses: Record<string, never>;
}

// Lua 1837-1863
function SaveForReroll(inst: PlayerInstance): RerollData {
  // Not ported (Lua 1840-1852): no curseditem. inst.components.inventory:ForEachItem(...)
  const curses = {};
  return {
    age: inst.components.age?.OnSave(),
    builder: inst.components.inventory
      ? { buffered_builds: inst.components.inventory.exportSaved().bufferedBuilds }
      : undefined,
    // Not ported (Lua 1857-1859): no petleash, MapExplorer or seamlessplayerswapper.
    // petleash = inst.components.petleash ~= nil and inst.components.petleash:OnSave() or nil
    curses,
  };
}
// Lua 1865-1889
function LoadForReroll(inst: PlayerInstance, data: RerollData): void {
  if (data.age) {
    inst.components.age?.OnLoad(data.age);
  }
  if (data.builder) {
    inst.components.inventory?.LoadBufferedBuilds(data.builder.buffered_builds);
  }
  // Not ported (Lua 1872-1888): no petleash, maps, seamless swapper or cursed items.
  // if data.curses then for curse,num in pairs(data.curses) do ... end end
}

export function playerInst(model: THREE.Object3D): PlayerInstance {
  const instance = prefabInstance(model);
  if (!(instance instanceof PlayerInstance)) {
    throw new Error('Expected a player instance');
  }
  return instance;
}

export interface PlayerPrefabOptions {
  /** The owner's authoritative sanity ratio; standalone previews default to full sanity. */
  sanityPercent?: ReadonlySignal<number>;
  /** TheWorld.Map's topology lookup for the player's areaaware. */
  areaaware?: AreaAwareWorld;
}

/**
 * locomotor.lua GetSpeedMultiplier for the player: the product of its equipped items' walkspeedmult, times the
 * temporary ground multiplier (a honey trail) or else the locomotor's groundspeedmultiplier (creep). External speed
 * multipliers, the rider's saddle, mightiness and throttle are not ported.
 */
export function GetSpeedMultiplier(inst: PlayerInstance): number {
  let mult = inst.components.locomotor?.TempGroundSpeedMultiplier() ?? inst.locomotor?.groundspeedmultiplier ?? 1;
  const inventory = inst.components.inventory;
  for (const kind of ['hand', 'body', 'head'] as const) {
    mult *= inventory?.GetEquippedItem(kind)?.components.equippable?.GetWalkSpeedMult() ?? 1;
  }
  return mult;
}

/** player_common_extensions.lua GetHopDistance: shorter when slowed, farther when sped up, in DST units. */
function GetHopDistance(speed_mult: number): number {
  // TUNING.WILSON_HOP_DISTANCE_SHORT / WILSON_HOP_DISTANCE_FAR / WILSON_HOP_DISTANCE
  return speed_mult < 0.8 ? 2.5 : speed_mult >= 1.2 ? 6 : 4;
}

/**
 * Whether the world's limits, which have no bodies here, let the player's collision mask reach the point: the platforms'
 * player collision (BOAT_LIMITS) and the shore (LAND_OCEAN_LIMITS). A ghost's mask holds neither where the world has an
 * ocean, so it floats over the water and off a boat; the void stops everyone.
 */
export function PlayerLimitsAllow(
  inst: PlayerInstance,
  turf: Pick<TurfMap, 'IsPassableAtPoint' | 'IsOceanTileAtPoint'>,
  x: number,
  z: number,
): boolean {
  const mask = inst.physics.json.value!.mask;
  const crossesShore = (mask & COLLISION.LAND_OCEAN_LIMITS) === 0;
  if (crossesShore && turf.IsOceanTileAtPoint(x, 0, z)) {
    return true;
  }
  const platform = inst.GetCurrentPlatform();
  return (
    ((mask & COLLISION.BOAT_LIMITS) === 0 || PlayerCollisionAllows(platform, x, z)) &&
    ((platform !== undefined && !crossesShore) || turf.IsPassableAtPoint(x, 0, z, false, true))
  );
}

/**
 * player_common_extensions.lua ConfigurePlayerLocomotor's platform hopping, on the scene's locomotor that walks the
 * player: SetAllowPlatformHopping(true) (false for a loaded ghost, as ConfigureGhostLocomotor), EnableHopDelay(true) and
 * hop_distance_fn. Returns the unbind.
 */
export function bindPlayerLocomotor(inst: PlayerInstance, locomotor: Locomotor, map: PlatformHopMap): () => void {
  locomotor.SetAllowPlatformHopping(!inst.hasTag('playerghost'));
  locomotor.EnableHopDelay(true);
  locomotor.hop_distance_fn = GetHopDistance;
  return locomotor.BindPlatformHopping(inst, map, () => GetSpeedMultiplier(inst));
}

/** Lua 1625-1656: `fns.ShakeCamera`. */
export function fns_ShakeCamera(
  inst: PlayerInstance,
  mode: CameraShakeMode,
  duration: number,
  speed: number,
  scale: number,
  source_or_pt?: PrefabInstance | ReadonlyVector3,
  maxDist?: number,
): void {
  // Lua 1626: maxDist is in DST units.
  if (source_or_pt !== undefined && maxDist !== undefined) {
    // Lua 1627
    const distSq =
      source_or_pt instanceof PrefabInstance
        ? inst.GetDistanceSqToInst(source_or_pt)
        : inst.GetDistanceSqToPoint(source_or_pt);
    // Lua 1628
    const k = Math.max(0, Math.min(1, distSq / dstUnitsToWorld(maxDist) ** 2));
    // Lua 1629: easing.outQuad(k, scale, -scale, 1)
    scale = scale - scale * k * (2 - k);
  }

  // Lua 1632: --normalize for net_byte
  // Lua 1633
  duration = Math.floor((duration >= 16 ? 16 : duration) * 16 + 0.5) - 1;
  // Lua 1634
  speed = Math.floor((speed >= 1 ? 1 : speed) * 256 + 0.5) - 1;
  // Lua 1635
  scale = Math.floor((scale >= 8 ? 8 : scale) * 32 + 0.5) - 1;

  // Lua 1637
  if (scale > 0 && speed > 0 && duration > 0) {
    // Not ported (Lua 1638-1646): player_classified's camerashake netvars, which only a client reads.
    //   if TheWorld.ismastersim then
    //       inst.player_classified.camerashakemode:set_local(mode)
    //       inst.player_classified.camerashakemode:set(mode)
    //       inst.player_classified.camerashaketime:set(duration)
    //       inst.player_classified.camerashakespeed:set(speed)
    //       inst.player_classified.camerashakescale:set(scale)
    //   end
    // Lua 1647
    if (inst.HUD !== undefined) {
      // Lua 1648-1653
      inst.worldServices?.TheCamera?.Shake?.(mode, (duration + 1) / 16, (speed + 1) / 256, (scale + 1) / 32);
    }
  }
}

/** Lua 1555-1559: `fns.ShowHUD`. The local HUD receives the classified event directly. */
export function fns_ShowHUD(inst: PlayerInstance, show: boolean): void {
  if (show) {
    inst.HUD?.Show();
  } else {
    inst.HUD?.Hide();
  }
}

/** player_common.lua fns.ShowPopUp, assigned to inst.ShowPopUp in master_postinit; the RPC to the client calls popup.fn. */
export function ShowPopUp(inst: PlayerInstance, popup: PopupManagerWidget, show: boolean, target?: object): void {
  popup.fn(inst, show, target);
}

/** Movement input: walking or running cancels an emote. */
export function startMovement(inst: PlayerInstance, state: WilsonMovementState): void {
  if (state !== 'idle' && inst.emote !== null) {
    cancelEmote(inst);
  }
  inst.sg.requestMovement(state);
}

function startOneShot(inst: PlayerInstance, state: WilsonOneShotState): void {
  cancelEmote(inst);
  inst.sg.requestOneShot(state);
}

export function playPickup(inst: PlayerInstance): void {
  startOneShot(inst, 'pickup');
}

/** ACTIONS.DROP: doshortaction performs the drop on its frame 6; onCancel runs if the action never performs. */
export function playDrop(inst: PlayerInstance, onDrop: () => boolean, onCancel?: () => void): boolean {
  if (inst.sg.hasStateTag('busy')) {
    return false;
  }
  cancelEmote(inst);
  const action: PlayerAction<WilsonAction> = new BufferedAction('DROP', onDrop);
  const stop = inst.ListenForEvent('actionfailed', (_inst, data) => {
    if (data.action === action) {
      stop();
      onCancel?.();
    }
  });
  action.addSuccessAction(stop);
  if (inst.sg.pushBufferedAction(action)) {
    return true;
  }
  stop();
  return false;
}

/**
 * builder:MakeRecipe for a recipe without a placer: the BUILD action runs SGwilson's dolongaction, whose timeout performs
 * `onBuild` (builder:DoBuild), which checks the ingredients again.
 */
export function playBuild(inst: PlayerInstance, onBuild: () => boolean): boolean {
  if (inst.sg.hasAnyStateTag('drowning', 'falling', 'floating', 'nointerrupt', 'nopredict', 'pausepredict')) {
    return false;
  }
  cancelEmote(inst);
  return inst.sg.pushBufferedAction(new BufferedAction('BUILD', onBuild));
}

/** Wortox's soul hop while its skill is bound; unbinding cancels a pending hop and clears the portal tint. */
export function bindSoulHop(inst: PlayerInstance, host: Omit<WilsonSoulHopHost, 'setTint'> | undefined): void {
  if (!host) {
    inst.sg.cancelAction('BLINK');
    inst.sg.cancelAction('BLINK_MAP');
    setTint(inst, 0);
  }
  inst.soulHopHost = host && { ...host, setTint: value => setTint(inst, value) };
}

/** Wortox's additive portal tint is a per-instance appearance declaration. */
function setTint(inst: PlayerInstance, amount: number): void {
  inst.sprite.setTint({ colour: [154 / 255, 23 / 255, 19 / 255], amount });
}

/** Movement input while asleep: the locomote event wakes the sleeper. */
export function wakeFromBed(inst: PlayerInstance): void {
  inst.sg.pushLocomote();
}

export function playEmote(inst: PlayerInstance, id: EmoteName): boolean {
  const definition: EmoteDefinition | undefined = EMOTES[id];
  // SGwilson.lua EventHandler("emote"): data.beaver, data.moose or data.goose for a were form.
  if (!definition || !inst.sg.canEmote() || (inst.hasTag('wereplayer') && !definition.were)) {
    return false;
  }
  cancelEmote(inst);
  inst.emote = {
    id,
    clips: definition.variants[Math.floor(Math.random() * definition.variants.length)],
    loop: definition.loop === true,
  };
  if (!inst.sg.requestEmote(inst.emote.clips, inst.emote.loop)) {
    inst.emote = null;
    return false;
  }
  return true;
}

export function cancelEmote(inst: PlayerInstance): void {
  inst.sg.cancelEmote();
  inst.emote = null;
}

/** constants.lua PICKUPSOUNDS. NONE has no sound. */
const PICKUPSOUNDS = new Map<string, SoundEventPath>([
  ['wood', 'aqol/new_test/wood'],
  ['gem', 'aqol/new_test/gem'],
  ['cloth', 'aqol/new_test/cloth'],
  ['metal', 'aqol/new_test/metal'],
  ['rock', 'aqol/new_test/rock'],
  ['vegetation_firm', 'aqol/new_test/vegetation_firm'],
  ['vegetation_grassy', 'aqol/new_test/vegetation_grassy'],
  ['squidgy', 'aqol/new_test/squidgy'],
  ['grainy', 'aqol/new_test/grainy'],
  ['paper', 'aqol/new_test/paper'],
  ['DEFAULT_FALLBACK', 'dontstarve/HUD/collect_resource'],
]);

/** Lua 478-486: `local function OnGotNewItem`. */
function OnGotNewItem(inst: PlayerInstance, data: EntityEventData['gotnewitem']): void {
  // Lua 479. The local inventory supplies a SlotAddress for every destination.
  if (data.slot != null) {
    // Lua 480-484
    const sound = PICKUPSOUNDS.get(data.item.pickupsound ?? 'DEFAULT_FALLBACK');
    if (sound) {
      inst.SoundEmitter.PlaySound(sound);
    }
  }
}

/**
 * player_common.lua OnActionFailed (Lua 518-532). Not ported: the line for a failure without a reason, as the project also
 * fails an action that was cancelled.
 */
function OnActionFailed(inst: PlayerInstance, data: EntityEventData['actionfailed']): void {
  if (data.reason === undefined) {
    return;
  }
  const script = GetActionFailString(inst, data.action.action, data.reason);
  if (script !== undefined) {
    inst.components.talker?.Say(script);
  }
}

/** Lua 582-585: `fns.OnChangeArea`. */
function fns_OnChangeArea(inst: PlayerInstance, area: EntityEventData['changearea']): void {
  // Lua 583-584
  const enable_lunacy = area?.tags?.includes('lunacyarea') === true;
  inst.stats.sanity.EnableLunacy(enable_lunacy, 'lunacyarea');
}

/** Lua 652-657: `local function RegisterActivePlayerEventListeners`. */
function RegisterActivePlayerEventListeners(inst: PlayerInstance): void {
  // Not ported (Lua 654-654): deprecated mod interface.
  //   inst._PICKUPSOUNDS = PICKUPSOUNDS
  // Lua 655
  inst.ListenForEvent('gotnewitem', OnGotNewItem);
  // Not ported (Lua 656-656): equipment audio.
  //   inst:ListenForEvent("equip", OnEquip)
}

/** Lua 665-716: `local function RegisterMasterEventListeners`. */
function RegisterMasterEventListeners(inst: PlayerInstance): void {
  // Lua 666
  inst.ListenForEvent('itemranout', fns_OnItemRanOut);
  // Lua 667
  inst.ListenForEvent('umbrellaranout', fns_OnUmbrellaRanOut);
  // Not ported (Lua 668-670): other breakage, audio and registry callbacks.
  //   inst:ListenForEvent("armorbroke", fns.ArmorBroke)
  //   inst:ListenForEvent("picksomething", OnPickSomething)
  //   inst:ListenForEvent("dropitem", OnDropItem)
  // Lua 671
  inst.ListenForEvent('actionfailed', OnActionFailed);
  // Not ported (Lua 672-695): other speech, combat and registry callbacks.
  //   inst:ListenForEvent("wonteatfood", OnWontEatFood)
  //   inst:ListenForEvent("working", DropWetTool)
  //   inst:ListenForEvent("onstartedfire", OnStartedFire)
  //   inst:ListenForEvent("onattackother", OnAttackOther)
  //   inst:ListenForEvent("onareaattackother", OnAreaAttackOther)
  //   inst:ListenForEvent("killed", OnKilled)
  //   inst:ListenForEvent("learncookbookrecipe", ex_fns.OnLearnCookbookRecipe)
  //   inst:ListenForEvent("learncookbookstats", ex_fns.OnLearnCookbookStats)
  //   inst:ListenForEvent("oneat", ex_fns.OnEat)
  //   inst:ListenForEvent("learnplantstage", ex_fns.OnLearnPlantStage)
  //   inst:ListenForEvent("learnfertilizer", ex_fns.OnLearnFertilizer)
  //   inst:ListenForEvent("takeoversizedpicture", ex_fns.OnTakeOversizedPicture)
  // Lua 698
  inst.ListenForEvent('changearea', fns_OnChangeArea);
  // Not ported (Lua 699-715): other enlightenment, stage and character events.
  //   inst:ListenForEvent("stormlevel", fns.OnStormLevelChanged)
  //   inst:ListenForEvent("on_RIFT_MOON_tile", fns.OnRiftMoonTile)
  //   inst:ListenForEvent("on_LUNAR_MARSH_tile", fns.OnRiftMoonTile)
  //   inst:WatchWorldState("isnight", fns.OnAlterNight)
  //   inst:WatchWorldState("isalterawake", fns.OnAlterNight)
  //   inst:WatchWorldState("isfullmoon", fns.OnFullMoonEnlightenment)
  //   inst:ListenForEvent("murdered", ex_fns.OnMurderCheckForFishRepel)
  //   inst:ListenForEvent("onstage", ex_fns.OnOnStageEvent)
  //   inst:ListenForEvent("startstageacting", ex_fns.StartStageActing)
  //   inst:ListenForEvent("stopstageacting", ex_fns.StopStageActing)
  //   inst:ListenForEvent("ms_closepopups", ex_fns.OnClosePopups)
}

/** Lua 1163-1208: `local function OnRemoveEntity`. */
function OnRemoveEntity(inst: PlayerInstance): void {
  // Not ported (Lua 1164-1197): the application owns player registration and there is no network classified.
  //   if inst.jointask ~= nil then
  //   inst.jointask:Cancel()
  //   end
  //   if inst.player_classified ~= nil then
  //   if TheWorld.ismastersim then
  //   inst.player_classified:Remove()
  //   inst.player_classified = nil
  //   inst.Network:RemoveUserFlag(
  //   USERFLAGS.CHARACTER_STATE_1 +
  //   USERFLAGS.CHARACTER_STATE_2 +
  //   USERFLAGS.CHARACTER_STATE_3 +
  //   (inst.ghostenabled and USERFLAGS.IS_GHOST or 0)
  //   )
  //   else
  //   inst.player_classified._parent = nil
  //   inst:RemoveEventCallback("onremove", inst.ondetachclassified, inst.player_classified)
  //   inst:DetachClassified()
  //   end
  //   end
  //   table.removearrayvalue(AllPlayers, inst)
  //   TheWorld:PushEvent("playerexited", inst)
  //   if TheWorld.ismastersim then
  //   TheWorld:PushEvent("ms_playerleft", inst)
  //   TheNet:SetIsClientInWorld(inst.userid, false)
  //   end
  // Not ported (Lua 1199-1207): the application releases the HUD and entity removal unregisters listeners.
  //   if inst.HUD ~= nil then
  //   DeactivateHUD(inst)
  //   end
  //   if inst == ThePlayer then
  //   UnregisterActivePlayerEventListeners(inst)
  //   RemoveActivePlayerComponents(inst)
  //   DeactivatePlayer(inst)
  //   end
  // Entity removal already ended attached children; detached book effects end here.
  inst.bookFx.dispose();
}

/** The display's art caches go with the player's display. */
function releasePlayerAssets(inst: PlayerInstance): void {
  inst.equipmentAssets.dispose();
  inst.hatAssets.dispose();
  inst.resources.dispose();
}

/** The emote ends with any state but emote's own. */
function OnNewState(inst: PlayerInstance, data: EntityEventData['newstate']): void {
  if (data.statename !== 'emote') {
    inst.emote = null;
  }
}

/** player_common.lua: MakeCharacterPhysics(inst, 75, .5), in DST units. */
export const PLAYER_PHYSICS_RADIUS = 0.5;
/** The player's collider radius in world units; UI anchored to the player scales from this. */
export const PLAYER_COLLIDER_RADIUS = PLAYER_PHYSICS_RADIUS * WORLD_SCALE;

export type PlayerPostInit = (inst: PlayerInstance) => void;
/** The prefab MakePlayerCharacter returns: `world` receives the player's body; Physics:Teleport after moving the model places it there. */
export type PlayerPrefabFn = (assetBaseUrl: string, world: CANNON.World, options?: PlayerPrefabOptions) => PlayerPrefab;

/** Lua 1980-2984: `local function MakePlayerCharacter`. */
export function MakePlayerCharacter(
  name: string,
  customprefabs: readonly string[] | undefined,
  customassets: readonly string[] | undefined,
  common_postinit?: PlayerPostInit,
  master_postinit?: PlayerPostInit,
  starting_inventory?: readonly string[],
): PlayerPrefabFn {
  // Lua 1981-2202. ANIM archives used by the supported states.
  // Multiple emotes share an archive. Each clip must resolve to one archive.
  const assets = new Set(PLAYER_ANIMATION_ARCHIVES);
  // Not ported (Lua 2204-2270): the registry supplies prefab dependencies without preloading them.
  //   local prefabs =
  //   {
  //       "brokentool",
  //       "frostbreath",
  //       "mining_fx",
  //       "mining_ice_fx",
  //       "mining_moonglass_fx",
  //       "die_fx",
  //       "ghost_transform_overlay_fx",
  //       "attune_out_fx",
  //       "attune_in_fx",
  //       "attune_ghost_in_fx",
  //       "staff_castinglight",
  //       "staff_castinglight_small",
  //       "staffcastfx",
  //       "staffcastfx_mount",
  //       "emote_fx",
  //       "tears",
  //       "shock_fx",
  //       "splash",
  //       "splash_sink",
  //       "globalmapiconnamed",
  //       "lavaarena_player_revive_from_corpse_fx",
  //       "superjump_fx",
  //       "washashore_puddle_fx",
  //       "spawnprotectionbuff",
  //       "battreefx",
  //       "impact",
  //       "ghostvision_buff",
  //       "elixir_player_forcefield",
  //       "player_float_hop_water_fx",
  //       "player_hotspring_water_fx",
  //       "ocean_splash_swim1",
  //       "ocean_splash_swim2",
  //       "round_puff_fx_sm",
  //       "player_classified",
  //       "inventory_classified",
  //       "wonkey",
  //       "spellbookcooldown",
  //   }
  //   if starting_inventory ~= nil or customprefabs ~= nil then
  //       local prefabs_cache = {}
  //       for i, v in ipairs(prefabs) do
  //           prefabs_cache[v] = true
  //       end
  //       if starting_inventory ~= nil then
  //           for i, v in ipairs(starting_inventory) do
  //               if not prefabs_cache[v] then
  //                   table.insert(prefabs, v)
  //                   prefabs_cache[v] = true
  //               end
  //           end
  //       end
  //       if customprefabs ~= nil then
  //           for i, v in ipairs(customprefabs) do
  //               if not prefabs_cache[v] then
  //                   table.insert(prefabs, v)
  //                   prefabs_cache[v] = true
  //               end
  //           end
  //       end
  //   end
  void customprefabs;
  // Lua 2272-2276
  if (customassets) {
    for (const asset of customassets) {
      assets.add(asset);
    }
  }
  const animationArchives = [...assets];
  // Lua 2983: return Prefab(name, fn, assets, prefabs)
  return (assetBaseUrl, world, options = {}) => {
    const inst = fn(
      name,
      animationArchives,
      common_postinit,
      master_postinit,
      starting_inventory,
      assetBaseUrl,
      options,
    );
    return bindPlayerPrefab(inst, animationArchives, world);
  };
}

/** Lua 2278-2314: `local function SetInstanceFunctions`. */
function SetInstanceFunctions(inst: PlayerInstance): void {
  // Not ported (Lua 2280-2281): no network classified.
  //   inst.AttachClassified = AttachClassified
  //   inst.DetachClassified = DetachClassified
  // Lua 2282
  inst.OnRemoveEntity = OnRemoveEntity;
  // Not ported (Lua 2283-2313): client queries, network controls and effects outside the local player interface.
  //   inst.CanExamine = nil
  //   inst.ActionStringOverride = nil
  //   inst.CanUseTouchStone = CanUseTouchStone
  //   inst.GetTemperature = GetTemperature
  //   inst.IsFreezing = IsFreezing
  //   inst.IsOverheating = IsOverheating
  //   inst.GetMoisture = GetMoisture
  //   inst.GetMaxMoisture = GetMaxMoisture
  //   inst.GetMoistureRateScale = GetMoistureRateScale
  //   inst.GetStormLevel = GetStormLevel
  //   inst.IsInMiasma = fns.IsInMiasma
  //   inst.IsInAnyStormOrCloud = fns.IsInAnyStormOrCloud
  //   inst.IsCarefulWalking = IsCarefulWalking
  //   inst.IsChannelCasting = fns.IsChannelCasting
  //   inst.IsChannelCastingItem = fns.IsChannelCastingItem
  //   inst.IsTeetering = fns.IsTeetering
  //   inst.EnableMovementPrediction = EnableMovementPrediction
  //   inst.EnableBoatCamera = fns.EnableBoatCamera
  //   inst.EnableTargetLocking = ex_fns.EnableTargetLocking
  // Lua 2302
  inst.ShakeCamera = (mode, duration, speed, scale, source_or_pt, maxDist) =>
    fns_ShakeCamera(inst, mode, duration, speed, scale, source_or_pt, maxDist);
  // Not ported (Lua 2303-2313).
  //   inst.SetGhostMode = SetGhostMode
  //   inst.IsActionsVisible = IsActionsVisible
  //   inst.CanSeeTileOnMiniMap = ex_fns.CanSeeTileOnMiniMap
  //   inst.CanSeePointOnMiniMap = ex_fns.CanSeePointOnMiniMap
  //   inst.GetSeeableTilePercent = ex_fns.GetSeeableTilePercent
  //   inst.MakeGenericCommander = ex_fns.MakeGenericCommander
  //   inst.CommandWheelAllowsGameplay = ex_fns.CommandWheelAllowsGameplay
  //   inst.SetFreezingEffectBlockModifier = SetFreezingEffectBlockModifier
  //   inst.SetOverheatingEffectBlockModifier = SetOverheatingEffectBlockModifier
  //   inst.IsFreezingEffectBlocked = IsFreezingEffectBlocked
  //   inst.IsOverheatingEffectBlocked = IsOverheatingEffectBlocked
}

/** Lua 2411-2981: `local function fn`. */
function fn(
  name: string,
  animationArchives: readonly string[],
  common_postinit: PlayerPostInit | undefined,
  master_postinit: PlayerPostInit | undefined,
  starting_inventory: readonly string[] | undefined,
  assetBaseUrl: string,
  options: PlayerPrefabOptions,
): PlayerInstance {
  // Lua 2412
  const inst = new PlayerInstance(name, new SpriteState({ name: '', none: true, billboard: true }));
  // Not ported (Lua 2414-2414): the application tracks the local player in the world.
  //   table.insert(AllPlayers, inst)
  // Lua 2416-2417. The constructor owns Transform and AnimState.
  const resources = new SpriteResources(assetBaseUrl);
  inst.resources = resources;
  inst.equipmentAssets = new GroundItemAssets();
  inst.hatAssets = new HatEquipmentAssets(assetBaseUrl);
  inst.sprite.setAnimState(inst.AnimState.json, inst.equipmentAssets);
  inst.AnimState.DeclareAnimationAssets(animationArchives, resources.archives);
  // Lua 2418. The local player is the sound listener.
  inst.AddSoundEmitter({ atListener: true });
  // Lua 2419
  inst.AddDynamicShadow();
  // Lua 2420-2421. MiniMapEntity and Light are part of PrefabInstance.
  // Not ported (Lua 2422-2423): LightWatcher and networking.
  //   inst.entity:AddLightWatcher()
  //   inst.entity:AddNetwork()
  // Lua 2425-2427
  inst.SetFourFaced();
  inst.AnimState.SetBank('wilson');
  // Not ported (Lua 2430-2432): debug spawns of restricted characters.
  //   if IsRestrictedCharacter(name) then inst.AnimState:SetBuild("wilson")
  // Lua 2434-2436. The selected character has its dynamic build at spawn.
  inst.AnimState.SetBuild(PlayerBuild(inst));
  inst.AnimState.PlayAnimation('idle');
  // Lua 2438
  SetupBaseSymbolVisibility(inst);
  // Not ported (Lua 2439-2439): extra effect symbol builds are not in the player archives.
  //   ex_fns.SetupOverrideSymbols(inst)
  // Lua 2440
  SetupOverrideBuilds(inst);
  // Lua 2442
  inst.DynamicShadow?.SetSize(1.3, 0.6);

  // Lua 2444: inst.MiniMapEntity:SetIcon(name..".png")
  inst.minimap.SetIcon(name + '.png');
  // Lua 2445: inst.MiniMapEntity:SetPriority(10)
  inst.minimap.SetPriority(10);
  // Lua 2446: inst.MiniMapEntity:SetCanUseCache(false)
  inst.minimap.SetCanUseCache(false);
  // Lua 2447: inst.MiniMapEntity:SetDrawOverFogOfWar(true)
  inst.minimap.SetDrawOverFogOfWar(true);
  // Not ported (Lua 2450-2458): electrocution and light thresholds. Light defaults to disabled.
  //   inst.Light:SetIntensity(.8)
  //   inst.Light:SetRadius(.5)
  //   inst.Light:SetFalloff(.65)
  //   inst.Light:SetColour(255 / 255, 255 / 255, 236 / 255)
  //   inst.Light:Enable(false)
  //   inst.LightWatcher:SetLightThresh(.075)
  //   inst.LightWatcher:SetMinLightThresh(0.61)
  //   inst.LightWatcher:SetDarkThresh(.05)
  // Lua 2460
  MakeCharacterPhysics(inst, 75, PLAYER_PHYSICS_RADIUS);
  // Lua 2462: inst:AddTag("player")
  inst.addTag('player');
  // Lua 2463: inst:AddTag("scarytoprey")
  inst.addTag('scarytoprey');
  // Lua 2464: inst:AddTag("character")
  inst.addTag('character');
  // Lua 2465: inst:AddTag("lightningtarget")
  inst.addTag('lightningtarget');
  // Lua 2466: inst:AddTag(UPGRADETYPES.WATERPLANT.."_upgradeuser")
  inst.addTag('waterplant_upgradeuser');
  // Lua 2467: inst:AddTag(UPGRADETYPES.MAST.."_upgradeuser")
  inst.addTag('mast_upgradeuser');
  // Lua 2468: inst:AddTag(UPGRADETYPES.CHEST.."_upgradeuser")
  inst.addTag('chest_upgradeuser');
  // Lua 2469: inst:AddTag("usesvegetarianequipment")
  inst.addTag('usesvegetarianequipment');
  // Lua 2470: inst:AddTag("ghostlyelixirable")
  inst.addTag('ghostlyelixirable');
  // Lua 2472
  SetInstanceFunctions(inst);
  // Not ported (Lua 2474-2478): footstep overrides and multiplayer colour.
  //   inst.footstepoverridefn = ex_fns.FootstepOverrideFn
  //   inst.foleyoverridefn = ex_fns.FoleyOverrideFn
  //   inst.foleysound = nil
  //   inst.playercolour = DEFAULT_PLAYER_COLOUR
  // Lua 2479. The local survival world enables ghosts.
  inst.ghostenabled = true;
  // Not ported (Lua 2481-2487): corpse game modes.
  //   if GetGameModeProperty("revivable_corpse") then
  //   inst:AddComponent("revivablecorpse")
  //   end
  //   if GetGameModeProperty("spectator_corpse") then
  //   inst:AddComponent("spectatorcorpse")
  //   end
  // Not ported (Lua 2489-2495): the application calls OnPlayerJoined after world binding and reroll.
  //   inst.jointask = inst:DoTaskInTime(0, OnPlayerJoined)
  //   inst:ListenForEvent("setowner", OnSetOwner)
  //   inst:ListenForEvent("local_seamlessplayerswap", fns.LocalSeamlessPlayerSwap)
  //   inst:ListenForEvent("local_seamlessplayerswaptarget", fns.LocalSeamlessPlayerSwapTarget)
  //   inst:ListenForEvent("master_seamlessplayerswap", fns.MasterSeamlessPlayerSwap)
  //   inst:ListenForEvent("master_seamlessplayerswaptarget", fns.MasterSeamlessPlayerSwapTarget)
  //   inst:ListenForEvent("ms_playerreroll", fns.OnPlayerReroll)
  // Not ported (Lua 2497-2501): speech and cold breath are bound separately.
  //   inst:AddComponent("talker")
  //   inst.components.talker:SetOffsetFn(GetTalkerOffset)
  //   inst:AddComponent("frostybreather")
  //   inst.components.frostybreather:SetOffsetFn(GetFrostyBreatherOffset)
  // Lua 2503
  addComponent(inst, 'playervision', PlayerVision);
  // Lua 2504-2505
  if (options.areaaware) {
    // inst:AddComponent("areaaware"); SetUpdateDist(.45).
    const areaaware = addComponent(inst, 'areaaware', AreaAware, options.areaaware);
    areaaware.SetUpdateDist(0.45);
  }

  // Lua 2518
  addComponent(inst, 'attuner', Attuner);
  // Not ported (Lua 2515-2529): additional player abilities, progression and event modes.
  //   inst:AddComponent("playerspeedmult")
  //   inst.components.playerspeedmult:SetSpeedMultCap(2)
  //   inst:AddComponent("playeravatardata")
  //   inst:AddComponent("constructionbuilderuidata")
  //   inst:AddComponent("inkable")
  //   inst:AddComponent("cookbookupdater")
  //   inst:AddComponent("plantregistryupdater")
  //   inst:AddComponent("skilltreeupdater")
  // Lua 2530
  addComponent(inst, 'walkableplatformplayer', WalkablePlatformPlayer);
  // Not ported (Lua 2531-2541):
  //   inst:AddComponent("boatcannonuser")
  //   inst:AddComponent("spellbookcooldowns")
  //   inst:AddComponent("avengingghost")
  //   inst:AddComponent("ghostlyelixirable")
  //   if TheNet:GetServerGameMode() == "lavaarena" then
  //   inst:AddComponent("healthsyncer")
  //   end
  // Lua 2543
  inst.isplayer = true;
  // Not ported (Lua 2545-2545): PvP targeting.
  //   inst.TargetForceAttackOnly = fns.TargetForceAttackOnly
  // Lua 2547-2549
  if (common_postinit !== undefined) {
    common_postinit(inst);
  }
  // Lua 2552: inst:AddTag("trader")
  inst.addTag('trader');
  // Lua 2555: inst:AddTag("debuffable")
  inst.addTag('debuffable');
  // Lua 2558: inst:AddTag("stageactor")
  inst.addTag('stageactor');
  // Lua 2561: inst:AddTag("_health")
  inst.addTag('_health');
  // Lua 2562: inst:AddTag("_hunger")
  inst.addTag('_hunger');
  // Lua 2563: inst:AddTag("_sanity")
  inst.addTag('_sanity');
  // Lua 2564: inst:AddTag("_builder")
  inst.addTag('_builder');
  // Lua 2565: inst:AddTag("_combat")
  inst.addTag('_combat');
  // Lua 2566: inst:AddTag("_moisture")
  inst.addTag('_moisture');
  // Lua 2567: inst:AddTag("_sheltered")
  inst.addTag('_sheltered');
  // Lua 2568: inst:AddTag("_rider")
  inst.addTag('_rider');
  // Lua 2570. The local player already has its userid at creation.
  // Not ported (Lua 2572-2632): network state, events and handshakes in a master-only world.
  //   inst._sharksoundparam = net_float(inst.GUID, "localplayer._sharksoundparam","sharksounddirty")
  //   inst._winters_feast_music = net_event(inst.GUID, "localplayer._winters_feast_music")
  //   inst._hermit_music = net_event(inst.GUID, "localplayer._hermit_music")
  //   inst._underleafcanopy = net_bool(inst.GUID, "localplayer._underleafcanopy","underleafcanopydirty")
  //   inst._lunarportalmax = net_event(inst.GUID, "localplayer._lunarportalmax")
  //   inst._shadowportalmax = net_event(inst.GUID, "localplayer._shadowportalmax")
  //   inst._skilltreeactivatedany = net_event(inst.GUID, "localplayer._skilltreeactivatedany")
  //   inst._wormdigestionsound = net_bool(inst.GUID, "localplayer._wormdigestionsound","wormdigestionsounddirty")
  //   inst._parasiteoverlay = net_bool(inst.GUID, "localplayer._parasiteoverlay","parasiteoverlaydirty")
  //   inst._parasiteoverlay:set(false)
  //   inst._blackout = net_bool(inst.GUID, "localplayer._blackout","blackoutdirty")
  //   inst._blackout:set(false)
  //   inst._buffsymbol = net_hash(inst.GUID, "healthbarbuff._buffsymbol", "healthbarbuffsymboldirty")
  //   inst._buffsymbol:set(0)
  //   if IsSpecialEventActive(SPECIAL_EVENTS.YOTB) then
  //   inst.yotb_skins_sets = net_shortint(inst.GUID, "player.yotb_skins_sets")
  //   inst:DoTaskInTime(0,fns.YOTB_getrandomset)
  //   end
  //   if not TheNet:IsDedicated() then
  //   inst:ListenForEvent("localplayer._winters_feast_music", OnWintersFeastMusic)
  //   inst:ListenForEvent("localplayer._lunarportalmax", OnLunarPortalMax)
  //   inst:ListenForEvent("localplayer._shadowportalmax", OnShadowPortalMax)
  //   inst:ListenForEvent("localplayer._hermit_music", OnHermitMusic)
  //   inst:AddComponent("hudindicatable")
  //   inst.components.hudindicatable:SetShouldTrackFunction(ShouldTrackfn)
  //   end
  //   inst:ListenForEvent("sharksounddirty", OnSharkSound)
  //   inst:ListenForEvent("wormdigestionsounddirty", OnWormDigestionSound)
  //   inst:ListenForEvent("finishseamlessplayerswap", onfinishseamlessplayerswap)
  //   inst._piratemusicstate = net_bool(inst.GUID, "player.piratemusicstate", "piratemusicstatedirty")
  //   inst._piratemusicstate:set(false)
  //   inst:ListenForEvent("piratemusicstatedirty", OnPirateMusicStateDirty)
  //   inst:ListenForEvent("parasiteoverlaydirty", OnParasiteOverlayDirty)
  //   inst:ListenForEvent("healthbarbuffsymboldirty", OnHealthbarBuffSymbolDirty)
  //   inst:ListenForEvent("blackoutdirty", OnBlackoutDirty)
  //   inst.PostActivateHandshake = ex_fns.PostActivateHandshake
  //   inst.OnPostActivateHandshake_Client = ex_fns.OnPostActivateHandshake_Client
  //   inst._PostActivateHandshakeState_Client = POSTACTIVATEHANDSHAKE.NONE
  //   inst.SetClientAuthoritativeSetting = ex_fns.SetClientAuthoritativeSetting
  //   inst.SynchronizeOneClientAuthoritativeSetting = ex_fns.SynchronizeOneClientAuthoritativeSetting
  //   inst.entity:SetPristine()
  //   if not TheWorld.ismastersim then
  //   return inst
  //   end
  //   inst.cameradistancebonuses = SourceModifierList(inst, 0, SourceModifierList.additive)
  //   inst.OnPostActivateHandshake_Server = ex_fns.OnPostActivateHandshake_Server
  //   inst._PostActivateHandshakeState_Server = POSTACTIVATEHANDSHAKE.NONE
  // Lua 2634: inst.persists = false
  inst.persists = false;
  // Lua 2637: inst:RemoveTag("_health")
  inst.removeTag('_health');
  // Lua 2638: inst:RemoveTag("_hunger")
  inst.removeTag('_hunger');
  // Lua 2639: inst:RemoveTag("_sanity")
  inst.removeTag('_sanity');
  // Lua 2640: inst:RemoveTag("_builder")
  inst.removeTag('_builder');
  // Lua 2641: inst:RemoveTag("_combat")
  inst.removeTag('_combat');
  // Lua 2642: inst:RemoveTag("_moisture")
  inst.removeTag('_moisture');
  // Lua 2643: inst:RemoveTag("_sheltered")
  inst.removeTag('_sheltered');
  // Lua 2644: inst:RemoveTag("_rider")
  inst.removeTag('_rider');
  // Not ported (Lua 2647-2661): skin overrides and classified replication.
  //   inst.ApplySkinOverrides = ApplySkinOverrides
  //   inst.Network:RemoveUserFlag(
  //   USERFLAGS.CHARACTER_STATE_1 +
  //   USERFLAGS.CHARACTER_STATE_2 +
  //   USERFLAGS.CHARACTER_STATE_3 +
  //   (inst.ghostenabled and USERFLAGS.IS_GHOST or 0)
  //   )
  //   inst.player_classified = SpawnPrefab("player_classified")
  //   inst.player_classified.entity:SetParent(inst.entity)
  //   inst.components.boatcannonuser:SetClassified(inst.player_classified)
  //   inst.components.playerspeedmult:SetClassified(inst.player_classified)
  // Lua 2663
  inst.ListenForEvent('death', OnPlayerDeath);
  // Lua 2664-2667
  if (inst.ghostenabled) {
    inst.ListenForEvent('makeplayerghost', OnMakePlayerGhost);
    inst.ListenForEvent('respawnfromghost', OnRespawnFromGhost);
    // Not ported (Lua 2668-2673): ghost dissipation and corpse modes.
    //   inst:ListenForEvent("ghostdissipated", ex_fns.OnPlayerDied)
    //   elseif inst.components.revivablecorpse ~= nil then
    //   inst:ListenForEvent("respawnfromcorpse", ex_fns.OnRespawnFromPlayerCorpse)
    //   inst:ListenForEvent("playerdied", ex_fns.OnMakePlayerCorpse)
    //   else
    //   inst:ListenForEvent("playerdied", ex_fns.OnPlayerDied)
  }
  // Not ported (Lua 2676-2688): tile-specific states, bloom, birds and shared map icons.
  //   inst.components.areaaware:StartWatchingTile(WORLD_TILES.RIFT_MOON)
  //   inst.components.areaaware:StartWatchingTile(WORLD_TILES.LUNAR_MARSH)
  //   inst.components.areaaware:StartWatchingTile(WORLD_TILES.OCEAN_ICE)
  //   inst:AddComponent("bloomer")
  //   inst:AddComponent("colouradder")
  //   inst:AddComponent("birdattractor")
  //   inst:AddComponent("maprevealable")
  //   inst.components.maprevealable:SetIconPrefab("globalmapiconnamed")
  //   inst.components.maprevealable:SetIconTag("globalmapicon_player")
  //   inst.components.maprevealable:SetIconPriority(10)
  //   inst.components.maprevealable:SetOnIconCreatedFn(ex_fns.MapRevealable_OnIconCreatedFn)
  // Lua 2690-2691
  const embarker = addComponent(inst, 'embarker', Embarker, WORLD_SCALE);
  embarker.embark_speed = WILSON_RUN_SPEED;
  // Lua 2693-2694
  addComponent(inst, 'locomotor', LocoMotor);
  ConfigurePlayerLocomotor(inst);
  // Not ported (Lua 2696): no player swapping. inst:AddComponent("seamlessplayerswapper")
  // Lua 2698-2699
  const combat = addComponent(inst, 'combat', Combat);
  combat.SetDefaultDamage(UNARMED_DAMAGE);
  // Not ported (Lua 2700-2703): the player's battle cries, hit effect symbol and PvP.
  //   inst.components.combat.GetGiveUpString = giveupstring
  //   inst.components.combat.GetBattleCryString = battlecrystring
  //   inst.components.combat.hiteffectsymbol = "torso"
  //   inst.components.combat.pvp_damagemod = TUNING.PVP_DAMAGE_MOD
  // Lua 2704-2705
  combat.SetAttackPeriod(WILSON_ATTACK_PERIOD);
  combat.SetRange(dstUnitsToWorld(DEFAULT_ATTACK_RANGE));
  // Not ported (Lua 2707-2718): damage types, planar damage and the event game modes.
  //   inst:AddComponent("damagetyperesist")
  //   inst:AddComponent("damagetypebonus")
  //   inst:AddComponent("planardamage")
  //   inst:AddComponent("planardefense")
  //   local gamemode = TheNet:GetServerGameMode()
  //   if gamemode == "lavaarena" then
  //   event_server_data("lavaarena", "prefabs/player_common").master_postinit(inst)
  //   elseif gamemode == "quagmire" then
  //   event_server_data("quagmire", "prefabs/player_common").master_postinit(inst)
  //   end
  // Not ported (Lua 2720-2726): burning and freezing the player.
  //   MakeMediumBurnableCharacter(inst, "torso")
  //   inst.components.burnable:SetBurnTime(TUNING.PLAYER_BURN_TIME)
  //   inst.components.burnable.nocharring = true
  //   MakeLargeFreezableCharacter(inst, "torso")
  //   inst.components.freezable:SetResistance(4)
  //   inst.components.freezable:SetDefaultWearOffTime(TUNING.PLAYER_FREEZE_WEAR_OFF_TIME)
  // Not ported (Lua 2728-2732): the application binds inventory and bundler with the shared item registry.
  //   inst:AddComponent("inventory")
  //   inst.components.inventory:DisableDropOnDeath()
  //   inst:AddComponent("bundler")
  // Not ported (Lua 2733-2734): construction.
  //   inst:AddComponent("constructionbuilder")
  // Lua 2736
  addComponent(inst, 'inspectable', Inspectable);
  // Not ported (Lua 2737-2740): what another player reads of this one.
  //   inst.components.inspectable.getstatus = GetStatus
  //   inst.components.inspectable.getspecialdescription = GetDescription
  //   inst:AddComponent("playerinspectable")
  // Lua 2742-2743
  addComponent(inst, 'temperature', Temperature).usespawnlight = true;
  // Not ported (Lua 2744-2746): the game modes without temperature.
  //   if GetGameModeProperty("no_temperature") then
  //   inst.components.temperature:SetTemp(TUNING.STARTING_TEMP)
  //   end
  // Lua 2749
  addComponent(inst, 'moisture', Moisture);
  // Not ported (Lua 2750-2764): shelter and seasonal components.
  //   inst:AddComponent("sheltered")
  //   inst:AddComponent("stormwatcher")
  //   inst:AddComponent("sandstormwatcher")
  //   inst:AddComponent("moonstormwatcher")
  //   inst:AddComponent("miasmawatcher")
  //   inst:AddComponent("acidlevel")
  //   inst:AddComponent("carefulwalker")
  //   if IsSpecialEventActive(SPECIAL_EVENTS.HALLOWED_NIGHTS) then
  //   inst:AddComponent("spooked")
  //   inst:ListenForEvent("spooked", ex_fns.OnSpooked)
  //   end
  //   if IsSpecialEventActive(SPECIAL_EVENTS.WINTERS_FEAST) then
  //   inst:AddComponent("wintertreegiftable")
  //   end
  // Lua 2768-2808
  addPlayerStats(inst);
  // Not ported (Lua 2809-2810): food affinity.
  //   inst:AddComponent("foodaffinity")
  // Lua 2811
  addComponent(inst, 'leader', Leader);
  // Not ported (Lua 2812-2813): OnFollowerAdded and OnFollowerRemoved.
  //   inst.components.leader.onfolloweradded = OnFollowerAdded
  //   inst.components.leader.onremovefollower = OnFollowerRemoved
  // Lua 2815
  addComponent(inst, 'age', Age);
  // Not ported (Lua 2816-2827): riding, pets, grue and pinning.
  //   inst:AddComponent("rider")
  //   inst:AddComponent("petleash")
  //   inst.components.petleash:SetMaxPets(1)
  //   inst.components.petleash:SetMaxPetsForPrefab("gestalt_guard_evolved", TUNING.GESTALT_EVOLVED_PLANTING_MAX_SPAWNS_PER_PLAYER)
  //   inst.components.petleash:SetOnSpawnFn(OnSpawnPet)
  //   inst.components.petleash:SetOnDespawnFn(OnDespawnPet)
  //   inst:AddComponent("grue")
  //   inst.components.grue:SetSounds("dontstarve/charlie/warn","dontstarve/charlie/attack")
  //   inst:AddComponent("pinnable")
  // Lua 2828-2829
  addPlayerDebuffable(inst);
  // Not ported (Lua 2830-2831): elixir symbols.
  //   inst.components.debuffable.ondebuffadded = fns.OnDebuffAdded
  //   inst.components.debuffable.ondebuffremoved = fns.OnDebuffRemoved
  // Lua 2833
  addComponent(inst, 'workmultiplier', WorkMultiplier<PlayerInstance>);
  // Not ported (Lua 2835-2837): grogginess.
  //   inst:AddComponent("grogginess")
  //   inst.components.grogginess:SetResistance(3)
  //   inst.components.grogginess:SetKnockOutTest(ex_fns.ShouldKnockout)
  // Lua 2839
  AddSlipperyFeet(inst);
  // Lua 2841
  // sleepingbaguser.lua: per-tick hunger, sanity and health in a bed; WatchWorldState("phase") wakes at the bed's phase end.
  const phase = createMemo(() => clockstate.get().phase);
  const { hunger, sanity, health } = inst.stats;
  // OnDespawn: the bed releases its sleeper without a state change, before the component's teardown.
  inst.onRemove(() => {
    inst.components.sleepingbaguser?.bed?.DoWakeUp(true);
  });
  addComponent(inst, 'sleepingbaguser', SleepingBagUser, {
    phase: readonlySignal(phase),
    hunger,
    sanity,
    health,
    goToWakeup: () => inst.sg.wakeUp(),
  });
  inst.onRemove(() => phase.dispose());

  // Lua 2843
  addComponent(inst, 'colourtweener', ColourTweener<PlayerInstance>);
  // Not ported (Lua 2844): touchstones.
  //   inst:AddComponent("touchstonetracker")
  // Lua 2846
  addComponent(inst, 'skinner', Skinner);
  // Not ported (Lua 2848-2887): additional survival, skills and event components.
  //   if not GetGameModeProperty("hide_received_gifts") then
  //   inst:AddComponent("giftreceiver")
  //   end
  //   inst:AddComponent("drownable")
  //   inst:AddComponent("steeringwheeluser")
  //   inst:AddComponent("walkingplankuser")
  //   inst:AddComponent("singingshelltrigger")
  //   inst.components.singingshelltrigger.trigger_range = TUNING.SINGINGSHELL_TRIGGER_RANGE
  //   inst:AddComponent("timer")
  //   inst:AddComponent("counter")
  //   inst:AddComponent("cursable")
  //   inst:AddComponent("stageactor")
  //   inst:AddComponent("channelcaster")
  //   inst.components.channelcaster:SetOnStartChannelingFn(fns.OnStartChannelCastingItem)
  //   inst.components.channelcaster:SetOnStopChannelingFn(fns.OnStopChannelCastingItem)
  //   inst:AddComponent("experiencecollector")
  //   inst:AddComponent("joustuser")
  //   inst.components.joustuser:SetOnStartJoustFn(ex_fns.OnStartJoust)
  //   inst.components.joustuser:SetOnEndJoustFn(ex_fns.OnEndJoust)
  //   inst.components.joustuser:SetEdgeDistance(2)
  //   inst:AddComponent("luckuser")
  //   local aura = inst:AddComponent("aura")
  //   aura.radius = 4
  //   aura.tickperiod = 1
  //   aura.ignoreallies = true
  //   aura.auratestfn = auratest
  //   aura:Enable(false)
  // Not ported (Lua 2890-2892): the action picker supplies these actions.
  //   inst:AddInherentAction(ACTIONS.PICK)
  //   inst:AddInherentAction(ACTIONS.SLEEPIN)
  //   inst:AddInherentAction(ACTIONS.CHANGEIN)

  registerActionEntity(inst);
  inst.equipmentPresentation = {
    sprite: { sprite: inst.sprite, art: inst.equipmentAssets },
    assets: inst.equipmentAssets,
    hats: inst.hatAssets,
    lightParent: inst,
    sanityPercent: options.sanityPercent ?? inst.components.sanity.percent,
    soundPosition: inst.transform.position,
  };
  inst.bookFx = new BookFxController(inst, resources);

  // Lua 2894. The stategraph can now access all its components.
  inst.SetStateGraph(inst => new WilsonStateGraph(inst));
  inst.ListenForEvent('newstate', OnNewState);
  // Not ported (Lua 2895-2895): the local world has skeletons.
  //   inst.sg.mem.nocorpse = not TheSim:HasPlayerSkeletons()
  // Lua 2897
  RegisterMasterEventListeners(inst);
  // Not ported (Lua 2900-2902): HUD controls owned by the application.
  //   inst.IsHUDVisible = fns.IsHUDVisible
  //   inst.ShowActions = fns.ShowActions
  //   inst.ShowCrafting = fns.ShowCrafting
  // Lua 2903
  inst.ShowHUD = show => fns_ShowHUD(inst, show);
  inst.EnableGhostLight = enabled => setGhostLight(inst, enabled);
  // Lua 2904
  inst.ShowPopUp = (popup, show, target) => ShowPopUp(inst, popup, show, target);
  // Not ported (Lua 2905-2928): the application binds the camera and screen. Other HUD and scaling controls are unused.
  //   inst.ResetMinimapOffset = fns.ResetMinimapOffset
  //   inst.CloseMinimap = fns.CloseMinimap
  //   inst.SetCameraDistance = fns.SetCameraDistance
  //   inst.AddCameraExtraDistance = fns.AddCameraExtraDistance
  //   inst.RemoveCameraExtraDistance = fns.RemoveCameraExtraDistance
  //   inst.SetCameraZoomed = fns.SetCameraZoomed
  //   inst.SetAerialCamera = fns.SetAerialCamera
  //   inst.SnapCamera = fns.SnapCamera
  //   inst.ScreenFade = fns.ScreenFade
  //   inst.ScreenFlash = fns.ScreenFlash
  //   inst.SetBathingPoolCamera = fns.SetBathingPoolCamera
  //   inst.YOTB_unlockskinset = fns.YOTB_unlockskinset
  //   inst.YOTB_issetunlocked = fns.YOTB_issetunlocked
  //   inst.YOTB_isskinunlocked = fns.YOTB_isskinunlocked
  //   inst.IsNearDanger = fns.IsNearDanger
  //   inst.SetGymStartState = fns.SetGymStartState
  //   inst.SetGymStopState = fns.SetGymStopState
  //   inst.SwapAllCharacteristics = fns.SwapAllCharacteristics
  //   inst._scalesource = nil
  //   inst.ApplyScale = fns.ApplyScale
  //   inst.ApplyAnimScale = fns.ApplyAnimScale
  // Lua 2930-2932
  if (inst.starting_inventory === undefined) {
    inst.starting_inventory = starting_inventory;
  }
  // Lua 2934
  inst.skeleton_prefab = 'skeleton_player';
  // Lua 2936-2938
  if (master_postinit !== undefined) {
    master_postinit(inst);
  }
  // Not ported (Lua 2941-2942): sleepingbaguser controls sleep.
  //   inst.OnSleepIn = OnSleepIn
  //   inst.OnWakeUp = OnWakeUp
  // Lua 2944-2947
  inst._OnSave = inst.OnSave;
  inst._OnPreLoad = inst.OnPreLoad;
  inst._OnLoad = inst.OnLoad;
  inst._OnNewSpawn = inst.OnNewSpawn;
  // Not ported (Lua 2948-2948): despawning.
  //   inst._OnDespawn = inst.OnDespawn
  // Lua 2949-2952
  inst.OnSave = OnSave;
  inst.OnPreLoad = OnPreLoad;
  inst.OnLoad = OnLoad;
  inst.OnNewSpawn = OnNewSpawn;
  // Not ported (Lua 2953-2961): despawn, transformations and world enlightenment.
  //   inst.OnDespawn = OnDespawn
  //   inst.ChangeToMonkey = ChangeToMonkey
  //   inst.ChangeFromMonkey = ChangeBackFromMonkey
  //   inst.IsActing = ex_fns.IsActing
  //   fns.OnAlterNight(inst)
  //   fns.OnFullMoonEnlightenment(inst, TheWorld.state.isfullmoon)
  // Lua 2964-2965
  inst.SaveForReroll = () => SaveForReroll(inst);
  inst.LoadForReroll = data => LoadForReroll(inst, data);
  // Not ported (Lua 2967-2977): fire, canopy, loading protection, skill updates and world notification before world binding.
  //   inst:ListenForEvent("startfiredamage", OnStartFireDamage)
  //   inst:ListenForEvent("stopfiredamage", OnStopFireDamage)
  //   inst:ListenForEvent("burnt", OnBurntHands)
  //   inst:ListenForEvent("onchangecanopyzone", OnChangeCanopyZone)
  //   inst.EnableLoadingProtection = fns.EnableLoadingProtection
  //   inst.DisableLoadingProtection = fns.DisableLoadingProtection
  //   inst:PushEvent("newskillpointupdated")
  //   TheWorld:PushEvent("ms_playerspawn", inst)

  // Lua 2980
  return inst;
}

/** Bind the local player's scene services once fn has finished declaring its components and sprite. */
function bindPlayerPrefab(
  inst: PlayerInstance,
  animationArchives: readonly string[],
  world: CANNON.World,
): PlayerPrefab {
  // The local player is also the active player (Lua 1042).
  RegisterActivePlayerEventListeners(inst);
  // inventory_replica.lua: equipping and unequipping can change the action filter.
  inst.ListenForEvent('equip', OnHeavyLiftingDirty);
  inst.ListenForEvent('unequip', OnHeavyLiftingDirty);
  const archive = inst.resources.archive(
    {
      animationArchive: animationArchives[0],
      extraAnimationArchives: animationArchives.slice(1),
      buildArchives: [PlayerBuild(inst)],
      bank: 'wilson',
    },
    // SGwilson's SetMultColour and the colourtweener (the portal's despawn and spawn fades) tint only this player, alpha
    // included.
    { colour: [1, 1, 1], opacity: 1 },
  );
  const display = createArchiveDisplay(inst, archive, inst.prefab);
  display.onDispose(() => releasePlayerAssets(inst));
  display.update(0);

  inst.bindPhysics(world);
  const body = inst.physicsBody as PlayerBody;
  body.canJump = false;
  const onCollide = () => {
    body.canJump = true;
  };
  body.addEventListener('collide', onCollide);
  inst.onRemove(() => body.removeEventListener('collide', onCollide));

  return { physics: inst.physics, body, instance: inst, display, model: display.model };
}

/** Lua 722-731: AddActivePlayerComponents, once the player is in the world. */
export function AddActivePlayerComponents(inst: PlayerInstance): void {
  // Not ported (Lua 723-724): HUD indicators and hearing.
  //   inst:AddComponent("hudindicatorwatcher")
  //   inst:AddComponent("playerhearing")
  // Lua 725
  addComponent(inst, 'raindomewatcher', RainDomeWatcher);
  // Not ported (Lua 726-729): strafing and the vault's music.
  //   inst:AddComponent("strafer")
  //   if TheWorld:HasTag("cave") then
  //     inst:AddComponent("vaultmusiclistener")
  //   end
}
