import { createMemo, createSignal, readonlySignal, type Memo, type ReadonlySignal } from '@dontstarve-web/signals';
import type { ArchiveSpriteCommands } from '../../display/src/spriteState';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';

/** A colour cube per colourcube.lua phase: the paths below the data root, as playervision.lua names them. */
export type PlayerVisionCCTable = Readonly<Record<'day' | 'dusk' | 'night' | 'full_moon', string>>;

/** A cc phase fn: how colourcube.lua blends to and from the table. Only NIGHTVISION_PHASEFN is ported. */
export interface PlayerVisionCCPhaseFn {
  readonly blendtime: number;
  readonly events: readonly string[];
}

declare module './entityEvents' {
  interface EntityEventData {
    /** playervision.lua UpdateCCTable: the new cc table, or nil. */
    ccoverrides: PlayerVisionCCTable | undefined;
    /** playervision.lua UpdateCCTable: the new cc phase fn, or nil. */
    ccphasefn: PlayerVisionCCPhaseFn | undefined;
    /** playervision.lua OnEquipChanged / ForceNightVision: whether the player now sees in the dark. */
    nightvision: boolean;
    /** playervision.lua SetGhostVision. */
    ghostvision: boolean;
  }
}

/** The player as playervision.lua reads it: its equipped items' tags, as inst.replica.inventory:EquipHasTag. */
export type PlayerVisionInst = PrefabInstance<ArchiveSpriteCommands> & {
  readonly components: { readonly inventory?: { EquipHasTag(tag: string): boolean }; playervision?: PlayerVision };
};

/** Lua 1-7. */
export const GHOSTVISION_COLOURCUBES: PlayerVisionCCTable = {
  day: 'images/colour_cubes/ghost_cc.tex',
  dusk: 'images/colour_cubes/ghost_cc.tex',
  night: 'images/colour_cubes/ghost_cc.tex',
  full_moon: 'images/colour_cubes/ghost_cc.tex',
};

/** Lua 9-15. */
export const NIGHTVISION_COLOURCUBES: PlayerVisionCCTable = {
  day: 'images/colour_cubes/mole_vision_off_cc.tex',
  dusk: 'images/colour_cubes/mole_vision_on_cc.tex',
  night: 'images/colour_cubes/mole_vision_on_cc.tex',
  full_moon: 'images/colour_cubes/mole_vision_off_cc.tex',
};

/** Lua 17-22. Its fn is nil: colourcube.lua keeps the world's phase. */
const NIGHTVISION_PHASEFN: PlayerVisionCCPhaseFn = {
  blendtime: 0.25,
  events: [],
};

// Not ported (Lua 24-39): NIGHTMARE_COLORCUBES and NIGHTMARE_PHASEFN, as the ruins' nightmare phase and changearea are
// not ported.
//   local NIGHTMARE_COLORCUBES = { calm = "images/colour_cubes/ruins_dark_cc.tex", warn = ..., wild = ..., dawn = ... }
//   local NIGHTMARE_PHASEFN = { blendtime = 8, events = { "nightmarephasechanged" }, fn = ... }

/** woodie.lua BEAVERVISION_COLOURCUBES, which his were forms push. */
export const BEAVERVISION_COLOURCUBES: PlayerVisionCCTable = {
  day: 'images/colour_cubes/beaver_vision_cc.tex',
  dusk: 'images/colour_cubes/beaver_vision_cc.tex',
  night: 'images/colour_cubes/beaver_vision_cc.tex',
  full_moon: 'images/colour_cubes/beaver_vision_cc.tex',
};

/** Every cc table UpdateCCTable can choose, for the colour cube's owner to load. */
export const PLAYERVISION_CCTABLES: readonly PlayerVisionCCTable[] = [
  GHOSTVISION_COLOURCUBES,
  NIGHTVISION_COLOURCUBES,
  BEAVERVISION_COLOURCUBES,
];

/** An entry of the forced night vision stack. */
interface ForcedNightVision {
  readonly source: object;
  readonly priority: number;
  readonly cctable?: PlayerVisionCCTable;
  readonly blend?: boolean;
}

