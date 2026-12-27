import { FACING } from '@dontstarve-web/animation/facing';
import type { ClothingNames } from '../../componets/src/clothing';
import { SetSkinsOnAnim } from '../../componets/src/skinner';
import { Button } from './button';
import { Image } from './image';
import { GetSkinData, GetSkinModes, IsPrefabSkinned, type SkinMode } from './skinsutils';
import { UIAnim } from './uianim';

/**
 * prefabs/global.lua's wardrobe previewing anims and prefabs/frontend.lua's emotes, which the front end keeps loaded:
 * the archives the puppet's clips are found in. Not ported: the anims of characters that are not imported.
 */
const ANIMATION_ARCHIVES = [
  'player_ghost_withhat.zip',
  'player_basic.zip',
  'player_idles.zip',
  'player_emotes.zip',
  'player_emote_extra.zip',
  'player_emotes_sit.zip',
  'player_actions_item.zip',
  'player_idles_wortox.zip',
  'player_idles_wanda.zip',
  'player_idles_woodie.zip',
  'player_emotesxl.zip',
];

/** Lua math.random(m, n): an integer from m to n. */
function random_int(m: number, n: number): number {
  return m + Math.floor(Math.random() * (n - m + 1));
}

// Lua 8
const emotes_to_choose = ['emoteXL_waving1', 'emoteXL_waving2', 'emoteXL_waving3'];
// Lua 9-29. Not ported: the idles of the characters that are not imported.
const player_emotes_to_choose: Readonly<Record<string, string>> = {
  wortox: 'idle_wortox',
  wanda: 'idle_wanda',
  woodie: 'idle_woodie',
};

// Lua 31-32
const emote_min_time = 6;
const emote_max_time = 12;

// Lua 34
const change_delay_time = 0.5;
// Lua 35-42
const change_emotes = {
  base: ['emote_hat'],
  body: ['emote_strikepose'],
  hand: ['emote_hands'],
  legs: ['emote_pants'],
  feet: ['emote_feet'],
} as const;
type ChangeSlot = keyof typeof change_emotes;

/** widgets/skinspuppet.lua: a character in its clothes, which waves and poses as they change. */
export class SkinsPuppet extends Button {
  readonly emote_min_time?: number;
  readonly emote_max_time?: number;
  readonly anim: UIAnim;
  readonly animstate: ReturnType<UIAnim['GetAnimState']>;
  currentanimbank: string;
  current_idle_anim: string;
  readonly default_build: string;
  readonly last_skins: {
    prefabname: string;
    base_skin: string;
    body: string;
    hand: string;
    legs: string;
    feet: string;
  };
  enable_idle_emotes: boolean;
  time_to_idle_emote = 0;
  time_to_change_emote: number;
  queued_change_slot: ChangeSlot | '';
  play_non_idle_emotes?: boolean;
  add_change_emote_for_idle: boolean;
  sitting: boolean;
  shadow?: Image;
  looping?: boolean;
  item_equip?: boolean;
  override_build?: string;
  prefabname?: string;
  current_skinmode?: SkinMode;

