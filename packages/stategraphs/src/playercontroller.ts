import { bindActionCancellation } from './actionEvents.ts';
import type { ActionWorldContext, PlayerLocomotor } from './actionContext.ts';
import {
  createBufferedAction,
  hasActionFn,
  type PlayerAction,
  type PlayerActionDoer,
  type PlayerActionTarget,
} from './actionfns.ts';
import { getActionDef, isMouseActionId, type ActionDescription } from './actions.ts';
import { equippedActionEntity, type SceneActionDoer } from './componentactions.ts';
import type { WilsonAction, WilsonStateGraph } from './SGwilson.ts';
import { watchHandEquipment, type HandEquipmentSignal } from './handEquipment.ts';
import { PlayerActionPicker, type MouseControlPointer } from './playeractionpicker.ts';
import { PointerRaycaster } from './pointerRaycaster.ts';
import type { EntityQuery } from '../../prefab/src/prefabInstance';
import { WORLD_SCALE } from '../../prefab/src/tile';
import type { Combat } from '../../componets/src/combat';
import { Vector3 } from 'three';
import { findActionEntity } from '../../prefab/src/actionEntity';
import { FRAMES } from './stategraph';
import { ItemEntity } from '../../inventory/src/entity';

export type { PlayerLocomotor } from './actionContext.ts';

const START_DRAG_TIME = 8 * FRAMES;
const DRAG_WALK_TARGET_TAGS = ['walkableplatform', 'walkableperipheral'];

export type MouseControl = 'PRIMARY' | 'SECONDARY';
export type PlayerControl = MouseControl | 'ATTACK' | 'FORCE_ATTACK' | 'CANCEL';

export interface PlayerPlacement {
  readonly active: boolean;
  getPlacement(pointer: MouseControlPointer):
    | {
        readonly recipe: string;
        readonly point: Vector3;
        readonly rotation: number;
        readonly skin?: string;
        readonly canBuild: boolean;
      }
    | undefined;
  cancel(): void;
}

interface PlayerControlOptions {
  readonly isActionInterrupting?: () => boolean;
  readonly isPaused?: () => boolean;
  readonly isInputBlocked?: () => boolean;
  readonly placement?: PlayerPlacement;
}

type PlayerDoer = PlayerActionDoer &
  SceneActionDoer & {
    readonly components?: {
      combat?: Combat;
      attuner?: Pick<import('../../componets/src/attuner').Attuner, 'HasAttunement'>;
    };
    readonly controllerEnabled?: boolean;
    /** TheSim of the world the player is in. */
    readonly TheSim: EntityQuery;
    /** player_common.lua MakeCharacterPhysics(inst, 75, .5). */
    getPhysicsRadius?(): number;
    /** PlayerController:GetMapActions' workaround flags, read by pointspecialactionsfn. */
    checkingmapactions?: boolean;
    checkingmapactions_pos?: Vector3;
  };

export class PlayerController {
  private readonly world: ActionWorldContext;
  private readonly player: WilsonStateGraph['inst'];
  private get stategraph(): WilsonStateGraph {
    return this.player.sg;
  }
  private readonly locomotor: PlayerLocomotor;
  private readonly handEquipment: HandEquipmentSignal;
  private readonly isManualMovement: () => boolean;
  private readonly picker: PlayerActionPicker;
  private readonly ownsPicker: boolean;
  private readonly doer: PlayerDoer;
  private readonly controls: PlayerControlOptions;
  /** CONTROL_ATTACK held: attacks repeat after each one; CONTROL_FORCE_ATTACK (Ctrl) allows non-hostile targets. */
  private attackHeld = false;
  private forceAttack = false;
  private readonly cleanups: (() => void)[] = [];
  /** Seconds the current ground WALKTO press has been held. */
  private groundPressTime?: number;
  private readonly dragDirection = new Vector3();
  private disposed = false;

