#!/usr/bin/env python3
"""Decode prefab FEV events and compare the mirrored PCM WAVs byte for byte."""

import argparse
from pathlib import Path
import runpy
import subprocess
from tempfile import TemporaryDirectory

SCRIPT = Path(__file__).resolve()
ROOT = SCRIPT.parents[3]
DESTINATION = ROOT / 'public/dst/data/sound'
SOURCE = Path('/data/copy/AssetArchive-Dev/data/DST/data/sound')
# Each prefab's (FEV project, events) pairs.
EVENTS_BY_PREFAB = {
    'trap': (('dontstarve', ('common/trap_close', 'common/trap_rustle')),),
    'moon_altar': (
        ('hookline_2', tuple(f'common/moon_alter/idol/{event}' for event in
                            ('place1', 'place2', 'place3', 'prox_pre', 'prox_pst', 'use', 'LP'))),
        ('moonstorm', ('common/moonstorm/spark_attack',)),
    ),
    'beehive': (('dontstarve', ('bee/bee_hive_LP', 'bee/beehive_hit', 'bee/beehive_destroy')),),
    'wasphive': (('dontstarve', ('bee/killerbee_hive_LP', 'bee/beehive_hit', 'bee/beehive_destroy')),),
    'fossil_stalker': (('dontstarve', ('creatures/together/fossil/repair',)),),
    'stagehand': (('dontstarve', tuple(f'creatures/together/stagehand/{event}' for event in ('hit', 'awake_pre', 'footstep'))),),
    'glasscutter': (('terraria1', ('skins/terraprisma_summon',)),),
    'atrium_fence': (('dontstarve', ('common/together/atrium/gate_spike', 'common/together/atrium/retract')),),
    'hotspring': (('turnoftides', tuple(f'common/together/water/hotspring/{event}'
                                       for event in ('refill', 'glassify', 'small_splash', 'bathbomb'))),),
    'nightmaregrowth': (('grotto', ('common/nightmare_growth/crack', 'common/nightmare_growth/grow')),),
    'nightlight': (('dontstarve', ('common/nightmareAddFuel', 'common/nightlight')),),
    'birdcage': (('dontstarve', ('creatures/together/canary/cough',)),),
    'support_pillar': (('meta2', ('pillar/pillar_collapse', 'pillar/pillar_quake')),),
    # SGwormhole.lua idle: the idle loop and the breath its second sounddef spawns.
    'wormhole': (('dontstarve', ('common/teleportworm/idle',)),),
    # walls.lua buildsound and onhit.
    'walls': (('dontstarve', tuple(f'common/{event}_{material}' for event in ('place_structure', 'destroy')
                                   for material in ('stone', 'straw', 'wood'))),),
    # statueruins.lua and atrium_statue.lua DoFx.
    'statueruins': (('dontstarve', ('common/ghost_spawn',)),),
    # nightmarelight.lua and nightmarefissure.lua.
    'nightmarelight': (('dontstarve', tuple(
        f'cave/nightmare_{event}' for event in (
            'spawner_close', 'spawner_warning_LP', 'spawner_open_warning', 'spawner_open_LP', 'spawner_open',
            'fissure_open_warning', 'fissure_open_LP', 'fissure_open'))),),
    # trap_starfish.lua do_snap and on_reset.
    'trap_starfish': (('turnoftides', tuple(f'creatures/together/starfishtrap/{event}' for event in ('trap', 'idle'))),),
    # boat.lua wood_fn sounds played by SGboat.lua place (place, water/splash/large), snapping (creak, damage) and
    # postsinkfn (damage, sink).
    'boat': ((
        'turnoftides',
        (*(f'common/together/boat/{event}' for event in ('creak', 'damage', 'sink', 'place')),
         'common/together/water/splash/large'),
    ),),
    # SGwilson.lua's hop states: hop_loop's jump and hop_land_sound.
    'boathop': (('turnoftides', ('common/together/boat/jump', 'common/together/boat/jump_on')),),
    # rabbit.lua rabbitsounds / wintersounds / beardsounds (played by SGrabbit run, death and hit) and SGrabbit hop.
    'rabbit': (('dontstarve', tuple(f'rabbit/{event}' for event in (
        'scream', 'scream_short', 'winterscream', 'winterscream_short', 'beardscream', 'beardscream_short', 'hop'))),),
    # birds.lua makebird("canary"): BIRD_SOUNDS takeoff / flyin (SGbird flyaway and glide) and health.murdersound.
    'canary': (('dontstarve', ('birds/takeoff_canary', 'birds/flyin', 'wilson/hit_animal')),),
    # bedroll.lua: SGwilson's bedroll state plays use_bedroll as the sleeper lies down on the roll.
    'bedroll_straw': (('dontstarve', ('wilson/use_bedroll',)),),
    # bundle.lua OnWrapped / OnUnwrapped on the doer: the wrap sound, or bundle_metal's skin_wrap_sound.
    'bundle': (('dontstarve', ('common/together/packaged',)), ('skin_sfx', ('common/bundle_metal_wrap',))),
    # sculptures.lua DoStruggle and MakeFixed.
    'sculptures': (('dontstarve', ('common/together/sculptures/shake',)),),
    # magicprototyper.lua onactivate's run loop and doonact's ding.
    'magicprototyper': (('dontstarve', tuple(f'common/researchmachine_lvl{level}_{event}'
                                             for level in (3, 4) for event in ('run', 'ding'))),),
    # SGgrassgekko.lua scare, regrow_tail, emerge, the death and sleep timelines, and combat:SetHurtSound.
    'grassgekko': (('dontstarve', tuple(f'creatures/together/grass_gekko/{event}' for event in (
        'tail_off', 'tail_regrow', 'emerge', 'hit', 'death', 'body_fall', 'sleep_pre', 'sleep'))),),
    # SGwilson.lua pour, and wateringcan.lua OnFill.
    'wateringcan': (('farming', ('common/watering_can/use',)), ('turnoftides', ('common/together/water/emerge/small',))),
    # tentacle.lua's tentacle.fsb, played by SGtentacle.lua: emerge, its voice, attack, disappear, death and hurt
    # voices, the rumble loop, and the splat, which uses frog and wilson waveforms.
    'tentacle': (('dontstarve', tuple(f'tentacle/{event}' for event in (
        'tentacle_attack', 'tentacle_emerge', 'tentacle_emerge_VO', 'tentacle_disappear', 'tentacle_death_VO',
        'tentacle_hurt_VO', 'tentacle_rumble_LP', 'tentacle_splat'))),),
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=SOURCE)
    parser.add_argument('--prefab', choices=EVENTS_BY_PREFAB, default='stagehand')
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    parse = runpy.run_path(str(SCRIPT.with_name('fev-events.py')))['parse']
    streams = sorted({
        (bank, index + 1)
        for project, events in EVENTS_BY_PREFAB[args.prefab]
        for definitions in (parse(args.source / f'{project}.fev'),)
        for event in events for _, files in definitions[event]
        for _, bank, index, _ in files
    })
    with TemporaryDirectory() as temporary:
        wav = Path(temporary) / 'stream.wav'
        for bank, index in streams:
            stem = f'{bank}.fsb'
            subprocess.run(
                ['/usr/bin/vgmstream-cli', '-i', '-s', str(index), '-o', str(wav), str(args.source / stem)],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
            )
            decoded = wav.read_bytes()
            source_wav = args.source / f'{stem}#{index}.wav'
            if source_wav.is_file() and source_wav.read_bytes() != decoded:
                raise SystemExit(f'{source_wav} differs from the decoded stream')
            target = DESTINATION / f'{stem}-{index}.wav'
            if args.check:
                if not target.is_file() or target.read_bytes() != decoded:
                    raise SystemExit(f'{target} differs from the decoded stream')
            else:
                target.write_bytes(decoded)
    print(f'{"Checked" if args.check else "Imported"} {len(streams)} {args.prefab} WAVs')


if __name__ == '__main__':
    main()
