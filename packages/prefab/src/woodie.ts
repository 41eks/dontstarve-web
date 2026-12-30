import type { ItemEntity } from '@dontstarve-web/inventory';
import { clockstate, createEffect, createMemo, moonphasestate, watchSignal } from '@dontstarve-web/signals';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Vector3 } from 'three';
import { Beard, type BeardTest } from '../../componets/src/beard';
import type { CombatInst } from '../../componets/src/combat';
import { TOTAL_DAY_TIME } from '../../componets/src/perishable';
import { COLLISION } from '../../componets/src/physicsState';
import { BEAVERVISION_COLOURCUBES } from '../../componets/src/playervision';
import { Tackler, type TacklerMap } from '../../componets/src/tackler';
import type { WorkAction } from '../../componets/src/workable';
import { Worker } from '../../componets/src/worker';
import { WereEater } from '../../componets/src/wereeater';
import { Wereness } from '../../componets/src/wereness';
import { FindValidPositionByFan } from '../../behaviours/src/simutil';
import type { ClickOverride } from '../../stategraphs/src/playeractionpicker';
import type { WilsonStateInst } from '../../stategraphs/src/SGwilson';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { addComponent, removeComponent } from './components';
import { WOODIE_CONFIG } from './generated/woodie.schema';
import { MakePlayerCharacter, type PlayerInstance } from './player_common';
import { Teleport } from './player_common_extensions';
import type { PrefabInstance } from './prefabInstance';
import type { EntityPersistData } from './saveRecord';
import type { SoundEventPath } from './sound';
import { TheWorld } from './TheWorld';
import { SpawnPrefab } from './SpawnPrefab';

const { tuning: TUNING, forms: FORMS, human: HUMAN } = WOODIE_CONFIG;

/** TUNING.GAMEMODE_STARTING_ITEMS.DEFAULT.WOODIE. */
export const WOODIE_STARTING_INVENTORY = WOODIE_CONFIG.startingInventory;
export const WOODIE_STATS = {
  health: WOODIE_CONFIG.health,
  hunger: WOODIE_CONFIG.hunger,
  sanity: WOODIE_CONFIG.sanity,
} as const;

/** Lua 104-109. */
const WEREMODE_NAMES = ['beaver', 'moose', 'goose'] as const;
export type WereModeName = (typeof WEREMODE_NAMES)[number];
/** Lua 111-114. */
export const WEREMODES = { NONE: 0, BEAVER: 1, MOOSE: 2, GOOSE: 3 } as const;
export type WereMode = (typeof WEREMODES)[keyof typeof WEREMODES];

/** WEREMODE_NAMES[mode]; nil for WEREMODES.NONE. */
function WereName(mode: WereMode): WereModeName | undefined {
  return mode === WEREMODES.NONE ? undefined : WEREMODE_NAMES[mode - 1];
}
function WereModeOf(name: string): WereMode {
  return (WEREMODE_NAMES.indexOf(name as WereModeName) + 1) as WereMode;
}
/** Lua 116-118: `local function IsWereMode`. */
function IsWereMode(mode: WereMode): boolean {
  return mode !== WEREMODES.NONE;
}
/** The tag of a form: Lua 1053, 1063. */
function WereTag(mode: WereMode): string {
  return mode === WEREMODES.BEAVER ? 'beaver' : `were${WereName(mode)}`;
}
/** inst.weremode:value() */
function WereModeValue(inst: PlayerInstance): WereMode {
  return inst.weremode.value as WereMode;
}
/** TheWorld.state.isfullmoon */
const isfullmoon = () => clockstate.value.phase === 'night' && moonphasestate.value === 'full';

/** Lua 122-126: `local function GetWereStatus`. */
function GetWereStatus(inst: PlayerInstance): string {
  const name = WereName(WereModeValue(inst))!.toUpperCase();
  return inst.hasTag('playerghost') ? `${name}GHOST` : name;
}

/** Lua 130-135. Not ported: LunarBuildup, as no hail builds up. */
const BEAVER_LMB_ACTIONS = ['CHOP', 'MINE', 'DIG'] as const;

/** Lua 147-149: `local function CannotExamine`. */
function CannotExamine(): boolean {
  return false;
}

// Not ported (Lua 151-161): BeaverActionString, as the action hint names no character's own strings.
// Not ported (Lua 163-201): GetBeaverAction and BeaverActionButton, as there is no action button (space).
//   for i, v in ipairs(BEAVER_LMB_ACTIONS) do
//       if target:HasTag(v.."_workable") then
//           return not target:HasTag("sign") and ACTIONS[v] or nil
//       end
//   end

/** SortActionList({ ACTIONS[action] }, target, nil) */
const SortActionList = (action: string): readonly string[] => [action];

/** Lua 203-211: `local function BeaverGetLMBActions`. */
function BeaverGetLMBActions(target: PrefabInstance): readonly string[] | undefined {
  for (const v of BEAVER_LMB_ACTIONS) {
    if (target.hasTag(`${v}_workable`)) {
      return target.hasTag('sign') ? undefined : SortActionList(v);
    }
  }
  return undefined;
}

/** Lua 213-232: `local function BeaverLeftClickPicker`. Not ported: LunarBuildup, CONTROL_FORCE_ATTACK and planks. */
const BeaverLeftClickPicker: ClickOverride = (inst, target) => {
  if (target !== undefined && target !== inst) {
    if ((inst as PlayerInstance).components.combat!.CanTarget(target as CombatInst)) {
      return target.hasTag('player') ? undefined : SortActionList('ATTACK');
    }
    return BeaverGetLMBActions(target);
  }
  return undefined;
};

/** Lua 234-261: `local function BeaverRightClickPicker`. Not ported: planks, LunarBuildup and beaver_epic. */
const BeaverRightClickPicker: ClickOverride = (inst, target) => {
  if (target !== undefined && target !== inst) {
    if (target.hasTag('HAMMER_workable')) {
      return SortActionList('HAMMER');
    }
    if (target.hasTag('DIG_workable') && target.hasTag('sign')) {
      return SortActionList('DIG');
    }
  }
  return undefined;
};

// Not ported (Lua 263-273): BeaverAndGoosePointSpecialActions, as USE_WEREFORM_SKILL needs the skill tree.

/** Lua 275-290: `local function MooseLeftClickPicker`. Not ported: CONTROL_FORCE_ATTACK and planks. */
const MooseLeftClickPicker: ClickOverride = (inst, target) =>
  target !== undefined &&
  target !== inst &&
  (inst as PlayerInstance).components.combat!.CanTarget(target as CombatInst) &&
  !target.hasTag('player')
    ? SortActionList('ATTACK')
    : undefined;

