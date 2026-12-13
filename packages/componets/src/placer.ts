import type { Vector3 } from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';

/** A placer's own entity or an entity it links: what OnUpdate shows, hides and tints. */
export interface PlacerShown {
  Show(): void;
  Hide(): void;
  readonly AnimState: { SetMultColour(r: number, g: number, b: number, a?: number): void };
}

/** A linked entity: LinkEntity also sets its light override. */
export interface PlacerLinked extends PlacerShown {
  readonly sprite: { setLightOverride(value: number | null): void };
}

/** The placer's own entity: the transform OnUpdate moves and turns. */
export interface PlacerInst extends PlacerShown {
  getPosition(): Vector3;
  setPosition(x: number, y: number, z: number): void;
  readonly rotation: number;
  setRotation(degrees: number): void;
}

/**
 * The Lua globals the placer reads: TheInput's world point under the mouse, TheCamera's heading and TheWorld.Map's
 * tile centre. GetWorldPosition is undefined while the pointer is not over the ground.
 */
export interface PlacerWorld {
  readonly TheInput: { GetWorldPosition(): Vector3 | undefined };
  readonly TheCamera: { GetHeading(): number };
  /** Needed only by a placer that snaps to tiles. */
  readonly Map?: { GetTileCenterPoint(pt: Vector3): { x: number; z: number } };
}

/** testfn(pt, rot) / override_testfn(inst): Lua's `can_build, mouse_blocked`. */
export type PlacerTestResult = readonly [can_build: boolean, mouse_blocked?: boolean];
export type PlacerTestFn = (pt: Vector3, rot: number) => PlacerTestResult;
/** oncanbuild / oncannotbuild(inst, mouse_blocked). */
export type PlacerBuildFn<Inst> = (inst: Inst, mouse_blocked: boolean | undefined) => void;

/**
 * The tints OnUpdate gives a placer that can or cannot build. Lua adds colour (SetAddColour(.25, .75, .25, 0) and
 * SetAddColour(.75, .25, .25, 0)); the shared batches that draw placers have no added colour, so the placer is
 * multiplied instead, as gridplacer.lua's OnCanBuild / OnCannotBuild do.
 */
const CAN_BUILD_COLOUR = [1, 1, 1] as const;
const CANNOT_BUILD_COLOUR = [0.75, 0.25, 0.25] as const;

/** One DST unit, in world units: snap_to_meters snaps to its grid. */
const METER = dstUnitsToWorld(1);

// Not ported (Lua 1): require("components/deployhelper"); TriggerDeployHelpers is not ported.
// Not ported (Lua 54-59): the axis-aligned placement helpers' decal scales.
//   local goodscales = { -- Always ascending scale values.
//     {scale = 0.5, anim = "halfunit"},
//     {scale = 1.0, anim = "unit"},
//     {scale = 2.0, anim = "doubleunit"},
//     {scale = 4.0, anim = "tileunit"},
//   }
// Not ported (Lua 402): snap_to_half_tile is not ported.
//   local TrapFumaroleUtil = require("prefabs/trap_fumarole_util")

// /** Lua 43-53. */
// function Sort_SmallestRadiusFirst(a: unknown, b: unknown): unknown {
//   void [a, b];
//   if (
//     // Lua 44: a.percenttoradius ~= b.percenttoradius
//     // JS draft: (a.percenttoradius !== b.percenttoradius)
//     TODO<boolean>(44)
//   ) {
//     // Lua 45: return a.percenttoradius < b.percenttoradius
//     // JS draft: return (a.percenttoradius < b.percenttoradius);
//     return TODO<unknown>(45);
//   }
//   if (
//     // Lua 48: a.dx ~= b.dx
//     // JS draft: (a.dx !== b.dx)
//     TODO<boolean>(48)
//   ) {
//     // Lua 49: return a.dx < b.dx
//     // JS draft: return (a.dx < b.dx);
//     return TODO<unknown>(49);
//   }
//   // Lua 52: return a.dz < b.dz
//   // JS draft: return (a.dz < b.dz);
//   return TODO<unknown>(52);
// }

// /** Lua 60-75. */
// function GetNearestAnimationAndFactorForScale(scale: unknown): unknown {
//   void [scale];
//   // Lua 61: local gooddiff
//   TODO<void>(61);
//   // Lua 62: local gooddata
//   TODO<void>(62);
//   // Lua 63-71: for _, data in ipairs(goodscales) do
//   //   local diff = math.abs(scale - data.scale)
//   //   if gooddiff == nil or diff < gooddiff then
//   //   gooddiff = diff
//   //   gooddata = data
//   //   else
//   //   break
//   //   end
//   //   end
//   TODO<void>(63);
//   // Lua 72: local anim = gooddata.anim
//   // JS draft: let anim = gooddata.anim;
//   TODO<void>(72);
//   // Lua 73: local animscale = scale / gooddata.scale
//   // JS draft: let animscale = (scale / gooddata.scale);
//   TODO<void>(73);
//   // Lua 74: return anim, animscale
//   return TODO<unknown>(74);
// }

// /** Lua 76-84. */
// function CreateFloorDecal(anim: unknown, animscale: unknown): unknown {
//   void [anim, animscale];
//   // Lua 77: local inst = SpawnPrefab("axisalignedplacement_outline")
//   // JS draft: let inst = SpawnPrefab("axisalignedplacement_outline");
//   TODO<void>(77);
//   // Lua 78: inst.floordecalanim = anim
//   // JS draft: inst.floordecalanim = anim;
//   TODO<void>(78);
//   // Lua 79: inst.floordecalanim_bad = anim .. "_x"
//   // JS draft: inst.floordecalanim_bad = `${anim}_x`;
//   TODO<void>(79);
//   // Lua 80: inst.AnimState:PlayAnimation(anim)
//   // JS draft: inst.AnimState.PlayAnimation(anim);
//   TODO<void>(80);
//   // Lua 81: inst.AnimState:SetScale(animscale, animscale)
//   // JS draft: inst.AnimState.SetScale(animscale, animscale);
//   TODO<void>(81);
//   // Lua 82: inst.AnimState:SetMultColour(0, 0, 0, 0)
//   // JS draft: inst.AnimState.SetMultColour(0, 0, 0, 0);
//   TODO<void>(82);
//   // Lua 83: return inst
//   // JS draft: return inst;
//   return TODO<unknown>(83);
// }

