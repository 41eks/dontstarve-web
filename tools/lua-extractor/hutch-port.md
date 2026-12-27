# Hutch Lua source and replay handoff

`prefabs/hutch.lua:664` registers `create_hutch` at line 342. It sets `SGchester` at line 449, explicitly enters idle, and loads `brains/chesterbrain` from line 34. The construction scope is Hutch in either shard, its container, battery effects, three forms, and its directly spawned FX. `hutch_music_light_fx` is relevant through `CreateGroundGlow`. The separate fishbowl prefab owns its own item, leadership registration and respawn timer. Chester's shadow storage, breath, transition light and Chester-only morph callback are inapplicable. `lavae_move_fx.lua`'s lavae factory is inapplicable.

## Reproduce and inspect

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
pnpm extract:lua --prefab hutch
pnpm extract:lua --prefab hutch --unexecuted
pnpm extract:lua --prefab hutch --declarations
pnpm extract:lua --prefab hutch --replay
pnpm extract:lua --prefab hutch --scaffold CheckBattery
pnpm extract:lua --prefab hutch --scaffold 'stategraphs/SGchester.lua#morph.onenter'
pnpm extract:lua --prefab hutch --scaffold 'stategraphs/SGchester.lua#SpawnMoveFx'
pnpm extract:lua --prefab hutch --scaffold 'brains/chesterbrain.lua#ChesterBrain:OnStart'
pnpm extract:lua --prefab hutch --check
python3 packages/prefab/scripts/import-building-skins.py --prefab hutch --check
```

Each entry in [the snapshot](../profile/snapshots/hutch.json) under `declarations.functions` gives the full signature and input names, implicit receiver, source and declaring callback, callers, and scaffold selector. The following prints the runnable command for every row, including anonymous callbacks, CommonStates helpers, and the brain's behaviour methods.

```bash
node --input-type=module - <<'JS'
import { readFileSync } from 'node:fs';
const snapshot = JSON.parse(readFileSync('tools/profile/snapshots/hutch.json', 'utf8'));
for (const { scaffold, signature, referencedBy, calledBy } of snapshot.declarations.functions) {
  console.log('#', signature, [...referencedBy, ...calledBy].join('; '));
  console.log(`pnpm extract:lua --prefab hutch --scaffold '${scaffold}'`);
}
JS
```

The terminal coverage listing uses each region's first Lua statement as its trigger. `unexecuted` is construction and explicit callback sampling. `declarations.unexecuted` is the per-region execution listing for every declared SG, brain, and behaviour callback over the real replays. `recordings[].replay.coverage` also contains prefab callbacks hit during replay. Function rows in `replay.operations` contain source, caller, arguments, returns, tick and ordering relative to events, transitions, engine calls and frame callbacks. Entity references use numeric recording IDs or fixture IDs. `declarations.stategraphs` contains the CommonStates expansions and their source positions. The SG declares no ActionHandler.

## Scenario expectations

| Scenario | Input and expected output |
| --- | --- |
| client, master, master-seed | Four-faced normal Hutch, hidden lure symbol, light disabled. Master starts with normal form, health regeneration, and a sleep period drawn from 6 ± 2. The Master skin pass records fantasy and swamp across eight symbols. |
| load-fugu, load-music | Original component OnLoad applies the saved build and map icon immediately. OnSave returns the non-default form. Missing batteries keep their effects disabled. |
| client-glow | Engine dirties glow net variables and invokes the periodic tick. The visual plays looping idle and is parented to the FX proxy. |
| replay-open-close | Open, animation completed to open idle, close and return to idle. Compare clip, loop and pant/open/close timing. |
| replay-fugu | Store lightbulb and spear while open. Lure engages immediately, form waits for close. Morph frame 40 applies FUGU and enables reflection for 30 damage. Reflection wears the spear by 1. Taking it out morphs back while the light remains enabled. |
| replay-music | Lightbulb and One-man Band enable named music, fuel consumption and three ground-glow proxies. Frame 40 applies MUSIC. The subsequent opens and closes vary the named music parameter. Removing the lightbulb shuts down light, music and consumption, then returns to normal build. |
| replay-morph-interrupted | Hit early in the first morph. Morph exit executes the pending build callback once before the hit clip plays. |
| replay-follow-slime, replay-face, replay-wander | Follow the leader at 15 units and choose no valid leader after removal. Face the leader at 6 units. Wander from a known home. Follow executes repeated walking frames and slime variation and scale calls. |
| replay-sleep-hit, replay-electrocute, replay-knockback, replay-death | Exercise sleeping and waking, hit, electric timeout and post animation, knockback timeout and death. |

`clipsNotInBank` reports the intentional empty devoured play and `jump_pre`, `jump_loop`, `jump_pst` from the graph's shared hop builder. Hutch's original bank lacks these three animations. Bank catalogues retain each original facing and frame count. The main bank checks replayed dynamic selections against required four facings. The glow bank's `anim` lookup follows `STATE_TO_FXANIM` at lines 472–481. The seven slime variations use the trail bank. Main bank dynamic entries are the shared drowning and abyss builder values and are visible in the schema with source positions.

## Remaining source paths

- `prefabs/hutch.lua:54–65,80–86,323–332` sleeper predicates, combat target retention, following tags and haunt entry have construction declarations. The environment supplies their world and external actor inputs when those paths are tested.
- `prefabs/hutch.lua:155–165` uses an external attacker's combat hit symbol and spawns `impact`. The reflection replay supplies no attacker and covers spear use. Fuel and finite-use calls in scenarios are engine boundaries. Linked fishbowl ownership and tracking belong to `prefabs/hutch_fishbowl.lua` and its world spawner.
- `prefabs/hutch.lua:490–659` networked FX replicates packed values and state IDs. The client scenario supplies dirty signals. The dedicated music scenario verifies spawn, colour/rotation inputs, symbol and cleanup without drawing. `prefabs/lavae_move_fx.lua:6–44` draws a local slime child on network dirty, which needs the client signal and task scheduler.
- Drowning, abyss and hopping require platform and map signals. Devouring requires a valid attacker and a subsequent spitout. Corpse-chomp requires the corpse world rules and a corpse entity. Each corresponding shared SG callback is individually listed with location in `declarations.unexecuted`. Brain panic and fence avoidance need fire and electric field triggers; branches for unreachable or invalid targets are recorded separately by the behaviour functions' coverage.

## TypeScript port

- `packages/prefab/src/hutch.ts` uses the generated bank, builds, skins with form-dependent symbol suffixes, physics, health, sleeper presets, brain constants, lights, burnable and FX clip tables. Each form retains its enter callback. `SGchester.ts` uses the Hutch bank catalogue for Hutch's playback and shares the existing stategraph and brain with Chester. `Amorphous` owns the saved form; the prefab owns the current displayed form until frame 40. The generic load post-pass restores the component and rechecks its stored items.
- Lua omits the loop argument on the idle, open, close, damage and death clips. These calls use one-shot playback, including idle's restart. TS accepts hydrated render and scheduler dependencies in `create_hutch`. Container callbacks accept the existing component host type and narrow it. The sleeper callbacks receive the world phase explicitly. The reference test emits `onreflectdamage` directly as the Lua fixture does, while runtime attacks compute reflection in `Combat.DoAttack`.
- TS uses the clock-driven 62-frame transition where the Lua fixture sends `animover` after 42 advances. The comparison waits for the TS clip completion before the next external stimulus. It verifies effect placement relative to the morph and hit clips, frame-triggered versus interruption-triggered application, `FindBattery` references and returns, reflected use, named sound parameter arguments, fuel calls and the Follow result. State and clip traces for sleep/wake/hit, electrocute, knockback and death are compared separately.
- The source rain effects and multipliers are connected. The game uses the ground and storage paths of One-man Band. Its distinct equipment and follower-rollcall behavior is outside this port. `hutch_fishbowl.lua:91–148` still needs live Hutch binding, the linked-skin spawn and death respawn. Its already-imported static fishbowl is unchanged. The brain follow comparison supplies the follower's leader through the real component.
- Remaining presentation adapters include `DynamicShadow:SetSize` at `prefabs/hutch.lua:381`, the private/public reveal icon at :398–399, the FEV music intensity filter, and the symbol-specific positions at :159–164 and :173. Glow and impact placement use the respective owner transform. The local glow runs its animation and alpha/rotation updates without simulating netvar replication. The ground tile sound selection at `worldtiledefs.lua:89` still needs a world footstep service.
- Shared unsupported engine paths are the CommonStates hop, sink, void fall and corpse handlers in `stategraphs/SGchester.lua:76–78,105,696–752`. The air/void/platform signals and corpse lifecycle are absent. Devoured/spitout requires an external attacker and remains executable in the shared graph but lacks a differential case. The electrocute state and timing are verified; the spawned electrocute visual remains an engine boundary.