/** Lua 292-305: `local function MooseRightClickPicker`. Not ported: planks and controllers. */
const MooseRightClickPicker: ClickOverride = (inst, target) => (target !== inst ? SortActionList('TACKLE') : undefined);

// Lua 307-309: MoosePointSpecialActions offers TACKLE on the ground, which the right click override does already.
// Not ported (Lua 311-320): GooseActionString and GooseRightClickPicker, whose USE_WEREFORM_SKILL needs the skill tree.

/** Lua 322-323: `local function Empty`. */
const Empty: ClickOverride = () => undefined;

// Not ported (Lua 325-365): ReticuleTargetFn, ReticuleUpdatePositionFn and EnableReticule, a controller's reticule.

/** Lua 367-413: `local function SetWereActions`. Not ported: ActionStringOverride and actionbuttonoverride, as above. */
function SetWereActions(inst: PlayerInstance, mode: WereMode): void {
  inst.clickoverrides =
    mode === WEREMODES.BEAVER
      ? { left: BeaverLeftClickPicker, right: BeaverRightClickPicker }
      : mode === WEREMODES.MOOSE
        ? { left: MooseLeftClickPicker, right: MooseRightClickPicker }
        : mode === WEREMODES.GOOSE
          ? { left: Empty, right: Empty }
          : undefined;
}

/** Lua 415-421: `local function SetWereVision`. */
function SetWereVision(inst: PlayerInstance, mode: WereMode): void {
  if (IsWereMode(mode)) {
    inst.components.playervision!.PushForcedNightVision(inst, 2, BEAVERVISION_COLOURCUBES, false);
  } else {
    inst.components.playervision!.PopForcedNightVision(inst);
  }
}

/**
 * Lua 423-469: the music of SetWereMode. The badge and the overlay follow inst.weremode in the front end, and the rest is
 * the client's own copy of what the forms set.
 */
function SetWereMode(inst: PlayerInstance, mode: WereMode): void {
  const { TheFocalPoint } = inst.worldServices ?? {};
  if (IsWereMode(mode)) {
    // Lua 425-433
    TheWorld.PushEvent('enabledynamicmusic', false);
    if (TheFocalPoint && !TheFocalPoint.SoundEmitter.PlayingSound('beavermusic')) {
      TheFocalPoint.SoundEmitter.PlaySound(
        mode === WEREMODES.BEAVER
          ? 'dontstarve/music/music_hoedown'
          : mode === WEREMODES.MOOSE
            ? 'dontstarve/music/music_hoedown_moose'
            : 'dontstarve/music/music_hoedown_goose',
        'beavermusic',
      );
    }
  } else {
    // Lua 452-453
    TheWorld.PushEvent('enabledynamicmusic', true);
    TheFocalPoint?.SoundEmitter.KillSound('beavermusic');
  }
}

/** Lua 557-575: `local function OnPlayerActivated`; its stop is OnPlayerDeactivated (548-555). */
function OnPlayerActivated(inst: PlayerInstance): () => void {
  const stops: (() => void)[] = [];
  const weremode = watchSignal(inst.weremode, stop => stops.push(stop));
  // OnWereModeDirty (481-485), called at once and as the mode changes.
  stops.push(createEffect(() => SetWereMode(inst, weremode.get() as WereMode)));
  return () => {
    stops.splice(0).forEach(stop => stop());
    // Lua 554
    inst.worldServices?.TheFocalPoint?.SoundEmitter.KillSound('beavermusic');
  };
}

// Not ported (Lua 487-546): the flying camera and the moose's smash shake, which only skills start.
// Not ported (Lua 579-601): the deprecated GetBeaverness and IsBeaverStarving, and the replica's GetWereness and
// GetWerenessDrainRate; the badge reads the component.

/** Lua 603-608: `local function CanShaveTest`. */
const CanShaveTest: BeardTest = (inst, doer) => (inst === doer ? { ok: false, reason: 'REFUSE' } : { ok: false });

/** Lua 610-612: `local function OnResetBeard`. */
function OnResetBeard(inst: PlayerInstance): void {
  inst.components.beard!.SetBits(IsWereMode(WereModeValue(inst)) ? 0 : WOODIE_CONFIG.beardBits);
}

/** Lua 614-616: `local function WereSanityFn`. */
function WereSanityFn(): number {
  return TUNING.WERE_SANITY_PENALTY;
}

/** Lua 618-620: `local function beaverbonusdamagefn`. */
function beaverbonusdamagefn(_inst: unknown, target: { hasTag(tag: string): boolean }): number {
  return target.hasTag('tree') || target.hasTag('beaverchewable') ? TUNING.BEAVER_WOOD_DAMAGE : 0;
}

/** Lua 622-631: `local function OnGooseRunningOver`. */
function OnGooseRunningOver(inst: PlayerInstance): void {
  if ((inst._gooserunninglevel ?? 0) > 1) {
    inst._gooserunninglevel! -= 1;
    inst._gooserunning = inst.DoTaskInTime(TUNING.WEREGOOSE_RUN_DRAIN_TIME_DURATION, () => OnGooseRunningOver(inst));
  } else {
    inst._gooserunning = undefined;
    inst._gooserunninglevel = undefined;
  }
  inst.components.wereness!.SetDrainRate(CalculateWerenessDrainRate(inst, WEREMODES.GOOSE, isfullmoon()));
}

/** Lua 633-673: `local function CalculateWerenessDrainRate`. Not ported: the weremeter skills. */
function CalculateWerenessDrainRate(inst: PlayerInstance, mode: WereMode, isfullmoon: boolean): number {
  let t: number = isfullmoon ? TUNING.WERE_FULLMOON_DRAIN_TIME_MULTIPLIER : 1;
  if (mode === WEREMODES.BEAVER) {
    // Lua 642-647
    t *= TUNING.BEAVER_DRAIN_TIME;
    if (inst._beaverworkinglevel !== undefined) {
      t *=
        inst._beaverworkinglevel > 1
          ? TUNING.BEAVER_WORKING_DRAIN_TIME_MULTIPLIER2
          : TUNING.BEAVER_WORKING_DRAIN_TIME_MULTIPLIER1;
    }
  } else if (mode === WEREMODES.MOOSE) {
    // Lua 648-653
    t *= TUNING.WEREMOOSE_DRAIN_TIME;
    if (inst._moosefightinglevel !== undefined) {
      t *=
        inst._moosefightinglevel > 1
          ? TUNING.WEREMOOSE_FIGHTING_DRAIN_TIME_MULTIPLIER2
          : TUNING.WEREMOOSE_FIGHTING_DRAIN_TIME_MULTIPLIER1;
    }
  } else {
    // Lua 654-667. Not ported: flying.
    t *= TUNING.WEREGOOSE_DRAIN_TIME;
    if (inst.sg.hasStateTag('moving')) {
      inst._gooserunning?.Cancel();
      inst._gooserunning = inst.DoTaskInTime(TUNING.WEREGOOSE_RUN_DRAIN_TIME_DURATION, () => OnGooseRunningOver(inst));
      inst._gooserunninglevel = 2;
    }
    if (inst._gooserunninglevel !== undefined) {
      t *=
        inst._gooserunninglevel > 1
          ? TUNING.WEREGOOSE_RUN_DRAIN_TIME_MULTIPLIER2
          : TUNING.WEREGOOSE_RUN_DRAIN_TIME_MULTIPLIER1;
    }
  }
  return -100 / t;
}

