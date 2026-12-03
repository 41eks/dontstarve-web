# Prefab sound

移植声音、解码 FSB 或改动 `src/sound.ts` 时适用。总则见 [prefab](../AGENTS.md)。

- Decode DST FSB banks with `/usr/bin/vgmstream-cli`; read [the extraction guide](../../../docs/vgmstream-cli-guide.md) and check the installed CLI's `-h` before extracting. Inspect metadata without creating WAVs beside source banks; export unextended samples with `-i` and implement looping in the browser.
- Verify source Lua event → FEV event → sound definition → bank/file mapping; do not choose streams by name similarity. Convert zero-based FEV `file_index` to one-based extraction indices. Distinguish prefab appearance audio from player casting audio.
- Decoded WAVs are the filename exception: preserve the bank's relative directory and use `<bank>.fsb-<index>.wav` with `-`, not `#`. Compare exported bytes with an existing decoded source WAV when available.
- Centralize event mappings and playback in `packages/prefab/src/sound.ts` using `PlaySound`, `PreloadSounds`, and `DisposeSounds`; do not add a separate audio class/file per prefab or special Vite sound middleware.
- Port `inst.entity:AddSoundEmitter()` and `inst.SoundEmitter:*` to `instance.AddSoundEmitter()` and the same method names on `instance.SoundEmitter`, keeping the source's slot names. 每个声音在开始播放时取实体的 `GetWorldPosition()`（Transform:GetWorldPosition）。被持有的物品在原版里由 `owner:AddChild` 挂到持有者身上，所以它的声音在持有者处播放，并跟随持有者移动；prefab 不要为此改调 `sound.ts` 的 `PlaySound` 并手动传位置。 Removal stops the entity's named and looping sounds; an unnamed one-shot plays on, as the source's sound-only entities rely on.
- Preload/decode before spawning or timed actions, resume audio during a user gesture, give each entity an independent looping source, and stop/disconnect its sounds on removal. Dispose all sounds on explicit game shutdown within the running page; do not trigger this cleanup on `pagehide`.
- 一个 FEV 事件不一定只播一个样本。sounddef 设了生成间隔（spawn time）时，事件播放期间每隔一段时间就再起一个波形，同时最多响 `max_spawned` 个，直到事件被停止，`_LP` 事件多是这样。这类事件的条目写 `spawn: { minSeconds, maxSeconds, maxSpawned }`，不能当成单个样本。例如排箫 `wilson/flute_LP` 的每个 ReedFlute 样本只是一个音符，旋律由每隔 340～400 ms 生成的音符组成。
- `KillSound` 停止的是 FMOD 事件：事件有淡出时间时，音量先在这段时间内降到 0，再停止音源。淡出时间写入条目的 `fadeOut`（秒），例如排箫是 0.4。
- `fev-events.py --properties` 会给出事件的 `fade_in_ms`／`fade_out_ms`（属性块偏移 132／136）、各 sounddef 的 `play_modes`（属性记录偏移 0）和 `spawn`（偏移 4／8／12）。`--json` 会把每个 `playMode` 与对应的波形列表一起输出。排箫的 `sequential` 模式按列表顺序选择音符，用完后重复最后一个，生成间隔仍按 FEV 计算。`sound-events.py` 校验已声明 `playMode` 的播放层及其波形顺序。
- `sound.ts` 每个条目的事件层字段（`volume`、`pitchOctaves`、`fadeOut` 和各层 `spawn`）都按 FEV 写入，不靠听感调。改动或新增条目后运行 `python3 packages/prefab/scripts/sound-events.py`：有差异时它会列出并以 1 退出；`--write` 会把 FEV 的值写回，之后再对 `sound.ts` 运行 prettier。FEV 里找不到的事件，以及没有任何层的 waveform 与之对应的 spawning sounddef，脚本会列出并跳过，需要逐个查。sounddef 属性记录里其他字段的含义还没确认（例如偏移 16／32 的增益、36 的音高、52 的音高随机），暂不使用。
