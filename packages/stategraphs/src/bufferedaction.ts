import type { SoundEventPath } from '../../prefab/src/sound';

/** books.lua def fields read by SGwilson's book2 state. */
export interface BookDef {
  /** books.lua `fx`: the fx.lua prefab components/book.lua spawns at the reader after a successful read. */
  readonly fx?: string;
  readonly fx_over_prefab?: string;
  readonly fx_under_prefab?: string;
  readonly layer_sound?: { readonly frame?: number; readonly sound: SoundEventPath };
}

/** Entity metadata read by Lua-style action destination functions. */
export interface BufferedActionObject {
  /** The entity's GUID. */
  readonly id?: string;
  readonly prefab?: string;
  readonly spelltype?: string;
  readonly castsound?: import('../../prefab/src/sound').SoundEventPath;
  /** staff.lua inst.projectiledelay: seconds a launched projectile stays hidden. */
  readonly projectiledelay?: number;
  readonly fxcolour?: readonly [number, number, number];
  /** books.lua inst.def / swap_build / swap_prefix and the item's skin build. */
  readonly def?: BookDef;
  readonly swap_build?: string;
  readonly swap_prefix?: string;
  /** AnimState:GetSkinBuild: the skin build of the item, when it is skinned. */
  GetSkinBuild?(): string | undefined;
  getDisplayName?(): string;
  /** entityscript.lua PushEvent, for example SGwilson's startlongaction on the target. */
  PushEvent?(name: string, data?: unknown): void;
  hasTag(tag: string): boolean;
}

/** What an action's fn returns: `success`, or `false, reason` for a failure the actor explains. */
export type ActionResult = void | boolean | { readonly success: boolean; readonly reason?: string };

/** The acting inst, as actions.lua's fns pass `act.doer` to the components they call. */
export type BufferedActionDoer = import('../../componets/src/workable').Worker;

export interface BufferedActionObjects<
  Target extends BufferedActionObject = BufferedActionObject,
  Invobject extends BufferedActionObject = BufferedActionObject,
  Doer extends BufferedActionDoer = BufferedActionDoer,
> {
  readonly doer?: Doer;
  readonly invobject?: Invobject;
  readonly target?: Target;
  /** bufferedaction.lua pos, distance, arrivedist and forced. */
  readonly pos?: { readonly x: number; readonly y: number; readonly z: number };
  readonly distance?: number;
  readonly arrivedist?: number;
  readonly recipe?: string;
  readonly rotation?: number;
  readonly skin?: string;
  readonly forced?: boolean;
}

/**
 * The actor owns one pending action; animation states choose when to execute it. `Target`, `Invobject` and `Doer` are
 * what the action was made with, so code holding the action it made reads them as those entities.
 */
export class BufferedAction<
  Action extends string = string,
  Target extends BufferedActionObject = BufferedActionObject,
  Invobject extends BufferedActionObject = BufferedActionObject,
  Doer extends BufferedActionDoer = BufferedActionDoer,
> {
  readonly action: Action;
  readonly doer: Doer | undefined;
  readonly invobject: Invobject | undefined;
  readonly target: Target | undefined;
  readonly pos: BufferedActionObjects['pos'];
  readonly distance: number | undefined;
  readonly arrivedist: number | undefined;
  readonly recipe: string | undefined;
  readonly rotation: number | undefined;
  readonly skin: string | undefined;
  readonly forced: boolean | undefined;
  /** The reason its fn failed with, which `actionfailed` carries. */
  reason?: string;
  private readonly execute: () => ActionResult;
  private readonly valid: () => boolean;
  private onsuccess: (() => void)[] = [];
  private onfail: (() => void)[] = [];

  constructor(
    action: Action,
    execute: () => ActionResult,
    valid: () => boolean = () => true,
    objects: BufferedActionObjects<Target, Invobject, Doer> = {},
  ) {
    this.action = action;
    this.doer = objects.doer;
    this.invobject = objects.invobject;
    this.target = objects.target;
    this.pos = objects.pos;
    this.distance = objects.distance;
    this.arrivedist = objects.arrivedist;
    this.recipe = objects.recipe;
    this.rotation = objects.rotation;
    this.skin = objects.skin;
    this.forced = objects.forced;
    this.execute = execute;
    this.valid = valid;
  }

  isValid(): boolean {
    return this.valid();
  }
  /** BufferedAction:Do runs the action, then Succeed() or Fail() notifies the pushing behaviour. */
  do(): boolean {
    if (!this.isValid()) {
      return false;
    }
    const result = this.execute();
    const success = typeof result === 'object' ? result.success : result !== false;
    this.reason = typeof result === 'object' ? result.reason : undefined;
    if (success) {
      this.succeed();
    } else {
      this.fail();
    }
    return success;
  }

  addFailAction(fn: () => void): void {
    this.onfail.push(fn);
  }
  addSuccessAction(fn: () => void): void {
    this.onsuccess.push(fn);
  }

  succeed(): void {
    const callbacks = this.onsuccess;
    this.onsuccess = [];
    this.onfail = [];
    for (const callback of callbacks) {
      callback();
    }
  }

  fail(): void {
    const callbacks = this.onfail;
    this.onsuccess = [];
    this.onfail = [];
    for (const callback of callbacks) {
      callback();
    }
  }
}
