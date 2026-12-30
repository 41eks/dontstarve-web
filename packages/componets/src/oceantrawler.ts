// Scaffold from components/oceantrawler.lua.

import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { GetTime } from '@dontstarve-web/signals';
import { DEGREES } from '../../behaviours/src/simutil';
import { addComponent } from '../../prefab/src/components';
import type { BuildingContainer } from '../../prefab/src/containers';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';
import { Physics } from '../../prefab/src/physics';
import type { EntityTask, PrefabInstance } from '../../prefab/src/prefabInstance';
import type { ReadonlyVector3 } from '../../prefab/src/transform';
import { spawnWorldItem } from '../../prefab/src/worldContext';
import type { OceanTrawlerSpec, OceanTrawlerStateName } from '../../stategraphs/src/SGoceantrawler';
import type { StateGraphInstance } from '../../stategraphs/src/stategraph';
import type { Health } from './health';
import type { HomeSeeker } from './homeseeker';
import { OCEAN_FISH } from './oceanfishdef';
import { Timer } from './timer';
import { TheSim } from '../../prefab/src/TheSim';
import { TheWorld } from '../../prefab/src/TheWorld';

/** What the component reads of ocean_trawler.lua's inst. */
export type OceanTrawlerInst = PrefabInstance & {
  readonly components: { container?: BuildingContainer; oceantrawler?: OceanTrawler };
  readonly AnimState: InstanceAnimState;
  readonly sg: StateGraphInstance<OceanTrawlerInst, OceanTrawlerStateName, OceanTrawlerSpec>;
  /** AnimState:GetSkinBuild. */
  GetSkinBuild(): string | undefined;
};

/** Lua 64-70: what OnSave writes. */
export interface OceanTrawlerSave {
  lowered: boolean;
  elapsedsleeptime: number;
  overflowfish: string[];
  fishescaped: boolean;
}

// Lua 162-164
const INITIAL_LAUNCH_HEIGHT = 2;
const SPEED_XZ = 4;
const SPEED_Y = 16;
// Lua 228-230
const ESCAPE_LAUNCH_HEIGHT = 0;
const ESCAPE_SPEED_XZ = 4;
const ESCAPE_SPEED_Y = 1;
// Lua 305-307
const OCEANTRAWLER_MUST_TAGS = ['oceantrawler'];
const OCEANTRAWLER_CANT_TAGS = ['burnt', 'dead'];
const SHOAL_MUST_TAGS = ['oceanshoalspawner'];
// Lua 387-388
const OCEAN_FISH_TAGS = ['oceanfish'];
const TRAP_NO_TAGS = ['INLIMBO', 'untrappable', '_inventoryitem'];
/** tuning.lua SEG_TIME and OCEAN_TRAWLER_SPAWN_FISH_MODIFIER. */
const SEG_TIME = 30;
const OCEAN_TRAWLER_SPAWN_FISH_MODIFIER = 2;

/** Lua 3-22. */
function UpdateFishNetAnim(inst: OceanTrawlerInst): void {
  // Lua 5. DefaultBurntStructureFn's RemoveComponent("container") comes after its DropEverything has shown the net empty.
  const container = inst.components.container;
  if (container === undefined) {
    return;
  }
  // Lua 6-15
  let symbolname: string;
  if (inst.components.oceantrawler!.HasFishEscaped()) {
    symbolname = 'net_untied';
  } else if (container.IsEmpty()) {
    symbolname = 'net_empty';
  } else if (container.IsFull()) {
    symbolname = 'net_full';
  } else {
    symbolname = 'net_medium';
  }
  // Lua 16-21
  const skinbuild = inst.GetSkinBuild();
  if (skinbuild) {
    inst.AnimState.OverrideItemSkinSymbol('net_empty', skinbuild, symbolname, String(inst.entityId), 'ocean_trawler');
  } else {
    inst.AnimState.OverrideSymbol('net_empty', 'ocean_trawler', symbolname);
  }
}

/** SpawnPrefab(fish) then Transform:SetPosition(pt). */
function SpawnAt(inst: OceanTrawlerInst, prefab: string, pt: ReadonlyVector3): ItemEntity {
  const item = spawnWorldItem(inst, { itemId: prefab, count: 1 });
  inst.worldServices?.dropItem?.(item, pt);
  return item;
}

/** Lua 165-174. */
function launch_away(inst: ItemEntity, launch_height: number, speed_xz: number, speed_y: number): void {
  const physics = Physics(inst);
  if (physics === undefined) {
    return;
  }
  // Lua 167-168
  const { x: ix, z: iz } = inst.getPosition();
  physics.Teleport(ix, launch_height, iz);
  // Not ported (Lua 169): an item's launch has the item body's own friction. inst.Physics:SetFriction(0.2)
  // Lua 171-173
  const angle = (180 - Math.random() * 360) * DEGREES;
  const sina = Math.sin(angle),
    cosa = Math.cos(angle);
  physics.SetVel(speed_xz * cosa, speed_y, speed_xz * sina);
}