/** Lua 677-679: `local function IsLucy`. */
function IsLucy(item: { readonly prefab: string }): boolean {
  return item.prefab === 'lucy';
}

/** Lua 681-705: `local function onworked`. */
function onworked(inst: PlayerInstance, data: { readonly target?: unknown }): void {
  // Lua 682-684
  const target = data.target as PrefabInstance | undefined;
  if (target?.components.workable?.GetWorkAction() !== 'CHOP') {
    return;
  }
  // Lua 685-686
  const inventory = inst.components.inventory!;
  const equipitem = inventory.GetEquippedItem('hand');
  if (!equipitem?.hasTag('possessable_axe')) {
    return;
  }
  // Lua 687-688. Don't make Lucy if we already have one.
  const itemuses = equipitem.components.finiteuses?.uses.value;
  if ((itemuses !== undefined && itemuses <= 0) || inventory.FindItem(IsLucy) !== null) {
    return;
  }
  // Lua 690-694
  const lucy = SpawnPrefab('lucy') as ItemEntity;
  if (!lucy) {
    return;
  }
  const possessedaxe = lucy.components.possessedaxe!;
  possessedaxe.revert_prefab = equipitem.prefab;
  possessedaxe.revert_uses = itemuses;
  equipitem.remove();
  inventory.Equip(lucy);
  // Lua 695-701
  if (possessedaxe.transform_fx !== undefined) {
    SpawnPrefab(possessedaxe.transform_fx, inst.getPosition())
      ?.AddFollower()
      .FollowSymbol(inst, 'swap_object', 50, -25, 0);
  }
}

/** Lua 707-731: `local function OnIsFullmoon`. Not ported: player_lunar_aligned, a skill's tag. */
function OnIsFullmoon(inst: PlayerInstance, isfullmoon: boolean): void {
  const wereness = inst.components.wereness!;
  if (!isfullmoon) {
    // Lua 711-717
    inst.fullmoontriggered = undefined;
    if (wereness.GetWereMode() === 'fullmoon') {
      wereness.SetWereMode(undefined);
      if (!IsWereMode(WereModeValue(inst))) {
        wereness.SetPercent(0, true);
      }
    }
  } else if (!inst.fullmoontriggered) {
    if (wereness.GetPercent() > 0) {
      // Lua 720-721
      wereness.SetPercent(1);
    } else {
      // Lua 723-727
      inst.fullmoontriggered = true;
      wereness.SetWereMode('fullmoon');
      wereness.SetPercent(1, true);
      wereness.StartDraining();
    }
  }
  // Lua 730-732
  if (IsWereMode(WereModeValue(inst))) {
    wereness.SetDrainRate(CalculateWerenessDrainRate(inst, WereModeValue(inst), isfullmoon));
  }
}

/** How far, in DST units, the shore is looked for. */
const SHORE_SEARCH = 200;

/** Puts him on the nearest ground when he stands over water. */
function ReturnToShore(inst: PlayerInstance): void {
  if (!inst.IsOverWater()) {
    return;
  }
  const { x, z } = inst.getPosition();
  for (let radius = 1; radius <= SHORE_SEARCH; radius++) {
    const found = FindValidPositionByFan(0, dstUnitsToWorld(radius), 8 + radius, offset =>
      TheWorld.Map.IsVisualGroundAtPoint(x + offset.x, 0, z + offset.z),
    );
    if (found) {
      Teleport(inst, new Vector3(x + found.offset.x, 0, z + found.offset.z));
      return;
    }
  }
}

/**
 * Lua 737-767: `local function SetWereDrowning`. The collision mask keeps players off the water, so without a drownable
 * component `_overwater` stands for its `enabled == false`.
 */
function SetWereDrowning(inst: PlayerInstance, mode: WereMode): void {
  if (mode === WEREMODES.GOOSE && !TheWorld.HasTag('cave')) {
    if (!inst._overwater) {
      inst._overwater = true;
      inst.physics.SetCollisionMask(
        COLLISION.GROUND,
        COLLISION.OBSTACLES,
        COLLISION.SMALLOBSTACLES,
        COLLISION.CHARACTERS,
        COLLISION.GIANTS,
      );
    }
  } else if (inst._overwater) {
    inst._overwater = false;
    if (!inst.hasTag('playerghost')) {
      inst.physics.SetCollisionMask(
        COLLISION.WORLD,
        COLLISION.OBSTACLES,
        COLLISION.SMALLOBSTACLES,
        COLLISION.CHARACTERS,
        COLLISION.GIANTS,
      );
      // drownable:OnUpdate then sinks him, and washes him ashore. Not ported: sinking, its damage and its -100 wereness
      // (Lua 1566-1574); he is put ashore at once.
      ReturnToShore(inst);
    }
  }
}

/** Lua 769-782: `local function SetWereRunner`. */
function SetWereRunner(inst: PlayerInstance, mode: WereMode): void {
  if (mode === WEREMODES.GOOSE) {
    inst._gooserunning?.Cancel();
    inst._gooserunning = inst.DoTaskInTime(TUNING.WEREGOOSE_RUN_DRAIN_TIME_DURATION, () => OnGooseRunningOver(inst));
    inst._gooserunninglevel = 2;
    inst.components.wereness!.SetDrainRate(CalculateWerenessDrainRate(inst, WEREMODES.GOOSE, isfullmoon()));
  } else if (inst._gooserunning !== undefined) {
    inst._gooserunning.Cancel();
    inst._gooserunning = undefined;
    inst._gooserunninglevel = undefined;
  }
}

