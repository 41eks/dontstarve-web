import { loadInitialSave } from './loadSave';

import { readReroll } from './reroll';

export * from './loadSave';

const pending = window.history.state?.reroll === true ? readReroll(window.sessionStorage) : undefined;
export const isReroll = pending !== undefined;
export const initialSave =
  pending ?? (await loadInitialSave(window.location.search, import.meta.env.BASE_URL, window.sessionStorage));