  constructor(emote_min_time?: number, emote_max_time?: number) {
    // Lua 45
    super('SkinsPuppet');
    this.element.classList.add('widget-skinspuppet');
    // Lua 54
    this.emote_min_time = emote_min_time;
    // Lua 55
    this.emote_max_time = emote_max_time;
    // Lua 57. The canvas holds the character at its anim scale, with room for its emotes.
    this.anim = this.AddChild(new UIAnim(ANIMATION_ARCHIVES, { width: 1600, height: 2000, originY: 700 }));
    // Lua 58
    this.animstate = this.anim.GetAnimState();
    // Lua 59
    this.animstate.SetBank('wilson');
    // Lua 60
    this.currentanimbank = 'wilson';
    // Lua 61
    this.current_idle_anim = 'idle_loop';
    // Lua 62
    this.default_build = 'wilson';
    // Lua 63
    this.animstate.SetBuild(this.default_build);
    // Lua 65
    this.animstate.AddOverrideBuild('player_emote_extra');
    // Lua 66
    this.animstate.PlayAnimation(this.current_idle_anim, true);
    // Lua 67
    this.animstate.SetTime(Math.random() * 1.5);
    // Lua 69
    this.anim.SetFacing(FACING.DOWN);
    // Lua 71
    this.animstate.Hide('ARM_carry');
    // Lua 72
    this.animstate.Hide('HAIR_HAT');
    // Lua 73
    this.animstate.Hide('HEAD_HAT');
    // Lua 74
    this.animstate.Hide('HEAD_HAT_NOHELM');
    // Lua 75
    this.animstate.Hide('HEAD_HAT_HELM');
    // Lua 77
    this.anim.SetScale(0.25);
    // Lua 79
    this.last_skins = { prefabname: '', base_skin: '', body: '', hand: '', legs: '', feet: '' };
    // Lua 81
    this.enable_idle_emotes = true;
    // Lua 82
    this._ResetIdleEmoteTimer();
    // Lua 83
    this.time_to_change_emote = -1;
    // Lua 84
    this.queued_change_slot = '';
    // Lua 86
    this.play_non_idle_emotes = true;
    // Lua 87
    this.add_change_emote_for_idle = false;
    // Lua 88
    this.sitting = false;
  }

  AddShadow(): void {
    // Lua 92
    this.shadow = this.AddChild(new Image('images/frontend.xml', 'char_shadow.tex'));
    // Lua 93
    this.shadow.SetPosition(0, -2);
    // Lua 94
    this.shadow.SetScale(0.2);
    // Lua 95
    this.shadow.MoveToBack();
  }

  DoEmote(emote: string | readonly string[], loop?: boolean, force?: boolean, do_push?: boolean): void {
    // Lua 99
    if (!this.sitting && (force || this.animstate.IsCurrentAnimation('idle_loop'))) {
      // Lua 100
      this.animstate.SetBank('wilson');
      // Lua 101
      if (typeof emote !== 'string') {
        // Lua 102
        this.animstate.PlayAnimation(emote[0]);
        // Lua 103
        for (const name of emote.slice(1)) {
          // Lua 104
          this.animstate.PushAnimation(name, loop);
        }
        // Lua 106
        this.looping = loop;
      } else {
        // Lua 108
        if (do_push) {
          // Lua 109
          this.animstate.PushAnimation(emote);
        } else {
          // Lua 111
          this.animstate.PlayAnimation(emote);
        }
        // Lua 113
        this.looping = false;
      }
    }
  }

  Sit(): void {
    // Lua 119
    this.sitting = true;
    // Lua 120
    this.animstate.PlayAnimation('emote_loop_sit2', true);
    // Lua 121
    this.animstate.SetTime(Math.random() * 1.5);
    // Lua 122
    this.animstate.SetMultColour(0.6, 0.6, 0.6, 1);
  }

  DoIdleEmote(): void {
    // Lua 127
    if (this.add_change_emote_for_idle) {
      // Lua 128
      const r = Math.random();
      // Lua 129
      if (r > 0.8) {
        // Lua 130
        const slots = Object.keys(change_emotes) as ChangeSlot[];
        this.queued_change_slot = slots[random_int(0, slots.length - 1)]; // Hack to queue up a change emote
        // Lua 131
        this.DoChangeEmote();
        // Lua 132
        return;
      }
    }
    // Lua 135
    if (this.prefabname !== undefined && player_emotes_to_choose[this.prefabname]) {
      // Lua 136
      const r = Math.random();
      // Lua 137
      if (r > 0.3) {
        // Not ported (Lua 138-186): the idle props and builds of wendy, warly, willow, wes, webber, wanda and
        // waxwell, which are not imported.
        // Lua 160-171. Not ported: the last skin used for Lucy.
        if (this.prefabname === 'woodie') {
          this.animstate.OverrideSymbol('swap_object', 'swap_lucy_axe', 'swap_lucy_axe');
          this.animstate.Show('ARM_carry');
          this.animstate.Hide('ARM_normal');
          this.animstate.PlayAnimation('item_out');
          this.item_equip = true;
        }
        // Not ported (Lua 188-191): wormwood and wickerbottom, which are not imported.
        // Not ported (Lua 194-199): wolfgang's idle by skin mode.
        // Lua 201
        const emote_anim = player_emotes_to_choose[this.prefabname];
        // Lua 204-206: no imported idle is a function.
        // Lua 208
        this.DoEmote(emote_anim, false, true, this.item_equip);
        // Lua 209
        if (this.item_equip) {
          // Lua 210
          this.animstate.PushAnimation('item_in');
          // Lua 211
          this.animstate.PushAnimation('idle_loop', true); // fix for frame pop before the next play happens
        }
        // Lua 214
        return;
      }
    }
    // Lua 219
    const r = random_int(1, emotes_to_choose.length);
    // Lua 220
    this.DoEmote(emotes_to_choose[r - 1]);
  }

