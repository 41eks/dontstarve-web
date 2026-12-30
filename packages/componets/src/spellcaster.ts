import { TheWorld } from '../../prefab/src/TheWorld';
import type { LuaFn } from './luaFn';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import type * as THREE from 'three';
import type { Combat, CombatInst } from './combat';
import { getDeconstructionRecipe } from './recipes.ts';

export interface SpellCastDoer {
  readonly position: ReadonlyVector3;
  hasTag(tag: string): boolean;
  readonly components: {
    sanity?: { DoDelta(delta: number): void };
    staffsanity?: { DoCastingDelta(delta: number): void };
    combat?: Pick<Combat, 'CanTarget'>;
  };
}

/** The TheWorld.Map queries CanCast makes at a point. */
export interface SpellCastMap {
  isAboveGroundAtPoint(position: THREE.Vector3, allowWater: boolean): boolean;
  isGroundTargetBlocked(position: THREE.Vector3): boolean;
}

/** `pos` is BufferedAction:GetActionPoint(): nil for a cast from the inventory, which has no target either. */
export interface SpellCasterComponent {
  CanCast(doer: SpellCastDoer, target: SpellTarget | undefined, pos: THREE.Vector3 | undefined): boolean;
  CastSpell(target: SpellTarget | undefined, pos: THREE.Vector3 | undefined, doer: SpellCastDoer): void;
  OnRemoveFromEntity(): void;
}

export interface SpellCasterInst {
  AddOrRemoveTag(tag: string, condition: boolean): void;
  addTag(tag: string): void;
  removeTag(tag: string): void;
}

export interface SpellTarget {
  readonly prefab?: string;
  /** target:IsInLimbo() */
  readonly inlimbo?: boolean;
  hasTag(tag: string): boolean;
  /** target.entity:IsVisible() */
  IsVisible?(): boolean;
  readonly components?: {
    readonly health?: { IsDead(): boolean };
    readonly locomotor?: object;
    readonly workable?: { CanBeWorked(): boolean; GetWorkAction(): string | undefined };
  };
  readonly sg?: { readonly stateName: string; hasStateTag(tag: string): boolean };
}

/** spellcaster.lua spell(inst, target, pos, doer); its result is not read. */
export type SpellFn<Inst extends SpellCasterInst = SpellCasterInst> = LuaFn<
  [inst: Inst, target: SpellTarget | undefined, pos: THREE.Vector3 | undefined, doer: SpellCastDoer],
  unknown
>;
/** spellcaster.lua can_cast_fn(doer, target, pos, inst): the doer comes first in the source. */
export type SpellCanCastFn<Inst extends SpellCasterInst = SpellCasterInst> = LuaFn<
  [doer: SpellCastDoer, target: SpellTarget | undefined, pos: THREE.Vector3 | undefined, inst: Inst],
  boolean
>;

/** What the Lua property setters read: the flags and the inst whose tags they set. */
type SpellCasterSelf = { readonly inst: SpellCasterInst; readonly spell?: unknown } & Pick<
  SpellCaster,
  | 'canusefrominventory'
  | 'canuseontargets'
  | 'canonlyuseonrecipes'
  | 'canonlyuseonlocomotors'
  | 'canonlyuseonlocomotorspvp'
  | 'canonlyuseonworkable'
  | 'canonlyuseoncombat'
  | 'canuseonpoint'
  | 'canuseonpoint_water'
  | 'quickcast'
  | 'veryquickcast'
>;

