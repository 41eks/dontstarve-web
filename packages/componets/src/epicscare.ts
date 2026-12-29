import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { TheSim } from '../../prefab/src/TheSim';

/** components/epicscare.lua, with range in world units. */
export class EpicScare {
  range = dstUnitsToWorld(15);
  defaultduration = 5;
  scaremusttags?: readonly string[];
  scareexcludetags: readonly string[] = ['epic', 'INLIMBO'];
  scareoneoftags: readonly string[] = ['_combat', 'locomotor'];
  private readonly inst: PrefabInstance;

  /** Lua 1-8. */
  constructor(inst: PrefabInstance) {
    this.inst = inst;
  }

  /** Lua 10-12. */
  SetRange(range: number): void {
    this.range = range;
  }

  /** Lua 14-16. */
  SetDefaultDuration(duration: number): void {
    this.defaultduration = duration;
  }

  /** Lua 18-26. */
  Scare(duration?: number): void {
    const { x, y, z } = this.inst.getPosition();
    const ents = TheSim.FindEntities(
      x,
      y,
      z,
      this.range,
      this.scaremusttags,
      this.scareexcludetags,
      this.scareoneoftags,
    );
    for (const v of ents as PrefabInstance[]) {
      const { health } = v.components as { health?: { IsDead(): boolean } };
      if (v !== this.inst && v.IsVisible() && !health?.IsDead()) {
        v.PushEvent('epicscare', { scarer: this.inst, duration: duration ?? this.defaultduration });
      }
    }
  }
}
