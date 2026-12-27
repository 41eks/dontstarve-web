// The EntityEventData augmentation at the end needs the module in every program that compiles this file.
import type {} from './entityEvents';
import {
  BASE_ALTERNATE_FOR_BODY,
  BASE_ALTERNATE_FOR_SKIRT,
  BASE_FEET_SIZE,
  BASE_LEGS_SIZE,
  BASE_TORSO_TUCK,
  CHARACTER_SKINS,
  CLOTHING,
  CLOTHING_SYMBOLS,
  GetBuildForItem,
  HIDE_SYMBOLS,
  IsValidClothing,
  ONE_PIECE_SKIRT,
  SKIN_TYPES_THAT_RECEIVE_CLOTHING,
  type ClothingNames,
  type ClothingType,
} from './clothing';

/** The AnimState calls SetSkinsOnAnim dresses a character with. */
export interface SkinsAnimState {
  /** AnimState:SetSkin(base_skin, default_build): the character's own build. */
  SetSkin(base_skin: string, default_build: string): void;
  ClearOverrideSymbol(symbol: string): void;
  ClearSymbolExchanges(): void;
  ShowSymbol(symbol: string): void;
  HideSymbol(symbol: string): void;
  OverrideSkinSymbol(symbol: string, skin_build: string, sourceSymbol: string): void;
  SetSymbolExchange(a: string, b: string): void;
  SetMultiSymbolExchange(a: string, b: string): void;
}

export interface SkinnerInst {
  readonly prefab: string;
  readonly AnimState: SkinsAnimState;
  PushEvent(name: string, data?: unknown): void;
}

/** skinner.lua GetClothing: the base skin and what each slot wears. */
export type SkinnerClothing = ClothingNames & { readonly base: string };

/** skinner.lua OnSave. */
export interface SkinnerSave {
  skin_name: string;
  clothing: Record<ClothingType, string>;
  skin_mode: string;
}

// Lua 9
const clothing_order = ['legs', 'body', 'feet', 'hand'] as const satisfies readonly ClothingType[];