/** Lua 786-795: `local function OnBeaverWorkingOver`. */
function OnBeaverWorkingOver(inst: PlayerInstance): void {
  if ((inst._beaverworkinglevel ?? 0) > 1) {
    inst._beaverworkinglevel! -= 1;
    inst._beaverworking = inst.DoTaskInTime(TUNING.BEAVER_WORKING_DRAIN_TIME_DURATION, OnBeaverWorkingOver);
  } else {
    inst._beaverworking = undefined;
    inst._beaverworkinglevel = undefined;
  }
  inst.components.wereness!.SetDrainRate(CalculateWerenessDrainRate(inst, WEREMODES.BEAVER, isfullmoon()));
}

/** Lua 797-804: `local function OnBeaverWorking`. */
function OnBeaverWorking(inst: PlayerInstance): void {
  inst._beaverworking?.Cancel();
  inst._beaverworking = inst.DoTaskInTime(TUNING.BEAVER_WORKING_DRAIN_TIME_DURATION, OnBeaverWorkingOver);
  inst._beaverworkinglevel = 2;
  inst.components.wereness!.SetDrainRate(CalculateWerenessDrainRate(inst, WEREMODES.BEAVER, isfullmoon()));
}

/** Lua 806-810: `local function OnBeaverFighting`. */
function OnBeaverFighting(inst: PlayerInstance, data: { readonly target?: unknown } | undefined): void {
  if (data?.target !== undefined) {
    OnBeaverWorking(inst);
  }
}

// Lua 812-816 OnBeaverOnMissOther differs from OnBeaverFighting only while tail slapping, a skill.
// Not ported (Lua 818-831): SetUpGroundPounder and the beaver's groundpounder, which only UseWereFormSkill pounds.

/** Lua 833-880: `local function SetWereWorker`. */
function SetWereWorker(inst: PlayerInstance, mode: WereMode): void {
  // Lua 834
  inst.RemoveEventCallback('working', onworked);
  if (mode === WEREMODES.BEAVER) {
    // Not ported (Lua 837-839, 842-845): the recoilimmune, mining and chopping skills.
    if (inst.components.worker === undefined) {
      // Lua 847-851
      const worker = addComponent(inst, 'worker', Worker);
      for (const [action, amount] of Object.entries(FORMS.beaver.workActions)) {
        worker.SetAction(action as WorkAction, amount);
      }
      // Lua 852-855
      inst.ListenForEvent('working', OnBeaverWorking);
      inst.ListenForEvent('onattackother', OnBeaverFighting);
      inst.ListenForEvent('onmissother', OnBeaverFighting);
      OnBeaverWorking(inst);
    }
  } else {
    // Lua 861-871
    if (inst.components.worker !== undefined) {
      removeComponent(inst, 'worker');
      inst.RemoveEventCallback('working', OnBeaverWorking);
      inst.RemoveEventCallback('onattackother', OnBeaverFighting);
      inst.RemoveEventCallback('onmissother', OnBeaverFighting);
      inst._beaverworking?.Cancel();
      inst._beaverworking = undefined;
      inst._beaverworkinglevel = undefined;
    }
    // Lua 876-878
    if (mode === WEREMODES.NONE && !inst.hasTag('playerghost')) {
      inst.ListenForEvent('working', onworked);
    }
  }
}

/** Lua 884-893: `local function OnMooseFightingOver`. */
function OnMooseFightingOver(inst: PlayerInstance): void {
  if ((inst._moosefightinglevel ?? 0) > 1) {
    inst._moosefightinglevel! -= 1;
    inst._moosefighting = inst.DoTaskInTime(TUNING.WEREMOOSE_FIGHTING_DRAIN_TIME_DURATION, OnMooseFightingOver);
  } else {
    inst._moosefighting = undefined;
    inst._moosefightinglevel = undefined;
  }
  inst.components.wereness!.SetDrainRate(CalculateWerenessDrainRate(inst, WEREMODES.MOOSE, isfullmoon()));
}

/** Lua 895-902: `local function ResetMooseFightingLevel`. */
function ResetMooseFightingLevel(inst: PlayerInstance): void {
  inst._moosefighting?.Cancel();
  inst._moosefighting = inst.DoTaskInTime(TUNING.WEREMOOSE_FIGHTING_DRAIN_TIME_DURATION, OnMooseFightingOver);
  inst._moosefightinglevel = 2;
  inst.components.wereness!.SetDrainRate(CalculateWerenessDrainRate(inst, WEREMODES.MOOSE, isfullmoon()));
}

/** Lua 904-908: `local function OnMooseFighting`. */
function OnMooseFighting(
  inst: PlayerInstance,
  data: { readonly target?: unknown; readonly attacker?: unknown } | undefined,
): void {
  if (data?.target !== undefined || data?.attacker !== undefined) {
    ResetMooseFightingLevel(inst);
  }
}

/** Lua 917-964: `local function SetWereFighter`. Not ported: the skills' regeneration, planar defence and attackdodger. */
function SetWereFighter(inst: PlayerInstance, mode: WereMode): void {
  for (const event of ['onattackother', 'onmissother', 'attacked', 'blocked'] as const) {
    // Lua 918-921, 929-932
    inst.RemoveEventCallback(event, OnMooseFighting);
    if (mode === WEREMODES.MOOSE) {
      inst.ListenForEvent(event, OnMooseFighting);
    }
  }
  if (mode === WEREMODES.MOOSE) {
    // Lua 933
    ResetMooseFightingLevel(inst);
  } else if (inst._moosefighting !== undefined) {
    // Lua 955-960
    inst._moosefighting.Cancel();
    inst._moosefighting = undefined;
    inst._moosefightinglevel = undefined;
  }
}

/** Lua 969-984. This port has no run_start and run_stop. */
const GOOSE_STATES: ReadonlySet<string> = new Set(['idle', 'walk', 'run']);

/** Lua 986-990: `local function DoRipple`. */
function DoRipple(inst: PlayerInstance): void {
  if (inst.IsOverWater()) {
    SpawnPrefab(Math.random() < 0.5 ? 'weregoose_ripple1' : 'weregoose_ripple2', inst.getPosition());
  }
}