// /** Lua 85-134. */
// function CreateOffsetCache(intervals: unknown, totalradius: unknown): unknown {
//   void [intervals, totalradius];
//   // Lua 87: local cache = {}
//   TODO<void>(87);
//   // Lua 88: local grid = {}
//   TODO<void>(88);
//   // Lua 89: local scale = 1 / intervals
//   // JS draft: let scale = (1 / intervals);
//   TODO<void>(89);
//   // Lua 90: local anim, animscale = GetNearestAnimationAndFactorForScale(scale)
//   TODO<void>(90);
//   // Lua 91: local r = math.floor(totalradius * intervals)
//   // JS draft: let r = math.floor((totalradius * intervals));
//   TODO<void>(91);
//   // Lua 92: local rsq = r * r
//   // JS draft: let rsq = (r * r);
//   TODO<void>(92);
//   // Lua 93: local parent = CreateFloorDecal(anim, animscale)
//   // JS draft: let parent = CreateFloorDecal(anim, animscale);
//   TODO<void>(93);
//   // Lua 94: local parentvisual = CreateFloorDecal(anim, animscale)
//   // JS draft: let parentvisual = CreateFloorDecal(anim, animscale);
//   TODO<void>(94);
//   // Lua 95: parentvisual.entity:SetParent(parent.entity)
//   // JS draft: parentvisual.entity.SetParent(parent.entity);
//   TODO<void>(95);
//   // Lua 96: local parentvisualv = {dx = 0, dz = 0, percenttoradius = 0.0001, ent = parentvisual,}
//   TODO<void>(96);
//   // Lua 97: table.insert(cache, parentvisualv)
//   // JS draft: table.insert(cache, parentvisualv);
//   TODO<void>(97);
//   // Lua 98-117: for dx = -r, r do
//   //   local grid_inner = grid[dx]
//   //   if not grid_inner then
//   //   grid_inner = {}
//   //   grid[dx] = grid_inner
//   //   end
//   //   for dz = -r, r do
//   //   local testrsq = dx * dx + dz * dz
//   //   if testrsq <= rsq and testrsq > 0 then
//   //   local pdx, pdz = dx * scale, dz * scale
//   //   local ent = CreateFloorDecal(anim, animscale)
//   //   ent.entity:SetParent(parent.entity)
//   //   ent.Transform:SetPosition(pdx, 0, pdz)
//   //   local percenttoradius = math.sqrt(testrsq) * scale / totalradius
//   //   local v = {dx = pdx, dz = pdz, percenttoradius = percenttoradius, ent = ent,}
//   //   table.insert(cache, v)
//   //   grid_inner[dz] = v
//   //   end
//   //   end
//   //   end
//   TODO<void>(98);
//   // Lua 118: grid[0][0] = parentvisualv
//   // JS draft: grid[0][0] = parentvisualv;
//   TODO<void>(118);
//   // Lua 119: table.sort(cache, Sort_SmallestRadiusFirst)
//   // JS draft: table.sort(cache, Sort_SmallestRadiusFirst);
//   TODO<void>(119);
//   // Lua 120: cache.cache = cache
//   // JS draft: cache.cache = cache;
//   TODO<void>(120);
//   // Lua 121: cache.total = #cache
//   TODO<void>(121);
//   // Lua 122: cache.grid = grid
//   // JS draft: cache.grid = grid;
//   TODO<void>(122);
//   // Lua 123: cache.gridradius = r
//   // JS draft: cache.gridradius = r;
//   TODO<void>(123);
//   // Lua 124: cache.intervals = intervals
//   // JS draft: cache.intervals = intervals;
//   TODO<void>(124);
//   // Lua 125: cache.parent = parent
//   // JS draft: cache.parent = parent;
//   TODO<void>(125);
//   // Lua 126: cache.visible = false
//   // JS draft: cache.visible = false;
//   TODO<void>(126);
//   // Lua 127: cache.visiblity = 0
//   // JS draft: cache.visiblity = 0;
//   TODO<void>(127);
//   // Lua 128: cache.updateaccumulator = 0
//   // JS draft: cache.updateaccumulator = 0;
//   TODO<void>(128);
//   // Lua 129: cache.updateindex = 1
//   // JS draft: cache.updateindex = 1;
//   TODO<void>(129);
//   // Lua 130: local offsetx, offsety, offsetz = TheWorld.Map:GetTileCenterPoint(0, 0, 0)
//   TODO<void>(130);
//   // Lua 131: cache.worldoffsetx = offsetx + TILE_SCALE * 0.5
//   // JS draft: cache.worldoffsetx = (offsetx + (TILE_SCALE * 0.5));
//   TODO<void>(131);
//   // Lua 132: cache.worldoffsetz = offsetz + TILE_SCALE * 0.5
//   // JS draft: cache.worldoffsetz = (offsetz + (TILE_SCALE * 0.5));
//   TODO<void>(132);
//   // Lua 133: return cache
//   // JS draft: return cache;
//   return TODO<unknown>(133);
// }

// /** Lua 275-294. */
// function UpdateAxisAlignedHelper(self: unknown, v: unknown, newvisibility: unknown): void {
//   void [self, v, newvisibility];
//   // Lua 276: local intensity = newvisibility >= v.percenttoradius and 1 or 0
//   // JS draft: let intensity = ((newvisibility >= v.percenttoradius) ? 1 : 0);
//   TODO<void>(276);
//   // Lua 277: local r, g
//   TODO<void>(277);
//   // Lua 278: local addr, addg
//   TODO<void>(278);
//   if (
//     // Lua 279: v.canbuild
//     // JS draft: v.canbuild
//     TODO<boolean>(279)
//   ) {
//     // Lua 280: r, g = 0, 1
//     TODO<void>(280);
//     // Lua 281: addr, addg = 0.25, 0.75
//     TODO<void>(281);
//     // Lua 282: v.ent.AnimState:PlayAnimation(v.ent.floordecalanim)
//     // JS draft: v.ent.AnimState.PlayAnimation(v.ent.floordecalanim);
//     TODO<void>(282);
//   } else if (
//     // Lua 283: v.canbuild == nil
//     // JS draft: (v.canbuild === undefined)
//     TODO<unknown>(283) === undefined
//   ) {
//     // Lua 284: r, g = 0, 0
//     TODO<void>(284);
//     // Lua 285: addr, addg = 0.25, 0.25
//     TODO<void>(285);
//     // Lua 286: v.ent.AnimState:PlayAnimation(v.ent.floordecalanim_bad)
//     // JS draft: v.ent.AnimState.PlayAnimation(v.ent.floordecalanim_bad);
//     TODO<void>(286);
//   } else {
//     // Lua 288: r, g = 1, 0
//     TODO<void>(288);
//     // Lua 289: addr, addg = 0.75, 0.25
//     TODO<void>(289);
//     // Lua 290: v.ent.AnimState:PlayAnimation(v.ent.floordecalanim_bad)
//     // JS draft: v.ent.AnimState.PlayAnimation(v.ent.floordecalanim_bad);
//     TODO<void>(290);
//   }
//   // Lua 292: v.ent.AnimState:SetMultColour(r, g, 0, intensity)
//   // JS draft: v.ent.AnimState.SetMultColour(r, g, 0, intensity);
//   TODO<void>(292);
//   // Lua 293: v.ent.AnimState:SetAddColour(addr, addg, 0, 0)
//   // JS draft: v.ent.AnimState.SetAddColour(addr, addg, 0, 0);
//   TODO<void>(293);
// }