/** Lua 1-47. */
function oncancast(self: SpellCasterSelf): void {
  if (self.spell !== undefined) {
    self.inst.AddOrRemoveTag('castfrominventory', self.canusefrominventory);

    if (self.canuseontargets) {
      self.inst.AddOrRemoveTag(
        'castontargets',
        !(
          self.canonlyuseonrecipes ||
          self.canonlyuseonlocomotors ||
          self.canonlyuseonlocomotorspvp ||
          self.canonlyuseonworkable ||
          self.canonlyuseoncombat
        ),
      );

      self.inst.AddOrRemoveTag('castonrecipes', self.canonlyuseonrecipes);

      if (self.canonlyuseonlocomotorspvp) {
        self.inst.addTag('castonlocomotorspvp');
        self.inst.removeTag('castonlocomotors');
      } else {
        self.inst.removeTag('castonlocomotorspvp');
        self.inst.AddOrRemoveTag('castonlocomotors', self.canonlyuseonlocomotors);
      }

      self.inst.AddOrRemoveTag('castonworkable', self.canonlyuseonworkable);
      self.inst.AddOrRemoveTag('castoncombat', self.canonlyuseoncombat);
    } else {
      self.inst.removeTag('castontargets');
      self.inst.removeTag('castonrecipes');
      self.inst.removeTag('castonlocomotors');
      self.inst.removeTag('castonlocomotorspvp');
      self.inst.removeTag('castonworkable');
      self.inst.removeTag('castoncombat');
    }

    self.inst.AddOrRemoveTag('castonpoint', self.canuseonpoint);
    self.inst.AddOrRemoveTag('castonpointwater', self.canuseonpoint_water);
  } else {
    self.inst.removeTag('castfrominventory');
    self.inst.removeTag('castontargets');
    self.inst.removeTag('castonrecipes');
    self.inst.removeTag('castonlocomotors');
    self.inst.removeTag('castonlocomotorspvp');
    self.inst.removeTag('castonworkable');
    self.inst.removeTag('castoncombat');
    self.inst.removeTag('castonpoint');
  }
}

/** Lua 49-51. */
function onquickcast(self: SpellCasterSelf): void {
  self.inst.AddOrRemoveTag('quickcast', self.quickcast);
}

/** Lua 53-55. */
function onveryquickcast(self: SpellCasterSelf): void {
  self.inst.AddOrRemoveTag('veryquickcast', self.veryquickcast);
}

/** Lua 57-65. */
function onspelltype(self: SpellCasterSelf, newtype: string | undefined, oldtype: string | undefined): void {
  if (oldtype) {
    self.inst.removeTag(oldtype + '_spellcaster');
  }

  if (newtype) {
    self.inst.addTag(newtype + '_spellcaster');
  }
}

/** Lua 144-149: ACTIONS.CHOP / DIG / HAMMER / MINE. */
function IsWorkAction(action: string | undefined): boolean {
  return action === 'CHOP' || action === 'DIG' || action === 'HAMMER' || action === 'MINE';
}

/**
 * Lua 67-103: components/spellcaster.lua `SpellCaster`. Its properties run their Lua setters (Lua 89-103) after each
 * assignment, as the constructor's first ones do. `map` is TheWorld.Map for the item, read when a point is checked.
 */
export class SpellCaster<Inst extends SpellCasterInst = SpellCasterInst> implements SpellCasterComponent {
  readonly inst: Inst;
  onspellcast?: LuaFn<
    [inst: Inst, target: SpellTarget | undefined, pos: THREE.Vector3 | undefined, doer: SpellCastDoer]
  >;
  canuseondead: boolean;
  can_cast_fn?: SpellCanCastFn<Inst>;
  private readonly map: (inst: Inst) => SpellCastMap | undefined;
  private readonly props: {
    spell?: SpellFn<Inst>;
    canusefrominventory: boolean;
    canuseontargets: boolean;
    canonlyuseonrecipes: boolean;
    canonlyuseonlocomotors: boolean;
    canonlyuseonlocomotorspvp: boolean;
    canonlyuseonworkable: boolean;
    canonlyuseoncombat: boolean;
    canuseonpoint: boolean;
    canuseonpoint_water: boolean;
    quickcast: boolean;
    veryquickcast: boolean;
    spelltype?: string;
  } = {
    canusefrominventory: false,
    canuseontargets: false,
    canonlyuseonrecipes: false,
    canonlyuseonlocomotors: false,
    canonlyuseonlocomotorspvp: false,
    canonlyuseonworkable: false,
    canonlyuseoncombat: false,
    canuseonpoint: false,
    canuseonpoint_water: false,
    quickcast: false,
    veryquickcast: false,
  };

