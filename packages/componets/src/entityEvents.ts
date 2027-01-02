import type { Vector3 } from 'three';
import type { ItemEntity } from '../../inventory/src/entity';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { SlotAddress } from '../../inventory/src/types';
import type { BufferedAction } from '../../stategraphs/src/bufferedaction';
import type { Worker } from './workable';

/** An inst an event names, as its listeners read it. */
interface TaggedInst {
  hasTag(tag: string): boolean;
}

/**
 * The data each source event carries, keyed by the event's name, as its pusher builds it in the Lua source. The
 * module that pushes an event owns its entry: engine and component events are listed here, and a prefab adds its
 * own with `declare module` beside its pusher. An event that is not listed carries unknown data.
 */
export interface EntityEventData {
  /** childspawner.lua TakeInChild, at the den and at the child that goes in. */
  childgoinghome: { readonly child: unknown };
  goinghome: { readonly home: unknown };
  /** firesuppressor.lua OnFindFire: where the fire is, which SGfiresuppressor.lua shoots at. */
  putoutfire: { readonly firePos: import('three').Vector3 };
  /** Winona's machines: what a node of their circuit draws or gives changed. */
  engineeringcircuitchanged: undefined;
  ms_moonportalproximity: { instant?: boolean };
  ms_playerreroll: undefined;
  /** farmplantable.lua Plant, at the new plant. */
  on_planted: { readonly in_soil?: boolean; readonly doer?: unknown; readonly seed?: unknown };
  /** lootdropper.lua SpawnLootPrefab and staff_common.lua's destroyed loot, at the loot: what dropped it. */
  on_loot_dropped: { readonly dropper?: { readonly prefab?: string } };
  /** lootdropper.lua SpawnLootPrefab. */
  loot_prefab_spawned: { readonly loot: unknown };
  /** stewer.lua Harvest, at the chef who takes what they cooked. */
  learncookbookrecipe: { readonly product: string; readonly ingredients?: readonly string[] };
  /** timer.lua OnTimerDone. */
  timerdone: { readonly name: string };
  /** eater.lua Eat. */
  oneat: { readonly food: import('./eater').EaterFood; readonly feeder: unknown };
  /** finiteuses.lua / armor.lua / fueled.lua SetPercent. */
  percentusedchange: { readonly percent: number };
  /** temperature.lua OnUpdate. */
  temperaturedelta: { readonly last: number; readonly new: number; readonly hasrate: boolean };
  /** talker.lua Say. */
  ontalk: { readonly noanim?: boolean; readonly duration: number };
  /** fishingrod.lua Collect. */
  fishingcatch: { readonly build: string };
  /** actions.lua STEALMOLEBAIT: the thief takes the bait into its inventory. */
  onstolen: {
    readonly thief: { readonly components: { readonly inventory?: { GiveItem(item: ItemEntity): boolean } } };
  };
  /** explosive.lua OnBurnt, at each target in range. */
  explosion: { readonly explosive: Worker };
  /**
   * combat.lua GetAttacked, and any code that hits a target itself (staff.lua, shadow_trap.lua ...). The attacker may
   * be nil: grue.lua's GetAttacked(nil, ...) and shadow_trap.lua's `attacker = nil`.
   */
  attacked: {
    readonly attacker?: import('./combat').CombatInst;
    readonly damage: number;
    /** combat.lua only: what health took after armor. */
    readonly damageresolved?: number;
    readonly original_damage?: number;
    readonly stimuli?: string;
    /** combat.lua only: the special damage the hit carried, already in `damage`. */
    readonly spdamage?: import('./spdamageutil').SpDamage;
    readonly weapon?: TaggedInst;
    /** combat.lua: the damage redirect target the hit was redirected to, read as a truthy flag. */
    readonly redirected?: TaggedInst;
    /** combat.noimpactsound: the stategraph skips its own impact sound too. */
    readonly noimpactsound?: boolean;
    /** combat.lua DoAttack only: a direct attack. Not pushed by the port's combat yet. */
    readonly from_doattack?: boolean;
  };
  /**
   * drownable.lua CheckDrownable, without data, and walkableplatform.lua OnRemoveEntity: the boat, and the shore those
   * aboard who can drown are washed to.
   */
  onsink: { readonly boat?: PrefabInstance; readonly shore_pt?: Vector3; readonly noanim?: boolean } | undefined;
  /** drownable.lua CheckDrownable. */
  onfallinvoid: { readonly teleport_pt?: Vector3; readonly noanim?: boolean } | undefined;
  /** drownable.lua WashAshore and VoidArrive, 4 s later. */
  on_washed_ashore: undefined;
  on_void_arrive: undefined;
  /** follower.lua SetLeader and StopFollowing. */
  startfollowing: { readonly leader?: PrefabInstance };
  stopfollowing: { readonly leader?: PrefabInstance };
  /** hound.lua RestoreLeader, at the leader. */
  restoredfollower: { readonly follower: PrefabInstance };
  /** houndbrain.lua, at the hound: bite this corpse; SGhound.lua answers with `chomped` at the corpse. */
  chomp: { readonly target?: PrefabInstance };
  chomped: { readonly eater: PrefabInstance; readonly amount: number };
  /** prophider.lua ShowFromProp, at the prop: what it hid. */
  propreveal: PrefabInstance;
  /** moonbeastbrain.lua WorkMoonBase. */
  workmoonbase: { readonly moonbase?: PrefabInstance };
  /** moonbeastspawner.lua MorphMoonBeast, at the new moon beast. */
  moontransformed: { readonly old: PrefabInstance };
  /** standardcomponents.lua DoChangePrefab, at the new prefab and at the haunted one it replaces. */
  spawnedfromhaunt: { readonly haunter: object; readonly oldPrefab: PrefabInstance };
  despawnedfromhaunt: { readonly haunter: object; readonly newPrefab: PrefabInstance };
  /** moonbeastspawner.lua and moonbeastbrain.lua: the charge is over. */
  moonpetrify: undefined;
  /** epicscare.lua Scare, also emitted by wagboss_missile.lua. */
  epicscare: { readonly scarer?: object; readonly duration: number };
  /** stunnable.lua Stun, and its end stun_duration later. */
  stunned: undefined;
  stun_finished: undefined;
  /** dragonflybrain.lua: it is where it spits out a lavae. */
  spawnlavae: undefined;
  /** rocky.lua OnWorkFinished: its shell was mined open. */
  breakshield: undefined;
  /** combat.lua EngageTarget. */
  newcombattarget: {
    readonly target?: import('./combat').CombatInst;
    readonly oldtarget?: import('./combat').CombatInst;
  };
  /** combat.lua DropTarget, unless a new target follows. */
  droppedtarget: { readonly target: import('./combat').CombatInst };
  /** combat.lua TryAttack's successful request; the stategraph's attack states answer it. */
  doattack: { readonly target?: import('./combat').CombatInst };
  /** lunarthrall_plant.lua ChooseAction: where its vine goes next. */
  moveback: undefined;
  moveforward: { readonly newpos: Vector3 };
  emerge: undefined;
  /** combat.lua DoAttack, once the target can be hit, before any damage. */
  onattackother: {
    readonly target: import('./combat').CombatInst;
    readonly weapon?: import('./combat').CombatWeapon;
    readonly projectile?: object;
    readonly stimuli?: string;
  };
  /** tool.lua / finiteuses.lua: a depleted tool tells its owner. */
  toolbroke: { readonly tool: { readonly prefab: string; readonly nobrokentoolfx?: boolean } };
  /** inventory.lua GiveItem: a new item received into the inventory. */
  gotnewitem: { readonly item: ItemEntity; readonly slot: SlotAddress };
  /** inventory.lua GiveItem and container.lua GiveItem: the item now in the slot. */
  itemget: { readonly item: ItemEntity; readonly slot?: number; readonly src_pos?: Vector3 };
  /** inventory.lua / container.lua RemoveItem: the item that left the slot, or the active item. */
  itemlose: { readonly prev_item: ItemEntity; readonly slot?: number; readonly activeitem?: boolean };
  /** inventory.lua Equip / Unequip. */
  equip: { readonly item: ItemEntity; readonly eslot: EquipSlot };
  unequip: { readonly item: ItemEntity; readonly eslot: EquipSlot };
  /** inventory.lua: an equipped item used up, so the inventory can equip another of its prefab. */
  itemranout: {
    readonly prefab: string;
    readonly equipslot: import('../../inventory/src/types').EquipmentKind;
    readonly announce?: string;
  };
  /** rechargeable.lua SetCharge. */
  rechargechange: { readonly percent: number; readonly overtime?: boolean };
  /** umbrella.lua and hats.lua: a worn umbrella used up, so the player can equip another umbrella of its slot. */
  umbrellaranout: {
    readonly prefab: string;
    readonly equipslot: import('../../inventory/src/types').EquipmentKind;
  };
  /** rainimmunity.lua, as it is added (before it is on inst.components) and once it is removed. */
  gainrainimmunity: undefined;
  loserainimmunity: undefined;
  /** raindomewatcher.lua, at the player: entering, each update under them, and leaving. */
  enterraindome: undefined;
  underraindomes: readonly PrefabInstance[];
  exitraindome: undefined;
  /** grogginess.lua: the groggy tag comes and goes; KnockOut (mandrake_inactive.lua too), and ComeTo. */
  ms_startgroggy: undefined;
  ms_stopgroggy: undefined;
  knockedout: undefined;
  cometo: undefined;
  /** mandrake_inactive.lua doareasleep and books.lua: SGwilson's yawn state adds the grogginess. */
  yawn: import('../../stategraphs/src/SGwilson').YawnData | undefined;
  /** stategraph.lua GoToState. */
  newstate: { readonly statename: string };
  /** health.lua SetVal, at zero health; a creature without health pushes it without data. */
  /** health.lua SetVal: the cause's name and the afflicter that dealt the last damage. */
  death:
    | {
        readonly cause?: string;
        readonly afflicter?: { hasTag?(tag: string): boolean };
        /** CanEntityBecomeCorpse: it leaves a corpse. */
        readonly corpsing?: boolean;
      }
    | undefined;
  /** areaaware.lua UpdatePosition: the new node's data, nil off every node. */
  changearea: import('./areaaware').AreaData | undefined;
  /** health.lua DoDelta. */
  healthdelta: {
    readonly oldpercent: number;
    readonly newpercent: number;
    readonly overtime?: boolean;
    readonly cause?: string;
    readonly afflicter?: { hasTag?(tag: string): boolean };
    readonly amount: number;
  };
  /** healthsyncer.lua OnHealthPctDirty. */
  clienthealthdirty: { readonly percent: number };
  /** walkableplatformplayer.lua GetOnPlatform and GetOffPlatform, at the player: the platform. */
  got_on_platform: import('../../prefab/src/walkablePlatformMap').PlatformEntity;
  got_off_platform: import('../../prefab/src/walkablePlatformMap').PlatformEntity;
  /** walkableplatformplayer.lua TestBoatMusic: the player's boat picked up speed. */
  playboatmusic: undefined;
  /** player_common.lua EnableBoatCamera. */
  enableboatcamera: boolean;
  /** walkableplatformplayer.lua player_zoom: a step in DST units. */
  zoomcamera: { readonly zoomout?: boolean; readonly zoom?: number };
  /** boat.lua's doplatformcamerazoom changed, at the boat. */
  doplatformcamerazoomdirty: undefined;
  /** hunger.lua SetCurrent. */
  hungerdelta: {
    readonly oldpercent: number;
    readonly newpercent: number;
    readonly overtime?: boolean;
    readonly delta: number;
  };
  /** sanity.lua DoDelta. */
  sanitydelta: {
    readonly oldpercent: number;
    readonly newpercent: number;
    readonly overtime?: boolean;
    readonly sanitymode: number;
  };
  /** moisture.lua DoDelta and SetMoistureLevel. */
  moisturedelta: { readonly old: number; readonly new: number };
  /** foodbuffs.lua, at the eater: the line it says of the buff, and which line wins. */
  foodbuffattached: { readonly buff?: string; readonly priority?: number };
  foodbuffdetached: { readonly buff?: string; readonly priority?: number };
  /** wereness.lua DoDelta. */
  werenessdelta: { readonly oldpercent: number; readonly newpercent: number; readonly overtime?: boolean };
  /** stackable.lua SetStackSize and Put. */
  stacksizechange: {
    readonly stacksize: number;
    readonly oldstacksize: number;
    readonly src_pos?: import('./inventoryitem').ItemPosition;
  };
  /** teleporter.lua PushDoneTeleporting: what arrived, nil when it went invalid on the way. */
  doneteleporting: import('./teleporter').TeleporterTraveller | undefined;
  /** SGwilson.lua jumpin, at the teleporter the player jumps into: the player. */
  starttravelsound: { PushEvent(name: string, data?: unknown): void };
  /** entityscript.lua PushBufferedAction / ClearBufferedAction. */
  actionfailed: { readonly action: BufferedAction; readonly reason?: string };
}

/** EQUIPSLOTS. */
export type EquipSlot = 'HANDS' | 'HEAD' | 'BODY';

/** The data an event of this name carries. */
export type EventData<E extends string> = E extends keyof EntityEventData ? EntityEventData[E] : unknown;

/** inst:PushEvent's data argument: required unless the event's data may be absent. */
export type EventDataArgs<E extends string> =
  undefined extends EventData<E> ? [data?: EventData<E>] : [data: EventData<E>];

/** inst:ListenForEvent as a component's inst declares it: the listener's data follows the event's name. */
export interface EventListening {
  ListenForEvent<E extends string>(event: E, fn: (inst: unknown, data: EventData<E>) => void): () => void;
}
