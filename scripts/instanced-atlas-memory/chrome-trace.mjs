import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

/** Five seconds of Chrome trace with JS samples, written gzipped to `path`. */
export async function recordChromeTrace(browser, page, path) {
  const session = await browser.newBrowserCDPSession();
  try {
    await session.send('Tracing.start', {
      transferMode: 'ReturnAsStream',
      streamFormat: 'json',
      streamCompression: 'gzip',
      traceConfig: {
        recordMode: 'recordUntilFull',
        includedCategories: [
          'toplevel',
          'devtools.timeline',
          'blink.user_timing',
          'disabled-by-default-devtools.timeline',
          'disabled-by-default-devtools.timeline.frame',
          'disabled-by-default-v8.cpu_profiler',
          'v8',
          'cc',
          'viz',
          'gpu',
        ],
      },
    });
    // Starting the V8 sampler can stall the renderer on a loaded world.
    await page.waitForFunction(
      async () => {
        await new Promise(requestAnimationFrame);
        return true;
      },
      undefined,
      { timeout: 15_000 },
    );
    await page.evaluate(() => performance.mark('instanced-atlas-profile-start'));
    await delay(5000);
    await page.evaluate(() => {
      performance.mark('instanced-atlas-profile-end');
      performance.measure(
        'Instanced atlas frame profile',
        'instanced-atlas-profile-start',
        'instanced-atlas-profile-end',
      );
    });
    const [[{ stream, dataLossOccurred }]] = await Promise.all([
      once(session, 'Tracing.tracingComplete', { signal: AbortSignal.timeout(30_000) }),
      session.send('Tracing.end'),
    ]);
    if (!stream) {
      throw new Error('Chrome returned no trace stream');
    }
    try {
      if (dataLossOccurred) {
        throw new Error('Chrome lost events during tracing');
      }
      const chunks = [];
      for (;;) {
        const { data, base64Encoded, eof } = await session.send('IO.read', { handle: stream, size: 1024 ** 2 });
        chunks.push(Buffer.from(data, base64Encoded ? 'base64' : 'utf8'));
        if (eof) {
          break;
        }
      }
      writeFileSync(path, Buffer.concat(chunks));
    } finally {
      await session.send('IO.close', { handle: stream });
    }
  } finally {
    await session.detach();
  }
}
