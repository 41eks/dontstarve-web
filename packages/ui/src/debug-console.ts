import { createAtlasImage } from '@dontstarve-web/animation/atlasImage';
import { AssetElement } from './assets';
import styles from './styles/debug-console.css?inline';

const CONSOLE_ATLAS = 'images/textboxes.xml';
const CONSOLE_BACKGROUND = 'textbox_long.tex';
const MAX_HISTORY = 50;
const MAX_STDOUT_LINES = 1000;
/** How long new stdout stays on screen while the console is closed. */
const STDOUT_LINGER_MS = 8000;

export interface DebugCommandDetail {
  command: string;
}

export class DstDebugConsoleElement extends AssetElement {
  private readonly history: string[] = [];
  private readonly stdout: string[] = [];
  private stdoutLinger?: ReturnType<typeof setTimeout>;
  private stdoutFrame = 0;
  private historyIndex = 0;
  private initialized = false;
  private opened = false;

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
  }

  get isOpen(): boolean {
    return this.opened;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener('keydown', this.handleGlobalKeyDown, { capture: true });
  }

  disconnectedCallback(): void {
    window.removeEventListener('keydown', this.handleGlobalKeyDown, { capture: true });
    clearTimeout(this.stdoutLinger);
    this.stdoutLinger = undefined;
    cancelAnimationFrame(this.stdoutFrame);
    this.stdoutFrame = 0;
  }

  /** Appends to the stdout above the console, which shows while the console is open and for a while after a print. */
  print(text: string): void {
    this.stdout.push(...text.split('\n'));
    this.stdout.splice(0, Math.max(0, this.stdout.length - MAX_STDOUT_LINES));
    clearTimeout(this.stdoutLinger);
    this.stdoutLinger = setTimeout(() => {
      this.stdoutLinger = undefined;
      this.updateStdout();
    }, STDOUT_LINGER_MS);
    // A dump prints hundreds of lines at once: they are laid out together.
    this.stdoutFrame ||= requestAnimationFrame(() => {
      this.stdoutFrame = 0;
      this.updateStdout();
      const element = this.requireStdout();
      element.textContent = this.stdout.join('\n');
      element.scrollTop = element.scrollHeight;
    });
  }

  open(): void {
    if (this.opened) {
      return;
    }
    this.opened = true;
    this.historyIndex = this.history.length;
    const consoleElement = this.requireConsole();
    consoleElement.hidden = false;
    consoleElement.setAttribute('aria-hidden', 'false');
    this.updateStdout();
    const input = this.requireInput();
    input.value = '';
    requestAnimationFrame(() => input.focus());
    this.dispatchToggle();
  }

  close(): void {
    if (!this.opened) {
      return;
    }
    this.opened = false;
    const consoleElement = this.requireConsole();
    consoleElement.hidden = true;
    consoleElement.setAttribute('aria-hidden', 'true');
    this.updateStdout();
    this.requireInput().blur();
    this.dispatchToggle();
  }

  protected render(): void {
    if (this.initialized) {
      void this.renderBackground();
      return;
    }
    this.initialized = true;

    this.shadowRoot!.innerHTML = `
      <style>${styles}</style>
      <pre class="debug-console-stdout" aria-label="调试输出" hidden></pre>
      <section class="debug-console" aria-label="调试控制台" aria-hidden="true" hidden>
        <span class="debug-console__background" aria-hidden="true"></span>
        <form class="debug-console__form" autocomplete="off">
          <label class="debug-console__label" for="debug-command">调试命令</label>
          <input
            id="debug-command"
            class="debug-console__input"
            name="command"
            type="text"
            aria-label="调试命令"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
          />
        </form>
      </section>
    `;

    this.shadowRoot!.querySelector<HTMLFormElement>('.debug-console__form')!.addEventListener(
      'submit',
      this.handleSubmit,
    );
    // Scrolling the output never zooms the camera.
    this.requireStdout().addEventListener('wheel', event => event.stopPropagation(), { passive: true });
    this.requireInput().addEventListener('keydown', this.handleInputKeyDown);
    this.requireInput().addEventListener('keyup', event => event.stopPropagation());
    void this.renderBackground();
  }

  private readonly handleGlobalKeyDown = (event: KeyboardEvent): void => {
    if (event.code !== 'Backquote' || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (this.opened) {
      this.close();
    } else {
      this.open();
    }
  };

  private readonly handleInputKeyDown = (event: KeyboardEvent): void => {
    // Keys typed into the console never reach the game's window-level key listeners.
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
      return;
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
      return;
    }
    event.preventDefault();
    if (event.key === 'ArrowUp') {
      this.historyIndex = Math.max(0, this.historyIndex - 1);
    } else {
      this.historyIndex = Math.min(this.history.length, this.historyIndex + 1);
    }
    this.requireInput().value = this.history[this.historyIndex] ?? '';
  };

  private readonly handleSubmit = (event: SubmitEvent): void => {
    event.preventDefault();
    const command = this.requireInput().value.trim();
    if (!command) {
      return;
    }

    if (this.history.at(-1) !== command) {
      this.history.push(command);
      if (this.history.length > MAX_HISTORY) {
        this.history.shift();
      }
    }
    this.historyIndex = this.history.length;
    this.dispatchEvent(
      new CustomEvent<DebugCommandDetail>('game:debug-command', {
        bubbles: true,
        composed: true,
        detail: { command },
      }),
    );
    this.close();
  };

  private dispatchToggle(): void {
    this.dispatchEvent(
      new CustomEvent('game:debug-console-toggle', {
        bubbles: true,
        composed: true,
        detail: { isOpen: this.opened },
      }),
    );
  }

  private updateStdout(): void {
    const element = this.requireStdout();
    element.hidden = !this.stdout.length || !(this.opened || this.stdoutLinger !== undefined);
    // Only an open console takes the mouse from the game, to scroll and select the text.
    element.classList.toggle('debug-console-stdout--open', this.opened);
  }

  private requireStdout(): HTMLElement {
    return this.shadowRoot!.querySelector<HTMLElement>('.debug-console-stdout')!;
  }

  private requireConsole(): HTMLElement {
    return this.shadowRoot!.querySelector<HTMLElement>('.debug-console')!;
  }

  private requireInput(): HTMLInputElement {
    return this.shadowRoot!.querySelector<HTMLInputElement>('.debug-console__input')!;
  }

  private renderBackground(): void {
    this.shadowRoot!.querySelector('.debug-console__background')?.replaceWith(
      createAtlasImage('debug-console__background', CONSOLE_ATLAS, CONSOLE_BACKGROUND),
    );
  }
}