  get spell(): SpellFn<Inst> | undefined {
    return this.props.spell;
  }
  set spell(value: SpellFn<Inst> | undefined) {
    this.props.spell = value;
    oncancast(this);
  }
  get canusefrominventory(): boolean {
    return this.props.canusefrominventory;
  }
  set canusefrominventory(value: boolean) {
    this.props.canusefrominventory = value;
    oncancast(this);
  }
  get canuseontargets(): boolean {
    return this.props.canuseontargets;
  }
  set canuseontargets(value: boolean) {
    this.props.canuseontargets = value;
    oncancast(this);
  }
  get canonlyuseonrecipes(): boolean {
    return this.props.canonlyuseonrecipes;
  }
  set canonlyuseonrecipes(value: boolean) {
    this.props.canonlyuseonrecipes = value;
    oncancast(this);
  }
  get canonlyuseonlocomotors(): boolean {
    return this.props.canonlyuseonlocomotors;
  }
  set canonlyuseonlocomotors(value: boolean) {
    this.props.canonlyuseonlocomotors = value;
    oncancast(this);
  }
  get canonlyuseonlocomotorspvp(): boolean {
    return this.props.canonlyuseonlocomotorspvp;
  }
  set canonlyuseonlocomotorspvp(value: boolean) {
    this.props.canonlyuseonlocomotorspvp = value;
    oncancast(this);
  }
  get canonlyuseonworkable(): boolean {
    return this.props.canonlyuseonworkable;
  }
  set canonlyuseonworkable(value: boolean) {
    this.props.canonlyuseonworkable = value;
    oncancast(this);
  }
  get canonlyuseoncombat(): boolean {
    return this.props.canonlyuseoncombat;
  }
  set canonlyuseoncombat(value: boolean) {
    this.props.canonlyuseoncombat = value;
    oncancast(this);
  }
  get canuseonpoint(): boolean {
    return this.props.canuseonpoint;
  }
  set canuseonpoint(value: boolean) {
    this.props.canuseonpoint = value;
    oncancast(this);
  }
  get canuseonpoint_water(): boolean {
    return this.props.canuseonpoint_water;
  }
  set canuseonpoint_water(value: boolean) {
    this.props.canuseonpoint_water = value;
    oncancast(this);
  }
  get quickcast(): boolean {
    return this.props.quickcast;
  }
  set quickcast(value: boolean) {
    this.props.quickcast = value;
    onquickcast(this);
  }
  get veryquickcast(): boolean {
    return this.props.veryquickcast;
  }
  set veryquickcast(value: boolean) {
    this.props.veryquickcast = value;
    onveryquickcast(this);
  }
  get spelltype(): string | undefined {
    return this.props.spelltype;
  }
  set spelltype(value: string | undefined) {
    const old = this.props.spelltype;
    this.props.spelltype = value;
    onspelltype(this, value, old);
  }

  constructor(inst: Inst, map: (inst: Inst) => SpellCastMap | undefined = () => undefined) {
    this.map = map;
    this.inst = inst;
    this.onspellcast = undefined;
    this.canusefrominventory = false;
    this.canuseontargets = false;
    this.canuseondead = false;
    this.canonlyuseonrecipes = false;
    this.canonlyuseonlocomotors = false;
    this.canonlyuseonlocomotorspvp = false;
    this.canonlyuseonworkable = false;
    this.canonlyuseoncombat = false;
    this.canuseonpoint = false;
    this.canuseonpoint_water = false;
    this.spell = undefined;
    this.quickcast = false;
    this.veryquickcast = false;

    this.spelltype = undefined;
  }

  /** TheWorld.Map, which a point-cast prefab passes to addComponent. */
  private Map(): SpellCastMap {
    const map = this.map(this.inst);
    if (map === undefined) {
      throw new Error('A spellcaster that casts on points needs TheWorld.Map');
    }
    return map;
  }

  /** Lua 105-116. */
  OnRemoveFromEntity(): void {
    this.inst.removeTag('castfrominventory');
    this.inst.removeTag('castontargets');
    this.inst.removeTag('castonrecipes');
    this.inst.removeTag('castonlocomotors');
    this.inst.removeTag('castonlocomotorspvp');
    this.inst.removeTag('castonworkable');
    this.inst.removeTag('castoncombat');
    this.inst.removeTag('castonpoint');
    this.inst.removeTag('quickcast');
    this.inst.removeTag('veryquickcast');
  }

