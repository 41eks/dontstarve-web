import { createScrollbar } from './scrollbar';

interface GridOptions<T, W extends HTMLElement> {
  readonly widget_width: number;
  readonly widget_height: number;
  readonly num_visible_rows: number;
  readonly num_columns: number;
  readonly peek_percent: number;
  readonly scrollbar_offset: number;
  readonly scrollbar_height_offset: number;
  readonly item_ctor_fn: (index: number) => W;
  readonly apply_fn: (widget: W, data: T | undefined, index: number) => void;
}

/** templates.lua 1961-2015: dimensions and the reusable row pool, in DST UI units. */
export function scrollingGridLayout(
  options: Pick<
    GridOptions<unknown, HTMLElement>,
    'widget_width' | 'widget_height' | 'num_visible_rows' | 'num_columns' | 'peek_percent'
  >,
) {
  const peek_height = options.widget_height * options.peek_percent;
  const NUM_ROWS = options.num_visible_rows + 2;
  return {
    width: options.widget_width * options.num_columns,
    height: options.widget_height * options.num_visible_rows + peek_height,
    items_per_view: NUM_ROWS * options.num_columns,
  };
}

/** widgets/truescrolllist.lua: the native scrolling viewport positions a fixed pool of Widget cells. */
export class ScrollingGrid<T, W extends HTMLElement> {
  readonly element = document.createElement('div');
  readonly viewport = document.createElement('div');
  private readonly list_root = document.createElement('div');
  readonly widgets_to_update: W[] = [];
  items: readonly T[] = [];
  dirty = true;
  readonly layout;
  private readonly scrollbar;
  private readonly listeners = new AbortController();
  private displayed_start_index = -1;

  private readonly opts: GridOptions<T, W>;

  constructor(opts: GridOptions<T, W>) {
    this.opts = opts;
    this.layout = scrollingGridLayout(opts);
    this.element.className = 'craft-recipes-area';
    this.element.style.setProperty('--craft-grid-width', `${this.layout.width}px`);
    this.element.style.setProperty(
      '--craft-scrollbar-height',
      `${this.layout.height + opts.scrollbar_height_offset}px`,
    );
    this.element.style.setProperty('--craft-scrollbar-offset', `${opts.scrollbar_offset}px`);
    this.viewport.className = 'craft-recipes';
    this.viewport.id = 'craft-recipes';
    this.viewport.setAttribute('role', 'listbox');
    this.viewport.setAttribute('aria-label', '配方列表');
    this.viewport.tabIndex = -1;
    this.list_root.className = 'widget-scroll-content';
    this.viewport.append(this.list_root);
    this.element.append(this.viewport);
    const bar = document.createElement('div');
    bar.className = 'craft-recipe-scrollbar';
    bar.innerHTML = `<button class="craft-scroll-arrow craft-scroll-up" type="button" aria-label="向上滚动配方"></button><div class="craft-scroll-track" role="scrollbar" tabindex="0" aria-label="滚动配方列表" aria-controls="craft-recipes" aria-orientation="vertical" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0"><div class="craft-scroll-thumb"></div></div><button class="craft-scroll-arrow craft-scroll-down" type="button" aria-label="向下滚动配方"></button>`;
    this.element.append(bar);
    // Lua templates.lua 1974-1986: instantiate num_visible_rows + 2 rows, once.
    for (let index = 0; index < this.layout.items_per_view; index++) {
      const widget = opts.item_ctor_fn(index + 1);
      this.widgets_to_update.push(widget);
      widget.style.position = 'absolute';
      widget.style.width = `${opts.widget_width}px`;
      widget.style.height = `${opts.widget_height}px`;
      widget.hidden = true;
      this.list_root.append(widget);
    }
    this.scrollbar = createScrollbar(this.element, opts.widget_height, opts.num_visible_rows);
    this.viewport.addEventListener('scroll', () => this.RefreshView(false), { signal: this.listeners.signal });
  }

