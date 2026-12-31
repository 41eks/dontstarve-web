import { TheSim } from '../../prefab/src/TheSim';
import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import { Herd, type HerdInst, type HerdMemberEntity } from '../src/herd';
import { KnownLocations } from '../src/knownlocations';

const world: (HerdMemberEntity | HerdInst)[] = [];

function member(x: number, herdLocation?: THREE.Vector3): HerdMemberEntity {
  const knownlocations = new KnownLocations();
  knownlocations.RememberLocation('herd', herdLocation);
  const inst: HerdMemberEntity = {
    isValid: () => true,
    PushEvent: vi.fn(),
    hasTag: tag => tag === 'herdmember' || tag === 'beefalo',
    getPosition: () => new THREE.Vector3(x, 0, 0),
    components: { knownlocations, herdmember: { SetHerd: vi.fn() } },
  };
  world.push(inst);
  return inst;
}

function herdAt(x: number): HerdInst & { components: { herd: Herd } } {
  let position = new THREE.Vector3(x, 0, 0);
  let removed = false;
  const inst = {
    getPosition: () => position.clone(),
    setPosition: (px: number, py: number, pz: number) => (position = new THREE.Vector3(px, py, pz)),
    IsNear: (other: HerdMemberEntity, dist: number) => other.getPosition().distanceTo(position) < dist,
    isValid: () => !removed,
    // EntityScript:Remove runs Herd:OnRemoveEntity.
    remove: () => {
      inst.components.herd.OnRemoveEntity();
      removed = true;
      world.splice(world.indexOf(inst), 1);
    },
    hasTag: (tag: string) => tag === 'herd',
    DoPeriodicTask: () => ({ Cancel: vi.fn() }),
    ListenForEvent: () => () => undefined,
    components: {} as { herd: Herd },
  };
  inst.components.herd = new Herd(inst, () => 0);
  inst.components.herd.SetMemberTag('beefalo');
  inst.components.herd.SetGatherRange(40);
  world.push(inst as unknown as HerdMemberEntity);
  return inst;
}

beforeEach(() => {
  TheSim.BindEnts({
    FindEntities: (x, y, z, radius, tags = []) =>
      (world as HerdMemberEntity[]).filter(
        ent => ent.getPosition().distanceTo(new THREE.Vector3(x, y, z)) <= radius && tags.every(tag => ent.hasTag(tag)),
      ) as never,
    FindFirstEntityWithTag: () => undefined,
  });
});

it('gathers unherded members and merges a small herd of the same tag', () => {
  world.length = 0;
  const big = herdAt(0);
  big.components.herd.SetMaxSize(4);
  const herded = member(3, new THREE.Vector3(50, 0, 0));
  const [a, b] = [member(6), member(9)];
  big.components.herd.GatherNearbyMembers();
  expect([...big.components.herd.members.keys()]).toEqual([a, b]);
  expect(big.components.herd.members.has(herded)).toBe(false);

  const small = herdAt(30);
  const c = member(150);
  small.components.herd.AddMember(c);
  big.components.herd.MergeNearbyHerds();
  expect([...big.components.herd.members.keys()]).toEqual([a, b, c]);
  expect(small.isValid()).toBe(false);
  // The merged herd's removal makes its members leave it, as in the source; the next update tells them the new herd.
  expect(c.components.knownlocations!.GetLocation('herd')).toBeUndefined();
  big.components.herd.OnUpdate();
  expect(c.components.knownlocations!.GetLocation('herd')).toEqual(big.getPosition());
});
