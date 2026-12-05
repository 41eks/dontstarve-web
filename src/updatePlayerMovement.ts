import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { Locomotor } from '@dontstarve-web/prefab/locomotor';
import { playerInst } from '@dontstarve-web/prefab/player_common';
import { input } from './InputManager';
import type { PlayerBody } from './types/Player';
import { MAX_PHYSICS_FRAME_TIME } from './physicsTiming';
import { WORLD_SCALE } from '../packages/prefab/src/standardcomponents';
import type { TheCamera } from '../packages/prefab/src/followcamera';

export const JUMP_VELOCITY = 10;

/** Keyboard direction and jump input; Locomotor owns horizontal velocity. */
export function updateMovement(
  theCamera: TheCamera,
  player: THREE.Group,
  playerBody: PlayerBody,
  locomotor: Locomotor,
) {
  const instance = playerInst(player);
  const radius = (playerBody.shapes[0] as CANNON.Sphere).radius;
  const positionOffset = new THREE.Vector3(0, radius, 0);
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const target = new THREE.Vector3();
  /** Last horizontal travel direction: the slip states' motor velocity points along it. */
  const heading = new THREE.Vector3(0, 0, 1);

  return (speed: number, dt: number) => {
    // playercontroller.lua: dir = TheCamera:GetRightVec() * xdir - TheCamera:GetDownVec() * ydir.
    theCamera.GetDownVec(forward).negate();
    theCamera.GetRightVec(right);
    direction.set(0, 0, 0);
    if (input.isPressed('KeyW')) {
      direction.add(forward);
    }
    if (input.isPressed('KeyS')) {
      direction.sub(forward);
    }
    if (input.isPressed('KeyA')) {
      direction.sub(right);
    }
    if (input.isPressed('KeyD')) {
      direction.add(right);
    }
    const manual = input.isManualMovement.get();
    const interrupting = input.isActionInterrupting.get();
    const slipping = instance.sg.isSlipping === true;
    // Locomotor facts the slip states read through the player's host.
    instance.runSpeed = speed / WORLD_SCALE;
    const wantsToMoveForward = locomotor.WantsToMoveForward() || (!locomotor.hasRunDirection && manual);
    instance.wantsToMoveForward = wantsToMoveForward;
    if (!slipping && Math.hypot(playerBody.velocity.x, playerBody.velocity.z) > 0.01) {
      heading.set(playerBody.velocity.x, 0, playerBody.velocity.z).normalize();
      instance.worldHeading = (Math.atan2(-heading.z, heading.x) * 180) / Math.PI;
    }
    const sg = instance.sg;
    const stateControlledMovement = slipping || sg.isSleeping || sg.hasStateTag('shell');
    sg.onMovementInput(interrupting, wantsToMoveForward);
    const acting = stateControlledMovement || sg.blocksMovement;
    // locomotor.lua OnUpdate returns while hopping, keeping the destination; the hop states' embarker drives the
    // motor, and Physics:Stop (no motor) holds the body still until the player lands.
    const hopping = locomotor.hopping || sg.hasStateTag('boathopping');
    if (hopping) {
      if (instance.motorSpeed === undefined) {
        playerBody.velocity.x = 0;
        playerBody.velocity.z = 0;
      }
    } else if (acting) {
      locomotor.stop();
    }
    // Match world.step's substep budget when limiting the final travel step.
    else {
      locomotor.update(speed, Math.min(dt, MAX_PHYSICS_FRAME_TIME), manual ? direction : undefined);
    }

    // Physics:GetMotorSpeed is the commanded speed; contact friction lowers the body's measured velocity.
    const commanded =
      !acting &&
      !hopping &&
      (locomotor.WantsToMoveForward() || (!locomotor.hasRunDirection && manual && direction.lengthSq() > 0));
    // SG Physics:SetMotorVel: slide along the heading at the state's speed. Another state's motor (the jumpin states)
    // drives the player along its facing, which the state set with ForceFacePoint.
    const motorSpeed = instance.motorSpeed;
    if (instance.sg.isSlipping && motorSpeed !== undefined) {
      playerBody.velocity.x = heading.x * motorSpeed * WORLD_SCALE;
      playerBody.velocity.z = heading.z * motorSpeed * WORLD_SCALE;
    } else if (motorSpeed !== undefined) {
      const radians = (instance.rotation * Math.PI) / 180;
      playerBody.velocity.x = Math.cos(radians) * motorSpeed * WORLD_SCALE;
      playerBody.velocity.z = -Math.sin(radians) * motorSpeed * WORLD_SCALE;
    }
    instance.currentMotorSpeed = slipping ? (motorSpeed ?? 0) : commanded ? speed / WORLD_SCALE : 0;
    direction.set(playerBody.velocity.x, 0, playerBody.velocity.z);
    if (!instance.sprite.sprite.value.billboard && direction.lengthSq() > 0) {
      player.lookAt(target.copy(player.position).add(direction));
    }
    if (!acting && !hopping && !instance.sg.isGhost && input.isPressed('Space') && playerBody.canJump) {
      playerBody.velocity.y = JUMP_VELOCITY;
      playerBody.canJump = false;
    }
    instance.setPosition(
      playerBody.position.x - positionOffset.x,
      playerBody.position.y - positionOffset.y,
      playerBody.position.z - positionOffset.z,
    );
  };
}