/** Lua 11-423: the character's base build, with the clothing that its skin mode receives worn over it. */
export function SetSkinsOnAnim(
  anim_state: SkinsAnimState,
  prefab: string,
  base_skin = '',
  clothing_names: ClothingNames,
  skintype = 'normal_skin',
  default_build = '',
): void {
  // Not ported (Lua 16-41): the monkey curse, whose items are not ported, and the wonkey character.
  //   local monkey_pieces = {}
  //   if monkey_curse ~= nil then
  //     if monkey_curse == "MONKEY_CURSE_1" then
  //       monkey_pieces = {
  //         "foot"
  //       }
  //     elseif monkey_curse == "MONKEY_CURSE_2" then
  //       monkey_pieces = {
  //         "foot",
  //         "hand"
  //       }
  //     elseif monkey_curse == "MONKEY_CURSE_3" then
  //       monkey_pieces = {
  //         "foot",
  //         "hand",
  //         "tail"
  //       }
  //     end
  //   end
  //   if prefab == "wonkey" then
  //     monkey_pieces = {
  //       "foot",
  //       "hand",
  //       "tail"
  //     }
  //   end
  // Lua 43-45
  if (skintype !== 'NO_BASE') {
    anim_state.SetSkin(base_skin, default_build);
  }
  // Lua 46-48
  for (const sym of CLOTHING_SYMBOLS) {
    anim_state.ClearOverrideSymbol(sym);
  }
  // Lua 50
  anim_state.ClearSymbolExchanges();
  // Lua 51-53
  for (const sym of HIDE_SYMBOLS) {
    anim_state.ShowSymbol(sym);
  }

  // Lua 55-56: if not ghost, then we need to apply the clothing
  if (!SKIN_TYPES_THAT_RECEIVE_CLOTHING.includes(skintype)) {
    return;
  }
  // Not ported (Lua 57): legacy mod characters, whose builds lack torso_pelvis; every imported base build has it.
  //   local needs_legacy_fixup = not anim_state:BuildHasSymbol( "torso_pelvis" ) --support clothing on legacy mod characters
  // Lua 58-62
  let torso_build: string | undefined;
  let pelvis_build: string | undefined;
  let skirt_build: string | undefined;
  let leg_build: string | undefined; // for boot switching and nubs
  let foot_build: string | undefined; // for boot switching

  // Lua 64: tucked into the skirt is the default
  let tuck_torso = BASE_TORSO_TUCK.get(base_skin) ?? 'skirt';
  // Lua 67-68
  let legs_cuff_size = BASE_LEGS_SIZE.get(base_skin) ?? 1;
  let feet_cuff_size = BASE_FEET_SIZE.get(base_skin) ?? 1;
  // Not ported (Lua 71-101): allow_arms and allow_torso are wolfgang's; the character is not ported.
  //   local allow_arms = true
  //   local allow_torso = true
  //   if prefab == "wolfgang" then
  //     if skintype == "wimpy_skin" then
  //       --allow clothing
  //     elseif skintype == "normal_skin" then
  //       allow_arms = false
  //     elseif skintype == "mighty_skin" then
  //       allow_arms = false
  //       allow_torso = false
  //       --check to see if we're wearing a one piece clothing, if so, allow the torso
  //       local name = clothing_names["body"]
  //       if CLOTHING[name] ~= nil then
  //         local has_torso = false
  //         local has_pelvis = false
  //         for _,sym in pairs(CLOTHING[name].symbol_overrides) do
  //           if sym == "torso" then
  //             has_torso = true
  //           end
  //           if sym == "torso_pelvis" then
  //             has_pelvis = true
  //           end
  //         end
  //         if has_torso and has_pelvis then
  //           --one piece clothing, so allow the torso
  //           allow_torso = true
  //         end
  //       end
  //     end
  //   end

  // Lua 103-111: collect the list of symbols that the clothing pieces have requested to fall back to the base skin.
  const symbols_to_use_base = clothing_order.flatMap(type => CLOTHING[clothing_names[type]]?.base_fallbacks ?? []);

  // Lua 113-116
  const symbol_overridden = new Set<string>();
  let torso_symbol = 'torso';
  let pelvis_symbol = 'torso_pelvis';

  // Lua 118-296
  for (const type of clothing_order) {
    const name = clothing_names[type];
    const clothing = CLOTHING[name];
    if (clothing === undefined) {
      continue;
    }
    // Not ported (Lua 124-178): the skin modes of wolfgang, wormwood, wurt and wanda; the characters are not ported.
    //   --wolfgang
    //   if skintype == "wimpy_skin" and CLOTHING[name].symbol_overrides_skinny then
    //     src_symbols = CLOTHING[name].symbol_overrides_skinny
    //   elseif skintype == "normal_skin" and (CLOTHING[name].symbol_overrides_skinny or CLOTHING[name].symbol_overrides_mighty) then
    //     if CLOTHING[name].symbol_overrides_skinny ~= nil
    //     and (CLOTHING[name].symbol_overrides_skinny["arm_upper"]
    //       or CLOTHING[name].symbol_overrides_skinny["arm_upper_skin"]
    //       or CLOTHING[name].symbol_overrides_skinny["arm_lower"]
    //       or CLOTHING[name].symbol_overrides_skinny["arm_lower_cuff"])
    //     or CLOTHING[name].symbol_overrides_mighty ~= nil
    //     and (CLOTHING[name].symbol_overrides_mighty["arm_upper"]
    //       or CLOTHING[name].symbol_overrides_mighty["arm_upper_skin"]
    //       or CLOTHING[name].symbol_overrides_mighty["arm_lower"]
    //       or CLOTHING[name].symbol_overrides_mighty["arm_lower_cuff"]) then
    //       allow_arms = true
    //     end
    //   elseif skintype == "mighty_skin" and CLOTHING[name].symbol_overrides_mighty then
    //     src_symbols = CLOTHING[name].symbol_overrides_mighty
    //     if CLOTHING[name].symbol_overrides_skinny ~= nil
    //     and (CLOTHING[name].symbol_overrides_skinny["arm_upper"]
    //       or CLOTHING[name].symbol_overrides_skinny["arm_upper_skin"]
    //       or CLOTHING[name].symbol_overrides_skinny["arm_lower"]
    //       or CLOTHING[name].symbol_overrides_skinny["arm_lower_cuff"])
    //     or CLOTHING[name].symbol_overrides_mighty ~= nil
    //     and (CLOTHING[name].symbol_overrides_mighty["arm_upper"]
    //       or CLOTHING[name].symbol_overrides_mighty["arm_upper_skin"]
    //       or CLOTHING[name].symbol_overrides_mighty["arm_lower"]
    //       or CLOTHING[name].symbol_overrides_mighty["arm_lower_cuff"]) then
    //       allow_arms = true
    //     end
    //     if CLOTHING[name].symbol_overrides_mighty["torso"] then
    //       allow_torso = true
    //     end
    //   --wormwood
    //   elseif skintype == "stage_2" and CLOTHING[name].symbol_overrides_stage2 then
    //     src_symbols = CLOTHING[name].symbol_overrides_stage2
    //   elseif skintype == "stage_3" and CLOTHING[name].symbol_overrides_stage3 then
    //     src_symbols = CLOTHING[name].symbol_overrides_stage3
    //   elseif skintype == "stage_4" and CLOTHING[name].symbol_overrides_stage4 then
    //     src_symbols = CLOTHING[name].symbol_overrides_stage4
    //   --wurt
    //   elseif skintype == "powerup" and CLOTHING[name].symbol_overrides_powerup then
    //     src_symbols = CLOTHING[name].symbol_overrides_powerup
    //   --wanda
    //   elseif skintype == "old_skin" and CLOTHING[name].symbol_overrides_old then
    //     src_symbols = CLOTHING[name].symbol_overrides_old
    //   end

    // Lua 180-183: a secondary set of alternate src_symbols
    const src_symbols_alt =
      clothing.symbol_overrides_by_character?.[prefab] ?? clothing.symbol_overrides_by_character?.default;
    const symbol_overrides = clothing.symbol_overrides ?? [];

    // Lua 185-196: the last iteration was the legs type, so check if the leg symbol was using a boot, then we can
    // assume it also set the foot
    if (type === 'body') {
      const use_leg_boot = leg_build !== undefined && CLOTHING[leg_build]?.has_leg_boot;
      if (leg_build === foot_build && use_leg_boot && symbol_overrides.includes('leg')) {
        // the body uses the leg symbol, so we need to take the rest of the boot off otherwise it could get split
        anim_state.ClearOverrideSymbol('foot');
        foot_build = undefined;
        feet_cuff_size = 1;
      }
    }

    // Lua 198-206
    const symbols = new Set([...symbol_overrides, ...Object.keys(src_symbols_alt ?? {})]);
    // Lua 207-263. Not ported: the symbols mod characters exclude (Lua 208) and wolfgang's (Lua 209-210).
    for (const sym of symbols) {
      // Lua 212-214: skip this symbol because one of the clothing requested it fall to the default
      if (symbols_to_use_base.includes(sym)) {
        continue;
      }
      // Lua 216-222
      const src_sym = src_symbols_alt?.[sym] ?? sym;
      // Lua 224-235
      const real_build = GetBuildForItem(name);
      if (sym === 'torso') {
        torso_build = real_build;
        torso_symbol = src_sym;
      }
      if (sym === 'torso_pelvis') {
        pelvis_build = real_build;
        pelvis_symbol = src_sym;
      }
      if (sym === 'skirt') {
        skirt_build = real_build;
      }
      if (sym === 'leg') {
        leg_build = real_build;
      }
      if (sym === 'foot') {
        foot_build = real_build;
      }

      // Lua 237-239
      anim_state.ShowSymbol(sym);
      anim_state.OverrideSkinSymbol(sym, real_build, src_sym);
      symbol_overridden.add(sym);

      // Lua 242-251
      if (sym === 'leg') {
        // Hack for wormwood cactus legs hiding feet. If someone else sets legs (full body piece) we want to show the feet
        // again.
        anim_state.ShowSymbol('foot');
        legs_cuff_size = clothing.legs_cuff_size ?? 1;
      }
      // Lua 252-260
      if (sym === 'foot') {
        feet_cuff_size = clothing.feet_cuff_size ?? 1;
      }
    }

    // Lua 265-269: override the base skin's torso_tuck value
    if (clothing.torso_tuck !== undefined) {
      tuck_torso = clothing.torso_tuck;
    }
    // Lua 271-279
    for (const sym of clothing.symbol_hides ?? []) {
      anim_state.HideSymbol(sym);
    }
    // Lua 280-286
    for (const sym of clothing.symbol_in_base_hides ?? []) {
      if (!symbol_overridden.has(sym)) {
        anim_state.HideSymbol(sym);
      }
    }
    // Lua 287-289: force these to show in case any of them were hidden.
    for (const sym of symbols_to_use_base) {
      anim_state.ShowSymbol(sym);
    }
    // Lua 290-294
    for (const sym of clothing.symbol_shows ?? []) {
      anim_state.ShowSymbol(sym);
    }
  }
  // Not ported (Lua 298-309): the monkey curse's pieces and wolfgang's topless torso.
  //   for _, sym in pairs(monkey_pieces) do
  //     anim_state:ShowSymbol(sym)
  //     anim_state:OverrideSymbol( sym, "wonkey", sym )
  //     if sym == "foot" then
  //       feet_cuff_size = 3
  //     end
  //   end
  //   --Wolfgang's topless torso should always be tucked
  //   if not allow_torso then
  //     tuck_torso = "full"
  //   end

  // Lua 324-341: certain builds need to use the wide versions to fit clothing, nil build indicates it will use the base
  let wide = false;
  if (
    BASE_ALTERNATE_FOR_BODY.has(base_skin) &&
    torso_build === undefined &&
    (pelvis_build !== undefined || skirt_build !== undefined)
  ) {
    torso_symbol = 'torso_wide';
    wide = true;
    anim_state.OverrideSkinSymbol('torso', base_skin, torso_symbol);
  }
  if (
    BASE_ALTERNATE_FOR_BODY.has(base_skin) &&
    pelvis_build === undefined &&
    (torso_build !== undefined || skirt_build !== undefined)
  ) {
    pelvis_symbol = 'torso_pelvis_wide';
    wide = true;
    anim_state.OverrideSkinSymbol('torso_pelvis', base_skin, pelvis_symbol);
  }
  if (BASE_ALTERNATE_FOR_SKIRT.has(base_skin) && torso_build !== undefined && skirt_build === undefined) {
    wide = true;
    anim_state.OverrideSkinSymbol('skirt', base_skin, 'skirt_wide');
  }

  // Lua 343-346: one piece skirt fixes (willow skin bases)
  if (
    ONE_PIECE_SKIRT.has(base_skin) &&
    (tuck_torso === 'full' || tuck_torso === 'skirt') &&
    torso_build !== undefined &&
    skirt_build === undefined
  ) {
    anim_state.HideSymbol('skirt');
  }

  // Lua 348-358: deal with leg boots (yes, we're using the leg_build as the skinname. Sometime we override the build, but
  // the base skin "should" have the same definition)
  const leg_clothing = leg_build === undefined ? undefined : CLOTHING[leg_build];
  if (leg_build !== undefined && leg_build === foot_build && leg_clothing?.has_leg_boot) {
    const alt_symbols =
      leg_clothing.symbol_overrides_by_character?.[prefab] ?? leg_clothing.symbol_overrides_by_character?.default;
    anim_state.OverrideSkinSymbol('leg', leg_build, alt_symbols?.leg_boot ?? 'leg_boot');
  }

  // Lua 360-375: deal with foot nubs
  let has_nub = BASE_FEET_SIZE.get(base_skin) === -1;
  let nub_build = base_skin;
  if (CLOTHING[clothing_names.legs]?.has_nub) {
    has_nub = true;
    nub_build = clothing_names.legs;
    // Not ported (Lua 368-370): wurt's powerup; the character is not ported.
    //   if skintype == "powerup" and CLOTHING[assigned_leg].symbol_overrides_powerup ~= nil then
    //     nub_symbol_name = CLOTHING[assigned_leg].symbol_overrides_powerup["nub"] or "nub"
    //   end
  }
  if (has_nub && symbol_overridden.has('leg') && !symbol_overridden.has('foot') && leg_build !== nub_build) {
    anim_state.OverrideSkinSymbol('foot', nub_build, 'nub');
    feet_cuff_size = 0;
  }

  // Lua 377-393: characters with skirts, and untucked torso clothing need to exchange the render order of the torso and
  // skirt so that the torso is above the skirt
  // NOTES(JBK): Sort orders:
  // skirt       : skirt > torso > torso_pelvis
  // full        : skirt > torso_pelvis > torso
  // untucked    : torso > torso_pelvis > skirt
  // pelvis_skirt: torso_pelvis > torso > skirt
  // pelvis_belt : torso_pelvis > skirt > torso
  if (tuck_torso === 'untucked' || (tuck_torso === 'untucked_wide' && wide)) {
    anim_state.SetSymbolExchange('skirt', 'torso');
  } else if (tuck_torso === 'pelvis_skirt') {
    anim_state.SetSymbolExchange('skirt', 'torso_pelvis');
  } else if (tuck_torso === 'pelvis_belt') {
    anim_state.SetSymbolExchange('skirt', 'torso');
  }
  // Lua 394-399: put the legs in front of the feet
  if (legs_cuff_size > feet_cuff_size) {
    anim_state.SetMultiSymbolExchange('leg', 'foot');
  }

  // Lua 401-407
  if (tuck_torso === 'full' || tuck_torso === 'pelvis_belt') {
    // put the pelvis on top of the base torso by putting it in the torso slot
    anim_state.OverrideSkinSymbol('torso', pelvis_build ?? base_skin, pelvis_symbol);
    // put the torso in pelvis slot to go behind
    anim_state.OverrideSkinSymbol('torso_pelvis', torso_build ?? base_skin, torso_symbol);
  }
  // Not ported (Lua 408-420): needs_legacy_fixup, as above.
  //   elseif needs_legacy_fixup then
  //     if torso_build ~= nil and pelvis_build ~= nil then
  //       --fully clothed, no fixup required
  //     elseif torso_build == nil and pelvis_build ~= nil then
  //       --print("~~~~~ put base torso behind, [" .. base_skin .. "]")
  //       anim_state:OverrideSkinSymbol("torso_pelvis", base_skin, torso_symbol ) --put the base torso in pelvis slot to go behind
  //       anim_state:OverrideSkinSymbol("torso", pelvis_build, pelvis_symbol ) --put the clothing pelvis on top of the base torso by putting it in the torso slot
  //     elseif torso_build ~= nil and pelvis_build == nil then
  //       --print("~~~~~ fill in the missing pelvis, [" .. base_skin .. "]")
  //       anim_state:OverrideSkinSymbol("torso_pelvis", base_skin, "torso" ) --fill in the missing pelvis, with the base torso
  //     else
  //       --no clothing at all, nothing to fixup
  //     end
}

