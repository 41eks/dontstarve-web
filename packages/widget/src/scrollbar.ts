import { createAtlasImage } from '@dontstarve-web/animation/atlasImage';

/** Keep the recipe viewport and its separate, atlas-backed scrollbar in sync. */
export function createScrollbar(
  root: HTMLElement,
  rowHeight: number,
  visibleRows: number,
): { refresh(): void; dispose(): void } {
  const viewport = root.querySelector<HTMLElement>('.craft-recipes')!;
  const scrollbar = root.querySelector<HTMLElement>('.craft-recipe-scrollbar')!;
  const up = scrollbar.querySelector<HTMLButtonElement>('.craft-scroll-up')!;
  const down = scrollbar.querySelector<HTMLButtonElement>('.craft-scroll-down')!;
  const track = scrollbar.querySelector<HTMLElement>('.craft-scroll-track')!;
  const thumb = scrollbar.querySelector<HTMLElement>('.craft-scroll-thumb')!;
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let frame = 0;
  let disposed = false;
  let drag: { pointerId: number; y: number; scrollTop: number } | undefined;

  for (const [button, direction] of [
    [up, 'up'],
    [down, 'down'],
  ] as const) {
    button.append(
      createAtlasImage('craft-scroll-arrow-normal', 'images/crafting_menu.xml', `scrollbar_arrow_${direction}.tex`),
      createAtlasImage(
        'craft-scroll-arrow-highlight',
        'images/crafting_menu.xml',
        `scrollbar_arrow_${direction}_hl.tex`,
      ),
    );
  }

  track.append(createAtlasImage('craft-scroll-bar-image', 'images/crafting_menu.xml', 'scrollbar_bar.tex'));
  thumb.append(createAtlasImage('craft-scroll-handle-image', 'images/crafting_menu.xml', 'scrollbar_handle.tex'));

  const refresh = () => {
    if (frame) {
      cancelAnimationFrame(frame);
    }
    frame = 0;
    if (disposed) {
      return;
    }
    const maximum = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
    // Lua 1129-1131: a 0.3-scale handle with a fixed size independent of the item count.
    const height = 17;
    const travel = track.clientHeight - height;
    thumb.style.height = `${height}px`;
    thumb.style.top = `${maximum ? (viewport.scrollTop / maximum) * travel : 0}px`;
    up.disabled = viewport.scrollTop <= 0;
    down.disabled = viewport.scrollTop >= maximum - 1;
    scrollbar.hidden = maximum <= 1;
    track.setAttribute('aria-valuemax', String(maximum));
    track.setAttribute('aria-valuenow', String(Math.round(viewport.scrollTop)));
    track.tabIndex = maximum > 1 ? 0 : -1;
  };
  const schedule = () => {
    if (!disposed && !frame) {
      frame = requestAnimationFrame(refresh);
    }
  };
  const page = rowHeight * visibleRows;
  const scrollBy = (amount: number) => {
    viewport.scrollTop += amount;
    refresh();
  };
  up.addEventListener('click', () => scrollBy(-rowHeight), options);
  down.addEventListener('click', () => scrollBy(rowHeight), options);
  viewport.addEventListener('scroll', schedule, options);
  track.addEventListener(
    'keydown',
    event => {
      const amounts: Record<string, number> = {
        ArrowUp: -rowHeight,
        ArrowDown: rowHeight,
        PageUp: -page,
        PageDown: page,
        Home: -viewport.scrollHeight,
        End: viewport.scrollHeight,
      };
      if (!(event.key in amounts)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      scrollBy(amounts[event.key]);
    },
    options,
  );
  track.addEventListener(
    'pointerdown',
    event => {
      if (event.button !== 0 || event.target !== track) {
        return;
      }
      event.preventDefault();
      const bounds = thumb.getBoundingClientRect();
      scrollBy(event.clientY < bounds.top ? -page : page);
    },
    options,
  );
  thumb.addEventListener(
    'pointerdown',
    event => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      drag = { pointerId: event.pointerId, y: event.clientY, scrollTop: viewport.scrollTop };
      thumb.setPointerCapture(event.pointerId);
    },
    options,
  );
  thumb.addEventListener(
    'pointermove',
    event => {
      if (!drag || drag.pointerId !== event.pointerId) {
        return;
      }
      const bounds = track.getBoundingClientRect();
      const travel = track.clientHeight - thumb.offsetHeight;
      if (bounds.height <= 0 || travel <= 0) {
        return;
      }
      const maximum = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
      viewport.scrollTop =
        drag.scrollTop + (((event.clientY - drag.y) * track.clientHeight) / bounds.height / travel) * maximum;
      refresh();
    },
    options,
  );
  const endDrag = () => {
    if (drag && thumb.hasPointerCapture(drag.pointerId)) {
      thumb.releasePointerCapture(drag.pointerId);
    }
    drag = undefined;
  };
  thumb.addEventListener('pointerup', endDrag, options);
  thumb.addEventListener('pointercancel', endDrag, options);
  thumb.addEventListener(
    'lostpointercapture',
    () => {
      drag = undefined;
    },
    options,
  );

  const resize = new ResizeObserver(schedule);
  resize.observe(viewport);
  resize.observe(track);
  schedule();
  return {
    refresh: schedule,
    dispose() {
      disposed = true;
      endDrag();
      listeners.abort();
      resize.disconnect();
      if (frame) {
        cancelAnimationFrame(frame);
      }
    },
  };
}