/** Lua 41-80. */
function OnEquipChanged(inst: PlayerVisionInst): void {
  // Lua 42: local self = inst.components.playervision
  const self = inst.components.playervision;
  if (!self) {
    throw new Error('OnEquipChanged needs the playervision component');
  }
  // Lua 43: self.nightvision == not inst.replica.inventory:EquipHasTag("nightvision")
  if (self.nightvision === !inst.components.inventory?.EquipHasTag('nightvision')) {
    // Lua 44: self.nightvision = not self.nightvision
    self.nightvision = !self.nightvision;
    // Lua 45: not self.forcenightvision
    if (!self.forcenightvision) {
      // Lua 46: self:UpdateCCTable()
      self.UpdateCCTable();
      // Lua 47: inst:PushEvent("nightvision", self.nightvision)
      inst.PushEvent('nightvision', self.nightvision);
    }
  }
  // Not ported (Lua 50-79): goggle, nutrients, scrap monocle, inspectacles and rose glasses vision, as no ported item
  // has their tags.
  //   if self.gogglevision == not inst.replica.inventory:EquipHasTag("goggles") then
  //   self.gogglevision = not self.gogglevision
  //   if not self.forcegogglevision then inst:PushEvent("gogglevision", { enabled = self.gogglevision }) end
  //   end
  //   ... nutrientsvision, scrapmonolevision, inspectaclesvision and roseglassesvision alike.
}

/** Lua 82-96. */
function OnInit(inst: PlayerVisionInst, _self: PlayerVision): void {
  // Lua 83: inst:ListenForEvent("equip", OnEquipChanged)
  inst.ListenForEvent('equip', OnEquipChanged);
  // Lua 84: inst:ListenForEvent("unequip", OnEquipChanged)
  inst.ListenForEvent('unequip', OnEquipChanged);
  // Not ported (Lua 85-94): the client's inventoryclosed listener; this is the master simulation.
  //   if not TheWorld.ismastersim then
  //   inst:ListenForEvent("inventoryclosed", OnEquipChanged)
  //   if inst.replica.inventory == nil then return end
  //   end
  // Lua 95: OnEquipChanged(inst)
  OnEquipChanged(inst);
}

// Not ported (Lua 98-100): OnAreaChanged, as the ruins' nightmare vision is not ported.
// function OnAreaChanged(inst: PlayerVisionInst, data: EventData<'changearea'>): void {
//   // Lua 99: inst.components.playervision:SetNightmareVision(data ~= nil and data.tags ~= nil and table.contains(data.tags, "Nightmare"))
// }

/**
 * Lua 102-130: components/playervision.lua `PlayerVision`. The fields colourcube.lua and ambientlighting.lua follow
 * through its events are signals, so the world's lighting follows them as their listeners do.
 */
export class PlayerVision {
  readonly inst: PlayerVisionInst;
  private readonly ghostvisionState = createSignal(false);
  private readonly nightvisionState = createSignal(false);
  private readonly forcenightvisionState = createSignal(false);
  private readonly currentcctableState = createSignal<PlayerVisionCCTable | undefined>(undefined);
  private readonly currentccphasefnState = createSignal<PlayerVisionCCPhaseFn | undefined>(undefined);
  /** The "ccoverrides" events' table, which colourcube.lua's OnOverrideCCTable follows. */
  readonly cctable: ReadonlySignal<PlayerVisionCCTable | undefined> = readonlySignal(this.currentcctableState);
  /** The "ccphasefn" events' phase fn, which colourcube.lua's OnOverrideCCPhaseFn follows. */
  readonly ccphasefn: ReadonlySignal<PlayerVisionCCPhaseFn | undefined> = readonlySignal(this.currentccphasefnState);
  /** HasNightVision(), whose changes are the "nightvision" events ambientlighting.lua's OnNightVision follows. */
  readonly nightvisionView: Memo<boolean> = createMemo(() => this.HasNightVision());

  // Lua 120, 124-125
  private overridecctable?: PlayerVisionCCTable;
  private blendcctable?: boolean;
  private readonly forcednightvisionstack: ForcedNightVision[] = [];