/** Lua 606-621 */
function _InternalSetClothing(self: Skinner, type: ClothingType, name: string, set_skin_mode: boolean): void {
  // Lua 607-609
  if (self.clothing[type] !== '') {
    self.inst.PushEvent('unequipskinneditem', self.clothing[type]);
  }
  // Lua 611
  self.clothing[type] = name;
  // Lua 613-616. Not ported: AwardPlayerAchievement("equip_skin_clothing", self.inst); there are no achievements.
  if (name !== '') {
    self.inst.PushEvent('equipskinneditem', name);
  }
  // Lua 618-620
  if (set_skin_mode) {
    self.SetSkinMode();
  }
}

/**
 * Lua 1-7: components/skinner.lua `Skinner`: the player's base skin and clothing, which it draws on the AnimState. There is
 * no Klei inventory, so the CheckClientOwnership gates pass: every skin is owned.
 */
export class Skinner<Inst extends SkinnerInst = SkinnerInst> {
  readonly inst: Inst;
  skin_name = '';
  clothing: Record<ClothingType, string> = { body: '', hand: '', legs: '', feet: '' };
  skintype = 'normal_skin';
  /** SetSkinName: the base skin's builds by skin mode. */
  private skin_data?: Readonly<Record<string, string | undefined>>;

  constructor(inst: Inst) {
    // Lua 2
    this.inst = inst;
  }

