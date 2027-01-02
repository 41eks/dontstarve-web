import type { ItemEntity } from '../../inventory/src/entity';
import type { PlayerActionTarget } from './actionfns.ts';
import type { EquippedActionDoer, SceneActionDoer } from './componentactions.ts';

/** Supported action strings from strings.lua + languages/chinese_s.po; priorities from actions.lua. */
export const ACTIONS = {
  BLINK: {
    priority: 10,
    rmb: true,
    distance: 36,
    encumbered_valid: true,
    strings: { GENERIC: '传送', SOUL: '灵魂跳跃', FREESOUL: '灵魂回声' },
  },
  BLINK_MAP: {
    priority: 10,
    rmb: true,
    map_action: true,
    arrive_anywhere: true,
    encumbered_valid: true,
    strings: { GENERIC: '灵魂跳跃' },
  },
  // Lua 501. Not ported: mount_valid; no doer has a mount.
  TOSS: { priority: 1, rmb: true, distance: 8, strings: { GENERIC: '投掷' } },
  NET: { priority: 3, strings: { GENERIC: '捕捉' } },
  ATTACK: { priority: 2, strings: { GENERIC: '攻击', RANGEDSMOTHER: '扑灭', RANGEDLIGHT: '点燃' } },
  HAMMER: { priority: 3, strings: { GENERIC: '敲' } },
  MINE: { priority: 0, strings: { GENERIC: '开采' } },
  CHOP: { priority: 0, distance: 1.75, strings: { GENERIC: '砍' } },
  DIG: { priority: 0, rmb: true, strings: { GENERIC: '挖' } },
  TERRAFORM: { priority: 0, strings: { GENERIC: '挖' } },
  // ROW_CONTROLLER needs a client controller, which is not ported.
  ROW: { priority: 3, disable_platform_hopping: true, strings: { GENERIC: '划' } },
  ROW_FAIL: {
    priority: 0,
    arrive_anywhere: true,
    disable_platform_hopping: true,
    skip_locomotor_facing: true,
    strings: { GENERIC: '划' },
  },
  TILL: { priority: 0, distance: 0.5, strings: { GENERIC: '耕地' } },
  PLANT: { priority: 0, strings: { GENERIC: '栽种' } },
  PLANTSOIL: { priority: 0, strings: { GENERIC: '栽种' } },
  EAT: { priority: 0, strings: { GENERIC: '吃', DRINK: '饮用', PROCESS: '处理' } },
  PICK: { priority: 0, strings: { GENERIC: '采集' } },
  INTERACT_WITH: { priority: 0, distance: 1.5, strings: { GENERIC: '使用', FARM_PLANT: '对话' } },
  BAIT: { priority: 0, strings: { GENERIC: '放置诱饵' } },
  CHECKTRAP: { priority: 2, strings: { GENERIC: '检查陷阱' } },
  HARVEST: { priority: 0, strings: { GENERIC: '采收' } },
  // stroverridefn's SPICE for a spicer target is not ported: no spicer is.
  COOK: { priority: 1, strings: { GENERIC: '烹饪' } },
  // strfn SELF needs a controller and USE a healerbuffs item on a target that cannot heal; neither is ported.
  HEAL: { priority: 0, strings: { GENERIC: '治疗' } },
  TURNON: { priority: 2, strings: { GENERIC: '打开' } },
  TURNOFF: { priority: 2, strings: { GENERIC: '关闭', EMERGENCY: '紧急模式' } },
  DISMANTLE: { priority: 0, rmb: true, strings: { GENERIC: '拆除' } },
  // Lua 645. Not ported: mount_valid; no doer has a mount.
  CHARGE_FROM: { priority: 0, distance: 1.25, strings: { SELF: '充电', ITEM: '充能物品' } },
  OCEAN_TRAWLER_LOWER: { priority: 0, distance: 2.8, rmb: true, strings: { GENERIC: '下' } },
  OCEAN_TRAWLER_RAISE: { priority: 0, distance: 2.8, rmb: true, strings: { GENERIC: '起' } },
  OCEAN_TRAWLER_FIX: { priority: 0, distance: 2.8, strings: { GENERIC: '修理' } },
  ACTIVATE: { priority: 2, strings: { GENERIC: '激活', EQUIPMENTSWAP: '互换衣服' } },
  PICKUP: { priority: 1, strings: { GENERIC: '拾起' } },
  STORE: { priority: 0, strings: { GENERIC: '存放', IMPRISON: '关入鸟笼' } },
  TAKEITEM: { priority: 0, strings: { GENERIC: '拿取物品', BIRDCAGE: '打扫' } },
  FEED: { priority: 0, strings: { GENERIC: '喂食' } },
  GIVE: { priority: 0, strings: { GENERIC: '给予', CELESTIAL: '供奉', PLACE_ITEM: '放置{item}' } },
  MUTATE_SPIDER: { priority: 2, strings: { GENERIC: '喂养' } },
  DROP: { priority: -1, encumbered_valid: true, strings: { GENERIC: '丢弃' } },
  REPAIR: { priority: 0, rmb: true, encumbered_valid: true, strings: { GENERIC: '修复' } },
  BATHBOMB: { priority: 0, strings: { GENERIC: '投入' } },
  FERTILIZE: { priority: 1, strings: { GENERIC: '施肥' } },
  FILL: { priority: 0, strings: { GENERIC: '装满' } },
  POUR_WATER: { priority: 0, rmb: true, strings: { GENERIC: '浇水', EXTINGUISH: '扑灭' } },
  // stroverridefn: STRINGS.ACTIONS.POUR_WATER.GENERIC.
  POUR_WATER_GROUNDTILE: { priority: 0, rmb: true, strings: { GENERIC: '浇水' } },
  ADDFUEL: { priority: 0, strings: { GENERIC: '添加燃料' } },
  ADDWETFUEL: { priority: 0, strings: { GENERIC: '添加受潮的燃料' } },
  FISH: { priority: 0, strings: { GENERIC: '钓鱼' } },
  REEL: { priority: 0, instant: true, strings: { GENERIC: '上钩', REEL: '收线', CANCEL: '停止钓鱼' } },
  CASTSPELL: {
    priority: -1,
    distance: 20,
    rmb: true,
    strings: { GENERIC: '施放法术', SCIENCE: '使用小工具', RESKIN: '打扫' },
  },
  // Lua 588. Not ported: customarrivecheck and invalid_hold_action; a held button does not repeat it.
  TACKLE: { priority: 0, rmb: true, distance: Infinity, strings: { GENERIC: '冲撞' } },
  // Lua 456, 625. Not ported: mount_valid; no doer has a mount. The verbs without a string of their own fall to GENERIC.
  CAST_POCKETWATCH: {
    priority: -1,
    rmb: true,
    strings: { GENERIC: '激活', RECALL_MARK: '在空间中设定时间', REVIVER: '复活' },
  },
  DISMANTLE_POCKETWATCH: { priority: 0, strings: { GENERIC: '拆开' } },
  // Lua 448-449. Not ported: mount_valid; no doer has a mount.
  USEITEMON: { priority: 1, distance: 2, strings: { GENERIC: '使用', BEEF_BELL: '建立联系' } },
  STOPUSINGITEM: { priority: 1, strings: { GENERIC: '停止', BEEF_BELL: '断开联系' } },
  LIGHT: { priority: -4, strings: { GENERIC: '点燃' } },
  PLAY: { priority: 0, strings: { GENERIC: '演奏' } },
  READ: { priority: 0, strings: { GENERIC: '阅读' } },
  // actions.lua 442. Not ported (Lua 3236-3245): strfn, whose tags belong to unported items.
  TEACH: { priority: 0, strings: { GENERIC: '学习' } },
  DEPLOY: {
    priority: 0,
    distance: 1.1,
    strings: { GENERIC: '栽种', GROUNDTILE: '放置地皮', DEPLOY: '部署', WALL: '建造墙', FENCE: '建造栅栏' },
  },
  DEPLOY_TILEARRIVE: { priority: 0, strings: { GENERIC: '栽种', GROUNDTILE: '放置地皮', DEPLOY: '部署' } },
  SHAVE: { priority: 0, strings: { GENERIC: '刮', SELF: '给自己刮胡子' } },
  SLEEPIN: { priority: 0, strings: { GENERIC: '睡觉' } },
  UNWRAP: { priority: 2, rmb: true, strings: { GENERIC: '打开' } },
  USEKLAUSSACKKEY: { priority: 0, strings: { GENERIC: '解锁' } },
  BUNDLE: { priority: 2, rmb: true, strings: { GENERIC: '使用' } },
  WRAPBUNDLE: { priority: 0, instant: true, strings: { GENERIC: '打包' } },
  MIGRATE: { priority: 0, rmb: false, ghost_valid: true, encumbered_valid: true, strings: { GENERIC: '进入' } },
  // Action({ ghost_valid=true, encumbered_valid=true }); MAP_WORMHOLE belongs to the unported JUMPIN_MAP.
  JUMPIN: { priority: 0, ghost_valid: true, encumbered_valid: true, strings: { GENERIC: '跳入', HAUNT: '闹鬼' } },
  ATTUNE: { priority: 0, strings: { GENERIC: '附体' } },
  // Action({ rmb=false, ghost_valid=true, ghost_exclusive=true })
  REMOTERESURRECT: {
    priority: 0,
    rmb: false,
    ghost_valid: true,
    ghost_exclusive: true,
    strings: { GENERIC: '复活' },
  },
  HAUNT: {
    priority: 0,
    rmb: false,
    mindistance: 2,
    ghost_valid: true,
    ghost_exclusive: true,
    strings: { GENERIC: '作祟' },
  },
  RUMMAGE: { priority: -1, strings: { GENERIC: '打开', CLOSE: '关闭' } },
  INCINERATE: { priority: 1, strings: { GENERIC: '摧毁' } },
  CHANGEIN: { priority: 0, strings: { GENERIC: '使用', DRESSUP: '打扮' } },
  WALKTO: { priority: -4, ghost_valid: true, encumbered_valid: true },
  LOOKAT: {
    priority: -3,
    instant: true,
    distance: 3,
    ghost_valid: true,
    encumbered_valid: true,
    strings: { GENERIC: '检查' },
  },
} as const;

