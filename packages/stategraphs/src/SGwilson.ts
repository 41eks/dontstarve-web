import type { EventData } from '../../componets/src/entityEvents';
import { AnimationPlayback } from '@dontstarve-web/animation/animationPlayback';
import { getActionDef } from './actions.ts';
import type { PlayerAction, PlayerActionId, PlayerActionTarget } from './actionfns.ts';
import {
  ActionHandler as DefineActionHandler,
  EventHandler,
  FRAMES,
  State as DefineState,
  StateGraphInstance,
  TimeEvent,
} from './stategraph.ts';
import { OVERHEAT_TEMP } from '../../componets/src/temperatureoverrider';
import type { Temperature } from '../../componets/src/temperature';
import { GetTime } from '../../signals/src/gameTimeScheduler';
import type { StateActionHandler, StateDefinition } from './stategraph.ts';
import { wortoxStates } from './SGwortox.ts';
import { PlayMooseFootstep, woodieStates } from './SGwoodie.ts';
import { MathUtils, Vector3 } from 'three';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import type { Grogginess } from '../../componets/src/grogginess';
import type { DynamicShadow } from '../../prefab/src/dynamicShadow';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';
import type { InventoryStore, ItemEntity } from '../../inventory/src';
import type { PlayerInstance } from '../../prefab/src/player_common';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import type { SoundEventPath } from '../../prefab/src/sound';
import { snapToTileCenter, WORLD_SCALE } from '../../prefab/src/tile';
import { clockstate } from '@dontstarve-web/signals';
import { GetString } from '../../componets/src/stringutil';
import { POPUPS, type PopupInst, type PopupManagerWidget } from '../../componets/src/popupmanager';
import type { OpenWardrobeData } from '../../componets/src/wardrobe';
import { ghostActionHandlers, ghostStates, SpawnPortalExitFx } from './SGwilsonghost.ts';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { Tackler } from '../../componets/src/tackler';
import { COLLISION, type PhysicsState } from '../../componets/src/physicsState';
import type { Teleporter } from '../../componets/src/teleporter';
import { TheSim } from '../../prefab/src/TheSim';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';

export type WilsonMovementState = 'idle' | 'walk' | 'run' | 'jump';
export type WilsonOneShotState = 'item_in' | 'item_out' | 'item_hat' | 'pickup';
export type WilsonStateName =
  | WilsonMovementState
  | WilsonOneShotState
  | 'emote'
  | 'talk'
  | 'mine_start'
  | 'mine'
  | 'chop_start'
  | 'chop'
  | 'hammer_start'
  | 'hammer'
  | 'bugnet_start'
  | 'bugnet'
  | 'terraform'
  /** commonstates.lua AddRowStates: rowing from a boat. */
  | 'row'
  | 'row_fail'
  | 'row_idle'
  | 'castspell'
  | 'quickcastspell'
  | 'veryquickcastspell'
  | 'quickeat'
  | 'eat'
  | 'migrate'
  | 'doshortaction'
  | 'dochannelaction'
  | 'dolongaction'
  | 'domediumaction'
  | 'bundle'
  | 'bundling'
  | 'bundle_pst'
  | 'usewardrobe'
  | 'openwardrobe'
  | 'changeinwardrobe'
  | 'till_start'
  | 'pour'
  | 'till'
  | 'dig_start'
  | 'dig'
  | 'catchonfire'
  | 'book'
  | 'book2'
  | 'attack'
  | 'give'
  | 'toolbroke'
  | 'shave'
  | 'tent'
  | 'wakeup'
  | 'bedroll'
  /** SGwilson.lua: asleep on the ground from grogginess, and the yawn that brings it on. */
  | 'knockout'
  | 'yawn'
  | 'play_flute'
  | 'play_strum'
  | 'slip'
  | 'slip_pst'
  | 'slip_fall'
  | 'slip_fall_loop'
  | 'slip_fall_pst'
  | 'fishing_pre'
  | 'fishing'
  | 'fishing_pst'
  | 'fishing_nibble'
  | 'fishing_strain'
  | 'catchfish'
  | 'loserod'
  | 'shell_enter'
  | 'shell_idle'
  | 'shell_hit'
  | 'death'
  /** SGwilson.lua funnyidle: what idle's timeout plays. */
  | 'funnyidle'
  /** SGwilson.lua: Wanda reaching another age. */
  | 'becomeyounger_wanda'
  | 'becomeolder_wanda'
  /** SGwilson.lua rewindtime_rebirth: rising from a second chance watch. */
  | 'rewindtime_rebirth'
  /** SGwilsonghost.lua: the haunted or used second chance watch takes the ghost back to where it died. */
  | 'start_rewindtime_revive'
  /** SGwilson.lua forcetele: hidden while staff.lua's telestaff moves the player. */
  | 'forcetele'
  /** SGwilson.lua quicktele: the swing a blinkstaff (orangestaff) blinks from. */
  | 'quicktele'
  /** SGwilson.lua throw: TOSS of a held complexprojectile. */
  | 'throw'
  | 'use_beef_bell'
  /** SGwilson.lua: Woodie's turns and what his were forms do. */
  | 'transform_wereplayer'
  | 'transform_werebeaver'
  | 'transform_beaver_person'
  | 'transform_weremoose'
  | 'transform_moose_person'
  | 'transform_weregoose'
  | 'transform_goose_person'
  | 'gnaw'
  | 'gnaw_recoil'
  | 'tackle_pre'
  | 'tackle_start'
  | 'tackle'
  | 'tackle_collide'
  | 'tackle_stop'
  /** SGwilson.lua: Wanda's pocket watches. */
  | 'pocketwatch_cast'
  | 'pocketwatch_warpback_pre'
  | 'pocketwatch_warpback'
  | 'pocketwatch_warpback_pst'
  | 'pocketwatch_openportal'
  | 'pocketwatch_portal_land'
  | 'pocketwatch_portal_fallout'
  /** SGwilsonghost.lua states; `idle`, `walk` and `run` are shared names in a separate state table. */
  | 'appear'
  | 'hit'
  | 'remoteresurrect'
  | 'haunt_pre'
  | 'haunt'
  /** SGwilson.lua portal_rez: the player stepping out of the multiplayer portal after a haunt resurrection. */
  | 'portal_rez'
  | 'portal_jumpin_pre'
  | 'portal_jumpin'
  | 'portal_jumpout'
  /** SGwilson.lua amulet_rebirth: the player rising from a red amulet after a haunt resurrection. */
  | 'amulet_rebirth'
  /** SGwilson.lua rebirth: the player stepping out of a meat effigy. */
  | 'rebirth'
  /** SGwilson.lua / SGwilsonghost.lua: jumping into a teleporter, and out of its exit. */
  | 'jumpin_pre'
  | 'jumpin'
  | 'jumpout'
  /** commonstates.lua AddHopStates, as SGwilson.lua adds them: hopping onto or off a boat. */
  | 'hop_pre'
  | 'hop_loop'
  | 'hop_pst'
  | 'hop_pst_complete'
  /** SGwilson.lua heavy lifting: picking up, putting down and dropping a heavy body item. */
  | 'heavylifting_start'
  | 'heavylifting_stop'
  | 'heavylifting_item_hat'
  | 'heavylifting_drop';
/**
 * The actions SGwilson buffers: every ported actions.lua fn, and DROP / PLANT / BUILD, which the player's inst makes
 * itself (BUILD from builder:MakeRecipe).
 */
export type WilsonAction = PlayerActionId | 'DROP' | 'PLANT' | 'WALKTO';
export type WilsonAnimationKey =
  /** player_knockedout.zip, player_knockedout_wickerbottom.zip and player_groggy.zip: knockout's and yawn's clips. */
  | 'dozy'
  | 'insomniac_dozy'
  | 'sleep_loop'
  | 'insomniac_sleep_loop'
  | 'yawn'
  /** The were forms' banks: their states' clips are selected by name. */
  | 'were'
  | 'woodie_chop_pre'
  | 'woodie_chop_loop'
  | 'dial_loop'
  | 'wortox_portal'
  | WilsonMovementState
  | WilsonOneShotState
  | 'emote'
  | 'pickaxe_pre'
  | 'pickaxe_loop'
  | 'pickaxe_pst'
  | 'chop_pre'
  | 'chop_loop'
  | 'bugnet_pre'
  | 'bugnet'
  | 'shovel_pre'
  | 'shovel_loop'
  | 'shovel_pst'
  | 'staff_pre'
  | 'staff'
  | 'atk_pre'
  | 'atk'
  /** player_actions_boomerang.zip: throw's clips. */
  | 'throw_pre'
  | 'throw'
  | 'eat_pre'
  | 'eat'
  | 'quick_eat_pre'
  | 'quick_eat'
  | 'quick_drink_pre'
  | 'quick_drink'
  | 'pickup_pst'
  | 'till_pre'
  | 'till_loop'
  | 'till_pst'
  | 'water_pre'
  | 'water'
  | 'channel_pre'
  | 'channel_loop'
  | 'channel_dial_loop'
  | 'channel_pst'
  | 'build_pre'
  | 'build_loop'
  | 'build_pst'
  | 'wrap_pre'
  | 'wrap_loop'
  | 'wrap_pst'
  | 'light_fire'
  | 'light_fire_pst'
  | 'action_uniqueitem_pre'
  | 'book'
  | 'punch'
  /** wanda_attack.zip */
  | 'pocketwatch_atk_pre'
  | 'pocketwatch_atk_pre_2'
  | 'pocketwatch_atk'
  | 'toolpunch'
  | 'give'
  | 'give_pst'
  | 'hit'
  | 'wakeup'
  | 'bedroll'
  | 'bedroll_sleep_loop'
  | 'bedroll_wakeup'
  | 'cowbell'
  | 'flute'
  | 'strum_pre'
  | 'strum'
  | 'slip_pre'
  | 'slip_loop'
  | 'slip_pst'
  | 'slip_fall_pre'
  | 'slip_fall_idle'
  | 'slip_fall_pst'
  /** player_actions_fishing.zip: the fishing states' clips are selected by name. */
  | 'fishing'
  /** player_slurtle_armor.zip: armorsnurtleshell's hiding clips. */
  | 'hideshell'
  | 'hideshell_idle'
  | 'hitshell'
  /** player_actions.zip: SGwilson death's `death` clip, or the character's deathanimoverride. */
  | 'death'
  /** funnyidle's clips, selected by name. */
  | 'funnyidle'
  /** wanda_basics.zip */
  | 'wanda_young'
  | 'wanda_old'
  /** player_actions_useitem.zip */
  | 'useitem_pre'
  | 'useitem_pst'
  /** wanda_casting.zip and wanda_casting2.zip */
  | 'pocketwatch_cast'
  | 'pocketwatch_warp_pre'
  | 'pocketwatch_warp'
  | 'pocketwatch_warp_pst'
  | 'pocketwatch_portal'
  /** player_pocketwatch_portal.zip */
  | 'jumpportal_out'
  | 'jumpportal2_out'
  | 'jumpportal2_out_pst'
  /** player_actions_reversedeath.zip */
  | 'death_reverse'
  /** ghost.zip (bank `ghost`): SGwilsonghost's clips are selected by name. */
  | 'ghost'
  /** player_amulet_resurrect.zip: amulet_rebirth's clip. */
  | 'amulet_rebirth'
  /** player_rebirth.zip: rebirth's clip. */
  | 'rebirth'
  /** player_jump.zip: the jumpin states' clips (jumpin itself plays `jump`). */
  | 'jump_pre'
  | 'jumpout'
  /** player_boat_jump.zip: SGwilson.lua hop_anims, without the heavy-lifting and teetering clips. */
  | 'boat_jump_pre'
  | 'boat_jump_loop'
  | 'boat_jump_pst'
  /** player_oar.zip: AddRowStates' clips. */
  | 'row_pre'
  | 'row_medium'
  | 'row_medium_off'
  | 'row_fail_pre'
  | 'row_fail'
  | 'row_fail_off'
  | 'row_idle_pst'
  /** player_encumbered.zip: the heavy-lifting clips are selected by name. */
  | 'heavylifting'
  /** player_wardrobe.zip: the wardrobe states' clips are selected by name. */
  | 'wardrobe';

/**
 * SGwilson.lua GetIceStaffProjectileSound. Its icestaff_coldness > 1 branches (attack_deepfreezestaff and _lvl2) belong
 * to icestaff2 and icestaff3, which are not ported.
 */
function GetIceStaffProjectileSound(): SoundEventPath {
  return 'dontstarve/wilson/attack_icestaff';
}

/** SGwilson.lua portal_rez colourtweener duration. */
const PORTAL_REZ_TWEEN_TIME = 14 * FRAMES;

export const WILSON_ACTION_TIMES = {
  mine: 7 * FRAMES,
  net: 10 * FRAMES,
  terraform: 25 * FRAMES,
  castSound: 13 * FRAMES,
  cast: 53 * FRAMES,
  reskin: 9 * FRAMES,
  quickEat: 12 * FRAMES,
  plant: 6 * FRAMES,
  till: 11 * FRAMES,
  dig: 15 * FRAMES,
  light: 13 * FRAMES,
} as const;

export interface WilsonAnimationClip {
  key: WilsonAnimationKey;
  name: string;
  loop?: boolean;
  /** AnimState:SetDeltaTimeMultiplier for this clip. */
  playbackRate?: number;
}

/** A spawned FX inst owned by a state until it is detached or removed. */
export interface WilsonFx {
  isValid(): boolean;
  remove(): void;
  /** entity:SetParent(nil) at the current world position and rotation. */
  detach(): void;
  pushEvent(name: 'fail_fx'): void;
}

// TUNING.CALORIES_MED
const CALORIES_MED = 25;

/** The talker strings SGwilson.lua's tent state says through GetString(inst, failreason). */
export type WilsonSleepAnnounce =
  | 'ANNOUNCE_NODAYSLEEP'
  | 'ANNOUNCE_NONIGHTSIESTA'
  | 'ANNOUNCE_NOSLEEPONFIRE'
  | 'ANNOUNCE_NOHUNGERSLEEP';

/** What SGwilson.lua's death state reaches: DropAllItemsForDeath and the controller. */
export interface WilsonDeathHost {
  /** inventory:DropEverything(true) */
  dropEverything(): void;
  /** TheWorld.Map:IsPassableAtPoint at the player's feet: only then does the death leave a skeleton. */
  isPassableAtPoint(): boolean;
}

/** What SGwilson.lua's fishing states reach: the equipped rod's component. */
export interface WilsonFishingHost {
  /** equippedTool.components.fishingrod:WaitForFish() */
  waitForFish(): void;
  /** equippedTool.components.fishingrod:Collect() */
  collect(): void;
  /** fishingrod:Release() then equippedTool:Remove() */
  loseRod(): void;
}

/** The teleporter SGwilson's jumpin state jumps into: its position, its travel sound event and its teleporter. */
export interface JumpInTeleporter {
  isValid(): boolean;
  readonly position: ReadonlyVector3;
  PushEvent(name: 'starttravelsound', data: WilsonStateInst): void;
  readonly components: {
    readonly teleporter?: Pick<Teleporter, 'RegisterTeleportee' | 'UnregisterTeleportee' | 'Activate'>;
  };
}

/** Where a watch takes the player: sg.statemem.warpback, set by the watch's DoCastSpell. */
export interface WarpBackData {
  readonly dest_worldid?: string;
  readonly dest_x: number;
  readonly dest_y: number;
  readonly dest_z: number;
  readonly reset_warp?: boolean;
}

/** An effect of staffcastfx.lua. */
export type CastFx = PrefabInstance & {
  SetUp?(colour: readonly [number, number, number], duration?: number, delay?: number): void;
};

/** GoToState("jumpin", { teleporter }). The teleporterexit of a temporary exit is not ported. */
export interface JumpInData {
  teleporter?: JumpInTeleporter;
}

export interface PortalJumpData {
  dest: Vector3;
  from_map: boolean;
}

export interface WilsonSoulHopHost {
  tryToPortalHop(): boolean;
  facePoint(position: Vector3): void;
  teleport(position: Vector3): void;
  resetMinimapOffset?(): void;
  snapCamera?(): void;
  setPhysicsEnabled(enabled: boolean): void;
  setTint(value: number): void;
}

/**
 * The player entity SGwilson's states act on, as `inst` in the source: its SoundEmitter, AnimState, components and the
 * entity functions they call, the movement facts the slip states read, and what the application binds for soul hops,
 * death, fishing, sleeping and book FX.
 */
export interface WilsonStateInst {
  /** inst.DynamicShadow. */
  readonly DynamicShadow?: Pick<DynamicShadow, 'Enable'>;
  readonly sg: WilsonStateGraph;
  readonly SoundEmitter: Pick<SoundEmitter, 'PlaySound' | 'KillSound' | 'PlayingSound' | 'SetVolume'>;
  readonly AnimState: Pick<
    InstanceAnimState,
    | 'PlayAnimation'
    | 'GetCurrentAnimationLength'
    | 'SetDeltaTimeMultiplier'
    | 'OverrideSymbol'
    | 'OverrideSkinSymbol'
    | 'OverrideItemSkinSymbol'
    | 'ClearOverrideSymbol'
    | 'Show'
    | 'Hide'
    | 'SetMultColour'
  >;
  readonly position: ReadonlyVector3;
  /** EntityScript:IsValid; a teleporter checks it on the player's arrival. */
  isValid(): boolean;
  /** Transform:SetPosition, which with Physics:Teleport is how a teleporter moves the player. */
  setPosition(x: number, y: number, z: number): void;
  /** inst.Physics: ToggleOffPhysics / ToggleOnPhysics set its mask; a teleporter's Physics:Teleport moves the body. */
  readonly physics: Pick<PhysicsState, 'SetCollisionMask' | 'CollidesWith' | 'ClearCollidesWith' | 'Teleport'>;
  readonly prefab: string;
  /** The folder of the character's voice; nil means dontstarve/characters/. */
  readonly talker_path_override?: string;
  readonly talksoundoverride?: SoundEventPath;
  readonly hurtsoundoverride?: SoundEventPath;
  readonly yawnsoundoverride?: SoundEventPath;
  readonly deathanimoverride?: string;
  readonly deathsoundoverride?: SoundEventPath;
  readonly customidleanim?: string | ((inst: WilsonStateInst) => string | undefined);
  /** Transform:GetRotation(), in degrees. */
  readonly rotation?: number;
  /** woodie.lua: what changes his art, shadow and debuff symbol for a skin mode. */
  CustomSetSkinMode?(skinmode: string): void;
  CustomSetShadowForSkinMode?(skinmode: string): void;
  CustomSetDebuffSymbolForSkinMode?(skinmode: string): void;
  /** drownable:IsOverWater() */
  IsOverWater?(): boolean;
  ShakeCamera?(mode: 'FULL', duration: number, speed: number, scale: number): void;
  /** inst:DoPeriodicTask(time, fn). */
  DoPeriodicTask(time: number, fn: () => void): { Cancel(): void };
  hasTag(tag: string): boolean;
  addTag(tag: string): void;
  removeTag(tag: string): void;
  readonly components: {
    readonly health?: {
      IsDead(): boolean;
      SetInvincible(invincible: boolean): void;
      readonly takingfiredamage?: boolean;
    };
    readonly hunger?: { readonly current: number; GetPercent(): number };
    readonly sanity?: {
      /** False while IsInsane() or IsEnlightened(). */
      readonly sane: { readonly value: boolean };
      IsInsanityMode(): boolean;
      IsLunacyMode(): boolean;
      GetPercent(): number;
    };
    readonly temperature?: Pick<Temperature, 'GetCurrent' | 'IsFreezing' | 'IsOverheating'>;
    readonly grogginess?: Pick<Grogginess, 'AddGrogginess' | 'CapToResistance'> & { knockedout: boolean };
    /** The player's burnable, which bedroll reads; players do not have one yet. */
    readonly burnable?: { IsBurning(): boolean };
    readonly talker?: { Say(script: string): void };
    /** sleepingbaguser.lua: inst.sleepingbag is the bed the sleeper lies in. */
    readonly sleepingbaguser?: {
      readonly bed?: { DoWakeUp(nostatechange?: boolean): void };
      ShouldSleep(): readonly [success: boolean, reason?: string];
    };
    readonly inventory?: Pick<
      InventoryStore,
      | 'GetEquippedItem'
      | 'RemoveItem'
      | 'FindItem'
      | 'EquipFromInventory'
      | 'IsHeavyLifting'
      | 'DropItem'
      | 'DropEquipped'
      | 'Open'
      | 'Close'
    > &
      Partial<Pick<InventoryStore, 'ReturnActiveActionItem'>>;
    /** combat.lua: the attack state's cooldown. */
    readonly combat?: WilsonCombat;
    /** embarker.lua: moves the player across a platform hop. */
    readonly embarker?: WilsonEmbarker;
    readonly wereness?: { GetPercent(): number };
    readonly tackler?: Pick<Tackler, 'CheckCollision' | 'CheckEdge'>;
    readonly slipperyfeet?: { SetCurrent(value: number): void };
    /** bundler.lua: the bundling the bundle states start, finish and stop. */
    readonly bundler?: { StopBundling(): void; OnFinishBundling(): void };
  };
  PushEvent(name: string, data?: unknown): void;
  /** inst.Transform:SetRotation(inst:GetAngleToPoint(x, y, z)). */
  ForceFacePoint(point: { readonly x: number; readonly y: number; readonly z: number }): void;
  /** inst:Hide() / inst:Show() / inst.entity:IsVisible(). */
  Hide(): void;
  Show(): void;
  IsVisible(): boolean;
  ShowHUD(show: boolean): void;
  /** inst.Light:Enable(enabled) for the light a ghost carries. */
  EnableGhostLight?(enabled: boolean): void;
  /** inst:ScreenFade(isfadein, time): the front end fades to black, or back in. */
  ScreenFade?(isfadein: boolean, time: number): void;
  /** inst.HUD.controls: inventory:Hide() / Show() hide and show crafting and the inventory bar. */
  readonly HUD?: PopupInst['HUD'] & {
    readonly controls?: { HideCraftingAndInventory(): void; ShowCraftingAndInventory(): void };
  };
  /** child.entity:SetParent(inst.entity) / SetParent(nil). */
  AddChild?(child: object): void;
  RemoveChild?(child: object): void;
  /** inst:SnapCamera(), bound while the front end shows the player. */
  SnapCamera?(): void;
  /** TheShard and TheWorld's ms_playerdespawnandmigrate. */
  readonly worldServices?: {
    readonly shard?: {
      readonly worldid: string;
      isWorldAvailable(worldId: string): boolean;
      migratePlayer(
        player: WilsonStateInst,
        portalId: number | undefined,
        worldId: string,
        dest?: { readonly x: number; readonly y: number; readonly z: number },
      ): void;
    };
  };
  /** inst:ShowPopUp(popup, show, ...). */
  ShowPopUp(popup: PopupManagerWidget, show: boolean, target?: object): void;
  /** inst.components.playercontroller:Enable. */
  controllerEnabled: boolean;
  /** The declared facing, applied by display. */
  readonly sprite?: { setFrame?(frame: number): void };
  /** inst.components.locomotor:Stop(). */
  readonly locomotor?: { stop(): void };
  /** EntityScript:GetCurrentPlatform, which the hop's landing sound asks for. */
  GetCurrentPlatform?(): unknown;
  /** inst:DoTaskInTime(time, fn). */
  DoTaskInTime(time: number, fn: () => void): unknown;
  /** inst.components.locomotor:GetRunSpeed(), in DST units. */
  readonly runSpeed: number;
  /** Physics:SetMotorVel(speed, 0, 0) along the current heading, in DST units; undefined releases the motor. */
  motorSpeed?: number;
  /** inst.components.locomotor:WantsToMoveForward(). */
  readonly wantsToMoveForward: boolean;
  readonly soulHopHost?: WilsonSoulHopHost;
  readonly deathHost?: WilsonDeathHost;
  readonly fishingHost?: WilsonFishingHost;
  /** SpawnPrefab parented to the player, optionally Follower:FollowSymbol on a player symbol. */
  readonly bookFx?: { spawn(prefab: string, followSymbol?: string): WilsonFx };
}

/** The embarker.lua calls the hop states make. */
export interface WilsonEmbarker {
  embark_speed: number;
  GetEmbarkPosition(): { x: number; z: number };
  StartMoving(): void;
  Embark(): void;
  Cancel(): void;
}

export interface WilsonBrokenTool {
  readonly prefab: string;
  readonly nobrokentoolfx?: boolean;
}

export interface WilsonCombat {
  readonly min_attack_period: number;
  InCooldown(): boolean;
  StartAttack(): void;
  CancelAttack(): void;
  SetTarget(target: PlayerActionTarget | undefined): void;
}