  // Not ported: wortox's tail-spinning idle, which is not ported.
  // /** Lua 425-445. */
  // HasSpinnableTail(): HasSpinnableTailTypeUnknown {
  //   // Lua 426: local has_spinnable_tail
  //   TODO<void>(426);
  //   if (
  //     // Lua 427: self.skin_name
  //     // JS draft: (this.skin_name !== undefined)
  //     TODO<boolean>(427)
  //   ) {
  //     // Lua 428: has_spinnable_tail = self.skin_name:find("wortox") ~= nil and self.skin_name ~= "wortox_noeyeddeer"
  //     // JS draft: has_spinnable_tail = ((this.skin_name.find("wortox") !== undefined) && (this.skin_name !== "wortox_noeyeddeer"));
  //     TODO<void>(428);
  //   } else {
  //     // Lua 430: has_spinnable_tail = self.inst.prefab == "wortox"
  //     // JS draft: has_spinnable_tail = (this.inst.prefab === "wortox");
  //     TODO<void>(430);
  //   }
  //   if (
  //     // Lua 432: self.clothing
  //     // JS draft: this.clothing
  //     TODO<boolean>(432)
  //   ) {
  //     // Lua 433: pairs(clothing_order)
  //     // JS draft: for (let [_, cloth_slot] of Object.entries(clothing_order)) {
  //     for (let [_, cloth_slot] of TODO<Iterable<[unknown, unknown]>>(433)) {
  //       // Lua 434: local cloth_name = self.clothing[cloth_slot]
  //       // JS draft: let cloth_name = this.clothing[cloth_slot];
  //       TODO<void>(434);
  //       if (
  //         // Lua 435: cloth_name and CLOTHING[cloth_name]
  //         // JS draft: cloth_name
  //         TODO<boolean>(435) &&
  //         // JS draft: CLOTHING[cloth_name]
  //         TODO<boolean>(435)
  //       ) {
  //         if (
  //           // Lua 436: CLOTHING[cloth_name].spinnable_tail
  //           // JS draft: CLOTHING[cloth_name].spinnable_tail
  //           TODO<boolean>(436)
  //         ) {
  //           // Lua 437: has_spinnable_tail = true
  //           // JS draft: has_spinnable_tail = true;
  //           TODO<void>(437);
  //         } else if (
  //           // Lua 438: table.contains(CLOTHING[cloth_name].symbol_overrides, "tail")
  //           // JS draft: table.contains(CLOTHING[cloth_name].symbol_overrides, "tail")
  //           TODO<boolean>(438)
  //         ) {
  //           // Lua 439: has_spinnable_tail = false
  //           // JS draft: has_spinnable_tail = false;
  //           TODO<void>(439);
  //         }
  //       }
  //     }
  //   }
  //   // Lua 444: return has_spinnable_tail
  //   // JS draft: return has_spinnable_tail;
  //   return TODO<HasSpinnableTailTypeUnknown>(444);
  // }

  // Not ported: no ported caller asks for the mode.
  // /** Lua 447-449. */
  // GetSkinMode(): GetSkinModeTypeUnknown {
  //   // Lua 448: return self.skintype
  //   // JS draft: return this.skintype;
  //   return TODO<GetSkinModeTypeUnknown>(448);
  // }

  /** Lua 451-475 */
  SetSkinMode(skintype: string = this.skintype, default_build?: string): void {
    // Lua 455
    this.skintype = skintype;
    // Lua 457-460: fix for legacy saved games with already spawned players that don't have a skin_name set
    if (this.skin_data === undefined) {
      this.SetSkinName(`${this.inst.prefab}_none`, undefined, true);
    }
    // Lua 462-467
    const base_skin =
      this.skin_data?.[skintype] ??
      default_build ??
      (skintype === 'ghost_skin' ? `ghost_${this.inst.prefab}_build` : this.inst.prefab);
    // Lua 469
    SetSkinsOnAnim(this.inst.AnimState, this.inst.prefab, base_skin, this.clothing, skintype, default_build);
    // Not ported (Lua 470-472): base_change_cb is only set by characters that are not ported.
    //   if self.base_change_cb ~= nil then
    //     self.base_change_cb()
    //   end
    // Not ported (Lua 474): there are no other clients to send the skins to.
    //   self.inst.Network:SetPlayerSkin( self.skin_name or "", self.clothing["body"] or "", self.clothing["hand"] or "", self.clothing["legs"] or "", self.clothing["feet"] or "" )
  }

