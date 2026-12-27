import type { UiArchiveAnimState } from '@dontstarve-web/display/uiArchiveAnimState';
import type { ClothingNames } from '../../componets/src/clothing';
import { SetSkinsOnAnim } from '../../componets/src/skinner';
import { GetSelectableCharacterList } from './characterlist';
import { ImageButton } from './imagebutton';
import { ScrollingGrid } from './scrollinggrid';
import { GetSkinData, IsCharacterOwned, STRINGS, TheInventory } from './skinsutils';
import { Image } from './image';
import { Profile } from './playerprofile';
import { UIAnim } from './uianim';
import { Widget } from './widget';

/** The details beside the grid: lobbyscreen.lua's BuildCharacterDetailsWidget builds them. */
export interface CharacterDetailsWidget extends Widget {
  /** The character it shows: the lobby reads which one is selected from here. */
  currentcharacter?: string;
  SetPortrait(character: string): void;
}

// constants.lua 2724-2743. Not ported: the characters that are not imported.
const CHARACTER_BUTTON_OFFSET: Readonly<Record<string, number>> = {
  wilson: -51,
  wortox: -53,
  wanda: -51,
  default: -47,
};
const CHARACTER_BUTTON_SCALE: Readonly<Record<string, number>> = { default: 0.23 };

// characterbutton.lua's head plays idle_loop_ui of the wilson bank, from the archive that holds it.
const HEAD_ANIMATION_ARCHIVES = ['player_idles_ui.zip'];

// characterbutton.lua 8
const LOCKED_GREY = [0.5, 0.5, 0.5, 1] as const;

/** widgets/redux/characterbutton.lua: like a PlayerBadge, but outside of game (no associated player) and clickable. */
export class CharacterButton extends ImageButton {
  herocharacter: string;
  head_anim!: UIAnim;
  head_animstate!: UiArchiveAnimState;
  readonly lock_img: Image;

  /** Lua 11-38 */
  constructor(character: string, cbPortraitFocused: (is_enabled: boolean) => void, cbPortraitClicked: () => void) {
    // Lua 12, 19-27
    super('images/global_redux.xml', 'char_selection.tex', 'char_selection_hover.tex');
    this.element.classList.add('character-button');
    // Lua 14
    this.herocharacter = character;
    // Lua 16
    this.ongainfocus = cbPortraitFocused;
    // Lua 17
    this.SetOnClick(cbPortraitClicked);
    // Lua 29
    this.ForceImageSize(110, 110);
    // Lua 31
    this._SetupHead();
    // Lua 33
    this.lock_img = this.AddChild(new Image('images/frontend_redux.xml', 'accountitem_frame_lock.tex'));
    // Lua 34
    this.lock_img.SetScale(0.15, 0.15);
    // Lua 35
    this.lock_img.SetPosition(-20, -20);
    // Lua 37
    this.SetCharacter(this.herocharacter);
  }

  /** Lua 40-46. The canvas covers the head above the anim's origin, at the pixels the button shows it with. */
  _SetupHead(): void {
    // Lua 41
    this.head_anim = this.AddChild(
      new UIAnim(HEAD_ANIMATION_ARCHIVES, { width: 600, height: 900, originY: 300, resolution: 0.5 }),
    );
    // Lua 42
    this.head_animstate = this.head_anim.GetAnimState();
    // Lua 44
    this.head_animstate.SetBank('wilson');
    // Lua 45
    this.head_animstate.PlayAnimation('idle_loop_ui', true);
  }