/** Lua 992-1019: `local function OnNewGooseState`. */
function OnNewGooseState(inst: PlayerInstance, data: { readonly statename?: string }): void {
  const statename = data.statename ?? '';
  // Lua 999
  if (!GOOSE_STATES.has(statename) || inst.components.grogginess?.isgroggy) {
    inst.SoundEmitter.KillSound('flap');
    inst.gooserippletask ??= inst.DoPeriodicTask(0.7, () => DoRipple(inst), FRAMES);
  } else {
    if (!inst.SoundEmitter.PlayingSound('flap')) {
      inst.SoundEmitter.PlaySound('dontstarve/characters/woodie/goose/flap', 'flap');
    }
    inst.gooserippletask?.Cancel();
    inst.gooserippletask = undefined;
  }
  if (!GOOSE_STATES.has(statename)) {
    inst.SoundEmitter.KillSound('honk');
  } else if (!inst.SoundEmitter.PlayingSound('honk')) {
    inst.SoundEmitter.PlaySound('dontstarve/characters/woodie/goose/honk_LP', 'honk');
  }
}

/** Lua 1021-1043: `local function SetWereSounds`. */
function SetWereSounds(inst: PlayerInstance, mode: WereMode): void {
  inst.RemoveEventCallback('newstate', OnNewGooseState);
  if (mode === WEREMODES.GOOSE) {
    inst.ListenForEvent('newstate', OnNewGooseState);
    OnNewGooseState(inst, { statename: inst.sg.stateName });
  } else {
    inst.SoundEmitter.KillSound('flap');
    inst.SoundEmitter.KillSound('honk');
    inst.gooserippletask?.Cancel();
    inst.gooserippletask = undefined;
  }
  const name = WereName(mode);
  const form: { readonly hurtSound?: SoundEventPath; readonly deathSound?: SoundEventPath } | undefined =
    name && FORMS[name];
  inst.hurtsoundoverride = form?.hurtSound;
  inst.deathsoundoverride = form?.deathSound;
}

/** Lua 1047-1078: `local function ChangeWereModeValue`. Not ported: the network's user flags. */
function ChangeWereModeValue(inst: PlayerInstance, newmode: WereMode): void {
  const mode = WereModeValue(inst);
  if (mode === newmode) {
    return;
  }
  if (IsWereMode(mode)) {
    if (!IsWereMode(newmode)) {
      inst.removeTag('wereplayer');
    }
    inst.removeTag(WereTag(mode));
  } else {
    inst.addTag('wereplayer');
  }
  inst.weremode.set(newmode);
  if (IsWereMode(newmode)) {
    inst.addTag(WereTag(newmode));
    inst.overrideskinmode = `were${WereName(newmode)}_skin`;
    inst.overrideghostskinmode = `ghost_${inst.overrideskinmode}`;
    inst.PushEvent('startwereplayer');
  } else {
    inst.overrideskinmode = undefined;
    inst.overrideghostskinmode = undefined;
    inst.PushEvent('stopwereplayer');
  }
}

/** Lua 1082-1112: SKIN_MODE_DATA. Not ported: freezelevel, as players do not freeze. */
interface SkinModeData {
  readonly bank: string;
  readonly facings: 4 | 8;
  readonly shadow: readonly [number, number];
  readonly debuffsymbol?: readonly [string, number, number, number];
}
function GetSkinModeData(skinmode: string): SkinModeData {
  const form = Object.values(FORMS).find(form => form.skinMode === skinmode);
  if (form) {
    return { bank: form.bank, facings: form.facings, shadow: form.shadow, debuffsymbol: form.debuffSymbol };
  }
  return skinmode === 'normal_skin'
    ? { bank: 'wilson', facings: 4, shadow: [1.3, 0.6], debuffsymbol: HUMAN.debuffSymbol }
    : { bank: 'ghost', facings: 4, shadow: [1.3, 0.6] };
}

/** Lua 1114-1116: `local function CustomSetShadowForSkinMode`. */
function CustomSetShadowForSkinMode(inst: PlayerInstance, skinmode: string): void {
  inst.DynamicShadow?.SetSize(...GetSkinModeData(skinmode).shadow);
}

/** Lua 1118-1120: `local function CustomSetDebuffSymbolForSkinMode`. */
function CustomSetDebuffSymbolForSkinMode(inst: PlayerInstance, skinmode: string): void {
  inst.components.debuffable?.SetFollowSymbol(...GetSkinModeData(skinmode).debuffsymbol!);
}

/** Lua 1122-1141: `local function CustomSetSkinMode`. SetSkinMode takes the clothing off a form that wears none. */
function CustomSetSkinMode(inst: PlayerInstance, skinmode: string): void {
  const data = GetSkinModeData(skinmode);
  inst.AnimState.SetBank(data.bank);
  inst.components.skinner!.SetSkinMode(skinmode, skinmode === 'normal_skin' ? 'wilson' : undefined);
  inst.DynamicShadow?.SetSize(...data.shadow);
  if (data.debuffsymbol !== undefined) {
    inst.components.debuffable?.SetFollowSymbol(...data.debuffsymbol);
  }
  if (data.facings === 8) {
    inst.SetEightFaced();
  } else {
    inst.SetFourFaced();
  }
}

// Not ported (Lua 1143-1183): UpdateShadowDominanceState and RecalculateWereformSpeed, which only skills change.

/** Lua 1185-1244: `local function onbecamehuman`. */
function onbecamehuman(inst: PlayerInstance): void {
  const { combat, health, hunger, inspectable, locomotor, moisture, sanity, talker, wereeater, wereness } =
    inst.components;
  // Lua 1186-1192
  if (inst.sg === undefined) {
    CustomSetDebuffSymbolForSkinMode(inst, 'normal_skin');
  } else if (!inst.sg.hasStateTag('ghostbuild')) {
    CustomSetSkinMode(inst, 'normal_skin');
  }
  // Lua 1194-1200
  inst.minimap.SetIcon(HUMAN.minimapIcon);
  locomotor!.runspeed = dstUnitsToWorld(HUMAN.runSpeed);
  combat!.SetDefaultDamage(HUMAN.damage);
  combat!.bonusdamagefn = undefined;
  health.SetAbsorptionAmount(HUMAN.absorption);
  sanity.custom_rate_fn = undefined;
  // Lua 1202-1208
  hunger.Resume();
  if (IsWereMode(WereModeValue(inst))) {
    hunger.SetPercent(0, true);
  }
  // Lua 1211-1212
  moisture?.SetInherentWaterproofness(HUMAN.waterproofness);
  talker?.StopIgnoringAll('becamewere');
  // Lua 1215-1216
  SetInherentInsulation(inst, 0);
  // Not ported (Lua 1201, 1209-1210, 1213-1214, 1217): pinnable, catcher, the storm and miasma watchers and
  // carefulwalker, which players lack.
  // Lua 1218-1219
  wereeater!.ResetFoodMemory();
  wereness!.StopDraining();
  // Lua 1221-1226
  if (inst.hasgetwerestatus) {
    inspectable!.getstatus = inst._getstatus;
    inst._getstatus = undefined;
    inst.hasgetwerestatus = false;
  }
  inst.CanExamine = undefined;
  // Lua 1232-1240
  SetWere(inst, WEREMODES.NONE);
  ChangeWereModeValue(inst, WEREMODES.NONE);
  OnResetBeard(inst);
}