// /** Lua 295-299. */
// function UpdateCanBuild(self: unknown, v: unknown, x: unknown, y: unknown, z: unknown): void {
//   void [self, v, x, y, z];
//   // Lua 296: self.inst.Transform:SetPosition(x + v.dx, y, z + v.dz)
//   // JS draft: self.inst.Transform.SetPosition((x + v.dx), y, (z + v.dz));
//   TODO<void>(296);
//   // Lua 297: local can_build, mouse_blocked = self:TestCanBuild()
//   TODO<void>(297);
//   // Lua 298: v.canbuild = can_build
//   // JS draft: v.canbuild = can_build;
//   TODO<void>(298);
// }

/**
 * Lua 3-27: components/placer.lua `Placer`, on a placer entity. It follows the mouse's world point, snapping and turning
 * as its prefab sets it, tests the point with `testfn` and shows the entity tinted for whether it can build there.
 * Its owner calls OnUpdate each frame (StartWallUpdatingComponent).
 */
export class Placer<Inst extends PlacerInst = PlacerInst> {
  readonly inst: Inst;
  can_build: boolean;
  mouse_blocked?: boolean;
  testfn?: PlacerTestFn;
  selected_pos?: Vector3;
  onupdatetransform?: (inst: Inst) => void;
  oncanbuild?: PlacerBuildFn<Inst>;
  oncannotbuild?: PlacerBuildFn<Inst>;
  readonly linked: PlacerLinked[];
  // MakePlacer's settings.
  snap_to_tile?: boolean;
  snap_to_meters?: boolean;
  fixedcameraoffset?: number;
  fixedcameraoffset_nearestangle?: number;
  rotationoffset?: number;
  builder?: unknown;
  recipe?: unknown;
  invobject?: unknown;
  private readonly world: PlacerWorld;

  constructor(inst: Inst, world: PlacerWorld) {
    this.world = world;
    // Lua 4: self.inst = inst
    this.inst = inst;
    // Lua 6: self.can_build = false
    this.can_build = false;
    // Lua 7: self.mouse_blocked = nil
    delete this.mouse_blocked;
    // Lua 8: self.testfn = nil
    delete this.testfn;
    // Not ported (Lua 9): radius is read only by deploy helpers, which are not ported.
    //   self.radius = 1
    // Lua 10: self.selected_pos = nil
    delete this.selected_pos;
    // Lua 11: self.onupdatetransform = nil
    delete this.onupdatetransform;
    // Lua 12: self.oncanbuild = nil
    delete this.oncanbuild;
    // Lua 13: self.oncannotbuild = nil
    delete this.oncannotbuild;
    // Not ported (Lua 14-17): onfailedplacement and axis-aligned placement.
    //   self.onfailedplacement = nil
    //   self.axisalignedplacement = false
    //   self.axisalignedplacementtoggle = false
    //   self.axisalignedhelpers = nil
    // Lua 18: self.linked = {}
    this.linked = [];
    // Not ported (Lua 19-26): the controller offset, the inventory icon events, the override functions and boat snapping.
    //   self.offset = 1
    //   self.hide_inv_icon = true
    //   self.override_build_point_fn = nil
    //   self.override_testfn = nil
    //   self.BOAT_MUST_TAGS = { "boat" }
  }

  // /** Lua 29-39. */
  // OnRemoveEntity(): void {
  //   if (
  //     // Lua 30: self.builder ~= nil and self.hide_inv_icon
  //     // JS draft: (this.builder !== undefined)
  //     TODO<unknown>(30) !== undefined &&
  //     // JS draft: this.hide_inv_icon
  //     TODO<boolean>(30)
  //   ) {
  //     // Lua 31: self.builder:PushEvent("onplacerhidden")
  //     // JS draft: this.builder.PushEvent("onplacerhidden");
  //     TODO<void>(31);
  //   }
  //   if (
  //     // Lua 33: self.axisalignedhelpers
  //     // JS draft: this.axisalignedhelpers
  //     TODO<boolean>(33)
  //   ) {
  //     if (
  //       // Lua 34: self.axisalignedhelpers.parent:IsValid()
  //       // JS draft: this.axisalignedhelpers.parent.IsValid()
  //       TODO<boolean>(34)
  //     ) {
  //       // Lua 35: self.axisalignedhelpers.parent:Remove()
  //       // JS draft: this.axisalignedhelpers.parent.Remove();
  //       TODO<void>(35);
  //     }
  //     // Lua 37: self.axisalignedhelpers = nil
  //     // JS draft: this.axisalignedhelpers = undefined;
  //     TODO<void>(37);
  //   }
  // }

  // Lua 41: Placer.OnRemoveFromEntity = Placer.OnRemoveEntity
  // OnRemoveFromEntity(): void {
  //   this.OnRemoveEntity();
  // }

