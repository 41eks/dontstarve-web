import * as CANNON from 'cannon-es';
import { wortox } from '../../packages/prefab/src/wortox';
import { createPlayerEquipper } from '../fixtures/playerEquipFixture';
import { prefabManager } from '../fixtures/prefabManagerFixture';
import { bindTestWorld } from '../fixtures/worldContentFixture';
import { advancePlayer, registerPlayer } from '../fixtures/playerVisual';
import { PrefabDisplayGroup } from '../../packages/display/src';
import { prefabDisplay } from '../../packages/display/src';
import * as THREE from 'three';
import { staffLightPrefabs, DWARF_STAR_DURATION, DWARF_STAR_ID } from '../../packages/prefab/src/stafflight';
import { staffCastingLightPrefabs } from '../../packages/prefab/src/staff_castinglight';
import type { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { playerInst, type PlayerInstance } from '../../packages/prefab/src/player_common';
import { BufferedAction } from '../../packages/stategraphs/src';
import { DisposeSounds, LoadPrefabSounds, PrewarmSounds } from '../../packages/prefab/src/sound';

export async function prepareStarAudioCheck() {
  const sources: { source: AudioBufferSourceNode }[] = [];
  let context: AudioContext;
  const createSource = AudioContext.prototype.createBufferSource;
  AudioContext.prototype.createBufferSource = function () {
    context = this;
    const source = createSource.call(this);
    sources.push({ source });
    return source;
  };
  // The hot star's propagator follows the world's season.
  bindTestWorld();
  const displays = new PrefabDisplayGroup(new THREE.Scene()),
    manager = prefabManager<string, PrefabInstance>(displays, '/dst/data/anim', {}, staffLightPrefabs);
  // The light the cast below spawns at the player.
  manager.register(staffCastingLightPrefabs());
  // As the scene does before it starts, so each star's sounds play when it is spawned.
  await PrewarmSounds('forest', 'wilson');
  // The staff in the player's hand loads its sounds and its stafflight's, as a held item of an awake owner does.
  await LoadPrefabSounds('yellowstaff');
  const first = await manager.spawn(DWARF_STAR_ID, new THREE.Vector3());
  const second = await manager.spawn(DWARF_STAR_ID, new THREE.Vector3(2, 0, 3));
  const restored = await manager.spawn(DWARF_STAR_ID, new THREE.Vector3(4, 0, 5), {
    id: 'e_saved',
    components: {
      timer: { timers: { extinguish: { timeleft: 0.1, paused: false, initial_time: DWARF_STAR_DURATION } } },
    },
  });
  const samples = sources.map(({ source }) => ({
    loop: source.loop,
    length: source.buffer!.length,
    channels: source.buffer!.numberOfChannels,
    sampleRate: source.buffer!.sampleRate,
  }));
  const player = wortox('/dst/data/anim', new CANNON.World()).model;
  registerPlayer(player);
  await prefabDisplay(player).artLoaded();
  const animation = playerInst(player);
  const animationEquipper = createPlayerEquipper(animation);
  // SGwilson's equip/unequip handlers play item_out/item_in from idle; let them finish.
  const settleEquip = () => {
    for (let frame = 0; frame < 24; frame++) {
      advancePlayer(animation, 1 / 30);
    }
  };
  await animationEquipper.equip('yellowstaff');
  settleEquip();
  let casts = 0;
  // The frames advance synchronously, so only the cast plays among them: the stars' loops spawn their next waves on
  // the audio clock, between the awaits.
  const castStart = sources.length;
  animation.sg.pushBufferedAction(
    new BufferedAction(
      'CASTSPELL',
      () => {
        casts += 1;
      },
      undefined,
      {
        invobject: { prefab: 'yellowstaff', castsound: 'dontstarve/common/staffteleport', hasTag: () => false },
      },
    ),
  );
  for (let i = 0; i < 12; i++) {
    advancePlayer(animation, 1 / 30);
  }
  const beforeSoundFrame = sources.length - castStart;
  // castspell TimeEvent(13 * FRAMES): the cast sound.
  advancePlayer(animation, 1 / 30);
  const onSoundFrame = sources.length - castStart;
  const castBuffer = sources[castStart].source.buffer!;
  const castLoop = sources[castStart].source.loop;
  // TimeEvent(53 * FRAMES) performs the action; animqueueover returns to idle.
  for (let i = 0; i < 50; i++) {
    advancePlayer(animation, 1 / 30);
  }
  const afterCastSources = sources.length - castStart;
  animation.sg.pushBufferedAction(
    new BufferedAction(
      'CASTSPELL',
      () => {
        casts += 1;
      },
      undefined,
      {
        invobject: { prefab: 'yellowstaff', castsound: 'dontstarve/common/staffteleport', hasTag: () => false },
      },
    ),
  );
  const interruptedStart = sources.length;
  for (let i = 0; i < 11; i++) {
    advancePlayer(animation, 1 / 30);
  }
  // A hit before the cast sound's frame: castspell has no nointerrupt tag, so SGwilson's attacked handler goes to hit,
  // which clears the buffered action. The hit plays its own sounds; the cast plays neither its sound nor its action.
  const castingBeforeHit = animation.sg.stateName === 'castspell';
  animation.PushEvent('attacked', { damage: 0 });
  for (let i = 0; i < 60; i++) {
    advancePlayer(animation, 1 / 30);
  }
  const cancelledBeforeSound =
    castingBeforeHit &&
    animation.sg.stateName !== 'castspell' &&
    casts === 1 &&
    !sources.slice(interruptedStart).some(({ source }) => source.buffer === castBuffer);
  (window as unknown as { checkStarAudio: (action: string) => unknown }).checkStarAudio = action => {
    if (action === 'expire') {
      for (let i = 0; i < 72; i++) {
        scheduler.advance(1 / 60);
        displays.update(1 / 60, new THREE.Quaternion());
      }
    }
    if (action === 'dispose') {
      manager.dispose();
      DisposeSounds();
    }
    return {
      state: context.state,
      restoredRemoved: restored.isRemoved,
      // Each star's named staff_star_loop, which spawns its waves until it is killed.
      playing: [first, second, restored].map(star => star.SoundEmitter.PlayingSound('staff_star_loop')),
    };
  };
  return {
    samples,
    casting: {
      beforeSoundFrame,
      onSoundFrame,
      afterCastSources,
      casts,
      cancelledBeforeSound,
      duration: castBuffer.length / castBuffer.sampleRate,
      loop: castLoop,
    },
  };
}