/** sg.statemem as SGwilson.lua's states keep it while they run; a field is nil until its state sets it. */
export interface WilsonStateMem {
  /** The buffered action a long action, a channel or a book state started with. */
  action: PlayerAction<WilsonAction> | null;
  /** bundle, bundling: the bundler moved on to the next bundling state, which keeps the sound and the bundling. */
  bundling: boolean;
  /** bundle_pst: the timeout wrapped the items. */
  finished: boolean;
  /** sleeping: the wakeup was asked for, not an interruption. */
  iswaking: boolean;
  /** knockout: a sleeper who never quite sleeps, and one who comes to before falling asleep. */
  isinsomniac: boolean;
  cometo: boolean;
  /** yawn: the yawn made the player groggy, and how long it knocks out for. */
  groggy: boolean;
  knockoutduration: number;
  /** The hop states: what the player enters on landing instead of hop_pst_complete. */
  queued_post_land_state: 'knockout';
  /** eat: the eating sound is still owned by the state and is killed at frame 70 or on exit (all food but GEARS). */
  doeatingsfx: boolean;
  /** use_beef_bell: the bell's _sound, rung at each timeline event. */
  sound: SoundEventPath;
  /** toolbroke: the broken tool's prefab, equipped again from the inventory on exit. */
  toolname: string;
  /** The slip states: the speed they slow down from. */
  speed: number;
  checkfall: boolean;
  slipping: boolean;
  unequipped: boolean;
  /** The talk overrides: stops the voice the state plays over its own clips. */
  talktask: () => void;
  /** sg.mem: game time until which a line said outside idle lasts, so that idle goes on with talk. */
  queuetalk_timeout: number;
  /** sg.mem: funnyidle alternates the character's own idle and the common one. */
  usecustomidle: boolean;
  idlerepeats: number;
  tweenElapsed: number;
  istweencomplete: boolean;
  usedamulet: boolean;
  /** remoteresurrect: the screen is black until the ghost reaches the resurrector or the state is cancelled. */
  faded: boolean;
  isresurrecting: boolean;
  castsound: SoundEventPath;
  stafflight: ReturnType<typeof SpawnCastingLight>;
  projectiledelay: number;
  projectilesound: SoundEventPath;
  /** attack: with the alarming clock, which was fuelled when the state began. */
  ispocketwatch: boolean;
  ispocketwatch_fueled: boolean;
  attacktarget: PlayerActionTarget;
  /** throw: the target of the last throw. */
  retarget: PlayerActionTarget;
  /** throw: the projectile has left the hand, so its own unequip does not interrupt the state. */
  thrown: boolean;
  book_fx: WilsonFx;
  fx_over: WilsonFx;
  fx_under: WilsonFx;
  not_interrupted: boolean;
  /** book2: the layer sound's scheduled play, cancelled on exit. */
  soundtask: () => void;
  symbolsoverridden: boolean;
  action_failed: boolean;
  /** portal_jumpin: where portal_jumpout teleports to. */
  dest: PortalJumpData;
  /** forcetele: staff.lua's pending teleport_continue / teleport_end, cancelled when the state is interrupted. */
  teleport_task: { Cancel(): void };
  /** quicktele: what blinkstaff.lua calls as the caster vanishes and reappears, and the deferred end of busy. */
  onstartblinking: () => void;
  onstopblinking: () => void;
  endbusy: boolean;
  /** pour: the can is empty, so no water shows and no sound plays. */
  nosound: boolean;
  /** jumpin: the teleporter jumped into, until it goes invalid. */
  target: JumpInTeleporter;
  /** jumpin: the teleporter took the player, who is hidden until it arrives. */
  isteleporting: boolean;
  /** ToggleOffPhysics: the state collides with the ground only until ToggleOnPhysics. */
  isphysicstoggle: boolean;
  /** jumpin: the state the teleporter sends the player to on arrival. */
  teleportarrivestate: 'jumpout';
  /** hop_pre / hop_loop: the hop collides with the ground only until the loop exits. */
  collisionmask: boolean;
  /** hop_pst: the state its animover goes to. */
  nextstate: 'hop_pst_complete' | 'knockout';
  /** migrate: the player entered it heavy lifting. */
  heavy: boolean;
  /** openwardrobe: the player is changing, so changeinwardrobe gives back the controls. */
  ischanging: boolean;
  /** openwardrobe, changeinwardrobe: the wardrobe has been told that the player is done. */
  isclosingwardrobe: boolean;
  /** changeinwardrobe: the player is inside, out of sight. */
  isplayerhidden: boolean;
  /** changeinwardrobe: the landing's scheduled sound. */
  task: () => void;
  /** The turns: transform_wereplayer went on to its form's state, and what the turn calls as it happens. */
  transforming: boolean;
  cb: (inst: WilsonStateInst) => void;
  /** gnaw: the state a recoiling swing enters. */
  recoilstate: 'gnaw_recoil';
  /** attack: as the beaver or the moose. */
  isbeaver: boolean;
  ismoose: boolean;
  /** chop: with a woodcutter's clips. */
  iswoodcutter: boolean;
  /** The charge: what it already hit, how long it has seen an edge, its dirt and the loops left. */
  targets: Set<PrefabInstance>;
  edgecount: number;
  trailtask: { Cancel(): void };
  loop: number;
  tackling: boolean;
  stopping: boolean;
  /** pocketwatch_cast, pocketwatch_warpback_pre: the watch's effect colour, the watch and its target. */
  castfxcolour: readonly [number, number, number];
  pocketwatch: ItemEntity;
  casttarget: PlayerActionTarget;
  stafffx: CastFx;
  /** pocketwatch_warpback_pre: where the cast watch takes the player. */
  warpback: WarpBackData;
  /** pocketwatch_warpback: the same, handed over by its pre state. */
  warpback_data: WarpBackData;
  /** pocketwatch_warpback(_pre): the next warp state goes on, so the exit restores nothing. */
  portaljumping: boolean;
  /** pocketwatch_openportal: the portal leads to where the caster is. */
  same_shard: boolean;
  snap_camera: boolean;
  queued_snap_camera: boolean;
}

/** rebirth: the effigy, whose skin the player steps out of. */
export interface RebirthSource {
  /** source:GetSkinBuild() */
  readonly skinId?: string;
}

/** The transform_wereplayer and transform_person events: the form turned to or from, and what the turn calls. */
export interface WereTransformData {
  readonly mode: 'beaver' | 'moose' | 'goose';
  readonly cb?: (inst: WilsonStateInst) => void;
}

/** The yawn event: the grogginess the yawn adds, and how long a knockout from it lasts. */
export interface YawnData {
  readonly grogginess?: number;
  readonly knockoutduration?: number;
}
/** hop_loop and hop_pst: what the state before queued for the landing. */
type HopData = Partial<Pick<WilsonStateMem, 'queued_post_land_state'>> | undefined;

/** The data GoToState passes the states that read it. */
export interface WilsonStateData {
  idle: boolean | undefined;
  talk: boolean | undefined;
  yawn: YawnData | undefined;
  hop_loop: HopData;
  hop_pst: HopData;
  toolbroke: WilsonBrokenTool | undefined;
  slip: number | undefined;
  slip_pst: number | undefined;
  slip_fall: number | undefined;
  book2: { readonly book_fx?: WilsonFx } | undefined;
  fishing: string | undefined;
  catchfish: string;
  portal_jumpin: PortalJumpData;
  portal_jumpout: PortalJumpData | undefined;
  jumpin: JumpInData;
  openwardrobe: OpenWardrobeData;
  changeinwardrobe: number;
  rebirth: RebirthSource | undefined;
  /** shallowcopy(inst.sg.statemem) of the state before. */
  pocketwatch_warpback: Partial<WilsonStateMem>;
  pocketwatch_warpback_pst: Partial<WilsonStateMem>;
  /** The talk voice shell_enter hands over. */
  shell_idle: (() => void) | undefined;
  transform_wereplayer: WereTransformData;
  transform_werebeaver: WilsonStateMem['cb'] | undefined;
  transform_beaver_person: WilsonStateMem['cb'] | undefined;
  transform_weremoose: WilsonStateMem['cb'] | undefined;
  transform_moose_person: WilsonStateMem['cb'] | undefined;
  transform_weregoose: WilsonStateMem['cb'] | undefined;
  transform_goose_person: WilsonStateMem['cb'] | undefined;
  tackle:
    | {
        readonly targets?: Set<PrefabInstance>;
        readonly edgecount?: number;
        readonly trail?: { Cancel(): void };
        readonly loop: number;
      }
    | undefined;
  /** The impact's own sound was skipped, so hit skips its too. */
  hit: 'noimpactsound' | undefined;
}

export interface WilsonStateSpec {
  mem: WilsonStateMem;
  data: WilsonStateData;
  action: PlayerAction;
}

export type WilsonState<N extends WilsonStateName = WilsonStateName> = StateDefinition<
  WilsonStateInst,
  WilsonStateName,
  WilsonStateSpec,
  N
>;
/** State({ name, ... }): the name picks the data its onenter reads. */
const State = <N extends WilsonStateName>(definition: WilsonState<N>) => DefineState(definition);
const ActionHandler = DefineActionHandler<WilsonStateInst, WilsonStateName, WilsonStateSpec>;
/**
 * (inst.talker_path_override or "dontstarve/characters/")..(inst.soundsname or inst.prefab).."/"..event. The sound
 * catalog has no event under the default folder for most characters, who sound `fallback` instead.
 */
function CharacterSound(
  inst: WilsonStateInst,
  event: 'hurt' | 'talk_LP' | 'death_voice' | 'yawn',
  fallback: SoundEventPath,
): SoundEventPath {
  return inst.talker_path_override === undefined
    ? fallback
    : (`${inst.talker_path_override}${inst.prefab}/${event}` as SoundEventPath);
}

/** Lua 269-276: `local function ClearStatusAilments`. Not ported: freezable and pinnable, which players lack. */
export function ClearStatusAilments(_inst: WilsonStateInst): void {
  //   if inst.components.freezable ~= nil and inst.components.freezable:IsFrozen() then
  //       inst.components.freezable:Unfreeze()
  //   end
  //   if inst.components.pinnable ~= nil and inst.components.pinnable:IsStuck() then
  //       inst.components.pinnable:Unstick()
  //   end
}

/** Lua 159-165: `local function DoHurtSound`. */
export function DoHurtSound(inst: WilsonStateInst): void {
  if (inst.hurtsoundoverride !== undefined) {
    inst.SoundEmitter.PlaySound(inst.hurtsoundoverride);
  } else if (!inst.hasTag('mime')) {
    inst.SoundEmitter.PlaySound(CharacterSound(inst, 'hurt', 'dontstarve/characters/wilson/hurt'));
  }
}

/** SGwilson.lua DoTalkSound: the default voice events for the characters with imported speech. */
const talkSounds = new Map<string, SoundEventPath>([
  ['wortox', 'dontstarve/characters/wortox/talk_LP'],
  ['wilson', 'dontstarve/characters/wilson/talk_LP'],
  ['woodie', 'dontstarve/characters/woodie/talk_LP'],
]);

/**
 * The yawns under the default voice folder. Not ported: wilson/yawn, stream 67 of a wilson.fsb newer than the one the
 * sound catalog's `wilson` streams are numbered by.
 */
const yawnSounds = new Map<string, SoundEventPath>([
  ['wortox', 'dontstarve/characters/wortox/yawn'],
  ['woodie', 'dontstarve/characters/woodie/yawn'],
]);

/** Lua 179-185: `local function DoYawnSound`. */
function DoYawnSound(inst: WilsonStateInst): void {
  const yawnSound = yawnSounds.get(inst.prefab);
  if (inst.yawnsoundoverride !== undefined) {
    // Lua 180-181
    inst.SoundEmitter.PlaySound(inst.yawnsoundoverride);
  } else if (!inst.hasTag('mime') && (inst.talker_path_override !== undefined || yawnSound !== undefined)) {
    // Lua 182-183
    inst.SoundEmitter.PlaySound(CharacterSound(inst, 'yawn', yawnSound!));
  }
}

function DoTalkSound(entity: WilsonStateInst): boolean {
  // Lua 176-178
  if (entity.talksoundoverride !== undefined) {
    entity.SoundEmitter.PlaySound(entity.talksoundoverride, 'talk');
    return true;
  }
  // Lua 179-182
  const talkSound = talkSounds.get(entity.prefab);
  const sound = entity.talker_path_override === undefined ? talkSound : CharacterSound(entity, 'talk_LP', talkSound!);
  if (sound && !entity.hasTag('mime')) {
    entity.SoundEmitter.PlaySound(sound, 'talk');
    return true;
  }
  return false;
}

function StopTalkSound(entity: WilsonStateInst): void {
  // Not ported (Lua 186-188): endtalksound, which plays unless the sound stops at once.
  entity.SoundEmitter.KillSound('talk');
}

function CancelTalk_Override(inst: WilsonStateInst): void {
  // Lua 193-197
  if (inst.sg.statemem.talktask) {
    inst.sg.statemem.talktask();
    inst.sg.statemem.talktask = undefined;
    StopTalkSound(inst);
  }
}

/** True: the state's own talk voice stands for the stategraph's `ontalk`. */
function OnTalk_Override(inst: WilsonStateInst): boolean {
  // Lua 201
  CancelTalk_Override(inst);
  // Lua 202-204
  if (DoTalkSound(inst)) {
    inst.sg.statemem.talktask = inst.sg.schedule(1.5 + Math.random() * 0.5, () => CancelTalk_Override(inst));
  }
  // Lua 205
  return true;
}

function OnDoneTalking_Override(inst: WilsonStateInst): boolean {
  // Lua 209-210
  CancelTalk_Override(inst);
  return true;
}

/**
 * SGwilson.lua SetSleeperSleepState / SetSleeperAwakeState: the player controller and the inventory bar. The grue,
 * talker IgnoreAll, firebug, map controls, OnSleepIn and popups are not ported.
 */
function SetSleeperSleepState(entity: WilsonStateInst): void {
  entity.controllerEnabled = false;
  entity.HUD?.controls?.HideCraftingAndInventory();
}
function SetSleeperAwakeState(entity: WilsonStateInst): void {
  entity.controllerEnabled = true;
  entity.HUD?.controls?.ShowCraftingAndInventory();
}

/** SGwilson.lua 2536-2546 */
const statue_symbols = [
  'ww_head',
  'ww_limb',
  'ww_meathand',
  'ww_shadow',
  'ww_torso',
  'frame',
  'rope_joints',
  'swap_grown',
] as const;

/** SGwilson.lua amulet_rebirth: the equipped body amulet is removed from the inventory and destroyed. */
function ConsumeEquippedAmulet(entity: WilsonStateInst): boolean {
  const inventory = entity.components.inventory;
  let item = inventory?.GetEquippedItem('body');
  // conventions-allow prefab-id-branch: SGwilson.lua amulet_rebirth itself tests item.prefab == "amulet".
  if (!inventory || item?.prefab !== 'amulet') {
    return false;
  }
  item = inventory.RemoveItem(item);
  if (!item) {
    return false;
  }
  item.remove();
  return true;
}

/** SGwilson.lua amulet_rebirth: every other entity with a sleeper within `radius` goes to sleep for `seconds`. */
function SleepNearby(entity: WilsonStateInst, radius: number, seconds: number): void {
  for (const v of TheSim.FindEntities(entity.position.x, entity.position.y, entity.position.z, radius * WORLD_SCALE)) {
    if (v !== (entity as object)) {
      v.components.sleeper?.GoToSleep(seconds);
    }
  }
}

/** SpawnPrefab("staff_castinglight") at the player, then stafflight:SetUp(colour, duration, delay). */
function SpawnCastingLight(
  entity: WilsonStateInst,
  colour: readonly [number, number, number],
  duration: number,
  delay: number,
  prefab: 'staff_castinglight' | 'staff_castinglight_small' = 'staff_castinglight',
) {
  const light = SpawnPrefab(prefab, entity.position.clone()) as CastFx | undefined;
  light?.SetUp?.(colour, duration, delay);
  return light;
}

/** SGwilson.lua: OverrideSymbol("watchprop", watch.AnimState:GetBuild(), "watchprop"). */
function OverrideWatchProp(inst: WilsonStateInst, watch: ItemEntity): void {
  const build = watch.AnimState.GetBuild();
  if (build !== undefined) {
    inst.AnimState.OverrideSymbol('watchprop', build, 'watchprop');
  }
}

/** SpawnPrefab(prefab) parented to the player, then fx:SetUp(colour or { 1, 1, 1 }). */
function SpawnCastFx(
  inst: WilsonStateInst,
  prefab: string,
  colour: readonly [number, number, number] | undefined,
): CastFx | undefined {
  const fx = SpawnPrefab(prefab, inst.position.clone()) as CastFx | undefined;
  if (fx !== undefined) {
    inst.AddChild?.(fx);
    fx.SetUp?.(colour ?? [1, 1, 1]);
  }
  return fx;
}

/** Whether `worldid` is nil or TheShard:GetShardId(). A world without a shard link is the only one. */
function IsSameShard(inst: WilsonStateInst, worldid: string | undefined): boolean {
  const shard = inst.worldServices?.shard;
  return worldid === undefined || shard === undefined || shard.worldid === worldid;
}

/** SGwilson.lua 9464-9472: use_beef_bell's inst.SoundEmitter:PlaySound(inst.sg.statemem.sound). */
const PlayBell = (inst: WilsonStateInst) => inst.SoundEmitter.PlaySound(inst.sg.statemem.sound!);

/** The slip states' statemem.speed, which each enters with; Lua errors on a missing one as this does. */
function slipSpeed(inst: WilsonStateInst): number {
  const speed = inst.sg.statemem.speed;
  if (speed === undefined) {
    throw new Error(`${inst.sg.stateName} has no statemem.speed`);
  }
  return speed;
}

/** SGwilson.lua toolbroke onexit: equip another equippable of the broken tool's prefab from the inventory. */
function EquipSameTool(entity: WilsonStateInst, toolname: string): void {
  const inventory = entity.components.inventory;
  const sameTool = inventory?.FindItem(item => item.prefab === toolname && item.components.equippable !== undefined);
  if (sameTool) {
    inventory!.EquipFromInventory(sameTool);
  }
}

/** SGwilson.lua: dontstarve/wilson/hit, then DoHurtSound. */
function playHitSounds(entity: WilsonStateInst): void {
  entity.SoundEmitter.PlaySound('dontstarve/wilson/hit');
  DoHurtSound(entity);
}

const clip = (key: WilsonAnimationKey, name: string = key): WilsonAnimationClip => ({ key, name });

/** TUNING.HUNGRY_THRESH */
const HUNGRY_THRESH = 0.333;

/** SGwilson.lua jumpin: MAX_JUMPIN_DIST and MAX_JUMPIN_SPEED, in DST units. */
const MAX_JUMPIN_DIST = 3;
const MAX_JUMPIN_SPEED = 6;

/** TUNING.WILSON_EMBARK_SPEED_MIN / _MAX / _BOOST, in DST units. */
const WILSON_EMBARK_SPEED_MIN = 4;
const WILSON_EMBARK_SPEED_MAX = 10;
const WILSON_EMBARK_SPEED_BOOST = 1.5;
/** SGwilson.lua's AddHopStates data.start_embarking_pre_frame. */
const START_EMBARKING_PRE_FRAME = 4 * FRAMES;
const BOAT_JUMP_SOUND = 'turnoftides/common/together/boat/jump';
/** SGwilson.lua hop_land_sound: no teetering platform is ported. */
const BOAT_JUMP_ON_SOUND = 'turnoftides/common/together/boat/jump_on';

/** mathutil.lua ReduceAngle: within (-180, 180]. */
function ReduceAngle(rot: number): number {
  return rot - 360 * Math.ceil((rot - 180) / 360);
}

const ROW_SPLASH_SOUND = 'turnoftides/common/together/water/splash/small';

/**
 * commonstates.lua 1917-1959 GetRowHandAndFacing: the rower stands sideways to the rim, on the side the stroke is
 * towards; nil off a boat.
 */
function GetRowHandAndFacing(inst: WilsonStateInst): { dir: number; lefthand: boolean } | undefined {
  // Lua 1918-1919
  const boat = inst.GetCurrentPlatform?.() as { GetAngleToPoint(point: ReadonlyVector3): number } | undefined;
  if (!boat) {
    return undefined;
  }
  // Lua 1920-1935
  const buffaction = inst.sg.getBufferedAction();
  const target = buffaction?.pos ?? buffaction?.target?.getPosition() ?? inst.position;
  const { x, z } = inst.position;
  // Lua 1936-1941
  let dir = boat.GetAngleToPoint(inst.position);
  let seg = Math.floor(dir / 45);
  let lefthand = dir / 45 - seg < 0.5;
  seg = (lefthand ? seg : seg + 1) * 45;
  // Lua 1942-1957. Not ported: a client controller, which rows straight out.
  if (x !== target.x || z !== target.z) {
    const dir2 = MathUtils.radToDeg(Math.atan2(z - target.z, target.x - x));
    const diff = ReduceAngle(dir2 - dir);
    if (diff > 0) {
      if (!lefthand) {
        lefthand = true;
        dir = seg + 1;
      }
    } else if (diff < 0 && lefthand) {
      lefthand = false;
      dir = seg - 1;
    }
  }
  // Lua 1958-1960
  if (dir === seg) {
    dir = seg + (lefthand ? 1 : -1);
  }
  return { dir, lefthand };
}

/** inst.Transform:SetRotation(dir), which the player's sprite is drawn facing. */
function SetRowFacing(inst: WilsonStateInst, dir: number): void {
  const from = new Vector3().copy(inst.position);
  const radians = MathUtils.degToRad(dir);
  const to = new Vector3(from.x + Math.cos(radians), from.y, from.z - Math.sin(radians));
  inst.ForceFacePoint(to);
}

/** The hop's collision mask: ground only, as hop_pre's timeout and hop_loop set it. */
function SetHopCollisionMask(inst: WilsonStateInst): void {
  inst.sg.statemem.collisionmask = true;
  inst.physics.SetCollisionMask(COLLISION.GROUND);
}

/**
 * The saved mask back: Physics:SetCollisionMask(inst.sg.statemem.collisionmask). The player's mask before a hop is
 * MakeCharacterPhysics's, which ToggleOnPhysics restores.
 */
function RestoreHopCollisionMask(inst: WilsonStateInst): void {
  if (inst.sg.statemem.collisionmask) {
    ToggleOnPhysics(inst);
  }
}

/** SGwilson.lua ToggleOffPhysics: the state collides with the ground only. */
function ToggleOffPhysics(inst: WilsonStateInst): void {
  inst.sg.statemem.isphysicstoggle = true;
  inst.physics.SetCollisionMask(COLLISION.GROUND);
}

/** Lua 376-385: `local function StartTeleporting` */
function StartTeleporting(inst: WilsonStateInst): void {
  inst.sg.statemem.isteleporting = true;
  inst.components.health?.SetInvincible(true);
  inst.controllerEnabled = false;
  inst.Hide();
  inst.DynamicShadow?.Enable(false);
}

/** Lua 387-396: `local function DoneTeleporting`. */
function DoneTeleporting(inst: WilsonStateInst): void {
  inst.sg.statemem.isteleporting = false;
  inst.components.health?.SetInvincible(false);
  inst.controllerEnabled = true;
  inst.Show();
  inst.DynamicShadow?.Enable(true);
}

/** SGwilson.lua ToggleOnPhysics. */
function ToggleOnPhysics(inst: WilsonStateInst): void {
  inst.sg.statemem.isphysicstoggle = undefined;
  inst.physics.SetCollisionMask(
    COLLISION.WORLD,
    COLLISION.OBSTACLES,
    COLLISION.SMALLOBSTACLES,
    COLLISION.CHARACTERS,
    COLLISION.GIANTS,
  );
}

/** SGwilson.lua idle onenter (ClearBufferedAction), then the movement the browser requested during the action. */
function onEnterIdle(inst: WilsonStateInst, pushanim: boolean): void {
  const graph = inst.sg;
  graph.releaseAction();
  // Lua's idle state stays while a pushed post-animation is still playing.
  if (!pushanim && graph.requestedMovement !== 'idle') {
    inst.sg.goToState(graph.requestedMovement);
    return;
  }
  // Lua 4126-4141. Not ported: mime.
  if (inst.sg.mem.queuetalk_timeout !== undefined) {
    const remaining_talk_time = inst.sg.mem.queuetalk_timeout - GetTime();
    inst.sg.mem.queuetalk_timeout = undefined;
    if (!(pushanim || inst.hasTag('ignoretalking')) && remaining_talk_time > 1 && !inst.hasTag('mime')) {
      inst.sg.goToState('talk');
      return;
    }
  }
  // Lua 4260-4285
  if (inst.hasTag('wereplayer')) {
    const idles: WilsonAnimationClip[] = [];
    if (inst.hasTag('groggy')) {
      // A groggy moose or goose goes straight back to idle_groggy from its walk.
      const skippre =
        (inst.hasTag('weremoose') || inst.hasTag('weregoose')) &&
        ['idle_walk_pst', 'idle_walk', 'idle_walk_pre'].includes(graph.currentClip?.name ?? '');
      if (!skippre) {
        idles.push(clip('idle', 'idle_groggy_pre'));
      }
      idles.push({ ...clip('idle', 'idle_groggy'), loop: true });
    } else {
      idles.push({ ...clip('idle', 'idle_loop'), loop: true });
    }
    if (pushanim) {
      graph.pushClips(idles);
    } else {
      graph.playClips(idles);
    }
    return;
  }
  // The heavy-lifting idle has no funny idles.
  const { sanity, temperature } = inst.components;
  let dofunny = !IsHeavyLifting(inst);
  let anims: WilsonAnimationClip[];
  if (IsHeavyLifting(inst)) {
    anims = [{ ...heavyClip('heavy_idle'), loop: true }];
  } else if (sanity?.sane.value === false) {
    // Not ported (Lua 4320-4324): idle_sanity_pre/loop and idle_lunacy_pre/loop; the plain idle stands for them.
    anims = [{ ...clip('idle', 'idle_loop'), loop: true }];
  } else if (temperature?.IsFreezing()) {
    // Lua 4326-4327
    anims = [clip('idle', 'idle_shiver_pre'), { ...clip('idle', 'idle_shiver_loop'), loop: true }];
  } else if (temperature?.IsOverheating()) {
    // Lua 4329-4331
    anims = [clip('idle', 'idle_hot_pre'), { ...clip('idle', 'idle_hot_loop'), loop: true }];
    dofunny = false;
  } else if (inst.hasTag('groggy')) {
    // Lua 4332-4336
    anims = [{ ...clip('idle', 'idle_groggy'), loop: true }];
    if (graph.currentAnimation !== 'yawn') {
      anims.unshift(clip('idle', 'idle_groggy_pre'));
    }
  } else {
    anims = [{ ...clip('idle', 'idle_loop'), loop: true }];
  }
  if (pushanim) {
    graph.pushClips(anims);
  } else {
    graph.playClips(anims);
  }
  if (dofunny) {
    graph.setTimeout(Math.random() * 4 + 2);
  }
}

/** Lua 4321-4371: funnyidle's onenter. */
function onEnterFunnyIdle(inst: WilsonStateInst): void {
  const { hunger, sanity, temperature } = inst.components;
  const { mem } = inst.sg;
  // Lua 4350: FunctionOrValue(inst.customidleanim, inst)
  const customidleanim = typeof inst.customidleanim === 'function' ? inst.customidleanim(inst) : inst.customidleanim;
  const funnyClip = (name: string) => inst.sg.playClips([clip('funnyidle', name)]);
  const current = temperature?.GetCurrent();
  // Lua 4429-4438. Not ported: IsFreezingEffectBlocked and IsOverheatingEffectBlocked, whose modifiers only unported effects set.
  if (current !== undefined && current < 5) {
    inst.sg.playClips([
      clip('funnyidle', 'idle_shiver_pre'),
      clip('funnyidle', 'idle_shiver_loop'),
      clip('funnyidle', 'idle_shiver_pst'),
    ]);
  } else if (current !== undefined && current > OVERHEAT_TEMP - 10) {
    inst.sg.playClips([
      clip('funnyidle', 'idle_hot_pre'),
      clip('funnyidle', 'idle_hot_loop'),
      clip('funnyidle', 'idle_hot_pst'),
    ]);
  } else if (hunger && hunger.GetPercent() < HUNGRY_THRESH) {
    // Lua 4333-4334
    funnyClip('hungry');
    inst.SoundEmitter.PlaySound('dontstarve/wilson/hungry');
  } else if (sanity?.IsInsanityMode() && sanity.GetPercent() < 0.5) {
    // Lua 4336
    funnyClip('idle_inaction_sanity');
  } else if (sanity?.IsLunacyMode() && sanity.GetPercent() > 0.5) {
    // Lua 4338
    funnyClip('idle_inaction_lunacy');
  } else if (inst.hasTag('groggy')) {
    // Lua 4446-4449
    inst.sg.playClips([
      clip('funnyidle', 'idle_groggy01_pre'),
      clip('funnyidle', 'idle_groggy01_loop'),
      clip('funnyidle', 'idle_groggy01_pst'),
    ]);
  } else if (customidleanim === undefined) {
    // Lua 4344
    funnyClip('idle_inaction');
  } else {
    // Not ported (Lua 4346-4349): skinner:GetItemIdleAnimationData and customidlestate.
    // Lua 4351-4354
    if (mem.idlerepeats === undefined) {
      mem.usecustomidle = Math.random() < 0.5;
      mem.idlerepeats = 0;
    }
    // Lua 4355-4360
    if (mem.idlerepeats > 1) {
      mem.idlerepeats -= 1;
    } else {
      mem.usecustomidle = !mem.usecustomidle;
      mem.idlerepeats = mem.usecustomidle ? 1 : Math.ceil((2 + Math.floor(Math.random() * 4)) * 0.5);
    }
    // Lua 4361-4369
    funnyClip(mem.usecustomidle ? customidleanim : 'idle_inaction');
  }
}