/** tuning.lua INSULATION_LARGE. */
const INSULATION_LARGE = 240;
function SetInherentInsulation(inst: PlayerInstance, insulation: number): void {
  const temperature = inst.components.temperature!;
  temperature.inherentinsulation = insulation;
  temperature.inherentsummerinsulation = insulation;
}

/** The SetWere* calls the turns and onbecameghost share (Lua 1232-1238, 1289-1295, 1347-1353, 1405-1411, 1513-1519). */
function SetWere(inst: PlayerInstance, mode: WereMode): void {
  SetWereDrowning(inst, mode);
  SetWereRunner(inst, mode);
  SetWereWorker(inst, mode);
  SetWereFighter(inst, mode);
  SetWereActions(inst, mode);
  SetWereSounds(inst, mode);
  SetWereVision(inst, mode);
}

/** What onbecamebeaver, onbecamemoose and onbecamegoose share after the skin (Lua 1251-1302, 1309-1360, 1367-1418). */
function onbecamewere(inst: PlayerInstance, mode: Exclude<WereMode, 0>): void {
  const { combat, health, hunger, inspectable, locomotor, moisture, sanity, talker, wereeater, wereness } =
    inst.components;
  const form = FORMS[WereName(mode)!];
  inst.minimap.SetIcon(form.minimapIcon);
  locomotor!.runspeed = dstUnitsToWorld(form.runSpeed);
  combat!.SetDefaultDamage(form.damage);
  combat!.bonusdamagefn = mode === WEREMODES.BEAVER ? beaverbonusdamagefn : undefined;
  health.SetAbsorptionAmount(form.absorption);
  sanity.custom_rate_fn = WereSanityFn;
  if (hunger.IsStarving()) {
    hunger.SetPercent(0.001, true);
  }
  hunger.Pause();
  moisture?.SetInherentWaterproofness(form.waterproofness);
  talker?.IgnoreAll('becamewere');
  // Lua 1271-1272, 1329-1330, 1387-1388
  SetInherentInsulation(inst, INSULATION_LARGE);
  // Not ported: pinnable, catcher, the storm and miasma watchers and carefulwalker, as in onbecamehuman.
  wereeater!.ResetFoodMemory();
  wereness!.SetDrainRate(CalculateWerenessDrainRate(inst, mode, isfullmoon()));
  wereness!.StartDraining();
  wereness!.SetWereMode(undefined);
  if (!inst.hasgetwerestatus && inspectable) {
    inst._getstatus = inspectable.getstatus;
    inspectable.getstatus = () => GetWereStatus(inst);
    inst.hasgetwerestatus = true;
  }
  inst.CanExamine = CannotExamine;
  SetWere(inst, mode);
  ChangeWereModeValue(inst, mode);
  OnResetBeard(inst);
}

/** Lua 1246-1302: `local function onbecamebeaver`. */
function onbecamebeaver(inst: PlayerInstance): void {
  if (!inst.sg.hasStateTag('ghostbuild')) {
    CustomSetSkinMode(inst, 'werebeaver_skin');
  }
  onbecamewere(inst, WEREMODES.BEAVER);
}

/** Lua 1304-1360: `local function onbecamemoose`. */
function onbecamemoose(inst: PlayerInstance): void {
  if (!inst.sg.hasAnyStateTag('ghostbuild', 'transform')) {
    CustomSetSkinMode(inst, 'weremoose_skin');
  }
  onbecamewere(inst, WEREMODES.MOOSE);
}

/** Lua 1362-1418: `local function onbecamegoose`. */
function onbecamegoose(inst: PlayerInstance): void {
  if (!inst.sg.hasStateTag('ghostbuild')) {
    CustomSetSkinMode(inst, 'weregoose_skin');
  }
  onbecamewere(inst, WEREMODES.GOOSE);
}

const onbecame = { beaver: onbecamebeaver, moose: onbecamemoose, goose: onbecamegoose } as const;
/** The turn's cb as SGwilson calls it, on this same player. */
const Callback = (inst: PlayerInstance, fn: (inst: PlayerInstance) => void) => (_: WilsonStateInst) => fn(inst);

/** Lua 1420-1455: `local function onwerenesschange`. */
function onwerenesschange(inst: PlayerInstance): void {
  const { health, wereness } = inst.components;
  if (inst.sg.hasAnyStateTag('nomorph', 'silentmorph') || inst.hasTag('playerghost') || health.IsDead()) {
    return;
  }
  const current = WereName(WereModeValue(inst));
  if (current !== undefined) {
    // Lua 1427-1429
    if (wereness!.GetPercent() <= 0) {
      inst.PushEvent('transform_person', { mode: current, cb: Callback(inst, onbecamehuman) });
    }
  } else if (wereness!.GetPercent() > 0) {
    // Lua 1431
    const weremode = wereness!.GetWereMode();
    if (weremode === undefined) {
      return;
    }
    let mode: WereModeName;
    if (weremode !== 'fullmoon') {
      mode = weremode as WereModeName;
    } else if (isfullmoon()) {
      mode = WEREMODE_NAMES[Math.floor(Math.random() * WEREMODE_NAMES.length)];
    } else {
      // Lua 1438-1442
      wereness!.SetWereMode(undefined);
      wereness!.SetPercent(0, true);
      return;
    }
    // Lua 1444-1451
    inst.PushEvent('transform_wereplayer', { mode, cb: Callback(inst, onbecame[mode]) });
  }
}

/** Lua 1457-1468: `local function onnewstate`. */
function onnewstate(inst: PlayerInstance): void {
  if (inst._wasnomorph !== inst.sg.hasAnyStateTag('nomorph', 'silentmorph')) {
    inst._wasnomorph = !inst._wasnomorph;
    if (!inst._wasnomorph) {
      onwerenesschange(inst);
    }
  }
  const mode = WereModeValue(inst);
  if (IsWereMode(mode)) {
    inst.components.wereness!.SetDrainRate(CalculateWerenessDrainRate(inst, mode, isfullmoon()));
  }
}

