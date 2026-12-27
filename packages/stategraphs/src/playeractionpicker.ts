import type * as THREE from 'three';
import { getActionPriority, type ActionDescription } from './actions.ts';
import { PointerRaycaster } from './pointerRaycaster.ts';
import {
  collectEquippedItemActions,
  collectPointActions,
  collectSceneActions,
  type EquippedActionDoer,
  type PointActionDoer,
  type SceneActionDoer,
} from './componentactions.ts';
import type { ItemEntity } from '../../inventory/src/entity';
import type { PlayerActionTarget } from './actionfns.ts';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { findActionEntity } from '../../prefab/src/actionEntity';
import { collectInventoryActions, collectUseItemActions } from './componentactions';

export interface MouseActionCandidate {
  action: ActionDescription;
  button: 'left' | 'right';
  /** Missing model means a point action. Disabled models still block picking through them. */
  model?: THREE.Object3D;
  available?: boolean;
  /** Lua tries equipped item actions before gathering scene component actions. */
  source?: 'equipped' | 'scene' | 'inventory' | 'special';
}

/** playeractionpicker.lua actionfilter: the action is kept when this returns true. */
export type ActionFilter = (action: ActionDescription) => boolean;

/** playeractionpicker.leftclickoverride / rightclickoverride (inst, target, pos): the actions it offers instead. */
export type ClickOverride = (inst: object, target: PrefabInstance | undefined) => readonly string[] | undefined;
export interface ClickOverrides {
  readonly left: ClickOverride;
  readonly right: ClickOverride;
}

export type MouseControlPointer = Pick<PointerEvent, 'clientX' | 'clientY'> & { readonly altKey?: boolean };

export interface MouseActions {
  left?: ActionDescription;
  right?: ActionDescription;
}

/** Input's shared target -> PlayerActionPicker's priority-sorted LMB/RMB candidates. */
export class PlayerActionPicker {
  readonly pointer: PointerRaycaster;
  private readonly providers = new Set<(target: THREE.Object3D | undefined) => readonly MouseActionCandidate[]>();
  private readonly isEnabled: () => boolean;
  private player?: { readonly doer: SceneActionDoer & PointActionDoer; equippedItem(): ItemEntity | undefined };
  private readonly actionFilters: { fn: ActionFilter; priority: number }[] = [];
  get targetModel(): THREE.Object3D | undefined {
    return this.pointer.hoveredModel;
  }

  constructor(pointer: PointerRaycaster, isEnabled = () => true) {
    this.pointer = pointer;
    this.isEnabled = isEnabled;
    // input.lua's CanMouseThrough reaches ThePlayer.components.playeractionpicker: this picker is that one.
    pointer.mouseThroughPicker = this;
  }

  /**
   * DoGetMouseActions(position, target) with a target: GetLeftClickActions / GetRightClickActions of that entity alone,
   * which never fall back to the ground's point actions. A prefab's CanMouseThrough asks it.
   */
  DoGetMouseActions(target: THREE.Object3D): MouseActions {
    if (!this.isEnabled()) {
      return {};
    }
    return this.selectActions(target, true);
  }

  /** Only the highest priority filter is active (the latest pushed among equals), as OnUpdateActionFilterStack picks. */
  PushActionFilter(fn: ActionFilter, priority = 0): void {
    this.actionFilters.push({ fn, priority });
  }
  PopActionFilter(fn: ActionFilter): void {
    const index = this.actionFilters.findLastIndex(filter => filter.fn === fn);
    if (index >= 0) {
      this.actionFilters.splice(index, 1);
    }
  }
  private get actionFilter(): ActionFilter | undefined {
    return this.actionFilters.reduce<{ fn: ActionFilter; priority: number } | undefined>(
      (top, filter) => (!top || filter.priority >= top.priority ? filter : top),
      undefined,
    )?.fn;
  }

  /** playeractionpicker.inst: the player whose hand item and scene actions the picker collects itself. */
  bindPlayer(doer: SceneActionDoer & PointActionDoer, equippedItem: () => ItemEntity | undefined): () => void {
    const player = { doer, equippedItem };
    this.player = player;
    return () => {
      if (this.player === player) {
        this.player = undefined;
      }
    };
  }

