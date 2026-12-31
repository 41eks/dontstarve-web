# Repository tests

Place Vitest tests for a package's behavior in `packages/<package>/tests`. Use `tests/integration` for application wiring, debug commands, save/load and workflows that have no single package owner. Put fixtures used across packages in `tests/fixtures` and keep package-specific fixtures beside their tests.

Run Vitest from the repository root:

```sh
pnpm test
pnpm test packages/prefab/tests
pnpm test tests/integration
pnpm typecheck:tests
```

On a development machine, run only the files that a change affects. The [Tests workflow](../.github/workflows/test.yml) runs the full checks on GitHub runners for every pushed branch, or on demand with `workflow_dispatch`:

- Vitest, in six jobs: `packages/prefab/tests` in three shards, `tests/integration` in two, and all other packages.
- `tsc`, `typecheck:tests`, `lint`, `format:check`, `check:conventions` and `check:scene-prefabs`.
- The `node --test` suites under `tools/`, in three shards, one job for the slowest files and, for `tools/profile/replay.test.mjs`, two jobs that share its tests by name, with the DST Lua scripts from the private GHCR package. The first shard also runs `pnpm save:schema --check`: after a change of what a component or prefab saves, regenerate with `pnpm save:schema`.
- `tests/test_dst_region.py` and `tests/test_dst_tools.py`, the Python tests of the save import and the save diff. Locally: `uv run --with pydantic==2.14.4 --with typing-extensions python -m unittest tests.test_dst_region tests.test_dst_tools`.
- `tests/browser/default-save-load.spec.ts`, with one job for Master and one for Caves, on software WebGL.

A new push to a branch cancels its earlier run. The repository is public, so pushing a branch publishes all its commits and the logs of its runs. The other Playwright tests and the performance measurements are not in this workflow, because standard runners have no GPU.

Vitest keeps transformed modules in `node_modules/.vitest-cache` (`fsModuleCache`), keyed by each file's contents. The first run of a fresh checkout or worktree fills it; later runs skip most of the transform. `pnpm exec vitest --clearCache` empties it.

Playwright's game suite and its Vite fixtures live in `tests/browser`. For new coverage, use Playwright for startup, loading and performance. Drive input, game actions, UI events, debug commands and save/load directly in Vitest. The production asset-cache suite lives in `tests/asset-cache` and runs against a fresh build.

```sh
pnpm exec playwright install chromium
PLAYWRIGHT_PORT=4199 pnpm test:browser default-save-load
pnpm test:asset-cache
```

When running browser tests in a worktree, choose a free port for `PLAYWRIGHT_PORT`. The test runner starts and owns its Vite server on that port.

Sample normal behavior, meaningful boundaries or cancellations, and state or resource preservation. Use a small number of tests for distinct asset and rendering paths. The asset import scripts' `--check` modes verify full catalogs, mirrored paths and bytes.