/** inst:WatchWorldState("isfullmoon", OnIsFullmoon): calls it as the state changes, until the returned stop. */
function WatchFullmoon(inst: PlayerInstance): () => void {
  const stops: (() => void)[] = [];
  const clock = watchSignal(clockstate, stop => stops.push(stop));
  const moon = watchSignal(moonphasestate, stop => stops.push(stop));
  const state = createMemo(() => clock.get().phase === 'night' && moon.get() === 'full');
  let previous = state.value;
  stops.push(
    createEffect(() => {
      const next = state.get();
      if (next !== previous) {
        previous = next;
        OnIsFullmoon(inst, next);
      }
    }),
    () => state.dispose(),
  );
  return () => stops.splice(0).forEach(stop => stop());
}

/** Lua 1470-1495: `local function onrespawnedfromghost`. */
function onrespawnedfromghost(inst: PlayerInstance, _data?: unknown, nofullmoontest?: boolean): void {
  // Lua 1471-1476
  if (inst.stopwatchingfullmoon === undefined) {
    inst._wasnomorph = inst.sg?.hasAnyStateTag('nomorph', 'silentmorph') ?? false;
    inst.ListenForEvent('werenessdelta', onwerenesschange);
    inst.ListenForEvent('newstate', onnewstate);
    inst.stopwatchingfullmoon = WatchFullmoon(inst);
  }
  // Lua 1478-1489
  const name = WereName(WereModeValue(inst));
  if (name !== undefined) {
    inst.components.inventory?.Close();
    onbecame[name](inst);
  } else {
    onbecamehuman(inst);
  }
  // Lua 1491-1494
  if (!nofullmoontest) {
    OnIsFullmoon(inst, isfullmoon());
  }
}

/** Lua 1497-1520: `local function onbecameghost`. */
function onbecameghost(inst: PlayerInstance): void {
  const { wereeater, wereness } = inst.components;
  const name = WereName(WereModeValue(inst));
  if (name === undefined) {
    // clear any queued transformations
    wereness!.SetPercent(0, true);
  } else {
    CustomSetSkinMode(inst, `ghost_were${name}_skin`);
  }
  wereeater!.ResetFoodMemory();
  wereness!.StopDraining();
  wereness!.SetWereMode(undefined);
  // Lua 1506-1511
  if (inst.stopwatchingfullmoon !== undefined) {
    inst._wasnomorph = undefined;
    inst.RemoveEventCallback('werenessdelta', onwerenesschange);
    inst.RemoveEventCallback('newstate', onnewstate);
    inst.stopwatchingfullmoon();
    inst.stopwatchingfullmoon = undefined;
  }
  SetWere(inst, WEREMODES.NONE);
}

/** Lua 1525-1534: `local function OnForceTransform`. */
function OnForceTransform(inst: PlayerInstance, weremode?: string): void {
  const mode = weremode === undefined ? WEREMODES.NONE : WereModeOf(weremode);
  const { wereness } = inst.components;
  wereness!.SetWereMode(WereName(mode) ?? WEREMODE_NAMES[Math.floor(Math.random() * WEREMODE_NAMES.length)]);
  wereness!.SetPercent(1, true);
}

/** Lua 1538-1544: `local function OnTackleStart`. */
function OnTackleStart(inst: PlayerInstance): boolean | undefined {
  if (inst.sg.stateName === 'tackle_pre') {
    inst.sg.statemem.tackling = true;
    inst.sg.goToState('tackle_start');
    return true;
  }
  return undefined;
}

/** Lua 1546-1566: `local function OnTackleCollide`. */
function OnTackleCollide(inst: PlayerInstance, other: PrefabInstance): void {
  const pos = inst.getPosition();
  const pos1 = other.getPosition();
  // Lua 1549-1550, whose r is in DST units.
  const dstRadius = other.getPhysicsRadius(dstUnitsToWorld(0.5)) / dstUnitsToWorld(1);
  const r = dstRadius / (dstRadius + 1);
  SpawnPrefab('round_puff_fx_hi', new Vector3(pos1.x + (pos.x - pos1.x) * r, 0, pos1.z + (pos.z - pos1.z) * r));
  inst.SoundEmitter.PlaySound('dontstarve/characters/woodie/moose/bounce');
  inst.ShakeCamera('FULL', 0.6, 0.025, 0.4, other, dstUnitsToWorld(20));
  // Lua 1561-1564. Not ported: the woodie_curse_moose_1 skill, with which it is MOOSE_REDUCED_GROGGINESS.
  inst.components.grogginess?.SetPercent(0.99);
}

/** Lua 1562-1564: `local function OnTackleTrample`. */
function OnTackleTrample(_inst: PlayerInstance, other: PrefabInstance): void {
  const { x, y, z } = other.getPosition();
  SpawnPrefab(
    other.hasTag('largecreature') || other.hasTag('epic') ? 'round_puff_fx_lg' : 'round_puff_fx_sm',
    new Vector3(x, y, z),
  );
}

// Not ported (Lua 1566-1574): OnTakeDrowningDamage and GetDrowningDamageTunings, as nobody drowns.

/** Lua 1586-1616: `local function onpreload`. Not ported: islunnaraligned, a skill's tag. */
function onpreload(inst: PlayerInstance, data?: EntityPersistData & WoodiePersistData): void {
  if (data?.fullmoontriggered) {
    if (inst.fullmoontriggered) {
      inst.components.wereness!.SetWereMode(undefined);
      inst.components.wereness!.SetPercent(0, true);
    } else {
      inst.fullmoontriggered = true;
    }
  }
  const name = data?.isbeaver ? 'beaver' : data?.ismoose ? 'moose' : data?.isgoose ? 'goose' : undefined;
  if (name !== undefined) {
    onbecame[name](inst);
    inst.sg.goToState('idle');
  }
}

/** Lua 1618-1629: `local function onload`. */
function onload(inst: PlayerInstance): void {
  if (IsWereMode(WereModeValue(inst)) && !inst.hasTag('playerghost')) {
    inst.components.inventory?.Close();
    if (inst.components.wereness!.GetPercent() <= 0) {
      // under these conditions, we won't get a "werenessdelta" event on load
      onwerenesschange(inst);
    }
  }
  OnIsFullmoon(inst, isfullmoon());
}

/** woodie.lua onsave. */
export interface WoodiePersistData {
  isbeaver?: boolean;
  ismoose?: boolean;
  isgoose?: boolean;
  fullmoontriggered?: boolean;
}

