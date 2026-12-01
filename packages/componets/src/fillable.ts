import type { WaterSource } from './watersource';

export interface FillableInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
}

/** A source FILL fills from: its watersource component, which Fill uses and an override onfill reads. */
export interface FillSource {
  readonly components: { watersource?: Pick<WaterSource, 'Use' | 'override_fill_uses'> };
}

/**
 * components/fillable.lua. Only the override onfill branch is ported: the filledprefab branch, which swaps the inst for
 * a spawned prefab in its owner's container, has no ported fillable (messagebottleempty, the ocean bottles).
 */
export class Fillable<Inst extends FillableInst = FillableInst> {
  private readonly inst: Inst;
  filledprefab?: string;
  overrideonfillfn?: (inst: Inst, from_object: FillSource | undefined) => boolean;
  acceptsoceanwater = false;
  oceanwatererrorreason?: string;
  private showoceanactionValue = false;

  constructor(inst: Inst) {
    this.inst = inst;
    inst.addTag('fillable');
  }

  get showoceanaction(): boolean {
    return this.showoceanactionValue;
  }
  /** fillable.lua onshowoceanaction: the FILL_OCEAN point action and its impassable-point permission. */
  set showoceanaction(value: boolean) {
    this.showoceanactionValue = value;
    for (const tag of ['fillable_showoceanaction', 'allow_action_on_impassable']) {
      if (value) {
        this.inst.addTag(tag);
      } else {
        this.inst.removeTag(tag);
      }
    }
  }

  Fill(from_object?: FillSource): boolean {
    from_object?.components.watersource?.Use();
    if (this.overrideonfillfn) {
      return this.overrideonfillfn(this.inst, from_object);
    }
    if (this.filledprefab === undefined) {
      return false;
    }
    throw new Error(`fillable.filledprefab ${this.filledprefab} is not ported`);
  }

  /** Entity removal leaves the tags; only RemoveComponent takes them. */
  OnRemoveEntity(): void {}

  OnRemoveFromEntity(): void {
    for (const tag of ['fillable', 'fillable_showoceanaction', 'allow_action_on_impassable']) {
      this.inst.removeTag(tag);
    }
  }
}
