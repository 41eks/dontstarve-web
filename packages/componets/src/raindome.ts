import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { addComponent } from '../../prefab/src/components';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { ReadonlyVector3 } from '../../prefab/src/transform';
import { RainImmunity } from './rainimmunity';

// Lua 2: how many active domes have each radius.
const _sizes = new Map<number, number>();
// Lua 3: the largest active radius, 0 without a dome.
let _maxsize = 0;

/** Lua 5-8. */
function _reg_active_dome_size(size: number): void {
  // Lua 6: _maxsize = math.max(size, _maxsize)
  _maxsize = Math.max(size, _maxsize);
  // Lua 7: _sizes[size] = (_sizes[size] or 0) + 1
  _sizes.set(size, (_sizes.get(size) ?? 0) + 1);
}

/** Lua 10-22. */
function _unreg_active_dome_size(size: number): void {
  const count = _sizes.get(size)!;
  // Lua 11: _sizes[size] > 1
  if (count > 1) {
    // Lua 12: _sizes[size] = _sizes[size] - 1
    _sizes.set(size, count - 1);
  } else {
    // Lua 14: _sizes[size] = nil
    _sizes.delete(size);
    // Lua 15: size == _maxsize
    if (size === _maxsize) {
      // Lua 16: _maxsize = 0
      _maxsize = 0;
      // Lua 17: pairs(_sizes)
      for (const k of _sizes.keys()) {
        // Lua 18: _maxsize = math.max(k, _maxsize)
        _maxsize = Math.max(k, _maxsize);
      }
    }
  }
}

// Lua 27
const DOME_TAGS = ['raindome'];

/** An entity of the world to search: its TheSim is only asked while a dome is active. */
type DomeWorld = Pick<PrefabInstance, 'TheSim'>;

/** Lua 29-43: the active domes over a ground point. `world` is any entity in the world, for its TheSim. */
export function GetRainDomesAtXZ(world: DomeWorld, point: ReadonlyVector3): PrefabInstance[] {
  // Lua 30: _maxsize <= 0
  if (_maxsize <= 0) {
    // Lua 31: return {}
    return [];
  }
  // Lua 33: TheSim:FindEntities(x, 0, z, _maxsize, DOME_TAGS)
  // Lua 34-41: drops the domes too small to reach the point. <=, not <, to match the spatial hash query.
  return world.TheSim.FindEntities(point, _maxsize, DOME_TAGS).filter(v => {
    const r = v.components.raindome!.GetActiveRadius();
    return r >= _maxsize || v.GetDistanceSqToPoint(point) <= r * r;
  });
}

/** Lua 45-59. `world` is any entity in the world, for its TheSim. */
export function IsUnderRainDomeAtXZ(world: DomeWorld, point: ReadonlyVector3): boolean {
  // Lua 46-58: the same query and distance test as GetRainDomesAtXZ, asking only whether one is left.
  return GetRainDomesAtXZ(world, point).length > 0;
}

/** Lua 63-67. */
function onradius(self: RainDome, radius: number, oldradius: number | undefined): void {
  // Lua 64: self.enabled
  if (self.enabled) {
    // Lua 65: self:SetActiveRadius_Internal(radius, oldradius or 0)
    self.SetActiveRadius_Internal(radius, oldradius ?? 0);
  }
}

// Not ported (Lua 69-78, 95-99): OnActiveRadiusDirty registers the replicated radius on a client; there is one simulation.
//   local function OnActiveRadiusDirty(inst)
//     local self = inst.components.raindome
//     if self._lastactiveradius ~= 0 then
//       _unreg_active_dome_size(self._lastactiveradius)
//     end
//     self._lastactiveradius = self._activeradius:value()
//     if self._lastactiveradius ~= 0 then
//       _reg_active_dome_size(self._lastactiveradius)
//     end
//   end

// Lua 180-181
const TAGS = ['inspectable'];
const NOTAGS = ['INLIMBO'];

/**
 * Lua 80-104: components/raindome.lua `RainDome`. While enabled it is a source of rain immunity for every inspectable
 * entity within its radius. Radii are in world units.
 */
export class RainDome {
  readonly inst: PrefabInstance;
  private _radius: number | undefined;
  enabled: boolean;
  /** Lua 87: the net_float, which the one simulation keeps as a plain value. */
  private _activeradius = 0;
  private targets?: Set<PrefabInstance>;
  private newtargets?: Set<PrefabInstance>;
  private delay?: number;

  constructor(inst: PrefabInstance) {
    // Lua 81: self.inst = inst
    this.inst = inst;
    // Lua 92: self.enabled = false, before the radius: onradius reads it, and Lua's nil is as false.
    this.enabled = false;
    // Lua 91: self.radius = 16
    this.radius = dstUnitsToWorld(16);
  }

  get radius(): number {
    return this._radius!;
  }
  set radius(radius: number) {
    const oldradius = this._radius;
    this._radius = radius;
    onradius(this, radius, oldradius);
  }

  /** Lua 109-111. */
  OnRemoveFromEntity(): void {
    // Lua 110: assert(false)
    throw new Error('raindome cannot be removed from its entity');
  }

  /** Lua 113-117. The targets lose this source by its onremove event. */
  OnRemoveEntity(): void {
    // Lua 114: self._activeradius:value() ~= 0
    if (this._activeradius !== 0) {
      // Lua 115: _unreg_active_dome_size(self._activeradius:value())
      _unreg_active_dome_size(this._activeradius);
    }
  }

