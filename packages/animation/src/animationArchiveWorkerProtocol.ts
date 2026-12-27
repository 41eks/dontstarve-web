import type { AnimationArchiveParts } from './animationArchive';

export interface AnimationArchiveWorkerRequest {
  prefetch?: undefined;
  id: number;
  file: string;
  assetBaseUrl: string;
  kind: keyof AnimationArchiveParts;
  /** Builds keep BC atlas pages as blocks instead of decoding them to RGBA. */
  compressedAtlases: boolean;
}

export type AnimationArchiveWorkerResponse =
  | { id: number; result: AnimationArchiveParts[keyof AnimationArchiveParts] }
  | { id: number; error: string };

/** Downloads archives for later reads and keeps their bytes in the worker; nothing is answered. */
export interface AnimationArchiveWorkerPrefetch {
  prefetch: readonly string[];
  assetBaseUrl: string;
}
