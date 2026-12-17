import { CharacterSelect, type CharacterInfo } from './characterselect';
import { Widget } from './widget';

// screens/redux/lobbyscreen.lua 162-306 and 309-414. The local session owns only default outfits.
export class LobbyScreen<T extends string> extends Widget {
  private readonly listeners = new AbortController();
  private readonly title = document.createElement('h1');
  private readonly panel = this.AddChild(new Widget('CharacterSelectPanel', document.createElement('div')));
  readonly character_scroll_list: CharacterSelect<T>;
  private readonly loadout = document.createElement('div');
  private readonly back_button = document.createElement('button');
  private readonly next_button = document.createElement('button');
  private readonly error = document.createElement('div');
  private starting = false;
  private readonly characters: readonly CharacterInfo<T>[];
  private readonly StartGame: (character: T) => void;
  constructor(characters: readonly CharacterInfo<T>[], StartGame: (character: T) => void) {
    super('LobbyScreen', document.createElement('div'));
    this.characters = characters;
    this.StartGame = StartGame;
    this.element.className = 'character-lobby';
    this.panel.SetPosition(0, 100);
    this.character_scroll_list = this.panel.AddChild(new CharacterSelect(characters, () => this.ToNextPanel(1)));
    this.character_scroll_list.SetPosition(170, 0);
    this.loadout.className = 'character-loadout';
    this.back_button.textContent = '返回';
    this.back_button.className = 'character-back';
    this.next_button.className = 'character-next';
    this.error.setAttribute('role', 'alert');
    this.element.append(this.title, this.loadout, this.error, this.back_button, this.next_button);
    const { signal } = this.listeners;
    this.back_button.addEventListener('click', () => this.ToNextPanel(-1), { signal });
    this.next_button.addEventListener('click', () => this.ToNextPanel(1), { signal });
    this.showSelection();
  }
  private showSelection() {
    this.title.textContent = '选择冒险家';
    this.back_button.hidden = this.loadout.hidden = true;
    this.next_button.textContent = '下一步';
    this.character_scroll_list.element.classList.remove('choosing-outfit');
  }
  ToNextPanel(direction: 1 | -1): void {
    if (this.starting) {
      return;
    }
    const selected = this.character_scroll_list.GetCharacter();
    if (direction === -1) {
      if (!this.loadout.hidden) {
        this.error.textContent = '';
        this.showSelection();
        this.character_scroll_list.RefocusCharacter(selected.id);
      }
      return;
    }
    if (this.loadout.hidden) {
      // Lua 296-317
      this.title.textContent = '衣柜';
      this.loadout.hidden = this.back_button.hidden = false;
      this.character_scroll_list.element.classList.add('choosing-outfit');
      this.loadout.textContent = selected.name + ' · 默认外观';
      this.next_button.textContent = '出发！';
      this.next_button.focus();
      return;
    }
    // Lua 361-402. Resolve random only when the player confirms.
    const character =
      selected.id === 'random' ? this.characters[Math.floor(Math.random() * this.characters.length)].id : selected.id;
    this.starting = true;
    this.next_button.disabled = this.back_button.disabled = true;
    try {
      this.StartGame(character);
    } catch (error) {
      this.starting = false;
      this.next_button.disabled = this.back_button.disabled = false;
      this.error.textContent = '换角失败，请重试。' + String(error);
    }
  }
  dispose() {
    this.listeners.abort();
    this.character_scroll_list.dispose();
    this.element.remove();
  }
}
