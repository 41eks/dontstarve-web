import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { Vector3Like } from 'three';
import { CLOTHING, GetCharacterSkinBases, type ClothingType } from './clothing';
import type { UpdatingComponent } from '../../prefab/src/update';
import type { EventData } from './entityEvents';
import { POPUPS } from './popupmanager';
import type { Skinner } from './skinner';
import { GetString, type SpeakerInst } from './stringutil';

/** What the popup chose: the base skin, and each slot's clothing. */
export type WardrobeSkins = Partial<Record<'base' | ClothingType, string>>;

/** GoToState("openwardrobe", data). */
export interface OpenWardrobeData {
  readonly openinggift: boolean;
  /** The entity to be dressed, when it is the wardrobe and not the doer. */
  readonly target?: object;
}

/** The player that changes: its stategraph, skinner and events. */
export interface WardrobeDoer {
  readonly prefab: string;
  readonly sg?: {
    hasStateTag(tag: string): boolean;
    /** inst.sg.currentstate.name. */
    readonly stateName: string;
    readonly statemem: { ischanging?: boolean; isclosingwardrobe?: boolean };
    /** AnimState:PlayAnimation on the player, whose stategraph owns its clips. */
    PlayAnimation(name: 'idle_wardrobe1_pst'): void;
    goToState(name: 'openwardrobe', data: OpenWardrobeData): void;
    goToState(name: 'changeinwardrobe', delay: number): void;
    goToState(name: 'idle', pushanim: boolean): void;
  };
  readonly components: {
    readonly skinner?: Pick<Skinner, 'GetClothing' | 'SetSkinName' | 'SetClothing' | 'ClearClothing'>;
    readonly talker?: { Say(script: string): void };
  };
  /** EntityScript:IsNear. */
  IsNear(otherinst: WardrobeInst, dist: number): boolean;
  PushEvent(name: 'onskinschanged'): void;
}

/** Whether the actor of CHANGEIN is a player that a wardrobe can change. */
export function isWardrobeDoer(doer: object): doer is WardrobeDoer {
  return 'prefab' in doer && 'components' in doer && 'IsNear' in doer && 'PushEvent' in doer;
}

/** fn(inst, data) of ListenForEvent, method-typed for the doer and inst the listeners name. */
type WardrobeListener = { call(inst: object, data: unknown): void }['call'];

/** The entity the wardrobe belongs to. */
export interface WardrobeInst extends SpeakerInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
  getPosition(): Vector3Like;
  readonly components: { readonly burnable?: { IsBurning(): boolean } };
  ListenForEvent(event: 'onignite', fn: WardrobeListener): unknown;
  ListenForEvent(event: 'onremove' | 'ms_closepopup', fn: WardrobeListener, source: object): unknown;
  RemoveEventCallback(event: string, fn: WardrobeListener, source?: object): void;
  StartUpdatingComponent(cmp: UpdatingComponent): void;
  StopUpdatingComponent(cmp: UpdatingComponent): void;
}

/** CanBeginChanging: `success, reason`. */
export interface WardrobeVerdict {
  readonly success: boolean;
  readonly reason?: 'INUSE' | 'BURNING';
}

/**
 * Lua 1-8. The `canuseaction` property setter. A setter and not a derived tag: wardrobe.lua adds "wardrobe" in its pristine
 * state as well, and an unusable wardrobe loses that tag too.
 */
function oncanuseaction(self: { readonly inst: WardrobeInst }, canuseaction: boolean): void {
  if (canuseaction) {
    // Lua 4
    self.inst.addTag('wardrobe');
  } else {
    // Lua 6
    self.inst.removeTag('wardrobe');
  }
}

