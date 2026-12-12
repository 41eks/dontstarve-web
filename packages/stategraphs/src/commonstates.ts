interface AnimationStateHost {
  readonly AnimState: { AnimDone(): boolean; PlayAnimation(name: string, loop?: boolean): void };
}

interface CommonStateHost<Name extends string> extends AnimationStateHost {
  readonly sg: { goToState(name: Name): void; hasStateTag(tag: string): boolean };
}

export function idleonanimover(inst: CommonStateHost<'idle'>): void {
  if (inst.AnimState.AnimDone()) {
    inst.sg.goToState('idle');
  }
}

export function sleeponanimover(inst: CommonStateHost<'sleeping'>): void {
  if (inst.AnimState.AnimDone()) {
    inst.sg.goToState('sleeping');
  }
}

export function onwakeup(inst: CommonStateHost<'wake'>): void {
  if (!inst.sg.hasStateTag('nowake')) {
    inst.sg.goToState('wake');
  }
}

export function onentersleeping(inst: AnimationStateHost, clip: string): void {
  inst.AnimState.PlayAnimation(clip);
}

export function walkonanimover(inst: CommonStateHost<'walk'>): void {
  if (inst.AnimState.AnimDone()) {
    inst.sg.goToState('walk');
  }
}

export function walkontimeout(inst: CommonStateHost<'walk'>): void {
  inst.sg.goToState('walk');
}

export function onstep(inst: { readonly SoundEmitter?: { PlaySound(name: string): void } }): void {
  inst.SoundEmitter?.PlaySound('dontstarve/movement/run_dirt');
}