/** Lua 1631-1639: `local function onsave`. */
function onsave(inst: PlayerInstance, data: EntityPersistData & WoodiePersistData): void {
  const name = WereName(WereModeValue(inst));
  if (name !== undefined) {
    data[`is${name}`] = true;
  }
  if (inst.fullmoontriggered) {
    data.fullmoontriggered = true;
  }
}

// Not ported (Lua 1643-1656): GetFrostyBreatherOffset, as players have no frostybreather.

/** Lua 1658-1661: `local function customidleanimfn`. */
function customidleanimfn(inst: PlayerInstance): string | undefined {
  return inst.components.inventory?.GetEquippedItem('hand')?.prefab === 'lucy' ? WOODIE_IDLE : undefined;
}
const WOODIE_IDLE = 'idle_woodie';

// Not ported (Lua 1665-1746): UseWereFormSkill, IsWerebeaver, IsWeremoose, IsWeregoose and the board carving, which only
// the skill tree uses.

/** inst.components.tackler's TheWorld.Map. */
function GetTacklerMap(): TacklerMap {
  return {
    IsAboveGroundAtPoint: point => TheWorld.Map.IsVisualGroundAtPoint(point.x, point.y, point.z),
    IsGroundTargetBlocked: () => false,
  };
}

/** Lua 1750-1801: `local function common_postinit`. */
function common_postinit(inst: PlayerInstance): void {
  // Lua 1751-1756, 1769
  for (const tag of WOODIE_CONFIG.tags) {
    inst.addTag(tag);
  }
  // Lua 1758-1760
  for (const build of WOODIE_CONFIG.overrideBuilds) {
    inst.AnimState.AddOverrideBuild(build);
  }
  for (const [symbol, build, source] of WOODIE_CONFIG.overrideSymbols) {
    inst.AnimState.OverrideSymbol(symbol, build, source);
  }
}

/** Lua 1803-1887: `local function master_postinit`. */
function master_postinit(inst: PlayerInstance): void {
  const { health, hunger, sanity } = inst.components;
  // Lua 1804-1806
  inst.starting_inventory = WOODIE_STARTING_INVENTORY;
  inst.customidleanim = () => customidleanimfn(inst);
  // Lua 1813-1815
  health.SetMaxHealth(WOODIE_CONFIG.health);
  hunger.SetMax(WOODIE_CONFIG.hunger);
  sanity.SetMax(WOODIE_CONFIG.sanity);

  // Lua 1819-1824. The beard does not grow, so it never drops a prize.
  const beard = addComponent(inst, 'beard', Beard, {
    secondsUntilNextDay: now => TOTAL_DAY_TIME - (now % TOTAL_DAY_TIME),
    spawnPrize: () => {},
  });
  beard.canshavetest = CanShaveTest;
  beard.onreset = () => OnResetBeard(inst);
  beard.EnableGrowth(false);
  OnResetBeard(inst);

  // Not ported (Lua 1826): foodaffinity, which no player has yet.
  //   inst.components.foodaffinity:AddPrefabAffinity("honeynuggets", TUNING.AFFINITY_15_CALORIES_LARGE)

  // Lua 1828-1831
  addComponent(inst, 'wereness', Wereness);
  addComponent(inst, 'wereeater', WereEater<PlayerInstance>).SetForceTransformFn(OnForceTransform);

  // Lua 1833-1843
  const { tackler: config } = WOODIE_CONFIG;
  const tackler = addComponent(inst, 'tackler', Tackler<PlayerInstance>, () => inst.rotation, GetTacklerMap);
  tackler.SetOnStartTackleFn(OnTackleStart);
  tackler.SetDistance(dstUnitsToWorld(config.distance));
  tackler.SetRadius(dstUnitsToWorld(config.radius));
  tackler.SetStructureDamageMultiplier(config.structureDamageMultiplier);
  for (const [action, amount] of Object.entries(config.workActions)) {
    tackler.AddWorkAction(action as WorkAction, amount);
  }
  tackler.SetOnCollideFn(OnTackleCollide);
  tackler.SetOnTrampleFn(OnTackleTrample);
  tackler.SetEdgeDistance(dstUnitsToWorld(config.edgeDistance));

  // Lua 1848-1850
  inst.CustomSetSkinMode = skinmode => CustomSetSkinMode(inst, skinmode);
  inst.CustomSetShadowForSkinMode = skinmode => CustomSetShadowForSkinMode(inst, skinmode);
  inst.CustomSetDebuffSymbolForSkinMode = skinmode => CustomSetDebuffSymbolForSkinMode(inst, skinmode);

  // Lua 1870-1871
  inst.ListenForEvent('ms_respawnedfromghost', inst => onrespawnedfromghost(inst));
  inst.ListenForEvent('ms_becameghost', onbecameghost);
  // Not ported (Lua 1873-1875): the skill tree's events.
  // Lua 1877
  onrespawnedfromghost(inst, undefined, true);
  inst.onRemove(() => inst.stopwatchingfullmoon?.());
  // Lua 1879-1881
  inst.OnPlayerActivated = OnPlayerActivated;
  inst.OnSave = onsave;
  inst.OnLoad = onload;
  inst.OnPreLoad = onpreload;
}

/** Lua 23-37: each form's clips for a revival by the portal, an amulet or an effigy. */
const FORM_ARCHIVES = ['werebeaver', 'weremoose', 'weregoose'].flatMap(form => [
  `player_revive_to_${form}.zip`,
  `player_amulet_resurrect_${form}.zip`,
  `player_rebirth_${form}.zip`,
]);

/** Lua 1890. Its ANIM assets are Lua 4-54, less the mount's and those of the boat's plank and sinking. */
export const woodie = MakePlayerCharacter(
  'woodie',
  undefined,
  [
    'player_woodie.zip',
    'player_idles_woodie.zip',
    'werebeaver_basic.zip',
    'weremoose_basic.zip',
    'weremoose_attacks.zip',
    'weremoose_transform.zip',
    'weregoose_basic.zip',
    'werebeaver_groggy.zip',
    'werebeaver_dance.zip',
    'weremoose_groggy.zip',
    'weremoose_dance.zip',
    'weregoose_groggy.zip',
    'weregoose_dance.zip',
    'werebeaver_boat_jump.zip',
    'weremoose_boat_jump.zip',
    'weregoose_boat_jump.zip',
    ...FORM_ARCHIVES,
  ],
  common_postinit,
  master_postinit,
);

declare module '../../componets/src/entityEvents' {
  interface EntityEventData {
    /** woodie.lua ChangeWereModeValue, for sentientaxe.lua: he took a were form, or left it. */
    startwereplayer: undefined;
    stopwereplayer: undefined;
  }
}
