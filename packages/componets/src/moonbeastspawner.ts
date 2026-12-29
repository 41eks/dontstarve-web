import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { Vector3 } from 'three';
import type { BrainWorld, Vec3 } from '../../behaviours/src/types';
import { FindWalkableOffset } from '../../behaviours/src/simutil';
import type { EntityTask, PrefabInstance } from '../../prefab/src/prefabInstance';
import { luaFunction } from './luaTrace';
import { TheWorld } from '../../prefab/src/TheWorld';
import { TheSim } from '../../prefab/src/TheSim';

const TWOPI = Math.PI * 2;
/** math.random(n) */
const random = (n: number): number => Math.floor(Math.random() * n) + 1;

/** What the spawner calls on the brain of a moon beast: moonbeastbrain.lua ForcePetrify. */
interface MoonBeastBrainLike {
  ForcePetrify?(): void;
}
type CrowdControl = Map<PrefabInstance, 'sleeping' | 'frozen'>;

// Lua 19-23
const MOONBEASTS = [
  'moonhound',
  // Not ported (Lua 22): "moonpig", prefabs/pigman.lua's moon_fn; the prefab is not ported.
] as const;

/** SpawnPrefab(prefab), then Transform:SetPosition: the world services set the new entity down where it belongs. */
function SpawnPrefab(moonbase: PrefabInstance, prefab: string, position: Vector3): PrefabInstance {
  const spawned = moonbase.worldServices?.spawnPrefab?.(prefab, position);
  if (spawned === undefined) {
    throw new Error(`${moonbase.prefab} has no world to spawn ${prefab} in`);
  }
  return spawned;
}

// Lua 25-41
const MorphMoonBeast = luaFunction('MorphMoonBeast', (old: PrefabInstance, moonbase: PrefabInstance): void => {
  if (!(old.components.health !== undefined && old.components.health.IsDead())) {
    const rot = old.rotation;
    // Not ported (Lua 29): local oldprefab, which nothing reads.
    // Not ported (Lua 30): a werepig becomes "moonpig", which is not ported; DoSpawn does not claim werepigs.
    const newprefab = 'moonhound';
    const _new = SpawnPrefab(moonbase, newprefab, old.getPosition());
    _new.components.entitytracker!.TrackEntity('moonbase', moonbase);
    _new.setRotation(rot);
    old.PushEvent('detachchild');
    _new.PushEvent('moontransformed', { old });
    old.persists = false;
    old.Hide();
    old.DoTaskInTime(0, () => old.remove());
  }
});

// Lua 43-59
const CheckCCToFree = luaFunction(
  'CheckCCToFree',
  (oldcc: CrowdControl, newcc: CrowdControl, tofree: PrefabInstance[], target: PrefabInstance): void => {
    //On top of breaking petrification, moon charge
    //also overpowers some lesser disabling effects
    const { health, sleeper, freezable } = target.components;
    if (health !== undefined && health.IsDead()) {
      return;
    } else if (sleeper !== undefined && sleeper.IsAsleep()) {
      newcc.set(target, 'sleeping');
    } else if (freezable !== undefined && freezable.IsFrozen() && !freezable.IsThawing()) {
      newcc.set(target, 'frozen');
    } else {
      return;
    }

    if (newcc.get(target) === oldcc.get(target)) {
      tofree.push(target);
    }
  },
);

/** FindWalkableOffset(pos, angle, radius, 16, false, true), over TheWorld.Map's land tiles. */
function WalkableOffset(pos: Vector3, radius: number): Vec3 | undefined {
  const map: Pick<BrainWorld, 'isAboveGroundAtPoint'> = {
    isAboveGroundAtPoint: (x, y, z) => TheWorld.Map.IsAboveGroundAtPoint(x, y, z),
  };
  return FindWalkableOffset(map, pos, Math.random() * TWOPI, radius, 16)?.offset;
}

