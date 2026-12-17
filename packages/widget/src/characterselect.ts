import { Image } from './image';
import { ImageButton } from './imagebutton';
import { ScrollingGrid } from './scrollinggrid';
import { Widget } from './widget';

export interface CharacterInfo<T extends string> {
  id: T;
  name: string;
  title: string;
  description: string;
  survivability: string;
  startingItems?: readonly { icon: string; atlas: string }[];
  stats?: { health: number; hunger: number; sanity: number };
}

type Choice<T extends string> = CharacterInfo<T | 'random'>;

// widgets/redux/characterbutton.lua 11-38
class CharacterButton extends ImageButton {
  private readonly head: Image;
  constructor(character: string, cbPortraitFocused: () => void, cbPortraitClicked: () => void, signal: AbortSignal) {
    super('images/global_redux.xml', 'char_selection.tex', 'char_selection_hover.tex');
    this.element.classList.add('character-button');
    this.element.addEventListener('focus', cbPortraitFocused, { signal });
    this.element.addEventListener('pointerenter', cbPortraitFocused, { signal });
    this.element.addEventListener('click', cbPortraitClicked, { signal });
    // Not ported (Lua 40-67): animated UI heads. self.head_animstate:PlayAnimation("idle_loop_ui", true)
    this.head = this.AddChild(
      new Image('images/crafting_menu_avatars.xml', 'avatar_' + character + '.tex', 'character-head'),
    );
  }

  SetCharacter(hero: Choice<string>): void {
    this.element.setAttribute('aria-label', hero.name);
    if (hero.id === 'random') {
      this.head.SetTexture('images/button_icons.xml', 'random.tex');
    } else {
      this.head.SetTexture('images/crafting_menu_avatars.xml', 'avatar_' + hero.id + '.tex');
    }
  }
}

function label(parent: Widget, x: number, y: number, css: string) {
  const text = parent.AddChild(new Widget('Text', document.createElement('div')));
  text.SetPosition(x, y);
  text.element.className = css;
  return text.element;
}

// widgets/redux/templates.lua 2101-2156, left-aligned character details.
function MakeStartingInventoryWidget() {
  const root = new Widget('starting_inv_root', document.createElement('div'));
  const title = label(root, 0, 0, 'character-subtitle');
  title.style.translate = '0 0';
  title.textContent = '带着这个进入永恒领域：';
  const items = root.AddChild(new Widget('items_root', document.createElement('div')));
  return {
    root,
    ChangeCharacter(character: Choice<string>) {
      items.element.replaceChildren();
      const list = character.startingItems;
      if (list?.length) {
        const scale = 0.85,
          spacing = 5,
          slot_width = 68 * scale;
        let x = slot_width / 2;
        for (const item of list) {
          const slot = items.AddChild(new Image('images/hud.xml', 'inv_slot.tex', 'character-slot'));
          slot.SetScale(scale);
          const icon = slot.AddChild(new Image(item.atlas, item.icon, 'character-slot-icon'));
          icon.SetPosition(0, 0);
          icon.SetScale(0.9);
          slot.SetPosition(x, -(33 + spacing + slot_width / 2));
          x += slot_width + spacing;
        }
      } else {
        const empty = label(items, 0, -35, 'character-copy');
        empty.style.translate = '0 0';
        empty.textContent = '两手空空';
      }
    },
  };
}

// lobbyscreen.lua 179-255 BuildCharacterDetailsWidget
function BuildCharacterDetailsWidget<T extends string>(char: Choice<T>) {
  const root = new Widget('char_root', document.createElement('div'));
  root.SetPosition(85, -100);
  const portrait = root.AddChild(
    new Image('bigportraits/' + char.id + '_none.xml', char.id + '_none_oval.tex', 'character-portrait'),
  );
  portrait.SetPosition(-100, 80);
  portrait.SetScale(0.4);
  const charactername = root.AddChild(
    new Image('images/names_gold_cn_' + char.id + '.xml', char.id + '.tex', 'character-name'),
  );
  charactername.SetScale(0.38);
  charactername.SetPosition(0, 260);
  const badges = (['health', 'hunger', 'sanity'] as const).map((stat, i) => {
    const badge = label(root, 30 + i * 70, 110, 'character-stat ' + stat);
    badge.style.scale = '0.9';
    return { badge, stat, name: ['生命', '饥饿', '理智'][i] };
  });
  label(root, 100, 25, 'character-subtitle').textContent = '生存几率';
  const survival = label(root, 100, 0, 'character-copy');
  const title = label(root, -175, -80, 'character-subtitle character-perks');
  const perks = label(root, -175, -100, 'character-copy character-perks');
  perks.style.translate = '0 0';
  title.style.translate = '0 -50%';
  const inv = MakeStartingInventoryWidget();
  root.AddChild(inv.root);
  return {
    root,
    SetPortrait(character: Choice<T>) {
      charactername.SetTexture('images/names_gold_cn_' + character.id + '.xml', character.id + '.tex');
      portrait.SetTexture('bigportraits/' + character.id + '_none.xml', character.id + '_none_oval.tex');
      for (const { badge, stat, name } of badges) {
        badge.textContent = name + '\n' + (character.stats?.[stat] ?? '?');
      }
      survival.textContent = character.survivability;
      title.textContent = character.title;
      perks.textContent = character.description;
      inv.ChangeCharacter(character);
      inv.root.SetPosition(-175, -115 - 27 * character.description.split('\n').length);
    },
  };
}

