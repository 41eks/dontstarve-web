# Chester Lua port

The registered world prefab is `chester` (`prefabs/chester.lua:760`, constructor at 598). The constructor sets
`SGchester` at 694 and `brains/chesterbrain` at 696. The graph starts in `init` and declares no ActionHandler.
Follow, FaceEntity and Wander request locomotion and facing without a buffered action. The four registered skins
(`prefabs/skinprefabs.lua:3067–3113`) override the four Chester body symbols. Skin symbols use the normal, `_snow`
or `_shadow` suffix from `prefabs/chester.lua:104–130`. Chester has no inventory form.

The target includes the shadow swirl registered in the same file at 761 because Chester's own open state spawns and
parents it (`stategraphs/SGchester.lua:176–179)). Releasing it detaches it, preserves world position and rotation and
plays `swirl_pst` before removal. Hutch's music, slime, landing sounds and spawn history in the shared SG are
inapplicable to Chester (`stategraphs/SGchester.lua:30–50,173–175,261–263,276–279,617–667,684–689`). The sounds named
by the `morph` timeline are reachable if an external caller sends that event, regardless of their Hutch sound paths.

## Repeatable commands

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
pnpm extract:lua --prefab chester
pnpm extract:lua --prefab chester --unexecuted
pnpm extract:lua --prefab chester --declarations
pnpm extract:lua --prefab chester --replay
pnpm extract:lua --prefab chester --scaffold create_chester
pnpm extract:lua --prefab chester --scaffold 'stategraphs/SGchester.lua#open.onenter'
pnpm extract:lua --prefab chester --scaffold 'stategraphs/SGchester.lua#SetContainerCanBeOpened'
pnpm extract:lua --prefab chester --scaffold 'brains/chesterbrain.lua#ChesterBrain:OnStart'
pnpm extract:lua --prefab chester --check
python3 packages/prefab/scripts/import-building-skins.py --prefab chester --check
```

To print a shell command for every declared graph callback and function, including inherited CommonStates callbacks,
brain callbacks and behaviour methods, read the snapshot's validated selectors:

```bash
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs';
const snapshot = JSON.parse(readFileSync('tools/profile/snapshots/chester.json', 'utf8'));
for (const fn of snapshot.declarations.functions) {
  console.log(`pnpm extract:lua --prefab chester --scaffold '${fn.scaffold}'`);
}
JS
```

[The snapshot](../profile/snapshots/chester.json) contains the exact per-function signatures, source positions, incoming references,
argument and return descriptions, and ordered operations. The prefab-level list is `unexecuted`. The list based on
SG and brain replay coverage is `declarations.unexecuted`. Each lists the source range, enclosing function and condition.
Use the CLI commands above to view the lists and function bodies together.

## Lua replay cases

All replay ticks are relative to world tick 90. The adapter signals animation completion and uses stationary actors
and targets. The original managers evaluate the graph and brain. Only the real `chesterlight` constructor is loaded
for the transition's shaft. The transform puff is an engine fixture for `fx.lua:558`.

| Scene | Inputs and recorded results |
| --- | --- |
| Container | Open and close callbacks drive `idle → open → open_idle → close → idle`. An early `animover` leaves `open` active until `AnimDone`. All four clip plays omit loop. Frames 0, 3 and 4 cover open, pant and close sounds and loop cleanup. |
| Sleep and hit | `gotosleep` and `onwakeup` drive the shared sleep states. `animover` releases `sleep_pre` and `sleep_pst`. `attacked` with damage 10 enters `hit` and then returns to idle. |
| Electrocute | A direct electrocute event enters `electrocute`, starts looping `shock_loop`, disables storage and sets the default 0.8 s timeout. Timeout enters `electrocute_pst`, plays `shock_pst` once and unlocks storage when it exits. The FX spawn is a recorder fixture. |
| Death | `death` with cause `unknown` closes and drops the local container, plays the death sound and clip, and removes character collisions. `animover` stays in death because the fixture has no retained corpse. |
| Knockback | No attacker or radius. The landing timeline runs at frames 9 and 10 and timeout 11 returns to idle. |
| Snow morph | Full moon at tick 5, 9 slots with one bluegem each. `CanMorph(inst)` returns `false,true` before transition, and again inside `MorphChester(inst)`. The latter runs at declaration frame 60, tick 66, consumes the nine items and applies snow build/tag. The queue plays idle three times, then pushes transition with explicit `false`. Queue completion unlocks the container and turns off the light. |
| Shadow open | Shadow preload follows the legacy POPULATING path. Open spawns and parents the swirl, which plays `swirl_pre` then queues looping `swirl_loop`. Close invokes `ReleaseSwirl(child)` before playing the closed clip and plays the child's non-looping `swirl_pst`. |
| Follow | A leader at (15,0,0) makes `Follow:GetTarget()` return that entity. Follow starts moving, source walk states play their clips and run their frames, and removing the target makes Follow fail and locomotion stop. |
| Face | A leader at (6,0,0) is inside the Follow band. `GetFaceTargetFn` and `KeepFaceTargetFn` resolve that same entity, and FaceEntity stays running while the idle SG permits turning. |
| Wander | A known home at (20,0,0) with no leader makes Wander request home and the SG start walking and bouncing. |

The master/client recordings cover pristine, two sleeper random draws, both load build variants, normal save data and
skin symbol callbacks. Additions needed for further Lua coverage include real pocket-dimension storage and item insertion
for shadow morph and postpass (`chester.lua:382–430,578–581`), a real frost particle emitter and simulation of local
periodic callbacks (`chester.lua:171–285`), Shadow FX tasks and symbol following (`chester.lua:288–374`), and the
external devour, platform, corpse, void and drowning producers. The source lines for each missed SG or brain branch
are in the coverage list. No dev-only `DebugMorph` is installed by the release constructor.

The main bank has 26 clips and Chester requests all four cardinal facings. `empty` is the sole missing main-bank
clip (`SGchester.lua:525`, before the entity is hidden). `on` and `off` belong to the shaft's separate `cavelight`
bank. `"idle"..tostring(math.random(3))` uses the separate audited `shadow_breath` bank and the three
`idle1`–`idle3` clips. Other dynamic references are the external alternate animation tables for sink/abyss and the
corpse transition's optional start clip. The bank table includes the frame count for every mirrored entry.

## TypeScript port

`packages/prefab/src/chester.ts`, `packages/stategraphs/src/SGchester.ts` and
`packages/brains/src/chesterbrain.ts` import `CHESTER_CONFIG`. The prefab applies split bank/build art,
four skin symbol overrides, four-facing rotation, physics and component settings, variants, save callbacks and
the 9- to 12-slot transfer on post pass. The graph uses generated state tags, timeline frames and clip names, and
the brain uses the declared priority interval and follow distances. The prefab constructor receives world services
and shared sprite resources as explicit arguments. Sleeper tests receive the port's current phase from the component;
the original Lua tests read it from `TheWorld`. `OnLoadPostPass` uses its original single argument and the common
load pass supplies the unused arguments. Omitted Play and Push loops become `false` in these source call sites.
Sleep pauses the logical animation clock and resumes its current clip on wake.

The TypeScript comparison in `tests/integration/chester.test.ts` feeds the recorded Snow, sleep/hit, knockback,
electrocute and Follow inputs through the real prefab, scheduler and SG. It compares the queue and states, the
call and return of `MorphChester`, the slot reads that produce the recorded `CanMorph` outcome, and
`GetTarget` and Follow node status before and after removal. A separate shadow read uses the release call's
arguments and return and checks the same child is detached, plays the tail and is removed. It also checks the
legacy slot moves to the shared master. In Lua the fixture injects `animover` and SGManager processes it on the
following tick. In TS the clip clock sends completion at the bank duration. The comparison tracks the source's
relative order and ignores additional repeated idles where the two input timings differ. The knockback case uses
an absent knocker. Shadow and Snow presentation load through display resources, including symbol overrides.

The TS world owns routing and uses the shared prefab manager and strict deserializer. The controller looks up
the container and proxy through the generic RUMMAGE entry. The imported shadow master owns inventory slots.
Static source references and unfinished coverage are listed below.

| Source | Coverage or dependency |
| --- | --- |
| `chester.lua:104–130,288–374` | Build and override-build transitions are present. Shadow breath uses the source pool, bank, spawn intervals and one-time symbol anchors. Per-symbol `SetSymbolMultColour` restores the floated top hat’s 0.5 alpha in shadow form. The up-facing sort on moving clips is open. |
| `chester.lua:157–285`, `frostbreath.lua:18–103` | Local frost emissions use the original symbols, count/delay, texture and envelopes. Dedicated network events, the original randomized particle rotation, and the camera-dependent sort for the up-facing moving clip remain open. |
| `chester.lua:448–488`, `chester_eyebone.lua` | The follower accepts a leader and calls available morph methods. Linking an inventory eyebone to its owner and restoring its linked Chester are outside the implemented eyebone surface. `MorphNormalChester` and `DebugMorph` are dev-only entry points in the source checked here. |
| `SGchester.lua:74–76,696–706,730–731` | The source platform hop, sink/washed ashore, and abyss branches are declared in the snapshot. The creature locomotor's embark probe and drownable component have yet to be integrated. |
| `SGchester.lua:161,748`, `health.lua:588–610` | The no-retention death path closes and drops local storage, plays death, and erodes on the health delay. Corpse retention and `chestercorpse` require the corpse-persistence system. |
| `SGchester.lua:72,79,732–745`, `commonstates.lua:141–295` | Direct electrocute plays both clips and gates storage. Electric attack recovery/forking and electrocute FX are incomplete. |
| `SGchester.lua:671`, `worldtiledefs.lua:89–190` | The frame invokes the injectable footstep entry. The terrain/weather-sensitive sound selector is unavailable in the scene. |
| `chester.lua:648–652` | The minimap icon state updates on morph. `maprevealable` and `globalmapiconunderfog` multiplayer propagation are open. |

The camera probe used headings 0, 90, 180 and 270. The shadow Chester and its attached swirl were active at
all four headings and selected facing masks 8, 1, 2 and 4. The resolved parent and child frames had 8 and 2 parts.
The imported Master save also contained its own source Chester. The probe is temporary.

The latest Master import has Chester 1 source and 1 imported. Caves has 0 source and 0 imported.
Each shard has 1 source and 1 imported `shadow_container`. The save diff adds these two groups only.
