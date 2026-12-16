# Lua profile recording

`pnpm extract:lua` records Lua scenarios defined here. `record.mjs` runs the Wasmoon recorder and its replay runtime. `generate.mjs` writes or verifies the snapshots and generated prefab schemas. Snapshots are shared with the [Lua extractor](../lua-extractor/README.md) under `tools/lua-extractor/snapshots`.

## Add a profile

Add `<prefab>-config.mjs` in `tools/profile`. Its default export is `{ prefab, profile, config, signatures }`, plus `catalog(config)` and optionally `catalogSection` when the generated config also writes rows to `definitions.json`. `profiles.mjs` finds the file by that export, so there is no list to register it in. The schema constant is `<PREFAB>_CONFIG`. A config holds only the prefab-specific parts:

- `profile`: the Lua file, extra `requires` and `stubs`, and the scenarios that make the prefab's random, save and callback branches run.
- `config(snapshot)`: the fields the TS port reads, and checks that fail when the recording breaks an assumption the port relies on.
- `signatures(snapshot)`: the TS types for callbacks and local functions.

Shared readers live in `config-helpers.mjs`:

- recording queries: `ops`, `one`, `args`, `written` and `tags`. These read the recorded entity's calls unless `{ entity, kind }` says otherwise; entity `0` is a global call.
- art: `animAssets`, `archiveName`, `facings`, `bankClips`, `snapshotClips` and `clipSeconds`.
- Lua presets: `hammerWorkable` and `propagator(recordings, 'small' | 'medium')`.
- signature pieces: `prefabContract`, `persistRegistrations` and `workableRegistrations`.

`profile.brainConstants` lists numeric `local` constants to read from the brain into `declarations.brainConstants`:
an array of names for a prefab with one brain module, or `{ file: names }` for several brains or a shared helper
(`bee.lua`'s `beebrain`, `killerbeebrain` and `beecommon`). `profile.prefabConstants` reads the prefab file's.

A scenario can supply `animationFrames` keyed by clip for `AnimState:GetCurrentAnimationNumFrames()`. Read the counts
from the mirrored bank with `bankClips`; the recorder returns the count for the current clip.

`sortDependencies: true` records the prefab's `prefabs` list sorted. Use it when the Lua fills that list with `pairs()`,
whose order differs between runs (`plant_normal.lua` adds every `VEGGIES` key), so `--check` stays stable.

Held equipment items share `held-item.mjs`, which covers ground and floating art, the equip swap and `launchHaunt`. Move a reader into the shared modules when a second config needs it.

## Verify recording changes

From the repository root, set `DST_LUA_ROOT` to the original scripts directory and run both checks. The recorder and replay runtime are shared by every profile, so the full verification can catch changes to other snapshots.

```sh
node --test tools/profile/*.test.mjs
pnpm extract:lua --check
```
