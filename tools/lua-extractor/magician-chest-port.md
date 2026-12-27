# Magician chest Lua handoff

`prefabs/magician_chest.lua:198` registers the world structure with `fn` at line 123 and the matching placement preview at line 199. The prefab has no stategraph or brain. Its animation is driven by container callbacks, work, construction and burning. The commented opening FX at lines 13–48 and 150–155 never creates a visual child. The proxy can spawn its network-only classified opener in `components/container_proxy.lua:119–123`. That entity has no art. The hammer collapse at lines 79–81 is a positioned world FX.

| Recording | Source stimulus and expectation |
| --- | --- |
| Client | `closed` once, bank/build `magician_chest`, hidden snow and pristine proxy. |
| Master | Attach the shadow master immediately. Building plays `place` then queues `closed, false`. Open plays `open` then queues `loop` with the engine default, plays open audio and starts two named tracks. Close plays `close` then queues `closed, false` and kills the named tracks. A hit closes the proxy before playing `hit` and queuing `closed, false`. Final hammer drops recipe loot, spawns wood collapse and removes the chest. |
| Load burnt | Lua runs the registered default burnt callback, plays looping `burnt`, disables the map icon and sets one hammer hit. A second OnLoad leaves the burnt state intact. The world master attaches in the post-pass. Burnt open/hit skip their normal animation, and burnt close still kills both tracks. |
| Burning save/hammer | Saving while burning writes `burnt=true`. Hammer extinguishes before dropping loot and collapsing. |
| Snow, hail | Constructor with and without snow, then workable hail, selects the corresponding `snow.zip` symbol. Master seeds validate the medium propagator preset. |

The two recorded skin IDs use the same source build, with no child symbol overrides. All nine local functions and all of their scanned branch bodies ran. The structural clip scan resolves every playback site. The bank has eight clips with all eight directional bits, while the source uses the engine's single-facing default. Both clip audit lists are empty. The world registry returns the named master via a fixture; network openers and actual inventory sharing are exercised only through TS integration. The sandbox exercises the registered work/burn callbacks and leaves actual loot and collapse spawning to the port.

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
pnpm extract:lua --prefab magician_chest
pnpm extract:lua --prefab magician_chest --unexecuted
for callback in OnOpen OnClose OnHammered OnHit OnBuilt OnSave OnLoad AttachShadowContainer fn; do
  pnpm extract:lua --prefab magician_chest --scaffold "$callback"
done
pnpm extract:lua --prefab magician_chest --check
python3 packages/prefab/scripts/import-building-skins.py --prefab magician_chest --check
```

## TypeScript port

The fixed bank, base and snow builds, physics capsule and skin catalog are declared by `magicianChestPrefabs`. The factory installs the generated callbacks using the world's scheduler, fire host and shadow container resolver. Debug spawn and placement attach in the definition's `onSpawned`, where a save record can be distinguished from new construction. Saved chests attach in the common load post-pass so a later record for the shadow master has already been restored. That master is the only owner of the twelve slots.

The constructor, save/load, build, open/close and hammer functions use the generated signatures and clip names. TS supplies `false` for omitted `PlayAnimation` loops and `true` for the open `PushAnimation("loop")`, which holds the open pose until the next interaction. The one-facing form uses the display's fixed default. There are no animation completion callbacks in the source prefab. The shared burnt callback sets the map icon disabled and uses the schema's looping burnt clip and one remaining hammer hit.

The integration tests load the signed Lua recording and compare the ordered Play/Push calls during build, open, close and hit. The Lua constructor fixture fires registered proxy callbacks and stubs `Close()`. Live `container_proxy.lua:134–168` calls OnClose before the hit clip when the chest was open. The TS test asserts that additional close sequence and the storage panel notifications. It also exercises extinguish, recipe loot and wooden collapse on hammer, and confirms the master retains its items. The save test restores a skinned, burnt chest with hail, checks the loaded archive and drawn frame, sleeps/wakes it, and reloads a debug-spawned chest alongside the same master. The retained save keys are `building.burnt` and `lunarhailbuildup.{workleft,buildupcurrent}`. Both default shards have zero source and imported magician chests. Both retain one shared shadow container.

The original classified opener at `components/container_proxy.lua:119–129` remains an engine networking interface. The single-player port opens the existing shadow panel using the master's inventory address. Passive hail decay and restoration use the shared component. Active hail weather and hail-clearing actions are outside its current runtime interface. The builder enforces the source `shadowmagic` recipe tag. The character's other abilities are outside this prefab.

```bash
python3 packages/prefab/scripts/import-chester-sounds.py --prefab magician_chest --check
python3 packages/prefab/scripts/sound-events.py
python3 packages/prefab/scripts/import-minimap-icons.py --check
pnpm exec vitest run tests/integration/magicianChest.test.ts
```