/** Lua 72-87 */
function OnIgnite(inst: WardrobeInst & { readonly components: { readonly wardrobe?: Wardrobe } }): void {
  const wardrobe = inst.components.wardrobe!;
  // Lua 73-78
  const towarn: WardrobeDoer[] = [];
  for (const k of wardrobe.changers) {
    if (k.sg !== undefined && k.sg.stateName === 'openwardrobe') {
      towarn.push(k);
    }
  }
  // Lua 80
  wardrobe.EndAllChanging();
  // Lua 82-86
  for (const v of towarn) {
    if (v.components.talker !== undefined) {
      // The wardrobe's own GetString, as in the source, so the line is the generic character's.
      const script = GetString(inst, 'ANNOUNCE_NOWARDROBEONFIRE');
      if (script !== undefined) {
        v.components.talker.Say(script);
      }
    }
  }
}

// Not ported: dressing up another entity (SetCanBeDressed); no ported prefab is dressable.
// /** Lua 186-196. */
// function DoTargetChanging<DoerTypeUnknown, SkinsTypeUnknown>(
//   self: Wardrobe,
//   doer: DoerTypeUnknown,
//   skins: SkinsTypeUnknown,
// ): boolean {
//   // Lua 187: doer.sg.statemem.ischanging = true
//   // JS draft: doer.sg.statemem.ischanging = true;
//   TODO<void>(187);
//   // Lua 188-194: doer.sg:GoToState("dressupwardrobe", function()
//   //   ...
//   //   end)
//   const callback_L188C42 = (): void => {
//     if (
//       // Lua 189: self.ondressupfn ~= nil
//       // JS draft: (self.ondressupfn !== undefined)
//       TODO<unknown>(189) !== undefined
//     ) {
//       // Lua 190: self.ondressupfn(self.inst, function() ... end)
//       const callback_L190C41 = (): void => {
//         // Lua 190: self:ApplyTargetSkins(self.inst, doer, skins)
//         // JS draft: self.ApplyTargetSkins(self.inst, doer, skins);
//         self.ApplyTargetSkins(TODO<unknown>(190), doer, skins);
//       };
//       // JS draft: self.ondressupfn(self.inst, callback_L190C41);
//       TODO<void>(190);
//     } else {
//       // Lua 192: self:ApplyTargetSkins(self.inst, doer, skins)
//       // JS draft: self.ApplyTargetSkins(self.inst, doer, skins);
//       self.ApplyTargetSkins(TODO<unknown>(192), doer, skins);
//     }
//   };
//   // JS draft: doer.sg.goToState("dressupwardrobe", callback_L188C42);
//   TODO<void>(188);
//   // Lua 195: return true
//   return true;
// }

/** Lua 198-233 */
function DoDoerChanging<Inst extends WardrobeInst>(
  self: Wardrobe<Inst>,
  doer: WardrobeDoer,
  skins: WardrobeSkins,
): boolean {
  // Lua 199
  const old = doer.components.skinner!.GetClothing();
  // Lua 201-204
  const character_bases = GetCharacterSkinBases(doer.prefab);
  if (skins.base !== undefined && !character_bases.includes(skins.base)) {
    skins.base = `${doer.prefab}_none`;
  }
  // Lua 206-213
  const diff: WardrobeSkins = {};
  for (const type of ['base', 'body', 'hand', 'legs', 'feet'] as const) {
    if (skins[type] !== undefined && skins[type] !== old[type]) {
      diff[type] = skins[type];
    }
  }
  // Lua 215-217
  if (Object.keys(diff).length === 0) {
    return false;
  }
  // Lua 219
  doer.sg!.statemem.ischanging = true;
  if (self.canbeshared) {
    // Not ported (Lua 222): SGwilson's changeoutsidewardrobe; every ported wardrobe is used by one player at a time.
    //   doer.sg:GoToState("changeoutsidewardrobe", function() self:ApplySkins(doer, diff) end)
    throw new Error('changeoutsidewardrobe is not ported');
  } else {
    // Lua 224
    self.ApplySkins(doer, diff);
    // Lua 226
    doer.sg!.goToState('changeinwardrobe', self.changeindelay);
    // Lua 228-230
    self.onchangeinfn?.(self.inst);
  }
  // Lua 232
  return true;
}