  // Not ported: SKINOVERRIDES are idle animations of characters that are not ported.
  // /** Lua 503-537. */
  // SetSkinOverrides<SkinoverridesTypeUnknown>(skinoverrides: SkinoverridesTypeUnknown): void {
  //   if (
  //     // Lua 504: self.skinoverrides
  //     // JS draft: this.skinoverrides
  //     TODO<boolean>(504)
  //   ) {
  //     // Lua 505: ipairs(self.skinoverrides)
  //     // JS draft: for (let _override of this.skinoverrides) {
  //     for (let _override of TODO<Iterable<unknown>>(505)) {
  //       // Lua 506: local overridedata = SKINOVERRIDES[override]
  //       // JS draft: let overridedata = SKINOVERRIDES[override];
  //       TODO<void>(506);
  //       if (
  //         // Lua 507: overridedata and overridedata.onclearfn
  //         // JS draft: overridedata
  //         TODO<boolean>(507) &&
  //         // JS draft: overridedata.onclearfn
  //         TODO<boolean>(507)
  //       ) {
  //         // Lua 508: overridedata.onclearfn(self.inst)
  //         // JS draft: overridedata.onclearfn(this.inst);
  //         TODO<void>(508);
  //       }
  //     }
  //   }
  //   // Lua 512: local validated_skinoverrides = nil
  //   // JS draft: let validated_skinoverrides = undefined;
  //   TODO<void>(512);
  //   if (
  //     // Lua 513: skinoverrides
  //     // JS draft: skinoverrides
  //     TODO<boolean>(513)
  //   ) {
  //     // Lua 514: local canttags = {}
  //     TODO<void>(514);
  //     // Lua 515: ipairs(skinoverrides)
  //     // JS draft: for (let _override of skinoverrides) {
  //     for (let _override of TODO<Iterable<unknown>>(515)) {
  //       if (
  //         // Lua 516: not InGamePlay() or self.inst.userid and TheInventory:CheckClientOwnership(self.inst.userid, override)
  //         !(
  //           // JS draft: InGamePlay()
  //           TODO<boolean>(516)
  //         ) ||
  //         // JS draft: this.inst.userid
  //         (TODO<boolean>(516) &&
  //           // JS draft: TheInventory.CheckClientOwnership(this.inst.userid, override)
  //           TODO<boolean>(516))
  //       ) {
  //         // Lua 517: local overridedata = SKINOVERRIDES[override]
  //         // JS draft: let overridedata = SKINOVERRIDES[override];
  //         TODO<void>(517);
  //         if (
  //           // Lua 518: overridedata
  //           // JS draft: overridedata
  //           TODO<boolean>(518)
  //         ) {
  //           if (
  //             // Lua 519: (overridedata.character == nil) or (overridedata.character == self.inst.prefab)
  //             // JS draft: (overridedata.character === undefined)
  //             TODO<unknown>(519) === undefined ||
  //             // JS draft: (overridedata.character === this.inst.prefab)
  //             TODO<unknown>(519) === this.inst.prefab
  //           ) {
  //             // Lua 520: local forbidden = MergeCantTagsAndCheckForbidden(canttags, overridedata)
  //             // JS draft: let forbidden = MergeCantTagsAndCheckForbidden(canttags, overridedata);
  //             let forbidden = TODO<boolean>(520);
  //             if (
  //               // Lua 521: not forbidden
  //               !forbidden
  //             ) {
  //               if (
  //                 // Lua 522: not validated_skinoverrides
  //                 !(
  //                   // JS draft: validated_skinoverrides
  //                   TODO<boolean>(522)
  //                 )
  //               ) {
  //                 // Lua 523: validated_skinoverrides = {override}
  //                 TODO<void>(523);
  //               } else {
  //                 // Lua 525: table.insert(validated_skinoverrides, override)
  //                 // JS draft: validated_skinoverrides.push(override);
  //                 TODO<void>(525);
  //               }
  //               if (
  //                 // Lua 527: overridedata.oninitfn
  //                 // JS draft: overridedata.oninitfn
  //                 TODO<boolean>(527)
  //               ) {
  //                 // Lua 528: overridedata.oninitfn(self.inst)
  //                 // JS draft: overridedata.oninitfn(this.inst);
  //                 TODO<void>(528);
  //               }
  //             }
  //           }
  //         }
  //       }
  //     }
  //   }
  //   // Lua 536: self.skinoverrides = validated_skinoverrides
  //   // JS draft: this.skinoverrides = validated_skinoverrides;
  //   TODO<void>(536);
  // }

  // Not ported: SKINOVERRIDES, as above.
  // /** Lua 539-557. */
  // SetItemIdleAnimation<ItemTypeTypeUnknown>(item_type: ItemTypeTypeUnknown): boolean {
  //   // Lua 540: local anim = nil
  //   // JS draft: let anim = undefined;
  //   TODO<void>(540);
  //   if (
  //     // Lua 541: item_type
  //     // JS draft: item_type
  //     TODO<boolean>(541)
  //   ) {
  //     if (
  //       // Lua 542: not InGamePlay() or self.inst.userid and TheInventory:CheckClientOwnership(self.inst.userid, item_type)
  //       !(
  //         // JS draft: InGamePlay()
  //         TODO<boolean>(542)
  //       ) ||
  //       // JS draft: this.inst.userid
  //       (TODO<boolean>(542) &&
  //         // JS draft: TheInventory.CheckClientOwnership(this.inst.userid, item_type)
  //         TODO<boolean>(542))
  //     ) {
  //       // Lua 543: local idleanimationdata = IDLEANIMATIONS_ITEMS[item_type]
  //       // JS draft: let idleanimationdata = IDLEANIMATIONS_ITEMS[item_type];
  //       TODO<void>(543);
  //       if (
  //         // Lua 544: idleanimationdata and idleanimationdata.data and idleanimationdata.data.anim
  //         // JS draft: idleanimationdata
  //         TODO<boolean>(544) &&
  //         // JS draft: idleanimationdata.data
  //         TODO<boolean>(544) &&
  //         // JS draft: idleanimationdata.data.anim
  //         TODO<boolean>(544)
  //       ) {
  //         // Lua 545: anim = idleanimationdata.data.anim
  //         // JS draft: anim = idleanimationdata.data.anim;
  //         TODO<void>(545);
  //       }
  //     }
  //   }
  //   if (
  //     // Lua 550: anim
  //     // JS draft: anim
  //     TODO<boolean>(550)
  //   ) {
  //     // Lua 551: self.itemidleanimationdata = {anim = anim, item_type = item_type}
  //     TODO<void>(551);
  //   } else {
  //     // Lua 553: self.itemidleanimationdata = nil
  //     // JS draft: this.itemidleanimationdata = undefined;
  //     TODO<void>(553);
  //   }
  //   // Lua 556: return (self.itemidleanimationdata ~= nil) == (item_type ~= nil)
  //   // JS draft: return ((this.itemidleanimationdata !== undefined) === (item_type !== undefined));
  //   return TODO<unknown>(556) === TODO<unknown>(556);
  // }

  // Not ported: SKINOVERRIDES, as above.
  // /** Lua 559-561. */
  // GetItemIdleAnimationData(): GetItemIdleAnimationDataTypeUnknown {
  //   // Lua 560: return self.itemidleanimationdata
  //   // JS draft: return this.itemidleanimationdata;
  //   return TODO<GetItemIdleAnimationDataTypeUnknown>(560);
  // }

  // Not ported: the scarecrow and mannequins it dresses have no skinner.
  // /** Lua 563-567. */
  // SetupNonPlayerData(): void {
  //   // Lua 564: self.skin_name = "NON_PLAYER"
  //   // JS draft: this.skin_name = "NON_PLAYER";
  //   TODO<void>(564);
  //   // Lua 565: self.skin_data = {}
  //   TODO<void>(565);
  //   // Lua 566: self:SetSkinMode("NO_BASE")
  //   // JS draft: this.SetSkinMode("NO_BASE");
  //   TODO<void>(566);
  // }

  /** Lua 569-604 */
  SetSkinName(skin_name: string, _skip_beard_setup?: boolean, skip_skins_set?: boolean): void {
    // Lua 570-572
    if (skin_name === '') {
      skin_name = `${this.inst.prefab}_none`;
    }
    // Lua 574-584
    this.skin_name = skin_name;
    this.skin_data = { ...CHARACTER_SKINS[skin_name]?.skins };
    // Not ported (Lua 590-599): no ported character has a beard.
    //   --Attempt to assign a matching beard skin
    //   if not skip_beard_setup then
    //     if self.inst.components.beard ~= nil and self.inst.components.beard.is_skinnable then
    //       if skin_prefab ~= nil and skin_prefab.linked_beard ~= nil and TheInventory:CheckClientOwnership(self.inst.userid, skin_prefab.linked_beard) then
    //         self.inst.components.beard:SetSkin( skin_prefab.linked_beard )
    //       else
    //         self.inst.components.beard:SetSkin( nil )
    //       end
    //     end
    //   end
    // Lua 601-603
    if (!skip_skins_set) {
      this.SetSkinMode();
    }
  }

