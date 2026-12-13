import type { EventListening } from './entityEvents';

/** An attacker as OnAttacked and OnReactivate change it: its shadowdominance tag and its task to restore it. */
export interface ShadowDominanceHolder {
  isValid(): boolean;
  hasTag(tag: string): boolean;
  addTag(tag: string): void;
  removeTag(tag: string): void;
  DoTaskInTime(time: number, fn: () => void): { Cancel(): void };
  /** inventory:EquipHasTag; a creature's inventory may lack it, and then wears nothing that grants dominance. */
  readonly components: { readonly inventory?: object };
}

/** A shadowsubmissive target test reads only these. */
export type ShadowDominanceTarget = Pick<ShadowDominanceHolder, 'isValid' | 'hasTag' | 'components'>;

export interface ShadowSubmissiveInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
  ListenForEvent: EventListening['ListenForEvent'];
}

/**
 * attacker._shadowdsubmissive_task: one task per attacker, shared by every shadowsubmissive creature it hits, as the
 * Lua field on the attacker is.
 */
const shadowsubmissiveTasks = new WeakMap<ShadowDominanceHolder, { Cancel(): void }>();

/** inventory ~= nil and inventory:EquipHasTag(tag). */
function EquipHasTag(inventory: object | undefined, tag: string): boolean {
  return inventory !== undefined && 'EquipHasTag' in inventory && typeof inventory.EquipHasTag === 'function'
    ? inventory.EquipHasTag(tag) === true
    : false;
}

/** Lua 3-14: the attacker's dominance returns from its equipment or its inherentshadowdominance tag. */
function OnReactivate(attacker: ShadowDominanceHolder): void {
  shadowsubmissiveTasks.delete(attacker);

  if (EquipHasTag(attacker.components.inventory, 'shadowdominance')) {
    attacker.addTag('shadowdominance');
    return;
  }

  if (attacker.hasTag('inherentshadowdominance')) {
    attacker.addTag('shadowdominance');
  }
}

/** Whether the attacked event's attacker can hold the shadowdominance tag; every entity can in Lua. */
function isDominanceHolder(attacker: object): attacker is ShadowDominanceHolder {
  return 'addTag' in attacker && 'removeTag' in attacker && 'DoTaskInTime' in attacker;
}

/**
 * components/shadowsubmissive.lua: works with the shadowdominance component and the inherentshadowdominance tag. A
 * shadow creature submits to a target that holds the shadowdominance tag; hitting it takes the attacker's tag away
 * for forgetattackertime seconds, after which the tag returns while its equipment or nature still grants it.
 */
export class ShadowSubmissive {
  private readonly inst: ShadowSubmissiveInst;
  forgetattackertime = 12;
  private readonly stopListening: () => void;

  constructor(inst: ShadowSubmissiveInst) {
    this.inst = inst;

    // V2C: Recommended to explicitly add tag to prefab pristine state
    inst.addTag('shadowsubmissive');

    // Lua 16-25: OnAttacked.
    this.stopListening = inst.ListenForEvent('attacked', (_inst, data) => {
      const attacker: object | undefined = data?.attacker;
      if (attacker === undefined || !isDominanceHolder(attacker)) {
        return;
      }
      const task = shadowsubmissiveTasks.get(attacker);
      if (task !== undefined) {
        task.Cancel();
      } else {
        attacker.removeTag('shadowdominance');
      }
      shadowsubmissiveTasks.set(
        attacker,
        attacker.DoTaskInTime(this.forgetattackertime, () => OnReactivate(attacker)),
      );
    });
  }

  /** Lua 38-41. The Lua removes the tag through a nil global `inst`; this removes it from the component's inst. */
  OnRemoveFromEntity(): void {
    this.inst.removeTag('shadowsubmissive');
    this.stopListening();
  }

  /** Lua 43-45. */
  ShouldSubmitToTarget(target: ShadowDominanceTarget | undefined): boolean {
    return target !== undefined && target.isValid() && target.hasTag('shadowdominance');
  }

  /** Lua 47-56. */
  TargetHasDominance(target: ShadowDominanceTarget | undefined): boolean {
    return (
      target !== undefined &&
      target.isValid() &&
      (EquipHasTag(target.components.inventory, 'shadowdominance') || target.hasTag('inherentshadowdominance'))
    );
  }
}