/** Lua 424-431: `local function GetUnequipState`. Not ported: the slip and tool_slip branches. */
function GetUnequipState(inst: WilsonStateInst, data: EventData<'unequip'>): 'item_hat' | 'item_in' {
  return inst.hasTag('wereplayer') || data.eslot === 'HANDS' ? 'item_in' : 'item_hat';
}
const fishingClip = (name: string): WilsonAnimationClip => clip('fishing', name);
const wardrobeClip = (name: string): WilsonAnimationClip => clip('wardrobe', name);
const heavyClip = (name: string): WilsonAnimationClip => clip('heavylifting', name);

/** inst.components.inventory:IsHeavyLifting() */
function IsHeavyLifting(inst: WilsonStateInst): boolean {
  return inst.components.inventory?.IsHeavyLifting() === true;
}

/** SGwilson.lua ForceStopHeavyLifting: the heavy body item is unequipped and dropped in a random direction. */
export function ForceStopHeavyLifting(inst: WilsonStateInst): void {
  const inventory = inst.components.inventory;
  if (inventory?.IsHeavyLifting()) {
    const item = inventory.GetEquippedItem('body');
    if (item) {
      // DropItem(Unequip(EQUIPSLOTS.BODY), true, true)
      inventory.DropItem(item, true, true);
    }
  }
}

/** TUNING.KNOCKOUT_SLEEP_TIME */
const KNOCKOUT_SLEEP_TIME = 30;

/** Lua 12715-12730: knockout's firedamage and cometo handlers, which are the same. */
function cometo(inst: WilsonStateInst): void {
  // Lua 12724. The drowning and falling tags are of states that are not ported.
  if (inst.sg.hasStateTag('sleeping') && !inst.sg.hasAnyStateTag('drowning', 'falling')) {
    // Lua 12725-12726
    inst.sg.statemem.iswaking = true;
    inst.sg.goToState('wakeup');
  } else {
    // Lua 12728
    inst.sg.statemem.cometo = true;
  }
}

/**
 * Implemented SGwilson.lua states, kept as explicit State tables in source order.
 * The player owns the components and AnimState. Its active graph owns the clip queue.
 * Mounted, character-specific, prediction, held-action repetition and pocket-rummage
 * branches require components not yet ported here; see docs/dst-stategraphs.md.
 */
