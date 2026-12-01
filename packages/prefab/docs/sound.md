# Prefab sound

移植声音、解码 FSB 或改动 `src/sound.ts` 时适用。总则见 [prefab](../AGENTS.md)。

- Decode DST FSB banks with `/usr/bin/vgmstream-cli`; read [the extraction guide](../../../docs/vgmstream-cli-guide.md) and check the installed CLI's `-h` before extracting. Inspect metadata without creating WAVs beside source banks; export unextended samples with `-i` and implement looping in the browser.
- Verify source Lua event → FEV event → sound definition → bank/file mapping; do not choose streams by name similarity. Convert zero-based FEV `file_index` to one-based extraction indices. Distinguish prefab appearance audio from player casting audio.
- Decoded WAVs are the filename exception: preserve the bank's relative directory and use `<bank>.fsb-<index>.wav` with `-`, not `#`. Compare exported bytes with an existing decoded source WAV when available.
- Centralize event mappings and playback in `packages/prefab/src/sound.ts` using `PlaySound`, `PreloadSounds`, and `DisposeSounds`; do not add a separate audio class/file per prefab or special Vite sound middleware.
- Port `inst.entity:AddSoundEmitter()` and `inst.SoundEmitter:*` to `instance.AddSoundEmitter()` and the same method names on `instance.SoundEmitter`, keeping the source's slot names. Removal stops the entity's named and looping sounds; an unnamed one-shot plays on, as the source's sound-only entities rely on.
- Preload/decode before spawning or timed actions, resume audio during a user gesture, give each entity an independent looping source, and stop/disconnect its sounds on removal. Dispose all sounds on explicit game shutdown within the running page; do not trigger this cleanup on `pagehide`.
- `KillSound` 停止的是 FMOD 事件：事件有淡出时间时，音量先在这段时间内降到 0，再停止音源，所以不能直接截断，也不能留着样本放完。`fev-events.py --properties` 会给出 `fade_in_ms`／`fade_out_ms`（事件属性块偏移 132／136），淡出时间写入 `sound.ts` 条目的 `fadeOut`（秒）。例如排箫 `wilson/flute_LP` 的淡出是 400 ms：`play_flute` 第 85 帧停止后，混响尾音在 0.4 秒内淡出。
