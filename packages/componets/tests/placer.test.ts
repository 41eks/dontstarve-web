import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Placer, type PlacerWorld } from '../src/placer';
import { addComponent } from '../../prefab/src/components';
import { createEmptyEntity, type PrefabInstance } from '../../prefab/src/prefabInstance';

function setup() {
  let point: Vector3 | undefined = new Vector3(dstUnitsToWorld(3.7), 0, dstUnitsToWorld(-1.2));
  let heading = 45;
  const world: PlacerWorld = {
    TheInput: { GetWorldPosition: () => point },
    TheCamera: { GetHeading: () => heading },
    Map: { GetTileCenterPoint: pt => ({ x: Math.round(pt.x / 16) * 16, z: Math.round(pt.z / 16) * 16 }) },
  };
  const { instance } = createEmptyEntity<PrefabInstance>('test_placer');
  const placer = addComponent(instance, 'placer', Placer<PrefabInstance>, world);
  return {
    instance,
    placer,
    point: (next: Vector3 | undefined) => (point = next),
    heading: (next: number) => (heading = next),
  };
}

it('snaps to the DST metre grid, turns against the camera and tints its links for whether it can build', () => {
  const { instance, placer, heading } = setup();
  const { instance: linked } = createEmptyEntity<PrefabInstance>('test_outline');
  placer.LinkEntity(linked);
  expect(linked.sprite.sprite.value.lightOverride).toBe(1);
  placer.snap_to_meters = true;
  // MakePlacer(..., fixedcameraoffset = { offset = 15, nearestangle = 90 }).
  placer.fixedcameraoffset = 15;
  placer.fixedcameraoffset_nearestangle = 90;
  let valid = true;
  const tested: [Vector3, number][] = [];
  placer.testfn = (pt, rot) => {
    tested.push([pt.clone(), rot]);
    return [valid];
  };

  placer.OnUpdate(0);
  expect(instance.position.toArray()).toEqual([dstUnitsToWorld(3.5), 0, dstUnitsToWorld(-1.5)]);
  // 15 - 45 = -30, to the nearest 90 degrees.
  expect(instance.rotation).toBeCloseTo(0);
  expect(tested[0][0].toArray()).toEqual(instance.position.toArray());
  expect(placer.can_build).toBe(true);
  for (const entity of [instance, linked]) {
    expect(entity.sprite.sprite.value).toMatchObject({ visible: true, tint: { add: [0.25, 0.75, 0.25] } });
  }

  valid = false;
  heading(-60);
  placer.OnUpdate(0);
  expect(instance.rotation).toBeCloseTo(90);
  expect(placer.can_build).toBe(false);
  for (const entity of [instance, linked]) {
    expect(entity.sprite.sprite.value.tint?.add).toEqual([0.75, 0.25, 0.25]);
  }
});

it('hides a blocked placer unless its prefab shows it, and stays put while the pointer is off the ground', () => {
  const { instance, placer, point } = setup();
  placer.snap_to_tile = true;
  placer.testfn = () => [true, true];
  placer.OnUpdate(0);
  const snapped = instance.position.clone();
  expect(snapped.x % 16).toBe(0);
  expect(instance.sprite.sprite.value.visible).toBe(false);

  point(undefined);
  placer.OnUpdate(0);
  expect(instance.position.toArray()).toEqual(snapped.toArray());

  // gridplacer.lua OnCanBuild: oncanbuild replaces the default show / hide.
  const calls: (boolean | undefined)[] = [];
  placer.oncanbuild = (inst, mouse_blocked) => {
    calls.push(mouse_blocked);
    inst.Show();
  };
  placer.OnUpdate(0);
  expect(calls).toEqual([true]);
  expect(instance.sprite.sprite.value.visible).toBe(true);
});