  // /** Lua 136-148. */
  // InitializeAxisAlignedHelpers(): void {
  //   if (
  //     // Lua 137: self.axisalignedhelpers
  //     // JS draft: this.axisalignedhelpers
  //     TODO<boolean>(137)
  //   ) {
  //     if (
  //       // Lua 138: self.axisalignedhelpers.parent:IsValid()
  //       // JS draft: this.axisalignedhelpers.parent.IsValid()
  //       TODO<boolean>(138)
  //     ) {
  //       // Lua 139: self.axisalignedhelpers.parent:Remove()
  //       // JS draft: this.axisalignedhelpers.parent.Remove();
  //       TODO<void>(139);
  //     }
  //     // Lua 141: self.axisalignedhelpers = nil
  //     // JS draft: this.axisalignedhelpers = undefined;
  //     TODO<void>(141);
  //   }
  //   // Lua 144: self.axisalignedhelpers = CreateOffsetCache(TUNING.AXISALIGNEDPLACEMENT_INTERVALS, TUNING.AXISALIGNEDPLACEMENT_CIRCLESIZE)
  //   // JS draft: this.axisalignedhelpers = CreateOffsetCache(TUNING.AXISALIGNEDPLACEMENT_INTERVALS, TUNING.AXISALIGNEDPLACEMENT_CIRCLESIZE);
  //   TODO<void>(144);
  //   // Lua 145-147: self.axisalignedhelpers.parent:ListenForEvent("refreshaxisalignedplacementintervals", function()
  //   //   self:InitializeAxisAlignedHelpers()
  //   //   end, ThePlayer)
  //   // API map: ListenForEvent("refreshaxisalignedplacementintervals", fn, source) calls fn(source, data: EventData<'refreshaxisalignedplacementintervals'>) when source pushes it; a TheWorld source uses the injected worldEvents.on.
  //   TODO<void>(145);
  // }

  // /** Lua 150-187. */
  // CanStartAxisAlignedPlacementForItem(item: unknown): unknown {
  //   void [item];
  //   if (
  //     // Lua 151: HAS_AXISALIGNED_MOD_ENABLED == nil
  //     // JS draft: (HAS_AXISALIGNED_MOD_ENABLED === undefined)
  //     TODO<unknown>(151) === undefined
  //   ) {
  //     // Lua 152-158: for _, modname in ipairs(KNOWN_AXISALIGNED_MODS) do
  //     //   local enabled = KnownModIndex:IsModEnabled(modname)
  //     //   if enabled then
  //     //   HAS_AXISALIGNED_MOD_ENABLED = true
  //     //   return false
  //     //   end
  //     //   end
  //     TODO<void>(152);
  //     // Lua 159: HAS_AXISALIGNED_MOD_ENABLED = false
  //     // JS draft: HAS_AXISALIGNED_MOD_ENABLED = false;
  //     TODO<void>(159);
  //   }
  //   if (
  //     // Lua 161: HAS_AXISALIGNED_MOD_ENABLED
  //     // JS draft: HAS_AXISALIGNED_MOD_ENABLED
  //     TODO<boolean>(161)
  //   ) {
  //     // Lua 162: return false
  //     return false;
  //   }
  //   if (
  //     // Lua 165: item == nil
  //     // JS draft: (item === undefined)
  //     TODO<unknown>(165) === undefined
  //   ) {
  //     // Lua 166: return true
  //     return true;
  //   }
  //   // Lua 169: local inventoryitem = item.replica.inventoryitem
  //   // JS draft: let inventoryitem = item.replica.inventoryitem;
  //   TODO<void>(169);
  //   // Lua 170: local deploymode = inventoryitem and inventoryitem:GetDeployMode() or DEPLOYMODE.NONE
  //   // JS draft: let deploymode = (inventoryitem ? inventoryitem.GetDeployMode() : DEPLOYMODE.NONE);
  //   TODO<void>(170);
  //   if (
  //     // Lua 171-173: deploymode == DEPLOYMODE.NONE or
  //     //   deploymode == DEPLOYMODE.TURF or
  //     //   deploymode == DEPLOYMODE.WALL
  //     // JS draft: (deploymode === DEPLOYMODE.NONE)
  //     TODO<boolean>(171) ||
  //     // JS draft: (deploymode === DEPLOYMODE.TURF)
  //     TODO<boolean>(172) ||
  //     // JS draft: (deploymode === DEPLOYMODE.WALL)
  //     TODO<boolean>(173)
  //   ) {
  //     // Lua 175: return false
  //     return false;
  //   }
  //   if (
  //     // Lua 178: not inventoryitem:IsDeployable(self.builder)
  //     !(
  //       // JS draft: inventoryitem.IsDeployable(this.builder)
  //       TODO<boolean>(178)
  //     )
  //   ) {
  //     // Lua 179: return false
  //     return false;
  //   }
  //   if (
  //     // Lua 182: item:HasAnyTag("tile_deploy", "groundtile", "boatbuilder")
  //     // JS draft: item.HasOneOfTags(["tile_deploy", "groundtile", "boatbuilder"])
  //     TODO<boolean>(182)
  //   ) {
  //     // Lua 183: return false
  //     return false;
  //   }
  //   // Lua 186: return true
  //   return true;
  // }

  /** Lua 189-206. */
  SetBuilder(builder: unknown, recipe: unknown, invobject: unknown): void {
    // Lua 190: self.builder = builder
    this.builder = builder;
    // Lua 191: self.recipe = recipe
    this.recipe = recipe;
    // Lua 192: self.invobject = invobject
    this.invobject = invobject;
    // Not ported (Lua 193-199): axis-aligned placement.
    //   if self.builder and self.builder == ThePlayer then
    //     self.axisalignedplacementallowedbyitem = self:CanStartAxisAlignedPlacementForItem(self.invobject)
    //     self.axisalignedplacement = self.axisalignedplacementallowedbyitem and Profile:GetAxisAlignedPlacement() or false
    //     if self.axisalignedplacement or not TheInput:ControllerAttached() then
    //       self:InitializeAxisAlignedHelpers()
    //     end
    //   end
    // Not ported (Lua 201-203): no ported placer sets onbuilderset.
    //   if self.onbuilderset then
    //     self.onbuilderset(self.inst)
    //   end
    // Lua 205: self.inst:StartWallUpdatingComponent(self). The placer's owner calls OnUpdate each frame.
  }

  /** Lua 208-213. */
  LinkEntity(ent: PlacerLinked, lightoverride?: number): void {
    // Lua 209: table.insert(self.linked, ent)
    this.linked.push(ent);
    if (
      // Lua 210: lightoverride == nil or lightoverride > 0
      lightoverride === undefined ||
      lightoverride > 0
    ) {
      // Lua 211: ent.AnimState:SetLightOverride(lightoverride or 1)
      ent.sprite.setLightOverride(lightoverride ?? 1);
    }
  }

