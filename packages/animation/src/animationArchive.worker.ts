import { prefetchAnimationArchives, readAnimationArchivePart } from './animationArchive';
import type {
  AnimationArchiveWorkerPrefetch,
  AnimationArchiveWorkerRequest,
  AnimationArchiveWorkerResponse,
} from './animationArchiveWorkerProtocol';
import { transferBuffers } from './transferBuffers';

// The worker scope's postMessage, typed by the protocol; `{ transfer }` also suits the DOM lib's Window signature.
const postMessage = (message: AnimationArchiveWorkerResponse, transfer: Transferable[]): void =>
  globalThis.postMessage(message, { transfer });

globalThis.addEventListener(
  'message',
  async ({ data }: MessageEvent<AnimationArchiveWorkerRequest | AnimationArchiveWorkerPrefetch>) => {
    if (data.prefetch) {
      void prefetchAnimationArchives(data.prefetch, data.assetBaseUrl);
      return;
    }
    const { id, file, assetBaseUrl, kind, compressedAtlases } = data;
    try {
      const result = await readAnimationArchivePart(file, assetBaseUrl, kind, compressedAtlases);
      // Ownership of RGBA, block and alpha buffers moves to the main-thread cache without a copy.
      const buffers =
        result && 'atlases' in result
          ? transferBuffers(result.atlases.flatMap(({ pixels, blocks, alpha }) => [pixels, blocks, alpha?.bits]))
          : [];
      postMessage({ id, result }, buffers);
    } catch (error) {
      postMessage({ id, error: error instanceof Error ? error.message : String(error) }, []);
    }
  },
);