  /** Lua 48-78 */
  SetCharacter(hero: string): void {
    // Lua 49
    this.herocharacter = hero;
    this.element.setAttribute('aria-label', STRINGS.CHARACTER_NAMES[hero] ?? hero);
    // Lua 51
    if (this.herocharacter === 'random' || !Profile.GetAnimatedHeadsEnabled()) {
      // Lua 52
      this.head_animstate.SetTime(0);
      // Lua 53
      this.head_animstate.Pause();
    } else {
      // Lua 55
      this.head_animstate.SetTime(Math.random() * 1.5);
    }
    // Lua 58
    this.head_anim.SetScale(CHARACTER_BUTTON_SCALE[this.herocharacter] ?? CHARACTER_BUTTON_SCALE.default);
    // Lua 59
    this.head_anim.SetPosition(0, CHARACTER_BUTTON_OFFSET[this.herocharacter] ?? CHARACTER_BUTTON_OFFSET.default);
    // Lua 61
    const skindata = GetSkinData(`${this.herocharacter}_none`);
    // Lua 62
    let base_build = this.herocharacter;
    // Lua 63
    const skin_mode = 'normal_skin';
    // Lua 64
    if (skindata !== undefined && 'skins' in skindata && skindata.skins !== undefined) {
      // Lua 65
      base_build = skindata.skins[skin_mode];
    }
    // Lua 67
    SetSkinsOnAnim(this.head_animstate, this.herocharacter, base_build, NO_CLOTHING, skin_mode);
    // Lua 69
    if (IsCharacterOwned(hero)) {
      // Lua 70
      this.SetImageTint(1, 1, 1, 1);
      // Lua 71
      this.head_animstate.SetMultColour(1, 1, 1, 1);
      // Lua 72
      this.lock_img.Hide();
    } else {
      // Lua 74
      this.SetImageTint(...LOCKED_GREY);
      // Lua 75
      this.head_animstate.SetMultColour(...LOCKED_GREY);
      // Lua 76
      this.lock_img.Show();
    }
  }
}

/** Lua's `{}` clothing names: no item in any slot. */
const NO_CLOTHING: ClothingNames = { body: '', hand: '', legs: '', feet: '' };

/** A grid cell: Lua's `w`, whose `face` is the character's button. */
class CharacterCell extends Widget {
  face!: CharacterButton;
  data?: string;
}

type CharacterWidgetCtor = (
  character: string,
  cbPortraitFocused: (is_enabled: boolean) => void,
  cbPortraitClicked: () => void,
) => CharacterButton;

/** A character selection grid with a portrait for the focused character. Positioned relative to the portrait. */
export class CharacterSelect extends Widget {
  readonly owner: { readonly name: string };
  private readonly OnPortraitHighlighted?: (character: string) => void;
  private readonly OnPortraitSelected: (character: string) => void;
  readonly characters: readonly string[];
  private readonly grid_columns: number;
  readonly character_grid: ScrollingGrid<string, HTMLDivElement>;
  private readonly cells = new Map<HTMLDivElement, CharacterCell>();
  readonly selectedportrait: CharacterDetailsWidget;

  /**
   * Lua 8-28. Not ported: OvalPortrait, the default details (Lua 25), and character_description_getter_fn, which it
   * reads: the lobby passes custom_character_details_widget.
   */
  constructor(
    owner: { readonly name: string },
    character_widget_ctor: CharacterWidgetCtor,
    character_widget_size: number,
    default_character: string | undefined,
    cbPortraitHighlighted: ((character: string) => void) | undefined,
    cbPortraitSelected: (character: string) => void,
    additionalCharacters: readonly string[] | undefined,
    scrollbar_offset: number,
    custom_character_details_widget: (character: string | undefined) => CharacterDetailsWidget,
  ) {
    // Lua 10
    super('CharacterSelect', document.createElement('div'));
    // Lua 9
    this.owner = owner;
    // Lua 12
    this.OnPortraitHighlighted = cbPortraitHighlighted;
    // Lua 13
    this.OnPortraitSelected = cbPortraitSelected;
    // Lua 15
    this.characters = this._BuildCharactersList(additionalCharacters ?? []);
    // Lua 17
    this.grid_columns = 5;
    // Lua 25. The details come before the grid, whose cells show them as they gain the focus.
    this.selectedportrait = custom_character_details_widget(default_character);
    // Lua 18
    this.character_grid = this._BuildCharacterGrid(
      this.characters,
      character_widget_ctor,
      character_widget_size,
      scrollbar_offset,
    );
    const grid = this.AddChild(new Widget('character_grid', this.character_grid.element));
    // Layout is relative to oval portrait since it usually anchors the grid to the right side of the screen. Portrait
    // is where next grid object would go plus a bit more because portrait is larger than grid items.
    // Lua 22
    const [w, h] = this.character_grid.GetScrollRegionSize();
    // Lua 23
    grid.SetPosition(w * -0.8, h * -0.2);
    grid.element.style.height = `${h}px`;
    this.AddChild(this.selectedportrait);
    // Not ported (Lua 27): focus_forward: the grid's buttons take the keyboard focus themselves.
  }