/**
 * Lua 18-57: components/wardrobe.lua `Wardrobe`: who is changing at the wardrobe, and the skins they leave it with.
 */
export class Wardrobe<Inst extends WardrobeInst = WardrobeInst> implements UpdatingComponent {
  readonly inst: Inst;
  readonly changers = new Set<WardrobeDoer>();
  enabled = true;
  private canuseactionValue!: boolean;
  canbeshared?: boolean;
  /** In world units. */
  range = dstUnitsToWorld(3);
  changeindelay = 0;
  onchangeinfn?: (inst: Inst) => void;
  onopenfn?: (inst: Inst) => void;
  onclosefn?: (inst: Inst) => void;

  constructor(inst: Inst) {
    // Lua 19
    this.inst = inst;
    // Lua 23
    this.canuseaction = true;
    // Not ported (Lua 25, 29): canbedressed and ondressupfn, as DoTargetChanging above.
    // Lua 33
    this.SetCanBeShared(false);
  }

  get canuseaction(): boolean {
    return this.canuseactionValue;
  }
  set canuseaction(canuseaction: boolean) {
    this.canuseactionValue = canuseaction;
    oncanuseaction(this, canuseaction);
  }

  /** Lua 35-46 */
  private readonly onclosepopup = (doer: WardrobeDoer, data: EventData<'ms_closepopup'>): void => {
    if (data.popup === POPUPS.WARDROBE) {
      const skins: WardrobeSkins = {
        base: data.args[0],
        body: data.args[1],
        hand: data.args[2],
        legs: data.args[3],
        feet: data.args[4],
      };
      this.onclosewardrobe(doer, skins);
    }
  };

  /** Lua 47-51 */
  private readonly onclosewardrobe = (doer: WardrobeDoer, skins?: WardrobeSkins): void => {
    if (this.changers.has(doer) && !this.ActivateChanging(doer, skins)) {
      this.EndChanging(doer);
    }
  };

  // Not ported: only scienceprototyper.lua's gift machine calls it, which is not ported.
  // /** Lua 60-62. */
  // SetCanUseAction<CanuseactionTypeUnknown>(canuseaction: CanuseactionTypeUnknown): void {
  //   // Lua 61: self.canuseaction = canuseaction
  //   // JS draft: this.canuseaction = canuseaction;
  //   TODO<void>(61);
  // }

  // Not ported: as DoTargetChanging above.
  // /** Lua 64-66. */
  // SetCanBeDressed<CanbedressedTypeUnknown>(canbedressed: CanbedressedTypeUnknown): void {
  //   // Lua 65: self.canbedressed = canbedressed
  //   // JS draft: this.canbedressed = canbedressed;
  //   TODO<void>(65);
  // }

  // Not ported: only the scarecrow calls it, which is not ported.
  // /** Lua 68-70. */
  // Enable<EnableTypeUnknown>(enable: EnableTypeUnknown): void {
  //   // Lua 69: self.enabled = enable ~= false
  //   // JS draft: this.enabled = (enable !== false);
  //   TODO<void>(69);
  // }

  /** Lua 90-99: whether multiple people can use the wardrobe at once or not */
  SetCanBeShared(canbeshared: boolean): void {
    // Lua 91-98
    if (this.canbeshared !== canbeshared) {
      this.canbeshared = canbeshared;
      if (this.canbeshared) {
        this.inst.RemoveEventCallback('onignite', OnIgnite);
      } else {
        this.inst.ListenForEvent('onignite', OnIgnite);
      }
    }
  }

  // Not ported: only scienceprototyper.lua's gift machine calls it, which is not ported.
  // /** Lua 101-103. */
  // SetRange(range: number): void {
  //   // Lua 102: self.range = range
  //   // JS draft: this.range = range;
  //   TODO<void>(102);
  // }