  // Not ported: the monkey curse is not ported.
  // /** Lua 623-626. */
  // SetMonkeyCurse<MonkeyCurseTypeUnknown>(monkey_curse: MonkeyCurseTypeUnknown): void {
  //   // Lua 624: self.monkey_curse = monkey_curse
  //   // JS draft: this.monkey_curse = monkey_curse;
  //   TODO<void>(624);
  //   // Lua 625: self:SetSkinMode()
  //   // JS draft: this.SetSkinMode();
  //   TODO<void>(625);
  // }

  // Not ported: the monkey curse is not ported.
  // /** Lua 628-630. */
  // GetMonkeyCurse(): GetMonkeyCurseTypeUnknown {
  //   // Lua 629: return self.monkey_curse
  //   // JS draft: return this.monkey_curse;
  //   return TODO<GetMonkeyCurseTypeUnknown>(629);
  // }

  // Not ported: the monkey curse is not ported.
  // /** Lua 632-635. */
  // ClearMonkeyCurse(): void {
  //   // Lua 633: self.monkey_curse = nil
  //   // JS draft: this.monkey_curse = undefined;
  //   TODO<void>(633);
  //   // Lua 634: self:SetSkinMode()
  //   // JS draft: this.SetSkinMode();
  //   TODO<void>(634);
  // }

  /** Lua 638-642 */
  SetClothing(name: string | undefined): void {
    // Lua 639-641
    if (IsValidClothing(name)) {
      _InternalSetClothing(this, CLOTHING[name]!.type, name, true);
    }
  }

  /** Lua 644-652 */
  GetClothing(): SkinnerClothing {
    return {
      base: this.skin_name,
      body: this.clothing.body,
      hand: this.clothing.hand,
      legs: this.clothing.legs,
      feet: this.clothing.feet,
    };
  }

  // Not ported: only weremode characters call it.
  // /** Lua 654-662. */
  // HideAllClothing<AnimStateTypeUnknown>(anim_state: AnimStateTypeUnknown): void {
  //   // Lua 655: pairs(self.clothing)
  //   // JS draft: for (let [_, name] of Object.entries(this.clothing)) {
  //   for (let [_, name] of TODO<Iterable<[unknown, unknown]>>(655)) {
  //     if (
  //       // Lua 656: name ~= nil and name ~= "" and CLOTHING[name] ~= nil
  //       name !== undefined &&
  //       name !== '' &&
  //       // JS draft: (CLOTHING[name] !== undefined)
  //       TODO<unknown>(656) !== undefined
  //     ) {
  //       // Lua 657: pairs(CLOTHING[name].symbol_overrides)
  //       // JS draft: for (let [_, sym] of Object.entries(CLOTHING[name].symbol_overrides)) {
  //       for (let [_, sym] of TODO<Iterable<[unknown, unknown]>>(657)) {
  //         // Lua 658: anim_state:ClearOverrideSymbol(sym)
  //         // JS draft: anim_state.ClearOverrideSymbol(sym);
  //         TODO<void>(658);
  //       }
  //     }
  //   }
  // }

  /** Lua 664-669 */
  ClearAllClothing(): void {
    // Lua 665-667
    for (const type of clothing_order) {
      _InternalSetClothing(this, type, '', false);
    }
    // Lua 668
    this.SetSkinMode();
  }

  /** Lua 671-673 */
  ClearClothing(type: ClothingType): void {
    // Lua 672
    _InternalSetClothing(this, type, '', true);
  }

  // Not ported: the player corpse is not ported.
  // /** Lua 675-713. */
  // CopySkinsFromPlayer<PlayerTypeUnknown, NocursesTypeUnknown>(
  //   player: PlayerTypeUnknown,
  //   nocurses: NocursesTypeUnknown,
  // ): void {
  //   // Lua 677: local onto = self.inst
  //   let onto = this.inst;
  //   // Lua 680: local skins = player.components.skinner:GetClothing()
  //   // JS draft: let skins = player.components.skinner!.GetClothing();
  //   TODO<void>(680);
  //   // Lua 681: onto.AnimState:AssignItemSkins(player.userid, skins.base or "", skins.body or "", skins.hand or "", skins.legs or "", skins.feet or "")
  //   // JS draft: onto.AnimState.AssignItemSkins(player.userid, (skins.base ?? ""), (skins.body ?? ""), (skins.hand ?? ""), (skins.legs ?? ""), (skins.feet ?? ""));
  //   TODO<void>(681);
  //   // Lua 684: local monkey_curse = nil
  //   // JS draft: let monkey_curse = undefined;
  //   TODO<void>(684);
  //   if (
  //     // Lua 685: not nocurses
  //     !(
  //       // JS draft: nocurses
  //       TODO<boolean>(685)
  //     )
  //   ) {
  //     // Lua 686: monkey_curse = player.components.skinner:GetMonkeyCurse()
  //     // JS draft: monkey_curse = player.components.skinner!.GetMonkeyCurse();
  //     TODO<void>(686);
  //   }
  //   // Lua 688: local skin_mode = player.components.skinner:GetSkinMode()
  //   // JS draft: let skin_mode = player.components.skinner!.GetSkinMode();
  //   TODO<void>(688);
  //   // Lua 691: local skindata = GetSkinData(skins.base)
  //   // JS draft: let skindata = GetSkinData(skins.base);
  //   TODO<void>(691);
  //   // Lua 692: local base_skin = player.prefab
  //   // JS draft: let base_skin = player.prefab;
  //   TODO<void>(692);
  //   if (
  //     // Lua 693: skindata.skins ~= nil
  //     // JS draft: (skindata.skins !== undefined)
  //     TODO<unknown>(693) !== undefined
  //   ) {
  //     // Lua 694: base_skin = skindata.skins[skin_mode] or base_skin
  //     // JS draft: base_skin = (skindata.skins[skin_mode] ?? base_skin);
  //     TODO<void>(694);
  //   }
  //   // Lua 698: SetSkinsOnAnim(onto.AnimState, player.prefab, base_skin, skins, monkey_curse, skin_mode, player.prefab)
  //   // JS draft: SetSkinsOnAnim(onto.AnimState, player.prefab, base_skin, skins, monkey_curse, skin_mode, player.prefab);
  //   TODO<void>(698);
  //   // Lua 701-705: self.copiedplayer_data =
  //   //   {
  //   //   prefab = player.prefab,
  //   //   userid = player.userid,
  //   //   }
  //   TODO<void>(701);
  //   // Lua 706: self.skin_name = skins.base
  //   // JS draft: this.skin_name = skins.base;
  //   TODO<void>(706);
  //   // Lua 707: self.clothing.body = skins.body
  //   // JS draft: this.clothing.body = skins.body;
  //   TODO<void>(707);
  //   // Lua 708: self.clothing.hand = skins.hand
  //   // JS draft: this.clothing.hand = skins.hand;
  //   TODO<void>(708);
  //   // Lua 709: self.clothing.legs = skins.legs
  //   // JS draft: this.clothing.legs = skins.legs;
  //   TODO<void>(709);
  //   // Lua 710: self.clothing.feet = skins.feet
  //   // JS draft: this.clothing.feet = skins.feet;
  //   TODO<void>(710);
  //   // Lua 711: self.monkey_curse = monkey_curse
  //   // JS draft: this.monkey_curse = monkey_curse;
  //   TODO<void>(711);
  //   // Lua 712: self.skintype = skin_mode
  //   // JS draft: this.skintype = skin_mode;
  //   TODO<void>(712);
  // }