/** Lua 218-220. */
function _OnUpdate(self: OceanTrawler): void {
  self.OnUpdate(self.checkperiod);
}

/** Lua 231-259. No caller passes was_sleeping, so an escape while asleep is shown on waking. */
function ProcessFishOverflow(self: OceanTrawler, container: BuildingContainer, was_sleeping?: boolean): void {
  // Lua 232
  const numfish = self.overflowfish.length;
  // Lua 233
  if (Math.random() < self.overflowescapepercent * numfish) {
    // Lua 234
    if (!was_sleeping) {
      // Lua 235
      const pt = self.inst.getPosition();
      // Lua 237-245
      for (let i = 1; i <= container.GetNumSlots(); i++) {
        const item = container.GetItemInSlot(i);
        if (item !== null) {
          const escapedfish = SpawnAt(self.inst, item.prefab, pt);
          launch_away(escapedfish, ESCAPE_LAUNCH_HEIGHT, ESCAPE_SPEED_XZ, ESCAPE_SPEED_Y);
        }
      }
      // Lua 247
      self.inst.sg.goToState('overload');
    }
    // Lua 250-253: container:RemoveAllItems(), then each fish:Remove()
    container.DestroyContents();
    // Lua 255-257
    self.overflowfish = [];
    self.inst.addTag('trawler_fish_escaped');
    self.fishescaped = true;
  }
}

/** Lua 282-303. */
function AddFish(self: OceanTrawler, fishprefab: string): void {
  // Lua 283-286
  const container = self.inst.components.container;
  if (container === undefined) {
    return;
  }
  // Lua 289-292
  const bait = self.GetBait(fishprefab);
  if (bait !== undefined) {
    container.DestroyContentsConditionally((_inst, item) => item === bait);
  }
  // Lua 294
  if (!container.IsFull()) {
    // Lua 295-296
    container.GiveItem(spawnWorldItem(self.inst, { itemId: `${fishprefab}_inv`, count: 1 }));
  } else {
    // Lua 298-299
    self.overflowfish.push(`${fishprefab}_inv`);
    ProcessFishOverflow(self, container);
  }
}

/** Lua 383-385. */
function CheckTrappable(inst: PrefabInstance): boolean {
  const health = (inst.components as { health?: Health }).health;
  return health === undefined || !health.IsDead();
}

/** Lua 24-49: components/oceantrawler.lua `OceanTrawler`. */
export class OceanTrawler {
  readonly inst: OceanTrawlerInst;
  lowered = false;
  /** Lua 28-30, in world units. */
  range = dstUnitsToWorld(2.5);
  nearbytrawlerrange = dstUnitsToWorld(16);
  nearbyshoalrange = dstUnitsToWorld(16);
  checkperiod = 0.75;
  catchfishchance = 0.125;
  sleepcheckperiod = SEG_TIME;
  sleepcatchfishchance = 0.0625;
  baitcatchfishmodifier = 2;
  task?: EntityTask;
  startsleeptime = 0;
  elapsedsleeptime = 0;
  /** The prefabs of the caught fish the full net has no room for. */
  overflowfish: string[] = [];
  overflowescapepercent = 0.2;
  fishescaped = false;

  constructor(inst: OceanTrawlerInst) {
    // Lua 25
    this.inst = inst;
    // Lua 45: inst:AddComponent("timer"), which nothing in the file starts.
    addComponent(inst, 'timer', Timer);
    // Lua 47-48
    inst.ListenForEvent('itemlose', () => UpdateFishNetAnim(inst));
    inst.ListenForEvent('itemget', () => UpdateFishNetAnim(inst));
  }

  /** Lua 51-61. */
  Reset(): void {
    // Lua 52-53
    this.StopUpdating();
    this.lowered = false;
    // Lua 55-56
    this.startsleeptime = 0;
    this.elapsedsleeptime = 0;
    // Lua 58-60
    this.overflowfish = [];
    this.inst.removeTag('trawler_fish_escaped');
    this.fishescaped = false;
  }

  /** Lua 63-73. */
  OnSave(): OceanTrawlerSave {
    return {
      lowered: this.lowered,
      elapsedsleeptime: this.startsleeptime > 0 ? this.elapsedsleeptime + GetTime() - this.startsleeptime : 0,
      overflowfish: [...this.overflowfish],
      fishescaped: this.fishescaped,
    };
  }