  // /** Lua 215-229. */
  // GetDeployAction(): unknown {
  //   if (
  //     // Lua 216: self.invobject ~= nil
  //     // JS draft: (this.invobject !== undefined)
  //     TODO<unknown>(216) !== undefined
  //   ) {
  //     // Lua 217: self.selected_pos = self.inst:GetPosition()
  //     // JS draft: this.selected_pos = this.inst.GetPosition();
  //     TODO<void>(217);
  //     // Lua 218: local action = ACTIONS.DEPLOY
  //     // JS draft: let action = ACTIONS.DEPLOY;
  //     TODO<void>(218);
  //     if (
  //       // Lua 219: self.invobject:HasTag("boatbuilder")
  //       // JS draft: this.invobject.HasTag("boatbuilder")
  //       TODO<boolean>(219)
  //     ) {
  //       // Lua 220: local inventory = ThePlayer and ThePlayer.replica.inventory
  //       // JS draft: let inventory = (ThePlayer && ThePlayer.replica.inventory);
  //       TODO<void>(220);
  //       if (
  //         // Lua 221: inventory and inventory:IsFloaterHeld()
  //         // JS draft: inventory
  //         TODO<boolean>(221) &&
  //         // JS draft: inventory.IsFloaterHeld()
  //         TODO<boolean>(221)
  //       ) {
  //         // Lua 222: action = ACTIONS.DEPLOY_FLOATING
  //         // JS draft: action = ACTIONS.DEPLOY_FLOATING;
  //         TODO<void>(222);
  //       }
  //     }
  //     // Lua 225: action = BufferedAction(self.builder, nil, action, self.invobject, self.selected_pos, nil, nil, nil, self.inst.Transform:GetRotation())
  //     // JS draft: action = BufferedAction(this.builder, undefined, action, this.invobject, this.selected_pos, undefined, undefined, undefined, this.inst.Transform.GetRotation());
  //     TODO<void>(225);
  //     // Lua 226: table.insert(action.onsuccess, function() self.selected_pos = nil end)
  //     TODO<void>(226);
  //     // Lua 227: return action
  //     // JS draft: return action;
  //     return TODO<unknown>(227);
  //   }
  //   // Lua 229: fill the fallthrough return.
  //   return TODO<unknown>(229);
  // }

  /** Lua 231-242. */
  TestCanBuild(): PlacerTestResult {
    // Lua 232: local can_build, mouse_blocked
    let can_build: boolean, mouse_blocked: boolean | undefined;
    // Not ported (Lua 233-234): no ported placer sets override_testfn.
    //   if self.override_testfn ~= nil then
    //     can_build, mouse_blocked = self.override_testfn(self.inst)
    if (
      // Lua 235: self.testfn ~= nil
      this.testfn !== undefined
    ) {
      // Lua 236: can_build, mouse_blocked = self.testfn(self.inst:GetPosition(), self.inst:GetRotation())
      [can_build, mouse_blocked] = this.testfn(this.inst.getPosition(), this.inst.rotation);
    } else {
      // Lua 238: can_build = true
      can_build = true;
      // Lua 239: mouse_blocked = false
      mouse_blocked = false;
    }
    // Lua 241: return can_build, mouse_blocked
    return [can_build, mouse_blocked];
  }

  // /** Lua 244-258. */
  // ToggleHideInvIcon(hide: unknown): void {
  //   void [hide];
  //   if (
  //     // Lua 245: hide
  //     // JS draft: hide
  //     TODO<boolean>(245)
  //   ) {
  //     if (
  //       // Lua 246: not self.hide_inv_icon
  //       !(
  //         // JS draft: this.hide_inv_icon
  //         TODO<boolean>(246)
  //       )
  //     ) {
  //       // Lua 247: self.hide_inv_icon = true
  //       // JS draft: this.hide_inv_icon = true;
  //       TODO<void>(247);
  //       if (
  //         // Lua 248: self.builder and not self.mouse_blocked
  //         // JS draft: this.builder
  //         TODO<boolean>(248) &&
  //         !(
  //           // JS draft: this.mouse_blocked
  //           TODO<boolean>(248)
  //         )
  //       ) {
  //         // Lua 249: self.builder:PushEvent("onplacershown")
  //         // JS draft: this.builder.PushEvent("onplacershown");
  //         TODO<void>(249);
  //       }
  //     }
  //   } else if (
  //     // Lua 252: self.hide_inv_icon
  //     // JS draft: this.hide_inv_icon
  //     TODO<boolean>(252)
  //   ) {
  //     // Lua 253: self.hide_inv_icon = false
  //     // JS draft: this.hide_inv_icon = false;
  //     TODO<void>(253);
  //     if (
  //       // Lua 254: self.builder and not self.mouse_blocked
  //       // JS draft: this.builder
  //       TODO<boolean>(254) &&
  //       !(
  //         // JS draft: this.mouse_blocked
  //         TODO<boolean>(254)
  //       )
  //     ) {
  //       // Lua 255: self.builder:PushEvent("onplacerhidden")
  //       // JS draft: this.builder.PushEvent("onplacerhidden");
  //       TODO<void>(255);
  //     }
  //   }
  // }

  // /** Lua 260-262. */
  // IsAxisAlignedPlacement(): unknown {
  //   // Lua 261: return self.axisalignedplacement ~= self.axisalignedplacementtoggle
  //   // JS draft: return (this.axisalignedplacement !== this.axisalignedplacementtoggle);
  //   return TODO<unknown>(261);
  // }

  // /** Lua 264-273. */
  // GetAxisAlignedPlacementTransform(x: unknown, y: unknown, z: unknown, ignorescale: unknown): unknown {
  //   void [x, y, z, ignorescale];
  //   // Lua 265: local intervals = self.axisalignedhelpers.intervals
  //   // JS draft: let intervals = this.axisalignedhelpers.intervals;
  //   TODO<void>(265);
  //   // Lua 266: local worldoffsetx = self.axisalignedhelpers.worldoffsetx
  //   // JS draft: let worldoffsetx = this.axisalignedhelpers.worldoffsetx;
  //   TODO<void>(266);
  //   // Lua 267: local worldoffsetz = self.axisalignedhelpers.worldoffsetz
  //   // JS draft: let worldoffsetz = this.axisalignedhelpers.worldoffsetz;
  //   TODO<void>(267);
  //   // Lua 268: x, z = math.floor((x - worldoffsetx) * intervals) + 0.5, math.floor((z - worldoffsetx) * intervals) + 0.5
  //   TODO<void>(268);
  //   if (
  //     // Lua 269: not ignorescale
  //     !(
  //       // JS draft: ignorescale
  //       TODO<boolean>(269)
  //     )
  //   ) {
  //     // Lua 270: x, z = x / intervals, z / intervals
  //     TODO<void>(270);
  //   }
  //   // Lua 272: return x + worldoffsetx, y, z + worldoffsetx
  //   return TODO<unknown>(272);
  // }