// Lua 61-63
const SPAWN_CANT_TAGS = ['INLIMBO'];
const SPAWN_ONEOF_TAGS = [/*"moonbeast",*/ 'gargoyle', 'werepig', 'hound'];
const SPAWN_WALLS_ONEOF_TAGS = ['wall', 'playerskeleton'];
// Lua 64-174
const DoSpawn = luaFunction('DoSpawn', (inst: PrefabInstance, self: MoonBeastSpawner): void => {
  const pos = inst.getPosition();
  const ents = TheSim.FindEntities(pos.x, pos.y, pos.z, self.range, undefined, SPAWN_CANT_TAGS, SPAWN_ONEOF_TAGS);
  let offscreenworkers: PrefabInstance[] | undefined;
  const newcc: CrowdControl = new Map();
  const tofree: PrefabInstance[] = [];
  if (inst.IsAsleep()) {
    offscreenworkers = [];
    if (self.cc!.size > 0) {
      self.cc = new Map();
    }
  }

  for (const v of ents) {
    if (!(v.hasTag('moonbeast') || v.hasTag('gargoyle') || v.hasTag('clay'))) {
      //claim regular werepigs and hounds
      if (v.hasTag('werepig')) {
        // Not ported (Lua 81-95): claiming a werepig as "moonpig" (prefabs/pigman.lua moon_fn), which is not ported. It
        // still counts towards maxspawns, as every found entity does.
      } else if (!v.sg!.hasStateTag('busy')) {
        MorphMoonBeast(v, inst);
      } else {
        if (!v._morphmoonbeast) {
          v._morphmoonbeast = true;
          v.ListenForEvent('newstate', () => {
            if (!v.sg!.hasStateTag('busy') && v._morphmoonbeast === true) {
              v._morphmoonbeast = v.DoTaskInTime(0, () => MorphMoonBeast(v, inst));
            }
          });
        }
        if (offscreenworkers === undefined) {
          CheckCCToFree(self.cc!, newcc, tofree, v);
        }
      }
    } else if (offscreenworkers === undefined) {
      CheckCCToFree(self.cc!, newcc, tofree, v);
    } else if (v.components.combat !== undefined && Math.random() < 0.25) {
      //do random work when off-screen
      offscreenworkers.push(v);
    }
  }

  if (offscreenworkers === undefined) {
    for (let i = 1, last = Math.min(tofree.length, random(2)); i <= last; i++) {
      const [ent] = tofree.splice(random(tofree.length) - 1, 1);
      const { sleeper, freezable } = ent.components;
      if (sleeper !== undefined && sleeper.IsAsleep()) {
        sleeper.WakeUp();
      } else if (freezable !== undefined && freezable.IsFrozen() && !freezable.IsThawing()) {
        freezable.Thaw();
      }
      newcc.delete(ent);
    }
    self.cc = newcc;
  } else if (offscreenworkers.length > 0) {
    const walls = TheSim.FindEntities(
      pos.x,
      pos.y,
      pos.z,
      dstUnitsToWorld(10),
      undefined,
      undefined,
      SPAWN_WALLS_ONEOF_TAGS,
    );
    for (const v of walls) {
      if (random(self.maxspawns * 2 + 1) <= offscreenworkers.length) {
        const { health, workable } = v.components;
        if (health !== undefined && !health.IsDead()) {
          //walls
          health.Kill();
        } else if (workable !== undefined && workable.CanBeWorked()) {
          //skellies
          workable.Destroy(inst);
        }
      }
    }
    for (const v of offscreenworkers) {
      inst.components.workable!.WorkedBy(v, 1);
      if (!self.started) {
        return;
      }
    }
  }

  let maxwavespawn = random(2);
  for (let i = ents.length + 1; i <= self.maxspawns; i++) {
    let offset: Vec3 | undefined;
    if (inst.IsAsleep()) {
      const numattempts = 3;
      const minrange = dstUnitsToWorld(3);
      for (let attempt = 1; attempt <= numattempts; attempt++) {
        const maxrange = Math.max(minrange, minrange + (0.9 * (self.range - minrange) * attempt) / numattempts);
        offset = WalkableOffset(pos, minrange + Math.random() * (maxrange - minrange));
        if (offset === undefined) {
          // Lua 144 indexes the offset unchecked; without a walkable one the attempt has no point to test.
          continue;
        }
        const point = pos.clone().set(pos.x + offset.x, 0, pos.z + offset.z);
        const collisions = TheSim.FindEntities(
          point.x,
          point.y,
          point.z,
          dstUnitsToWorld(4),
          undefined,
          SPAWN_CANT_TAGS,
        );
        for (const collision of collisions) {
          const r = collision.getPhysicsRadius(0) + dstUnitsToWorld(1);
          if (collision.GetDistanceSqToPoint(point) < r * r) {
            offset = undefined;
            break;
          }
        }
        if (offset !== undefined) {
          break;
        }
      }
    } else {
      offset = WalkableOffset(pos, self.range);
    }
    if (offset !== undefined) {
      const creature = SpawnPrefab(
        inst,
        MOONBEASTS[random(MOONBEASTS.length) - 1],
        pos.clone().set(pos.x + offset.x, 0, pos.z + offset.z),
      );
      creature.components.entitytracker!.TrackEntity('moonbase', inst);
      creature.ForceFacePoint(pos);
      creature.components.spawnfader!.FadeIn();
      if (maxwavespawn > 1) {
        maxwavespawn = maxwavespawn - 1;
      } else {
        return;
      }
    }
  }
});

