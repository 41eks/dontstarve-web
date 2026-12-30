import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';
import type { Vector3 } from 'three';
import type { WilsonState, WilsonStateInst, WilsonStateName, WilsonStateSpec } from './SGwilson.ts';
import { State, TimeEvent, EventHandler, FRAMES } from './stategraph.ts';

/** SGwilson.lua's unmounted Wortox portal states, shared by ground and map jumps. */
const state = <N extends WilsonStateName>(definition: WilsonState<N>) => State(definition);
const time = (frame: number, fn: Parameters<typeof TimeEvent<WilsonStateInst, WilsonStateName, WilsonStateSpec>>[1]) =>
  TimeEvent<WilsonStateInst, WilsonStateName, WilsonStateSpec>(frame * FRAMES, fn);
const tint = (frame: number, value: number) => time(frame, inst => inst.soulHopHost?.setTint(value));
const play = (name: string) => [{ key: 'wortox_portal' as const, name: `wortox_portal_${name}` }];

export const wortoxStates: WilsonState[] = [
  state({
    name: 'portal_jumpin_pre',
    tags: ['busy'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips(play('jumpin_pre'));
      const pos = inst.sg.getBufferedAction()?.pos;
      if (pos) {
        inst.soulHopHost?.facePoint(pos as Vector3);
      }
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone && !inst.sg.performBufferedAction()) {
          inst.sg.finish();
        }
      }),
    ],
  }),
  state({
    name: 'portal_jumpin',
    tags: ['busy', 'pausepredict', 'nodangle', 'nomorph'],
    onenter: (inst, data) => {
      inst.sg.statemem.dest = data;
      inst.locomotor?.stop();
      inst.sg.playClips(play('jumpin'));
      SpawnPrefab('wortox_portal_jumpin_fx', inst.position);
      inst.sg.setTimeout(11 * FRAMES);
    },
    timeline: [
      time(1, inst => {
        inst.SoundEmitter.PlaySound('dontstarve/creatures/together/toad_stool/infection_post', undefined, 0.7);
        inst.SoundEmitter.PlaySound('dontstarve/characters/wortox/soul/spawn', undefined, 0.5);
      }),
      tint(2, 0.1),
      tint(3, 0.3),
      time(4, inst => {
        inst.soulHopHost?.setTint(0.6);
        inst.sg.addStateTag('noattack');
        inst.components.health?.SetInvincible(true);
      }),
      tint(5, 1),
    ],
    ontimeout: inst => inst.sg.goToState('portal_jumpout', inst.sg.statemem.dest),
    onexit: (inst, next) => {
      if (next !== 'portal_jumpout') {
        inst.components.health?.SetInvincible(false);
        inst.soulHopHost?.setTint(0);
      }
    },
  }),
  state({
    name: 'portal_jumpout',
    tags: ['busy', 'nopredict', 'nomorph', 'noattack', 'nointerrupt'],
    onenter: (inst, data) => {
      inst.soulHopHost?.setPhysicsEnabled(false);
      inst.locomotor?.stop();
      // Without data the player comes out where it stands.
      if (data) {
        inst.soulHopHost?.teleport(data.dest);
      }
      inst.soulHopHost?.resetMinimapOffset?.();
      if (data?.from_map) {
        inst.soulHopHost?.snapCamera?.();
      }
      inst.sg.playClips(play('jumpout'));
      SpawnPrefab('wortox_portal_jumpout_fx', inst.position);
      inst.soulHopHost?.setTint(1);
      inst.components.health?.SetInvincible(true);
      inst.PushEvent('soulhop');
      inst.sg.setTimeout(14 * FRAMES);
    },
    timeline: [
      time(1, inst => inst.SoundEmitter.PlaySound('dontstarve/characters/wortox/soul/hop_out')),
      tint(5, 0.9),
      tint(6, 0.7),
      time(7, inst => {
        inst.soulHopHost?.setTint(0.4);
        inst.components.health?.SetInvincible(false);
        inst.sg.removeStateTag('noattack');
        inst.SoundEmitter.PlaySound('dontstarve/movement/bodyfall_dirt');
      }),
      time(8, inst => {
        inst.soulHopHost?.setTint(0);
        inst.soulHopHost?.setPhysicsEnabled(true);
      }),
    ],
    ontimeout: inst => inst.sg.finish(true),
    onexit: inst => {
      inst.components.health?.SetInvincible(false);
      inst.soulHopHost?.setTint(0);
      inst.soulHopHost?.setPhysicsEnabled(true);
    },
  }),
];