export type MouseActionId = keyof typeof ACTIONS;

/** actions.lua Action({ ... }): the options the ported ACTIONS entries set. */
export interface ActionDef {
  readonly priority?: number;
  readonly strings?: Readonly<Record<string, string>>;
  readonly rmb?: boolean;
  readonly distance?: number;
  readonly mindistance?: number;
  readonly instant?: boolean;
  readonly arrive_anywhere?: boolean;
  /** The walk to the action does not hop on or off a platform. */
  readonly disable_platform_hopping?: boolean;
  /** The state it starts faces the point, not the locomotor. */
  readonly skip_locomotor_facing?: boolean;
  readonly map_action?: boolean;
  readonly ghost_valid?: boolean;
  readonly ghost_exclusive?: boolean;
  /** Valid while heavy lifting: HeavyLiftingActionFilter lets only these through. */
  readonly encumbered_valid?: boolean;
}
const ACTION_DEFS: ReadonlyMap<string, ActionDef> = new Map(Object.entries(ACTIONS));
/** ACTIONS[id], for an id the ported table has. */
export function getActionDef(id: string): ActionDef | undefined {
  return ACTION_DEFS.get(id);
}
/** Whether ACTIONS has an entry for `id`. */
export function isMouseActionId(id: string): id is MouseActionId {
  return ACTION_DEFS.has(id);
}
/** The player as the picker describes it to the actions' strfns: Wortox keeps its free soul-hop count on the inst. */
export type ActionDescriptionDoer = SceneActionDoer & EquippedActionDoer & { readonly _freesoulhop_counter?: number };