  /** Lua 105-107 */
  SetChangeInDelay(delay: number): void {
    this.changeindelay = delay;
  }

  /** Lua 109-122 */
  CanBeginChanging(doer: WardrobeDoer): WardrobeVerdict {
    if (!this.enabled) {
      // Lua 111
      return { success: false, reason: 'INUSE' };
    } else if (
      // Lua 112-114. Not ported: the opengift state, from which a wardrobe may be opened while busy.
      this.changers.has(doer) ||
      doer.sg === undefined ||
      doer.sg.hasStateTag('busy')
    ) {
      return { success: false };
    } else if (this.inst.components.burnable?.IsBurning()) {
      // Lua 117
      return { success: false, reason: 'BURNING' };
    } else if (!this.canbeshared && this.changers.size > 0) {
      // Lua 119
      return { success: false, reason: 'INUSE' };
    }
    // Lua 121
    return { success: true };
  }

  /** Lua 124-150 */
  BeginChanging(doer: WardrobeDoer): boolean {
    if (!this.changers.has(doer)) {
      // Lua 126-128
      const wasclosed = this.changers.size === 0;
      this.changers.add(doer);
      // Lua 130-131
      this.inst.ListenForEvent('onremove', this.onclosewardrobe, doer);
      this.inst.ListenForEvent('ms_closepopup', this.onclosepopup, doer);
      // Not ported (Lua 133-135): the opengift state.
      //   if doer.sg.currentstate.name == "opengift" then
      //       doer.sg.statemem.isopeningwardrobe = true
      //       doer.sg:GoToState("openwardrobe", { openinggift = true, target = self.canbedressed and self.inst or nil })
      // Lua 137
      doer.sg!.goToState('openwardrobe', { openinggift: false });
      // Lua 140-146
      if (wasclosed) {
        this.inst.StartUpdatingComponent(this);
        this.onopenfn?.(this.inst);
      }
      // Lua 147
      return true;
    }
    // Lua 149
    return false;
  }

  /** Lua 152-174 */
  EndChanging(doer: WardrobeDoer): void {
    if (this.changers.has(doer)) {
      // Lua 154-155
      this.inst.RemoveEventCallback('onremove', this.onclosewardrobe, doer);
      this.inst.RemoveEventCallback('ms_closepopup', this.onclosepopup, doer);
      // Lua 157-158
      this.changers.delete(doer);
      doer.PushEvent('onskinschanged');
      // Lua 160-164
      const sg = doer.sg!;
      if (sg.hasStateTag('inwardrobe') && !sg.statemem.isclosingwardrobe) {
        sg.statemem.isclosingwardrobe = true;
        // Not ported (Lua 162): gift_open_pst, which ends a wardrobe opened from a gift.
        sg.PlayAnimation('idle_wardrobe1_pst');
        sg.goToState('idle', true);
      }
      // Lua 166-172
      if (this.changers.size === 0) {
        this.inst.StopUpdatingComponent(this);
        this.onclosefn?.(this.inst);
      }
    }
  }

  /** Lua 176-184 */
  EndAllChanging(): void {
    for (const v of [...this.changers]) {
      this.EndChanging(v);
    }
  }

  /** Lua 235-246 */
  private ActivateChanging(doer: WardrobeDoer, skins?: WardrobeSkins): boolean {
    if (
      // Lua 236-239. An undefined skin is an absent key, as in the Lua table.
      skins === undefined ||
      Object.values(skins).every(skin => skin === undefined) ||
      doer.sg!.stateName !== 'openwardrobe' ||
      doer.components.skinner === undefined
    ) {
      return false;
    }
    // Not ported (Lua 241-242): DoTargetChanging, as above.
    // Lua 244
    return DoDoerChanging(this, doer, skins);
  }