  /** Lua 275-288: total_rows, end_pos, then RefreshView. */
  SetItemsData(items: readonly T[]): void {
    this.items = items;
    const total_rows = Math.max(1, Math.ceil(items.length / this.opts.num_columns));
    const end_pos = Math.max(1, total_rows - this.opts.num_visible_rows + 0.75);
    this.list_root.style.height = `${this.layout.height + (end_pos - 1) * this.opts.widget_height}px`;
    this.displayed_start_index = -1;
    this.RefreshView();
  }

  ResetScroll(): void {
    this.viewport.scrollTop = 0;
    this.displayed_start_index = -1;
  }

  /** Lua 438-472. The browser performs the row_offset clipping through overflow. */
  RefreshView(force = true): void {
    const start_index = Math.floor(this.viewport.scrollTop / this.opts.widget_height) * this.opts.num_columns;
    if (force || this.displayed_start_index !== start_index) {
      const focused = this.viewport.querySelector<HTMLButtonElement>('button:focus');
      const focusedIndex = Number(focused?.getAttribute('aria-posinset')) - 1;
      this.displayed_start_index = start_index;
      this.widgets_to_update.forEach((widget, i) => {
        const index = start_index + i;
        const data = this.items[index];
        widget.style.left = `${(index % this.opts.num_columns) * this.opts.widget_width}px`;
        widget.style.top = `${Math.floor(index / this.opts.num_columns) * this.opts.widget_height}px`;
        widget.querySelector('button')?.setAttribute('id', `crafting-recipe-${index}`);
        this.opts.apply_fn(widget, data, index);
      });
      if (focused) {
        const next = this.widgets_to_update[focusedIndex - start_index]?.querySelector('button');
        if (next && this.items[focusedIndex] !== undefined) {
          next.focus({ preventScroll: true });
        } else {
          focused.blur();
          this.viewport.removeAttribute('aria-activedescendant');
        }
      }
    }
    this.scrollbar.refresh();
  }

  FindDataIndex(data: T | undefined): number {
    return data === undefined ? -1 : this.items.indexOf(data);
  }

  ScrollToDataIndex(index: number): void {
    if (index < 0 || index >= this.items.length) {
      return;
    }
    const row = Math.floor(index / this.opts.num_columns);
    // Lua 362-368: target_row is clamped by the native scroll region.
    this.viewport.scrollTop = Math.max(0, row - this.opts.num_visible_rows + 1) * this.opts.widget_height;
    this.RefreshView();
  }

  ForceItemFocus(index: number): void {
    if (index < 0 || index >= this.items.length) {
      return;
    }
    const top = Math.floor(index / this.opts.num_columns) * this.opts.widget_height;
    if (top < this.viewport.scrollTop) {
      this.viewport.scrollTop = top;
      this.RefreshView();
    } else if (top + this.opts.widget_height > this.viewport.scrollTop + this.layout.height) {
      this.ScrollToDataIndex(index);
    }
    this.widgets_to_update[index - this.displayed_start_index]?.querySelector('button')?.focus({ preventScroll: true });
  }

  MoveFocus(active: HTMLElement, x: number, y: number): boolean {
    const index = Number(active.getAttribute('aria-posinset')) - 1;
    const column = index % this.opts.num_columns;
    const next = index + x - y * this.opts.num_columns;
    if (column + x < 0 || column + x >= this.opts.num_columns || next < 0 || next >= this.items.length) {
      return false;
    }
    this.ForceItemFocus(next);
    return true;
  }

  OnWidgetFocus(widget: W): void {
    const index = this.displayed_start_index + this.widgets_to_update.indexOf(widget);
    if (index >= 0) {
      this.viewport.setAttribute('aria-activedescendant', `crafting-recipe-${index}`);
    }
  }

  GetScrollRegionSize(): readonly [number, number] {
    return [this.layout.width, this.layout.height];
  }

  dispose(): void {
    this.listeners.abort();
    this.scrollbar.dispose();
  }
}