  DoChangeEmote(): void {
    // Lua 224. queued_change_slot is empty when we first load up the puppet and the dressuppanel is initializing
    if (this.queued_change_slot !== '') {
      const emotes = change_emotes[this.queued_change_slot];
      // Lua 225
      const r = random_int(1, emotes.length);
      // Lua 226
      this.DoEmote(emotes[r - 1]);
      // Lua 227
      this.queued_change_slot = ''; // clear it out now so that we can get a new one
    }
  }

  private _ResetIdleEmoteTimer(): void {
    // Lua 232
    this.time_to_idle_emote = random_int(this.emote_min_time ?? emote_min_time, this.emote_max_time ?? emote_max_time);
  }

  RemoveEquipped(): void {
    // Lua 236
    this.item_equip = false;
    // Lua 237
    this.animstate.Hide('ARM_carry');
    // Lua 238
    this.animstate.Show('ARM_normal');
  }

  EmoteUpdate(dt: number): void {
    // Lua 242
    if (this.sitting) {
      // Lua 243
      return;
    }
    // Lua 246
    if (this.item_equip && this.animstate.IsCurrentAnimation('item_in')) {
      // Lua 247
      this.RemoveEquipped();
    }
    // Lua 250
    if (this.time_to_idle_emote > 0) {
      // Lua 251
      this.time_to_idle_emote = this.time_to_idle_emote - dt;
      // Lua 252
    } else if (this.enable_idle_emotes) {
      // Lua 253
      if (this.animstate.AnimDone()) {
        // Lua 254
        this._ResetIdleEmoteTimer();
        // Lua 255
        if (this.play_non_idle_emotes) {
          this.DoIdleEmote();
        }
      }
    }
    // Lua 259
    if (this.time_to_change_emote > 0) {
      // Lua 260
      this.time_to_change_emote = this.time_to_change_emote - dt;
      // Lua 261
      if (this.time_to_change_emote <= 0) {
        // Lua 262
        if (this.animstate.IsCurrentAnimation('idle_loop')) {
          // reset the idle emote as well when starting the change emote
          // Lua 264
          this._ResetIdleEmoteTimer();
          // Lua 265
          if (this.play_non_idle_emotes) {
            this.DoChangeEmote();
          }
        } else {
          // Lua 267
          this.time_to_change_emote = 0.25; // wait a little bit before trying to start the change emote
        }
      }
    }
    // Lua 272
    if (!this.looping && this.animstate.AnimDone()) {
      // Lua 273
      if (this.play_non_idle_emotes) {
        // Lua 274
        this.animstate.SetBank(this.currentanimbank);
      }
      // Lua 277
      if (this.override_build) {
        // Lua 278
        this.animstate.ClearOverrideBuild(this.override_build);
      }
      // Lua 280
      this.animstate.PlayAnimation(this.current_idle_anim, true);
    }
  }

  SetCharacter(character: string): void {
    // Lua 285
    this.animstate.SetBuild(character);
  }