// Lua 176-177
const PETRIFY_MUST_TAGS = ['moonbeast'];
const PETRIFY_CANT_TAGS = ['INLIMBO'];

/**
 * components/moonbeastspawner.lua: while a moon base charges, morphs the hounds around it into moonhounds, frees them
 * from sleep and ice, spawns more at its edge, and works the base for them off screen. `range` is world units.
 */
export class MoonBeastSpawner {
  private readonly inst: PrefabInstance;
  started = false;
  range = dstUnitsToWorld(30);
  period = 3;
  maxspawns = 6;
  task?: EntityTask;
  cc?: CrowdControl;

  constructor(inst: PrefabInstance) {
    this.inst = inst;
  }

  // Lua 12-17
  OnRemoveFromEntity(): void {
    if (this.task !== undefined) {
      this.task.Cancel();
      this.task = undefined;
    }
  }

  // Lua 178-189
  ForcePetrify(): void {
    const { x, y, z } = this.inst.getPosition();
    const ents = TheSim.FindEntities(x, y, z, this.range, PETRIFY_MUST_TAGS, PETRIFY_CANT_TAGS);
    for (const v of ents) {
      if (v.brain !== undefined) {
        (v.brain as MoonBeastBrainLike).ForcePetrify!();
      }
      if (v.IsAsleep()) {
        v.PushEvent('moonpetrify');
      }
    }
  }

  // Lua 192-205
  Start(): void {
    if (!this.started) {
      this.started = true;

      // Not ported (Lua 191, 196-200): v:Reanimate(self.inst) on the "gargoyle" entities in range; prefabs/gargoyles.lua
      // is not ported.
      //     local ents = TheSim:FindEntities(x, y, z, self.range, GARGOYLE_TAGS)
      //     for i, v in ipairs(ents) do
      //         v:Reanimate(self.inst)
      //     end

      this.task = this.inst.DoPeriodicTask(this.period, inst => DoSpawn(inst, this));
      this.cc = new Map();
    }
  }

  // Lua 207-219
  Stop(): void {
    if (this.started) {
      this.started = false;
      this.task!.Cancel();
      this.task = undefined;
      this.cc = undefined;

      //Normally the brain will handle petrification after some time instead
      if (this.inst.IsAsleep()) {
        this.ForcePetrify();
      }
    }
  }
}