  /** Lua 119-121. */
  GetActiveRadius(): number {
    // Lua 120: return self._activeradius:value()
    return this._activeradius;
  }

  /** Lua 126-130. */
  SetRadius(radius: number): void {
    // Lua 128: self.radius = radius
    this.radius = radius;
  }

  /** Lua 132-137. */
  Enable(): void {
    // Lua 133: not self.enabled
    if (!this.enabled) {
      // Lua 134: self.enabled = true
      this.enabled = true;
      // Lua 135: self:SetActiveRadius_Internal(self.radius, 0)
      this.SetActiveRadius_Internal(this.radius, 0);
    }
  }

  /** Lua 139-144. */
  Disable(): void {
    // Lua 140: self.enabled
    if (this.enabled) {
      // Lua 141: self.enabled = false
      this.enabled = false;
      // Lua 142: self:SetActiveRadius_Internal(0, self.radius)
      this.SetActiveRadius_Internal(0, this.radius);
    }
  }

  /** Lua 146-178. */
  SetActiveRadius_Internal(_new: number, old: number): void {
    // Lua 148: new ~= old
    if (_new !== old) {
      // Lua 149: old ~= 0
      if (old !== 0) {
        // Lua 150: _unreg_active_dome_size(old)
        _unreg_active_dome_size(old);
        // Lua 151: new == 0
        if (_new === 0) {
          // Lua 153: pairs(self.targets)
          for (const tgt of this.targets!) {
            // Lua 154: tgt.components.rainimmunity ~= nil and tgt:IsValid()
            if (tgt.components.rainimmunity !== undefined && tgt.isValid()) {
              // Lua 155: tgt.components.rainimmunity:RemoveSource(self.inst)
              tgt.components.rainimmunity.RemoveSource(this.inst);
            }
          }
          // Lua 158: self.targets = nil
          this.targets = undefined;
          // Lua 159: self.newtargets = nil
          this.newtargets = undefined;
          // Lua 160: self.delay = nil
          this.delay = undefined;
          // Lua 161: self.inst:RemoveTag("raindome")
          this.inst.removeTag('raindome');
          // Lua 162: self.inst:StopUpdatingComponent(self)
          this.inst.StopUpdatingComponent(this);
        }
      }
      // Lua 165: new ~= 0
      if (_new !== 0) {
        // Lua 166: old == 0
        if (old === 0) {
          // Lua 168: self.targets = {}
          this.targets = new Set();
          // Lua 169: self.newtargets = {}
          this.newtargets = new Set();
          // Lua 170: self.delay = math.random() * .5
          this.delay = Math.random() * 0.5;
          // Lua 171: self.inst:AddTag("raindome")
          this.inst.addTag('raindome');
          // Lua 172: self.inst:StartUpdatingComponent(self)
          this.inst.StartUpdatingComponent(this);
        }
        // Lua 174: _reg_active_dome_size(new)
        _reg_active_dome_size(_new);
      }
      // Lua 176: self._activeradius:set(new)
      this._activeradius = _new;
    }
  }

  /** Lua 183-216. */
  OnUpdate(dt: number): void {
    // Lua 185: self.delay > dt
    if (this.delay! > dt) {
      // Lua 186: self.delay = self.delay - dt
      this.delay! -= dt;
      // Lua 187: return
      return;
    }
    // Lua 190: local awake = not self.inst:IsAsleep()
    let awake = !this.inst.IsAsleep();
    // Lua 192: local oldtargets = self.targets
    const oldtargets = this.targets!;
    const newtargets = this.newtargets!;
    // Lua 193-194: TheSim:FindEntities(x, y, z, self.radius, TAGS, NOTAGS)
    for (const target of this.inst.TheSim.FindEntities(this.inst.getPosition(), this.radius, TAGS, NOTAGS)) {
      // Lua 195-196: oldtargets[target], cleared
      if (!oldtargets.delete(target)) {
        // Lua 198: not target.components.rainimmunity
        if (!target.components.rainimmunity) {
          // Lua 199: target:AddComponent("rainimmunity")
          addComponent(target, 'rainimmunity', RainImmunity);
        }
        // Lua 201: target.components.rainimmunity:AddSource(self.inst)
        target.components.rainimmunity!.AddSource(this.inst);
      }
      // Lua 203: self.newtargets[target] = true
      newtargets.add(target);
      // Lua 204: awake = awake or not target:IsAsleep()
      awake = awake || !target.IsAsleep();
    }
    // Lua 206: pairs(oldtargets)
    for (const tgt of oldtargets) {
      // Lua 207: tgt.components.rainimmunity ~= nil and tgt:IsValid()
      if (tgt.components.rainimmunity !== undefined && tgt.isValid()) {
        // Lua 208: tgt.components.rainimmunity:RemoveSource(self.inst)
        tgt.components.rainimmunity.RemoveSource(this.inst);
      }
      // Lua 210: oldtargets[tgt] = nil
      oldtargets.delete(tgt);
    }
    // Lua 212: self.targets = self.newtargets
    this.targets = newtargets;
    // Lua 213: self.newtargets = oldtargets, the now empty table
    this.newtargets = oldtargets;
    // Lua 215: self.delay = awake and 1 or 3
    this.delay = awake ? 1 : 3;
  }
}
