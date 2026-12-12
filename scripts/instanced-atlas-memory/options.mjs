/** The command line of scripts/instanced-atlas-memory.mjs; its header documents each option. */
const USAGE =
  'node scripts/instanced-atlas-memory.mjs [--save Cluster_1/Master.json]... [--top 25] [--settle 15000] ' +
  '[--port 4199] [--report FILE.md] [--json] [--headed] [--hardware] [--trace-dir DIR] ' +
  '[--heap-profile-dir DIR] [--heap-settle 40000] [--signal-memory] [--creature-profile]';

export function parseArgs(argv) {
  const options = {
    saves: [],
    top: 25,
    settle: 15_000,
    port: 4199,
    report: undefined,
    json: false,
    headed: false,
    hardware: false,
    traceDir: undefined,
    heapProfileDir: undefined,
    heapSettle: 40_000,
    signalMemory: false,
    creatureProfile: false,
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    const value = () => {
      const next = argv[++index];
      if (next === undefined) {
        throw new Error(`${arg} needs a value`);
      }
      return next;
    };
    if (arg === '--save') {
      options.saves.push(value());
    } else if (arg === '--top') {
      options.top = Number(value());
    } else if (arg === '--settle') {
      options.settle = Number(value());
    } else if (arg === '--port') {
      options.port = Number(value());
    } else if (arg === '--report') {
      options.report = value();
    } else if (arg === '--json') {
      options.json = true;
    } else if (arg === '--headed') {
      options.headed = true;
    } else if (arg === '--hardware') {
      options.hardware = true;
    } else if (arg === '--trace-dir') {
      options.traceDir = value();
    } else if (arg === '--heap-profile-dir') {
      options.heapProfileDir = value();
    } else if (arg === '--heap-settle') {
      options.heapSettle = Number(value());
      if (!Number.isInteger(options.heapSettle) || options.heapSettle < 0) {
        throw new Error('--heap-settle needs a non-negative integer in milliseconds');
      }
    } else if (arg === '--signal-memory') {
      options.signalMemory = true;
    } else if (arg === '--creature-profile') {
      options.creatureProfile = true;
    } else if (arg === '--help' || arg === '-h') {
      process.stdout.write(`${USAGE}\n`);
      process.exit(0);
    } else {
      throw new Error(`Unknown option ${arg}`);
    }
  }
  if (options.signalMemory && !options.heapProfileDir) {
    throw new Error('--signal-memory requires --heap-profile-dir');
  }
  if (!options.saves.length) {
    options.saves.push(undefined);
  }
  return options;
}