// widgets/redux/characterselect.lua 8-28
export class CharacterSelect<T extends string> extends Widget {
  private readonly listeners = new AbortController();
  private readonly characters: readonly Choice<T>[];
  private readonly character_grid: ScrollingGrid<Choice<T>, HTMLDivElement>;
  private readonly selectedportrait;
  private currentcharacter: Choice<T>;

  constructor(characters: readonly CharacterInfo<T>[], OnPortraitSelected: () => void) {
    super('CharacterSelect', document.createElement('div'));
    this.characters = this._BuildCharactersList(characters);
    this.currentcharacter = this.characters[0];
    this.character_grid = this._BuildCharacterGrid(this.characters, 108, 12, OnPortraitSelected);
    const [w, h] = this.character_grid.GetScrollRegionSize();
    const grid = this.AddChild(new Widget('character_grid', this.character_grid.element));
    grid.SetPosition(w * -0.8, h * -0.2);
    grid.element.style.height = h + 'px';
    this.selectedportrait = BuildCharacterDetailsWidget<T>(this.currentcharacter);
    this.AddChild(this.selectedportrait.root);
    this.selectedportrait.SetPortrait(this.currentcharacter);
  }
  // Lua 30-50. The local roster only contains playable characters.
  private _BuildCharactersList(characters: readonly CharacterInfo<T>[]): Choice<T>[] {
    return [
      ...characters,
      { id: 'random', name: '随机', title: '', description: '帽子下面有可能是任何人', survivability: '未知' },
    ];
  }
  // Lua 52-101
  private _BuildCharacterGrid(
    characters: readonly Choice<T>[],
    character_widget_size: number,
    scrollbar_offset: number,
    OnPortraitSelected: () => void,
  ) {
    const cells = new Map<HTMLDivElement, { face: CharacterButton; data?: Choice<T> }>();
    const grid = new ScrollingGrid<Choice<T>, HTMLDivElement>({
      widget_width: character_widget_size * 0.85,
      widget_height: character_widget_size,
      num_visible_rows: 4,
      num_columns: 5,
      scrollbar_offset,
      peek_percent: 0,
      scrollbar_height_offset: 0,
      item_ctor_fn: () => {
        const cell = document.createElement('div');
        cell.className = 'character-cell';
        const focus = () => {
          this.focusPortrait(cells.get(cell)?.data);
          grid.OnWidgetFocus(cell);
        };
        const face = new CharacterButton(
          'wilson',
          focus,
          () => {
            const data = cells.get(cell)?.data;
            if (data) {
              this.focusPortrait(data);
              OnPortraitSelected();
            }
          },
          this.listeners.signal,
        );
        cells.set(cell, { face });
        cell.append(face.element);
        face.element.addEventListener(
          'keydown',
          event => {
            const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
            const dy = Number(event.key === 'ArrowUp') - Number(event.key === 'ArrowDown');
            if ((dx || dy) && grid.MoveFocus(face.element, dx, dy)) {
              event.preventDefault();
            }
          },
          { signal: this.listeners.signal },
        );
        return cell;
      },
      apply_fn: (cell, data, index) => {
        const widget = cells.get(cell)!;
        cell.hidden = !data;
        if (data && data !== widget.data) {
          widget.face.SetCharacter(data);
          widget.face.element.setAttribute('aria-posinset', String(index + 1));
        }
        widget.data = data;
      },
    });
    grid.viewport.setAttribute('aria-label', '角色列表');
    grid.viewport.setAttribute('role', 'group');
    grid.SetItemsData(characters);
    return grid;
  }
  private focusPortrait(character?: Choice<T>) {
    if (character) {
      this.currentcharacter = character;
      this.selectedportrait.SetPortrait(character);
    }
  }
  // Lua 107-128
  GetCharacter() {
    return this.currentcharacter;
  }
  RefocusCharacter(last_character: T | 'random') {
    const index = Math.max(
      0,
      this.characters.findIndex(c => c.id === last_character),
    );
    this.focusPortrait(this.characters[index]);
    this.character_grid.ForceItemFocus(index);
  }
  dispose() {
    this.listeners.abort();
    this.character_grid.dispose();
  }
}