  /** Lua 118-120. */
  SetSpellFn(fn: SpellFn<Inst> | undefined): void {
    this.spell = fn;
  }

  /** Lua 122-124. */
  SetOnSpellCastFn(fn: SpellCaster<Inst>['onspellcast']): void {
    this.onspellcast = fn;
  }

  /** Lua 126-128. */
  SetCanCastFn(fn: SpellCanCastFn<Inst> | undefined): void {
    this.can_cast_fn = fn;
  }

  /** Lua 130-132. */
  SetSpellType(type: string | undefined): void {
    this.spelltype = type;
  }

  /** Lua 134-142. */
  CastSpell(target: SpellTarget | undefined, pos: THREE.Vector3 | undefined, doer: SpellCastDoer): void {
    if (this.spell !== undefined) {
      this.spell(this.inst, target, pos, doer);

      if (this.onspellcast !== undefined) {
        this.onspellcast(this.inst, target, pos, doer);
      }
    }
  }

  /** Lua 151-200; the cast_fail_reason of can_cast_fn (Lua 160-166) is not returned. */
  CanCast(doer: SpellCastDoer, target: SpellTarget | undefined, pos: THREE.Vector3 | undefined): boolean {
    if (this.spell === undefined) {
      return false;
    } else if (this.spelltype !== undefined && !doer.hasTag(this.spelltype + '_spelluser')) {
      return false;
    } else if (target === undefined) {
      if (pos === undefined) {
        return this.canusefrominventory;
      } else {
        let can_cast = true;
        if (this.can_cast_fn !== undefined) {
          can_cast = this.can_cast_fn(doer, undefined, pos, this.inst);
        }

        if (!can_cast) {
          return can_cast;
        }

        if (this.canuseonpoint) {
          const Map = this.Map();
          return Map.isAboveGroundAtPoint(pos, this.canuseonpoint_water) && !Map.isGroundTargetBlocked(pos);
        } else if (this.canuseonpoint_water) {
          const Map = this.Map();
          return TheWorld.Map.IsOceanAtPoint(pos.x, pos.y, pos.z) && !Map.isGroundTargetBlocked(pos);
        } else {
          return false;
        }
      }
    } else if (
      target.inlimbo === true ||
      target.IsVisible?.() === false ||
      (target.components?.health !== undefined && target.components.health.IsDead() && !this.canuseondead) ||
      (target.sg !== undefined &&
        (target.sg.stateName === 'death' ||
          target.sg.hasStateTag('flight') ||
          target.sg.hasStateTag('invisible') ||
          target.sg.hasStateTag('nospellcasting')))
    ) {
      return false;
    } else {
      // Lua 190: AllRecipes[target.prefab] and not its no_deconstruction, as getDeconstructionRecipe reads them.
      // Lua 193: TheNet:GetPVPEnabled() is false in single player.
      return (
        this.canuseontargets &&
        ((this.canonlyuseonrecipes &&
          target.prefab !== undefined &&
          getDeconstructionRecipe({ prefab: target.prefab, hasTag: tag => target.hasTag(tag) }) !== undefined) ||
          (target.components?.locomotor !== undefined &&
            ((this.canonlyuseonlocomotors && !this.canonlyuseonlocomotorspvp) ||
              (this.canonlyuseonlocomotorspvp &&
                (Object.is(target, doer) || !(target.hasTag('player') && doer.hasTag('player')))))) ||
          (this.canonlyuseonworkable &&
            target.components?.workable !== undefined &&
            target.components.workable.CanBeWorked() &&
            IsWorkAction(target.components.workable.GetWorkAction())) ||
          // Lua 196: a spell target is an entity, which CanTarget reads as the CombatInst it is.
          (this.canonlyuseoncombat && doer.components.combat?.CanTarget(target as unknown as CombatInst) === true) ||
          (this.can_cast_fn !== undefined && this.can_cast_fn(doer, target, pos, this.inst)))
      );
    }
  }
}
