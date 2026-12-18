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
import { GameTimeScheduler } from '../../signals/src/gameTimeScheduler';
import type { StateActionHandler, StateDefinition } from './stategraph.ts';
import { wortoxStates } from './SGwortox.ts';
import type { Vector3 } from 'three';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';
import type { InventoryStore, ItemEntity } from '../../inventory/src';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import type { SoundEventPath } from '../../prefab/src/sound';
import { snapToTileCenter, WORLD_SCALE } from '../../prefab/src/tile';
import { clockstate } from '@dontstarve-web/signals';
import { GetString } from '../../componets/src/stringutil';
import { ghostActionHandlers, ghostStates } from './SGwilsonghost.ts';
import { COLLISION, type PhysicsState } from '../../componets/src/physicsState';
import type { Teleporter } from '../../componets/src/teleporter';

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
  | 'castspell'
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
  /** SGwilson.lua forcetele: hidden while staff.lua's telestaff moves the player. */
  | 'forcetele'
  /** SGwilson.lua quicktele: the swing a blinkstaff (orangestaff) blinks from. */
  | 'quicktele'
  /** SGwilsonghost.lua states; `idle`, `walk` and `run` are shared names in a separate state table. */
  | 'appear'
  | 'hit'
  | 'haunt_pre'
  | 'haunt'
  /** SGwilson.lua portal_rez: the player stepping out of the multiplayer portal after a haunt resurrection. */
  | 'portal_rez'
  | 'portal_jumpin_pre'
  | 'portal_jumpin'
  | 'portal_jumpout'
  /** SGwilson.lua amulet_rebirth: the player rising from a red amulet after a haunt resurrection. */
  | 'amulet_rebirth'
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
  | 'toolpunch'
  | 'give'
  | 'give_pst'
  | 'hit'
  | 'wakeup'
  | 'bedroll'
  | 'bedroll_sleep_loop'
  | 'bedroll_wakeup'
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
  /** player_actions.zip: SGwilson death's `death` clip. */
  | 'death'
  /** ghost.zip (bank `ghost`): SGwilsonghost's clips are selected by name. */
  | 'ghost'
  /** player_amulet_resurrect.zip: amulet_rebirth's clip. */
  | 'amulet_rebirth'
  /** player_jump.zip: the jumpin states' clips (jumpin itself plays `jump`). */
  | 'jump_pre'
  | 'jumpout'
  /** player_boat_jump.zip: SGwilson.lua hop_anims, without the heavy-lifting and teetering clips. */
  | 'boat_jump_pre'
  | 'boat_jump_loop'
  | 'boat_jump_pst'
  /** player_encumbered.zip: the heavy-lifting clips are selected by name. */
  | 'heavylifting';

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
  spawnFx(prefab: 'wortox_portal_jumpin_fx' | 'wortox_portal_jumpout_fx'): void;
}

/**
 * The player entity SGwilson's states act on, as `inst` in the source: its SoundEmitter, AnimState, components and the
 * entity functions they call, the movement facts the slip states read, and what the application binds for soul hops,
 * death, fishing, sleeping and book FX.
 */