  // Not ported: wx78's chassis are not ported.
  // /** Lua 715-797. */
  // SwapCopiedPlayerSkins<CopiedplayerTypeUnknown, NocursesTypeUnknown>(
  //   copiedplayer: CopiedplayerTypeUnknown,
  //   nocurses: NocursesTypeUnknown,
  // ): void {
  //   // Lua 716: local copiedskinner = copiedplayer.components.skinner
  //   // JS draft: let copiedskinner = copiedplayer.components.skinner;
  //   TODO<void>(716);
  //   if (
  //     // Lua 717: not copiedskinner
  //     !(
  //       // JS draft: copiedskinner
  //       TODO<boolean>(717)
  //     )
  //   ) {
  //     // Lua 718: return
  //     return;
  //   }
  //   // Lua 722: local ourskins = self:GetClothing()
  //   // JS draft: let ourskins = this.GetClothing();
  //   let ourskins = TODO<GetClothingTypeUnknown>(722);
  //   // Lua 723: local theirskins = copiedskinner:GetClothing()
  //   // JS draft: let theirskins = copiedskinner.GetClothing();
  //   TODO<void>(723);
  //   // Lua 725: local ourcopiedplayerdata = self:GetCopiedPlayerData()
  //   // JS draft: let ourcopiedplayerdata = this.GetCopiedPlayerData();
  //   let ourcopiedplayerdata = TODO<GetCopiedPlayerDataTypeUnknown>(725);
  //   // Lua 726: local theircopiedplayerdata = copiedskinner:GetCopiedPlayerData()
  //   // JS draft: let theircopiedplayerdata = copiedskinner.GetCopiedPlayerData();
  //   TODO<void>(726);
  //   if (
  //     // Lua 729: ourcopiedplayerdata ~= nil
  //     ourcopiedplayerdata !== undefined
  //   ) {
  //     // Lua 730: copiedplayer.AnimState:AssignItemSkins(ourcopiedplayerdata.userid, ourskins.base or "", ourskins.body or "", ourskins.hand or "", ourskins.legs or "", ourskins.feet or "")
  //     // JS draft: copiedplayer.AnimState.AssignItemSkins(ourcopiedplayerdata.userid, (ourskins.base ?? ""), (ourskins.body ?? ""), (ourskins.hand ?? ""), (ourskins.legs ?? ""), (ourskins.feet ?? ""));
  //     TODO<void>(730);
  //   }
  //   if (
  //     // Lua 733: theircopiedplayerdata ~= nil
  //     // JS draft: (theircopiedplayerdata !== undefined)
  //     TODO<unknown>(733) !== undefined
  //   ) {
  //     // Lua 734: self.inst.AnimState:AssignItemSkins(theircopiedplayerdata.userid, theirskins.base or "", theirskins.body or "", theirskins.hand or "", theirskins.legs or "", theirskins.feet or "")
  //     // JS draft: this.inst.AnimState.AssignItemSkins(theircopiedplayerdata.userid, (theirskins.base ?? ""), (theirskins.body ?? ""), (theirskins.hand ?? ""), (theirskins.legs ?? ""), (theirskins.feet ?? ""));
  //     TODO<void>(734);
  //   }
  //   // Lua 738: local ourmonkey_curse = nil
  //   // JS draft: let ourmonkey_curse = undefined;
  //   TODO<void>(738);
  //   // Lua 739: local theirmonkey_curse = nil
  //   // JS draft: let theirmonkey_curse = undefined;
  //   TODO<void>(739);
  //   if (
  //     // Lua 740: not nocurses
  //     !(
  //       // JS draft: nocurses
  //       TODO<boolean>(740)
  //     )
  //   ) {
  //     // Lua 741: ourmonkey_curse = self:GetMonkeyCurse()
  //     // JS draft: ourmonkey_curse = this.GetMonkeyCurse();
  //     TODO<void>(741);
  //     // Lua 742: theirmonkey_curse = copiedskinner:GetMonkeyCurse()
  //     // JS draft: theirmonkey_curse = copiedskinner.GetMonkeyCurse();
  //     TODO<void>(742);
  //   }
  //   // Lua 744: local ourskin_mode = self:GetSkinMode()
  //   // JS draft: let ourskin_mode = this.GetSkinMode();
  //   let ourskin_mode = TODO<GetSkinModeTypeUnknown>(744);
  //   // Lua 745: local theirskin_mode = copiedskinner:GetSkinMode()
  //   // JS draft: let theirskin_mode = copiedskinner.GetSkinMode();
  //   TODO<void>(745);
  //   // Lua 746: local ourplayerprefab = ourcopiedplayerdata ~= nil and ourcopiedplayerdata.prefab
  //   // JS draft: let ourplayerprefab = ((ourcopiedplayerdata !== undefined) && ourcopiedplayerdata.prefab);
  //   TODO<void>(746);
  //   // Lua 747: local theirplayerprefab = theircopiedplayerdata ~= nil and theircopiedplayerdata.prefab
  //   // JS draft: let theirplayerprefab = ((theircopiedplayerdata !== undefined) && theircopiedplayerdata.prefab);
  //   TODO<void>(747);
  //   // Lua 750: local ourskindata = GetSkinData(ourskins.base)
  //   // JS draft: let ourskindata = GetSkinData(ourskins.base);
  //   TODO<void>(750);
  //   // Lua 751: local ourbase_skin = ourplayerprefab
  //   // JS draft: let ourbase_skin = ourplayerprefab;
  //   TODO<void>(751);
  //   if (
  //     // Lua 752: ourskindata.skins ~= nil
  //     // JS draft: (ourskindata.skins !== undefined)
  //     TODO<unknown>(752) !== undefined
  //   ) {
  //     // Lua 753: ourbase_skin = ourskindata.skins[ourskin_mode] or ourbase_skin
  //     // JS draft: ourbase_skin = (ourskindata.skins[ourskin_mode] ?? ourbase_skin);
  //     TODO<void>(753);
  //   }
  //   // Lua 756: local theirskindata = GetSkinData(theirskins.base)
  //   // JS draft: let theirskindata = GetSkinData(theirskins.base);
  //   TODO<void>(756);
  //   // Lua 757: local theirbase_skin = theirplayerprefab
  //   // JS draft: let theirbase_skin = theirplayerprefab;
  //   TODO<void>(757);
  //   if (
  //     // Lua 758: theirskindata.skins ~= nil
  //     // JS draft: (theirskindata.skins !== undefined)
  //     TODO<unknown>(758) !== undefined
  //   ) {
  //     // Lua 759: theirbase_skin = theirskindata.skins[theirskin_mode] or theirbase_skin
  //     // JS draft: theirbase_skin = (theirskindata.skins[theirskin_mode] ?? theirbase_skin);
  //     TODO<void>(759);
  //   }
  //   // Lua 763: SetSkinsOnAnim(self.inst.AnimState, theirplayerprefab, theirbase_skin, theirskins, theirmonkey_curse, theirskin_mode, theirplayerprefab)
  //   // JS draft: SetSkinsOnAnim(this.inst.AnimState, theirplayerprefab, theirbase_skin, theirskins, theirmonkey_curse, theirskin_mode, theirplayerprefab);
  //   TODO<void>(763);
  //   // Lua 764: SetSkinsOnAnim(copiedplayer.AnimState, ourplayerprefab, ourbase_skin, ourskins, ourmonkey_curse, ourskin_mode, ourplayerprefab)
  //   // JS draft: SetSkinsOnAnim(copiedplayer.AnimState, ourplayerprefab, ourbase_skin, ourskins, ourmonkey_curse, ourskin_mode, ourplayerprefab);
  //   TODO<void>(764);
  //   if (
  //     // Lua 767: theircopiedplayerdata ~= nil
  //     // JS draft: (theircopiedplayerdata !== undefined)
  //     TODO<unknown>(767) !== undefined
  //   ) {
  //     // Lua 768-772: self.copiedplayer_data =
  //     //   {
  //     //   prefab = theirplayerprefab,
  //     //   userid = theircopiedplayerdata.userid,
  //     //   }
  //     TODO<void>(768);
  //   }
  //   // Lua 774: self.skin_name = theirskins.base
  //   // JS draft: this.skin_name = theirskins.base;
  //   TODO<void>(774);
  //   // Lua 775: self.clothing.body = theirskins.body
  //   // JS draft: this.clothing.body = theirskins.body;
  //   TODO<void>(775);
  //   // Lua 776: self.clothing.hand = theirskins.hand
  //   // JS draft: this.clothing.hand = theirskins.hand;
  //   TODO<void>(776);
  //   // Lua 777: self.clothing.legs = theirskins.legs
  //   // JS draft: this.clothing.legs = theirskins.legs;
  //   TODO<void>(777);
  //   // Lua 778: self.clothing.feet = theirskins.feet
  //   // JS draft: this.clothing.feet = theirskins.feet;
  //   TODO<void>(778);
  //   // Lua 779: self.monkey_curse = theirmonkey_curse
  //   // JS draft: this.monkey_curse = theirmonkey_curse;
  //   TODO<void>(779);
  //   // Lua 780: self.skintype = theirskin_mode
  //   // JS draft: this.skintype = theirskin_mode;
  //   TODO<void>(780);
  //   if (
  //     // Lua 782: ourcopiedplayerdata ~= nil
  //     ourcopiedplayerdata !== undefined
  //   ) {
  //     // Lua 783-787: copiedskinner.copiedplayer_data =
  //     //   {
  //     //   prefab = ourplayerprefab,
  //     //   userid = ourcopiedplayerdata.userid,
  //     //   }
  //     TODO<void>(783);
  //   }
  //   // Lua 790: copiedskinner.skin_name = ourskins.base
  //   // JS draft: copiedskinner.skin_name = ourskins.base;
  //   TODO<void>(790);
  //   // Lua 791: copiedskinner.clothing.body = ourskins.body
  //   // JS draft: copiedskinner.clothing.body = ourskins.body;
  //   TODO<void>(791);
  //   // Lua 792: copiedskinner.clothing.hand = ourskins.hand
  //   // JS draft: copiedskinner.clothing.hand = ourskins.hand;
  //   TODO<void>(792);
  //   // Lua 793: copiedskinner.clothing.legs = ourskins.legs
  //   // JS draft: copiedskinner.clothing.legs = ourskins.legs;
  //   TODO<void>(793);
  //   // Lua 794: copiedskinner.clothing.feet = ourskins.feet
  //   // JS draft: copiedskinner.clothing.feet = ourskins.feet;
  //   TODO<void>(794);
  //   // Lua 795: copiedskinner.monkey_curse = ourmonkey_curse
  //   // JS draft: copiedskinner.monkey_curse = ourmonkey_curse;
  //   TODO<void>(795);
  //   // Lua 796: copiedskinner.skintype = ourskin_mode
  //   // JS draft: copiedskinner.skintype = ourskin_mode;
  //   TODO<void>(796);
  // }