  /**
   * Lua 30-50. Not ported (Lua 32-34): the compendium's list, and (Lua 41) restricted characters, which the account
   * owns offline.
   */
  _BuildCharactersList(additionalCharacters: readonly string[]): string[] {
    // Lua 35
    const active_characters = GetSelectableCharacterList();
    // Lua 38
    const online = TheInventory.HasSupportForOfflineSkins();
    // Lua 39
    const characters: string[] = [];
    // Lua 40
    for (const hero of active_characters) {
      // Lua 41
      if (online) {
        // Lua 42
        characters.push(hero);
      }
    }
    // Lua 46
    for (const hero of additionalCharacters) {
      // Lua 47
      characters.push(hero);
    }
    // Lua 49
    return characters;
  }

  /** Lua 52-101 */
  _BuildCharacterGrid(
    characters: readonly string[],
    character_widget_ctor: CharacterWidgetCtor,
    character_widget_size: number,
    scrollbar_offset: number,
  ): ScrollingGrid<string, HTMLDivElement> {
    // Lua 53
    const ScrollWidgetsCtor = (): HTMLDivElement => {
      // Lua 54
      const w = new CharacterCell('CharacterSelect-cell', document.createElement('div'));
      w.element.className = 'character-cell';
      // Lua 55
      const OnPortraitFocused = (is_enabled: boolean): void => {
        // Lua 56
        if (is_enabled && w.face.herocharacter) {
          // Lua 57
          this.selectedportrait.SetPortrait(w.face.herocharacter);
          // Lua 58
          if (this.OnPortraitHighlighted !== undefined) {
            // Lua 59
            this.OnPortraitHighlighted(w.face.herocharacter);
          }
          // Lua 61
          this.character_grid.OnWidgetFocus(w.element);
        }
      };
      // Lua 64
      const OnPortraitClicked = (): void => {
        // Lua 65
        if (w.face.herocharacter) {
          // Lua 66
          this.OnPortraitSelected(w.face.herocharacter);
        }
      };
      // Using a valid character to silence load errors.
      // Lua 70
      w.face = w.AddChild(character_widget_ctor('wilson', OnPortraitFocused, OnPortraitClicked));
      // The arrow keys move the focus through the grid, as the front end's focus moves do.
      w.face.element.addEventListener('keydown', event => {
        const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
        const dy = Number(event.key === 'ArrowUp') - Number(event.key === 'ArrowDown');
        if ((dx || dy) && this.character_grid.MoveFocus(w.face.element, dx, dy)) {
          event.preventDefault();
        }
      });
      this.cells.set(w.element, w);
      // Lua 72
      return w.element;
    };
    // Lua 74
    const ScrollWidgetApply = (element: HTMLDivElement, data: string | undefined, index: number): void => {
      const widget = this.cells.get(element)!;
      // The grid creates its cells hidden; Lua's are always shown, and the face shows the data.
      widget.Show();
      // Lua 75
      if (data) {
        // Lua 76
        if (widget.data !== data) {
          // Lua 77
          widget.data = data;
          // Lua 78
          widget.face.SetCharacter(data);
          // Lua 79
          widget.face.Show();
        }
        widget.face.element.setAttribute('aria-posinset', String(index + 1));
      } else {
        // Lua 82
        widget.data = undefined;
        // Lua 83
        widget.face.Hide();
      }
    };
    // Lua 87-98
    const grid = new ScrollingGrid<string, HTMLDivElement>({
      widget_width: character_widget_size * 0.85,
      widget_height: character_widget_size,
      num_visible_rows: 4,
      num_columns: this.grid_columns,
      item_ctor_fn: ScrollWidgetsCtor,
      apply_fn: ScrollWidgetApply,
      scrollbar_offset,
      peek_percent: 0,
      scrollbar_height_offset: 0,
    });
    grid.viewport.setAttribute('aria-label', '角色列表');
    grid.viewport.setAttribute('role', 'group');
    grid.SetItemsData(characters);
    // Lua 100
    return grid;
  }

  /** Lua 107-109 */
  GetCharacter(): string | undefined {
    // Lua 108
    return this.selectedportrait.currentcharacter;
  }

  /** Lua 111-128 */
  RefocusCharacter(last_character: string): void {
    // Lua 112
    if (last_character === this.selectedportrait.currentcharacter) {
      // Lua 113
      return;
    }
    // Lua 116-121: the visible slot that holds the character.
    this.character_grid.ForceItemFocus(this.characters.indexOf(last_character));
    const hero_slot = [...this.cells.values()].find(cell => cell.data === last_character);
    // Lua 124
    if (hero_slot) {
      // Lua 125
      hero_slot.face.SetFocus();
    }
  }

  dispose(): void {
    this.character_grid.dispose();
  }
}