export interface ActionDescription {
  action: string;
  modifier?: string;
  /** BufferedAction.doer, for the strfns that ask who acts. */
  doer?: ActionDescriptionDoer;
  invobject?: ItemEntity;
  target?: PlayerActionTarget;
  /** A point action's ground position. */
  pos?: { readonly x: number; readonly y: number; readonly z: number };
  rotation?: number;
}

/** actions.lua `ghost_valid` (a ghost-exclusive action is ghost-valid); only the actions ported here that a ghost may do. */
export function isGhostValidAction(action: ActionDescription): boolean {
  const flags = getActionDef(action.action);
  return flags?.ghost_valid === true || flags?.ghost_exclusive === true;
}

/** inventory_replica.lua HeavyLiftingActionFilter: while heavy lifting, only `encumbered_valid` actions. */
export function HeavyLiftingActionFilter(action: ActionDescription): boolean {
  return getActionDef(action.action)?.encumbered_valid === true;
}

/** player_common.lua PlayerActionFilter, at the bottom of the filter stack: the living cannot do ghost-exclusive actions. */
export function PlayerActionFilter(action: ActionDescription): boolean {
  return getActionDef(action.action)?.ghost_exclusive !== true;
}

export function getActionPriority(action: ActionDescription): number {
  return getActionDef(action.action)?.priority ?? 0;
}

/** BufferedAction:GetActionString -> GetActionString(action.id, action.strfn(action)). */
export function getActionString(action: ActionDescription): string {
  const strings = getActionDef(action.action)?.strings;
  const modifier = action.modifier ?? stroverridefn(action) ?? strfn(action);
  const text = (modifier && strings?.[modifier]) || strings?.GENERIC || 'ACTION';
  const item: PlayerActionTarget | undefined = action.invobject;
  return text.includes('{item}') ? text.replace('{item}', item?.getDisplayName?.() ?? '') : text;
}

/**
 * actions.lua ACTIONS.<id>.stroverridefn, which BufferedAction:GetActionString asks before strfn: the string it formats
 * with the item's name.
 */