  /** Lua 75-95. */
  OnLoad(data?: Partial<OceanTrawlerSave>): void {
    // Lua 76-78
    if (data === undefined) {
      return;
    }
    // Lua 81-87
    this.lowered = data.lowered ?? false;
    if (this.lowered) {
      this.Lower();
      this.inst.minimap.SetIcon('ocean_trawler_down.png');
    } else {
      this.inst.minimap.SetIcon('ocean_trawler.png');
    }
    // Lua 89-91
    this.elapsedsleeptime = data.elapsedsleeptime ?? 0;
    this.overflowfish = [...(data.overflowfish ?? [])];
    this.fishescaped = data.fishescaped ?? false;
    // Lua 92-94
    if (this.fishescaped) {
      this.inst.addTag('trawler_fish_escaped');
    }
  }

  // Not ported (Lua 97-99): GetDebugString, the debug overlay's text.

  /** Lua 101-103. */
  HasCaughtItem(): boolean {
    const container = this.inst.components.container;
    return container !== undefined && !container.IsEmpty();
  }

  /** Lua 105-107. */
  HasFishEscaped(): boolean {
    return this.fishescaped;
  }

  /** Lua 109-111. */
  IsLowered(): boolean {
    return this.lowered;
  }

  /** Lua 113-125. */
  Lower(): void {
    // Lua 114-117
    this.inst.addTag('trawler_lowered');
    this.lowered = true;
    this.inst.sg.goToState('lower');
    this.inst.minimap.SetIcon('ocean_trawler_down.png');
    // Lua 119-122
    const container = this.inst.components.container;
    if (container) {
      container.canbeopened = false;
      container.Close();
    }
    // Lua 124
    this.StartUpdate();
  }

  /** Lua 128-134, which the unported schoolspawner asks. */
  GetOceanTrawlerSpawnChanceModifier(_spawnpoint?: ReadonlyVector3): number {
    // Lua 129-131
    if (this.IsLowered() && this.inst.components.container?.IsFull()) {
      return OCEAN_TRAWLER_SPAWN_FISH_MODIFIER;
    }
    // Lua 133
    return 1;
  }

  /** Lua 136-160. */
  GetBait(eater: string): ItemEntity | undefined {
    // Lua 137-141
    const container = this.inst.components.container;
    const fishdiet = OCEAN_FISH[eater].diet;
    if (container === undefined) {
      return undefined;
    }
    // Lua 143-157
    for (const slot of container.slots) {
      const item = slot.getEntity();
      if (item !== null && item.components.edible !== undefined && !item.hasTag('oceanfish')) {
        for (const v of fishdiet.caneat) {
          if (typeof v === 'string' ? item.hasTag(`edible_${v}`) : v.types.some(v2 => item.hasTag(`edible_${v2}`))) {
            return item;
          }
        }
      }
    }
    // Lua 159
    return undefined;
  }

  /** Lua 176-188. */
  ReleaseOverflowFish(): void {
    // Lua 178-185
    for (const fish of this.overflowfish) {
      const fishprefab = SpawnAt(this.inst, fish, this.inst.getPosition());
      launch_away(fishprefab, INITIAL_LAUNCH_HEIGHT, SPEED_XZ, SPEED_Y);
    }
    // Lua 187
    this.overflowfish = [];
  }

  /** Lua 190-203. */
  Raise(): void {
    // Lua 191-194
    this.inst.removeTag('trawler_lowered');
    this.lowered = false;
    this.inst.sg.goToState('raise');
    this.inst.minimap.SetIcon('ocean_trawler.png');
    // Lua 196-198
    const container = this.inst.components.container;
    if (container) {
      container.canbeopened = true;
    }
    // Lua 200-202
    this.ReleaseOverflowFish();
    UpdateFishNetAnim(this.inst);
  }

  /** Lua 205-209. */
  Fix(): void {
    this.inst.removeTag('trawler_fish_escaped');
    this.fishescaped = false;
    UpdateFishNetAnim(this.inst);
  }

  /** Lua 211-216. */
  StopUpdating(): void {
    if (this.task !== undefined) {
      this.task.Cancel();
      this.task = undefined;
    }
  }

  /** Lua 222-226. */
  StartUpdate(): void {
    if (this.task === undefined) {
      this.task = this.inst.DoPeriodicTask(
        this.checkperiod,
        () => _OnUpdate(this),
        (0.5 + Math.random() * 0.5) * this.checkperiod,
      );
    }
  }