export interface WilsonStateInst {
  readonly SoundEmitter: Pick<SoundEmitter, 'PlaySound' | 'KillSound' | 'PlayingSound' | 'SetVolume'>;
  readonly AnimState: Pick<
    InstanceAnimState,
    | 'PlayAnimation'
    | 'GetCurrentAnimationLength'
    | 'SetDeltaTimeMultiplier'
    | 'OverrideSymbol'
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
  readonly physics: Pick<PhysicsState, 'SetCollisionMask' | 'Teleport'>;
  /** TheSim:FindEntities, as amulet_rebirth puts the sleepers around the player to sleep. */
  readonly TheSim: {
    FindEntities(
      position: ReadonlyVector3,
      radius: number,
    ): readonly { readonly components: { sleeper?: { GoToSleep(seconds: number): void } } }[];
  };
  readonly prefab: string;
  hasTag(tag: string): boolean;
  addTag(tag: string): void;
  removeTag(tag: string): void;
  readonly components: {
    readonly health?: {
      IsDead(): boolean;
      SetInvincible(invincible: boolean): void;
      readonly takingfiredamage?: boolean;
    };
    readonly hunger?: { readonly current: number };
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
      'GetEquippedItem' | 'RemoveItem' | 'FindItem' | 'EquipFromInventory' | 'IsHeavyLifting' | 'DropItem'
    >;
    /** combat.lua: the attack state's cooldown. */
    readonly combat?: WilsonCombat;
    /** embarker.lua: moves the player across a platform hop. */
    readonly embarker?: WilsonEmbarker;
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
  /** inst:ScreenFade(isfadein, time): the front end fades to black, or back in. */
  ScreenFade?(isfadein: boolean, time: number): void;
  /** inst.HUD.controls: inventory:Hide() / Show() hide and show crafting and the inventory bar. */
  readonly HUD?: { readonly controls?: { HideCraftingAndInventory(): void; ShowCraftingAndInventory(): void } };
  SpawnPrefab?(
    prefab: string,
    position: Vector3,
  ):
    | { remove(): void; SetUp?(colour: readonly [number, number, number], duration: number, delay: number): void }
    | undefined;
  /** inst.components.playercontroller:Enable. */
  controllerEnabled: boolean;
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
  /** eat: the eating sound is still owned by the state and is killed at frame 70 or on exit (all food but GEARS). */
  doeatingsfx: boolean;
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
  tweenElapsed: number;
  istweencomplete: boolean;
  usedamulet: boolean;
  castsound: SoundEventPath;
  stafflight: ReturnType<typeof SpawnCastingLight>;
  projectiledelay: number;
  projectilesound: SoundEventPath;
  attacktarget: PlayerActionTarget;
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
  nextstate: 'hop_pst_complete';
  /** migrate: the player entered it heavy lifting. */
  heavy: boolean;
}

/** The data GoToState passes the states that read it. */
export interface WilsonStateData {
  idle: boolean | undefined;
  talk: boolean | undefined;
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
  /** The talk voice shell_enter hands over. */
  shell_idle: (() => void) | undefined;
  /** The impact's own sound was skipped, so hit skips its too. */
  hit: 'noimpactsound' | undefined;
}

export interface WilsonStateSpec {
  mem: WilsonStateMem;
  data: WilsonStateData;
  action: PlayerAction;
}

export type WilsonInstance = StateGraphInstance<WilsonStateGraph, WilsonStateName, WilsonStateSpec>;
export type WilsonState<N extends WilsonStateName = WilsonStateName> = StateDefinition<
  WilsonStateGraph,
  WilsonStateName,
  WilsonStateSpec,
  N
>;
/** State({ name, ... }): the name picks the data its onenter reads. */
const State = <N extends WilsonStateName>(definition: WilsonState<N>) => DefineState(definition);
const ActionHandler = DefineActionHandler<WilsonStateGraph, WilsonStateName, WilsonStateSpec>;
/**
 * SGwilson.lua DoHurtSound: dontstarve/characters/<soundsname or prefab>/hurt. The sound catalog has Wilson's hurt
 * event only, so every player sounds Wilson's.
 */
function DoHurtSound(entity: WilsonStateInst): void {
  entity.SoundEmitter.PlaySound('dontstarve/characters/wilson/hurt');
}

/** SGwilson.lua DoTalkSound: the default voice events for the characters with imported speech. */
const talkSounds = new Map<string, SoundEventPath>([
  ['wortox', 'dontstarve/characters/wortox/talk_LP'],
  ['wilson', 'dontstarve/characters/wilson/talk_LP'],
]);

function DoTalkSound(entity: WilsonStateInst): boolean {
  // Not ported (Lua 176-178): talksoundoverride.
  // Lua 179-182
  const sound = talkSounds.get(entity.prefab);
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

function CancelTalk_Override(inst: WilsonInstance): void {
  // Lua 193-197
  if (inst.statemem.talktask) {
    inst.statemem.talktask();
    inst.statemem.talktask = undefined;
    StopTalkSound(inst.context.entity);
  }
}

/** True: the state's own talk voice stands for the stategraph's `ontalk`. */
function OnTalk_Override(inst: WilsonInstance): boolean {
  // Lua 201
  CancelTalk_Override(inst);
  // Lua 202-204
  if (DoTalkSound(inst.context.entity)) {
    inst.statemem.talktask = inst.schedule(1.5 + Math.random() * 0.5, () => CancelTalk_Override(inst));
  }
  // Lua 205
  return true;
}

function OnDoneTalking_Override(inst: WilsonInstance): boolean {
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
  for (const v of entity.TheSim.FindEntities(entity.position, radius * WORLD_SCALE)) {
    if (v !== entity) {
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
) {
  const light = entity.SpawnPrefab?.('staff_castinglight', entity.position.clone());
  light?.SetUp?.(colour, duration, delay);
  return light;
}

/** The slip states' statemem.speed, which each enters with; Lua errors on a missing one as this does. */
function slipSpeed(inst: WilsonInstance): number {
  const speed = inst.statemem.speed;
  if (speed === undefined) {
    throw new Error(`${inst.stateName} has no statemem.speed`);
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

/** The hop's collision mask: ground only, as hop_pre's timeout and hop_loop set it. */
function SetHopCollisionMask(inst: WilsonInstance): void {
  inst.statemem.collisionmask = true;
  inst.context.entity.physics.SetCollisionMask(COLLISION.GROUND);
}

/**
 * The saved mask back: Physics:SetCollisionMask(inst.sg.statemem.collisionmask). The player's mask before a hop is
 * MakeCharacterPhysics's, which ToggleOnPhysics restores.
 */
function RestoreHopCollisionMask(inst: WilsonInstance): void {
  if (inst.statemem.collisionmask) {
    ToggleOnPhysics(inst);
  }
}

/** SGwilson.lua ToggleOffPhysics: the state collides with the ground only. */
function ToggleOffPhysics(inst: WilsonInstance): void {
  inst.statemem.isphysicstoggle = true;
  inst.context.entity.physics.SetCollisionMask(COLLISION.GROUND);
}

/** SGwilson.lua ToggleOnPhysics. */
function ToggleOnPhysics(inst: WilsonInstance): void {
  inst.statemem.isphysicstoggle = undefined;
  inst.context.entity.physics.SetCollisionMask(
    COLLISION.WORLD,
    COLLISION.OBSTACLES,
    COLLISION.SMALLOBSTACLES,
    COLLISION.CHARACTERS,
    COLLISION.GIANTS,
  );
}

/** SGwilson.lua idle onenter (ClearBufferedAction), then the movement the browser requested during the action. */
function onEnterIdle(inst: WilsonInstance, pushanim: boolean): void {
  const graph = inst.context;
  graph.releaseAction();
  // Lua's idle state stays while a pushed post-animation is still playing.
  if (!pushanim && graph.requestedMovement !== 'idle') {
    inst.goToState(graph.requestedMovement);
    return;
  }
  // Lua 4126-4141. Not ported: mime.
  if (inst.mem.queuetalk_timeout !== undefined) {
    const remaining_talk_time = inst.mem.queuetalk_timeout - inst.elapsedTime;
    inst.mem.queuetalk_timeout = undefined;
    if (
      !(pushanim || graph.entity.hasTag('ignoretalking')) &&
      remaining_talk_time > 1 &&
      !graph.entity.hasTag('mime')
    ) {
      inst.goToState('talk');
      return;
    }
  }
  // The heavy-lifting idle has no funny idles.
  const idle = IsHeavyLifting(graph.entity)
    ? { ...heavyClip('heavy_idle'), loop: true }
    : { ...clip('idle', 'idle_loop'), loop: true };
  if (pushanim) {
    graph.pushClips([idle]);
  } else {
    graph.playClips([idle]);
  }
}

/** SGwilson.lua GetUnequipState: item_hat off a non-hand slot, item_in otherwise (the wereplayer, slip and tool_slip branches are not ported). */
function GetUnequipState(data: EventData<'unequip'>): 'item_hat' | 'item_in' {
  return data.eslot === 'HANDS' ? 'item_in' : 'item_hat';
}
const fishingClip = (name: string): WilsonAnimationClip => clip('fishing', name);
const heavyClip = (name: string): WilsonAnimationClip => clip('heavylifting', name);

/** inst.components.inventory:IsHeavyLifting() */
function IsHeavyLifting(entity: WilsonStateInst): boolean {
  return entity.components.inventory?.IsHeavyLifting() === true;
}

/** SGwilson.lua ForceStopHeavyLifting: the heavy body item is unequipped and dropped in a random direction. */
function ForceStopHeavyLifting(entity: WilsonStateInst): void {
  const inventory = entity.components.inventory;
  if (inventory?.IsHeavyLifting()) {
    const item = inventory.GetEquippedItem('body');
    if (item) {
      // DropItem(Unequip(EQUIPSLOTS.BODY), true, true)
      inventory.DropItem(item, undefined, true);
    }
  }
}

/**
 * Implemented SGwilson.lua states, kept as explicit State tables in source order.
 * Component/animation APIs are provided by WilsonStateGraph's browser adapter.
 * Mounted, character-specific, prediction, held-action repetition and pocket-rummage
 * branches require components not yet ported here; see docs/dst-stategraphs.md.
 */
const states: WilsonState[] = [
  State({
    // SGwilson.lua shave: the beard component (or shaveable) vets the target before the sound and clips start.
    name: 'shave',
    tags: ['doing', 'busy', 'shaving', 'nodangle'],
    onenter: inst => {
      inst.context.entity.locomotor?.stop();
      const action = inst.context.getBufferedAction();
      const doer = action?.doer,
        implement = action?.invobject,
        shavee = action?.target?.components;
      const verdict =
        implement?.components.shaver && doer
          ? (shavee?.beard?.ShouldTryToShave(undefined) ?? shavee?.shaveable?.CanShave(doer, implement))
          : undefined;
      if (!verdict?.ok) {
        inst.context.failBufferedAction(verdict?.reason);
        inst.goToState('idle');
        return;
      }
      inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/shave_LP', 'shave');
      inst.context.playClips([clip('build_pre'), { ...clip('build_loop'), loop: true }]);
      inst.statemem.action = action;
      inst.setTimeout(1);
    },
    timeline: [TimeEvent(4 * FRAMES, inst => inst.removeStateTag('busy'))],
    ontimeout: inst => {
      inst.context.performBufferedAction();
      inst.context.playClips([clip('build_pst')]);
      inst.goToState('idle', true);
    },
    onexit: inst => {
      inst.context.entity.SoundEmitter.KillSound('shave');
      if (inst.context.getBufferedAction() === inst.statemem.action) {
        inst.context.clearBufferedAction();
      }
    },
  }),
  State({
    // SGwilson.lua tent: the bed vets the sleeper, then the player hides inside and is woken by movement.
    name: 'tent',
    tags: ['tent', 'busy', 'silentmorph'],
    onenter: inst => {
      const { entity } = inst.context;
      entity.locomotor?.stop();
      const target = inst.context.getBufferedAction()?.target;
      if (!target) {
        inst.context.clearBufferedAction();
        inst.goToState('idle');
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
              (entity.components.hunger?.current ?? 0) < CALORIES_MED
              ? 'ANNOUNCE_NOHUNGERSLEEP'
              : undefined;
      if (failreason) {
        inst.context.clearBufferedAction();
        inst.goToState('idle');
        const script = GetString(entity, failreason);
        if (script !== undefined) {
          entity.components.talker?.Say(script);
        }
        return;
      }
      inst.context.playClips([clip('pickup')]);
      inst.setTimeout(6 * FRAMES);
      SetSleeperSleepState(entity);
    },
    ontimeout: inst => {
      const tent = inst.context.getBufferedAction()?.target;
      if (
        !tent ||
        !tent.components.sleepingbag ||
        !tent.hasTag('tent') ||
        tent.hasTag('hassleeper') ||
        tent.hasTag('siestahut') !== (clockstate.value.phase === 'day') ||
        tent.components.burnable?.IsBurning()
      ) {
        // Edge cases, don't bother with fail dialogue.
        inst.context.clearBufferedAction();
        inst.context.playClips([clip('pickup_pst')]);
        inst.goToState('idle', true);
        return;
      }
      inst.context.performBufferedAction();
      inst.context.releaseAction();
      inst.context.entity.Hide();
      inst.addStateTag('sleeping');
      inst.removeStateTag('busy');
      inst.context.entity.controllerEnabled = true;
    },
    events: [
      // Movement while asleep wakes the sleeper first (Lua: the locomote handler's bedroll/tent branch).
      EventHandler('locomote', inst => {
        if (inst.hasStateTag('sleeping')) {
          inst.context.entity.components.sleepingbaguser?.bed?.DoWakeUp();
        }
      }),
    ],
    onexit: inst => {
      const { entity } = inst.context,
        sleepingbag = entity.components.sleepingbaguser?.bed;
      entity.Show();
      if (sleepingbag) {
        // Interrupted while "sleeping".
        sleepingbag.DoWakeUp(true);
        SetSleeperAwakeState(entity);
      } else if (!inst.statemem.iswaking) {
        // Interrupted before "sleeping", or woken through the wakeup state.
        SetSleeperAwakeState(entity);
      }
    },
  }),
  State({
    // SGwilson.lua bedroll: the player lies down on the bedroll it uses and sleeps on it until movement, the day, fire
    // or its bag wakes it. Caves, IsNearDanger and OnSleepIn's _sleepinghandsitem arm swap are not ported.
    name: 'bedroll',
    tags: ['bedroll', 'busy', 'nomorph'],
    onenter: inst => {
      const { entity } = inst.context;
      entity.locomotor?.stop();
      let failreason: string | undefined =
        clockstate.value.phase === 'day'
          ? 'ANNOUNCE_NODAYSLEEP'
          : // You can still sleep if your hunger will bottom out, but not absolutely.
            (entity.components.hunger?.current ?? 0) < CALORIES_MED
            ? 'ANNOUNCE_NOHUNGERSLEEP'
            : undefined;
      if (failreason === undefined && entity.components.sleepingbaguser) {
        failreason = entity.components.sleepingbaguser.ShouldSleep()[1];
      }
      if (failreason !== undefined) {
        inst.context.clearBufferedAction();
        inst.goToState('idle');
        const script = GetString(entity, failreason);
        if (script !== undefined) {
          entity.components.talker?.Say(script);
        }
        return;
      }
      inst.context.playClips([clip('action_uniqueitem_pre'), clip('bedroll')]);
      SetSleeperSleepState(entity);
    },
    timeline: [
      TimeEvent(20 * FRAMES, inst => inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/use_bedroll')),
    ],
    events: [
      EventHandler('firedamage', inst => {
        if (inst.hasStateTag('sleeping')) {
          inst.statemem.iswaking = true;
          inst.goToState('wakeup');
        }
      }),
      EventHandler('animqueueover', inst => {
        if (!inst.context.animationDone) {
          return;
        }
        const { entity } = inst.context;
        if (
          clockstate.value.phase === 'day' ||
          entity.components.health?.takingfiredamage ||
          entity.components.burnable?.IsBurning()
        ) {
          inst.context.clearBufferedAction();
          inst.statemem.iswaking = true;
          inst.goToState('wakeup');
        } else if (inst.context.getBufferedAction()) {
          inst.context.performBufferedAction();
          entity.controllerEnabled = true;
          inst.addStateTag('sleeping');
          inst.addStateTag('silentmorph');
          inst.removeStateTag('nomorph');
          inst.removeStateTag('busy');
          inst.context.playClips([{ ...clip('bedroll_sleep_loop'), loop: true }]);
        } else {
          inst.statemem.iswaking = true;
          inst.goToState('wakeup');
        }
      }),
      // Movement while asleep wakes the sleeper first (Lua: the locomote handler's bedroll/tent branch).
      EventHandler('locomote', inst => {
        if (inst.hasStateTag('sleeping')) {
          inst.context.entity.components.sleepingbaguser?.bed?.DoWakeUp();
        }
      }),
    ],
    onexit: inst => {
      const { entity } = inst.context,
        sleepingbag = entity.components.sleepingbaguser?.bed;
      if (sleepingbag) {
        // Interrupted while "sleeping".
        sleepingbag.DoWakeUp(true);
        SetSleeperAwakeState(entity);
      } else if (!inst.statemem.iswaking) {
        // Interrupted before "sleeping".
        SetSleeperAwakeState(entity);
      }
    },
  }),
  State({
    name: 'wakeup',
    tags: ['busy', 'waking', 'nomorph', 'nodangle'],
    onenter: inst => {
      inst.context.entity.controllerEnabled = false;
      // A bedroll sleeper gets up from the roll; any other sleeper plays wakeup unless it already is.
      const current = inst.context.currentAnimation;
      if (current === 'bedroll' || current === 'bedroll_sleep_loop') {
        inst.context.playClips([clip('bedroll_wakeup')]);
      } else if (current !== 'bedroll_wakeup' && current !== 'wakeup') {
        inst.context.playClips([clip('wakeup')]);
      }
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
    onexit: inst => SetSleeperAwakeState(inst.context.entity),
  }),
  State({
    // SGwilson.lua quicktele, unmounted (the rider's player_atk clips are not ported). inst:Hide() also hides the
    // DynamicShadow.
    name: 'quicktele',
    tags: ['doing', 'busy', 'canrotate'],
    onenter: inst => {
      const { entity } = inst.context;
      entity.locomotor?.stop();
      inst.context.playClips([clip('atk_pre'), clip('atk')]);
      entity.SoundEmitter.PlaySound('dontstarve/wilson/attack_weapon');
      // called by blinkstaff component
      inst.statemem.onstartblinking = () => {
        inst.addStateTag('noattack');
        entity.components.health?.SetInvincible(true);
        entity.Hide();
      };
      inst.statemem.onstopblinking = () => {
        inst.removeStateTag('noattack');
        if (inst.statemem.endbusy) {
          inst.removeStateTag('busy');
        }
        entity.components.health?.SetInvincible(false);
        entity.Show();
      };
    },
    timeline: [
      TimeEvent(8 * FRAMES, inst => {
        inst.context.performBufferedAction();
      }),
      TimeEvent(18 * FRAMES, inst => {
        if (inst.hasStateTag('noattack')) {
          inst.statemem.endbusy = true;
        } else {
          inst.removeStateTag('busy');
        }
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      if (inst.hasStateTag('noattack')) {
        // interrupted
        inst.context.entity.components.health?.SetInvincible(false);
        inst.context.entity.Show();
      }
    },
  }),
  State({
    // SGwilson.lua jumpin_pre. The heavy-lifting clip is not ported: nothing heavy can be carried.
    name: 'jumpin_pre',
    tags: ['doing', 'busy', 'canrotate'],
    onenter: inst => {
      inst.context.entity.locomotor?.stop();
      inst.context.playClips([clip('jump_pre')]);
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          if (inst.context.getBufferedAction()) {
            inst.context.performBufferedAction();
          } else {
            inst.goToState('idle');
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
      const { entity } = inst.context;
      ToggleOffPhysics(inst);
      entity.locomotor?.stop();
      inst.statemem.target = data.teleporter;
      let pos: ReadonlyVector3 | undefined;
      if (data.teleporter?.components.teleporter) {
        data.teleporter.components.teleporter.RegisterTeleportee(entity);
        pos = data.teleporter.position;
      }
      inst.context.playClips([clip('jump')]);
      if (pos) {
        entity.ForceFacePoint(pos);
        // GetDistanceSqToPoint, in DST units.
        const distsq = entity.position.distanceToSquared(pos) / (WORLD_SCALE * WORLD_SCALE);
        if (distsq <= 0.25 * 0.25) {
          inst.statemem.speed = 0;
        } else if (distsq >= MAX_JUMPIN_DIST * MAX_JUMPIN_DIST) {
          inst.statemem.speed = MAX_JUMPIN_SPEED;
        } else {
          inst.statemem.speed = (MAX_JUMPIN_SPEED * Math.sqrt(distsq)) / MAX_JUMPIN_DIST;
        }
      } else {
        inst.statemem.speed = 0;
      }
      entity.motorSpeed = inst.statemem.speed * 0.5;
      // this can be overriden in the teleporter component
      inst.statemem.teleportarrivestate = 'jumpout';
    },
    timeline: [
      TimeEvent(0.5 * FRAMES, inst => (inst.context.entity.motorSpeed = (inst.statemem.speed ?? 0) * 0.75)),
      TimeEvent(1 * FRAMES, inst => {
        inst.context.entity.motorSpeed = inst.statemem.speed ?? 0;
        inst.context.entity.SoundEmitter.PlaySound('wanda1/wanda/jump_whoosh');
      }),
      TimeEvent(15 * FRAMES, inst => {
        // Physics:Stop
        inst.context.entity.motorSpeed = undefined;
        // this is just hacked in here to make the sound play BEFORE the player hits the wormhole
        const target = inst.statemem.target;
        if (target !== undefined) {
          if (target.isValid()) {
            target.PushEvent('starttravelsound', inst.context.entity);
          } else {
            inst.statemem.target = undefined;
          }
        }
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (!inst.context.animationDone) {
          return;
        }
        const { entity } = inst.context;
        const teleporter = inst.statemem.target?.isValid() ? inst.statemem.target.components.teleporter : undefined;
        // Unregister first before actually teleporting
        teleporter?.UnregisterTeleportee(entity);
        if (teleporter?.Activate(entity)) {
          inst.statemem.isteleporting = true;
          entity.components.health?.SetInvincible(true);
          entity.controllerEnabled = false;
          // inst:Hide() also hides the DynamicShadow.
          entity.Hide();
          return;
        }
        inst.goToState('jumpout');
      }),
    ],
    onexit: inst => {
      const { entity } = inst.context;
      if (inst.statemem.isphysicstoggle) {
        ToggleOnPhysics(inst);
      }
      entity.motorSpeed = undefined;
      if (inst.statemem.isteleporting) {
        entity.components.health?.SetInvincible(false);
        entity.controllerEnabled = true;
        entity.Show();
      } else if (inst.statemem.target?.isValid()) {
        inst.statemem.target.components.teleporter?.UnregisterTeleportee(entity);
      }
    },
  }),
  State({
    // SGwilson.lua jumpout, without the heavy-lifting branches.
    name: 'jumpout',
    tags: ['doing', 'busy', 'canrotate', 'nopredict', 'nomorph'],
    onenter: inst => {
      ToggleOffPhysics(inst);
      inst.context.entity.locomotor?.stop();
      inst.context.playClips([clip('jumpout')]);
      inst.context.entity.motorSpeed = 4;
    },
    timeline: [
      TimeEvent(10 * FRAMES, inst => (inst.context.entity.motorSpeed = 3)),
      TimeEvent(15 * FRAMES, inst => (inst.context.entity.motorSpeed = 2)),
      TimeEvent(15.2 * FRAMES, inst => {
        if (inst.statemem.isphysicstoggle) {
          ToggleOnPhysics(inst);
        }
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/movement/bodyfall_dirt');
      }),
      TimeEvent(17 * FRAMES, inst => (inst.context.entity.motorSpeed = 1)),
      TimeEvent(18 * FRAMES, inst => (inst.context.entity.motorSpeed = undefined)),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      if (inst.statemem.isphysicstoggle) {
        ToggleOnPhysics(inst);
      }
      // The idle state's locomotor:Stop() stops a motor the interrupted state left running.
      inst.context.entity.motorSpeed = undefined;
    },
  }),
  State({
    // commonstates.lua AddHopStates hop_pre with wait_for_pre. pre_onenter's floating branch belongs to the
    // unported floating states, and the heavy-lifting clips to heavy items.
    name: 'hop_pre',
    tags: ['doing', 'nointerrupt', 'busy', 'boathopping', 'jumping', 'autopredict', 'nomorph', 'nosleep'],
    onenter: inst => {
      const { entity } = inst.context;
      const embark = entity.components.embarker!.GetEmbarkPosition();
      entity.ForceFacePoint({ x: embark.x, y: 0, z: embark.z });
      inst.context.playClips([clip('boat_jump_pre')]);
      inst.setTimeout(START_EMBARKING_PRE_FRAME);
    },
    timeline: [
      TimeEvent(0, inst => {
        const { entity } = inst.context;
        // locomotor:RunSpeed() * GetSpeedMultiplier() is GetRunSpeed().
        entity.components.embarker!.embark_speed = Math.min(
          Math.max(entity.runSpeed + WILSON_EMBARK_SPEED_BOOST, WILSON_EMBARK_SPEED_MIN),
          WILSON_EMBARK_SPEED_MAX,
        );
      }),
    ],
    ontimeout: inst => {
      SetHopCollisionMask(inst);
      inst.context.entity.components.embarker!.StartMoving();
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.statemem.not_interrupted = true;
          inst.goToState('hop_loop');
        }
      }),
    ],
    onexit: inst => {
      if (!inst.statemem.not_interrupted) {
        RestoreHopCollisionMask(inst);
        inst.context.entity.components.embarker!.Cancel();
      }
    },
  }),
  State({
    // commonstates.lua AddHopStates hop_loop; SGwilson.lua's loop_onenter only swaps prediction tags.
    name: 'hop_loop',
    tags: ['doing', 'nointerrupt', 'busy', 'boathopping', 'jumping', 'autopredict', 'nomorph', 'nosleep'],
    onenter: inst => {
      const { entity } = inst.context;
      inst.context.playClips([{ ...clip('boat_jump_loop'), loop: true }]);
      // statemem.collisionmask: the mask hop_pre saved, or the current one; both are the character's.
      SetHopCollisionMask(inst);
      entity.components.embarker!.StartMoving();
      entity.addTag('ignorewalkableplatforms');
    },
    timeline: [TimeEvent(0, inst => inst.context.entity.SoundEmitter.PlaySound(BOAT_JUMP_SOUND))],
    events: [
      EventHandler('done_embark_movement', inst => {
        // landed_in_water picks landed_in_falling_state only with a drownable, which is not ported.
        inst.statemem.not_interrupted = true;
        inst.goToState('hop_pst');
      }),
    ],
    onexit: inst => {
      const { entity } = inst.context;
      RestoreHopCollisionMask(inst);
      entity.removeTag('ignorewalkableplatforms');
      if (!inst.statemem.not_interrupted) {
        entity.components.embarker!.Cancel();
      }
      // locomotor.isrunning pushes locomote: the requested movement resumes from idle.
    },
  }),
  State({
    // commonstates.lua AddHopStates hop_pst with wait_for_pre: the clip plays out, then hop_pst_complete.
    name: 'hop_pst',
    tags: ['doing', 'nointerrupt', 'boathopping', 'jumping', 'autopredict', 'nomorph', 'nosleep'],
    onenter: inst => {
      inst.context.playClips([clip('boat_jump_pst')]);
      inst.context.entity.components.embarker!.Embark();
      inst.statemem.nextstate = 'hop_pst_complete';
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState(inst.statemem.nextstate ?? 'hop_pst_complete');
        }
      }),
    ],
    onexit: inst => {
      // Delay since inst:GetCurrentPlatform() may not be updated yet
      const { entity } = inst.context;
      entity.DoTaskInTime(0, () => {
        if (entity.GetCurrentPlatform?.() !== undefined) {
          entity.SoundEmitter.PlaySound(BOAT_JUMP_ON_SOUND);
        }
      });
    },
  }),
  State({
    // commonstates.lua AddHopStates hop_pst_complete: idle, which resumes the requested movement.
    name: 'hop_pst_complete',
    tags: ['autopredict', 'nomorph', 'nosleep'],
    onenter: inst => inst.goToState('idle'),
  }),
  State({
    // SGwilson.lua forcetele. ClearStatusAilments and the rider's ActualDismount are not ported: no status ailment or
    // mount is. inst:Hide() also hides the DynamicShadow.
    name: 'forcetele',
    tags: ['busy', 'nopredict', 'nomorph'],
    onenter: inst => {
      const { entity } = inst.context;
      entity.locomotor?.stop();
      entity.components.health?.SetInvincible(true);
      entity.Hide();
      entity.ScreenFade?.(false, 2);
      entity.controllerEnabled = false;
    },
    onexit: inst => {
      const { entity } = inst.context;
      entity.components.health?.SetInvincible(false);
      entity.Show();
      if (inst.statemem.teleport_task !== undefined) {
        // Still have a running teleport_task. Interrupt!
        inst.statemem.teleport_task.Cancel();
        inst.statemem.teleport_task = undefined;
        entity.ScreenFade?.(true, 0.5);
      }
      entity.controllerEnabled = true;
    },
  }),
  State({
    name: 'toolbroke',
    tags: ['busy', 'pausepredict'],
    onenter: (inst, tool) => {
      inst.context.entity.locomotor?.stop();
      inst.context.playClips([clip('hit')]);
      inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/use_break');
      inst.context.entity.AnimState.Hide('ARM_carry');
      inst.context.entity.AnimState.Show('ARM_normal');
      if (!tool?.nobrokentoolfx) {
        const { entity } = inst.context;
        entity.SpawnPrefab?.('brokentool', entity.position.clone());
      }
      inst.statemem.toolname = tool?.prefab;
      inst.setTimeout(10 * FRAMES);
    },
    ontimeout: inst => inst.goToState('idle', true),
    onexit: inst => {
      const toolname = inst.statemem.toolname;
      if (toolname !== undefined) {
        EquipSameTool(inst.context.entity, toolname);
      }
    },
  }),
  State({
    name: 'give',
    tags: ['giving'],
    onenter: inst => {
      inst.context.entity.locomotor?.stop();
      inst.context.playClips([clip('give'), clip('give_pst')]);
    },
    timeline: [TimeEvent(13 * FRAMES, inst => inst.context.performBufferedAction())],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
  }),
  State({
    name: 'catchonfire',
    tags: ['igniting'],
    onenter: inst => {
      inst.context.entity.locomotor?.stop();
      inst.context.playClips([clip('light_fire'), clip('light_fire_pst')]);
    },
    timeline: [TimeEvent(13 * FRAMES, inst => inst.context.performBufferedAction())],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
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
      ForceStopHeavyLifting(inst.context.entity);
      inst.context.entity.locomotor?.stop();
      inst.context.clearBufferedAction();
      // Lua 24038-24039
      if (inst.context.entity.components.slipperyfeet) {
        inst.context.entity.components.slipperyfeet.SetCurrent(0);
      }
      inst.context.playClips([clip('slip_pre'), clip('slip_loop')]);
      inst.context.entity.SoundEmitter.PlaySound('dontstarve/movement/iceslab_slipping');
      inst.statemem.speed = speed ?? inst.context.entity.runSpeed;
      inst.context.entity.motorSpeed = inst.statemem.speed * 0.6;
    },
    timeline: [
      TimeEvent(6 * FRAMES, inst => (inst.context.entity.motorSpeed = slipSpeed(inst) * 0.3)),
      TimeEvent(10 * FRAMES, inst =>
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/movement/iceslab_slipping'),
      ),
      TimeEvent(12 * FRAMES, inst => (inst.context.entity.motorSpeed = slipSpeed(inst) * 0.25)),
      TimeEvent(18 * FRAMES, inst => {
        inst.context.entity.motorSpeed = slipSpeed(inst) * 0.2;
        inst.statemem.checkfall = true;
      }),
      TimeEvent(20 * FRAMES, inst =>
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/movement/iceslab_slipping', undefined, 0.5),
      ),
    ],
    events: [
      EventHandler('locomote', inst => {
        if (inst.context.entity.wantsToMoveForward && inst.statemem.checkfall) {
          inst.statemem.slipping = true;
          inst.goToState('slip_fall', slipSpeed(inst) * 0.25);
        }
      }),
      EventHandler('animqueueover', inst => {
        if (!inst.context.animationDone) {
          return;
        }
        inst.statemem.slipping = true;
        inst.goToState('slip_pst', inst.statemem.speed);
      }),
    ],
    onexit: inst => {
      if (inst.statemem.slipping) {
        return;
      }
      inst.context.entity.motorSpeed = undefined;
      inst.context.entity.locomotor?.stop();
    },
  }),
  State({
    name: 'slip_pst',
    tags: ['busy', 'nopredict', 'nomorph', 'jumping'],
    onenter: (inst, speed) => {
      inst.context.playClips([clip('slip_pst')]);
      inst.statemem.speed = speed ?? inst.context.entity.runSpeed;
      inst.context.entity.motorSpeed = inst.statemem.speed * 0.15;
    },
    timeline: [TimeEvent(2 * FRAMES, inst => (inst.context.entity.motorSpeed = slipSpeed(inst) * 0.1))],
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      inst.context.entity.motorSpeed = undefined;
      inst.context.entity.locomotor?.stop();
    },
  }),
  State({
    name: 'slip_fall',
    tags: ['busy', 'nopredict', 'nomorph', 'jumping'],
    onenter: (inst, speed) => {
      ForceStopHeavyLifting(inst.context.entity);
      inst.context.entity.locomotor?.stop();
      inst.context.clearBufferedAction();
      // Lua 24159-24160
      if (inst.context.entity.components.slipperyfeet) {
        inst.context.entity.components.slipperyfeet.SetCurrent(0);
      }
      inst.context.playClips([clip('slip_fall_pre')]);
      inst.context.entity.SoundEmitter.PlaySound('dontstarve/movement/slip_fall_whoop');
      if (typeof speed === 'number') {
        inst.statemem.speed = speed;
        inst.context.entity.motorSpeed = speed * 0.8;
      }
    },
    timeline: [
      TimeEvent(10 * FRAMES, inst => inst.context.entity.SoundEmitter.PlaySound('dontstarve/movement/slip_fall_thud')),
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
        TimeEvent<WilsonStateGraph, WilsonStateName, WilsonStateSpec>(frame * FRAMES, inst => {
          if (frame === 11) {
            DoHurtSound(inst.context.entity);
          }
          if (typeof inst.statemem.speed === 'number') {
            inst.context.entity.motorSpeed = inst.statemem.speed * factor;
          }
        }),
      ),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('slip_fall_loop');
        }
      }),
    ],
    onexit: inst => {
      if (typeof inst.statemem.speed !== 'number') {
        return;
      }
      inst.context.entity.motorSpeed = undefined;
      inst.context.entity.locomotor?.stop();
    },
  }),
  State({
    name: 'slip_fall_loop',
    tags: ['busy', 'nomorph', 'overridelocomote'],
    onenter: inst => {
      ForceStopHeavyLifting(inst.context.entity);
      inst.context.entity.locomotor?.stop();
      inst.context.clearBufferedAction();
      // Lua 24236-24237
      if (inst.context.entity.components.slipperyfeet) {
        inst.context.entity.components.slipperyfeet.SetCurrent(0);
      }
      inst.context.playClips([clip('slip_fall_idle')]);
    },
    events: [
      EventHandler('locomote', inst => {
        if (inst.context.entity.wantsToMoveForward) {
          inst.goToState('slip_fall_pst');
        }
      }),
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('slip_fall_pst');
        }
      }),
    ],
  }),
  State({
    name: 'slip_fall_pst',
    tags: ['busy', 'nomorph'],
    onenter: inst => inst.context.playClips([clip('slip_fall_pst')]),
    timeline: [TimeEvent(12 * FRAMES, inst => inst.goToState('idle', true))],
  }),
  State({
    name: 'talk',
    tags: ['idle', 'talking'],
    onenter: (inst, noanim) => {
      if (noanim !== true) {
        // The channel-casting dial clips belong to unported channelcasters.
        inst.context.playClips([
          IsHeavyLifting(inst.context.entity)
            ? { ...heavyClip('heavy_dial_loop'), loop: true }
            : { ...clip('dial_loop'), loop: true },
        ]);
      }
      DoTalkSound(inst.context.entity);
      inst.setTimeout(1.5 + Math.random() * 0.5);
    },
    ontimeout: inst => inst.goToState('idle'),
    events: [EventHandler('donetalking', inst => inst.goToState('idle'))],
    onexit: inst => StopTalkSound(inst.context.entity),
  }),
  State({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: (inst, pushanim) => onEnterIdle(inst, pushanim === true),
  }),
  State({
    name: 'mine_start',
    tags: ['premine', 'working'],
    onenter: inst => inst.context.playClips([clip('pickaxe_pre')]),
    events: [
      EventHandler('unequip', inst => inst.goToState('idle')),
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('mine');
        }
      }),
    ],
  }),
  State({
    name: 'mine',
    tags: ['premine', 'mining', 'working'],
    onenter: inst => inst.context.playClips([clip('pickaxe_loop')]),
    timeline: [
      TimeEvent(7 * FRAMES, inst => {
        // commonstates.lua PlayMiningFX: its ice and moon glass sounds are not in the sound catalog, and mining_fx is not ported.
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/use_pick_rock');
        inst.context.performBufferedAction();
      }),
      TimeEvent(9 * FRAMES, inst => inst.removeStateTag('premine')),
      // Source frame 14: held-action repetition needs playercontroller/workable.
    ],
    events: [
      EventHandler('unequip', inst => inst.goToState('idle')),
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.context.playClips([clip('pickaxe_pst')]);
          inst.goToState('idle', true);
        }
      }),
    ],
  }),
  State({
    name: 'chop_start',
    tags: ['prechop', 'working'],
    onenter: inst => inst.context.playClips([clip('chop_pre')]),
    events: [
      EventHandler('unequip', inst => inst.goToState('idle')),
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('chop');
        }
      }),
    ],
  }),
  State({
    name: 'chop',
    tags: ['prechop', 'chopping', 'working'],
    onenter: inst => inst.context.playClips([clip('chop_loop')]),
    timeline: [
      TimeEvent(2 * FRAMES, inst => inst.context.performBufferedAction()),
      TimeEvent(9 * FRAMES, inst => inst.removeStateTag('prechop')),
      // Source frame 14: held-action repetition needs playercontroller/workable.
      TimeEvent(16 * FRAMES, inst => inst.removeStateTag('chopping')),
    ],
    events: [
      EventHandler('unequip', inst => inst.goToState('idle')),
      // There is no chop_pst animation.
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
  }),
  State({
    name: 'hammer_start',
    tags: ['prehammer', 'working'],
    onenter: inst => inst.context.playClips([clip('pickaxe_pre')]),
    events: [
      EventHandler('unequip', inst => inst.goToState('idle')),
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('hammer');
        }
      }),
    ],
  }),
  State({
    name: 'hammer',
    tags: ['prehammer', 'hammering', 'working'],
    onenter: inst => inst.context.playClips([clip('pickaxe_loop')]),
    timeline: [
      TimeEvent(7 * FRAMES, inst => {
        // The hammer's hit_skin_sound is not ported.
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/hit');
        inst.context.performBufferedAction();
      }),
      TimeEvent(9 * FRAMES, inst => inst.removeStateTag('prehammer')),
      // Source frame 14: held-action repetition needs playercontroller/workable.
    ],
    events: [
      EventHandler('unequip', inst => inst.goToState('idle')),
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.context.playClips([clip('pickaxe_pst')]);
          inst.goToState('idle', true);
        }
      }),
    ],
  }),
  State({
    name: 'terraform',
    tags: ['busy'],
    onenter: inst => inst.context.playClips([clip('shovel_pre'), clip('shovel_loop')]),
    timeline: [
      TimeEvent(25 * FRAMES, inst => {
        const revision = inst.stateRevision;
        inst.context.performBufferedAction();
        if (inst.stateRevision !== revision) {
          return;
        }
        inst.removeStateTag('busy');
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/dig');
      }),
    ],
    events: [
      EventHandler('unequip', inst => inst.goToState('idle')),
      EventHandler('animqueueover', inst => {
        if (inst.context.animationDone) {
          inst.context.playClips([clip('shovel_pst')]);
          inst.goToState('idle', true);
        }
      }),
    ],
  }),
  State({
    name: 'dig_start',
    tags: ['predig', 'working'],
    onenter: inst => inst.context.playClips([clip('shovel_pre')]),
    events: [
      EventHandler('unequip', inst => inst.goToState('idle')),
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('dig');
        }
      }),
    ],
  }),
  State({
    name: 'dig',
    tags: ['predig', 'digging', 'working'],
    onenter: inst => inst.context.playClips([clip('shovel_loop')]),
    timeline: [
      TimeEvent(15 * FRAMES, inst => {
        inst.removeStateTag('predig');
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/dig');
        inst.context.performBufferedAction();
      }),
      // Source frame 35: held-action repetition needs playercontroller/workable.
    ],
    events: [
      EventHandler('unequip', inst => inst.goToState('idle')),
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.context.playClips([clip('shovel_pst')]);
          inst.goToState('idle', true);
        }
      }),
    ],
  }),
  State({
    name: 'bugnet_start',
    tags: ['prenet', 'working', 'autopredict'],
    onenter: inst => inst.context.playClips([clip('bugnet_pre')]),
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('bugnet');
        }
      }),
    ],
  }),
  State({
    name: 'bugnet',
    tags: ['prenet', 'netting', 'working', 'autopredict'],
    onenter: inst => inst.context.playClips([clip('bugnet')]),
    timeline: [
      TimeEvent(10 * FRAMES, inst => {
        const revision = inst.stateRevision;
        inst.context.performBufferedAction();
        if (inst.stateRevision !== revision) {
          return;
        }
        inst.removeStateTag('prenet');
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/dig');
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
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
      inst.context.entity.locomotor?.stop();
      const food = inst.context.getBufferedAction()?.invobject;
      inst.statemem.doeatingsfx = food?.components.edible?.foodtype !== 'GEARS';
      inst.context.playClips([clip('eat_pre'), clip('eat')]);
    },
    timeline: [
      // DoEatSound(inst): the eating handle, unless one is already playing.
      TimeEvent(6 * FRAMES, inst => {
        if (inst.statemem.doeatingsfx && !inst.context.entity.SoundEmitter.PlayingSound('eating')) {
          inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/eat', 'eating');
        }
      }),
      TimeEvent(28 * FRAMES, inst => {
        inst.context.performBufferedAction();
      }),
      TimeEvent(30 * FRAMES, inst => {
        inst.removeStateTag('busy');
      }),
      TimeEvent(70 * FRAMES, inst => {
        if (inst.statemem.doeatingsfx) {
          inst.statemem.doeatingsfx = false;
          inst.context.entity.SoundEmitter.KillSound('eating');
        }
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      if (inst.statemem.doeatingsfx) {
        inst.context.entity.SoundEmitter.KillSound('eating');
      }
    },
  }),
  State({
    name: 'quickeat',
    tags: ['busy', 'keep_pocket_rummage'],
    // SGwilson.lua quickeat: the drink clips for fooddrink-tagged food.
    onenter: inst => {
      const food = inst.context.getBufferedAction()?.invobject;
      inst.statemem.doeatingsfx = food?.components.edible?.foodtype !== 'GEARS';
      inst.context.playClips(
        inst.context.isDrinking
          ? [clip('quick_drink_pre'), clip('quick_drink')]
          : [clip('quick_eat_pre'), clip('quick_eat')],
      );
    },
    timeline: [
      // DoEatSound(inst): the eating handle, unless one is already playing.
      TimeEvent(10 * FRAMES, inst => {
        if (inst.statemem.doeatingsfx && !inst.context.entity.SoundEmitter.PlayingSound('eating')) {
          inst.context.entity.SoundEmitter.PlaySound(
            inst.context.isDrinking ? 'dontstarve/wilson/sip' : 'dontstarve/wilson/eat',
            'eating',
          );
        }
      }),
      TimeEvent(12 * FRAMES, inst => {
        const revision = inst.stateRevision;
        inst.context.performBufferedAction();
        if (inst.stateRevision === revision) {
          inst.removeStateTag('busy');
        }
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      if (inst.statemem.doeatingsfx) {
        inst.context.entity.SoundEmitter.KillSound('eating');
      }
    },
  }),
  State({
    name: 'doshortaction',
    tags: ['doing', 'busy', 'keepchannelcasting', 'keep_pocket_rummage'],
    onenter: inst => {
      inst.context.entity.locomotor?.stop();
      inst.context.playClips([clip('pickup'), clip('pickup_pst')]);
      inst.statemem.action = inst.context.getBufferedAction();
      inst.setTimeout(10 * FRAMES);
    },
    timeline: [
      TimeEvent(6 * FRAMES, inst => {
        inst.removeStateTag('busy');
        inst.context.performBufferedAction();
      }),
    ],
    ontimeout: inst => inst.goToState('idle', true),
    onexit: inst => {
      if (inst.context.getBufferedAction() === inst.statemem.action) {
        inst.context.clearBufferedAction();
      }
    },
  }),
  State({
    // SGwilson.lua heavylifting_start: the lift's follow-through, from the equip of a heavy body item.
    name: 'heavylifting_start',
    tags: ['busy', 'pausepredict'],
    onenter: inst => {
      inst.context.entity.locomotor?.stop();
      inst.context.clearBufferedAction();
      inst.context.playClips([heavyClip('heavy_pickup_pst')]);
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
  }),
  State({
    // SGwilson.lua heavylifting_stop: the heavy body item came off; the stun lasts six frames.
    name: 'heavylifting_stop',
    tags: ['busy', 'pausepredict'],
    onenter: inst => {
      inst.context.entity.locomotor?.stop();
      inst.context.clearBufferedAction();
      inst.context.playClips([clip('pickup'), clip('pickup_pst')]);
      inst.setTimeout(6 * FRAMES);
    },
    ontimeout: inst => inst.goToState('idle', true),
  }),
  State({
    // SGwilson.lua heavylifting_item_hat: another slot's equip or unequip while carrying.
    name: 'heavylifting_item_hat',
    tags: ['busy', 'pausepredict'],
    onenter: inst => {
      inst.context.entity.locomotor?.stop();
      inst.context.clearBufferedAction();
      inst.context.playClips([heavyClip('heavy_item_hat'), heavyClip('heavy_item_hat_pst')]);
      inst.setTimeout(12 * FRAMES);
    },
    ontimeout: inst => inst.goToState('idle', true),
  }),
  State({
    // SGwilson.lua heavylifting_drop: DROP while carrying puts the heavy item down at frame 10.
    name: 'heavylifting_drop',
    tags: ['doing', 'busy'],
    onenter: inst => {
      inst.context.entity.locomotor?.stop();
      inst.context.playClips([heavyClip('heavy_item_hat'), heavyClip('heavy_item_hat_pst')]);
      inst.statemem.action = inst.context.getBufferedAction();
      inst.setTimeout(12 * FRAMES);
    },
    timeline: [
      TimeEvent(10 * FRAMES, inst => {
        inst.removeStateTag('busy');
        inst.context.performBufferedAction();
      }),
    ],
    // pickup_pst should still be playing
    ontimeout: inst => inst.goToState('idle', true),
    onexit: inst => {
      if (inst.context.getBufferedAction() === inst.statemem.action) {
        inst.context.clearBufferedAction();
      }
    },
  }),
  State({
    name: 'migrate',
    tags: ['doing', 'busy'],
    onenter: inst => {
      inst.statemem.heavy = IsHeavyLifting(inst.context.entity);
      inst.context.entity.locomotor?.stop();
      inst.context.playClips([inst.statemem.heavy ? heavyClip('heavy_item_hat') : clip('pickup')]);
      inst.statemem.action = inst.context.getBufferedAction();
    },
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.context.animationDone && !inst.context.performBufferedAction()) {
          inst.context.playClips([inst.statemem.heavy ? heavyClip('heavy_item_hat_pst') : clip('pickup_pst')]);
          inst.goToState('idle', true);
        }
      }),
    ],
    onexit: inst => {
      if (inst.context.getBufferedAction() === inst.statemem.action) {
        inst.context.clearBufferedAction();
      }
    },
  }),
  State({
    name: 'shell_enter',
    tags: ['hiding', 'notalking', 'shell', 'nomorph', 'busy', 'nopredict'],
    onenter: inst => {
      inst.context.entity.locomotor?.stop();
      inst.context.playClips([clip('hideshell')]);
      inst.setTimeout(23 * FRAMES);
    },
    timeline: [
      TimeEvent(6 * FRAMES, inst => inst.context.entity.SoundEmitter.PlaySound('dontstarve/movement/foley/hideshell')),
    ],
    events: [
      EventHandler('ontalk', OnTalk_Override),
      EventHandler('donetalking', OnDoneTalking_Override),
      // The default unequip handler is ignored while busy.
      EventHandler('unequip', (inst, data) => inst.goToState(GetUnequipState(data))),
    ],
    ontimeout: inst => {
      // Transfer talk task to shell_idle state
      const { talktask } = inst.statemem;
      inst.statemem.talktask = undefined;
      inst.goToState('shell_idle', talktask);
    },
    onexit: CancelTalk_Override,
  }),
  State({
    name: 'shell_idle',
    tags: ['hiding', 'notalking', 'shell', 'nomorph', 'idle'],
    onenter: (inst, talktask) => {
      inst.context.entity.locomotor?.stop();
      inst.context.pushClips([clip('hideshell_idle')]);
      // Transferred over from shell_enter so it doesn't cut off abruptly
      inst.statemem.talktask = talktask;
    },
    events: [
      EventHandler('ontalk', inst => {
        inst.context.pushClips([clip('hitshell'), clip('hideshell_idle')]);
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
      inst.context.entity.locomotor?.stop();
      inst.context.clearBufferedAction();
      inst.context.playClips([clip('hitshell')]);
      inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/hit');
      inst.setTimeout(3 * FRAMES);
    },
    events: [
      EventHandler('unequip', inst => {
        inst.statemem.unequipped = true;
      }),
    ],
    ontimeout: inst => inst.goToState(inst.statemem.unequipped ? 'idle' : 'shell_idle'),
  }),
  State({
    // SGwilson.lua hit: player_actions' 21-frame `hit` stuns for min(21, 6) frames.
    name: 'hit',
    tags: ['busy', 'pausepredict', 'keepchannelcasting'],
    onenter: (inst, frozen) => {
      ForceStopHeavyLifting(inst.context.entity);
      inst.context.entity.locomotor?.stop();
      inst.context.clearBufferedAction();
      inst.context.playClips([clip('hit')]);
      // Lua 12563-12568
      if (frozen !== 'noimpactsound') {
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/hit');
      }
      DoHurtSound(inst.context.entity);
      inst.setTimeout(6 * FRAMES);
    },
    ontimeout: inst => {
      inst.removeStateTag('keepchannelcasting');
      inst.goToState('idle', true);
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
  }),
  State({
    // SGwilson.lua portal_rez: the player appears black inside the portal, then tweens back to full colour.
    name: 'portal_rez',
    tags: ['busy', 'nopredict', 'silentmorph'],
    onenter: inst => {
      inst.context.entity.controllerEnabled = false;
      inst.context.playClips([{ ...clip('idle', 'idle_loop'), loop: true }]);
      inst.context.entity.AnimState.SetMultColour(0, 0, 0, 1);
      inst.context.entity.Hide();
      inst.statemem.tweenElapsed = undefined;
    },
    onupdate: (inst, dt) => {
      // components/colourtweener.lua StartTween({ 1, 1, 1, 1 }, 14 * FRAMES): a linear blend from black.
      if (inst.statemem.tweenElapsed === undefined) {
        return;
      }
      const elapsed = Math.min(inst.statemem.tweenElapsed + dt, PORTAL_REZ_TWEEN_TIME);
      inst.statemem.tweenElapsed = elapsed;
      const level = elapsed / PORTAL_REZ_TWEEN_TIME;
      inst.context.entity.AnimState.SetMultColour(level, level, level, 1);
      if (elapsed >= PORTAL_REZ_TWEEN_TIME) {
        inst.statemem.istweencomplete = true;
        inst.goToState('idle');
      }
    },
    timeline: [
      TimeEvent(12 * FRAMES, inst => {
        inst.context.entity.Show();
      }),
      TimeEvent(72 * FRAMES, inst => {
        inst.statemem.tweenElapsed = 0;
      }),
    ],
    onexit: inst => {
      // In case of interruptions
      inst.context.entity.Show();
      inst.context.entity.controllerEnabled = true;
      inst.context.entity.components.health?.SetInvincible(false);
      if (!inst.statemem.istweencomplete) {
        inst.context.entity.AnimState.SetMultColour(1, 1, 1, 1);
      }
    },
  }),
  State({
    // SGwilson.lua amulet_rebirth: the resurrecting amulet is consumed while its light and sounds play.
    name: 'amulet_rebirth',
    tags: ['busy', 'nopredict', 'silentmorph'],
    onenter: inst => {
      inst.context.entity.controllerEnabled = false;
      inst.context.playClips([clip('amulet_rebirth')]);
      inst.context.entity.AnimState.OverrideSymbol('FX', 'player_amulet_resurrect', 'FX');
      inst.context.entity.components.health?.SetInvincible(true);
      inst.context.entity.ShowHUD(false);
      inst.statemem.usedamulet = ConsumeEquippedAmulet(inst.context.entity);
    },
    timeline: [
      TimeEvent(0, inst => {
        SpawnCastingLight(inst.context.entity, [150 / 255, 46 / 255, 46 / 255], 1.7, 1);
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/common/rebirth_amulet_raise');
      }),
      TimeEvent(60 * FRAMES, inst => {
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/common/rebirth_amulet_poof');
      }),
      TimeEvent(80 * FRAMES, inst => {
        SleepNearby(inst.context.entity, 10, 20);
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      if (inst.statemem.usedamulet && !!!inst.context.entity.components.inventory?.GetEquippedItem('body')) {
        inst.context.entity.AnimState.ClearOverrideSymbol('swap_body');
      }
      inst.context.entity.ShowHUD(true);
      inst.context.entity.controllerEnabled = true;
      inst.context.entity.components.health?.SetInvincible(false);
      inst.context.entity.AnimState.ClearOverrideSymbol('FX');
    },
  }),
  State({
    // SGwilson.lua death, the unmounted Wilson branch (no vinesave, backup body, revivable corpse or hosted death).
    // animover hands the player to player_common's OnMakePlayerGhost (ghostenabled); the revivable corpse and playerdied branches are not ported.
    name: 'death',
    tags: ['busy', 'dead', 'pausepredict', 'nomorph'],
    onenter: inst => {
      ForceStopHeavyLifting(inst.context.entity);
      inst.context.entity.locomotor?.stop();
      inst.context.releaseAction();
      inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/death');
      inst.context.entity.SoundEmitter.PlaySound('dontstarve/characters/maxwell/death_voice');
      inst.context.entity.deathHost?.dropEverything();
      inst.context.playClips([clip('death')]);
      // playercontroller:Enable(false)
      inst.context.entity.controllerEnabled = false;
    },
    events: [
      EventHandler('animover', inst => {
        if (!inst.context.animationDone) {
          return;
        }
        // if we are not on valid ground then don't drop a skeleton
        inst.context.entity.PushEvent('makeplayerghost', {
          skeleton: inst.context.entity.deathHost?.isPassableAtPoint() ?? false,
        });
      }),
    ],
  }),
  State({
    name: 'item_in',
    tags: ['idle', 'nodangle', 'keepchannelcasting'],
    onenter: inst => inst.context.playClips([clip('item_in')]),
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
  }),
  State({
    name: 'item_hat',
    tags: ['idle', 'keepchannelcasting'],
    onenter: inst => {
      inst.context.entity.locomotor?.stop();
      inst.context.playClips([clip('item_hat')]);
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
  }),
  State({
    name: 'item_out',
    tags: ['idle', 'nodangle', 'keepchannelcasting'],
    onenter: inst => inst.context.playClips([clip('item_out')]),
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
  }),
  State({
    name: 'castspell',
    tags: ['doing', 'busy', 'canrotate'],
    onenter: inst => {
      inst.context.playClips([clip('staff_pre'), clip('staff')]);
      inst.context.entity.controllerEnabled = false;
      inst.context.entity.locomotor?.stop();
      inst.statemem.castsound =
        inst.context.getBufferedAction()?.invobject?.castsound ?? 'dontstarve/wilson/use_gemstaff';
      inst.statemem.stafflight = SpawnCastingLight(
        inst.context.entity,
        inst.context.getBufferedAction()?.invobject?.fxcolour ?? [1, 1, 1],
        1.9,
        0.33,
      );
    },
    timeline: [
      TimeEvent(13 * FRAMES, inst => {
        // onenter always sets castsound; the engine's PlaySound(nil) plays nothing.
        if (inst.statemem.castsound) {
          inst.context.entity.SoundEmitter.PlaySound(inst.statemem.castsound);
        }
      }),
      TimeEvent(53 * FRAMES, inst => {
        inst.statemem.stafflight = undefined; // Can't be cancelled anymore
        inst.context.performBufferedAction();
      }),
      TimeEvent(69 * FRAMES, inst => {
        inst.removeStateTag('busy');
        inst.context.entity.controllerEnabled = true;
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      inst.context.entity.controllerEnabled = true;
      inst.statemem.stafflight?.remove();
    },
  }),
  State({
    name: 'veryquickcastspell',
    tags: ['doing', 'busy', 'canrotate'],
    onenter: inst => {
      inst.context.playClips([clip('atk_pre'), clip('atk')]);
      inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/attack_weapon');
    },
    timeline: [
      TimeEvent(9 * FRAMES, inst => {
        const revision = inst.stateRevision;
        inst.context.performBufferedAction();
        if (inst.stateRevision === revision) {
          inst.removeStateTag('busy');
        }
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
  }),
  State({
    // SGwilson.lua attack: the unmounted toolpunch / weapon / light-nopunch / punch branches.
    name: 'attack',
    tags: ['attack', 'notalking', 'abouttoattack', 'autopredict'],
    onenter: inst => {
      const combat = inst.context.entity.components.combat;
      if (!combat || combat.InCooldown()) {
        inst.removeStateTag('abouttoattack');
        inst.context.clearBufferedAction();
        inst.goToState('idle', true);
        return;
      }
      const action = inst.context.getBufferedAction();
      const equip = action?.invobject;
      combat.StartAttack();
      inst.context.entity.locomotor?.stop();
      let cooldown = combat.min_attack_period;
      if (equip?.hasTag('toolpunch')) {
        inst.context.playClips([clip('toolpunch')]);
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/attack_whoosh');
        cooldown = Math.max(cooldown, 13 * FRAMES);
      } else if (equip?.hasTag('weapon') && !equip.hasTag('punch')) {
        inst.context.playClips([clip('atk_pre'), clip('atk')]);
        const projectiledelay = equip.projectiledelay ?? 0;
        if (projectiledelay > 0) {
          // Projectiles stay hidden for their first frames, so the swing starts early to keep the animation in sync.
          inst.statemem.projectiledelay = 8 * FRAMES - projectiledelay;
          if (inst.statemem.projectiledelay > FRAMES) {
            inst.statemem.projectilesound = equip.hasTag('icestaff')
              ? GetIceStaffProjectileSound()
              : equip.hasTag('firestaff')
                ? 'dontstarve/wilson/attack_firestaff'
                : 'dontstarve/wilson/attack_weapon';
          } else if (inst.statemem.projectiledelay <= 0) {
            inst.statemem.projectiledelay = undefined;
          }
        }
        if (inst.statemem.projectilesound === undefined) {
          inst.context.entity.SoundEmitter.PlaySound(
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
        inst.context.playClips([clip('atk_pre'), clip('atk')]);
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/attack_weapon');
        cooldown = Math.max(cooldown, 13 * FRAMES);
      } else {
        inst.context.playClips([clip('punch')]);
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/attack_whoosh');
        cooldown = Math.max(cooldown, 24 * FRAMES);
      }
      inst.setTimeout(cooldown);
      inst.statemem.attacktarget = action?.target;
    },
    onupdate: (inst, dt) => {
      const delay = inst.statemem.projectiledelay;
      if (delay === undefined || delay <= 0) {
        return;
      }
      inst.statemem.projectiledelay = delay - dt;
      if (delay - dt <= FRAMES) {
        if (inst.statemem.projectilesound !== undefined) {
          inst.context.entity.SoundEmitter.PlaySound(inst.statemem.projectilesound);
          inst.statemem.projectilesound = undefined;
        }
        if (delay - dt <= 0) {
          inst.context.performBufferedAction();
          inst.removeStateTag('abouttoattack');
        }
      }
    },
    timeline: [
      TimeEvent(8 * FRAMES, inst => {
        if (inst.statemem.projectiledelay !== undefined) {
          return;
        }
        inst.context.performBufferedAction();
        inst.removeStateTag('abouttoattack');
      }),
    ],
    ontimeout: inst => {
      inst.removeStateTag('attack');
      inst.addStateTag('idle');
    },
    events: [
      EventHandler('equip', inst => inst.goToState('idle')),
      EventHandler('unequip', inst => inst.goToState('idle')),
      EventHandler('animqueueover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      if (inst.hasStateTag('abouttoattack')) {
        inst.context.entity.components.combat?.CancelAttack();
      }
    },
  }),
  State({
    name: 'emote',
    tags: ['busy', 'pausepredict'],
    onenter: inst => {
      // An accepted emote can interrupt working states that have no busy tag.
      inst.context.releaseAction();
      inst.context.playClips(inst.context.emoteClips);
    },
    timeline: [
      TimeEvent(0.5, inst => {
        inst.removeStateTag('busy');
        inst.removeStateTag('pausepredict');
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
  }),
  State({
    name: 'till_start',
    tags: ['doing', 'busy'],
    onenter: inst => inst.context.playClips([clip('till_pre')]),
    events: [
      EventHandler('unequip', inst => inst.goToState('idle')),
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('till');
        }
      }),
    ],
  }),
  State({
    name: 'till',
    tags: ['doing', 'busy', 'tilling'],
    onenter: inst => inst.context.playClips([clip('till_loop')]),
    timeline: [
      TimeEvent(4 * FRAMES, inst => inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/dig')),
      TimeEvent(11 * FRAMES, inst => inst.context.performBufferedAction()),
      TimeEvent(12 * FRAMES, inst =>
        inst.context.entity.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/mole/emerge'),
      ),
      TimeEvent(22 * FRAMES, inst => inst.removeStateTag('busy')),
    ],
    events: [
      EventHandler('unequip', inst => inst.goToState('idle')),
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.context.playClips([clip('till_pst')]);
          inst.goToState('idle', true);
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
      const entity = inst.context.entity;
      entity.locomotor?.stop();
      inst.context.playClips([clip('water_pre'), clip('water')]);
      entity.AnimState.Show('water');
      const action = inst.context.getBufferedAction();
      inst.statemem.action = action;
      if (action) {
        if (action.pos) {
          const tile = snapToTileCenter(action.pos);
          entity.ForceFacePoint({ x: tile.x, y: 0, z: tile.z });
        }
        if ((action.invobject?.components.finiteuses.GetUses() ?? 1) <= 0) {
          entity.AnimState.Hide('water');
          inst.statemem.nosound = true;
        }
      }
      inst.setTimeout(26 * FRAMES);
    },
    timeline: [
      TimeEvent(4 * FRAMES, inst => inst.removeStateTag('busy')),
      TimeEvent(5 * FRAMES, inst => {
        if (!inst.statemem.nosound) {
          inst.context.entity.SoundEmitter.PlaySound('farming/common/watering_can/use');
        }
      }),
      TimeEvent(24 * FRAMES, inst => inst.context.performBufferedAction()),
    ],
    ontimeout: inst => inst.goToState('idle', true),
    onexit: inst => {
      if (inst.context.getBufferedAction() === inst.statemem.action) {
        inst.context.clearBufferedAction();
      }
    },
  }),
  // Lua 8666-8722
  State({
    name: 'dochannelaction',
    tags: ['doing', 'busy', 'nodangle'],
    onenter: inst => {
      // Lua 8671-8675
      inst.context.entity.locomotor?.stop();
      inst.context.playClips([clip('channel_pre'), { ...clip('channel_loop'), loop: true }]);
      inst.statemem.action = inst.context.getBufferedAction();
      inst.setTimeout(3);
    },
    timeline: [
      TimeEvent(7 * FRAMES, inst => inst.removeStateTag('busy')),
      TimeEvent(0.7, inst => {
        // Lua 8684-8689
        const entity = inst.context.entity;
        if (inst.context.getBufferedAction()?.target?.hasTag('moonportal')) {
          const line = GetString(entity, 'ANNOUNCE_DESPAWN');
          if (line) {
            entity.components.talker?.Say(line);
          }
        }
      }),
    ],
    events: [
      EventHandler('ontalk', inst => {
        if (inst.context.currentAnimation !== 'channel_dial_loop' && !inst.context.entity.hasTag('mime')) {
          inst.context.playClips([{ ...clip('channel_dial_loop'), loop: true }]);
        }
        return OnTalk_Override(inst);
      }),
      EventHandler('donetalking', inst => {
        if (inst.context.currentAnimation !== 'channel_loop') {
          inst.context.playClips([{ ...clip('channel_loop'), loop: true }]);
        }
        return OnDoneTalking_Override(inst);
      }),
    ],
    ontimeout: inst => {
      // Lua 8709-8714
      if (!inst.context.performBufferedAction()) {
        inst.context.playClips([clip('channel_pst')]);
        inst.goToState('idle', true);
      }
    },
    onexit: inst => {
      // Lua 8716-8721
      // Not ported (Lua 8717-8718): held input. inst.components.playercontroller.lastheldaction ~= inst.bufferedaction
      if (inst.context.getBufferedAction() === inst.statemem.action) {
        inst.context.clearBufferedAction();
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
        inst.addStateTag('slowaction');
      }
      inst.setTimeout(timeout);
      inst.context.entity.locomotor?.stop();
      inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/make_trap', 'make');
      inst.context.playClips([clip('build_pre'), { ...clip('build_loop'), loop: true }]);
      inst.statemem.action = inst.context.getBufferedAction();
      // SGwilson.lua dolongaction: the target learns that a long action started on it.
      inst.context.getBufferedAction()?.target?.PushEvent?.('startlongaction', inst);
    },
    timeline: [TimeEvent(4 * FRAMES, inst => inst.removeStateTag('busy'))],
    ontimeout: inst => {
      inst.context.entity.SoundEmitter.KillSound('make');
      inst.context.playClips([clip('build_pst')]);
      inst.removeStateTag('busy');
      inst.context.performBufferedAction();
    },
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      inst.context.entity.SoundEmitter.KillSound('make');
      if (inst.context.getBufferedAction() === inst.statemem.action) {
        inst.context.clearBufferedAction();
      }
    },
  }),
  /** SGwilson.lua bundle: the wrap is used; frame 9 starts the bundler's bundling, which goes on to bundling. */
  State({
    name: 'bundle',
    tags: ['doing', 'busy', 'nodangle'],
    onenter: inst => {
      // Lua 19558
      inst.context.entity.locomotor?.stop();
      // Lua 19559
      inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/make_trap', 'make');
      // Lua 19560-19561
      inst.context.playClips([clip('wrap_pre'), { ...clip('wrap_loop'), loop: true }]);
      // Lua 19562
      inst.setTimeout(0.7);
    },
    timeline: [
      // Lua 19566-19568
      TimeEvent(7 * FRAMES, inst => inst.removeStateTag('busy')),
      // Lua 19569-19571
      TimeEvent(9 * FRAMES, inst => inst.context.performBufferedAction()),
    ],
    ontimeout: inst => {
      // Lua 19576
      inst.context.entity.SoundEmitter.KillSound('make');
      // Lua 19577
      inst.context.playClips([clip('wrap_pst')]);
    },
    events: [
      // Lua 19581-19585
      EventHandler('animqueueover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      // Lua 19590
      if (!inst.statemem.bundling) {
        // Lua 19591
        inst.context.entity.SoundEmitter.KillSound('make');
      }
    },
  }),
  /** SGwilson.lua bundling: the bundling container is open; leaving the state any other way stops the bundling. */
  State({
    name: 'bundling',
    tags: ['doing', 'nodangle'],
    onenter: inst => {
      // Lua 19601
      inst.context.entity.locomotor?.stop();
      // Lua 19602
      if (!inst.context.entity.SoundEmitter.PlayingSound('make')) {
        // Lua 19603
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/make_trap', 'make');
      }
      // Lua 19605
      if (inst.context.currentAnimation !== 'wrap_loop') {
        // Lua 19606
        inst.context.playClips([{ ...clip('wrap_loop'), loop: true }]);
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
      if (!inst.statemem.bundling) {
        // Lua 19633
        inst.context.entity.SoundEmitter.KillSound('make');
        // Lua 19634
        inst.context.entity.components.bundler?.StopBundling();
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
      inst.context.entity.locomotor?.stop();
      // Lua 19649
      if (!inst.context.entity.SoundEmitter.PlayingSound('make')) {
        // Lua 19650
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/make_trap', 'make');
      }
      // Lua 19652
      if (inst.context.currentAnimation !== 'wrap_loop') {
        // Lua 19653
        inst.context.playClips([{ ...clip('wrap_loop'), loop: true }]);
      }
      // Lua 19655
      inst.setTimeout(0.7);
    },
    ontimeout: inst => {
      // Lua 19659
      inst.removeStateTag('busy');
      // Lua 19660
      inst.context.playClips([clip('wrap_pst')]);
      // Lua 19661
      inst.statemem.finished = true;
      // Lua 19662
      inst.context.entity.components.bundler?.OnFinishBundling();
    },
    events: [
      // Lua 19666-19670
      EventHandler('animqueueover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      // Lua 19675
      inst.context.entity.SoundEmitter.KillSound('make');
      // Lua 19676
      if (!inst.statemem.finished) {
        // Lua 19677
        inst.context.entity.components.bundler?.StopBundling();
      }
    },
  }),
  State({
    name: 'domediumaction',
    onenter: inst => inst.goToState('dolongaction', 0.5),
  }),
  State({
    // Unmounted book branch: spellbook/aoetargeting, repeatcast and shadowmagic need unported components.
    name: 'book',
    tags: ['doing', 'busy'],
    onenter: inst => {
      inst.context.entity.locomotor?.stop();
      inst.context.playClips([clip('action_uniqueitem_pre')]);
      inst.statemem.book_fx = inst.context.entity.bookFx?.spawn('book_fx');
    },
    events: [
      EventHandler('animover', inst => {
        if (!inst.context.animationDone) {
          return;
        }
        inst.statemem.not_interrupted = true;
        inst.goToState('book2', { book_fx: inst.statemem.book_fx });
      }),
    ],
    onexit: inst => {
      const fx = inst.statemem.book_fx;
      if (!inst.statemem.not_interrupted && fx?.isValid()) {
        fx.remove();
      }
    },
  }),
  State({
    name: 'book2',
    tags: ['doing', 'busy'],
    onenter: (inst, data) => {
      inst.context.playClips([clip('book')]);
      inst.statemem.book_fx = data?.book_fx;
      const book = inst.context.getBufferedAction()?.invobject;
      if (book) {
        if (book.def?.fx_over_prefab) {
          inst.statemem.fx_over = inst.context.entity.bookFx?.spawn(book.def.fx_over_prefab, 'swap_book_fx_over');
        }
        if (book.def?.fx_under_prefab) {
          inst.statemem.fx_under = inst.context.entity.bookFx?.spawn(book.def.fx_under_prefab, 'swap_book_fx_under');
        }
        const layer = book.def?.layer_sound;
        if (layer) {
          // Track the one-shot by name so an interrupted read can lower it.
          const frame = layer.frame ?? 0;
          if (frame > 0) {
            inst.statemem.soundtask = inst.schedule(frame * FRAMES, () => {
              inst.statemem.soundtask = undefined;
              inst.context.entity.SoundEmitter.PlaySound(layer.sound, 'book_layer_sound');
            });
          } else {
            inst.context.entity.SoundEmitter.PlaySound(layer.sound, 'book_layer_sound');
          }
        }
        const prefix = book.swap_prefix ?? 'book';
        const skinBuild = book.GetSkinBuild?.();
        if (skinBuild) {
          inst.context.entity.AnimState.OverrideItemSkinSymbol(
            'book_open',
            skinBuild,
            'book_open',
            book.id ?? '',
            book.swap_build ?? 'player_actions_uniqueitem',
            `${prefix}_open`,
          );
          inst.context.entity.AnimState.OverrideItemSkinSymbol(
            'book_closed',
            skinBuild,
            'book_closed',
            book.id ?? '',
            book.swap_build ?? 'player_actions_uniqueitem',
            `${prefix}_closed`,
          );
          inst.statemem.symbolsoverridden = true;
        } else if (book.swap_build) {
          inst.context.entity.AnimState.OverrideSymbol('book_open', book.swap_build, `${prefix}_open`);
          inst.context.entity.AnimState.OverrideSymbol('book_closed', book.swap_build, `${prefix}_closed`);
          inst.statemem.symbolsoverridden = true;
        }
      }
      inst.statemem.castsound = book?.castsound ?? 'dontstarve/common/book_spell';
    },
    timeline: [
      // Without repeatcast, source frame 13 defers fn19 and frame 44 defers fn50.
      TimeEvent(19 * FRAMES, inst => inst.context.entity.SoundEmitter.PlaySound('dontstarve/common/use_book_light')),
      TimeEvent(50 * FRAMES, inst => {
        const fx = inst.statemem.book_fx;
        const bookFx = fx?.isValid() ? fx : undefined;
        bookFx?.detach();
        inst.statemem.book_fx = undefined; // Don't cancel anymore
        if (inst.statemem.castsound) {
          inst.context.entity.SoundEmitter.PlaySound(inst.statemem.castsound);
        }
        inst.removeStateTag('busy');
        if (!inst.context.performBufferedAction()) {
          bookFx?.pushEvent('fail_fx');
        }
      }),
      TimeEvent(51 * FRAMES, inst => inst.context.entity.SoundEmitter.PlaySound('dontstarve/common/use_book_close')),
      TimeEvent(52 * FRAMES, inst => inst.removeStateTag('busy')),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      if (inst.statemem.symbolsoverridden) {
        inst.context.entity.AnimState.OverrideSymbol('book_open', 'player_actions_uniqueitem', 'book_open');
        inst.context.entity.AnimState.OverrideSymbol('book_closed', 'player_actions_uniqueitem', 'book_closed');
      }
      for (const key of ['book_fx', 'fx_over', 'fx_under'] as const) {
        const fx = inst.statemem[key];
        if (fx?.isValid()) {
          fx.remove();
        }
      }
      const soundtask = inst.statemem.soundtask;
      if (soundtask) {
        soundtask();
      } else if (inst.context.entity.SoundEmitter.PlayingSound('book_layer_sound')) {
        inst.context.entity.SoundEmitter.SetVolume('book_layer_sound', 0.5);
      }
    },
  }),
  State({
    // SGwilson.lua play_strum: the trident's cast, with its swap symbol taken from the plain build.
    name: 'play_strum',
    tags: ['doing', 'busy', 'playing', 'canrotate'],
    onenter: inst => {
      inst.context.entity.locomotor?.stop();
      inst.context.playClips([clip('strum_pre'), clip('strum')]);
      inst.context.entity.AnimState.OverrideSymbol('swap_trident', 'swap_trident', 'swap_trident');
    },
    timeline: [
      TimeEvent(23 * FRAMES, inst =>
        inst.context.entity.SoundEmitter.PlaySound('hookline_2/characters/trident_attack'),
      ),
      TimeEvent(28 * FRAMES, inst => {
        if (!inst.context.performBufferedAction()) {
          inst.statemem.action_failed = true;
        }
      }),
      TimeEvent(32 * FRAMES, inst => {
        if (inst.statemem.action_failed) {
          inst.removeStateTag('busy');
        }
      }),
      TimeEvent(41 * FRAMES, inst => {
        if (!inst.statemem.action_failed) {
          inst.removeStateTag('busy');
        }
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
    onexit: inst => inst.context.entity.AnimState.ClearOverrideSymbol('swap_trident'),
  }),
  State({
    // Unmounted branch with the stock pan flute build; instrument asset/sound overrides belong to unported instruments.
    name: 'play_flute',
    tags: ['doing', 'busy', 'playing'],
    onenter: inst => {
      inst.context.entity.locomotor?.stop();
      inst.context.playClips([clip('action_uniqueitem_pre'), clip('flute')]);
      const flute = inst.context.getBufferedAction()?.invobject,
        skinBuild = flute?.GetSkinBuild?.();
      if (flute && skinBuild) {
        inst.context.entity.AnimState.OverrideItemSkinSymbol(
          'pan_flute01',
          skinBuild,
          'pan_flute01',
          flute.id ?? '',
          'pan_flute',
          'pan_flute01',
        );
      } else {
        inst.context.entity.AnimState.OverrideSymbol('pan_flute01', 'pan_flute', 'pan_flute01');
      }
    },
    timeline: [
      TimeEvent(30 * FRAMES, inst => {
        if (inst.context.performBufferedAction()) {
          inst.context.entity.SoundEmitter.PlaySound('dontstarve/wilson/flute_LP', 'flute');
        } else {
          inst.statemem.action_failed = true;
        }
      }),
      TimeEvent(36 * FRAMES, inst => {
        if (inst.statemem.action_failed) {
          inst.removeStateTag('busy');
        }
      }),
      TimeEvent(52 * FRAMES, inst => {
        if (!inst.statemem.action_failed) {
          inst.removeStateTag('busy');
        }
      }),
      TimeEvent(85 * FRAMES, inst => {
        if (!inst.statemem.action_failed) {
          inst.context.entity.SoundEmitter.KillSound('flute');
        }
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      inst.context.entity.SoundEmitter.KillSound('flute');
      inst.context.entity.AnimState.ClearOverrideSymbol('pan_flute01');
    },
  }),
  // SGwilson.lua fishing_pre … loserod; fishing is a prefish/fishing state, not busy, until the fish is landed.
  State({
    name: 'fishing_pre',
    tags: ['prefish', 'fishing'],
    onenter: inst => {
      inst.context.entity.locomotor?.stop();
      inst.context.playClips([fishingClip('fishing_pre'), fishingClip('fishing_cast')]);
    },
    timeline: [
      TimeEvent(13 * FRAMES, inst => inst.context.entity.SoundEmitter.PlaySound('dontstarve/common/fishingpole_cast')),
      TimeEvent(15 * FRAMES, inst => {
        inst.context.performBufferedAction();
      }),
    ],
    events: [
      EventHandler('animqueueover', inst => {
        if (!inst.context.animationDone) {
          return;
        }
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/common/fishingpole_baitsplash');
        inst.goToState('fishing');
      }),
    ],
  }),
  State({
    name: 'fishing',
    tags: ['fishing'],
    onenter: (inst, pushanim) => {
      const idle = { ...fishingClip('fishing_idle'), loop: true };
      inst.context.playClips(typeof pushanim === 'string' ? [fishingClip(pushanim), idle] : [idle]);
      inst.context.entity.fishingHost?.waitForFish();
    },
    events: [EventHandler('fishingnibble', inst => inst.goToState('fishing_nibble'))],
  }),
  State({
    name: 'fishing_pst',
    onenter: inst => {
      inst.context.entity.locomotor?.stop();
      inst.context.playClips([fishingClip('fishing_pst')]);
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
  }),
  State({
    name: 'fishing_nibble',
    tags: ['fishing', 'nibble'],
    onenter: inst => {
      inst.context.playClips([fishingClip('bite_light_pre'), { ...fishingClip('bite_light_loop'), loop: true }]);
      inst.setTimeout(1 + Math.random());
      inst.context.entity.SoundEmitter.PlaySound('dontstarve/common/fishingpole_fishinwater', 'splash');
    },
    ontimeout: inst => inst.goToState('fishing', 'bite_light_pst'),
    events: [EventHandler('fishingstrain', inst => inst.goToState('fishing_strain'))],
    onexit: inst => inst.context.entity.SoundEmitter.KillSound('splash'),
  }),
  State({
    name: 'fishing_strain',
    tags: ['fishing'],
    onenter: inst => {
      inst.context.playClips([fishingClip('bite_heavy_pre'), { ...fishingClip('bite_heavy_loop'), loop: true }]);
      inst.context.entity.SoundEmitter.PlaySound('dontstarve/common/fishingpole_fishinwater', 'splash');
    },
    events: [
      EventHandler('fishingcatch', (inst, data) => inst.goToState('catchfish', data.build)),
      EventHandler('fishingloserod', inst => inst.goToState('loserod')),
    ],
    onexit: inst => inst.context.entity.SoundEmitter.KillSound('splash'),
  }),
  State({
    name: 'catchfish',
    tags: ['fishing', 'catchfish', 'busy'],
    onenter: (inst, build) => {
      inst.context.playClips([fishingClip('fish_catch')]);
      inst.context.entity.AnimState.OverrideSymbol('fish01', build, 'fish01');
    },
    timeline: [
      TimeEvent(8 * FRAMES, inst =>
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/common/fishingpole_fishcaught'),
      ),
      TimeEvent(10 * FRAMES, inst => inst.removeStateTag('fishing')),
      TimeEvent(23 * FRAMES, inst =>
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/common/fishingpole_fishland'),
      ),
      TimeEvent(24 * FRAMES, inst => {
        // The state owns the rest of the animation even if the last use removes the rod.
        inst.context.releaseAction();
        inst.context.entity.fishingHost?.collect();
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
    onexit: inst => inst.context.entity.AnimState.ClearOverrideSymbol('fish01'),
  }),
  State({
    name: 'loserod',
    tags: ['busy', 'nopredict'],
    onenter: inst => {
      inst.context.releaseAction();
      inst.context.entity.fishingHost?.loseRod();
      inst.context.playClips([fishingClip('fish_nocatch')]);
    },
    timeline: [
      TimeEvent(4 * FRAMES, inst =>
        inst.context.entity.SoundEmitter.PlaySound('dontstarve/common/fishingpole_lostrod'),
      ),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.goToState('idle');
        }
      }),
    ],
  }),
];

/**
 * SGwilson.lua ConfigureRunState's heavy branch and GetRunStateAnim: a carrier walks with heavy_walk and does not slip.
 * Mightiness (heavy_walk_fast) is not ported.
 */
function ConfigureHeavyRunState(inst: WilsonInstance): boolean {
  if (!IsHeavyLifting(inst.context.entity)) {
    return false;
  }
  inst.addStateTag('noslip');
  inst.context.playClips([{ ...heavyClip('heavy_walk'), loop: true }]);
  return true;
}

/** Browser movement/visual adapters; Lua's locomotion states are not ported here. */
const applicationStates: WilsonState[] = [
  State({
    name: 'walk',
    tags: ['moving', 'running'],
    onenter: inst => {
      if (ConfigureHeavyRunState(inst)) {
        return;
      }
      inst.context.playClips([{ ...clip('walk', 'run_loop'), loop: true, playbackRate: 16 / 30 }]);
    },
  }),
  State({
    name: 'run',
    tags: ['moving', 'running'],
    onenter: inst => {
      if (ConfigureHeavyRunState(inst)) {
        return;
      }
      inst.context.playClips([{ ...clip('run', 'run_loop'), loop: true }]);
    },
  }),
  State({
    name: 'jump',
    tags: ['jumping', 'busy'],
    onenter: inst => inst.context.playClips([{ ...clip('jump'), loop: true }]),
  }),
  State({
    name: 'pickup',
    tags: ['busy'],
    onenter: inst => inst.context.playClips([{ ...clip('pickup'), playbackRate: 0.5 }]),
    events: [
      EventHandler('animover', inst => {
        if (inst.context.animationDone) {
          inst.context.finish();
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

const actionHandlers: StateActionHandler<WilsonStateGraph, WilsonStateName, WilsonStateSpec>[] = [
  // A soul hop without an item is Wortox's; any other BLINK is a blinkstaff's quicktele.
  ActionHandler('BLINK', (inst, action) =>
    !action.invobject ? (inst.context.entity.soulHopHost ? 'portal_jumpin_pre' : null) : 'quicktele',
  ),
  ActionHandler('BLINK_MAP', (inst, action) =>
    !action.invobject && inst.context.entity.soulHopHost ? 'portal_jumpin_pre' : null,
  ),
  // Ranged, blowdart and mounted destinations need unported states.
  ActionHandler('ATTACK', (inst, action) =>
    inst.hasStateTag('attack') && action.target === inst.statemem.attacktarget ? null : 'attack',
  ),
  ActionHandler('MINE', inst => {
    if (inst.hasStateTag('premine')) {
      return null;
    }
    return inst.hasStateTag('mining') ? 'mine' : 'mine_start';
  }),
  ActionHandler('CHOP', inst => {
    if (inst.hasStateTag('prechop')) {
      return null;
    }
    return inst.hasStateTag('chopping') ? 'chop' : 'chop_start';
  }),
  ActionHandler('HAMMER', inst => {
    if (inst.hasStateTag('prehammer')) {
      return null;
    }
    return inst.hasStateTag('hammering') ? 'hammer' : 'hammer_start';
  }),
  ActionHandler('DIG', inst => {
    if (inst.hasStateTag('predig')) {
      return null;
    }
    return inst.hasStateTag('digging') ? 'dig' : 'dig_start';
  }),
  ActionHandler('NET', (inst, action) => {
    // The source nabbag branch requires an unported state.
    if (action.invobject?.hasTag('nabbag')) {
      return null;
    }
    if (!action.invobject?.hasTag('NET_tool')) {
      return 'doshortaction';
    }
    if (inst.hasStateTag('prenet')) {
      return null;
    }
    return inst.hasStateTag('netting') ? 'bugnet' : 'bugnet_start';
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
  ActionHandler('CHECKTRAP', (sg, action) => callback_L1138C9(sg.context.entity, action)),
  ActionHandler('BAIT', 'doshortaction'), // Lua 1156.
  ActionHandler('HARVEST', 'dolongaction'),
  ActionHandler('COOK', inst => (inst.context.entity.hasTag('expertchef') ? 'domediumaction' : 'dolongaction')),
  ActionHandler('HEAL', inst => (inst.context.entity.hasTag('fasthealer') ? 'domediumaction' : 'dolongaction')),
  ActionHandler('STORE', 'doshortaction'),
  ActionHandler('ADDFUEL', 'doshortaction'),
  ActionHandler('ADDWETFUEL', 'doshortaction'),
  // SGwilson.lua DROP: the floater branch belongs to unported playerfloater; no rider is ported.
  ActionHandler('DROP', inst => (IsHeavyLifting(inst.context.entity) ? 'heavylifting_drop' : 'doshortaction')),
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
  ActionHandler('TURNON', 'give'),
  // SGwilson.lua RUMMAGE: the pocket rummage branches (invobject, mount) are not ported.
  ActionHandler('RUMMAGE', 'doshortaction'),
  ActionHandler('INCINERATE', 'doshortaction'),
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
  ActionHandler('LIGHT', 'catchonfire'),
  ActionHandler('SHAVE', 'shave'),
  // A bedroll dresses the sleeper (invobject:onuse) and is slept on in place; a tent is entered.
  ActionHandler('SLEEPIN', (inst, action) => {
    const bedroll = action.invobject;
    if (bedroll) {
      bedroll.onuse?.(bedroll, inst.context.entity);
      return 'bedroll';
    }
    return 'tent';
  }),
  ActionHandler('UNWRAP', inst =>
    inst.context.entity.hasTag('quagmire_fasthands') ? 'domediumaction' : 'dolongaction',
  ),
  ActionHandler('BUNDLE', 'bundle'),
  ActionHandler('TERRAFORM', 'terraform'),
  ActionHandler('FISH', 'fishing_pre'),
  ActionHandler('EAT', (inst, action) => {
    if (inst.hasStateTag('busy')) {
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
    if (
      tool?.hasTag('gnarwail_horn') ||
      tool?.hasTag('cointosscast') ||
      tool?.hasTag('crushitemcast') ||
      tool?.hasTag('quickcast')
    ) {
      return null;
    }
    if (tool?.hasTag('guitar')) {
      return 'play_strum';
    }
    if (tool?.hasTag('veryquickcast')) {
      return 'veryquickcastspell';
    }
    if (tool?.hasTag('mermbuffcast')) {
      return null;
    }
    return 'castspell';
  }),
  ActionHandler('TILL', 'till_start'),
  ActionHandler('FILL', 'dolongaction'),
  ActionHandler('POUR_WATER', (_inst, action) => (action.invobject?.hasTag('wateringcan') ? 'pour' : 'dolongaction')),
  ActionHandler('POUR_WATER_GROUNDTILE', (_inst, action) =>
    action.invobject?.hasTag('wateringcan') ? 'pour' : 'dolongaction',
  ),
  // simplebook (cookbook_open) and aspiring_bookworm (book_peruse) readers are not ported.
  ActionHandler('READ', 'book'),
  // Only the flute branch of SGwilson's PLAY handler is ported.
  ActionHandler('PLAY', (_inst, action) => (action.invobject?.hasTag('flute') ? 'play_flute' : null)),
];

export class WilsonStateGraph {
  /** The entity the states act on, as `inst` in the source. */
  readonly entity: WilsonStateInst;
  private sg: WilsonInstance;
  /** The game time of the player's frame updates, which its stategraph runs on. */
  private readonly scheduler = new GameTimeScheduler();
  private ghost = false;
  private loadingGhostFlag = false;
  private bufferedAction: PlayerAction<WilsonAction> | null = null;
  private movementState: WilsonMovementState = 'idle';
  private readonly playback: AnimationPlayback<WilsonAnimationClip>;
  private clipStartedAt = 0;
  private preparedEmote: readonly WilsonAnimationClip[] = [];
  private foodDrink = false;
  private activeAction?: PlayerAction<WilsonAction>;

  constructor(entity: WilsonStateInst) {
    this.entity = entity;
    this.sg = this.createGraph();
    this.playback = new AnimationPlayback<WilsonAnimationClip>(
      clip => {
        this.clipStartedAt = this.sg.elapsedTime;
        if (
          this.stateName === 'idle' &&
          (clip.key === 'idle' || clip.name === 'heavy_idle') &&
          this.movementState !== 'idle'
        ) {
          this.sg.goToState(this.movementState);
          return 0;
        }
        // AnimState:SetDeltaTimeMultiplier and PlayAnimation; the clip's length at that rate schedules animover.
        const rate = clip.playbackRate ?? 1,
          { AnimState } = this.entity;
        AnimState.SetDeltaTimeMultiplier(rate);
        AnimState.PlayAnimation(clip.name, clip.loop);
        return AnimState.GetCurrentAnimationLength() / rate;
      },
      (seconds, complete) => this.sg.schedule(seconds, complete),
    );
    this.playback.on('animover', () => this.pushEvent('animover'));
    this.playback.on('animqueueover', () => this.pushEvent('animqueueover'));
    this.sg.goToState('idle');
  }

  private createGraph(): WilsonInstance {
    this.sg = new StateGraphInstance(
      this,
      [...states, ...wortoxStates, ...applicationStates],
      actionHandlers,
      this.scheduler,
    );
    this.sg.BindInst(this.entity);
    this.listenForEvents();
    return this.sg;
  }

  /**
   * SGwilson.lua events. Each runs on the tick, after the current state's own handler for the event. The states of
   * unported components (riding, parrying, pinned, electrocute, the were-forms, acting and others) are never entered.
   */
  private listenForEvents(): void {
    const sg = this.sg,
      inst = this.entity;
    // Lua 1747-1789
    sg.listenForEvent('locomote', () => {
      // Lua 1751-1753
      if (sg.hasAnyStateTag('busy', 'overridelocomote')) {
        return;
      }
      // Not ported (Lua 1758-1763): the gym.
      // Lua 1764-1768
      if (sg.hasAnyStateTag('bedroll', 'tent', 'waking')) {
        const bag = inst.components.sleepingbaguser?.bed;
        if (bag && sg.hasStateTag('sleeping')) {
          bag.DoWakeUp();
        }
        return;
      }
      // Lua 1769-1787: requestMovement enters and leaves the gaits; the states that hold it back yield to it here.
      if (sg.hasAnyStateTag('shell', 'talking')) {
        this.finish();
      }
    });
    // Lua 1790-1794
    sg.listenForEvent('blocked', () => {
      if (!inst.components.health?.IsDead() && sg.hasStateTag('shell')) {
        sg.goToState('shell_hit');
      }
    });
    // Lua 1806-1902
    sg.listenForEvent('attacked', data => {
      // Lua 1808: the player has health; drowning and falling are not ported.
      if (sg.hasStateTag('dead') || inst.components.health?.IsDead()) {
        return;
      }
      // Lua 1809-1810
      if (data.weapon?.hasTag('tranquilizer') && sg.hasAnyStateTag('bedroll', 'knockout')) {
        return;
      }
      // Not ported (Lua 1811-1814): transform and dismounting.
      if (sg.hasStateTag('sleeping')) {
        // Lua 1816-1817
        playHitSounds(inst);
        // Lua 1818-1824
        const bag = inst.components.sleepingbaguser?.bed;
        if (bag) {
          bag.DoWakeUp();
        } else {
          sg.statemem.iswaking = true;
          sg.goToState('wakeup');
        }
        // Not ported (Lua 1825-1835): parrying, devoured and suspended.
      } else if (sg.hasStateTag('nointerrupt')) {
        // Not ported (Lua 1837-1838): electrocute.
        // Lua 1840-1841
        playHitSounds(inst);
        // Not ported (Lua 1843-1851): hit_spike and hit_push.
      } else if (sg.hasStateTag('shell')) {
        // Lua 1853
        sg.goToState('shell_hit');
        // Not ported (Lua 1854-1870): pinned_hit, hit_darkness, electrocute and wx_shield_hit.
      } else if (sg.hasStateTag('nostunlock')) {
        // Lua 1872-1873
        playHitSounds(inst);
      } else {
        // Not ported (Lua 1875-1896): combat.playerstunlock, so every hit stuns.
        // Lua 1898
        sg.goToState('hit', data.noimpactsound ? 'noimpactsound' : undefined);
      }
    });
    // CommonHandlers.OnHop: a moving or idle player hops; otherwise the hop is cancelled. hop_antic belongs to
    // swimming, which is not ported.
    sg.listenForEvent('onhop', () => {
      if (!this.isDead && sg.hasAnyStateTag('moving', 'idle')) {
        if (!sg.hasStateTag('jumping')) {
          sg.goToState('hop_pre');
        }
      } else {
        inst.components.embarker?.Cancel();
      }
    });
    // Lua 1995-1999
    sg.listenForEvent('feetslipped', () => {
      if (sg.hasStateTag('running') && !sg.hasStateTag('noslip')) {
        sg.goToState('slip');
      }
    });
    // Lua 2016-2045
    sg.listenForEvent('equip', data => {
      // Lua 2017-2019
      if (sg.hasStateTag('acting')) {
        return;
      }
      // Not ported (Lua 2020-2021): EQUIPSLOTS.BEARD, which the inventory does not have.
      if (data.eslot === 'BODY' && data.item?.hasTag('heavy')) {
        // Not ported (Lua 2023-2026): riding.
        // Lua 2028
        sg.goToState('heavylifting_start');
      } else if (IsHeavyLifting(inst)) {
        // Lua 2032-2034
        if (sg.hasAnyStateTag('idle', 'moving')) {
          sg.goToState('heavylifting_item_hat');
        }
      } else if (sg.hasAnyStateTag('idle', 'channeling') && !inst.hasTag('wereplayer')) {
        // Lua 2036-2040. Not ported: catch_equip, for a thrown item caught back.
        sg.goToState(data.eslot === 'HANDS' ? 'item_out' : 'item_hat');
      }
      // Not ported (Lua 2041-2042): projectileowner.
    });
    // Lua 2047-2063
    sg.listenForEvent('unequip', data => {
      // Cancel states without a Lua-local unequip handler when they used the removed hand item.
      if (data.eslot === 'HANDS' && data.item && this.usesHandItem(data.item)) {
        this.cancelActionUsingHandItem(data.item);
        return;
      }
      // Lua 2048-2050
      if (sg.hasStateTag('acting')) {
        return;
      }
      if (data.eslot === 'BODY' && data.item?.hasTag('heavy')) {
        // Lua 2052-2054
        if (!sg.hasStateTag('busy')) {
          sg.goToState('heavylifting_stop');
        }
      } else if (IsHeavyLifting(inst)) {
        // Lua 2057-2059
        if (sg.hasAnyStateTag('idle', 'moving')) {
          sg.goToState('heavylifting_item_hat');
        }
      } else if (sg.hasAnyStateTag('idle', 'channeling')) {
        // Lua 2061
        sg.goToState(GetUnequipState(data));
      }
    });
    // Lua 2065-2086
    sg.listenForEvent('death', () => {
      // Lua 2066-2069: wakeup on death to "consume" sleeping bag first
      const bag = inst.components.sleepingbaguser?.bed;
      if (bag && sg.hasAnyStateTag('bedroll', 'tent')) {
        bag.DoWakeUp();
      }
      // Not ported (Lua 2071-2072, 2075-2081): corpse and death_hosted.
      // Lua 2073, 2083
      if (!sg.hasStateTag('dead')) {
        sg.goToState('death');
      }
    });
    // Lua 2088-2114
    sg.listenForEvent('ontalk', data => {
      // Not ported (Lua 2089-2096): acting.
      if (sg.hasStateTag('idle') && !sg.hasStateTag('notalking')) {
        // Not ported (Lua 2098-2104, 2107-2109): closeinspect and mime.
        // Lua 2105-2106
        if (!inst.hasTag('mime')) {
          sg.goToState('talk', data.noanim);
        }
      } else if (data.duration !== undefined && !data.noanim) {
        // Lua 2111-2112
        sg.mem.queuetalk_timeout = data.duration + sg.elapsedTime;
      }
    });
    // Lua 2220-2225
    sg.listenForEvent('toolbroke', data => {
      if (!sg.hasStateTag('nointerrupt')) {
        this.releaseAction();
        sg.goToState('toolbroke', data.tool);
      }
    });
    // Lua 2234-2239. inst:HasTag("busy") is the state tag the stategraph gives the entity.
    sg.listenForEvent('fishingcancel', () => {
      if (sg.hasStateTag('fishing') && !sg.hasStateTag('busy')) {
        sg.goToState('fishing_pst');
      }
    });
  }

  get stateName(): WilsonStateName {
    return this.sg.stateName;
  }
  get animationClip(): WilsonAnimationClip {
    return this.playback.current!;
  }
  get animationTime(): number {
    return Math.max(0, this.sg.elapsedTime - this.clipStartedAt);
  }
  get isOneShot(): boolean {
    return !['idle', 'walk', 'run', 'jump', 'emote'].includes(this.stateName);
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
  hasStateTag(tag: string): boolean {
    return this.sg.hasStateTag(tag);
  }
  /** inst.sg:AddStateTag */
  addStateTag(tag: string): void {
    this.sg.addStateTag(tag);
  }
  /** inst.sg:GoToState from an item's use callback (armorsnurtleshell onuse) or an action's fn (ACTIONS.JUMPIN). */
  goToState(name: 'jumpin', data: JumpInData): void;
  goToState(name: WilsonStateName): void;
  goToState(name: WilsonStateName, data?: JumpInData): void {
    if (name === 'jumpin') {
      this.sg.goToState(name, data!);
    } else {
      this.sg.goToState(name);
    }
  }
  hasAnyStateTag(...tags: string[]): boolean {
    return this.sg.hasAnyStateTag(...tags);
  }
  /** Browser input is held off while the slip states own the motor. */
  get isDead(): boolean {
    return this.sg.hasStateTag('dead');
  }
  get isSlipping(): boolean {
    return this.stateName.startsWith('slip');
  }
  listenForEvent<E extends string>(name: E, fn: (data: EventData<E>) => void): () => void {
    return this.sg.listenForEvent(name, fn);
  }
  onNewState(fn: (data: { name: WilsonStateName }) => void): () => void {
    return this.sg.onNewState(fn);
  }
  isListeningForEvent(name: string): boolean {
    return this.sg.isListeningForEvent(name);
  }
  pushEvent(name: string, data?: unknown): void {
    this.sg.pushEvent(name, data);
  }
  handleEvent(name: string, data?: unknown): void {
    this.sg.handleEvent(name, data);
  }
  update(dt: number): void {
    this.scheduler.advance(dt);
  }

  /** Release the current graph's animation, voice and action when the entity removes or replaces it. */
  dispose(): void {
    if (this.stateName === 'talk') {
      StopTalkSound(this.entity);
    }
    this.playback.stop();
    this.releaseAction();
    this.sg.dispose();
  }

  get animationDone(): boolean {
    return this.playback.done;
  }

  /** The playing clip's key, as AnimState:IsCurrentAnimation compares it. */
  get currentAnimation(): WilsonAnimationKey | undefined {
    return this.playback.current?.key;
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
      !this.entity.controllerEnabled ||
      this.isDead ||
      this.isSleeping ||
      this.isSlipping ||
      this.hasStateTag('shell') ||
      this.stateName === 'emote' ||
      this.stateName === 'veryquickcastspell' ||
      // The jumpin states drive the motor themselves.
      this.stateName === 'jumpin_pre' ||
      this.stateName === 'jumpin' ||
      this.stateName === 'jumpout' ||
      action === 'BLINK' ||
      action === 'NET' ||
      action === 'MINE' ||
      action === 'CHOP' ||
      action === 'HAMMER' ||
      action === 'TERRAFORM' ||
      (this.hasStateTag('busy') && (this.stateName === 'castspell' || action === 'READ' || action === 'PLAY'))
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

  /**
   * inst:SetStateGraph("SGwilsonghost") from OnMakePlayerGhost. The stategraph is replaced, so pending actions and emotes
   * end; `loading` (inst.loading_ghost) skips the appear animation.
   */
  becomeGhost(loading = false): void {
    if (this.ghost) {
      return;
    }
    this.ghost = true;
    this.dispose();
    this.movementState = 'idle';
    this.sg = new StateGraphInstance(this, ghostStates, ghostActionHandlers, this.scheduler);
    this.sg.BindInst(this.entity);
    // SGwilsonghost.lua EventHandler("attacked"): a ghost is never dead, so it always flinches.
    this.sg.listenForEvent('attacked', () => this.sg.goToState('hit'));
    this.loadingGhostFlag = loading;
    try {
      this.sg.goToState('appear');
    } finally {
      this.loadingGhostFlag = false;
    }
  }

  /**
   * inst:SetStateGraph("SGwilson") from DoActualRez, then GoToState(`state`): the ghost's graph is replaced by a fresh
   * SGwilson one, so pending actions end and the movement request starts over.
   */
  becomeAlive(state: WilsonStateName): void {
    if (!this.ghost) {
      return;
    }
    this.ghost = false;
    this.playback.stop();
    this.releaseAction();
    this.movementState = 'idle';
    this.sg.dispose();
    this.createGraph();
    this.sg.goToState(state);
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
      this.sg.goToState(state);
    }
  }

  /** Request a visual state, interrupting any buffered action. */
  requestOneShot(state: WilsonOneShotState): void {
    if (this.isDead || this.ghost || this.isSoulHopping) {
      return;
    }
    this.releaseAction();
    this.sg.goToState(state);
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
    const destination = this.sg.getActionState(action);
    if (destination === null) {
      return false;
    }
    this.clearBufferedAction();
    this.bufferedAction = action;
    this.activeAction = action;
    // SGwilson quickeat onenter: the food's own "fooddrink" tag picks the drink clips.
    this.foodDrink = action.action === 'EAT' && !!(action.target ?? action.invobject)?.hasTag('fooddrink');
    this.sg.goToState(destination);
    return true;
  }

  /** BLINK / BLINK_MAP commit after the pre-animation. Map jumps intentionally skip soul accounting. */
  beginPortalJump(position: Vector3, fromMap = false): boolean {
    if (
      this.stateName !== 'portal_jumpin_pre' ||
      !this.entity.soulHopHost ||
      (!fromMap && !this.entity.soulHopHost.tryToPortalHop())
    ) {
      return false;
    }
    this.sg.goToState('portal_jumpin', { dest: position, from_map: fromMap } satisfies PortalJumpData);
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
    this.entity.PushEvent('performaction', { action });
    // A notification listener may cancel or replace the action before execution.
    if (this.bufferedAction !== action) {
      return false;
    }
    this.bufferedAction = null;
    if (action.do()) {
      return true;
    }
    this.entity.PushEvent('actionfailed', { action });
    return false;
  }

  clearBufferedAction(): void {
    const action = this.bufferedAction;
    this.bufferedAction = null;
    if (action) {
      this.entity.PushEvent('actionfailed', { action });
    }
  }

  /** inst:PushEvent("actionfailed", { action, reason }) then ClearBufferedAction, without the second event. */
  failBufferedAction(reason?: string): void {
    const action = this.bufferedAction;
    this.bufferedAction = null;
    if (action) {
      this.entity.PushEvent('actionfailed', { action, reason });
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
    this.sg.goToState(pushanim ? 'idle' : this.movementState, pushanim);
  }

  canEmote(): boolean {
    // SGwilson.lua's emote event, for the supported unmounted player branch.
    return (
      !this.ghost &&
      !this.sg.hasAnyStateTag('busy', 'nopredict', 'sleeping', 'floating') &&
      !IsHeavyLifting(this.entity)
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
    this.sg.goToState('emote');
    return true;
  }
  cancelEmote(): void {
    if (this.stateName === 'emote') {
      this.finish();
    }
  }

  /** Sleepers are in tent/waking states; movement input wakes them through the locomote event. */
  get isSleeping(): boolean {
    return this.sg.hasAnyStateTag('tent', 'waking');
  }
  /** inst.sg:GoToState("wakeup") from sleepingbaguser:DoWakeUp. */
  wakeUp(): void {
    this.releaseAction();
    this.sg.goToState('wakeup');
  }
  /** The locomote event for a sleeper. */
  pushLocomote(): void {
    this.sg.pushEvent('locomote');
  }

  /** inst.sg:GoToState(name) for the states staff.lua's teleport and a teleporter's arrival send the player to. */
  GoToState(state: 'forcetele' | 'wakeup' | 'appear' | 'jumpout'): void {
    this.sg.goToState(state);
  }
  /** inst.sg.statemem, which staff.lua's teleport keeps its teleport_task in. */
  get statemem(): Partial<WilsonStateMem> {
    return this.sg.statemem;
  }
}
