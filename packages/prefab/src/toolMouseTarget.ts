import {
  createEffect,
  createMemo,
  createSignal,
  watchSignal,
  type HandEquipment,
  type ReadonlySignal,
} from '@dontstarve-web/signals';
import {
  collectEquippedItemActions,
  equippedActionEntity,
  type ComponentActionEntity,
} from '../../stategraphs/src/componentactions';
import type { PrefabInstance } from './prefabInstance';
import { setMouseTargetEnabled } from './mouseTargets';

export interface ToolMouseTargetWorld {
  handEquipment?: ReadonlySignal<HandEquipment | null>;
}

export interface ToolMouseTargetOptions {
  /** Preserve scene interactions such as opening a container or giving an item to a structure. */
  canInteractWithoutTool?: () => boolean;
}

/** Project input policy: tool targets intercept the mouse when the held tool can interact with them. */
export class ToolMouseTarget {
  private readonly inst: PrefabInstance;
  private readonly options: ToolMouseTargetOptions;
  private readonly hand;
  private readonly cleanups: (() => void)[] = [];
  private disposed = false;

  /** The tool actions follow the target's tags, including the workable's `<ACTION>_workable`, so a new workable needs nothing here. */
  constructor(
    instance: PrefabInstance,
    handEquipment?: ReadonlySignal<HandEquipment | null>,
    options: ToolMouseTargetOptions = {},
  ) {
    this.inst = instance;
    this.options = options;
    // Only an awake entity (instance.status: its tile in the ticking area and not in limbo) is drawn and can be
    // clicked, so the hand and tag bridges subscribe only while it is awake and resync when it wakes. Every tree and
    // rock on the map has one of these targets; asleep, they would all rerun on each equip.
    const awake = createMemo(() => instance.status.get() === 'active');
    this.hand = watchSignal(
      handEquipment ?? createSignal<HandEquipment | null>(null),
      stop => this.cleanups.push(stop),
      awake,
    );
    // The status bridge stays subscribed: removal releases the target.
    const status = watchSignal(instance.status, stop => this.cleanups.push(stop));
    const tags = watchSignal(instance.tags, stop => this.cleanups.push(stop), awake);
    // Released after the bridges that read it.
    this.cleanups.push(() => awake.dispose());
    setMouseTargetEnabled(instance.transform.model, false);
    createEffect(() => {
      if (this.disposed) {
        return;
      }
      tags.get();
      const tool = equippedActionEntity(this.hand.get());
      setMouseTargetEnabled(this.inst.transform.model, this.canInteract(tool));
    });
    createEffect(() => {
      if (status.get() === 'removed') {
        this.dispose();
      }
    });
  }

  private canInteract(tool: ComponentActionEntity | undefined): boolean {
    if (this.inst.isRemoved || this.inst.hasTag('INLIMBO')) {
      return false;
    }
    if (this.options.canInteractWithoutTool?.()) {
      return true;
    }
    if (!tool || tool.isRemoved) {
      return false;
    }
    const actions = collectEquippedItemActions(tool, undefined, this.inst, true);
    if (actions.length > 0) {
      return true;
    }
    // The weapon's ATTACK needs the doer's combat, which this policy has none of: combat.lua's two burnable cases.
    const burnable = this.inst.components.burnable;
    if (!tool.components.weapon || !burnable || this.inst.hasTag('stealth')) {
      return false;
    }
    // CanExtinguishTarget, for the ice staff's ATTACK (RANGEDSMOTHER): an extinguisher on a burning or smouldering target.
    if (tool.hasTag('extinguisher') && (burnable.IsSmoldering() || burnable.IsBurning())) {
      return true;
    }
    // CanLightTarget, for the fire staff's ATTACK (RANGEDLIGHT).
    return tool.hasTag('rangedlighter') && burnable.canlight && !burnable.IsBurning() && !this.inst.hasTag('burnt');
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    setMouseTargetEnabled(this.inst.transform.model, false);
    this.cleanups.splice(0).forEach(stop => stop());
  }
}