  // /** Lua 300-400. */
  // UpdateAxisAlignedHelpers(dt: unknown): void {
  //   void [dt];
  //   // Lua 301: local px, py, pz = self.inst.Transform:GetWorldPosition()
  //   TODO<void>(301);
  //   // Lua 302: local oldvisibility = self.axisalignedhelpers.visiblity
  //   // JS draft: let oldvisibility = this.axisalignedhelpers.visiblity;
  //   TODO<void>(302);
  //   // Lua 303: local newvisibility = oldvisibility
  //   // JS draft: let newvisibility = oldvisibility;
  //   TODO<void>(303);
  //   if (
  //     // Lua 304: self.axisalignedhelpers.visible
  //     // JS draft: this.axisalignedhelpers.visible
  //     TODO<boolean>(304)
  //   ) {
  //     // Lua 305: local needstocheckthese = {}
  //     TODO<void>(305);
  //     // Lua 307: local oldx, oldy, oldz = self.axisalignedhelpers.parent.Transform:GetWorldPosition()
  //     TODO<void>(307);
  //     if (
  //       // Lua 308: oldx ~= px or oldz ~= pz
  //       // JS draft: (oldx !== px)
  //       TODO<boolean>(308) ||
  //       // JS draft: (oldz !== pz)
  //       TODO<boolean>(308)
  //     ) {
  //       // Lua 309: local scale = self.axisalignedhelpers.intervals
  //       // JS draft: let scale = this.axisalignedhelpers.intervals;
  //       TODO<void>(309);
  //       // Lua 310: local dx, dy, dz = self:GetAxisAlignedPlacementTransform(px - oldx, 0, pz - oldz, true)
  //       TODO<void>(310);
  //       // Lua 311: self.axisalignedhelpers.parent.Transform:SetPosition(px, py, pz)
  //       // JS draft: this.axisalignedhelpers.parent.Transform.SetPosition(px, py, pz);
  //       TODO<void>(311);
  //       // Lua 313: local grid = self.axisalignedhelpers.grid
  //       // JS draft: let grid = this.axisalignedhelpers.grid;
  //       TODO<void>(313);
  //       // Lua 314: local r = self.axisalignedhelpers.gridradius
  //       // JS draft: let r = this.axisalignedhelpers.gridradius;
  //       TODO<void>(314);
  //       // Lua 316: local xmin, xmax, xiter, zmin, zmax, ziter
  //       TODO<void>(316);
  //       if (
  //         // Lua 317: dx > 0
  //         // JS draft: (dx > 0)
  //         TODO<boolean>(317)
  //       ) {
  //         // Lua 318: xmin, xmax, xiter = -r, r, 1
  //         TODO<void>(318);
  //       } else {
  //         // Lua 320: xmin, xmax, xiter = r, -r, -1
  //         TODO<void>(320);
  //       }
  //       if (
  //         // Lua 322: dz > 0
  //         // JS draft: (dz > 0)
  //         TODO<boolean>(322)
  //       ) {
  //         // Lua 323: zmin, zmax, ziter = -r, r, 1
  //         TODO<void>(323);
  //       } else {
  //         // Lua 325: zmin, zmax, ziter = r, -r, -1
  //         TODO<void>(325);
  //       }
  //       // Lua 328-343: for x = xmin, xmax, xiter do
  //       //   local grid_inner = grid[x]
  //       //   for z = zmin, zmax, ziter do
  //       //   local v = grid_inner[z]
  //       //   if v then
  //       //   local rx, rz = x + dx, z + dz
  //       //   local readv = grid[rx] and grid[rx][rz] or nil
  //       //   if readv then
  //       //   v.canbuild = readv.canbuild
  //       //   UpdateAxisAlignedHelper(self, v, newvisibility)
  //       //   else
  //       //   needstocheckthese[v] = true
  //       //   end
  //       //   end
  //       //   end
  //       //   end
  //       TODO<void>(328);
  //     }
  //     if (
  //       // Lua 346: oldvisibility < 1
  //       // JS draft: (oldvisibility < 1)
  //       TODO<boolean>(346)
  //     ) {
  //       // Lua 347: newvisibility = math.min(oldvisibility + (dt / TUNING.AXISALIGNEDPLACEMENT_HELPERS_TIMETOSHOW), 1)
  //       // JS draft: newvisibility = Math.min((oldvisibility + (dt / TUNING.AXISALIGNEDPLACEMENT_HELPERS_TIMETOSHOW)), 1);
  //       TODO<void>(347);
  //       // Lua 348: self.axisalignedhelpers.visiblity = newvisibility
  //       // JS draft: this.axisalignedhelpers.visiblity = newvisibility;
  //       TODO<void>(348);
  //       // Lua 349-358: for _, v in ipairs(self.axisalignedhelpers.cache) do
  //       //   if oldvisibility <= v.percenttoradius then
  //       //   if v.percenttoradius <= newvisibility then
  //       //   -- These ones are now showing so calculate out their collision tests.
  //       //   needstocheckthese[v] = true
  //       //   else
  //       //   break
  //       //   end
  //       //   end
  //       //   end
  //       TODO<void>(349);
  //     }
  //     // Lua 360: self.axisalignedhelpers.updateaccumulator = self.axisalignedhelpers.updateaccumulator + dt
  //     // JS draft: this.axisalignedhelpers.updateaccumulator = (this.axisalignedhelpers.updateaccumulator + dt);
  //     TODO<void>(360);
  //     if (
  //       // Lua 361: self.axisalignedhelpers.updateaccumulator >= TUNING.AXISALIGNEDPLACEMENT_HELPERS_UPDATEPERIOD
  //       // JS draft: (this.axisalignedhelpers.updateaccumulator >= TUNING.AXISALIGNEDPLACEMENT_HELPERS_UPDATEPERIOD)
  //       TODO<boolean>(361)
  //     ) {
  //       // Lua 362: self.axisalignedhelpers.updateaccumulator = 0
  //       // JS draft: this.axisalignedhelpers.updateaccumulator = 0;
  //       TODO<void>(362);
  //       // Lua 363: local cache = self.axisalignedhelpers.cache
  //       // JS draft: let cache = this.axisalignedhelpers.cache;
  //       TODO<void>(363);
  //       // Lua 364: local updateindex = self.axisalignedhelpers.updateindex
  //       // JS draft: let updateindex = this.axisalignedhelpers.updateindex;
  //       TODO<void>(364);
  //       // Lua 365: local total = self.axisalignedhelpers.total
  //       // JS draft: let total = this.axisalignedhelpers.total;
  //       TODO<void>(365);
  //       // Lua 366-373: for i = 1, math.min(TUNING.AXISALIGNEDPLACEMENT_HELPERS_UPDATEAMOUNT, total) do
  //       //   local v = cache[updateindex]
  //       //   needstocheckthese[v] = true
  //       //   updateindex = updateindex + 1
  //       //   if updateindex > total then
  //       //   updateindex = 1
  //       //   end
  //       //   end
  //       TODO<void>(366);
  //       // Lua 374: self.axisalignedhelpers.updateindex = updateindex
  //       // JS draft: this.axisalignedhelpers.updateindex = updateindex;
  //       TODO<void>(374);
  //     }
  //     if (
  //       // Lua 376: next(needstocheckthese)
  //       // JS draft: next(needstocheckthese)
  //       TODO<boolean>(376)
  //     ) {
  //       // Lua 377: pairs(needstocheckthese)
  //       // JS draft: for (let [v, _] of Object.entries(needstocheckthese)) {
  //       for (let [v, _] of TODO<Iterable<[unknown, unknown]>>(377)) {
  //         void [v, _];
  //         // Lua 378: UpdateCanBuild(self, v, px, py, pz)
  //         // JS draft: UpdateCanBuild(this, v, px, py, pz);
  //         TODO<void>(378);
  //         // Lua 379: UpdateAxisAlignedHelper(self, v, newvisibility)
  //         // JS draft: UpdateAxisAlignedHelper(this, v, newvisibility);
  //         TODO<void>(379);
  //       }
  //       // Lua 381: self.inst.Transform:SetPosition(px, py, pz)
  //       // JS draft: this.inst.Transform.SetPosition(px, py, pz);
  //       TODO<void>(381);
  //     }
  //   } else {
  //     if (
  //       // Lua 384: oldvisibility > 0
  //       // JS draft: (oldvisibility > 0)
  //       TODO<boolean>(384)
  //     ) {
  //       // Lua 385: newvisibility = math.max(oldvisibility - (dt / TUNING.AXISALIGNEDPLACEMENT_HELPERS_TIMETOHIDE), 0)
  //       // JS draft: newvisibility = Math.max((oldvisibility - (dt / TUNING.AXISALIGNEDPLACEMENT_HELPERS_TIMETOHIDE)), 0);
  //       TODO<void>(385);
  //       // Lua 386: self.axisalignedhelpers.visiblity = newvisibility
  //       // JS draft: this.axisalignedhelpers.visiblity = newvisibility;
  //       TODO<void>(386);
  //       // Lua 387-395: for _, v in ipairs(self.axisalignedhelpers.cache) do
  //       //   if newvisibility <= v.percenttoradius then
  //       //   if v.percenttoradius <= oldvisibility then
  //       //   UpdateAxisAlignedHelper(self, v, newvisibility)
  //       //   else
  //       //   break
  //       //   end
  //       //   end
  //       //   end
  //       TODO<void>(387);
  //     }
  //     // Lua 397: self.axisalignedhelpers.updateaccumulator = 0
  //     // JS draft: this.axisalignedhelpers.updateaccumulator = 0;
  //     TODO<void>(397);
  //     // Lua 398: self.axisalignedhelpers.updateindex = 1
  //     // JS draft: this.axisalignedhelpers.updateindex = 1;
  //     TODO<void>(398);
  //   }
  // }

