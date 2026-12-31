import { rockIceProfile } from './rock-ice-profile.mjs';
import { standardScenes } from './standard-scenes.mjs';

/** A boat at full speed; the collision carries the dot product of its normal and the velocity. */
const boat = {
  queries: { boatphysics: { GetVelocity: 1.2 } },
  componentFields: { boatphysics: { max_velocity: 1.2 } },
};
const collide = (other, hit_dot_velocity) => ({ event: ['on_collide', { other, hit_dot_velocity }] });

export default rockIceProfile({
  // The first time-0 task is MakeSnowCovered's.
  init: { taskAt: [0, 2] },
  prefab: 'sharkboi_ice_hazard',
  scenes: standardScenes('sharkboi_ice_hazard', {
    chains: ['blast'],
    prefabFiles: ['prefabs/sharkboi_ice_hazard.lua', 'prefabs/inv_rocks_ice.lua'],
    animations: { ice_boulder: ['ice_boulder.zip'], ice: ['ice.zip'] },
  }),
  instance: 'SharkboiIceHazardInstance',
  timer: 'updatestage',
  puddle: false,
  tuning: ['SHARKBOI_ROCK_ICE_GROW_TIME', 'SHARKBOI_ROCK_ICE_MELT_TIME'],
  scenarios: ({ master, timerdone, init, load, work, event, world }) => [
    master('master-grow', {
      steps: [load('short'), init, ...timerdone, ...timerdone, ...timerdone, event('timerdone', { name: 'other' })],
    }),
    // Only a boat that hits hard enough works it, off the physics thread.
    master('master-collide', {
      ...boat,
      steps: [
        init,
        collide('entity::', 1),
        collide('entity:boat:boatphysics', 0.4),
        collide('entity:boat:boatphysics', 1),
        { taskAt: [0, 3] },
      ],
    }),
    // A boat takes one stage, as a character does.
    master('master-work-boat', { steps: [init, work('entity:boat:')] }),
    // The worker is gone too, or makes no sound.
    master('master-work-silent', { steps: [load('short'), init, work('entity:character,silent:')] }),
    // The arena is cleaned up: it melts one stage every 30 seconds and goes at the puddle.
    master('master-cleanup', {
      steps: [load('tall'), init, world('ms_cleanupticksharkboiarena'), ...timerdone, ...timerdone, ...timerdone],
    }),
    master('master-cleaned-up', { steps: [load('medium'), init, world('ms_cleanedupsharkboiarena')] }),
    master('master-cleaned-up-asleep', {
      asleep: true,
      steps: [load('medium'), init, world('ms_cleanedupsharkboiarena')],
    }),
  ],
  extraConfig(recordings, { ops, args }) {
    const { client, master, 'master-cleanup': cleanup } = recordings;
    const [grow] = ops(master, 'components.timer', 'StartTimer').map(op => op.args[1]);
    return {
      growTime: grow,
      meltTime: ops(cleanup, 'components.timer', 'StartTimer').at(-1).args[1],
      nameOverride: ops(master, 'inst', 'SetPrefabNameOverride')[0].args[0],
      restitution: args(client, 'components.waterphysics', 'restitution', { kind: 'write' })[0],
    };
  },
  typeImports: [['BoatCollision', '../../../componets/src/boatphysics']],
  contracts: ({ instance, self }) => ({
    OnTimerDone: { parameters: [instance, '{ name: string } | undefined'], returnType: 'void' },
    CleanupTick: self,
    CleanupForced: self,
    DoWorkedBy_GameThread: { parameters: [instance, 'PrefabInstance', 'number'], returnType: 'void' },
    OnCollide: { parameters: [instance, 'BoatCollision'], returnType: 'void' },
  }),
});