  constructor(inst: PlayerVisionInst) {
    // Lua 103: self.inst = inst
    this.inst = inst;
    // Lua 105: self.ghostvision = false
    this.ghostvision = false;
    // Not ported (Lua 106): self.nightmarevision = false, as SetNightmareVision is not ported.
    // Lua 107: self.nightvision = false
    this.nightvision = false;
    // Lua 108: self.forcenightvision = false
    this.forcenightvision = false;
    // Not ported (Lua 109-119): nonightvisioncc and the goggle, nutrients, scrap monocle, inspectacles and rose glasses
    // visions, as nothing ported sets them.
    //   self.nonightvisioncc = false
    //   self.gogglevision = false ... self.forceroseglassesvision = false
    // Lua 121: self.currentcctable = nil
    this.currentcctable = undefined;
    // Lua 122: self.currentccphasefn = nil
    this.currentccphasefn = undefined;
    // Not ported (Lua 126): the forced night vision's ambient table, as nothing ported passes one.
    //   self.forcednightvisionambienttable = nil
    // Lua 128: inst:DoTaskInTime(0, OnInit, self)
    inst.DoTaskInTime(0, inst => OnInit(inst, this));
    // Not ported (Lua 129): inst:ListenForEvent("changearea", OnAreaChanged), as OnAreaChanged is not ported.
  }

  get ghostvision(): boolean {
    return this.ghostvisionState.value;
  }
  set ghostvision(value: boolean) {
    this.ghostvisionState.set(value);
  }
  get nightvision(): boolean {
    return this.nightvisionState.value;
  }
  set nightvision(value: boolean) {
    this.nightvisionState.set(value);
  }
  get forcenightvision(): boolean {
    return this.forcenightvisionState.value;
  }
  set forcenightvision(value: boolean) {
    this.forcenightvisionState.set(value);
  }
  get currentcctable(): PlayerVisionCCTable | undefined {
    return this.currentcctableState.value;
  }
  set currentcctable(value: PlayerVisionCCTable | undefined) {
    this.currentcctableState.set(value);
  }
  get currentccphasefn(): PlayerVisionCCPhaseFn | undefined {
    return this.currentccphasefnState.value;
  }
  set currentccphasefn(value: PlayerVisionCCPhaseFn | undefined) {
    this.currentccphasefnState.set(value);
  }

  /** Lua 132-134. */
  HasGhostVision(): boolean {
    // Lua 133: return self.ghostvision
    return this.ghostvisionState.get();
  }

  // Not ported (Lua 136-138): HasNightmareVision, as SetNightmareVision is not ported.
  // HasNightmareVision(): boolean {
  //   // Lua 137: return self.nightmarevision
  // }

  /** Lua 140-142. */
  HasNightVision(): boolean {
    // Lua 141: return self.nightvision or self.forcenightvision
    return this.nightvisionState.get() || this.forcenightvisionState.get();
  }

  // Not ported (Lua 144-162): HasGoggleVision, HasNutrientsVision, HasScrapMonoleVision, HasInspectaclesVision and
  // HasRoseGlassesVision, as OnEquipChanged's branches for them are not ported.
  // HasGoggleVision(): boolean {
  //   // Lua 145: return self.gogglevision or self.forcegogglevision
  // }

  /** Lua 164-166. */
  GetCCPhaseFn(): PlayerVisionCCPhaseFn | undefined {
    // Lua 165: return self.currentccphasefn
    return this.currentccphasefn;
  }

  /** Lua 168-170. */
  GetCCTable(): PlayerVisionCCTable | undefined {
    // Lua 169: return self.currentcctable
    return this.currentcctable;
  }

  /** Lua 172-191. */
  UpdateCCTable(): void {
    // Lua 173-178: local cctable =
    //   (self.ghostvision and GHOSTVISION_COLOURCUBES)
    //   or self.overridecctable
    //   or ((self.nightvision or self.forcenightvision) and not self.nonightvisioncc and NIGHTVISION_COLOURCUBES)
    //   or (self.nightmarevision and NIGHTMARE_COLORCUBES)
    //   or nil
    // Not ported: self.nonightvisioncc and self.nightmarevision, which nothing ported sets.
    const cctable =
      (this.ghostvision && GHOSTVISION_COLOURCUBES) ||
      this.overridecctable ||
      ((this.nightvision || this.forcenightvision) && NIGHTVISION_COLOURCUBES) ||
      undefined;
    // Lua 180-183: local ccphasefn =
    //   ((cctable == NIGHTVISION_COLOURCUBES or self.blendcctable) and NIGHTVISION_PHASEFN)
    //   or (cctable == NIGHTMARE_COLORCUBES and NIGHTMARE_PHASEFN)
    //   or nil
    // Not ported: NIGHTMARE_PHASEFN, as above.
    const ccphasefn = ((cctable === NIGHTVISION_COLOURCUBES || this.blendcctable) && NIGHTVISION_PHASEFN) || undefined;
    // Lua 185: cctable ~= self.currentcctable
    if (cctable !== this.currentcctable) {
      // Lua 186: self.currentcctable = cctable
      this.currentcctable = cctable;
      // Lua 187: self.currentccphasefn = ccphasefn
      this.currentccphasefn = ccphasefn;
      // Lua 188: self.inst:PushEvent("ccoverrides", cctable)
      this.inst.PushEvent('ccoverrides', cctable);
      // Lua 189: self.inst:PushEvent("ccphasefn", ccphasefn)
      this.inst.PushEvent('ccphasefn', ccphasefn);
    }
  }