  /** Lua 403-581. */
  OnUpdate(_dt: number): void {
    // Not ported (Lua 404-408): boat rotation, boat-edge hiding and axis-aligned placement.
    //   local rotating_from_boat_center
    //   local hide_if_cannot_build
    //   local axisalignedhelpers_visible = false
    //   self.axisalignedplacementtoggle = false
    // Lua 409-410: ThePlayer == nil, return. The owner updates the placer only while its player places.
    // Lua 411: not TheInput:ControllerAttached(). Only the mouse is ported.
    // Lua 412: local pt = self.selected_pos or TheInput:GetWorldPosition()
    const pt = this.selected_pos ?? this.world.TheInput.GetWorldPosition();
    // The pointer off the ground has no world point: the placer stays where it was, and its testfn reports it blocked.
    if (pt !== undefined) {
      if (
        // Lua 413: self.snap_to_tile
        this.snap_to_tile
      ) {
        // Lua 414: self.inst.Transform:SetPosition(TheWorld.Map:GetTileCenterPoint(pt:Get()))
        if (!this.world.Map) {
          throw new Error('A placer that snaps to tiles needs TheWorld.Map');
        }
        const centre = this.world.Map.GetTileCenterPoint(pt);
        this.inst.setPosition(centre.x, 0, centre.z);
      } else if (
        // Lua 415: self.snap_to_meters
        this.snap_to_meters
      ) {
        // Lua 416: self.inst.Transform:SetPosition(math.floor(pt.x) + .5, 0, math.floor(pt.z) + .5)
        // Units: the floor and the half are in DST units.
        this.inst.setPosition((Math.floor(pt.x / METER) + 0.5) * METER, 0, (Math.floor(pt.z / METER) + 0.5) * METER);
      } else {
        // Not ported (Lua 417-434): snaptogrid, snap_to_boat_edge and snap_to_half_tile; no ported placer sets them.
        //   elseif self.snaptogrid then
        //     self.inst.Transform:SetPosition(math.floor(pt.x + .5), 0, math.floor(pt.z + .5))
        //   elseif self.snap_to_boat_edge then
        //     ...
        //   elseif self.snap_to_half_tile then
        //     self.inst.Transform:SetPosition(TrapFumaroleUtil.GetTrapCenterPoint(pt:Get()))
        // Not ported (Lua 435-438): axis-aligned placement.
        //   self.axisalignedplacementtoggle = self.axisalignedplacementallowedbyitem and TheInput:IsControlPressed(CONTROL_AXISALIGNEDPLACEMENT_TOGGLEMOD)
        //   if self:IsAxisAlignedPlacement() then
        //     axisalignedhelpers_visible = true
        //     self.inst.Transform:SetPosition(self:GetAxisAlignedPlacementTransform(pt.x, 0, pt.z))
        //   else
        // Lua 440: self.inst.Transform:SetPosition(pt:Get())
        this.inst.setPosition(pt.x, pt.y, pt.z);
      }
      // Not ported (Lua 445-452): no ported placer sets rotate_from_boat_center.
      //   if self.rotate_from_boat_center then
      //     local boat = TheWorld.Map:GetPlatformAtPoint(pt.x, pt.z)
      //     if boat ~= nil then
      //       local angle = GetAngleFromBoat(boat, pt.x, pt.z) / DEGREES
      //       self.inst.Transform:SetRotation(-angle)
      //       rotating_from_boat_center = true
      //     end
      //   end
    }
    // Not ported (Lua 453-506): the controller, which places ahead of ThePlayer.
    //   elseif self.snap_to_tile then
    //     self.inst.Transform:SetPosition(TheWorld.Map:GetTileCenterPoint(ThePlayer.entity:LocalToWorldSpace(0, 0, 0)))
    //   elseif ... self.inst.parent == nil then
    //     local x, y, z = ThePlayer.entity:LocalToWorldSpace(self.offset, 0, 0)
    //     ...
    //   end
    if (
      // Lua 508: self.fixedcameraoffset ~= nil and not rotating_from_boat_center
      this.fixedcameraoffset !== undefined
    ) {
      // Lua 509: local rot = self.fixedcameraoffset - TheCamera:GetHeading()
      let rot = this.fixedcameraoffset - this.world.TheCamera.GetHeading();
      // Lua 510: local offset = self.rotationoffset ~= nil and self.rotationoffset or 0
      const offset = this.rotationoffset !== undefined ? this.rotationoffset : 0;
      // Lua 511: rot = rot + offset
      rot = rot + offset;
      if (
        // Lua 512: self.fixedcameraoffset_nearestangle
        this.fixedcameraoffset_nearestangle
      ) {
        // Lua 513: rot = math.floor((rot / self.fixedcameraoffset_nearestangle) + 0.5) * self.fixedcameraoffset_nearestangle
        rot = Math.floor(rot / this.fixedcameraoffset_nearestangle + 0.5) * this.fixedcameraoffset_nearestangle;
      }
      // Lua 515: self.inst.Transform:SetRotation(rot)
      this.inst.setRotation(rot);
    }
    if (
      // Lua 518: self.onupdatetransform ~= nil
      this.onupdatetransform !== undefined
    ) {
      // Lua 519: self.onupdatetransform(self.inst)
      this.onupdatetransform(this.inst);
    }
    // Not ported (Lua 522): the inventory icon events (Lua 530-532) are not ported.
    //   local was_mouse_blocked = self.mouse_blocked
    // Lua 524: self.can_build, self.mouse_blocked = self:TestCanBuild()
    [this.can_build, this.mouse_blocked] = this.TestCanBuild();
    // Not ported (Lua 526-532): boat-edge hiding, and the builder's onplacerhidden / onplacershown, which nothing hears.
    //   if hide_if_cannot_build and not self.can_build then
    //     self.mouse_blocked = true
    //   end
    //   if self.builder ~= nil and was_mouse_blocked ~= self.mouse_blocked and self.hide_inv_icon then
    //     self.builder:PushEvent(self.mouse_blocked and "onplacerhidden" or "onplacershown")
    //   end
    // Not ported (Lua 534-535): deploy helpers are not ported.
    //   local x, y, z = self.inst.Transform:GetWorldPosition()
    //   TriggerDeployHelpers(x, y, z, 64, self.recipe, self.inst)
    if (
      // Lua 537: self.can_build
      this.can_build
    ) {
      if (
        // Lua 538: self.oncanbuild ~= nil
        this.oncanbuild !== undefined
      ) {
        // Lua 539: self.oncanbuild(self.inst, self.mouse_blocked)
        this.oncanbuild(this.inst, this.mouse_blocked);
        // Lua 540: return
        return;
      }
      if (
        // Lua 543: self.mouse_blocked
        this.mouse_blocked
      ) {
        // Lua 544: self.inst:Hide()
        this.inst.Hide();
        // Lua 545-547: for _, v in ipairs(self.linked) do
        for (const v of this.linked) {
          // Lua 546: v:Hide()
          v.Hide();
        }
      } else {
        // Lua 549: self.inst.AnimState:SetAddColour(.25, .75, .25, 0), multiplied: see CAN_BUILD_COLOUR.
        this.inst.AnimState.SetMultColour(...CAN_BUILD_COLOUR, 1);
        // Lua 550: self.inst:Show()
        this.inst.Show();
        // Lua 551-554: for _, v in ipairs(self.linked) do
        for (const v of this.linked) {
          // Lua 552: v.AnimState:SetAddColour(.25, .75, .25, 0), multiplied: see CAN_BUILD_COLOUR.
          v.AnimState.SetMultColour(...CAN_BUILD_COLOUR, 1);
          // Lua 553: v:Show()
          v.Show();
        }
      }
    } else {
      if (
        // Lua 557: self.oncannotbuild ~= nil
        this.oncannotbuild !== undefined
      ) {
        // Lua 558: self.oncannotbuild(self.inst, self.mouse_blocked)
        this.oncannotbuild(this.inst, this.mouse_blocked);
        // Lua 559: return
        return;
      }
      if (
        // Lua 562: self.mouse_blocked
        this.mouse_blocked
      ) {
        // Lua 563: self.inst:Hide()
        this.inst.Hide();
        // Lua 564-566: for _, v in ipairs(self.linked) do
        for (const v of this.linked) {
          // Lua 565: v:Hide()
          v.Hide();
        }
      } else {
        // Lua 568: self.inst.AnimState:SetAddColour(.75, .25, .25, 0), multiplied: see CANNOT_BUILD_COLOUR.
        this.inst.AnimState.SetMultColour(...CANNOT_BUILD_COLOUR, 1);
        // Lua 569: self.inst:Show()
        this.inst.Show();
        // Lua 570-573: for _, v in ipairs(self.linked) do
        for (const v of this.linked) {
          // Lua 571: v.AnimState:SetAddColour(.75, .25, .25, 0), multiplied: see CANNOT_BUILD_COLOUR.
          v.AnimState.SetMultColour(...CANNOT_BUILD_COLOUR, 1);
          // Lua 572: v:Show()
          v.Show();
        }
      }
    }
    // Not ported (Lua 577-580): axis-aligned placement.
    //   if self.axisalignedhelpers then
    //     self.axisalignedhelpers.visible = axisalignedhelpers_visible
    //     self:UpdateAxisAlignedHelpers(dt)
    //   end
  }

  // /** Lua 584-586. */
  // OnWallUpdate(dt: unknown): void {
  //   void [dt];
  //   // Lua 585: self:OnUpdate(dt)
  //   // JS draft: this.OnUpdate(dt);
  //   TODO<void>(585);
  // }
}
