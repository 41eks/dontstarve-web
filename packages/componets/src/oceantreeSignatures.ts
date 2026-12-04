/** Constructor signatures for oceantree.lua's components outside this task's display/save scope. */
/** waxable.lua's declarations. WaxPlant needs a registered waxed prefab to perform the conversion. */
export class Waxable {
  private readonly inst: { addTag(tag: string): void; removeTag(tag: string): void };

  constructor(
    inst: { addTag(tag: string): void; removeTag(tag: string): void },
    declaration?: { hasWaxFn: boolean; needsSpray: boolean },
  ) {
    this.inst = inst;
    if (declaration?.hasWaxFn) {
      inst.addTag('waxable');
    }
    if (declaration?.needsSpray) {
      inst.addTag('needswaxspray');
    }
  }

  OnRemoveFromEntity(): void {
    this.inst.removeTag('waxable');
    this.inst.removeTag('needswaxspray');
  }
}
export { WaterPhysics } from './watertreePillarSignatures';
export { LunarHailBuildup } from './pandoraschestSignatures';