  constructor(
    world: ActionWorldContext,
    stategraph: WilsonStateGraph,
    locomotor: PlayerLocomotor,
    handEquipment: HandEquipmentSignal,
    /** The player inst as act.doer: actions reach its tags, events, position, stategraph and components. */
    doer: PlayerDoer,
    isManualMovement = () => false,
    controls: PlayerControlOptions = {},
  ) {
    this.world = world;
    this.player = stategraph.inst;
    this.locomotor = locomotor;
    this.handEquipment = handEquipment;
    this.isManualMovement = isManualMovement;
    this.ownsPicker = !world.mouseActions;
    this.picker = world.mouseActions ?? new PlayerActionPicker(new PointerRaycaster(world));
    this.doer = doer;
    this.controls = controls;
    this.cleanups.push(this.picker.bindPlayer(this.doer, () => this.equippedItem()));
    this.cleanups.push(bindActionCancellation(world, this, () => this.cancel()));
    // Only actions using the previous hand item are affected by replacing it.
    this.cleanups.push(
      watchHandEquipment(handEquipment, (equipment, previous) => {
        const item = equippedActionEntity(previous);
        if (!item || item === equippedActionEntity(equipment)) {
          return;
        }
        if (this.locomotor.bufferedAction?.invobject === item) {
          this.locomotor.stop();
        }
        this.stategraph.cancelActionUsingHandItem(item);
      }),
    );
    const removeFrameTask = world.registerFrameTask?.(dt => this.update(dt));
    if (removeFrameTask) {
      this.cleanups.push(removeFrameTask);
    }
  }

  private equippedItem(): ItemEntity | undefined {
    const item = equippedActionEntity(this.handEquipment.value);
    return item && !item.isRemoved ? item : undefined;
  }

  /** The player's current action, read from its movement or execution owner. */
  get bufferedAction(): PlayerAction<WilsonAction> | undefined {
    return this.locomotor.bufferedAction ?? this.stategraph.activeBufferedAction;
  }

  /** PlayerActionPicker:SortActionList's BufferedAction(doer, target, action, invobject) for a picked action. */
  createAction(description: ActionDescription): PlayerAction<WilsonAction> | undefined {
    const { target, pos, invobject, rotation } = description;
    // An inventory action has neither target nor point: the item is used where the doer stands.
    if ((!hasActionFn(description.action) && description.action !== 'WALKTO') || (!target && !pos && !invobject)) {
      return undefined;
    }
    const inventory = this.doer.components.inventory;
    const equipped = invobject !== undefined && invobject === this.equippedItem();
    const heldTarget = target instanceof ItemEntity && inventory.CanAccessItem(target);
    // An inventory action keeps the actual inst, including when it moves between accessible slots.
    const validfn = () =>
      (invobject === undefined ||
        (equipped ? invobject === this.equippedItem() : inventory.CanAccessItem(invobject))) &&
      (!heldTarget || (target instanceof ItemEntity && inventory.CanAccessItem(target)));
    return createBufferedAction(
      description.action,
      { doer: this.doer, target, invobject, rotation, ...(pos ? { pos: { x: pos.x, y: pos.y, z: pos.z } } : {}) },
      validfn,
    );
  }

  /** playercontroller.lua GetItemUseAction: try the active item's RMB actions, then its LMB actions. */
  GetItemUseAction(item: ItemEntity, target: PlayerActionTarget): PlayerAction<WilsonAction> | undefined {
    const picked =
      this.picker.GetUseItemActions(target, item, true)[0] ?? this.picker.GetUseItemActions(target, item, false)[0];
    return picked && this.createAction(picked);
  }

  /** inventory.lua UseItemFromInvTile without an active item: the first of GetInventoryActions(item). */
  GetInventoryItemAction(item: ItemEntity): PlayerAction<WilsonAction> | undefined {
    const picked = this.picker.GetInventoryActions(item)[0];
    return picked && this.createAction(picked);
  }

  DoAction(action: PlayerAction<WilsonAction>): boolean {
    return this.worldControlsEnabled && this.pushAction(action);
  }

  /** Sends the original BufferedAction to the locomotor. */
  private pushAction(action: PlayerAction<WilsonAction>): boolean {
    if (
      !this.playerControlsEnabled ||
      action.doer !== this.doer ||
      (!action.target && !action.pos && (!action.invobject || action.action === 'WALKTO')) ||
      this.stategraph.blocksActionRequests ||
      !action.isValid()
    ) {
      return false;
    }
    this.stopDragWalking();
    if (!getActionDef(action.action)?.instant) {
      const active = this.stategraph.activeBufferedAction;
      // The attack handler can retarget a swing without first leaving the state.
      if (active && (active.action !== 'ATTACK' || action.action !== 'ATTACK')) {
        this.stategraph.cancelAction(active.action);
      }
      this.world.actionEvents?.emit('action:begin', { owner: this, action: action.action });
      this.stategraph.cancelEmote();
    }
    return this.locomotor.PushAction(action, this.submitAction);
  }

  private readonly submitAction = (action: PlayerAction<WilsonAction>): boolean =>
    this.stategraph.pushBufferedAction(action);