  /** Lua 193-199. */
  SetGhostVision(enabled: boolean): void {
    // Lua 194: not self.ghostvision ~= not enabled
    if (!this.ghostvision !== !enabled) {
      // Lua 195: self.ghostvision = enabled == true
      this.ghostvision = enabled === true;
      // Lua 196: self:UpdateCCTable()
      this.UpdateCCTable();
      // Lua 197: self.inst:PushEvent("ghostvision", self.ghostvision)
      this.inst.PushEvent('ghostvision', this.ghostvision);
    }
  }

  // Not ported (Lua 201-207): SetNightmareVision, as the ruins' changearea is not ported.
  // SetNightmareVision(enabled: boolean): void {
  //   // Lua 202-206: if not self.nightmarevision ~= not enabled then
  //   //   self.nightmarevision = enabled == true; self:UpdateCCTable(); self.inst:PushEvent("nightmarevision", ...)
  // }

  /** Lua 209-217. */
  ForceNightVision(force: boolean): void {
    // Lua 210
    if (!this.forcenightvision !== !force) {
      // Lua 211
      this.forcenightvision = force === true;
      // Lua 212-215
      if (!this.nightvision) {
        this.UpdateCCTable();
        this.inst.PushEvent('nightvision', this.forcenightvision);
      }
    }
  }

  // Not ported (Lua 219-224): ForceNoNightVisionCC, as nothing ported passes PushForcedNightVision a nonightvisioncc.
  // ForceNoNightVisionCC(force: boolean): void {
  //   // Lua 220-223: if not self.nonightvisioncc ~= not force then
  //   //   self.nonightvisioncc = force == true; self:UpdateCCTable() end
  // }

  /** Lua 226-246. Not ported: customambienttable and nonightvisioncc, which nothing ported passes. */
  PushForcedNightVision(source: object, priority = 0, customcctable?: PlayerVisionCCTable, blend?: boolean): void {
    // Lua 230: only one entry per source
    this.PopForcedNightVision(source);
    // Lua 232
    const [current] = this.forcednightvisionstack;
    // Lua 234-235
    this.forcednightvisionstack.push({ source, priority, cctable: customcctable, blend });
    this.forcednightvisionstack.sort((l, r) => r.priority - l.priority);
    // Lua 237-244
    const [top] = this.forcednightvisionstack;
    if (current === undefined || current !== top) {
      this.ForceNightVision(true);
      this.SetCustomCCTable(top.cctable, top.blend);
    }
  }

  /** Lua 248-276. */
  PopForcedNightVision(source: object): void {
    // Lua 249-253
    const [current] = this.forcednightvisionstack;
    const index = this.forcednightvisionstack.findIndex(data => data.source === source);
    if (index < 0) {
      return;
    }
    this.forcednightvisionstack.splice(index, 1);
    // Lua 255-261
    if (this.forcednightvisionstack.length === 0) {
      this.ForceNightVision(false);
      this.SetCustomCCTable(undefined);
      return;
    }
    // Lua 263-268
    const [top] = this.forcednightvisionstack;
    if (current !== top) {
      this.SetCustomCCTable(top.cctable, top.blend);
    }
  }

  // Not ported (Lua 278-334): SetForcedNightVisionAmbientOverrides, GetNightVisionAmbientOverrides, ForceGoggleVision,
  // ForceNutrientVision, ForceScrapMonoleVision, ForceInspectaclesVision and ForceRoseGlassesVision, which only
  // unported characters, buffs and items call.

  /** Lua 336-342. */
  SetCustomCCTable(cctable: PlayerVisionCCTable | undefined, blend?: boolean): void {
    if (this.overridecctable !== cctable) {
      this.overridecctable = cctable;
      this.blendcctable = blend;
      this.UpdateCCTable();
    }
  }

  dispose(): void {
    this.nightvisionView.dispose();
  }
}
