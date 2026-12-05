import { loadInitialSave } from './loadSave';

export * from './loadSave';

export const initialSave = await loadInitialSave(
  window.location.search,
  import.meta.env.BASE_URL,
  window.sessionStorage,
);