function stroverridefn(act: ActionDescription): string | undefined {
  // Lua 2218-2228. Not ported: the elixir, winter's feast, inventoryitemholder and Quagmire targets.
  if (act.action === 'GIVE' && act.invobject && act.target?.hasTag('furnituredecortaker')) {
    return 'PLACE_ITEM';
  }
  return undefined;
}

/** actions.lua ACTIONS.<id>.strfn, for the ported actions whose string depends on the act. */
function strfn(act: ActionDescription): string | undefined {
  const target = act.target;
  switch (act.action) {
    // Lua 2209-2216
    case 'GIVE':
      return target?.hasTag('moontrader') ? 'CELESTIAL' : undefined;
    // Lua 3314-3321, 3352-3355; the self and socket names of USEITEMON belong to unported items.
    case 'USEITEMON':
    case 'STOPUSINGITEM':
      return act.invobject?.prefab.toUpperCase() ?? 'GENERIC';
    // Lua 5860-5864
    case 'CHARGE_FROM':
      return act.invobject?.hasTag('batteryuser') ? 'ITEM' : act.doer?.hasTag('batteryuser') ? 'SELF' : undefined;
    case 'CASTSPELL':
      return act.invobject?.spelltype;
    // Lua 3127-3131: FunctionOrValue(act.invobject.GetActionVerb_CAST_POCKETWATCH, act.invobject, act.doer, act.target)
    case 'CAST_POCKETWATCH': {
      const verb = act.invobject?.GetActionVerb_CAST_POCKETWATCH;
      return typeof verb === 'function' ? (act.doer ? verb(act.invobject!, act.doer, target) : undefined) : verb;
    }
    case 'DEPLOY':
    case 'DEPLOY_TILEARRIVE':
      return act.invobject?.hasTag('usedeploystring')
        ? 'DEPLOY'
        : act.invobject?.hasTag('groundtile')
          ? 'GROUNDTILE'
          : act.invobject?.hasTag('wallbuilder')
            ? 'WALL'
            : act.invobject?.hasTag('fencebuilder')
              ? 'FENCE'
              : undefined;
    // Lua 3294-3297
    case 'TURNOFF':
      return target?.hasTag('hasemergencymode') ? 'EMERGENCY' : undefined;
    case 'EAT':
      return act.invobject?.hasTag('fooddrink') ? 'DRINK' : undefined;
    case 'INTERACT_WITH':
      return target?.hasTag('farm_plant') ? 'FARM_PLANT' : undefined;
    case 'POUR_WATER':
      return target?.hasTag('fire') || target?.hasTag('smolder') ? 'EXTINGUISH' : undefined;
    // stroverridefn (OverrideActivateVerb) is not ported: no ported target has one.
    case 'ACTIVATE':
      return target?.GetActivateVerb?.(act.doer);
    case 'RUMMAGE':
      return act.doer && (target?.components.container ?? target?.components.container_proxy)?.IsOpenedBy(act.doer)
        ? 'CLOSE'
        : undefined;
    case 'CHANGEIN':
      return target?.hasTag('dressable') ? 'DRESSUP' : undefined;
    case 'HARVEST':
      return target?.prefab === 'birdcage' ? 'FREE' : undefined;
    // The stewer COOK / SPICE and decoratable branches are not ported.
    case 'STORE':
      return target?.prefab === 'birdcage' ? 'IMPRISON' : undefined;
    case 'TAKEITEM':
      return target?.prefab === 'birdcage' ? 'BIRDCAGE' : 'GENERIC';
    case 'BLINK': {
      const doer = act.doer;
      return !act.invobject && doer?.hasTag('soulstealer')
        ? (doer._freesoulhop_counter ?? 0) > 0
          ? 'FREESOUL'
          : 'SOUL'
        : undefined;
    }
    case 'ATTACK': {
      // The invobject is the weapon; PROP and WHACK are not ported.
      const combat = act.doer?.components?.combat,
        weapon = act.invobject;
      if (!target || !act.invobject || !combat) {
        return undefined;
      }
      return combat.CanExtinguishTarget(target, weapon)
        ? 'RANGEDSMOTHER'
        : combat.CanLightTarget(target, weapon)
          ? 'RANGEDLIGHT'
          : undefined;
    }
    case 'JUMPIN':
      return act.doer?.hasTag('playerghost') ? 'HAUNT' : undefined;
    case 'REEL': {
      const rod = act.invobject?.components.fishingrod;
      if (!rod || rod.target !== act.target) {
        return undefined;
      }
      if (rod.HasHookedFish()) {
        return 'REEL';
      }
      // act.doer:HasTag("nibble"): the hook string is REEL's GENERIC.
      return act.doer?.sg?.hasStateTag('nibble') ? undefined : 'CANCEL';
    }
    default:
      return undefined;
  }
}