  // Not ported: as DoTargetChanging above.
  // /** Lua 248-258. */
  // ApplyTargetSkins<TargetTypeUnknown, DoerTypeUnknown, SkinsTypeUnknown>(
  //   target: TargetTypeUnknown,
  //   doer: DoerTypeUnknown,
  //   skins: SkinsTypeUnknown,
  // ): void {
  //   if (
  //     // Lua 249: target.components.skinner ~= nil
  //     // JS draft: (target.components.skinner !== undefined)
  //     TODO<Skinner | undefined>(249) !== undefined
  //   ) {
  //     // Lua 250: target.AnimState:AssignItemSkins(doer.userid, skins.body or "", skins.hand or "", skins.legs or "", skins.feet or "")
  //     // JS draft: target.AnimState.AssignItemSkins(doer.userid, (skins.body ?? ""), (skins.hand ?? ""), (skins.legs ?? ""), (skins.feet ?? ""));
  //     TODO<void>(250);
  //     // Lua 251: target.components.skinner:ClearAllClothing()
  //     // JS draft: target.components.skinner!.ClearAllClothing();
  //     TODO<void>(251);
  //     // Lua 252: target.components.skinner:SetClothing(skins.body)
  //     // JS draft: target.components.skinner!.SetClothing(skins.body);
  //     TODO<void>(252);
  //     // Lua 253: target.components.skinner:SetClothing(skins.hand)
  //     // JS draft: target.components.skinner!.SetClothing(skins.hand);
  //     TODO<void>(253);
  //     // Lua 254: target.components.skinner:SetClothing(skins.legs)
  //     // JS draft: target.components.skinner!.SetClothing(skins.legs);
  //     TODO<void>(254);
  //     // Lua 255: target.components.skinner:SetClothing(skins.feet)
  //     // JS draft: target.components.skinner!.SetClothing(skins.feet);
  //     TODO<void>(255);
  //     // Lua 256: target:PushEvent("dressedup", { wardrobe = self.inst, doer = doer, skins = skins })
  //     TODO<void>(256);
  //   }
  // }

  /** Lua 260-300 */
  ApplySkins(doer: WardrobeDoer, diff: WardrobeSkins): void {
    const skinner = doer.components.skinner;
    if (skinner === undefined) {
      return;
    }
    // Lua 262-266
    if (diff.base !== undefined && GetCharacterSkinBases(doer.prefab).includes(diff.base)) {
      skinner.SetSkinName(diff.base);
    }
    // Lua 268-298
    for (const type of ['body', 'hand', 'legs', 'feet'] as const) {
      const name = diff[type];
      if (name !== undefined) {
        skinner.ClearClothing(type);
        if (CLOTHING[name] !== undefined) {
          skinner.SetClothing(name);
        }
      }
    }
  }

  /** Lua 306-323: check for auto-closing conditions */
  OnUpdate(_dt: number): void {
    if (this.changers.size === 0) {
      // Lua 308
      this.inst.StopUpdatingComponent(this);
    } else {
      // Lua 310-321. Not ported (Lua 313): CanEntitySeeTarget(k, self.inst); its light query is not ported.
      for (const k of [...this.changers]) {
        if (!k.IsNear(this.inst, this.range)) {
          this.EndChanging(k);
        }
      }
    }
  }

  /** Lua 327-332 */
  OnRemoveFromEntity(): void {
    this.EndAllChanging();
    this.inst.RemoveEventCallback('onignite', OnIgnite);
    this.inst.removeTag('wardrobe');
    // Not ported (Lua 331): the "dressable" tag, as DoTargetChanging above.
  }

  /** Lua 334 */
  OnRemoveEntity(): void {
    this.EndAllChanging();
  }
}

declare module './entityEvents' {
  interface EntityEventData {
    /** wardrobe.lua EndChanging: the player is done with the wardrobe, whether or not it changed. */
    onskinschanged: undefined;
  }
}