  // Not ported: wx78's chassis are not ported.
  // /** Lua 799-801. */
  // GetCopiedPlayerData(): GetCopiedPlayerDataTypeUnknown {
  //   // Lua 800: return self.copiedplayer_data
  //   // JS draft: return this.copiedplayer_data;
  //   return TODO<GetCopiedPlayerDataTypeUnknown>(800);
  // }

  /** Lua 803-812, without monkey_curse, copiedplayer_data and skinoverrides. */
  OnSave(): SkinnerSave {
    return { skin_name: this.skin_name, clothing: { ...this.clothing }, skin_mode: this.skintype };
  }

  /** Lua 814-864, without monkey_curse, copiedplayer_data, NON_PLAYER and skinoverrides. */
  OnLoad(data: Partial<SkinnerSave>): void {
    // Lua 826-837
    if (data.clothing !== undefined) {
      this.clothing = { ...data.clothing };
    }
    // Lua 842-849, 853. Not ported (Lua 850-852): useskintypeonload, which only wx78's chassis set.
    this.SetSkinName(data.skin_name ?? `${this.inst.prefab}_none`, true);
  }
}

declare module './entityEvents' {
  interface EntityEventData {
    /** skinner.lua _InternalSetClothing: the clothing put on and taken off. */
    equipskinneditem: string;
    unequipskinneditem: string;
  }
}