  /**
   * GetEquippedItemActions(target, inventory:GetEquippedItem(HANDS)) and GetSceneActions(target): the picked entity's
   * component actions for the bound player, on each button.
   */
  private componentActions(target: THREE.Object3D | undefined): MouseActionCandidate[] {
    const player = this.player,
      entity = findActionEntity(target);
    if (!player) {
      return [];
    }
    const activeItem = player.doer.components?.inventory?.GetActiveItem?.();
    if (!entity || !target) {
      return activeItem ? this.activeItemPointActions(player, activeItem) : this.pointActions(player);
    }
    if (activeItem) {
      // GetRightClickActions: only an entity that does not catch the mouse leaves the active item's point actions.
      if (entity.hasTag('walkableplatform') || entity.hasTag('ignoremouseover')) {
        return this.activeItemPointActions(player, activeItem);
      }
      const uses = ([false, true] as const).flatMap(right =>
        this.GetUseItemActions(entity, activeItem, right).map(action => ({
          action,
          button: right ? ('right' as const) : ('left' as const),
          model: target,
          source: 'inventory' as const,
        })),
      );
      return entity.hasTag('walkableperipheral') ? [...uses, ...this.activeItemPointActions(player, activeItem)] : uses;
    }
    const item = player.equippedItem(),
      doer = player.doer;
    return ([false, true] as const).flatMap(right => {
      const button = right ? ('right' as const) : ('left' as const);
      return [
        ...(item ? collectEquippedItemActions(item, doer, entity, right) : []).map(action => ({
          action: { action, doer, invobject: item, target: entity },
          button,
          model: target,
          source: 'equipped' as const,
        })),
        ...collectSceneActions(entity, doer, right).map(action => ({
          action: { action, doer, target: entity },
          button,
          model: target,
          source: 'scene' as const,
        })),
      ];
    });
  }

  /** playeractionpicker.lua GetUseItemActions / SortActionList, including the current action filter. */
  GetUseItemActions(target: PlayerActionTarget, item: ItemEntity, right = false): ActionDescription[] {
    const doer = this.player?.doer;
    if (!doer) {
      return [];
    }
    return collectUseItemActions(item, doer, target, right)
      .map(action => ({ action, doer, target, invobject: item }))
      .filter(action => !this.actionFilter || this.actionFilter(action))
      .sort((a, b) => getActionPriority(b) - getActionPriority(a));
  }

  /** playeractionpicker.lua GetInventoryActions without the drop modifier: the item's INVENTORY actions, sorted. */
  GetInventoryActions(useitem: ItemEntity, right = false): ActionDescription[] {
    const doer = this.player?.doer;
    if (!doer) {
      return [];
    }
    return collectInventoryActions(useitem, doer, right)
      .map(action => ({ action, doer, invobject: useitem }))
      .filter(action => !this.actionFilter || this.actionFilter(action))
      .sort((a, b) => getActionPriority(b) - getActionPriority(a));
  }

  /**
   * playeractionpicker.pointspecialactionsfn: the player prefab's own point actions (wortox.lua GetPointSpecialActions),
   * offered when the hand item has none there.
   */
  pointspecialactionsfn?: (
    doer: SceneActionDoer & EquippedActionDoer,
    pos: THREE.Vector3,
    useitem: undefined,
    right: boolean,
  ) => readonly string[];

  /** PlayerActionPicker:GetPointSpecialActions without an active item. */
  GetPointSpecialActions(pos: THREE.Vector3, right: boolean): readonly string[] {
    const doer = this.player?.doer;
    return doer ? (this.pointspecialactionsfn?.(doer, pos, undefined, right) ?? []) : [];
  }

  /** GetPointActions(position, useitem, right) for the active item. */
  private activeItemPointActions(
    player: NonNullable<PlayerActionPicker['player']>,
    item: ItemEntity,
  ): MouseActionCandidate[] {
    const point = this.pointer.groundPoint();
    if (!point) {
      return [];
    }
    const placement = item.components.deployable?.GetPlacement(point, player.doer.Map) ?? { point };
    const drops: MouseActionCandidate[] = collectPointActions(item, player.doer, point, false)
      .filter(action => action === 'DROP')
      .map(action => ({
        action: { action, doer: player.doer, invobject: item, pos: point },
        button: 'left',
        source: 'inventory',
      }));
    const deployments = collectPointActions(item, player.doer, placement.point, true)
      .filter(action => action === 'DEPLOY' || action === 'DEPLOY_TILEARRIVE')
      .map(action => ({
        action: { action, doer: player.doer, invobject: item, pos: placement.point, rotation: placement.rotation },
        button: 'right' as const,
        source: 'inventory' as const,
      }));
    return [...drops, ...deployments];
  }