const states: WilsonState[] = [
  State({
    // SGwilson.lua shave: the beard component (or shaveable) vets the target before the sound and clips start.
    name: 'shave',
    tags: ['doing', 'busy', 'shaving', 'nodangle'],
    onenter: inst => {
      inst.locomotor?.stop();
      const action = inst.sg.getBufferedAction();
      const doer = action?.doer,
        implement = action?.invobject,
        shavee = action?.target?.components;
      const verdict =
        implement?.components.shaver && doer
          ? (shavee?.beard?.ShouldTryToShave(undefined) ?? shavee?.shaveable?.CanShave(doer, implement))
          : undefined;
      if (!verdict?.ok) {
        inst.sg.failBufferedAction(verdict?.reason);
        inst.sg.goToState('idle');
        return;
      }
      inst.SoundEmitter.PlaySound('dontstarve/wilson/shave_LP', 'shave');
      inst.sg.playClips([clip('build_pre'), { ...clip('build_loop'), loop: true }]);
      inst.sg.statemem.action = action;
      inst.sg.setTimeout(1);
    },
    timeline: [TimeEvent(4 * FRAMES, inst => inst.sg.removeStateTag('busy'))],
    ontimeout: inst => {
      inst.sg.performBufferedAction();
      inst.sg.playClips([clip('build_pst')]);
      inst.sg.goToState('idle', true);
    },
    onexit: inst => {
      inst.SoundEmitter.KillSound('shave');
      if (inst.sg.getBufferedAction() === inst.sg.statemem.action) {
        inst.sg.clearBufferedAction();
      }
    },
  }),
  State({
    // SGwilson.lua tent: the bed vets the sleeper, then the player hides inside and is woken by movement.
    name: 'tent',
    tags: ['tent', 'busy', 'silentmorph'],
    onenter: inst => {
      inst.locomotor?.stop();
      const target = inst.sg.getBufferedAction()?.target;
      if (!target) {
        inst.sg.clearBufferedAction();
        inst.sg.goToState('idle');
        return;
      }
      // Caves and IsNearDanger are not ported.
      const siesta = target.hasTag('siestahut');
      const failreason: WilsonSleepAnnounce | undefined =
        siesta !== (clockstate.value.phase === 'day')
          ? siesta
            ? 'ANNOUNCE_NONIGHTSIESTA'
            : 'ANNOUNCE_NODAYSLEEP'
          : target.components?.burnable?.IsBurning()
            ? 'ANNOUNCE_NOSLEEPONFIRE'
            : // You can still sleep if your hunger will bottom out, but not absolutely.
              (inst.components.hunger?.current ?? 0) < CALORIES_MED
              ? 'ANNOUNCE_NOHUNGERSLEEP'
              : undefined;
      if (failreason) {
        inst.sg.clearBufferedAction();
        inst.sg.goToState('idle');
        const script = GetString(inst, failreason);
        if (script !== undefined) {
          inst.components.talker?.Say(script);
        }
        return;
      }
      inst.sg.playClips([clip('pickup')]);
      inst.sg.setTimeout(6 * FRAMES);
      SetSleeperSleepState(inst);
    },
    ontimeout: inst => {
      const tent = inst.sg.getBufferedAction()?.target;
      if (
        !tent ||
        !tent.components.sleepingbag ||
        !tent.hasTag('tent') ||
        tent.hasTag('hassleeper') ||
        tent.hasTag('siestahut') !== (clockstate.value.phase === 'day') ||
        tent.components.burnable?.IsBurning()
      ) {
        // Edge cases, don't bother with fail dialogue.
        inst.sg.clearBufferedAction();
        inst.sg.playClips([clip('pickup_pst')]);
        inst.sg.goToState('idle', true);
        return;
      }
      inst.sg.performBufferedAction();
      inst.sg.releaseAction();
      inst.Hide();
      inst.sg.addStateTag('sleeping');
      inst.sg.removeStateTag('busy');
      inst.controllerEnabled = true;
    },
    events: [
      // Movement while asleep wakes the sleeper first (Lua: the locomote handler's bedroll/tent branch).
      EventHandler('locomote', inst => {
        if (inst.sg.hasStateTag('sleeping')) {
          inst.components.sleepingbaguser?.bed?.DoWakeUp();
        }
      }),
    ],
    onexit: inst => {
      const sleepingbag = inst.components.sleepingbaguser?.bed;
      inst.Show();
      if (sleepingbag) {
        // Interrupted while "sleeping".
        sleepingbag.DoWakeUp(true);
        SetSleeperAwakeState(inst);
      } else if (!inst.sg.statemem.iswaking) {
        // Interrupted before "sleeping", or woken through the wakeup state.
        SetSleeperAwakeState(inst);
      }
    },
  }),
  State({
    // SGwilson.lua bedroll: the player lies down on the bedroll it uses and sleeps on it until movement, the day, fire
    // or its bag wakes it. Caves, IsNearDanger and OnSleepIn's _sleepinghandsitem arm swap are not ported.
    name: 'bedroll',
    tags: ['bedroll', 'busy', 'nomorph'],
    onenter: inst => {
      inst.locomotor?.stop();
      let failreason: string | undefined =
        clockstate.value.phase === 'day'
          ? 'ANNOUNCE_NODAYSLEEP'
          : // You can still sleep if your hunger will bottom out, but not absolutely.
            (inst.components.hunger?.current ?? 0) < CALORIES_MED
            ? 'ANNOUNCE_NOHUNGERSLEEP'
            : undefined;
      if (failreason === undefined && inst.components.sleepingbaguser) {
        failreason = inst.components.sleepingbaguser.ShouldSleep()[1];
      }
      if (failreason !== undefined) {
        inst.sg.clearBufferedAction();
        inst.sg.goToState('idle');
        const script = GetString(inst, failreason);
        if (script !== undefined) {
          inst.components.talker?.Say(script);
        }
        return;
      }
      inst.sg.playClips([clip('action_uniqueitem_pre'), clip('bedroll')]);
      SetSleeperSleepState(inst);
    },
    timeline: [TimeEvent(20 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/wilson/use_bedroll'))],
    events: [
      EventHandler('firedamage', inst => {
        if (inst.sg.hasStateTag('sleeping')) {
          inst.sg.statemem.iswaking = true;
          inst.sg.goToState('wakeup');
        }
      }),
      EventHandler('animqueueover', inst => {
        if (!inst.sg.animationDone) {
          return;
        }

        if (
          clockstate.value.phase === 'day' ||
          inst.components.health?.takingfiredamage ||
          inst.components.burnable?.IsBurning()
        ) {
          inst.sg.clearBufferedAction();
          inst.sg.statemem.iswaking = true;
          inst.sg.goToState('wakeup');
        } else if (inst.sg.getBufferedAction()) {
          inst.sg.performBufferedAction();
          inst.controllerEnabled = true;
          inst.sg.addStateTag('sleeping');
          inst.sg.addStateTag('silentmorph');
          inst.sg.removeStateTag('nomorph');
          inst.sg.removeStateTag('busy');
          inst.sg.playClips([{ ...clip('bedroll_sleep_loop'), loop: true }]);
        } else {
          inst.sg.statemem.iswaking = true;
          inst.sg.goToState('wakeup');
        }
      }),
      // Movement while asleep wakes the sleeper first (Lua: the locomote handler's bedroll/tent branch).
      EventHandler('locomote', inst => {
        if (inst.sg.hasStateTag('sleeping')) {
          inst.components.sleepingbaguser?.bed?.DoWakeUp();
        }
      }),
    ],
    onexit: inst => {
      const sleepingbag = inst.components.sleepingbaguser?.bed;
      if (sleepingbag) {
        // Interrupted while "sleeping".
        sleepingbag.DoWakeUp(true);
        SetSleeperAwakeState(inst);
      } else if (!inst.sg.statemem.iswaking) {
        // Interrupted before "sleeping".
        SetSleeperAwakeState(inst);
      }
    },
  }),
  State({
    name: 'wakeup',
    tags: ['busy', 'waking', 'nomorph', 'nodangle'],
    onenter: inst => {
      inst.controllerEnabled = false;
      // A bedroll sleeper gets up from the roll; any other sleeper plays wakeup unless it already is.
      const current = inst.sg.currentAnimation;
      if (current === 'bedroll' || current === 'bedroll_sleep_loop') {
        inst.sg.playClips([clip('bedroll_wakeup')]);
      } else if (current !== 'bedroll_wakeup' && current !== 'wakeup') {
        inst.sg.playClips([clip('wakeup')]);
      }
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => SetSleeperAwakeState(inst),
  }),
  State({
    // SGwilson.lua 12667-12763
    name: 'knockout',
    tags: ['busy', 'knockout', 'nopredict', 'nomorph'],
    onenter: inst => {
      // Lua 12672-12674
      ForceStopHeavyLifting(inst);
      inst.locomotor?.stop();
      inst.sg.releaseAction();
      // Lua 12676
      inst.sg.statemem.isinsomniac = inst.hasTag('insomniac');
      // Not ported (Lua 12678-12682): riding, whose rider falls off first.
      //   if inst.components.rider:IsRiding() then
      //     inst.sg:AddStateTag("dismounting")
      //     inst.sg.statemem.wasdismounting = true
      //     inst.AnimState:PlayAnimation("fall_off")
      //     inst.SoundEmitter:PlaySound("dontstarve/beefalo/saddle/dismount")
      // Lua 12684
      inst.sg.playClips([clip(inst.sg.statemem.isinsomniac ? 'insomniac_dozy' : 'dozy')]);
      // Lua 12687
      SetSleeperSleepState(inst);
      // Lua 12689
      inst.sg.setTimeout(KNOCKOUT_SLEEP_TIME);
    },
    timeline: [
      // Lua 12694-12698
      TimeEvent(32 * FRAMES, inst => inst.sg.addStateTag('lyingdown')),
      // Not ported (Lua 12699-12703): the same at frame 22 + 32, after wasdismounting.
    ],
    // Lua 12706-12711
    ontimeout: inst => {
      if (inst.components.grogginess === undefined) {
        inst.sg.statemem.iswaking = true;
        inst.sg.goToState('wakeup');
      }
    },
    events: [
      // Lua 12715-12722
      EventHandler('firedamage', inst => cometo(inst)),
      // Lua 12723-12730
      EventHandler('cometo', inst => cometo(inst)),
      // Lua 12731-12746
      EventHandler('animover', inst => {
        // Lua 12732
        if (inst.sg.animationDone) {
          // Not ported (Lua 12733-12736): dismounting.
          // Lua 12737
          if (inst.sg.statemem.cometo) {
            // Lua 12738-12739
            inst.sg.statemem.iswaking = true;
            inst.sg.goToState('wakeup');
          } else {
            // Lua 12741-12743
            inst.sg.playClips([
              { ...clip(inst.sg.statemem.isinsomniac ? 'insomniac_sleep_loop' : 'sleep_loop'), loop: true },
            ]);
            inst.sg.addStateTag('sleeping');
            inst.sg.addStateTag('lyingdown');
          }
        }
      }),
    ],
    // Lua 12749-12762
    onexit: inst => {
      if (inst.components.grogginess) {
        // Lua 12751-12752
        inst.components.grogginess.knockedout = false;
        inst.components.grogginess.CapToResistance();
      }
      // Not ported (Lua 12754-12757): dismounting, interrupted.
      // Lua 12758-12760
      if (!inst.sg.statemem.iswaking) {
        SetSleeperAwakeState(inst);
      }
    },
  }),
  State({
    // SGwilson.lua 19588-19654
    name: 'yawn',
    tags: ['busy', 'yawn', 'pausepredict'],
    onenter: (inst, data) => {
      // Lua 19593-19595
      ForceStopHeavyLifting(inst);
      inst.locomotor?.stop();
      inst.sg.releaseAction();
      // Not ported (Lua 19597-19599): RemotePausePrediction; there is one simulation.
      // Lua 19601-19604
      if (data?.grogginess !== undefined && data.grogginess > 0 && inst.components.grogginess !== undefined) {
        // Lua 19605-19606: the yawn state tag keeps the grogginess from knocking the player out yet.
        // Lua 19607-19609
        inst.sg.statemem.groggy = true;
        inst.sg.statemem.knockoutduration = data.knockoutduration;
        inst.components.grogginess.AddGrogginess(data.grogginess, data.knockoutduration);
      }
      // Lua 19612
      inst.sg.playClips([clip('yawn')]);
    },
    timeline: [
      // Not ported (Lua 19617-19622): the mount's yell.
      // Lua 19623-19627
      TimeEvent(8 * FRAMES, inst => {
        if (inst.hasTag('weregoose')) {
          DoYawnSound(inst);
        }
      }),
      // Lua 19628-19632
      TimeEvent(15 * FRAMES, inst => {
        if (!inst.hasTag('weregoose')) {
          DoYawnSound(inst);
        }
      }),
    ],
    events: [
      // Lua 19637-19642
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.removeStateTag('yawn');
          inst.sg.goToState('idle');
        }
      }),
    ],
    // Lua 19645-19653
    onexit: inst => {
      if (inst.sg.statemem.groggy && !inst.sg.hasStateTag('yawn') && inst.components.grogginess !== undefined) {
        // Lua 19649-19651: a little more grogginess triggers the knockout the yawn held back.
        inst.components.grogginess.AddGrogginess(0.01, inst.sg.statemem.knockoutduration);
      }
    },
  }),
  State({
    // SGwilson.lua quicktele, unmounted (the rider's player_atk clips are not ported). inst:Hide() also hides the
    // DynamicShadow.
    name: 'quicktele',
    tags: ['doing', 'busy', 'canrotate'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([clip('atk_pre'), clip('atk')]);
      inst.SoundEmitter.PlaySound('dontstarve/wilson/attack_weapon');
      // called by blinkstaff component
      inst.sg.statemem.onstartblinking = () => {
        inst.sg.addStateTag('noattack');
        inst.components.health?.SetInvincible(true);
        inst.Hide();
      };
      inst.sg.statemem.onstopblinking = () => {
        inst.sg.removeStateTag('noattack');
        if (inst.sg.statemem.endbusy) {
          inst.sg.removeStateTag('busy');
        }
        inst.components.health?.SetInvincible(false);
        inst.Show();
      };
    },
    timeline: [
      TimeEvent(8 * FRAMES, inst => {
        inst.sg.performBufferedAction();
      }),
      TimeEvent(18 * FRAMES, inst => {
        if (inst.sg.hasStateTag('noattack')) {
          inst.sg.statemem.endbusy = true;
        } else {
          inst.sg.removeStateTag('busy');
        }
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      if (inst.sg.hasStateTag('noattack')) {
        // interrupted
        inst.components.health?.SetInvincible(false);
        inst.Show();
      }
    },
  }),
  State({
    // SGwilson.lua jumpin_pre. The heavy-lifting clip is not ported: nothing heavy can be carried.
    name: 'jumpin_pre',
    tags: ['doing', 'busy', 'canrotate'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([clip('jump_pre')]);
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          if (inst.sg.getBufferedAction()) {
            inst.sg.performBufferedAction();
          } else {
            inst.sg.goToState('idle');
          }
        }
      }),
    ],
  }),
  State({
    // SGwilson.lua jumpin, without the heavy-lifting branches and teleporterexit (a temporary exit).
    name: 'jumpin',
    tags: ['doing', 'busy', 'canrotate', 'nopredict', 'nomorph'],
    onenter: (inst, data) => {
      ToggleOffPhysics(inst);
      inst.locomotor?.stop();
      inst.sg.statemem.target = data.teleporter;
      let pos: ReadonlyVector3 | undefined;
      if (data.teleporter?.components.teleporter) {
        data.teleporter.components.teleporter.RegisterTeleportee(inst);
        pos = data.teleporter.position;
      }
      inst.sg.playClips([clip('jump')]);
      if (pos) {
        inst.ForceFacePoint(pos);
        // GetDistanceSqToPoint, in DST units.
        const distsq = inst.position.distanceToSquared(pos) / (WORLD_SCALE * WORLD_SCALE);
        if (distsq <= 0.25 * 0.25) {
          inst.sg.statemem.speed = 0;
        } else if (distsq >= MAX_JUMPIN_DIST * MAX_JUMPIN_DIST) {
          inst.sg.statemem.speed = MAX_JUMPIN_SPEED;
        } else {
          inst.sg.statemem.speed = (MAX_JUMPIN_SPEED * Math.sqrt(distsq)) / MAX_JUMPIN_DIST;
        }
      } else {
        inst.sg.statemem.speed = 0;
      }
      inst.motorSpeed = inst.sg.statemem.speed * 0.5;
      // this can be overriden in the teleporter component
      inst.sg.statemem.teleportarrivestate = 'jumpout';
    },
    timeline: [
      TimeEvent(0.5 * FRAMES, inst => (inst.motorSpeed = (inst.sg.statemem.speed ?? 0) * 0.75)),
      TimeEvent(1 * FRAMES, inst => {
        inst.motorSpeed = inst.sg.statemem.speed ?? 0;
        inst.SoundEmitter.PlaySound('wanda1/wanda/jump_whoosh');
      }),
      TimeEvent(15 * FRAMES, inst => {
        // Physics:Stop
        inst.motorSpeed = undefined;
        // this is just hacked in here to make the sound play BEFORE the player hits the wormhole
        const target = inst.sg.statemem.target;
        if (target !== undefined) {
          if (target.isValid()) {
            target.PushEvent('starttravelsound', inst);
          } else {
            inst.sg.statemem.target = undefined;
          }
        }
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (!inst.sg.animationDone) {
          return;
        }

        const teleporter = inst.sg.statemem.target?.isValid()
          ? inst.sg.statemem.target.components.teleporter
          : undefined;
        // Unregister first before actually teleporting
        teleporter?.UnregisterTeleportee(inst);
        if (teleporter?.Activate(inst)) {
          inst.sg.statemem.isteleporting = true;
          inst.components.health?.SetInvincible(true);
          inst.controllerEnabled = false;
          // inst:Hide() also hides the DynamicShadow.
          inst.Hide();
          return;
        }
        inst.sg.goToState('jumpout');
      }),
    ],
    onexit: inst => {
      if (inst.sg.statemem.isphysicstoggle) {
        ToggleOnPhysics(inst);
      }
      inst.motorSpeed = undefined;
      if (inst.sg.statemem.isteleporting) {
        inst.components.health?.SetInvincible(false);
        inst.controllerEnabled = true;
        inst.Show();
      } else if (inst.sg.statemem.target?.isValid()) {
        inst.sg.statemem.target.components.teleporter?.UnregisterTeleportee(inst);
      }
    },
  }),
  State({
    // SGwilson.lua jumpout, without the heavy-lifting branches.
    name: 'jumpout',
    tags: ['doing', 'busy', 'canrotate', 'nopredict', 'nomorph'],
    onenter: inst => {
      ToggleOffPhysics(inst);
      inst.locomotor?.stop();
      inst.sg.playClips([clip('jumpout')]);
      inst.motorSpeed = 4;
    },
    timeline: [
      TimeEvent(10 * FRAMES, inst => (inst.motorSpeed = 3)),
      TimeEvent(15 * FRAMES, inst => (inst.motorSpeed = 2)),
      TimeEvent(15.2 * FRAMES, inst => {
        if (inst.sg.statemem.isphysicstoggle) {
          ToggleOnPhysics(inst);
        }
        inst.SoundEmitter.PlaySound('dontstarve/movement/bodyfall_dirt');
      }),
      TimeEvent(17 * FRAMES, inst => (inst.motorSpeed = 1)),
      TimeEvent(18 * FRAMES, inst => (inst.motorSpeed = undefined)),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      if (inst.sg.statemem.isphysicstoggle) {
        ToggleOnPhysics(inst);
      }
      // The idle state's locomotor:Stop() stops a motor the interrupted state left running.
      inst.motorSpeed = undefined;
    },
  }),
  State({
    // commonstates.lua AddHopStates hop_pre with wait_for_pre. pre_onenter's floating branch belongs to the
    // unported floating states, and the heavy-lifting clips to heavy items.
    name: 'hop_pre',
    tags: ['doing', 'nointerrupt', 'busy', 'boathopping', 'jumping', 'autopredict', 'nomorph', 'nosleep'],
    onenter: inst => {
      const embark = inst.components.embarker!.GetEmbarkPosition();
      inst.ForceFacePoint({ x: embark.x, y: 0, z: embark.z });
      inst.sg.playClips([clip('boat_jump_pre')]);
      inst.sg.setTimeout(START_EMBARKING_PRE_FRAME);
    },
    timeline: [
      TimeEvent(0, inst => {
        // locomotor:RunSpeed() * GetSpeedMultiplier() is GetRunSpeed().
        inst.components.embarker!.embark_speed = Math.min(
          Math.max(inst.runSpeed + WILSON_EMBARK_SPEED_BOOST, WILSON_EMBARK_SPEED_MIN),
          WILSON_EMBARK_SPEED_MAX,
        );
      }),
    ],
    ontimeout: inst => {
      SetHopCollisionMask(inst);
      inst.components.embarker!.StartMoving();
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.statemem.not_interrupted = true;
          // Lua 837
          inst.sg.goToState('hop_loop', { queued_post_land_state: inst.sg.statemem.queued_post_land_state });
        }
      }),
    ],
    onexit: inst => {
      if (!inst.sg.statemem.not_interrupted) {
        RestoreHopCollisionMask(inst);
        inst.components.embarker!.Cancel();
      }
    },
  }),
  State({
    // commonstates.lua AddHopStates hop_loop; SGwilson.lua's loop_onenter only swaps prediction tags.
    name: 'hop_loop',
    tags: ['doing', 'nointerrupt', 'busy', 'boathopping', 'jumping', 'autopredict', 'nomorph', 'nosleep'],
    onenter: (inst, data) => {
      // Lua 869
      inst.sg.statemem.queued_post_land_state = data?.queued_post_land_state;
      inst.sg.playClips([{ ...clip('boat_jump_loop'), loop: true }]);
      // statemem.collisionmask: the mask hop_pre saved, or the current one; both are the character's.
      SetHopCollisionMask(inst);
      inst.components.embarker!.StartMoving();
      inst.addTag('ignorewalkableplatforms');
    },
    timeline: [TimeEvent(0, inst => inst.SoundEmitter.PlaySound(BOAT_JUMP_SOUND))],
    events: [
      EventHandler('done_embark_movement', inst => {
        // landed_in_water picks landed_in_falling_state only with a drownable, which is not ported.
        inst.sg.statemem.not_interrupted = true;
        // Lua 887
        inst.sg.goToState('hop_pst', { queued_post_land_state: inst.sg.statemem.queued_post_land_state });
      }),
    ],
    onexit: inst => {
      RestoreHopCollisionMask(inst);
      inst.removeTag('ignorewalkableplatforms');
      if (!inst.sg.statemem.not_interrupted) {
        inst.components.embarker!.Cancel();
      }
      // locomotor.isrunning pushes locomote: the requested movement resumes from idle.
    },
  }),
  State({
    // commonstates.lua AddHopStates hop_pst with wait_for_pre: the clip plays out, then hop_pst_complete.
    name: 'hop_pst',
    tags: ['doing', 'nointerrupt', 'boathopping', 'jumping', 'autopredict', 'nomorph', 'nosleep'],
    onenter: (inst, data) => {
      inst.sg.playClips([clip('boat_jump_pst')]);
      inst.components.embarker!.Embark();
      // Lua 933-934
      inst.sg.statemem.nextstate = data?.queued_post_land_state ?? 'hop_pst_complete';
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState(inst.sg.statemem.nextstate ?? 'hop_pst_complete');
        }
      }),
    ],
    onexit: inst => {
      // Delay since inst:GetCurrentPlatform() may not be updated yet

      inst.DoTaskInTime(0, () => {
        if (inst.GetCurrentPlatform?.() !== undefined) {
          inst.SoundEmitter.PlaySound(BOAT_JUMP_ON_SOUND);
        }
      });
    },
  }),
  State({
    // commonstates.lua AddHopStates hop_pst_complete: idle, which resumes the requested movement.
    name: 'hop_pst_complete',
    tags: ['autopredict', 'nomorph', 'nosleep'],
    onenter: inst => inst.sg.goToState('idle'),
  }),
  State({
    // SGwilson.lua forcetele. ClearStatusAilments and the rider's ActualDismount are not ported: no status ailment or
    // mount is. inst:Hide() also hides the DynamicShadow.
    name: 'forcetele',
    tags: ['busy', 'nopredict', 'nomorph'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.components.health?.SetInvincible(true);
      inst.Hide();
      inst.ScreenFade?.(false, 2);
      inst.controllerEnabled = false;
    },
    onexit: inst => {
      inst.components.health?.SetInvincible(false);
      inst.Show();
      if (inst.sg.statemem.teleport_task !== undefined) {
        // Still have a running teleport_task. Interrupt!
        inst.sg.statemem.teleport_task.Cancel();
        inst.sg.statemem.teleport_task = undefined;
        inst.ScreenFade?.(true, 0.5);
      }
      inst.controllerEnabled = true;
    },
  }),
  State({
    name: 'toolbroke',
    tags: ['busy', 'pausepredict'],
    onenter: (inst, tool) => {
      inst.locomotor?.stop();
      inst.sg.playClips([clip('hit')]);
      inst.SoundEmitter.PlaySound('dontstarve/wilson/use_break');
      inst.AnimState.Hide('ARM_carry');
      inst.AnimState.Show('ARM_normal');
      if (!tool?.nobrokentoolfx) {
        SpawnPrefab('brokentool', inst.position.clone());
      }
      inst.sg.statemem.toolname = tool?.prefab;
      inst.sg.setTimeout(10 * FRAMES);
    },
    ontimeout: inst => inst.sg.goToState('idle', true),
    onexit: inst => {
      const toolname = inst.sg.statemem.toolname;
      if (toolname !== undefined) {
        EquipSameTool(inst, toolname);
      }
    },
  }),
  State({
    name: 'give',
    tags: ['giving'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([clip('give'), clip('give_pst')]);
    },
    timeline: [TimeEvent(13 * FRAMES, inst => inst.sg.performBufferedAction())],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    // Lua 6648-6674
    name: 'usewardrobe',
    tags: ['doing', 'busy'],
    onenter: inst => {
      // Lua 6653-6655
      inst.locomotor?.stop();
      inst.sg.playClips([clip('give'), clip('give_pst')]);
    },
    timeline: [
      TimeEvent(13 * FRAMES, inst => {
        // Lua 6661-6662
        inst.sg.removeStateTag('busy');
        inst.sg.performBufferedAction();
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        // Lua 6669-6671
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    // Lua 6676-6746. Not ported: opening it from a gift (data.openinggift) and the groomer's popups.
    name: 'openwardrobe',
    tags: ['inwardrobe', 'busy', 'pausepredict'],
    onenter: (inst, data) => {
      // Lua 6683-6685
      inst.locomotor?.stop();
      inst.sg.releaseAction();
      // Lua 6687-6688
      inst.sg.playClips([wardrobeClip('idle_wardrobe1_pre'), { ...wardrobeClip('idle_wardrobe1_loop'), loop: true }]);
      // Lua 6690-6694. Not ported: RemotePausePrediction and EnableMapControls.
      inst.controllerEnabled = false;
      // Lua 6695
      inst.HUD?.controls?.HideCraftingAndInventory();
      // Not ported (Lua 6696-6697): the other popups it closes are not ported, and a disabled controller offers no
      // actions.
      //   inst:PushEvent("ms_closepopups")
      //   inst:ShowActions(false)
      // Lua 6708
      inst.ShowPopUp(POPUPS.WARDROBE, true, data.target);
    },
    events: [
      EventHandler('firedamage', inst => {
        // Lua 6719
        inst.sg.goToState('idle');
        // Lua 6721-6723
        const script = GetString(inst, 'ANNOUNCE_NOWARDROBEONFIRE');
        if (script !== undefined) {
          inst.components.talker?.Say(script);
        }
      }),
    ],
    onexit: inst => {
      // Lua 6731
      inst.ShowPopUp(POPUPS.WARDROBE, false);
      // Lua 6733-6744
      if (!inst.sg.statemem.ischanging) {
        inst.controllerEnabled = true;
        inst.HUD?.controls?.ShowCraftingAndInventory();
        if (!inst.sg.statemem.isclosingwardrobe) {
          inst.sg.statemem.isclosingwardrobe = true;
          POPUPS.WARDROBE.Close(inst);
        }
      }
    },
  }),
  State({
    // Lua 6748-6803
    name: 'changeinwardrobe',
    tags: ['inwardrobe', 'busy', 'nopredict', 'silentmorph'],
    onenter: (inst, delay) => {
      // This state is only valid as a substate of openwardrobe
      // Lua 6754-6758. Hide also hides the DynamicShadow.
      inst.Hide();
      inst.sg.statemem.isplayerhidden = true;
      inst.sg.setTimeout(delay);
    },
    ontimeout: inst => {
      // Lua 6762-6765
      inst.sg.playClips([wardrobeClip('jumpout_wardrobe')]);
      inst.Show();
      inst.sg.statemem.isplayerhidden = undefined;
      // Lua 6766-6769
      inst.sg.statemem.task = inst.sg.schedule(4.5 * FRAMES, () => {
        inst.sg.statemem.task = undefined;
        inst.SoundEmitter.PlaySound('dontstarve/movement/bodyfall_dirt');
      });
    },
    events: [
      EventHandler('animover', inst => {
        // Lua 6775-6777
        if (!inst.sg.statemem.isplayerhidden && inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      // Lua 6782-6785
      inst.sg.statemem.task?.();
      inst.sg.statemem.task = undefined;
      // Lua 6786-6790
      if (inst.sg.statemem.isplayerhidden) {
        inst.Show();
        inst.sg.statemem.isplayerhidden = undefined;
      }
      // Lua 6791-6797: cleanup from openwardrobe state
      inst.controllerEnabled = true;
      inst.HUD?.controls?.ShowCraftingAndInventory();
      // Lua 6798-6801
      if (!inst.sg.statemem.isclosingwardrobe) {
        inst.sg.statemem.isclosingwardrobe = true;
        POPUPS.WARDROBE.Close(inst);
      }
    },
  }),
  State({
    name: 'catchonfire',
    tags: ['igniting'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([clip('light_fire'), clip('light_fire_pst')]);
    },
    timeline: [TimeEvent(13 * FRAMES, inst => inst.sg.performBufferedAction())],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  // SGwilson.lua "Slipping states". Footsteps (PlayFootstep) and analog-stick polling are not ported;
  // held movement keys push "locomote" each frame while slipping instead.
  State({
    name: 'slip',
    tags: ['busy', 'nopredict', 'nomorph', 'jumping', 'overridelocomote'],
    onenter: (inst, speed) => {
      ForceStopHeavyLifting(inst);
      inst.locomotor?.stop();
      inst.sg.clearBufferedAction();
      // Lua 24038-24039
      if (inst.components.slipperyfeet) {
        inst.components.slipperyfeet.SetCurrent(0);
      }
      inst.sg.playClips([clip('slip_pre'), clip('slip_loop')]);
      inst.SoundEmitter.PlaySound('dontstarve/movement/iceslab_slipping');
      inst.sg.statemem.speed = speed ?? inst.runSpeed;
      inst.motorSpeed = inst.sg.statemem.speed * 0.6;
    },
    timeline: [
      TimeEvent(6 * FRAMES, inst => (inst.motorSpeed = slipSpeed(inst) * 0.3)),
      TimeEvent(10 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/movement/iceslab_slipping')),
      TimeEvent(12 * FRAMES, inst => (inst.motorSpeed = slipSpeed(inst) * 0.25)),
      TimeEvent(18 * FRAMES, inst => {
        inst.motorSpeed = slipSpeed(inst) * 0.2;
        inst.sg.statemem.checkfall = true;
      }),
      TimeEvent(20 * FRAMES, inst =>
        inst.SoundEmitter.PlaySound('dontstarve/movement/iceslab_slipping', undefined, 0.5),
      ),
    ],
    events: [
      EventHandler('locomote', inst => {
        if (inst.wantsToMoveForward && inst.sg.statemem.checkfall) {
          inst.sg.statemem.slipping = true;
          inst.sg.goToState('slip_fall', slipSpeed(inst) * 0.25);
        }
      }),
      EventHandler('animqueueover', inst => {
        if (!inst.sg.animationDone) {
          return;
        }
        inst.sg.statemem.slipping = true;
        inst.sg.goToState('slip_pst', inst.sg.statemem.speed);
      }),
    ],
    onexit: inst => {
      if (inst.sg.statemem.slipping) {
        return;
      }
      inst.motorSpeed = undefined;
      inst.locomotor?.stop();
    },
  }),
  State({
    name: 'slip_pst',
    tags: ['busy', 'nopredict', 'nomorph', 'jumping'],
    onenter: (inst, speed) => {
      inst.sg.playClips([clip('slip_pst')]);
      inst.sg.statemem.speed = speed ?? inst.runSpeed;
      inst.motorSpeed = inst.sg.statemem.speed * 0.15;
    },
    timeline: [TimeEvent(2 * FRAMES, inst => (inst.motorSpeed = slipSpeed(inst) * 0.1))],
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      inst.motorSpeed = undefined;
      inst.locomotor?.stop();
    },
  }),
  State({
    name: 'slip_fall',
    tags: ['busy', 'nopredict', 'nomorph', 'jumping'],
    onenter: (inst, speed) => {
      ForceStopHeavyLifting(inst);
      inst.locomotor?.stop();
      inst.sg.clearBufferedAction();
      // Lua 24159-24160
      if (inst.components.slipperyfeet) {
        inst.components.slipperyfeet.SetCurrent(0);
      }
      inst.sg.playClips([clip('slip_fall_pre')]);
      inst.SoundEmitter.PlaySound('dontstarve/movement/slip_fall_whoop');
      if (typeof speed === 'number') {
        inst.sg.statemem.speed = speed;
        inst.motorSpeed = speed * 0.8;
      }
    },
    timeline: [
      TimeEvent(10 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/movement/slip_fall_thud')),
      // The source holds frame 13's speed for two frames on purpose.
      ...(
        [
          [11, 0.64],
          [13, 0.32],
          [14, 0.16],
          [15, 0.08],
          [16, 0.04],
          [17, 0],
        ] as const
      ).map(([frame, factor]) =>
        TimeEvent<WilsonStateInst, WilsonStateName, WilsonStateSpec>(frame * FRAMES, inst => {
          if (frame === 11) {
            DoHurtSound(inst);
          }
          if (typeof inst.sg.statemem.speed === 'number') {
            inst.motorSpeed = inst.sg.statemem.speed * factor;
          }
        }),
      ),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('slip_fall_loop');
        }
      }),
    ],
    onexit: inst => {
      if (typeof inst.sg.statemem.speed !== 'number') {
        return;
      }
      inst.motorSpeed = undefined;
      inst.locomotor?.stop();
    },
  }),
  State({
    name: 'slip_fall_loop',
    tags: ['busy', 'nomorph', 'overridelocomote'],
    onenter: inst => {
      ForceStopHeavyLifting(inst);
      inst.locomotor?.stop();
      inst.sg.clearBufferedAction();
      // Lua 24236-24237
      if (inst.components.slipperyfeet) {
        inst.components.slipperyfeet.SetCurrent(0);
      }
      inst.sg.playClips([clip('slip_fall_idle')]);
    },
    events: [
      EventHandler('locomote', inst => {
        if (inst.wantsToMoveForward) {
          inst.sg.goToState('slip_fall_pst');
        }
      }),
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('slip_fall_pst');
        }
      }),
    ],
  }),
  State({
    name: 'slip_fall_pst',
    tags: ['busy', 'nomorph'],
    onenter: inst => inst.sg.playClips([clip('slip_fall_pst')]),
    timeline: [TimeEvent(12 * FRAMES, inst => inst.sg.goToState('idle', true))],
  }),
  State({
    name: 'talk',
    tags: ['idle', 'talking'],
    onenter: (inst, noanim) => {
      if (noanim !== true) {
        // The channel-casting dial clips belong to unported channelcasters.
        inst.sg.playClips([
          IsHeavyLifting(inst) ? { ...heavyClip('heavy_dial_loop'), loop: true } : { ...clip('dial_loop'), loop: true },
        ]);
      }
      DoTalkSound(inst);
      inst.sg.setTimeout(1.5 + Math.random() * 0.5);
    },
    ontimeout: inst => inst.sg.goToState('idle'),
    events: [EventHandler('donetalking', inst => inst.sg.goToState('idle'))],
    onexit: inst => StopTalkSound(inst),
  }),
  State({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: (inst, pushanim) => onEnterIdle(inst, pushanim === true),
    // Lua 4308-4315. Not ported: GetRoyaltyTarget and bow.
    ontimeout: inst => inst.sg.goToState('funnyidle'),
  }),
  State({
    // Lua 4317-4382
    name: 'funnyidle',
    tags: ['idle', 'canrotate'],
    onenter: onEnterFunnyIdle,
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    // Lua 2782-2805
    name: 'becomeyounger_wanda',
    tags: ['nomorph'],
    onenter: inst => {
      ForceStopHeavyLifting(inst);
      inst.locomotor?.stop();
      inst.sg.playClips([clip('wanda_young')]);
    },
    timeline: [
      TimeEvent(0, inst => {
        inst.SoundEmitter.PlaySound('wanda2/characters/wanda/younger_transition');
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    // Lua 2807-2830
    name: 'becomeolder_wanda',
    tags: ['nomorph', 'nodangle'],
    onenter: inst => {
      ForceStopHeavyLifting(inst);
      inst.locomotor?.stop();
      inst.sg.playClips([clip('wanda_old')]);
    },
    timeline: [
      TimeEvent(0, inst => {
        inst.SoundEmitter.PlaySound('wanda2/characters/wanda/older_transition');
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    name: 'mine_start',
    tags: ['premine', 'working'],
    onenter: inst => inst.sg.playClips([clip('pickaxe_pre')]),
    events: [
      EventHandler('unequip', inst => inst.sg.goToState('idle')),
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('mine');
        }
      }),
    ],
  }),
  State({
    name: 'mine',
    tags: ['premine', 'mining', 'working'],
    onenter: inst => inst.sg.playClips([clip('pickaxe_loop')]),
    timeline: [
      TimeEvent(7 * FRAMES, inst => {
        // commonstates.lua PlayMiningFX: its ice and moon glass sounds are not in the sound catalog, and mining_fx is not ported.
        inst.SoundEmitter.PlaySound('dontstarve/wilson/use_pick_rock');
        inst.sg.performBufferedAction();
      }),
      TimeEvent(9 * FRAMES, inst => inst.sg.removeStateTag('premine')),
      // Source frame 14: held-action repetition needs playercontroller/workable.
    ],
    events: [
      EventHandler('unequip', inst => inst.sg.goToState('idle')),
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.playClips([clip('pickaxe_pst')]);
          inst.sg.goToState('idle', true);
        }
      }),
    ],
  }),
  State({
    name: 'chop_start',
    tags: ['prechop', 'working'],
    onenter: inst => inst.sg.playClips([clip(inst.hasTag('woodcutter') ? 'woodie_chop_pre' : 'chop_pre')]),
    events: [
      EventHandler('unequip', inst => inst.sg.goToState('idle')),
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('chop');
        }
      }),
    ],
  }),
  State({
    name: 'chop',
    tags: ['prechop', 'chopping', 'working'],
    onenter: inst => {
      inst.sg.statemem.iswoodcutter = inst.hasTag('woodcutter');
      inst.sg.playClips([clip(inst.sg.statemem.iswoodcutter ? 'woodie_chop_loop' : 'chop_loop')]);
    },
    timeline: [
      TimeEvent(2 * FRAMES, inst => inst.sg.performBufferedAction()),
      // Lua 4953-4982: the woodcutter's chop.
      TimeEvent(5 * FRAMES, inst => {
        if (inst.sg.statemem.iswoodcutter) {
          inst.sg.removeStateTag('prechop');
        }
      }),
      TimeEvent(9 * FRAMES, inst => inst.sg.removeStateTag('prechop')),
      TimeEvent(12 * FRAMES, inst => {
        if (inst.sg.statemem.iswoodcutter) {
          inst.sg.removeStateTag('chopping');
        }
      }),
      // Source frame 14: held-action repetition needs playercontroller/workable.
      TimeEvent(16 * FRAMES, inst => inst.sg.removeStateTag('chopping')),
    ],
    events: [
      EventHandler('unequip', inst => inst.sg.goToState('idle')),
      // There is no chop_pst animation.
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    name: 'hammer_start',
    tags: ['prehammer', 'working'],
    onenter: inst => inst.sg.playClips([clip('pickaxe_pre')]),
    events: [
      EventHandler('unequip', inst => inst.sg.goToState('idle')),
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('hammer');
        }
      }),
    ],
  }),
  State({
    name: 'hammer',
    tags: ['prehammer', 'hammering', 'working'],
    onenter: inst => inst.sg.playClips([clip('pickaxe_loop')]),
    timeline: [
      TimeEvent(7 * FRAMES, inst => {
        // The hammer's hit_skin_sound is not ported.
        inst.SoundEmitter.PlaySound('dontstarve/wilson/hit');
        inst.sg.performBufferedAction();
      }),
      TimeEvent(9 * FRAMES, inst => inst.sg.removeStateTag('prehammer')),
      // Source frame 14: held-action repetition needs playercontroller/workable.
    ],
    events: [
      EventHandler('unequip', inst => inst.sg.goToState('idle')),
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.playClips([clip('pickaxe_pst')]);
          inst.sg.goToState('idle', true);
        }
      }),
    ],
  }),
  State({
    name: 'terraform',
    tags: ['busy'],
    onenter: inst => inst.sg.playClips([clip('shovel_pre'), clip('shovel_loop')]),
    timeline: [
      TimeEvent(25 * FRAMES, inst => {
        const revision = inst.sg.stateRevision;
        inst.sg.performBufferedAction();
        if (inst.sg.stateRevision !== revision) {
          return;
        }
        inst.sg.removeStateTag('busy');
        inst.SoundEmitter.PlaySound('dontstarve/wilson/dig');
      }),
    ],
    events: [
      EventHandler('unequip', inst => inst.sg.goToState('idle')),
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.playClips([clip('shovel_pst')]);
          inst.sg.goToState('idle', true);
        }
      }),
    ],
  }),
  // commonstates.lua AddRowStates(states, false).
  State({
    name: 'row',
    tags: ['rowing', 'doing'],
    onenter: inst => {
      const facing = GetRowHandAndFacing(inst);
      inst.addTag('is_rowing');
      inst.locomotor?.stop();
      if (facing) {
        SetRowFacing(inst, facing.dir);
      }
      inst.sg.playClips([clip('row_pre'), clip(facing?.lefthand ? 'row_medium_off' : 'row_medium')]);
    },
    onexit: inst => inst.removeTag('is_rowing'),
    timeline: [
      TimeEvent(5 * FRAMES, inst => inst.SoundEmitter.PlaySound(ROW_SPLASH_SOUND)),
      TimeEvent(8 * FRAMES, inst => inst.sg.performBufferedAction()),
      TimeEvent(13 * FRAMES, inst => inst.sg.removeStateTag('rowing')),
    ],
    events: [
      EventHandler('unequip', inst => inst.sg.goToState('idle')),
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('row_idle');
        }
      }),
    ],
  }),
  State({
    name: 'row_fail',
    tags: ['busy', 'row_fail'],
    onenter: inst => {
      const facing = GetRowHandAndFacing(inst);
      const revision = inst.sg.stateRevision;
      inst.sg.performBufferedAction();
      // The failed stroke wore out the oar, whose unequip left the state.
      if (inst.sg.stateRevision !== revision) {
        return;
      }
      inst.addTag('is_row_failing');
      inst.locomotor?.stop();
      if (facing) {
        SetRowFacing(inst, facing.dir);
      }
      inst.sg.playClips([clip('row_fail_pre'), clip(facing?.lefthand ? 'row_fail_off' : 'row_fail')]);
    },
    onexit: inst => inst.removeTag('is_row_failing'),
    timeline: [
      TimeEvent(5 * FRAMES, inst => inst.SoundEmitter.PlaySound(ROW_SPLASH_SOUND)),
      TimeEvent(13 * FRAMES, inst => inst.SoundEmitter.PlaySound(ROW_SPLASH_SOUND)),
    ],
    events: [
      EventHandler('unequip', inst => inst.sg.goToState('idle')),
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('row_idle');
        }
      }),
    ],
  }),
  State({
    name: 'row_idle',
    onenter: inst => inst.sg.setTimeout(4 * FRAMES),
    ontimeout: inst => {
      inst.sg.playClips([clip('row_idle_pst')]);
      inst.sg.goToState('idle', true);
    },
  }),
  State({
    name: 'dig_start',
    tags: ['predig', 'working'],
    onenter: inst => inst.sg.playClips([clip('shovel_pre')]),
    events: [
      EventHandler('unequip', inst => inst.sg.goToState('idle')),
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('dig');
        }
      }),
    ],
  }),
  State({
    name: 'dig',
    tags: ['predig', 'digging', 'working'],
    onenter: inst => inst.sg.playClips([clip('shovel_loop')]),
    timeline: [
      TimeEvent(15 * FRAMES, inst => {
        inst.sg.removeStateTag('predig');
        inst.SoundEmitter.PlaySound('dontstarve/wilson/dig');
        inst.sg.performBufferedAction();
      }),
      // Source frame 35: held-action repetition needs playercontroller/workable.
    ],
    events: [
      EventHandler('unequip', inst => inst.sg.goToState('idle')),
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.playClips([clip('shovel_pst')]);
          inst.sg.goToState('idle', true);
        }
      }),
    ],
  }),
  State({
    name: 'bugnet_start',
    tags: ['prenet', 'working', 'autopredict'],
    onenter: inst => inst.sg.playClips([clip('bugnet_pre')]),
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('bugnet');
        }
      }),
    ],
  }),
  State({
    name: 'bugnet',
    tags: ['prenet', 'netting', 'working', 'autopredict'],
    onenter: inst => inst.sg.playClips([clip('bugnet')]),
    timeline: [
      TimeEvent(10 * FRAMES, inst => {
        const revision = inst.sg.stateRevision;
        inst.sg.performBufferedAction();
        if (inst.sg.stateRevision !== revision) {
          return;
        }
        inst.sg.removeStateTag('prenet');
        inst.SoundEmitter.PlaySound('dontstarve/wilson/dig');
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    // SGwilson.lua eat: the long eat for MEAT and "sloweat" food. Feeding by another player, souls, heavy lifting,
    // queued post-eat states and hunger pausing belong to unported branches.
    name: 'eat',
    tags: ['busy', 'nodangle', 'keep_pocket_rummage'],
    onenter: inst => {
      inst.locomotor?.stop();
      const food = inst.sg.getBufferedAction()?.invobject;
      inst.sg.statemem.doeatingsfx = food?.components.edible?.foodtype !== 'GEARS';
      inst.sg.playClips([clip('eat_pre'), clip('eat')]);
    },
    timeline: [
      // DoEatSound(inst): the eating handle, unless one is already playing.
      TimeEvent(6 * FRAMES, inst => {
        if (inst.sg.statemem.doeatingsfx && !inst.SoundEmitter.PlayingSound('eating')) {
          inst.SoundEmitter.PlaySound('dontstarve/wilson/eat', 'eating');
        }
      }),
      TimeEvent(28 * FRAMES, inst => {
        inst.sg.performBufferedAction();
      }),
      TimeEvent(30 * FRAMES, inst => {
        inst.sg.removeStateTag('busy');
      }),
      TimeEvent(70 * FRAMES, inst => {
        if (inst.sg.statemem.doeatingsfx) {
          inst.sg.statemem.doeatingsfx = false;
          inst.SoundEmitter.KillSound('eating');
        }
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      if (inst.sg.statemem.doeatingsfx) {
        inst.SoundEmitter.KillSound('eating');
      }
    },
  }),
  State({
    name: 'quickeat',
    tags: ['busy', 'keep_pocket_rummage'],
    // SGwilson.lua quickeat: the drink clips for fooddrink-tagged food.
    onenter: inst => {
      const food = inst.sg.getBufferedAction()?.invobject;
      inst.sg.statemem.doeatingsfx = food?.components.edible?.foodtype !== 'GEARS';
      inst.sg.playClips(
        inst.sg.isDrinking
          ? [clip('quick_drink_pre'), clip('quick_drink')]
          : [clip('quick_eat_pre'), clip('quick_eat')],
      );
    },
    timeline: [
      // DoEatSound(inst): the eating handle, unless one is already playing.
      TimeEvent(10 * FRAMES, inst => {
        if (inst.sg.statemem.doeatingsfx && !inst.SoundEmitter.PlayingSound('eating')) {
          inst.SoundEmitter.PlaySound(inst.sg.isDrinking ? 'dontstarve/wilson/sip' : 'dontstarve/wilson/eat', 'eating');
        }
      }),
      TimeEvent(12 * FRAMES, inst => {
        const revision = inst.sg.stateRevision;
        inst.sg.performBufferedAction();
        if (inst.sg.stateRevision === revision) {
          inst.sg.removeStateTag('busy');
        }
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      if (inst.sg.statemem.doeatingsfx) {
        inst.SoundEmitter.KillSound('eating');
      }
    },
  }),
  State({
    name: 'doshortaction',
    tags: ['doing', 'busy', 'keepchannelcasting', 'keep_pocket_rummage'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([clip('pickup'), clip('pickup_pst')]);
      inst.sg.statemem.action = inst.sg.getBufferedAction();
      inst.sg.setTimeout(10 * FRAMES);
    },
    timeline: [
      TimeEvent(6 * FRAMES, inst => {
        inst.sg.removeStateTag('busy');
        inst.sg.performBufferedAction();
      }),
    ],
    ontimeout: inst => inst.sg.goToState('idle', true),
    onexit: inst => {
      if (inst.sg.getBufferedAction() === inst.sg.statemem.action) {
        inst.sg.clearBufferedAction();
      }
    },
  }),
  State({
    // SGwilson.lua heavylifting_start: the lift's follow-through, from the equip of a heavy body item.
    name: 'heavylifting_start',
    tags: ['busy', 'pausepredict'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.clearBufferedAction();
      inst.sg.playClips([heavyClip('heavy_pickup_pst')]);
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    // SGwilson.lua heavylifting_stop: the heavy body item came off; the stun lasts six frames.
    name: 'heavylifting_stop',
    tags: ['busy', 'pausepredict'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.clearBufferedAction();
      inst.sg.playClips([clip('pickup'), clip('pickup_pst')]);
      inst.sg.setTimeout(6 * FRAMES);
    },
    ontimeout: inst => inst.sg.goToState('idle', true),
  }),
  State({
    // SGwilson.lua heavylifting_item_hat: another slot's equip or unequip while carrying.
    name: 'heavylifting_item_hat',
    tags: ['busy', 'pausepredict'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.clearBufferedAction();
      inst.sg.playClips([heavyClip('heavy_item_hat'), heavyClip('heavy_item_hat_pst')]);
      inst.sg.setTimeout(12 * FRAMES);
    },
    ontimeout: inst => inst.sg.goToState('idle', true),
  }),
  State({
    // SGwilson.lua heavylifting_drop: DROP while carrying puts the heavy item down at frame 10.
    name: 'heavylifting_drop',
    tags: ['doing', 'busy'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([heavyClip('heavy_item_hat'), heavyClip('heavy_item_hat_pst')]);
      inst.sg.statemem.action = inst.sg.getBufferedAction();
      inst.sg.setTimeout(12 * FRAMES);
    },
    timeline: [
      TimeEvent(10 * FRAMES, inst => {
        inst.sg.removeStateTag('busy');
        inst.sg.performBufferedAction();
      }),
    ],
    // pickup_pst should still be playing
    ontimeout: inst => inst.sg.goToState('idle', true),
    onexit: inst => {
      if (inst.sg.getBufferedAction() === inst.sg.statemem.action) {
        inst.sg.clearBufferedAction();
      }
    },
  }),
  State({
    name: 'migrate',
    tags: ['doing', 'busy'],
    onenter: inst => {
      inst.sg.statemem.heavy = IsHeavyLifting(inst);
      inst.locomotor?.stop();
      inst.sg.playClips([inst.sg.statemem.heavy ? heavyClip('heavy_item_hat') : clip('pickup')]);
      inst.sg.statemem.action = inst.sg.getBufferedAction();
    },
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone && !inst.sg.performBufferedAction()) {
          inst.sg.playClips([inst.sg.statemem.heavy ? heavyClip('heavy_item_hat_pst') : clip('pickup_pst')]);
          inst.sg.goToState('idle', true);
        }
      }),
    ],
    onexit: inst => {
      if (inst.sg.getBufferedAction() === inst.sg.statemem.action) {
        inst.sg.clearBufferedAction();
      }
    },
  }),
  State({
    name: 'shell_enter',
    tags: ['hiding', 'notalking', 'shell', 'nomorph', 'busy', 'nopredict'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([clip('hideshell')]);
      inst.sg.setTimeout(23 * FRAMES);
    },
    timeline: [TimeEvent(6 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/movement/foley/hideshell'))],
    events: [
      EventHandler('ontalk', OnTalk_Override),
      EventHandler('donetalking', OnDoneTalking_Override),
      // The default unequip handler is ignored while busy.
      EventHandler('unequip', (inst, data) => inst.sg.goToState(GetUnequipState(inst, data))),
    ],
    ontimeout: inst => {
      // Transfer talk task to shell_idle state
      const { talktask } = inst.sg.statemem;
      inst.sg.statemem.talktask = undefined;
      inst.sg.goToState('shell_idle', talktask);
    },
    onexit: CancelTalk_Override,
  }),
  State({
    name: 'shell_idle',
    tags: ['hiding', 'notalking', 'shell', 'nomorph', 'idle'],
    onenter: (inst, talktask) => {
      inst.locomotor?.stop();
      inst.sg.pushClips([clip('hideshell_idle')]);
      // Transferred over from shell_enter so it doesn't cut off abruptly
      inst.sg.statemem.talktask = talktask;
    },
    events: [
      EventHandler('ontalk', inst => {
        inst.sg.pushClips([clip('hitshell'), clip('hideshell_idle')]);
        return OnTalk_Override(inst);
      }),
      EventHandler('donetalking', OnDoneTalking_Override),
    ],
    onexit: CancelTalk_Override,
  }),
  State({
    name: 'shell_hit',
    tags: ['hiding', 'shell', 'nomorph', 'busy', 'pausepredict'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.clearBufferedAction();
      inst.sg.playClips([clip('hitshell')]);
      inst.SoundEmitter.PlaySound('dontstarve/wilson/hit');
      inst.sg.setTimeout(3 * FRAMES);
    },
    events: [
      EventHandler('unequip', inst => {
        inst.sg.statemem.unequipped = true;
      }),
    ],
    ontimeout: inst => inst.sg.goToState(inst.sg.statemem.unequipped ? 'idle' : 'shell_idle'),
  }),
  State({
    // SGwilson.lua hit: player_actions' 21-frame `hit` stuns for min(21, 6) frames.
    name: 'hit',
    tags: ['busy', 'pausepredict', 'keepchannelcasting'],
    onenter: (inst, frozen) => {
      ForceStopHeavyLifting(inst);
      inst.locomotor?.stop();
      inst.sg.clearBufferedAction();
      inst.sg.playClips([clip('hit')]);
      // Lua 12563-12568
      if (frozen !== 'noimpactsound') {
        inst.SoundEmitter.PlaySound('dontstarve/wilson/hit');
      }
      DoHurtSound(inst);
      // some of the woodie's were-transforms have shorter hit anims
      inst.sg.setTimeout(Math.min(inst.AnimState.GetCurrentAnimationLength(), 6 * FRAMES));
    },
    ontimeout: inst => {
      inst.sg.removeStateTag('keepchannelcasting');
      inst.sg.goToState('idle', true);
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    // SGwilson.lua portal_rez: the player appears black inside the portal, then tweens back to full colour.
    name: 'portal_rez',
    tags: ['busy', 'nopredict', 'silentmorph'],
    onenter: inst => {
      inst.controllerEnabled = false;
      inst.sg.playClips([{ ...clip('idle', 'idle_loop'), loop: true }]);
      inst.AnimState.SetMultColour(0, 0, 0, 1);
      inst.Hide();
      inst.sg.statemem.tweenElapsed = undefined;
    },
    onupdate: (inst, dt) => {
      // components/colourtweener.lua StartTween({ 1, 1, 1, 1 }, 14 * FRAMES): a linear blend from black.
      if (inst.sg.statemem.tweenElapsed === undefined) {
        return;
      }
      const elapsed = Math.min(inst.sg.statemem.tweenElapsed + dt, PORTAL_REZ_TWEEN_TIME);
      inst.sg.statemem.tweenElapsed = elapsed;
      const level = elapsed / PORTAL_REZ_TWEEN_TIME;
      inst.AnimState.SetMultColour(level, level, level, 1);
      if (elapsed >= PORTAL_REZ_TWEEN_TIME) {
        inst.sg.statemem.istweencomplete = true;
        inst.sg.goToState('idle');
      }
    },
    timeline: [
      TimeEvent(12 * FRAMES, inst => {
        inst.Show();
      }),
      TimeEvent(72 * FRAMES, inst => {
        inst.sg.statemem.tweenElapsed = 0;
      }),
    ],
    onexit: inst => {
      // In case of interruptions
      inst.Show();
      inst.controllerEnabled = true;
      inst.components.health?.SetInvincible(false);
      if (!inst.sg.statemem.istweencomplete) {
        inst.AnimState.SetMultColour(1, 1, 1, 1);
      }
    },
  }),
  State({
    // SGwilson.lua amulet_rebirth: the resurrecting amulet is consumed while its light and sounds play.
    name: 'amulet_rebirth',
    tags: ['busy', 'nopredict', 'silentmorph'],
    onenter: inst => {
      inst.controllerEnabled = false;
      inst.sg.playClips([clip('amulet_rebirth')]);
      inst.AnimState.OverrideSymbol('FX', 'player_amulet_resurrect', 'FX');
      inst.components.health?.SetInvincible(true);
      inst.ShowHUD(false);
      inst.sg.statemem.usedamulet = ConsumeEquippedAmulet(inst);
    },
    timeline: [
      TimeEvent(0, inst => {
        SpawnCastingLight(inst, [150 / 255, 46 / 255, 46 / 255], 1.7, 1);
        inst.SoundEmitter.PlaySound('dontstarve/common/rebirth_amulet_raise');
      }),
      TimeEvent(60 * FRAMES, inst => {
        inst.SoundEmitter.PlaySound('dontstarve/common/rebirth_amulet_poof');
      }),
      TimeEvent(80 * FRAMES, inst => {
        SleepNearby(inst, 10, 20);
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      if (inst.sg.statemem.usedamulet && !!!inst.components.inventory?.GetEquippedItem('body')) {
        inst.AnimState.ClearOverrideSymbol('swap_body');
      }
      inst.ShowHUD(true);
      inst.controllerEnabled = true;
      inst.components.health?.SetInvincible(false);
      inst.AnimState.ClearOverrideSymbol('FX');
    },
  }),
  State({
    // Lua 3407-3470
    name: 'rebirth',
    tags: ['nopredict', 'silentmorph'],
    onenter: (inst, source) => {
      inst.controllerEnabled = false;
      inst.sg.playClips([clip('rebirth')]);
      const skin_build = source?.skinId;
      for (const v of statue_symbols) {
        if (skin_build !== undefined) {
          inst.AnimState.OverrideItemSkinSymbol(v, skin_build, v, inst.prefab, 'wilsonstatue');
        } else {
          inst.AnimState.OverrideSymbol(v, 'wilsonstatue', v);
        }
      }
      inst.components.health?.SetInvincible(true);
      inst.ShowHUD(false);
      // Not ported (Lua 3427): the camera has no per-player distance. inst:SetCameraDistance(12)
    },
    timeline: [
      // Lua 3432-3437 play dontstarve/common/dropwood at frames 16 and 45, an event no FEV defines.
      TimeEvent(92 * FRAMES, inst => {
        inst.SoundEmitter.PlaySound('dontstarve/common/rebirth');
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      for (const v of statue_symbols) {
        inst.AnimState.ClearOverrideSymbol(v);
      }
      inst.controllerEnabled = true;
      inst.components.health?.SetInvincible(false);
      inst.ShowHUD(true);
      // Not ported (Lua 3466-3468): inst:SetCameraDistance(), and SerializeUserSession, as the game saves whole worlds.
    },
  }),
  State({
    // Lua 15248-15276
    name: 'rewindtime_rebirth',
    tags: ['busy', 'nopredict', 'silentmorph'],
    onenter: inst => {
      inst.controllerEnabled = false;
      inst.sg.playClips([clip('death_reverse')]);
      inst.components.health?.SetInvincible(false);
      inst.ShowHUD(false);
      // Not ported: the camera has no per-player distance. inst:SetCameraDistance(12)
    },
    timeline: [
      TimeEvent(FRAMES, inst => {
        inst.SoundEmitter.PlaySound('wanda1/wanda/rewindtime_rebirth');
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      SetSleeperAwakeState(inst);
      inst.ShowHUD(true);
      // Not ported: inst:SetCameraDistance(), and SerializeUserSession, as the game saves whole worlds.
    },
  }),
  State({
    // SGwilson.lua death, the unmounted Wilson branch (no vinesave, backup body, revivable corpse or hosted death).
    // animover hands the player to player_common's OnMakePlayerGhost (ghostenabled); the revivable corpse and playerdied branches are not ported.
    name: 'death',
    tags: ['busy', 'dead', 'pausepredict', 'nomorph'],
    onenter: inst => {
      ForceStopHeavyLifting(inst);
      inst.locomotor?.stop();
      inst.sg.releaseAction();
      if (!inst.hasTag('wereplayer')) {
        inst.SoundEmitter.PlaySound('dontstarve/wilson/death');
      }
      if (inst.deathsoundoverride !== undefined) {
        inst.SoundEmitter.PlaySound(inst.deathsoundoverride);
      } else if (!inst.hasTag('mime')) {
        inst.SoundEmitter.PlaySound(CharacterSound(inst, 'death_voice', 'dontstarve/characters/maxwell/death_voice'));
      }
      inst.deathHost?.dropEverything();
      inst.sg.playClips([clip('death', inst.deathanimoverride)]);
      // playercontroller:Enable(false)
      inst.controllerEnabled = false;
    },
    events: [
      EventHandler('animover', inst => {
        if (!inst.sg.animationDone) {
          return;
        }
        // if we are not on valid ground then don't drop a skeleton
        inst.PushEvent('makeplayerghost', {
          skeleton: inst.deathHost?.isPassableAtPoint() ?? false,
        });
      }),
    ],
  }),
  State({
    name: 'item_in',
    tags: ['idle', 'nodangle', 'keepchannelcasting'],
    onenter: inst => inst.sg.playClips([clip('item_in')]),
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    name: 'item_hat',
    tags: ['idle', 'keepchannelcasting'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([clip('item_hat')]);
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    name: 'item_out',
    tags: ['idle', 'nodangle', 'keepchannelcasting'],
    onenter: inst => inst.sg.playClips([clip('item_out')]),
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    name: 'castspell',
    tags: ['doing', 'busy', 'canrotate'],
    onenter: inst => {
      inst.sg.playClips([clip('staff_pre'), clip('staff')]);
      inst.controllerEnabled = false;
      inst.locomotor?.stop();
      inst.sg.statemem.castsound =
        inst.sg.getBufferedAction()?.invobject?.castsound ?? 'dontstarve/wilson/use_gemstaff';
      inst.sg.statemem.stafflight = SpawnCastingLight(
        inst,
        inst.sg.getBufferedAction()?.invobject?.fxcolour ?? [1, 1, 1],
        1.9,
        0.33,
      );
    },
    timeline: [
      TimeEvent(13 * FRAMES, inst => {
        // onenter always sets castsound; the engine's PlaySound(nil) plays nothing.
        if (inst.sg.statemem.castsound) {
          inst.SoundEmitter.PlaySound(inst.sg.statemem.castsound);
        }
      }),
      TimeEvent(53 * FRAMES, inst => {
        inst.sg.statemem.stafflight = undefined; // Can't be cancelled anymore
        inst.sg.performBufferedAction();
      }),
      TimeEvent(69 * FRAMES, inst => {
        inst.sg.removeStateTag('busy');
        inst.controllerEnabled = true;
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      inst.controllerEnabled = true;
      inst.sg.statemem.stafflight?.remove();
    },
  }),
  State({
    // Lua 16073-16109
    name: 'quickcastspell',
    tags: ['doing', 'busy', 'canrotate'],
    onenter: inst => {
      // Lua 16078
      inst.locomotor?.stop();
      // Not ported (Lua 16079-16081): the rider's player_atk; no mount is ported.
      //   if inst.components.rider:IsRiding() then
      //     inst.AnimState:PlayAnimation("player_atk_pre")
      //     inst.AnimState:PushAnimation("player_atk", false)
      // Lua 16083-16084
      inst.sg.playClips([clip('atk_pre'), clip('atk')]);
      // Lua 16087-16088
      const staff = inst.components.inventory?.GetEquippedItem('hand');
      inst.SoundEmitter.PlaySound(staff?.castsound ?? 'dontstarve/wilson/attack_weapon');
    },
    timeline: [
      // Lua 16093-16095
      TimeEvent(5 * FRAMES, inst => inst.sg.performBufferedAction()),
      // Lua 16096-16098
      TimeEvent(16 * FRAMES, inst => inst.sg.removeStateTag('busy')),
    ],
    events: [
      // Lua 16103-16107
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    name: 'veryquickcastspell',
    tags: ['doing', 'busy', 'canrotate'],
    onenter: inst => {
      inst.sg.playClips([clip('atk_pre'), clip('atk')]);
      inst.SoundEmitter.PlaySound('dontstarve/wilson/attack_weapon');
    },
    timeline: [
      TimeEvent(9 * FRAMES, inst => {
        const revision = inst.sg.stateRevision;
        inst.sg.performBufferedAction();
        if (inst.sg.stateRevision === revision) {
          inst.sg.removeStateTag('busy');
        }
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    // Lua 20188-20290
    name: 'pocketwatch_cast',
    tags: ['busy', 'doing'],
    onenter: inst => {
      // Lua 20194-20197
      inst.locomotor?.stop();
      inst.sg.playClips([clip('useitem_pre'), clip('pocketwatch_cast'), clip('useitem_pst')]);
      // Lua 20199-20205
      const buffaction = inst.sg.getBufferedAction();
      if (buffaction?.invobject) {
        OverrideWatchProp(inst, buffaction.invobject);
        inst.sg.statemem.castfxcolour = buffaction.invobject.castfxcolour;
        inst.sg.statemem.pocketwatch = buffaction.invobject;
        inst.sg.statemem.casttarget = buffaction.target;
      }
    },
    timeline: [
      TimeEvent(8 * FRAMES, inst => {
        // Lua 20211-20212
        const { pocketwatch, casttarget, castfxcolour } = inst.sg.statemem;
        if (
          pocketwatch?.isValid() &&
          pocketwatch.components.pocketwatch!.CanCast(inst as unknown as PlayerInstance, casttarget)
        ) {
          // Lua 20213-20215. Not ported: "pocketwatch_cast_fx_mount"; no player rides.
          inst.sg.statemem.stafffx = SpawnCastFx(inst, 'pocketwatch_cast_fx', castfxcolour);
          // Lua 20217
          inst.SoundEmitter.PlaySound('wanda2/characters/wanda/watch/heal');
        }
      }),
      TimeEvent(16 * FRAMES, inst => {
        // Lua 20221-20225
        if (inst.sg.statemem.stafffx !== undefined) {
          inst.sg.statemem.stafflight = SpawnCastingLight(
            inst,
            inst.sg.statemem.castfxcolour ?? [1, 1, 1],
            0.75,
            0,
            'staff_castinglight_small',
          );
        }
      }),
      TimeEvent(25 * FRAMES, inst => {
        // Lua 20228-20230
        if (!inst.sg.performBufferedAction()) {
          inst.sg.statemem.action_failed = true;
        }
      }),
      // failed timeline
      TimeEvent(28 * FRAMES, inst => {
        // Lua 20242-20253
        if (inst.sg.statemem.action_failed) {
          inst.sg.SetFrame(34);
          inst.sg.statemem.stafffx?.remove();
          inst.sg.statemem.stafffx = undefined;
          inst.sg.statemem.stafflight?.remove();
          inst.sg.statemem.stafflight = undefined;
        }
      }),
      // success timeline
      TimeEvent(40 * FRAMES, inst => {
        // Lua 20235-20237
        if (!inst.sg.statemem.action_failed) {
          inst.sg.removeStateTag('busy');
        }
      }),
      TimeEvent(41 * FRAMES, inst => {
        // Lua 20256-20258
        if (inst.sg.statemem.action_failed) {
          inst.sg.removeStateTag('busy');
        }
      }),
    ],
    events: [
      // Lua 20264-20268
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      // Lua 20272-20278
      inst.AnimState.ClearOverrideSymbol('watchprop');
      if (inst.sg.statemem.stafffx?.isValid()) {
        inst.sg.statemem.stafffx.remove();
      }
      if (inst.sg.statemem.stafflight?.isValid()) {
        inst.sg.statemem.stafflight.remove();
      }
    },
  }),
  State({
    // Lua 20283-20327
    name: 'pocketwatch_warpback_pre',
    tags: ['busy'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([clip('pocketwatch_warp_pre')]);
      const buffaction = inst.sg.getBufferedAction();
      if (buffaction?.invobject) {
        OverrideWatchProp(inst, buffaction.invobject);
        inst.sg.statemem.castfxcolour = buffaction.invobject.castfxcolour;
      }
    },
    timeline: [
      TimeEvent(1 * FRAMES, inst => {
        inst.SoundEmitter.PlaySound('wanda2/characters/wanda/watch/warp');
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          if (inst.sg.performBufferedAction()) {
            // statemem.warpback is set by the action function
            const data = { ...inst.sg.statemem };
            inst.sg.statemem.portaljumping = true;
            inst.sg.goToState('pocketwatch_warpback', data);
          } else {
            inst.sg.goToState('idle');
          }
        }
      }),
    ],
    onexit: inst => {
      if (!inst.sg.statemem.portaljumping) {
        inst.AnimState.ClearOverrideSymbol('watchprop');
      }
    },
  }),
  State({
    // Lua 20329-20423
    name: 'pocketwatch_warpback',
    tags: ['busy', 'pausepredict', 'nodangle', 'nomorph', 'jumping'],
    onenter: (inst, data) => {
      inst.locomotor?.stop();
      inst.sg.playClips([clip('pocketwatch_warp')]);
      // 'warpback' passed in through the previous state but is set by the action function
      inst.sg.statemem.warpback_data = data.warpback;
      inst.sg.statemem.castfxcolour = data.castfxcolour;
      // Not ported: playercontroller:RemotePausePrediction(), which only a remote client has.
      inst.sg.statemem.stafffx = SpawnCastFx(inst, 'pocketwatch_warpback_fx', data.castfxcolour);
    },
    timeline: [
      TimeEvent(4 * FRAMES, inst => {
        inst.sg.addStateTag('noattack');
        inst.components.health?.SetInvincible(true);
        inst.DynamicShadow?.Enable(false);
      }),
      TimeEvent(4 * FRAMES, inst => {
        const { warpback_data } = inst.sg.statemem;
        if (warpback_data !== undefined && IsSameShard(inst, warpback_data.dest_worldid)) {
          const { x, z } = inst.position;
          if (Math.hypot(x - warpback_data.dest_x, z - warpback_data.dest_z) > 30 * WORLD_SCALE) {
            inst.sg.statemem.snap_camera = true;
            inst.ScreenFade?.(false, 0.5);
          }
        }
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (!inst.sg.animationDone) {
          return;
        }
        const { stafffx } = inst.sg.statemem;
        if (stafffx !== undefined) {
          // detach fx
          const { x, y, z } = inst.position;
          inst.RemoveChild?.(stafffx);
          stafffx.setPosition(x, y, z);
          inst.sg.statemem.stafffx = undefined;
        }
        if (inst.sg.statemem.snap_camera) {
          inst.sg.statemem.snap_camera = undefined;
          inst.sg.statemem.queued_snap_camera = true;
        }
        const data = { ...inst.sg.statemem };
        const { warpback_data } = data;
        inst.sg.statemem.portaljumping = true;
        const shard = inst.worldServices?.shard;
        if (warpback_data?.dest_worldid !== undefined && shard && !IsSameShard(inst, warpback_data.dest_worldid)) {
          if (shard.isWorldAvailable(warpback_data.dest_worldid)) {
            shard.migratePlayer(inst, undefined, warpback_data.dest_worldid, {
              x: warpback_data.dest_x,
              y: warpback_data.dest_y,
              z: warpback_data.dest_z,
            });
          } else {
            const { x, y, z } = inst.position;
            data.warpback_data = { ...warpback_data, dest_x: x, dest_y: y, dest_z: z };
            inst.sg.goToState('pocketwatch_warpback_pst', data);
          }
        } else {
          inst.sg.goToState('pocketwatch_warpback_pst', data);
        }
      }),
    ],
    onexit: inst => {
      if (inst.sg.statemem.snap_camera) {
        inst.SnapCamera?.();
        inst.ScreenFade?.(true, 0.5);
      }
      if (inst.sg.statemem.stafffx?.isValid()) {
        inst.sg.statemem.stafffx.remove();
      }
      if (!inst.sg.statemem.portaljumping) {
        inst.AnimState.ClearOverrideSymbol('watchprop');
        inst.components.health?.SetInvincible(false);
        inst.DynamicShadow?.Enable(true);
      }
    },
  }),
  State({
    // Lua 20425-20492
    name: 'pocketwatch_warpback_pst',
    tags: ['busy', 'nopredict', 'nomorph', 'noattack', 'nointerrupt', 'jumping'],
    onenter: (inst, data) => {
      ToggleOffPhysics(inst);
      inst.locomotor?.stop();
      inst.DynamicShadow?.Enable(false);
      inst.components.health?.SetInvincible(true);
      inst.sg.playClips([clip('pocketwatch_warp_pst')]);
      const { warpback_data } = data;
      if (warpback_data !== undefined) {
        const { dest_x, dest_y, dest_z } = warpback_data;
        inst.setPosition(dest_x, dest_y, dest_z);
        inst.physics.Teleport();
      }
      // The camera snaps to where the player is, so after the teleport, which Lua's camera sees in the same frame.
      if (data.queued_snap_camera) {
        inst.SnapCamera?.();
        inst.ScreenFade?.(true, 0.5);
      }
      inst.PushEvent('onwarpback', warpback_data);
      const fx = SpawnPrefab('pocketwatch_warpbackout_fx', inst.position.clone()) as CastFx | undefined;
      fx?.SetUp?.(data.castfxcolour ?? [1, 1, 1]);
    },
    timeline: [
      TimeEvent(1 * FRAMES, inst => {
        inst.SoundEmitter.PlaySound('wanda2/characters/wanda/watch/recall');
      }),
      TimeEvent(3 * FRAMES, inst => {
        inst.DynamicShadow?.Enable(true);
        ToggleOnPhysics(inst);
      }),
      TimeEvent(4 * FRAMES, inst => {
        inst.components.health?.SetInvincible(false);
        inst.sg.removeStateTag('jumping');
        inst.sg.removeStateTag('nomorph');
        inst.sg.removeStateTag('nointerrupt');
        inst.sg.removeStateTag('noattack');
        inst.SoundEmitter.PlaySound('dontstarve/movement/bodyfall_dirt');
      }),
      TimeEvent(9 * FRAMES, inst => {
        inst.sg.removeStateTag('busy');
        inst.sg.removeStateTag('nopredict');
        inst.sg.addStateTag('idle');
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      inst.AnimState.ClearOverrideSymbol('watchprop');
      inst.components.health?.SetInvincible(false);
      inst.DynamicShadow?.Enable(true);
      if (inst.sg.statemem.isphysicstoggle) {
        ToggleOnPhysics(inst);
      }
    },
  }),
  State({
    // Lua 20483-20541
    name: 'pocketwatch_openportal',
    tags: ['doing', 'busy', 'canrotate'],
    onenter: inst => {
      // Lua 20488-20490
      inst.sg.playClips([clip('useitem_pre'), clip('pocketwatch_portal'), clip('useitem_pst')]);
      // Lua 20492
      inst.locomotor?.stop();
      // Lua 20494-20499. Not ported (Lua 20497): statemem.castsound, which no watch has and the state never plays.
      const watch = inst.sg.getBufferedAction()?.invobject;
      if (watch) {
        OverrideWatchProp(inst, watch);
        inst.sg.statemem.same_shard = watch.components.recallmark?.IsMarkedForSameShard();
      }
    },
    timeline: [
      TimeEvent(18 * FRAMES, inst => {
        // Lua 20505-20511
        if (!inst.sg.performBufferedAction()) {
          inst.sg.statemem.action_failed = true;
          inst.AnimState.Hide('gemshard');
          inst.SoundEmitter.PlaySound('dontstarve/wilson/hit');
        } else {
          inst.SoundEmitter.PlaySound('turnoftides/common/together/moon_glass/mine');
        }
      }),
      TimeEvent(32 * FRAMES, inst => {
        // Lua 20514-20519
        if (inst.sg.statemem.action_failed) {
          inst.AnimState.Show('gemshard');
        } else {
          const line = GetString(
            inst,
            inst.sg.statemem.same_shard
              ? 'ANNOUNCE_POCKETWATCH_OPEN_PORTAL'
              : 'ANNOUNCE_POCKETWATCH_OPEN_PORTAL_DIFFERENTSHARD',
          );
          inst.DoTaskInTime(6 * FRAMES, () => {
            if (line !== undefined) {
              inst.components.talker?.Say(line);
            }
          });
        }
      }),
      // Lua 20521-20523
      TimeEvent(37 * FRAMES, inst => inst.sg.removeStateTag('busy')),
    ],
    events: [
      // Lua 20528-20532
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      // Lua 20536-20539
      inst.AnimState.ClearOverrideSymbol('watchprop');
      if (inst.sg.statemem.action_failed) {
        inst.AnimState.Show('gemshard');
      }
    },
  }),
  State({
    // Lua 20543-20606
    name: 'pocketwatch_portal_land',
    tags: ['busy', 'nopredict', 'nomorph', 'nodangle', 'jumping', 'noattack'],
    onenter: inst => {
      // Lua 20548-20551
      if (!inst.hasTag('pocketwatchcaster')) {
        inst.sg.goToState('pocketwatch_portal_fallout');
        return;
      }
      // Lua 20553-20555
      inst.locomotor?.stop();
      ForceStopHeavyLifting(inst);
      StartTeleporting(inst);
      // Lua 20557
      inst.sg.playClips([clip('jumpportal_out')]);
      // Lua 20559-20561
      SpawnPortalExitFx(inst);
    },
    timeline: [
      // Lua 20566-20568: hidden by StartTeleporting
      TimeEvent(16 * FRAMES, inst => inst.Show()),
      // Lua 20570-20572
      TimeEvent(17 * FRAMES, inst => inst.SoundEmitter.PlaySound('wanda1/wanda/jump_whoosh')),
      // Lua 20574-20576
      TimeEvent(20 * FRAMES, inst => inst.DynamicShadow?.Enable(true)),
      // Not ported (Lua 20578-20580): PlayFootstep(inst); no player state plays footsteps.
      TimeEvent(28 * FRAMES, inst => {
        // Lua 20583-20588
        for (const tag of ['jumping', 'busy', 'nomorph', 'noattack']) {
          inst.sg.removeStateTag(tag);
        }
        DoneTeleporting(inst);
      }),
    ],
    events: [
      // Lua 20594-20598
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      // Lua 20602-20604
      if (inst.sg.statemem.isteleporting) {
        DoneTeleporting(inst);
      }
    },
  }),
  State({
    // Lua 20608-20662
    name: 'pocketwatch_portal_fallout',
    tags: ['busy', 'nopredict', 'nomorph', 'nodangle', 'jumping', 'noattack'],
    onenter: inst => {
      inst.locomotor?.stop();
      ForceStopHeavyLifting(inst);
      StartTeleporting(inst);
      inst.sg.playClips([clip('jumpportal2_out'), clip('jumpportal2_out_pst')]);
      SpawnPortalExitFx(inst);
    },
    timeline: [
      // hidden by StartTeleporting
      TimeEvent(16 * FRAMES, inst => inst.Show()),
      TimeEvent(19 * FRAMES, inst => inst.SoundEmitter.PlaySound('wanda1/wanda/jump_whoosh')),
      TimeEvent(23 * FRAMES, inst => inst.DynamicShadow?.Enable(true)),
      TimeEvent(27 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/movement/bodyfall_dirt')),
      TimeEvent(59 * FRAMES, inst => {
        inst.sg.removeStateTag('jumping');
        inst.sg.removeStateTag('busy');
        DoneTeleporting(inst);
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      if (inst.sg.statemem.isteleporting) {
        DoneTeleporting(inst);
      }
    },
  }),
  State({
    // SGwilson.lua attack: the unmounted toolpunch / weapon / light-nopunch / punch branches.
    name: 'attack',
    tags: ['attack', 'notalking', 'abouttoattack', 'autopredict'],
    onenter: inst => {
      const combat = inst.components.combat;
      if (!combat || combat.InCooldown()) {
        inst.sg.removeStateTag('abouttoattack');
        inst.sg.clearBufferedAction();
        inst.sg.goToState('idle', true);
        return;
      }
      // Lua 10676-10678
      const chained = !inst.sg.InNewState();
      const action = inst.sg.getBufferedAction();
      const equip = action?.invobject;
      combat.StartAttack();
      inst.locomotor?.stop();
      let cooldown = combat.min_attack_period;
      if (equip?.hasTag('toolpunch')) {
        inst.sg.playClips([clip('toolpunch')]);
        inst.SoundEmitter.PlaySound('dontstarve/wilson/attack_whoosh');
        cooldown = Math.max(cooldown, 13 * FRAMES);
      } else if (equip?.hasTag('pocketwatch')) {
        // Lua 10740-10754
        inst.sg.playClips([clip(chained ? 'pocketwatch_atk_pre_2' : 'pocketwatch_atk_pre'), clip('pocketwatch_atk')]);
        inst.sg.statemem.ispocketwatch = true;
        cooldown = Math.max(cooldown, 15 * FRAMES);
        if (equip.hasTag('shadow_item')) {
          inst.SoundEmitter.PlaySound('wanda2/characters/wanda/watch/weapon/pre_shadow');
          inst.AnimState.Show('pocketwatch_weapon_fx');
          inst.sg.statemem.ispocketwatch_fueled = true;
        } else {
          inst.SoundEmitter.PlaySound('wanda2/characters/wanda/watch/weapon/pre');
          inst.AnimState.Hide('pocketwatch_weapon_fx');
        }
      } else if (equip?.hasTag('weapon') && !equip.hasTag('punch')) {
        inst.sg.playClips([clip('atk_pre'), clip('atk')]);
        const projectiledelay = equip.projectiledelay ?? 0;
        if (projectiledelay > 0) {
          // Projectiles stay hidden for their first frames, so the swing starts early to keep the animation in sync.
          inst.sg.statemem.projectiledelay = 8 * FRAMES - projectiledelay;
          if (inst.sg.statemem.projectiledelay > FRAMES) {
            inst.sg.statemem.projectilesound = equip.hasTag('icestaff')
              ? GetIceStaffProjectileSound()
              : equip.hasTag('firestaff')
                ? 'dontstarve/wilson/attack_firestaff'
                : 'dontstarve/wilson/attack_weapon';
          } else if (inst.sg.statemem.projectiledelay <= 0) {
            inst.sg.statemem.projectiledelay = undefined;
          }
        }
        if (inst.sg.statemem.projectilesound === undefined) {
          inst.SoundEmitter.PlaySound(
            equip.hasTag('shadow')
              ? 'dontstarve/wilson/attack_nightsword'
              : equip.hasTag('icestaff')
                ? GetIceStaffProjectileSound()
                : equip.hasTag('firestaff')
                  ? 'dontstarve/wilson/attack_firestaff'
                  : 'dontstarve/wilson/attack_weapon',
          );
        }
        cooldown = Math.max(cooldown, 13 * FRAMES);
      } else if (equip?.hasTag('light') || equip?.hasTag('nopunch')) {
        inst.sg.playClips([clip('atk_pre'), clip('atk')]);
        inst.SoundEmitter.PlaySound('dontstarve/wilson/attack_weapon');
        cooldown = Math.max(cooldown, 13 * FRAMES);
      } else if (inst.hasTag('beaver')) {
        // Lua 10809-10814
        inst.sg.statemem.isbeaver = true;
        inst.sg.playClips([clip('atk_pre'), clip('atk')]);
        inst.SoundEmitter.PlaySound('dontstarve/wilson/attack_whoosh');
        cooldown = Math.max(cooldown, 13 * FRAMES);
      } else if (inst.hasTag('weremoose')) {
        // Lua 10815-10835. Not ported: weremoosecombo and its moose_slam, as there is no skill tree.
        inst.sg.statemem.ismoose = true;
        const last = inst.sg.currentClip?.name;
        const punch = last === 'punch_a' || last === 'punch_c' ? 'punch_b' : last === 'punch_b' ? 'punch_c' : 'punch_a';
        inst.sg.playClips([{ key: 'were', name: punch }]);
        cooldown = Math.max(cooldown, 15 * FRAMES);
      } else {
        inst.sg.playClips([clip('punch')]);
        inst.SoundEmitter.PlaySound('dontstarve/wilson/attack_whoosh');
        cooldown = Math.max(cooldown, 24 * FRAMES);
      }
      inst.sg.setTimeout(cooldown);
      inst.sg.statemem.attacktarget = action?.target;
    },
    onupdate: (inst, dt) => {
      const delay = inst.sg.statemem.projectiledelay;
      if (delay === undefined || delay <= 0) {
        return;
      }
      inst.sg.statemem.projectiledelay = delay - dt;
      if (delay - dt <= FRAMES) {
        if (inst.sg.statemem.projectilesound !== undefined) {
          inst.SoundEmitter.PlaySound(inst.sg.statemem.projectilesound);
          inst.sg.statemem.projectilesound = undefined;
        }
        if (delay - dt <= 0) {
          inst.sg.performBufferedAction();
          inst.sg.removeStateTag('abouttoattack');
        }
      }
    },
    timeline: [
      // Lua 10869-10888
      TimeEvent(5 * FRAMES, inst => {
        if (inst.sg.statemem.ismoose) {
          inst.SoundEmitter.PlaySound('dontstarve/characters/woodie/moose/punch');
        }
      }),
      TimeEvent(6 * FRAMES, inst => {
        if (inst.sg.statemem.isbeaver) {
          inst.sg.performBufferedAction();
          inst.sg.removeStateTag('abouttoattack');
        }
      }),
      // Not ported (Lua 10889-10931): the moose's smash, as there is no skill tree.
      TimeEvent(7 * FRAMES, inst => {
        if (inst.sg.statemem.ismoose) {
          inst.sg.performBufferedAction();
          inst.sg.removeStateTag('abouttoattack');
        }
      }),
      TimeEvent(8 * FRAMES, inst => {
        const { isbeaver, ismoose, ispocketwatch, projectiledelay } = inst.sg.statemem;
        if (isbeaver || ismoose || ispocketwatch || projectiledelay !== undefined) {
          return;
        }
        inst.sg.performBufferedAction();
        inst.sg.removeStateTag('abouttoattack');
      }),
      // Lua 10945-10951
      TimeEvent(10 * FRAMES, inst => {
        if (inst.sg.statemem.ispocketwatch) {
          inst.sg.performBufferedAction();
          inst.sg.removeStateTag('abouttoattack');
        }
      }),
      // Lua 10952-10956
      TimeEvent(17 * FRAMES, inst => {
        if (inst.sg.statemem.ispocketwatch) {
          inst.SoundEmitter.PlaySound(
            inst.sg.statemem.ispocketwatch_fueled
              ? 'wanda2/characters/wanda/watch/weapon/pst_shadow'
              : 'wanda2/characters/wanda/watch/weapon/pst',
          );
        }
      }),
    ],
    ontimeout: inst => {
      inst.sg.removeStateTag('attack');
      inst.sg.addStateTag('idle');
    },
    events: [
      EventHandler('equip', inst => inst.sg.goToState('idle')),
      EventHandler('unequip', inst => inst.sg.goToState('idle')),
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      if (inst.sg.hasStateTag('abouttoattack')) {
        inst.components.combat?.CancelAttack();
      }
    },
  }),
  // SGwilson.lua 9433-9489.
  State({
    name: 'use_beef_bell',
    // Lua 9435
    tags: ['doing', 'busy', 'playing'],
    // Lua 9437-9459
    onenter: inst => {
      // Lua 9438
      inst.locomotor?.stop();
      // Lua 9439-9440
      inst.sg.playClips([clip('action_uniqueitem_pre'), clip('cowbell')]);

      // Lua 9442
      const item = inst.sg.getBufferedAction()?.invobject;

      // Lua 9444
      inst.sg.statemem.sound = item?._sound ?? 'yotb_2021/common/cow_bell';

      // Lua 9446
      if (item === undefined) {
        // Lua 9447
        inst.AnimState.OverrideSymbol('cbell', 'cowbell', 'cbell');
      } else {
        // Lua 9449
        inst.components.inventory?.ReturnActiveActionItem?.(item);

        // Lua 9451-9452
        const swap_build = item.AnimState.GetBuild() ?? 'cowbell';
        const skin_build = item.GetSkinBuild?.();

        // Lua 9454-9458
        if (skin_build !== undefined) {
          inst.AnimState.OverrideItemSkinSymbol('cbell', skin_build, 'cbell', item.id, swap_build, 'cbell');
        } else {
          inst.AnimState.OverrideSymbol('cbell', swap_build, 'cbell');
        }
      }
    },
    // Lua 9462-9473
    timeline: [
      TimeEvent(10 * FRAMES, PlayBell),
      TimeEvent(15 * FRAMES, inst => void inst.sg.performBufferedAction()),
      TimeEvent(15 * FRAMES, PlayBell),
      TimeEvent(25 * FRAMES, PlayBell),
      TimeEvent(30 * FRAMES, inst => inst.sg.removeStateTag('busy')),
      TimeEvent(35 * FRAMES, PlayBell),
      TimeEvent(46 * FRAMES, PlayBell),
      TimeEvent(56 * FRAMES, PlayBell),
      TimeEvent(67 * FRAMES, PlayBell),
    ],
    events: [
      // Lua 9477-9481: the first clip's animover finds the queue unfinished.
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    // Lua 9484-9486
    onexit: inst => inst.AnimState.ClearOverrideSymbol('cbell'),
  }),
  // SGwilson.lua 10542-10610.
  State({
    name: 'throw',
    tags: ['attack', 'notalking', 'abouttoattack', 'autopredict'],
    // Lua 10546-10570
    onenter: inst => {
      const combat = inst.components.combat;
      // Lua 10547
      if (!combat || combat.InCooldown()) {
        // Lua 10548
        inst.sg.removeStateTag('abouttoattack');
        // Lua 10549
        inst.sg.clearBufferedAction();
        // Lua 10550
        inst.sg.goToState('idle', true);
        // Lua 10551
        return;
      }
      // Lua 10553-10554
      const target = inst.sg.getBufferedAction()?.target;
      // Lua 10555
      combat.SetTarget(target);
      // Lua 10556
      combat.StartAttack();
      // Lua 10557
      inst.locomotor?.stop();
      // Lua 10558
      const cooldown = Math.max(combat.min_attack_period, 11 * FRAMES);
      // Lua 10560-10561
      inst.sg.playClips([clip('throw_pre'), clip('throw')]);
      // Lua 10563
      inst.sg.setTimeout(cooldown);
      // Lua 10565
      if (target !== undefined && !target.isRemoved) {
        // Lua 10566: FacePoint is the locomotor's as it arrives at the target.
        // Lua 10567
        inst.sg.statemem.attacktarget = target;
        // Lua 10568
        inst.sg.statemem.retarget = target;
      }
    },
    timeline: [
      // Lua 10574-10579
      TimeEvent(7 * FRAMES, inst => {
        // Lua 10575
        if (inst.sg.performBufferedAction()) {
          // Lua 10576
          inst.sg.statemem.thrown = true;
        }
        // Lua 10578
        inst.sg.removeStateTag('abouttoattack');
      }),
    ],
    // Lua 10582-10585
    ontimeout: inst => {
      // Lua 10583
      inst.sg.removeStateTag('attack');
      // Lua 10584
      inst.sg.addStateTag('idle');
    },
    events: [
      // Lua 10589
      EventHandler('equip', inst => inst.sg.goToState('idle')),
      // Lua 10590-10596
      EventHandler('unequip', (inst, data) => {
        // Lua 10591
        if (inst.sg.statemem.thrown && data.eslot === 'HANDS') {
          // Lua 10592
          inst.sg.statemem.thrown = undefined;
        } else {
          // The action ends here, so that the graph's own unequip handler goes on to item_in.
          inst.sg.releaseAction();
          // Lua 10594
          inst.sg.goToState('idle');
        }
      }),
      // Lua 10597-10601
      EventHandler('animqueueover', inst => {
        // Lua 10598
        if (inst.sg.animationDone) {
          // Lua 10599
          inst.sg.goToState('idle');
        }
      }),
    ],
    // Lua 10604-10609
    onexit: inst => {
      // Lua 10605
      inst.components.combat?.SetTarget(undefined);
      // Lua 10606
      if (inst.sg.hasStateTag('abouttoattack')) {
        // Lua 10607
        inst.components.combat?.CancelAttack();
      }
    },
  }),
  State({
    name: 'emote',
    tags: ['busy', 'pausepredict'],
    onenter: inst => {
      // An accepted emote can interrupt working states that have no busy tag.
      inst.sg.releaseAction();
      inst.sg.playClips(inst.sg.emoteClips);
    },
    timeline: [
      TimeEvent(0.5, inst => {
        inst.sg.removeStateTag('busy');
        inst.sg.removeStateTag('pausepredict');
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    name: 'till_start',
    tags: ['doing', 'busy'],
    onenter: inst => inst.sg.playClips([clip('till_pre')]),
    events: [
      EventHandler('unequip', inst => inst.sg.goToState('idle')),
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('till');
        }
      }),
    ],
  }),
  State({
    name: 'till',
    tags: ['doing', 'busy', 'tilling'],
    onenter: inst => inst.sg.playClips([clip('till_loop')]),
    timeline: [
      TimeEvent(4 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/wilson/dig')),
      TimeEvent(11 * FRAMES, inst => inst.sg.performBufferedAction()),
      TimeEvent(12 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/mole/emerge')),
      TimeEvent(22 * FRAMES, inst => inst.sg.removeStateTag('busy')),
    ],
    events: [
      EventHandler('unequip', inst => inst.sg.goToState('idle')),
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.playClips([clip('till_pst')]);
          inst.sg.goToState('idle', true);
        }
      }),
    ],
  }),
  // SGwilson.lua pour: the watering can's pour, facing the tile of a point. An empty can pours no water and makes no
  // sound; playercontroller.lastheldaction, which keeps a held action buffered on exit, is not ported.
  State({
    name: 'pour',
    tags: ['doing', 'busy'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([clip('water_pre'), clip('water')]);
      inst.AnimState.Show('water');
      const action = inst.sg.getBufferedAction();
      inst.sg.statemem.action = action;
      if (action) {
        if (action.pos) {
          const tile = snapToTileCenter(action.pos);
          inst.ForceFacePoint({ x: tile.x, y: 0, z: tile.z });
        }
        if ((action.invobject?.components.finiteuses.GetUses() ?? 1) <= 0) {
          inst.AnimState.Hide('water');
          inst.sg.statemem.nosound = true;
        }
      }
      inst.sg.setTimeout(26 * FRAMES);
    },
    timeline: [
      TimeEvent(4 * FRAMES, inst => inst.sg.removeStateTag('busy')),
      TimeEvent(5 * FRAMES, inst => {
        if (!inst.sg.statemem.nosound) {
          inst.SoundEmitter.PlaySound('farming/common/watering_can/use');
        }
      }),
      TimeEvent(24 * FRAMES, inst => inst.sg.performBufferedAction()),
    ],
    ontimeout: inst => inst.sg.goToState('idle', true),
    onexit: inst => {
      if (inst.sg.getBufferedAction() === inst.sg.statemem.action) {
        inst.sg.clearBufferedAction();
      }
    },
  }),
  // Lua 8666-8722
  State({
    name: 'dochannelaction',
    tags: ['doing', 'busy', 'nodangle'],
    onenter: inst => {
      // Lua 8671-8675
      inst.locomotor?.stop();
      inst.sg.playClips([clip('channel_pre'), { ...clip('channel_loop'), loop: true }]);
      inst.sg.statemem.action = inst.sg.getBufferedAction();
      inst.sg.setTimeout(3);
    },
    timeline: [
      TimeEvent(7 * FRAMES, inst => inst.sg.removeStateTag('busy')),
      TimeEvent(0.7, inst => {
        // Lua 8684-8689

        if (inst.sg.getBufferedAction()?.target?.hasTag('moonportal')) {
          const line = GetString(inst, 'ANNOUNCE_DESPAWN');
          if (line) {
            inst.components.talker?.Say(line);
          }
        }
      }),
    ],
    events: [
      EventHandler('ontalk', inst => {
        if (inst.sg.currentAnimation !== 'channel_dial_loop' && !inst.hasTag('mime')) {
          inst.sg.playClips([{ ...clip('channel_dial_loop'), loop: true }]);
        }
        return OnTalk_Override(inst);
      }),
      EventHandler('donetalking', inst => {
        if (inst.sg.currentAnimation !== 'channel_loop') {
          inst.sg.playClips([{ ...clip('channel_loop'), loop: true }]);
        }
        return OnDoneTalking_Override(inst);
      }),
    ],
    ontimeout: inst => {
      // Lua 8709-8714
      if (!inst.sg.performBufferedAction()) {
        inst.sg.playClips([clip('channel_pst')]);
        inst.sg.goToState('idle', true);
      }
    },
    onexit: inst => {
      // Lua 8716-8721
      // Not ported (Lua 8717-8718): held input. inst.components.playercontroller.lastheldaction ~= inst.bufferedaction
      if (inst.sg.getBufferedAction() === inst.sg.statemem.action) {
        inst.sg.clearBufferedAction();
      }
      CancelTalk_Override(inst);
    },
  }),
  State({
    name: 'dolongaction',
    tags: ['doing', 'busy', 'nodangle', 'keep_pocket_rummage'],
    onenter: (inst, timeout?: number) => {
      if (timeout === undefined) {
        timeout = 1;
      } else if (timeout > 1) {
        inst.sg.addStateTag('slowaction');
      }
      inst.sg.setTimeout(timeout);
      inst.locomotor?.stop();
      inst.SoundEmitter.PlaySound('dontstarve/wilson/make_trap', 'make');
      inst.sg.playClips([clip('build_pre'), { ...clip('build_loop'), loop: true }]);
      inst.sg.statemem.action = inst.sg.getBufferedAction();
      // SGwilson.lua dolongaction: the target learns that a long action started on it.
      inst.sg.getBufferedAction()?.target?.PushEvent?.('startlongaction', inst);
    },
    timeline: [TimeEvent(4 * FRAMES, inst => inst.sg.removeStateTag('busy'))],
    ontimeout: inst => {
      inst.SoundEmitter.KillSound('make');
      inst.sg.playClips([clip('build_pst')]);
      inst.sg.removeStateTag('busy');
      inst.sg.performBufferedAction();
    },
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      inst.SoundEmitter.KillSound('make');
      if (inst.sg.getBufferedAction() === inst.sg.statemem.action) {
        inst.sg.clearBufferedAction();
      }
    },
  }),
  /** SGwilson.lua bundle: the wrap is used; frame 9 starts the bundler's bundling, which goes on to bundling. */
  State({
    name: 'bundle',
    tags: ['doing', 'busy', 'nodangle'],
    onenter: inst => {
      // Lua 19558
      inst.locomotor?.stop();
      // Lua 19559
      inst.SoundEmitter.PlaySound('dontstarve/wilson/make_trap', 'make');
      // Lua 19560-19561
      inst.sg.playClips([clip('wrap_pre'), { ...clip('wrap_loop'), loop: true }]);
      // Lua 19562
      inst.sg.setTimeout(0.7);
    },
    timeline: [
      // Lua 19566-19568
      TimeEvent(7 * FRAMES, inst => inst.sg.removeStateTag('busy')),
      // Lua 19569-19571
      TimeEvent(9 * FRAMES, inst => inst.sg.performBufferedAction()),
    ],
    ontimeout: inst => {
      // Lua 19576
      inst.SoundEmitter.KillSound('make');
      // Lua 19577
      inst.sg.playClips([clip('wrap_pst')]);
    },
    events: [
      // Lua 19581-19585
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      // Lua 19590
      if (!inst.sg.statemem.bundling) {
        // Lua 19591
        inst.SoundEmitter.KillSound('make');
      }
    },
  }),
  /** SGwilson.lua bundling: the bundling container is open; leaving the state any other way stops the bundling. */
  State({
    name: 'bundling',
    tags: ['doing', 'nodangle'],
    onenter: inst => {
      // Lua 19601
      inst.locomotor?.stop();
      // Lua 19602
      if (!inst.SoundEmitter.PlayingSound('make')) {
        // Lua 19603
        inst.SoundEmitter.PlaySound('dontstarve/wilson/make_trap', 'make');
      }
      // Lua 19605
      if (inst.sg.currentAnimation !== 'wrap_loop') {
        // Lua 19606
        inst.sg.playClips([{ ...clip('wrap_loop'), loop: true }]);
      }
    },
    // Not ported (Lua 19610-19629): onupdate stops the bundling when the player cannot see itself, CanEntitySeeTarget's
    // light query, or when PEEKBUNDLE's peeked source is gone; neither the light query nor PEEKBUNDLE is ported.
    //   local shouldstop = not CanEntitySeeTarget(inst, inst)
    //   if not shouldstop and inst.sg.statemem.peeksourceinst then ... end
    //   if shouldstop then
    //       inst.AnimState:PlayAnimation("wrap_pst")
    //       inst.sg:GoToState("idle", true)
    //   end
    onexit: inst => {
      // Lua 19632
      if (!inst.sg.statemem.bundling) {
        // Lua 19633
        inst.SoundEmitter.KillSound('make');
        // Lua 19634
        inst.components.bundler?.StopBundling();
      }
      // Not ported (Lua 19636-19639): PEEKBUNDLE's statemem.peekcontainer.
      //   if inst.sg.statemem.peekcontainer and inst.sg.statemem.peekcontainer:IsValid() then
      //       inst.sg.statemem.peekcontainer:Remove()
      //       inst.sg.statemem.peekcontainer = nil
      //   end
    },
  }),
  /** SGwilson.lua bundle_pst: the container was closed with items; the timeout wraps them. */
  State({
    name: 'bundle_pst',
    tags: ['doing', 'busy', 'nodangle'],
    onenter: inst => {
      // Lua 19648
      inst.locomotor?.stop();
      // Lua 19649
      if (!inst.SoundEmitter.PlayingSound('make')) {
        // Lua 19650
        inst.SoundEmitter.PlaySound('dontstarve/wilson/make_trap', 'make');
      }
      // Lua 19652
      if (inst.sg.currentAnimation !== 'wrap_loop') {
        // Lua 19653
        inst.sg.playClips([{ ...clip('wrap_loop'), loop: true }]);
      }
      // Lua 19655
      inst.sg.setTimeout(0.7);
    },
    ontimeout: inst => {
      // Lua 19659
      inst.sg.removeStateTag('busy');
      // Lua 19660
      inst.sg.playClips([clip('wrap_pst')]);
      // Lua 19661
      inst.sg.statemem.finished = true;
      // Lua 19662
      inst.components.bundler?.OnFinishBundling();
    },
    events: [
      // Lua 19666-19670
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      // Lua 19675
      inst.SoundEmitter.KillSound('make');
      // Lua 19676
      if (!inst.sg.statemem.finished) {
        // Lua 19677
        inst.components.bundler?.StopBundling();
      }
    },
  }),
  State({
    name: 'domediumaction',
    onenter: inst => inst.sg.goToState('dolongaction', 0.5),
  }),
  State({
    // Unmounted book branch: spellbook/aoetargeting, repeatcast and shadowmagic need unported components.
    name: 'book',
    tags: ['doing', 'busy'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([clip('action_uniqueitem_pre')]);
      inst.sg.statemem.book_fx = inst.bookFx?.spawn('book_fx');
    },
    events: [
      EventHandler('animover', inst => {
        if (!inst.sg.animationDone) {
          return;
        }
        inst.sg.statemem.not_interrupted = true;
        inst.sg.goToState('book2', { book_fx: inst.sg.statemem.book_fx });
      }),
    ],
    onexit: inst => {
      const fx = inst.sg.statemem.book_fx;
      if (!inst.sg.statemem.not_interrupted && fx?.isValid()) {
        fx.remove();
      }
    },
  }),
  State({
    name: 'book2',
    tags: ['doing', 'busy'],
    onenter: (inst, data) => {
      inst.sg.playClips([clip('book')]);
      inst.sg.statemem.book_fx = data?.book_fx;
      const book = inst.sg.getBufferedAction()?.invobject;
      if (book) {
        if (book.def?.fx_over_prefab) {
          inst.sg.statemem.fx_over = inst.bookFx?.spawn(book.def.fx_over_prefab, 'swap_book_fx_over');
        }
        if (book.def?.fx_under_prefab) {
          inst.sg.statemem.fx_under = inst.bookFx?.spawn(book.def.fx_under_prefab, 'swap_book_fx_under');
        }
        const layer = book.def?.layer_sound;
        if (layer) {
          // Track the one-shot by name so an interrupted read can lower it.
          const frame = layer.frame ?? 0;
          if (frame > 0) {
            inst.sg.statemem.soundtask = inst.sg.schedule(frame * FRAMES, () => {
              inst.sg.statemem.soundtask = undefined;
              inst.SoundEmitter.PlaySound(layer.sound, 'book_layer_sound');
            });
          } else {
            inst.SoundEmitter.PlaySound(layer.sound, 'book_layer_sound');
          }
        }
        const prefix = book.swap_prefix ?? 'book';
        const skinBuild = book.GetSkinBuild?.();
        if (skinBuild) {
          inst.AnimState.OverrideItemSkinSymbol(
            'book_open',
            skinBuild,
            'book_open',
            book.id ?? '',
            book.swap_build ?? 'player_actions_uniqueitem',
            `${prefix}_open`,
          );
          inst.AnimState.OverrideItemSkinSymbol(
            'book_closed',
            skinBuild,
            'book_closed',
            book.id ?? '',
            book.swap_build ?? 'player_actions_uniqueitem',
            `${prefix}_closed`,
          );
          inst.sg.statemem.symbolsoverridden = true;
        } else if (book.swap_build) {
          inst.AnimState.OverrideSymbol('book_open', book.swap_build, `${prefix}_open`);
          inst.AnimState.OverrideSymbol('book_closed', book.swap_build, `${prefix}_closed`);
          inst.sg.statemem.symbolsoverridden = true;
        }
      }
      inst.sg.statemem.castsound = book?.castsound ?? 'dontstarve/common/book_spell';
    },
    timeline: [
      // Without repeatcast, source frame 13 defers fn19 and frame 44 defers fn50.
      TimeEvent(19 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/common/use_book_light')),
      TimeEvent(50 * FRAMES, inst => {
        const fx = inst.sg.statemem.book_fx;
        const bookFx = fx?.isValid() ? fx : undefined;
        bookFx?.detach();
        inst.sg.statemem.book_fx = undefined; // Don't cancel anymore
        if (inst.sg.statemem.castsound) {
          inst.SoundEmitter.PlaySound(inst.sg.statemem.castsound);
        }
        inst.sg.removeStateTag('busy');
        if (!inst.sg.performBufferedAction()) {
          bookFx?.pushEvent('fail_fx');
        }
      }),
      TimeEvent(51 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/common/use_book_close')),
      TimeEvent(52 * FRAMES, inst => inst.sg.removeStateTag('busy')),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      if (inst.sg.statemem.symbolsoverridden) {
        inst.AnimState.OverrideSymbol('book_open', 'player_actions_uniqueitem', 'book_open');
        inst.AnimState.OverrideSymbol('book_closed', 'player_actions_uniqueitem', 'book_closed');
      }
      for (const key of ['book_fx', 'fx_over', 'fx_under'] as const) {
        const fx = inst.sg.statemem[key];
        if (fx?.isValid()) {
          fx.remove();
        }
      }
      const soundtask = inst.sg.statemem.soundtask;
      if (soundtask) {
        soundtask();
      } else if (inst.SoundEmitter.PlayingSound('book_layer_sound')) {
        inst.SoundEmitter.SetVolume('book_layer_sound', 0.5);
      }
    },
  }),
  State({
    // SGwilson.lua play_strum: the trident's cast, with its swap symbol taken from the plain build.
    name: 'play_strum',
    tags: ['doing', 'busy', 'playing', 'canrotate'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([clip('strum_pre'), clip('strum')]);
      inst.AnimState.OverrideSymbol('swap_trident', 'swap_trident', 'swap_trident');
    },
    timeline: [
      TimeEvent(23 * FRAMES, inst => inst.SoundEmitter.PlaySound('hookline_2/characters/trident_attack')),
      TimeEvent(28 * FRAMES, inst => {
        if (!inst.sg.performBufferedAction()) {
          inst.sg.statemem.action_failed = true;
        }
      }),
      TimeEvent(32 * FRAMES, inst => {
        if (inst.sg.statemem.action_failed) {
          inst.sg.removeStateTag('busy');
        }
      }),
      TimeEvent(41 * FRAMES, inst => {
        if (!inst.sg.statemem.action_failed) {
          inst.sg.removeStateTag('busy');
        }
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => inst.AnimState.ClearOverrideSymbol('swap_trident'),
  }),
  State({
    // Unmounted branch with the stock pan flute build; instrument asset/sound overrides belong to unported instruments.
    name: 'play_flute',
    tags: ['doing', 'busy', 'playing'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([clip('action_uniqueitem_pre'), clip('flute')]);
      const flute = inst.sg.getBufferedAction()?.invobject,
        skinBuild = flute?.GetSkinBuild?.();
      if (flute && skinBuild) {
        inst.AnimState.OverrideItemSkinSymbol(
          'pan_flute01',
          skinBuild,
          'pan_flute01',
          flute.id ?? '',
          'pan_flute',
          'pan_flute01',
        );
      } else {
        inst.AnimState.OverrideSymbol('pan_flute01', 'pan_flute', 'pan_flute01');
      }
    },
    timeline: [
      TimeEvent(30 * FRAMES, inst => {
        if (inst.sg.performBufferedAction()) {
          inst.SoundEmitter.PlaySound('dontstarve/wilson/flute_LP', 'flute');
        } else {
          inst.sg.statemem.action_failed = true;
        }
      }),
      TimeEvent(36 * FRAMES, inst => {
        if (inst.sg.statemem.action_failed) {
          inst.sg.removeStateTag('busy');
        }
      }),
      TimeEvent(52 * FRAMES, inst => {
        if (!inst.sg.statemem.action_failed) {
          inst.sg.removeStateTag('busy');
        }
      }),
      TimeEvent(85 * FRAMES, inst => {
        if (!inst.sg.statemem.action_failed) {
          inst.SoundEmitter.KillSound('flute');
        }
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      inst.SoundEmitter.KillSound('flute');
      inst.AnimState.ClearOverrideSymbol('pan_flute01');
    },
  }),
  // SGwilson.lua fishing_pre … loserod; fishing is a prefish/fishing state, not busy, until the fish is landed.
  State({
    name: 'fishing_pre',
    tags: ['prefish', 'fishing'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([fishingClip('fishing_pre'), fishingClip('fishing_cast')]);
    },
    timeline: [
      TimeEvent(13 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/common/fishingpole_cast')),
      TimeEvent(15 * FRAMES, inst => {
        inst.sg.performBufferedAction();
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (!inst.sg.animationDone) {
          return;
        }
        inst.SoundEmitter.PlaySound('dontstarve/common/fishingpole_baitsplash');
        inst.sg.goToState('fishing');
      }),
    ],
  }),
  State({
    name: 'fishing',
    tags: ['fishing'],
    onenter: (inst, pushanim) => {
      const idle = { ...fishingClip('fishing_idle'), loop: true };
      inst.sg.playClips(typeof pushanim === 'string' ? [fishingClip(pushanim), idle] : [idle]);
      inst.fishingHost?.waitForFish();
    },
    events: [EventHandler('fishingnibble', inst => inst.sg.goToState('fishing_nibble'))],
  }),
  State({
    name: 'fishing_pst',
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([fishingClip('fishing_pst')]);
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    name: 'fishing_nibble',
    tags: ['fishing', 'nibble'],
    onenter: inst => {
      inst.sg.playClips([fishingClip('bite_light_pre'), { ...fishingClip('bite_light_loop'), loop: true }]);
      inst.sg.setTimeout(1 + Math.random());
      inst.SoundEmitter.PlaySound('dontstarve/common/fishingpole_fishinwater', 'splash');
    },
    ontimeout: inst => inst.sg.goToState('fishing', 'bite_light_pst'),
    events: [EventHandler('fishingstrain', inst => inst.sg.goToState('fishing_strain'))],
    onexit: inst => inst.SoundEmitter.KillSound('splash'),
  }),
  State({
    name: 'fishing_strain',
    tags: ['fishing'],
    onenter: inst => {
      inst.sg.playClips([fishingClip('bite_heavy_pre'), { ...fishingClip('bite_heavy_loop'), loop: true }]);
      inst.SoundEmitter.PlaySound('dontstarve/common/fishingpole_fishinwater', 'splash');
    },
    events: [
      EventHandler('fishingcatch', (inst, data) => inst.sg.goToState('catchfish', data.build)),
      EventHandler('fishingloserod', inst => inst.sg.goToState('loserod')),
    ],
    onexit: inst => inst.SoundEmitter.KillSound('splash'),
  }),
  State({
    name: 'catchfish',
    tags: ['fishing', 'catchfish', 'busy'],
    onenter: (inst, build) => {
      inst.sg.playClips([fishingClip('fish_catch')]);
      inst.AnimState.OverrideSymbol('fish01', build, 'fish01');
    },
    timeline: [
      TimeEvent(8 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/common/fishingpole_fishcaught')),
      TimeEvent(10 * FRAMES, inst => inst.sg.removeStateTag('fishing')),
      TimeEvent(23 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/common/fishingpole_fishland')),
      TimeEvent(24 * FRAMES, inst => {
        // The state owns the rest of the animation even if the last use removes the rod.
        inst.sg.releaseAction();
        inst.fishingHost?.collect();
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => inst.AnimState.ClearOverrideSymbol('fish01'),
  }),
  State({
    name: 'loserod',
    tags: ['busy', 'nopredict'],
    onenter: inst => {
      inst.sg.releaseAction();
      inst.fishingHost?.loseRod();
      inst.sg.playClips([fishingClip('fish_nocatch')]);
    },
    timeline: [TimeEvent(4 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/common/fishingpole_lostrod'))],
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
];

/**
 * Lua 450-538: ConfigureRunState's heavy, were and groggy branches, and the clip GetRunStateAnim gives each. Not ported:
 * riding, channel casting, storms, teetering, ice skating, brooms, careful walking, galloping and mightiness.
 */
function ConfigureRunState(inst: WilsonStateInst, normal: WilsonAnimationClip): WilsonAnimationClip {
  // Lua 471-474
  if (IsHeavyLifting(inst)) {
    inst.sg.addStateTag('noslip');
    return { ...heavyClip('heavy_walk'), loop: true };
  }
  // Lua 478-480
  if (inst.hasTag('wereplayer')) {
    inst.sg.addStateTag('noslip');
  }
  // Lua 483-495, 503-504, 534
  return inst.hasTag('groggy') ? { ...clip(normal.key, 'idle_walk'), loop: true } : normal;
}

/** Lua 11486-11508: run's onenter, which its timeout runs again each loop, as the player may have become groggy. */
function onEnterRun(inst: WilsonStateInst, normal: WilsonAnimationClip): void {
  const anim = ConfigureRunState(inst, normal);
  const current = inst.sg.currentClip;
  if (current?.name !== anim.name || current.playbackRate !== anim.playbackRate) {
    inst.sg.playClips([anim]);
  }
  inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength() / (anim.playbackRate ?? 1));
}

/** Browser movement/visual adapters; Lua's locomotion states are not ported here. */
const applicationStates: WilsonState[] = [
  State({
    name: 'walk',
    tags: ['moving', 'running'],
    onenter: inst => onEnterRun(inst, { ...clip('walk', 'run_loop'), loop: true, playbackRate: 16 / 30 }),
    ontimeout: inst => inst.sg.goToState('walk'),
  }),
  State({
    name: 'run',
    tags: ['moving', 'running'],
    onenter: inst => onEnterRun(inst, { ...clip('run', 'run_loop'), loop: true }),
    // Lua 11657-11683: the moose's heavy steps, and its groggy ones.
    timeline: (
      [
        [11, false],
        [14, true],
        [24, false],
        [30, true],
      ] as const
    ).map(([frame, groggy]) =>
      TimeEvent(frame * FRAMES, inst => {
        if (inst.hasTag('weremoose') && (inst.sg.currentClip?.name === 'idle_walk') === groggy) {
          PlayMooseFootstep(inst);
        }
      }),
    ),
    // Lua 11795-11797
    ontimeout: inst => inst.sg.goToState('run'),
  }),
  State({
    name: 'jump',
    tags: ['jumping', 'busy'],
    onenter: inst => inst.sg.playClips([{ ...clip('jump'), loop: true }]),
  }),
  State({
    name: 'pickup',
    tags: ['busy'],
    onenter: inst => inst.sg.playClips([{ ...clip('pickup'), playbackRate: 0.5 }]),
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.finish();
        }
      }),
    ],
  }),
];

/** SGwilson.lua action handlers for the supported, unmounted player/tool branches. */
// SGwilson.lua:1138.
function callback_L1138C9(_inst: WilsonStateInst, _action: PlayerAction): 'doshortaction' {
  // Not ported (Lua 1139): riding is absent from the player runtime.
  // return (inst.components.rider ~= nil and inst.components.rider:IsRiding() and "domediumaction")
  // Lua 1140.
  return 'doshortaction';
}

const actionHandlers: StateActionHandler<WilsonStateInst, WilsonStateName, WilsonStateSpec>[] = [
  // A soul hop without an item is Wortox's; any other BLINK is a blinkstaff's quicktele.
  ActionHandler('BLINK', (inst, action) =>
    !action.invobject ? (inst.soulHopHost ? 'portal_jumpin_pre' : null) : 'quicktele',
  ),
  // Lua 1354-1365. Not ported: the special_action_toss item in hand and throw_keep_equip; no ported item has their tags.
  ActionHandler('TOSS', 'throw'),
  ActionHandler('BLINK_MAP', (inst, action) => (!action.invobject && inst.soulHopHost ? 'portal_jumpin_pre' : null)),
  // Ranged, blowdart and mounted destinations need unported states.
  ActionHandler('ATTACK', (inst, action) =>
    inst.sg.hasStateTag('attack') && action.target === inst.sg.statemem.attacktarget ? null : 'attack',
  ),
  ActionHandler('MINE', inst => {
    if (inst.hasTag('beaver')) {
      return inst.sg.hasStateTag('gnawing') ? null : 'gnaw';
    }
    if (inst.sg.hasStateTag('premine')) {
      return null;
    }
    return inst.sg.hasStateTag('mining') ? 'mine' : 'mine_start';
  }),
  ActionHandler('CHOP', inst => {
    if (inst.hasTag('beaver')) {
      return inst.sg.hasStateTag('gnawing') ? null : 'gnaw';
    }
    if (inst.sg.hasStateTag('prechop')) {
      return null;
    }
    return inst.sg.hasStateTag('chopping') ? 'chop' : 'chop_start';
  }),
  ActionHandler('HAMMER', inst => {
    if (inst.hasTag('beaver')) {
      return inst.sg.hasStateTag('gnawing') ? null : 'gnaw';
    }
    if (inst.sg.hasStateTag('prehammer')) {
      return null;
    }
    return inst.sg.hasStateTag('hammering') ? 'hammer' : 'hammer_start';
  }),
  ActionHandler('DIG', inst => {
    if (inst.hasTag('beaver')) {
      return inst.sg.hasStateTag('gnawing') ? null : 'gnaw';
    }
    if (inst.sg.hasStateTag('predig')) {
      return null;
    }
    return inst.sg.hasStateTag('digging') ? 'dig' : 'dig_start';
  }),
  ActionHandler('NET', (inst, action) => {
    // The source nabbag branch requires an unported state.
    if (action.invobject?.hasTag('nabbag')) {
      return null;
    }
    if (!action.invobject?.hasTag('NET_tool')) {
      return 'doshortaction';
    }
    if (inst.sg.hasStateTag('prenet')) {
      return null;
    }
    return inst.sg.hasStateTag('netting') ? 'bugnet' : 'bugnet_start';
  }),
  // rec.sg_state and the hungrybuilder / fastbuilder / slowbuilder destinations are unported states.
  ActionHandler('BUILD', 'dolongaction'),
  ActionHandler('PLANT', 'doshortaction'),
  ActionHandler('PLANTSOIL', 'dolongaction'),
  ActionHandler('FERTILIZE', 'doshortaction'),
  ActionHandler('BATHBOMB', 'doshortaction'),
  ActionHandler('DEPLOY', 'doshortaction'),
  ActionHandler('DEPLOY_TILEARRIVE', 'doshortaction'),
  ActionHandler('PICKUP', 'doshortaction'),
  ActionHandler('MIGRATE', 'migrate'),
  ActionHandler('JUMPIN', 'jumpin_pre'),
  ActionHandler('ATTUNE', 'dolongaction'),
  ActionHandler('CHECKTRAP', callback_L1138C9),
  ActionHandler('BAIT', 'doshortaction'), // Lua 1156.
  ActionHandler('HARVEST', 'dolongaction'),
  ActionHandler('COOK', inst => (inst.hasTag('expertchef') ? 'domediumaction' : 'dolongaction')),
  ActionHandler('HEAL', inst => (inst.hasTag('fasthealer') ? 'domediumaction' : 'dolongaction')),
  ActionHandler('STORE', 'doshortaction'),
  ActionHandler('ADDFUEL', 'doshortaction'),
  ActionHandler('ADDWETFUEL', 'doshortaction'),
  // SGwilson.lua DROP: the floater branch belongs to unported playerfloater; no rider is ported.
  ActionHandler('DROP', inst => (IsHeavyLifting(inst) ? 'heavylifting_drop' : 'doshortaction')),
  // SGwilson.lua TAKEITEM: the inventoryitemholder_take and target.takeitem branches belong to unported holders.
  ActionHandler('TAKEITEM', 'dolongaction'),
  ActionHandler('REPAIR', (_inst, action) =>
    action.target?.hasTag('repairshortaction') ? 'doshortaction' : 'dolongaction',
  ),
  ActionHandler('FEED', (_inst, action) =>
    action.invobject?.hasTag('quickfeed')
      ? action.target?.hasTag('INLIMBO')
        ? 'doshortaction'
        : 'give'
      : 'dolongaction',
  ),
  // SGwilson.lua ACTIVATE: the engineering and wx78_backupbody branches and dostandingaction are not ported.
  ActionHandler('ACTIVATE', (_inst, action) => {
    const activatable = action.target?.components.activatable;
    if (!activatable || activatable.standingaction) {
      return null;
    }
    return activatable.quickaction ? 'doshortaction' : 'dolongaction';
  }),
  ActionHandler('TURNOFF', 'give'),
  // Lua 1530-1536. Not ported (Lua 1532, 1534): dohungrybuild and dolongestaction, whose states and tags nothing has.
  ActionHandler('DISMANTLE', inst => (inst.hasTag('fastbuilder') ? 'domediumaction' : 'dolongaction')),
  // Lua 1688-1690
  ActionHandler('CHARGE_FROM', (_inst, action) => (action.invobject ? 'catchonfire' : 'doshortaction')),
  ActionHandler('TURNON', 'give'),
  ActionHandler('OCEAN_TRAWLER_LOWER', 'doshortaction'),
  ActionHandler('OCEAN_TRAWLER_RAISE', 'doshortaction'),
  ActionHandler('OCEAN_TRAWLER_FIX', 'dolongaction'),
  // SGwilson.lua RUMMAGE: the pocket rummage branches (invobject, mount) are not ported.
  ActionHandler('RUMMAGE', 'doshortaction'),
  ActionHandler('INCINERATE', 'doshortaction'),
  ActionHandler('CHANGEIN', 'usewardrobe'),
  // Lua 1199-1208
  ActionHandler('GIVE', (_inst, action) => {
    if (action.target && action.invobject) {
      if (action.target.hasTag('moonportal') && action.invobject.hasTag('moonportalkey')) {
        return 'dochannelaction';
      }
      // Not ported (Lua 1204): no Quagmire altar. action.invobject.prefab == "quagmire_portal_key"
      if (action.target.hasTag('give_dolongaction')) {
        return 'dolongaction';
      }
    }
    return 'give';
  }),
  ActionHandler('PICK', (_inst, action) => {
    // SGwilson.lua:1043-1077 — jostle/skill/riding branches remain unported.
    if (action.target?.hasTag('jostlepick')) {
      return null;
    }
    if (action.target?.hasTag('noquickpick')) {
      return 'dolongaction';
    }
    const pickable = action.target?.components.pickable;
    return pickable?.quickpick ? 'doshortaction' : 'dolongaction';
  }),
  // Not ported (Lua 1539): action.target:HasTag("yotb_stage") and "doshortaction"; there is no such stage.
  ActionHandler('INTERACT_WITH', inst => (inst.hasTag('plantkin') ? 'domediumaction' : 'dolongaction')),
  ActionHandler('LIGHT', 'catchonfire'),
  ActionHandler('SHAVE', 'shave'),
  // A bedroll dresses the sleeper (invobject:onuse) and is slept on in place; a tent is entered.
  ActionHandler('SLEEPIN', (inst, action) => {
    const bedroll = action.invobject;
    if (bedroll) {
      bedroll.onuse?.(bedroll, inst);
      return 'bedroll';
    }
    return 'tent';
  }),
  // Lua 970-973
  ActionHandler('USEKLAUSSACKKEY', inst => (inst.hasTag('quagmire_fasthands') ? 'domediumaction' : 'dolongaction')),
  ActionHandler('UNWRAP', inst => (inst.hasTag('quagmire_fasthands') ? 'domediumaction' : 'dolongaction')),
  // SGwilson.lua 1554-1579: the socketable, slingshotmodkit and gears branches belong to unported items.
  ActionHandler('USEITEMON', (_inst, action) => (action.invobject?.hasTag('bell') ? 'use_beef_bell' : 'dolongaction')),
  ActionHandler('STOPUSINGITEM', 'dolongaction'),
  // Lua 1271-1279
  ActionHandler('CAST_POCKETWATCH', (_inst, action) =>
    action.invobject?.hasTag('recall_unmarked')
      ? 'dolongaction'
      : action.invobject?.hasTag('pocketwatch_warp_casting')
        ? 'pocketwatch_warpback_pre'
        : // conventions-allow prefab-id-branch: SGwilson.lua 1276 compares the same prefab.
          action.invobject?.prefab === 'pocketwatch_portal'
          ? 'pocketwatch_openportal'
          : 'pocketwatch_cast',
  ),
  // Lua 1604
  ActionHandler('DISMANTLE_POCKETWATCH', 'dolongaction'),
  ActionHandler('BUNDLE', 'bundle'),
  ActionHandler('TERRAFORM', 'terraform'),
  ActionHandler('ROW_FAIL', 'row_fail'),
  ActionHandler('ROW', 'row'),
  ActionHandler('FISH', 'fishing_pre'),
  ActionHandler('EAT', (inst, action) => {
    if (inst.sg.hasStateTag('busy')) {
      return null;
    }
    const obj = action.target ?? action.invobject;
    if (!obj?.components.edible) {
      return null;
    }
    // eater:PrefersToEat, the soul branch and floating remain unported.
    // MEAT goes to the long eat unless it is a drink (#EGGNOG_HACK in the source).
    if (obj.hasTag('quickeat')) {
      return 'quickeat';
    }
    return obj.hasTag('sloweat') || (obj.components.edible.foodtype === 'MEAT' && !obj.hasTag('fooddrink'))
      ? 'eat'
      : 'quickeat';
  }),
  ActionHandler('CASTSPELL', (_inst, action) => {
    const tool = action.invobject;
    // These source destinations need states/assets not yet implemented.
    if (tool?.hasTag('gnarwail_horn') || tool?.hasTag('cointosscast') || tool?.hasTag('crushitemcast')) {
      return null;
    }
    if (tool?.hasTag('guitar')) {
      return 'play_strum';
    }
    if (tool?.hasTag('quickcast')) {
      return 'quickcastspell';
    }
    if (tool?.hasTag('veryquickcast')) {
      return 'veryquickcastspell';
    }
    if (tool?.hasTag('mermbuffcast')) {
      return null;
    }
    return 'castspell';
  }),
  // Lua 1466
  ActionHandler('TACKLE', 'tackle_pre'),
  ActionHandler('TILL', 'till_start'),
  ActionHandler('FILL', 'dolongaction'),
  // Lua 1592
  ActionHandler('MUTATE_SPIDER', 'give'),
  ActionHandler('POUR_WATER', (_inst, action) => (action.invobject?.hasTag('wateringcan') ? 'pour' : 'dolongaction')),
  ActionHandler('POUR_WATER_GROUNDTILE', (_inst, action) =>
    action.invobject?.hasTag('wateringcan') ? 'pour' : 'dolongaction',
  ),
  // simplebook (cookbook_open) and aspiring_bookworm (book_peruse) readers are not ported.
  ActionHandler('READ', 'book'),
  ActionHandler('TEACH', 'dolongaction'),
  // Only the flute branch of SGwilson's PLAY handler is ported.
  ActionHandler('PLAY', (_inst, action) => (action.invobject?.hasTag('flute') ? 'play_flute' : null)),
];

export class WilsonStateGraph extends StateGraphInstance<WilsonStateInst, WilsonStateName, WilsonStateSpec> {
  /** updatePlayer drives the action and FX clocks even while the player visual sleeps. */
  protected override readonly hibernateWithEntity = false;
  private readonly ghost: boolean;
  private loadingGhostFlag = false;
  private bufferedAction: PlayerAction<WilsonAction> | null = null;
  private movementState: WilsonMovementState = 'idle';
  private readonly playback: AnimationPlayback<WilsonAnimationClip>;
  private clipStartedAt = 0;
  private preparedEmote: readonly WilsonAnimationClip[] = [];
  private foodDrink = false;
  private activeAction?: PlayerAction<WilsonAction>;

  constructor(
    inst: WilsonStateInst,
    initial: 'idle' | 'appear' | 'portal_rez' | 'amulet_rebirth' | 'rebirth' | 'rewindtime_rebirth' | 'wakeup' = 'idle',
    loading = false,
    source?: RebirthSource,
  ) {
    const ghost = initial === 'appear';
    super(
      inst,
      ghost ? ghostStates : [...states, ...wortoxStates, ...woodieStates, ...applicationStates],
      ghost ? ghostActionHandlers : actionHandlers,
    );
    this.ghost = ghost;
    if (ghost) {
      // SGwilsonghost.lua EventHandler("attacked"): a ghost always flinches.
      this.listenForEvent('attacked', inst => inst.sg.goToState('hit'));
    } else {
      this.listenForEvents();
    }
    this.playback = new AnimationPlayback<WilsonAnimationClip>(
      clip => {
        this.clipStartedAt = GetTime();
        if (
          this.stateName === 'idle' &&
          (clip.key === 'idle' || clip.name === 'heavy_idle') &&
          this.movementState !== 'idle'
        ) {
          this.goToState(this.movementState);
          return 0;
        }
        // AnimState:SetDeltaTimeMultiplier and PlayAnimation; the clip's length at that rate schedules animover.
        const rate = clip.playbackRate ?? 1,
          { AnimState } = this.inst;
        AnimState.SetDeltaTimeMultiplier(rate);
        AnimState.PlayAnimation(clip.name, clip.loop);
        return AnimState.GetCurrentAnimationLength() / rate;
      },
      (seconds, complete) => this.schedule(seconds, complete),
    );
    this.playback.on('animover', () => this.pushEvent('animover'));
    this.playback.on('animqueueover', () => this.pushEvent('animqueueover'));
    this.loadingGhostFlag = loading;
    if (initial === 'rebirth') {
      this.goToState(initial, source);
    } else {
      this.goToState(initial);
    }
    this.loadingGhostFlag = false;
  }

  /**
   * SGwilson.lua events. Each runs on the tick, after the current state's own handler for the event. The states of
   * unported components (riding, parrying, pinned, electrocute, the were-forms, acting and others) are never entered.
   */
  private listenForEvents(): void {
    // Lua 1747-1789
    this.listenForEvent('locomote', inst => {
      // Lua 1751-1753
      if (inst.sg.hasAnyStateTag('busy', 'overridelocomote')) {
        return;
      }
      // Not ported (Lua 1758-1763): the gym.
      // Lua 1764-1768
      if (inst.sg.hasAnyStateTag('bedroll', 'tent', 'waking')) {
        const bag = inst.components.sleepingbaguser?.bed;
        if (bag && inst.sg.hasStateTag('sleeping')) {
          bag.DoWakeUp();
        }
        return;
      }
      // Lua 1769-1787: requestMovement enters and leaves the gaits; the states that hold it back yield to it here.
      if (inst.sg.hasAnyStateTag('shell', 'talking')) {
        inst.sg.finish();
      }
    });
    // Lua 1790-1794
    this.listenForEvent('blocked', inst => {
      if (!inst.components.health?.IsDead() && inst.sg.hasStateTag('shell')) {
        inst.sg.goToState('shell_hit');
      }
    });
    // Lua 1806-1902
    this.listenForEvent('attacked', (inst, data) => {
      // Lua 1808: the player has health; drowning and falling are not ported.
      if (inst.sg.hasStateTag('dead') || inst.components.health?.IsDead()) {
        return;
      }
      // Lua 1809-1810
      if (data.weapon?.hasTag('tranquilizer') && inst.sg.hasAnyStateTag('bedroll', 'knockout')) {
        return;
      }
      // Lua 1811-1814. Not ported: dismounting.
      if (inst.sg.hasAnyStateTag('transform')) {
        playHitSounds(inst);
      } else if (inst.sg.hasStateTag('sleeping')) {
        // Lua 1816-1817
        playHitSounds(inst);
        // Lua 1818-1824
        const bag = inst.components.sleepingbaguser?.bed;
        if (bag) {
          bag.DoWakeUp();
        } else {
          inst.sg.statemem.iswaking = true;
          inst.sg.goToState('wakeup');
        }
        // Not ported (Lua 1825-1835): parrying, devoured and suspended.
      } else if (inst.sg.hasStateTag('nointerrupt')) {
        // Not ported (Lua 1837-1838): electrocute.
        // Lua 1840-1841
        playHitSounds(inst);
        // Not ported (Lua 1843-1851): hit_spike and hit_push.
      } else if (inst.sg.hasStateTag('shell')) {
        // Lua 1853
        inst.sg.goToState('shell_hit');
        // Not ported (Lua 1854-1870): pinned_hit, hit_darkness, electrocute and wx_shield_hit.
      } else if (inst.sg.hasStateTag('nostunlock')) {
        // Lua 1872-1873
        playHitSounds(inst);
      } else {
        // Not ported (Lua 1875-1896): combat.playerstunlock, so every hit stuns.
        // Lua 1898
        inst.sg.goToState('hit', data.noimpactsound ? 'noimpactsound' : undefined);
      }
    });
    // CommonHandlers.OnHop: a moving or idle player hops; otherwise the hop is cancelled. hop_antic belongs to
    // swimming, which is not ported.
    this.listenForEvent('onhop', inst => {
      if (!inst.sg.isDead && inst.sg.hasAnyStateTag('moving', 'idle')) {
        if (!inst.sg.hasStateTag('jumping')) {
          inst.sg.goToState('hop_pre');
        }
      } else {
        inst.components.embarker?.Cancel();
      }
    });
    // Lua 1995-1999
    this.listenForEvent('feetslipped', inst => {
      if (inst.sg.hasStateTag('running') && !inst.sg.hasStateTag('noslip')) {
        inst.sg.goToState('slip');
      }
    });
    // Lua 2008-2013: for crafting, attunement cost, etc... Just go directly to hit.
    this.listenForEvent('consumehealthcost', inst => {
      if (!(inst.sg.hasStateTag('nocraftinginterrupt') || inst.components.health?.IsDead())) {
        inst.sg.goToState('hit');
      }
    });
    // Lua 2016-2045
    this.listenForEvent('equip', (inst, data) => {
      // Lua 2017-2019
      if (inst.sg.hasStateTag('acting')) {
        return;
      }
      // Not ported (Lua 2020-2021): EQUIPSLOTS.BEARD, which the inventory does not have.
      if (data.eslot === 'BODY' && data.item?.hasTag('heavy')) {
        // Not ported (Lua 2023-2026): riding.
        // Lua 2028
        inst.sg.goToState('heavylifting_start');
      } else if (IsHeavyLifting(inst)) {
        // Lua 2032-2034
        if (inst.sg.hasAnyStateTag('idle', 'moving')) {
          inst.sg.goToState('heavylifting_item_hat');
        }
      } else if (inst.sg.hasAnyStateTag('idle', 'channeling') && !inst.hasTag('wereplayer')) {
        // Lua 2036-2040. Not ported: catch_equip, for a thrown item caught back.
        inst.sg.goToState(data.eslot === 'HANDS' ? 'item_out' : 'item_hat');
      }
      // Not ported (Lua 2041-2042): projectileowner.
    });
    // Lua 2047-2063
    this.listenForEvent('unequip', (inst, data) => {
      // Cancel states without a Lua-local unequip handler when they used the removed hand item.
      if (data.eslot === 'HANDS' && data.item && inst.sg.usesHandItem(data.item)) {
        inst.sg.cancelActionUsingHandItem(data.item);
        return;
      }
      // Lua 2048-2050
      if (inst.sg.hasStateTag('acting')) {
        return;
      }
      if (data.eslot === 'BODY' && data.item?.hasTag('heavy')) {
        // Lua 2052-2054
        if (!inst.sg.hasStateTag('busy')) {
          inst.sg.goToState('heavylifting_stop');
        }
      } else if (IsHeavyLifting(inst)) {
        // Lua 2057-2059
        if (inst.sg.hasAnyStateTag('idle', 'moving')) {
          inst.sg.goToState('heavylifting_item_hat');
        }
      } else if (inst.sg.hasAnyStateTag('idle', 'channeling')) {
        // Lua 2061
        inst.sg.goToState(GetUnequipState(inst, data));
      }
    });
    // Lua 2065-2086
    this.listenForEvent('death', inst => {
      // Lua 2066-2069: wakeup on death to "consume" sleeping bag first
      const bag = inst.components.sleepingbaguser?.bed;
      if (bag && inst.sg.hasAnyStateTag('bedroll', 'tent')) {
        bag.DoWakeUp();
      }
      // Not ported (Lua 2071-2072, 2075-2081): corpse and death_hosted.
      // Lua 2073, 2083
      if (!inst.sg.hasStateTag('dead')) {
        inst.sg.goToState('death');
      }
    });
    // Lua 2088-2114
    this.listenForEvent('ontalk', (inst, data) => {
      // Not ported (Lua 2089-2096): acting.
      if (inst.sg.hasStateTag('idle') && !inst.sg.hasStateTag('notalking')) {
        // Not ported (Lua 2098-2104, 2107-2109): closeinspect and mime.
        // Lua 2105-2106
        if (!inst.hasTag('mime')) {
          inst.sg.goToState('talk', data.noanim);
        }
      } else if (data.duration !== undefined && !data.noanim) {
        // Lua 2111-2112
        inst.sg.mem.queuetalk_timeout = data.duration + GetTime();
      }
    });
    // Lua 2206-2211
    this.listenForEvent('transform_wereplayer', (inst, data) => {
      if (
        !(inst.sg.hasStateTag('transform') || inst.hasTag('wereplayer')) &&
        (inst.components.wereness?.GetPercent() ?? 0) > 0
      ) {
        inst.sg.goToState('transform_wereplayer', data);
      }
    });
    // Lua 2213-2218
    this.listenForEvent('transform_person', (inst, data) => {
      if (!inst.sg.hasStateTag('transform') && inst.hasTag('wereplayer')) {
        inst.sg.goToState(`transform_${data.mode}_person`, data.cb);
      }
    });
    // Lua 2220-2225
    this.listenForEvent('toolbroke', (inst, data) => {
      if (!inst.sg.hasStateTag('nointerrupt')) {
        inst.sg.releaseAction();
        inst.sg.goToState('toolbroke', data.tool);
      }
    });
    // Lua 2166-2171
    this.listenForEvent('becomeyounger_wanda', inst => {
      if (inst.sg.hasStateTag('idle')) {
        inst.sg.goToState('becomeyounger_wanda');
      }
    });
    // Lua 2173-2178
    this.listenForEvent('becomeolder_wanda', inst => {
      if (inst.sg.hasStateTag('idle')) {
        inst.sg.goToState('becomeolder_wanda');
      }
    });
    // Lua 2234-2239. inst:HasTag("busy") is the state tag the stategraph gives the entity.
    this.listenForEvent('fishingcancel', inst => {
      if (inst.sg.hasStateTag('fishing') && !inst.sg.hasStateTag('busy')) {
        inst.sg.goToState('fishing_pst');
      }
    });
    // Lua 2324-2336
    this.listenForEvent('knockedout', inst => {
      if (inst.sg.hasStateTag('knockout')) {
        // Lua 2327
        inst.sg.statemem.cometo = undefined;
      } else if (!inst.sg.hasAnyStateTag('sleeping', 'bedroll', 'tent', 'waking', 'drowning', 'falling')) {
        // Lua 2329-2333. The browser's own jump has no landing to wait for.
        if (inst.sg.hasStateTag('jumping') && !inst.sg.isJumpState) {
          inst.sg.statemem.queued_post_land_state = 'knockout';
        } else {
          inst.sg.goToState('knockout');
        }
      }
    });
    // Lua 2337-2351. Not ported: freezable and pinnable, which players lack.
    this.listenForEvent('yawn', (inst, data) => {
      if (!(inst.components.health?.IsDead() || inst.sg.hasStateTag('sleeping'))) {
        inst.sg.goToState('yawn', data);
      }
    });
  }

  /** In the browser's jump state, which SGwilson.lua does not have. */
  get isJumpState(): boolean {
    return this.stateName === 'jump';
  }

  get animationClip(): WilsonAnimationClip {
    return this.playback.current!;
  }
  get animationTime(): number {
    return Math.max(0, GetTime() - this.clipStartedAt);
  }
  get isOneShot(): boolean {
    return ![
      'idle',
      'walk',
      'run',
      'jump',
      'emote',
      // Without a busy tag, locomote leaves them.
      'funnyidle',
      'becomeyounger_wanda',
      'becomeolder_wanda',
    ].includes(this.stateName);
  }
  /** inst:HasTag("playerghost"): SGwilsonghost replaced SGwilson. */
  get isGhost(): boolean {
    return this.ghost;
  }
  /** inst.loading_ghost: true only while OnMakePlayerGhost enters the ghost's first state for a ghost loaded from a save. */
  get loadingGhost(): boolean {
    return this.loadingGhostFlag;
  }
  get isJumping(): boolean {
    return this.movementState === 'jump';
  }
  /** The movement the browser requested, which idle resumes once an action ends. */
  get requestedMovement(): WilsonMovementState {
    return this.movementState;
  }
  /** The clips requestEmote prepared, which the emote state plays. */
  get emoteClips(): readonly WilsonAnimationClip[] {
    return this.preparedEmote;
  }
  /** The clip AnimState is playing, if any. */
  get currentClip(): WilsonAnimationClip | undefined {
    return this.playback.current;
  }
  get isDrinking(): boolean {
    return this.foodDrink && this.stateName === 'quickeat';
  }
  /** AnimState:PlayAnimation of a clip that a component plays before it sends the player to another state. */
  PlayAnimation(name: 'idle_wardrobe1_pst'): void {
    this.playClips([wardrobeClip(name)]);
  }
  /** Browser input is held off while the slip states own the motor. */
  get isDead(): boolean {
    return this.hasStateTag('dead');
  }
  get isSlipping(): boolean {
    return this.stateName.startsWith('slip');
  }
  /** Release the current graph's animation, voice and action when the entity removes or replaces it. */
  override dispose(): void {
    if (this.stateName === 'talk') {
      StopTalkSound(this.inst);
    }
    this.playback.stop();
    this.releaseAction();
    super.dispose();
  }

  get animationDone(): boolean {
    return this.playback.done;
  }

  /** The playing clip's key, as AnimState:IsCurrentAnimation compares it. */
  get currentAnimation(): WilsonAnimationKey | undefined {
    return this.playback.current?.key;
  }

  /** AnimState:GetCurrentAnimationFrame of the playing clip. */
  GetCurrentAnimationFrame(): number {
    const rate = this.playback.current?.playbackRate ?? 1;
    // Frame times sum in floating point.
    return Math.floor(((GetTime() - this.clipStartedAt) * rate) / FRAMES + 1e-6);
  }

  /** AnimState:SetFrame: the playing clip goes on from that frame, and its animover comes as much sooner or later. */
  SetFrame(frame: number): void {
    const rate = this.playback.current?.playbackRate ?? 1,
      seconds = (frame * FRAMES) / rate;
    this.playback.setRemaining(this.inst.AnimState.GetCurrentAnimationLength() / rate - seconds);
    this.clipStartedAt = GetTime() - seconds;
    this.inst.sprite?.setFrame?.(frame);
  }

  /** Browser action ownership is separate from Lua's state tags. */
  isPerformingAction(action: WilsonAction, invobjectPrefab?: string): boolean {
    return (
      this.activeAction?.action === action &&
      (invobjectPrefab === undefined || this.activeAction.invobject?.prefab === invobjectPrefab)
    );
  }

  get activeBufferedAction(): PlayerAction<WilsonAction> | undefined {
    return this.activeAction;
  }

  cancelActionUsingHandItem(item: ItemEntity): void {
    // SGwilson.lua quickcastspell plays on when the cast at its frame 5 uses up the staff, and throw when it tosses the
    // last of the stack.
    if ((this.stateName === 'quickcastspell' || this.stateName === 'throw') && !this.bufferedAction) {
      return;
    }
    if (this.activeAction && this.usesHandItem(item)) {
      this.cancelAction(this.activeAction.action);
    }
  }
  private usesHandItem(item: ItemEntity): boolean {
    return this.activeAction?.invobject === item && !this.isSoulHopping;
  }

  get blocksActionRequests(): boolean {
    return this.hasAnyStateTag('busy', 'prenet', 'netting') || this.stateName === 'castspell';
  }

  interruptActionForDirectMovement(): void {
    if (!this.hasStateTag('busy')) {
      this.cancelAction();
    }
  }

  /** Browser direct movement and locomotor intent drive the source's locomote transitions. */
  onMovementInput(interrupting: boolean, wantsToMoveForward: boolean): void {
    if (interrupting) {
      this.cancelEmote();
      const action = this.activeAction?.action;
      if (
        action === 'MINE' ||
        action === 'CHOP' ||
        action === 'HAMMER' ||
        action === 'TERRAFORM' ||
        action === 'ROW' ||
        this.stateName === 'veryquickcastspell'
      ) {
        this.cancelAction();
      }
    }
    if (interrupting || wantsToMoveForward) {
      this.cancelAction('FISH');
    }
    if (wantsToMoveForward && (this.isSleeping || this.isSlipping || this.hasAnyStateTag('shell', 'talking'))) {
      this.pushLocomote();
    }
  }

  get blocksMovement(): boolean {
    const action = this.activeAction?.action;
    return (
      !this.inst.controllerEnabled ||
      this.isDead ||
      this.isSleeping ||
      this.isSlipping ||
      this.hasStateTag('shell') ||
      this.hasAnyStateTag('knockout', 'yawn') ||
      this.hasStateTag('row_fail') ||
      this.stateName === 'emote' ||
      this.stateName === 'veryquickcastspell' ||
      // The jumpin states drive the motor themselves.
      this.stateName === 'jumpin_pre' ||
      this.stateName === 'jumpin' ||
      this.stateName === 'jumpout' ||
      ((this.stateName.startsWith('pocketwatch_') ||
        this.stateName.startsWith('transform_') ||
        this.stateName.startsWith('tackle')) &&
        this.hasStateTag('busy')) ||
      this.stateName.startsWith('gnaw') ||
      action === 'BLINK' ||
      action === 'NET' ||
      action === 'MINE' ||
      action === 'CHOP' ||
      action === 'HAMMER' ||
      action === 'TERRAFORM' ||
      (this.hasStateTag('busy') &&
        (this.stateName === 'castspell' ||
          this.stateName === 'quickcastspell' ||
          action === 'READ' ||
          action === 'PLAY'))
    );
  }

  get isSoulHopping(): boolean {
    return this.isPerformingAction('BLINK') || this.isPerformingAction('BLINK_MAP');
  }

  /** A state that outlives the action's equipment (loserod, catchfish) stops being cancelled by `unequip`. */
  releaseAction(): void {
    this.clearBufferedAction();
    this.activeAction = undefined;
  }

  /** AnimState owns the clip queue and publishes completion events to this graph. */
  pushClips(clips: readonly WilsonAnimationClip[]): void {
    this.playback.push(clips);
  }
  playClips(clips: readonly WilsonAnimationClip[]): void {
    this.playback.play(clips);
  }

  /** Record requested movement; resume it when the current action finishes. */
  requestMovement(state: WilsonMovementState): void {
    // The ghost floats: it has no jump.
    if (this.ghost && state === 'jump') {
      return;
    }
    if (state !== 'idle' && this.stateName === 'emote') {
      this.cancelEmote();
    }
    if (state === this.movementState) {
      return;
    }
    this.movementState = state;
    if (!this.isOneShot && this.stateName !== 'emote') {
      this.goToState(state);
    }
  }

  /** Request a visual state, interrupting any buffered action. */
  requestOneShot(state: WilsonOneShotState): void {
    if (this.isDead || this.ghost || this.isSoulHopping) {
      return;
    }
    this.releaseAction();
    this.goToState(state);
  }

  /**
   * EntityScript:PushBufferedAction. The same action, target and invobject already buffered outside idle
   * keeps running and the new one is dropped (false: its callback never runs); otherwise the old one fails,
   * TestForStart validates the new one and sg:StartAction enters its handler's destination state.
   */
  pushBufferedAction(action: PlayerAction<WilsonAction>): boolean {
    if (this.blocksActionRequests || !action.isValid()) {
      return false;
    }
    // Browser instant actions may run within the current state, for example REEL while fishing.
    if (getActionDef(action.action)?.instant) {
      return action.do();
    }
    const current = this.bufferedAction;
    if (
      current &&
      current.action === action.action &&
      current.target === action.target &&
      current.invobject === action.invobject &&
      !this.hasStateTag('idle')
    ) {
      return false;
    }
    const destination = this.getActionState(action);
    if (destination === null) {
      return false;
    }
    this.clearBufferedAction();
    this.bufferedAction = action;
    this.activeAction = action;
    // SGwilson quickeat onenter: the food's own "fooddrink" tag picks the drink clips.
    this.foodDrink = action.action === 'EAT' && !!(action.target ?? action.invobject)?.hasTag('fooddrink');
    this.goToState(destination);
    return true;
  }

  /** BLINK / BLINK_MAP commit after the pre-animation. Map jumps intentionally skip soul accounting. */
  beginPortalJump(position: Vector3, fromMap = false): boolean {
    if (
      this.stateName !== 'portal_jumpin_pre' ||
      !this.inst.soulHopHost ||
      (!fromMap && !this.inst.soulHopHost.tryToPortalHop())
    ) {
      return false;
    }
    this.goToState('portal_jumpin', { dest: position, from_map: fromMap } satisfies PortalJumpData);
    return true;
  }

  getBufferedAction(): PlayerAction<WilsonAction> | null {
    return this.bufferedAction;
  }

  /** EntityScript:PerformBufferedAction; false when nothing ran or the action failed. */
  performBufferedAction(): boolean {
    const action = this.bufferedAction;
    if (!action) {
      return false;
    }
    this.inst.PushEvent('performaction', { action });
    // A notification listener may cancel or replace the action before execution.
    if (this.bufferedAction !== action) {
      return false;
    }
    this.bufferedAction = null;
    if (action.do()) {
      return true;
    }
    this.inst.PushEvent('actionfailed', { action, reason: action.reason });
    return false;
  }

  clearBufferedAction(): void {
    const action = this.bufferedAction;
    this.bufferedAction = null;
    if (action) {
      this.inst.PushEvent('actionfailed', { action });
    }
  }

  /** inst:PushEvent("actionfailed", { action, reason }) then ClearBufferedAction, without the second event. */
  failBufferedAction(reason?: string): void {
    const action = this.bufferedAction;
    this.bufferedAction = null;
    if (action) {
      this.inst.PushEvent('actionfailed', { action, reason });
    }
  }

  cancelAction(action?: WilsonAction): void {
    if (this.activeAction && (!action || this.activeAction.action === action)) {
      this.finish();
    }
  }

  finish(pushanim = false): void {
    // The dead never resume movement.
    if (this.isDead) {
      return;
    }
    this.releaseAction();
    // Lua's GoToState("idle", true) preserves the current animation queue.
    // Ordinary completion resumes the browser's requested movement state.
    this.goToState(pushanim ? 'idle' : this.movementState, pushanim);
  }

  canEmote(): boolean {
    // SGwilson.lua's emote event, for the supported unmounted player branch.
    return (
      !this.ghost && !this.hasAnyStateTag('busy', 'nopredict', 'sleeping', 'floating') && !IsHeavyLifting(this.inst)
    );
  }
  /** Validate the request, prepare its clips, then enter the emote state. */
  requestEmote(names: readonly string[], loop: boolean): boolean {
    if (!this.canEmote() || !names.length) {
      return false;
    }
    this.preparedEmote = names.map((name, index) => ({
      key: 'emote',
      name,
      loop: loop && index === names.length - 1,
    }));
    this.goToState('emote');
    return true;
  }
  cancelEmote(): void {
    if (this.stateName === 'emote') {
      this.finish();
    }
  }

  /** Sleepers are in tent/waking states; movement input wakes them through the locomote event. */
  get isSleeping(): boolean {
    return this.hasAnyStateTag('tent', 'waking');
  }
  /** inst.sg:GoToState("wakeup") from sleepingbaguser:DoWakeUp. */
  wakeUp(): void {
    this.releaseAction();
    this.goToState('wakeup');
  }
  /** The locomote event for a sleeper. */
  pushLocomote(): void {
    this.pushEvent('locomote');
  }

  /** inst.sg:GoToState(name) for the states staff.lua's teleport and a teleporter's arrival send the player to. */
  GoToState(state: 'forcetele' | 'wakeup' | 'appear' | 'jumpout'): void {
    this.goToState(state);
  }
}

declare module '../../componets/src/entityEvents' {
  interface EntityEventData {
    /** woodie.lua: he turns into a were form, or back. */
    transform_wereplayer: WereTransformData;
    transform_person: WereTransformData;
  }
}
