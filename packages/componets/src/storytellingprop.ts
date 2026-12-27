/** components/storytellingprop.lua: what a storyteller can tell a story at. */
export class StoryTellingProp {
  private readonly inst: { addTag(tag: string): void; removeTag(tag: string): void };

  constructor(inst: StoryTellingProp['inst']) {
    this.inst = inst;
    // Lua 5
    this.inst.addTag('storytellingprop');
  }

  /** Lua 8-10. */
  OnRemoveFromEntity(): void {
    this.inst.removeTag('storytellingprop');
  }
}