  SetSkins(
    prefabname: string,
    base_item: string | undefined,
    clothing_names: ClothingNames,
    skip_change_emote?: boolean,
    skinmode?: SkinMode,
  ): void {
    // Lua 303
    this.sitting = false;
    // Lua 304
    this.animstate.SetMultColour(1, 1, 1, 1);
    // Lua 306
    const force_to_idle = this.prefabname !== prefabname;
    // Lua 307
    this.prefabname = prefabname;
    // Lua 309
    if (skinmode === undefined) {
      // Lua 310
      skinmode = GetSkinModes(prefabname)[0];
    }
    // Lua 312
    this.current_skinmode = skinmode;
    // Lua 314
    let base_build = prefabname;
    // Lua 315
    base_item = base_item || `${prefabname}_none`;
    // Lua 317
    const skindata = GetSkinData(base_item);
    // Lua 318
    const skindata_skins = skindata && 'skins' in skindata ? skindata.skins : undefined;
    // Lua 319
    if (skindata_skins !== undefined) {
      // Lua 320
      base_build = skindata_skins[skinmode.type || 'normal_skin'];
    }
    // Lua 323
    if (skinmode.type === 'ghost_skin') {
      // Lua 324
      if (!IsPrefabSkinned(prefabname)) {
        // Lua 325
        base_build = `ghost_${prefabname}_build`;
      }
    }
    // Lua 328. Not ported: monkey_curse, the wonkey curse's parts, which are not imported.
    SetSkinsOnAnim(this.animstate, prefabname, base_build, clothing_names, skinmode.type);
    // Lua 331
    const previousbank = this.currentanimbank;
    // Lua 332
    this.currentanimbank = skinmode.anim_bank ?? 'wilson';
    // Lua 333
    if (force_to_idle || this.currentanimbank !== previousbank) {
      // Lua 334
      this.animstate.SetBank(this.currentanimbank);
      // Lua 336
      this.current_idle_anim = skinmode.idle_anim ?? 'idle_loop';
      // Lua 337
      this.animstate.PlayAnimation(this.current_idle_anim, true);
      // Lua 338
      this.animstate.SetTime(Math.random() * 1.5);
      // Lua 339
      this.RemoveEquipped();
    }
    // Lua 342
    this.play_non_idle_emotes = skinmode.play_emotes;
    // Lua 346
    if (!skip_change_emote) {
      // the logic here checking queued_change_slot and time_to_change_emote is to ensure we get the last thing to change
      // Lua 348
      if (
        this.play_non_idle_emotes &&
        (this.queued_change_slot === '' || this.time_to_change_emote < change_delay_time)
      ) {
        // Lua 349
        if (this.last_skins.prefabname !== prefabname || this.last_skins.base_skin !== base_build) {
          // Lua 350
          this.queued_change_slot = 'base';
        }
        // Lua 352
        if (this.last_skins.body !== clothing_names.body) {
          // Lua 353
          this.queued_change_slot = 'body';
        }
        // Lua 355
        if (this.last_skins.hand !== clothing_names.hand) {
          // Lua 356
          this.queued_change_slot = 'hand';
        }
        // Lua 358
        if (this.last_skins.legs !== clothing_names.legs) {
          // Lua 359
          this.queued_change_slot = 'legs';
        }
        // Lua 361
        if (this.last_skins.feet !== clothing_names.feet) {
          // Lua 362
          this.queued_change_slot = 'feet';
        }
      }
      // Lua 365
      this.time_to_change_emote = change_delay_time;
    } else {
      // Lua 367
      this.queued_change_slot = '';
    }
    // Not ported (Lua 370-376): the scarecrow's poses.
    // Lua 378
    this.last_skins.prefabname = prefabname;
    // Lua 379
    this.last_skins.base_skin = base_build;
    // Lua 380
    this.last_skins.body = clothing_names.body;
    // Lua 381
    this.last_skins.hand = clothing_names.hand;
    // Lua 382
    this.last_skins.legs = clothing_names.legs;
    // Lua 383
    this.last_skins.feet = clothing_names.feet;
  }

  // Not ported (Lua 386-423): beards, which only wilson and webber grow.

  protected override OnGainFocus(): void {
    // Lua 426
    super.OnGainFocus();
    // Only gets called if SetClickable(true) which is the default
    // Lua 429
    if (this.enable_idle_emotes) {
      // Lua 430
      if (this.animstate.IsCurrentAnimation('idle_loop')) {
        // Lua 431
        this._ResetIdleEmoteTimer();
        // Lua 432
        this.DoIdleEmote();
      }
    }
  }
}