  /** Lua 308-360. */
  SimulateCatchFish(): void {
    // Lua 309-312
    const container = this.inst.components.container;
    if (this.lowered && container && !this.fishescaped) {
      // Lua 313-317
      const pt = this.inst.getPosition();
      const world = this.inst.worldServices;
      const schoolspawner = world?.schoolspawner;
      if (!schoolspawner) {
        return;
      }
      // Lua 319-322
      const fishprefab = schoolspawner.GetFishPrefabAtPoint(pt);
      if (fishprefab === undefined) {
        return;
      }
      // Lua 324. GetTime() counts from the session's start in Lua and from the world's here, so a trawler that has not
      // slept yet has no time to add: Lua's startsleeptime of 0 would add the age of the world.
      if (this.startsleeptime > 0) {
        this.elapsedsleeptime = this.elapsedsleeptime + GetTime() - this.startsleeptime;
      }
      // Lua 325
      const timestocheck = Math.floor(this.elapsedsleeptime / this.sleepcheckperiod);
      // Lua 327-329
      const percent_ocean = schoolspawner.CalcPercentOceanTilesAtPoint(pt, 25);
      const nearbytrawlers = TheSim.FindEntities(
        pt.x,
        pt.y,
        pt.z,
        this.nearbytrawlerrange,
        OCEANTRAWLER_MUST_TAGS,
        OCEANTRAWLER_CANT_TAGS,
      );
      const numtrawlersmodifier = nearbytrawlers.length > 0 ? 1 / nearbytrawlers.length : 1;
      // Lua 331
      const catchfishchance = this.sleepcatchfishchance * percent_ocean * numtrawlersmodifier;
      // Lua 333-350
      for (let i = 1; i <= timestocheck; i++) {
        const bait = this.GetBait(fishprefab);
        const baitchance = bait !== undefined ? this.baitcatchfishmodifier : 1;
        // Lua 337
        if (Math.random() < catchfishchance * baitchance) {
          // Lua 338-342
          AddFish(this, fishprefab);
          if (this.fishescaped) {
            break;
          }
          // Lua 345-349: pushed without a shoal too, as FindEntities answers a table.
          const [shoal] = TheSim.FindEntities(pt.x, pt.y, pt.z, this.nearbyshoalrange, SHOAL_MUST_TAGS);
          TheWorld.PushEvent('ms_shoalfishhooked', shoal);
        }
      }
      // Lua 352-357
      UpdateFishNetAnim(this.inst);
      this.inst.sg.goToState('catch', container.IsEmpty() ? { empty: true } : {});
    }
  }

  /** Lua 362-367. */
  OnEntitySleep(): void {
    // Lua 363
    this.startsleeptime = GetTime();
    // Lua 364-366: the cancelled task stays, and OnEntityWake reads it.
    this.task?.Cancel();
  }

  /** Lua 369-381. */
  OnEntityWake(): void {
    // Lua 370-373
    if (this.task !== undefined) {
      this.task.Cancel();
      this.task = undefined;
      // Lua 375-379
      this.SimulateCatchFish();
      this.elapsedsleeptime = 0;
      this.StartUpdate();
    }
  }

  /** Lua 389-423. */
  OnUpdate(_dt: number): void {
    // Lua 390-391
    const container = this.inst.components.container;
    if (this.lowered && !this.fishescaped && container) {
      // Lua 392: FindEntity, the nearest visible entity but the inst.
      const { x, y, z } = this.inst.getPosition();
      const fish = TheSim.FindEntities(x, y, z, this.range, OCEAN_FISH_TAGS, TRAP_NO_TAGS).find(
        v => v !== this.inst && v.IsVisible() && CheckTrappable(v),
      );
      // Lua 393
      if (fish !== undefined) {
        // Lua 395-397
        const bait = this.GetBait(fish.prefab);
        const baitchance = bait !== undefined ? this.baitcatchfishmodifier : 1;
        if (Math.random() < this.catchfishchance * baitchance) {
          // Lua 398-404. Lua 401's `status` is not read.
          const data: OceanTrawlerSpec['data']['catch'] = {};
          if (container.IsEmpty()) {
            data.empty = true;
          }
          // Lua 406
          AddFish(this, fish.prefab);
          // Lua 409-414
          const home = (fish.components as { homeseeker?: HomeSeeker<PrefabInstance> }).homeseeker?.home;
          // conventions-allow prefab-id-branch: oceantrawler.lua 411 compares the home's prefab itself.
          if (home !== undefined && home.isValid() && home.prefab === 'oceanfish_shoalspawner') {
            TheWorld.PushEvent('ms_shoalfishhooked', home);
          }
          // Lua 416-419
          fish.remove();
          UpdateFishNetAnim(this.inst);
          this.inst.sg.goToState('catch', data);
        }
      }
    }
  }
}