  /**
   * GetPointActions(position, inventory:GetEquippedItem(HANDS)) on the ground under the pointer, with no entity hit,
   * then GetPointSpecialActions.
   */
  private pointActions(player: NonNullable<PlayerActionPicker['player']>): MouseActionCandidate[] {
    const point = this.pointer.groundPoint();
    if (!point) {
      return [];
    }
    const item = player.equippedItem(),
      pos = point.clone(),
      doer = player.doer;
    return ([false, true] as const).flatMap(right => {
      const button = right ? ('right' as const) : ('left' as const);
      return [
        ...(item ? collectPointActions(item, doer, pos, right) : []).map(action => ({
          action: { action, doer, invobject: item, pos },
          button,
          source: 'equipped' as const,
        })),
        ...(this.pointspecialactionsfn?.(doer, pos, undefined, right) ?? []).map(action => ({
          action: { action, doer, pos },
          button,
          source: 'special' as const,
        })),
      ];
    });
  }

  register(provider: (target: THREE.Object3D | undefined) => readonly MouseActionCandidate[]): () => void {
    this.providers.add(provider);
    return () => {
      this.providers.delete(provider);
    };
  }
  getMouseActions(event?: MouseControlPointer): MouseActions {
    if (event) {
      this.pointer.trackPointer(event);
    }
    if (!this.isEnabled()) {
      return {};
    }
    this.pointer.beginFrame();
    try {
      const target = this.targetModel;
      const result = this.selectActions(target, false);
      const filter = this.actionFilter;
      // GetLeftClickActions: CONTROL_FORCE_INSPECT (Alt) examines whatever else the click would do, even on the move.
      const doer = this.player?.doer,
        entity = findActionEntity(target);
      if (
        event?.altKey &&
        doer &&
        entity?.hasTag('inspectable') &&
        (!doer.CanExamine || doer.CanExamine()) &&
        (!doer.sg || ['moving', 'idle', 'channeling'].some(tag => doer.sg!.hasStateTag(tag)))
      ) {
        const inspect = { action: 'LOOKAT', doer, target: entity };
        if (!filter || filter(inspect)) {
          result.left = inspect;
        }
      }
      if (
        result.left &&
        result.right &&
        result.left.action === result.right.action &&
        result.left.invobject === result.right.invobject
      ) {
        result.right = undefined;
      }
      return result;
    } finally {
      this.pointer.endFrame();
    }
  }

  /**
   * Each button's highest priority action on `target`, through the current action filter; without `entityOnly`, the
   * ground's point actions when the target has none.
   */
  private selectActions(target: THREE.Object3D | undefined, entityOnly: boolean): MouseActions {
    // DoGetMouseActions: a player's click overrides stand for every other source of actions.
    const doer = this.player?.doer as
      | (SceneActionDoer & PointActionDoer & { readonly clickoverrides?: ClickOverrides })
      | undefined;
    if (doer?.clickoverrides) {
      return this.overrideActions(doer, doer.clickoverrides, target);
    }
    const candidates = [...this.componentActions(target), ...[...this.providers].flatMap(provider => provider(target))];
    const filter = this.actionFilter;
    const activeItem = !!this.player?.doer.components?.inventory?.GetActiveItem?.();
    const result: MouseActions = {};
    for (const button of ['left', 'right'] as const) {
      const available = candidates.filter(
        candidate =>
          candidate.button === button &&
          candidate.available !== false &&
          (!filter || filter(candidate.action)) &&
          (!activeItem || candidate.source === 'inventory'),
      );
      // Equipped/scene actions take precedence over a point action, as in GetLeft/RightClickActions.
      const entityActions = target ? available.filter(candidate => candidate.model === target) : [];
      const points = entityOnly ? [] : available.filter(candidate => !candidate.model);
      // GetPointSpecialActions is only the fallback after ordinary equipped point actions.
      const ordinaryPoints = points.filter(candidate => candidate.source !== 'special');
      const actions = entityActions.length ? entityActions : ordinaryPoints.length ? ordinaryPoints : points;
      actions.sort(
        (a, b) =>
          Number(b.source === 'equipped') - Number(a.source === 'equipped') ||
          getActionPriority(b.action) - getActionPriority(a.action),
      );
      result[button] = actions[0]?.action;
    }
    return result;
  }

  /** GetLeftClickActions / GetRightClickActions with their overrides: the first action, on the target or the ground. */
  private overrideActions(
    doer: SceneActionDoer & PointActionDoer,
    overrides: ClickOverrides,
    model: THREE.Object3D | undefined,
  ): MouseActions {
    const target = findActionEntity(model) as PrefabInstance | undefined;
    const pos = this.pointer.groundPoint()?.clone();
    const describe = (override: ClickOverride): ActionDescription | undefined => {
      const action = override(doer, target)?.[0];
      const description = action && { action, doer, target, pos };
      return description && (!this.actionFilter || this.actionFilter(description)) ? description : undefined;
    };
    return { left: describe(overrides.left), right: describe(overrides.right) };
  }

  dispose(): void {
    this.player = undefined;
    this.providers.clear();
    this.pointer.dispose();
  }
}
