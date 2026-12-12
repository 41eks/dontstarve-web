import { once } from 'node:events';

/** Renderer allocators reported by memory-infra, in this order; the size is what each allocator holds from the OS. */
const RENDERER_ALLOCATORS = [
  ['v8/main/heap', 'V8 主线程堆'],
  ['v8/workers', 'V8 worker 堆'],
  ['partition_alloc/partitions/array_buffer', 'ArrayBuffer 分区'],
  ['partition_alloc/partitions/buffer', 'Blink buffer 分区'],
  ['partition_alloc/partitions/fast_malloc', 'Blink fast_malloc 分区'],
  ['partition_alloc/partitions/layout', 'Blink layout 分区'],
  ['cc/image_memory', '已解码图片（cc）'],
  ['canvas', '2D canvas'],
  ['malloc', 'malloc'],
  ['shared_memory', '共享内存'],
  ['gpu', 'GPU 客户端'],
  ['web_cache', 'Blink 资源缓存'],
  ['blink_gc', 'Blink GC 堆'],
];

/** After a full GC, a detailed memory-infra dump of the renderer process: its private footprint and RENDERER_ALLOCATORS. */
export async function rendererAllocators(browser, page) {
  // Garbage left by loading would hide what is retained.
  const pageSession = await page.context().newCDPSession(page);
  await pageSession.send('HeapProfiler.collectGarbage');
  await pageSession.detach();
  const session = await browser.newBrowserCDPSession();
  try {
    const events = [];
    session.on('Tracing.dataCollected', ({ value }) => events.push(...value));
    await session.send('Tracing.start', {
      transferMode: 'ReportEvents',
      traceConfig: { includedCategories: ['disabled-by-default-memory-infra'], memoryDumpConfig: { triggers: [] } },
    });
    const { success } = await session.send('Tracing.requestMemoryDump', {
      deterministic: true,
      levelOfDetail: 'detailed',
    });
    const done = once(session, 'Tracing.tracingComplete', { signal: AbortSignal.timeout(30_000) });
    await session.send('Tracing.end');
    await done;
    if (!success) {
      throw new Error('Chrome did not complete the memory dump');
    }
    const renderers = new Set(
      events
        .filter(event => event.ph === 'M' && event.name === 'process_name' && event.args?.name === 'Renderer')
        .map(event => event.pid),
    );
    const allocators = {},
      totals = {};
    for (const event of events) {
      if (event.ph === 'v' && renderers.has(event.pid)) {
        for (const [path, value] of Object.entries(event.args.dumps.allocators ?? {})) {
          allocators[path] = value;
        }
        for (const [name, value] of Object.entries(event.args.dumps.process_totals ?? {})) {
          totals[name] = value;
        }
      }
    }
    const hex = value => (typeof value === 'string' ? parseInt(value, 16) : 0);
    return {
      privateFootprint: hex(totals.private_footprint_bytes),
      allocators: RENDERER_ALLOCATORS.map(([path, name]) => ({
        path,
        name,
        bytes: hex(allocators[path]?.attrs?.size?.value),
      })),
    };
  } finally {
    await session.detach();
  }
}