  /**
   * PlayerController:OnMapAction for a right click on the map: GetMapActions takes the right-click point special
   * action at the player with checkingmapactions set, RemapMapAction turns it into its _MAP action at the clicked
   * position (ACTIONS_MAP_REMAP), and locomotor:PushAction runs it.
   */
  OnMapAction(position: Vector3): boolean {
    // The map owns its input and releases its pause after it receives acceptance.
    if (!this.playerControlsEnabled) {
      return false;
    }
    const { checkingmapactions, checkingmapactions_pos } = this.doer;
    this.doer.checkingmapactions = true;
    this.doer.checkingmapactions_pos = position;
    let rmb: string | undefined;
    try {
      rmb = this.picker.GetPointSpecialActions(this.doer.getPosition(), true)[0];
    } finally {
      this.doer.checkingmapactions = checkingmapactions;
      this.doer.checkingmapactions_pos = checkingmapactions_pos;
    }
    const mapAction = rmb && `${rmb}_MAP`;
    if (!mapAction || !isMouseActionId(mapAction)) {
      return false;
    }
    const action = this.createAction({ action: mapAction, pos: position });
    return !!action && this.pushAction(action);
  }

  /** playercontroller.lua GetAttackTarget: the nearest valid combat target in reach, none while already attacking. */
  getAttackTarget(forceAttack: boolean): PlayerActionTarget | undefined {
    // A player carrying a heavy item has no attack target.
    if (this.doer.components.inventory.IsHeavyLifting()) {
      return undefined;
    }
    const combat = this.doer.components?.combat,
      position = this.doer.getPosition?.();
    if (!combat || !position || this.stategraph.hasStateTag('attack')) {
      return undefined;
    }
    // Autowalking searches 6 extra units; direct (WASD) walking only reaches attack range.
    const rad = this.isManualMovement() ? combat.GetAttackRange() : combat.GetAttackRange() + 6 * WORLD_SCALE;
    const reach = (this.doer.getPhysicsRadius?.() ?? 0) + rad + 0.1 * WORLD_SCALE;
    let nearest: PlayerActionTarget | undefined,
      nearestDistance = Infinity;
    // TheSim:FindEntities around the doer for "_combat" insts, excluding INLIMBO.
    for (const target of this.doer.TheSim.FindEntities(position, reach + 5 * WORLD_SCALE, ['_combat'], ['INLIMBO'])) {
      if (!target.components.combat || !this.isValidAttackTarget(target, forceAttack)) {
        continue;
      }
      const radius = target.getPhysicsRadius();
      const dsq = target.getPosition().distanceToSquared(position);
      if (dsq > (reach + radius) ** 2) {
        continue;
      }
      const distance = Math.max(0, Math.sqrt(dsq) - radius);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = target;
      }
    }
    return nearest;
  }

  /** ValidateAttackTarget for the ported cases: a lightable target, or a combat target that is hostile or forced. */
  private isValidAttackTarget(target: PlayerActionTarget, forceAttack: boolean): boolean {
    const combat = this.doer.components.combat;
    if (!combat || target.isRemoved || target.hasTag('stealth')) {
      return false;
    }
    return (
      combat.CanLightTarget(target, combat.GetWeapon()) ||
      (combat.CanTarget(target) && (forceAttack || target.hasTag('hostile')))
    );
  }

  /** playercontroller.lua DoAttackButton: ATTACK the attack target with the hand item as invobject. */
  DoAttackButton(forceAttack = this.forceAttack): boolean {
    if (!this.worldControlsEnabled || this.stategraph.blocksActionRequests) {
      return false;
    }
    const target = this.getAttackTarget(forceAttack);
    if (!target) {
      return false;
    }
    const pending = this.locomotor.bufferedAction;
    if (pending?.action === 'ATTACK' && pending.target === target) {
      return true;
    }
    const action = this.createAction({ action: 'ATTACK', target, invobject: this.equippedItem() });
    return !!action && this.DoAction(action);
  }

  /** playercontroller.lua 2425-2434: the state's tags are the entity's own, so sg:HasStateTag answers for both. */
  private GetResurrectButtonAction(): PlayerAction<WilsonAction> | undefined {
    const attuner = this.doer.components.attuner;
    return this.doer.hasTag('playerghost') &&
      (this.stategraph.hasStateTag('moving') || this.stategraph.hasStateTag('idle')) &&
      (attuner?.HasAttunement('remoteresurrector') || attuner?.HasAttunement('gravestoneresurrector'))
      ? createBufferedAction('REMOTERESURRECT', { doer: this.doer })
      : undefined;
  }

  /** playercontroller.lua 2436-2443, the ismastersim branch. */
  DoResurrectButton(): boolean {
    if (!this.worldControlsEnabled) {
      return false;
    }
    const buffaction = this.GetResurrectButtonAction();
    if (buffaction === undefined) {
      return false;
    }
    this.stopDragWalking();
    return this.locomotor.PushAction(buffaction, this.submitAction);
  }

  /** Clear travel and cancel the active state, if it owns an action. */
  cancel(): void {
    this.stopDragWalking();
    this.locomotor.stop();
    const active = this.stategraph.activeBufferedAction;
    if (active) {
      this.stategraph.cancelAction(active.action);
    }
  }

  private get playerControlsEnabled(): boolean {
    return !this.disposed && !this.doer.isRemoved && this.doer.controllerEnabled !== false;
  }

  private get worldControlsEnabled(): boolean {
    return this.playerControlsEnabled && !this.controls.isPaused?.() && !this.controls.isInputBlocked?.();
  }

  private stopDragWalking(): void {
    if (this.groundPressTime !== undefined) {
      this.groundPressTime = undefined;
      this.locomotor.StopRunningInDirection();
    }
  }

  private updateDragWalking(dt: number): void {
    if (this.groundPressTime === undefined) {
      return;
    }
    this.groundPressTime += dt;
    const sg = this.stategraph;
    if (this.groundPressTime <= START_DRAG_TIME) {
      return;
    }
    if (sg.blocksActionRequests || sg.hasStateTag('nodragwalk')) {
      this.locomotor.StopRunningInDirection();
      return;
    }

    const position = this.doer.getPosition();
    const point = this.picker.pointer.groundPoint();
    const direction = this.dragDirection.set(0, 0, 0);
    if (point && position.distanceToSquared(point) > WORLD_SCALE ** 2) {
      direction.subVectors(point, position);
    }
    this.locomotor.RunInDirection(direction);
  }

  update(dt = 0): void {
    if (!this.worldControlsEnabled) {
      this.attackHeld = false;
      this.forceAttack = false;
      this.stopDragWalking();
      return;
    }
    if (this.controls.isActionInterrupting?.() ?? this.isManualMovement()) {
      this.stopDragWalking();
      if (this.locomotor.destination) {
        this.locomotor.stop();
      }
      this.stategraph.interruptActionForDirectMovement();
    }
    if (this.attackHeld && !this.locomotor.bufferedAction) {
      this.DoAttackButton();
    }
    this.updateDragWalking(dt);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.cancel();
    this.cleanups.splice(0).forEach(stop => stop());
    if (this.ownsPicker) {
      this.picker.dispose();
    }
  }

  OnControl(control: PlayerControl, down: boolean, pointer?: MouseControlPointer): boolean {
    if (control === 'FORCE_ATTACK') {
      this.forceAttack = down && this.worldControlsEnabled;
      return this.forceAttack;
    }
    if (control === 'ATTACK') {
      this.attackHeld = down && this.worldControlsEnabled;
      if (this.attackHeld) {
        this.DoAttackButton();
      }
      return this.attackHeld;
    }
    if (control === 'CANCEL') {
      if (down && this.worldControlsEnabled) {
        this.attackHeld = false;
        this.cancel();
        return true;
      }
      return false;
    }
    if (down || control === 'PRIMARY') {
      this.stopDragWalking();
    }
    if (!down || !pointer || !this.worldControlsEnabled) {
      return false;
    }

    this.stategraph.cancelEmote();
    const placement = this.controls.placement;
    if (placement?.active) {
      if (control === 'PRIMARY') {
        const build = placement.getPlacement(pointer);
        if (
          build?.canBuild &&
          this.doer.components.builder?.MakeRecipeAtPoint(build.recipe, build.point, build.rotation, build.skin)
        ) {
          placement.cancel();
        }
      } else {
        placement.cancel();
      }
      return true;
    }

    const actions = this.picker.getMouseActions(pointer);
    const picked = control === 'PRIMARY' ? actions.left : actions.right;
    const action = picked && this.createAction(picked);
    if (action) {
      this.DoAction(action);
      return true;
    }

    if (!picked && control === 'PRIMARY') {
      const point = this.picker.pointer.groundPoint();
      if (point) {
        const walking = this.DoAction(createBufferedAction('WALKTO', { doer: this.doer, pos: point }));
        const hovered = findActionEntity(this.picker.targetModel);
        if (walking && (!hovered || hovered.HasOneOfTags(DRAG_WALK_TARGET_TAGS))) {
          this.groundPressTime = 0;
        }
        return walking;
      }
    }
    this.cancel();
    if (picked || control === 'PRIMARY') {
      return false;
    }

    const inventory = this.doer.components.inventory;
    if (!inventory.GetActiveItem()?.components.deployable) {
      return false;
    }
    inventory.ReturnActiveItem();
    return true;
  }
}
