import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { LuaFn } from './luaFn';
import { TheSim } from '../../prefab/src/TheSim';

const TARGET_TAG = 'moonaltarlinktarget';
const ALTARS = ['moon_altar', 'moon_altar_cosmic', 'moon_altar_astral'];
const MIN_DISTANCE_SQUARED = 2.5 ** 2;

export interface MoonAltarLinkHandle {
  readonly inst: PrefabInstance;
  BreakLink(): void;
}

/** The moonstorm manager validates the triangle before spawning the link. */
export interface MoonAltarLinkWorld {
  TestAltarTriangleValid(a: PrefabInstance, b: PrefabInstance, c: PrefabInstance): boolean;
  EstablishLink(altars: readonly PrefabInstance[]): void;
}

/** components/moonaltarlinktarget.lua owns the live link and nearby altar selection. */
export class MoonAltarLinkTarget<Inst extends PrefabInstance = PrefabInstance> {
  private readonly inst: Inst;
  readonly link_radius: number;
  private readonly worldScale: number;
  private readonly world?: MoonAltarLinkWorld;
  private currentLink?: MoonAltarLinkHandle;
  onlinkfn?: LuaFn<[Inst, PrefabInstance]>;
  onlinkbrokenfn?: LuaFn<[Inst, PrefabInstance]>;
  onfoundotheraltarfn?: LuaFn<[Inst, PrefabInstance]>;
  canbelinkedfn?: LuaFn<[Inst], boolean>;

  constructor(inst: Inst, linkRadius: number, worldScale: number, world?: MoonAltarLinkWorld) {
    this.inst = inst;
    this.link_radius = linkRadius;
    this.worldScale = worldScale;
    this.world = world;
    inst.addTag(TARGET_TAG);
  }

  get link(): MoonAltarLinkHandle | undefined {
    return this.currentLink;
  }

  /** moonaltarlink.lua writes each target's link before calling its corresponding callback. */
  SetLink(link: MoonAltarLinkHandle | undefined): void {
    const previous = this.currentLink;
    this.currentLink = link;
    if (link) {
      this.onlinkfn?.(this.inst, link.inst);
    } else if (previous) {
      this.onlinkbrokenfn?.(this.inst, previous.inst);
    }
  }

  CanBeLinked(): boolean {
    return this.canbelinkedfn?.(this.inst) ?? true;
  }

  TryEstablishLink(): void {
    const here = this.inst.getPosition();
    const remaining = new Set(ALTARS);
    remaining.delete(this.inst.prefab);
    const altars: PrefabInstance[] = [this.inst];
    const radius = this.link_radius * this.worldScale;
    const minDistanceSquared = MIN_DISTANCE_SQUARED * this.worldScale ** 2;
    for (const candidate of TheSim.FindEntities(here.x, here.y, here.z, radius, [TARGET_TAG])) {
      if (
        !remaining.has(candidate.prefab) ||
        !candidate.components.moonaltarlinktarget?.CanBeLinked() ||
        here.distanceToSquared(candidate.getPosition()) < minDistanceSquared
      ) {
        continue;
      }
      altars.push(candidate);
      remaining.delete(candidate.prefab);
      this.onfoundotheraltarfn?.(this.inst, candidate);
      if (altars.length === 3) {
        if (this.world?.TestAltarTriangleValid(this.inst, altars[1]!, altars[2]!)) {
          this.world.EstablishLink(altars);
        }
        return;
      }
    }
  }

  OnRemoveFromEntity(): void {
    this.inst.removeTag(TARGET_TAG);
    this.currentLink?.BreakLink();
  }

  OnRemoveEntity(): void {
    this.currentLink?.BreakLink();
  }
}
