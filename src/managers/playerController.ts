import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import { TRACK_LENGTH, TRACK_WIDTH, generatePathPoints } from '../core/trackPath';

const KEY_FORWARD = new Set(['w', 'arrowup']);
const KEY_BACK = new Set(['s', 'arrowdown']);
const KEY_LEFT = new Set(['a', 'arrowleft']);
const KEY_RIGHT = new Set(['d', 'arrowright']);

const BASE_SPEED = 8.4;
const BOOST_SPEED = 2.5;
const BRAKE_SPEED = 3.0;
const ROTATION_SPEED = 2.5; // radians per second
const MAX_TILT_ANGLE = Math.PI / 8; // 22.5 degrees
const TILT_LERP_FACTOR = 8;
const JUMP_DURATION = 0.4; // seconds
const JUMP_HEIGHT = 0.8; // meters

export type PlayerControllerOptions = {
  readonly totalLaps: number;
  readonly animationGroups?: AnimationGroup[];
  readonly onAbilityRequest?: () => void;
};

export type PlayerController = {
  readonly update: (deltaSeconds: number) => void;
  readonly getDistance: () => number;
  readonly getLap: () => number;
  readonly setRaceState: (isActive: boolean) => void;
  readonly applySlowdown: (multiplier: number, durationSeconds: number) => void;
  readonly applyBoost: (multiplier: number, durationSeconds: number) => void;
  readonly getCurrentSpeed: () => number;
  readonly isSlowdownActive: () => boolean;
  readonly isBoostActive: () => boolean;
  readonly triggerJump: () => void;
};

export function createPlayerController(
  anchor: AbstractMesh,
  options: PlayerControllerOptions,
): PlayerController {
  const pressed = new Set<string>();
  let distance = 0;
  let currentSpeed = 0;
  let raceActive = false;
  let slowdownTimer = 0;
  let slowdownMultiplier = 1;
  let boostTimer = 0;
  let boostMultiplier = 1;
  let currentTilt = 0;
  let jumpTimer = 0;
  const baseY = 0.7;

  const animationGroups = options.animationGroups ?? [];
  let currentRotation = Math.PI / 2; // Start facing +X direction

  // Set initial position (circular track starting point)
  const TRACK_RADIUS = TRACK_LENGTH / (2 * Math.PI);
  anchor.position.x = TRACK_RADIUS;
  anchor.position.y = 0.7;
  anchor.position.z = 0;

  // Generate track boundary paths for collision detection
  const trackCenterLine = generatePathPoints(0, 200);
  const WALL_MARGIN = 0.5; // Extra margin to keep player away from walls
  const MAX_DISTANCE_FROM_CENTER = TRACK_WIDTH / 2 - WALL_MARGIN;

  function applyAnimationState(active: boolean) {
    animationGroups.forEach((group) => {
      if (active) {
        group.start(true);
        group.speedRatio = 1;
      } else {
        group.stop();
        group.reset();
      }
    });
  }

  applyAnimationState(false);

  const onKeyDown = (event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    pressed.add(key);

    if (key === ' ' || key === 'spacebar' || event.code === 'Space') {
      options.onAbilityRequest?.();
    }
  };

  const onKeyUp = (event: KeyboardEvent) => {
    pressed.delete(event.key.toLowerCase());
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  function getAxis(positive: Set<string>, negative: Set<string>): number {
    let value = 0;
    for (const key of pressed) {
      if (positive.has(key)) {
        value += 1;
      }
      if (negative.has(key)) {
        value -= 1;
      }
    }
    return Math.max(-1, Math.min(1, value));
  }

  return {
    update(deltaSeconds: number) {
      if (!raceActive) {
        return;
      }

      const forwardAxis = getAxis(KEY_FORWARD, KEY_BACK);
      const lateralAxis = getAxis(KEY_RIGHT, KEY_LEFT);

      // Manual rotation control with left/right keys
      currentRotation += lateralAxis * ROTATION_SPEED * deltaSeconds;
      anchor.rotation.y = currentRotation;

      // Calculate target speed
      const targetSpeed =
        forwardAxis > 0
          ? BASE_SPEED + BOOST_SPEED
          : forwardAxis < 0
            ? Math.max(0, BASE_SPEED - BRAKE_SPEED)
            : 0; // Stop when no key is pressed

      const effectiveSpeed = targetSpeed * slowdownMultiplier * boostMultiplier;

      const lerpFactor = Math.min(1, deltaSeconds * 4);
      currentSpeed = currentSpeed + (effectiveSpeed - currentSpeed) * lerpFactor;

      // Move in the direction the player is facing
      // Babylon.js: rotation.y = 0 means facing +Z, rotation.y = π/2 means facing +X
      const directionX = Math.sin(currentRotation);
      const directionZ = Math.cos(currentRotation);

      const newX = anchor.position.x + directionX * currentSpeed * deltaSeconds;
      const newZ = anchor.position.z + directionZ * currentSpeed * deltaSeconds;

      // Find closest point on track center line for collision detection
      let closestDistance = Infinity;
      let closestPoint = trackCenterLine[0];

      for (const point of trackCenterLine) {
        const dx = newX - point.x;
        const dz = newZ - point.z;
        const dist = Math.sqrt(dx * dx + dz * dz);

        if (dist < closestDistance) {
          closestDistance = dist;
          closestPoint = point;
        }
      }

      // Check if player is within track boundaries
      if (closestDistance <= MAX_DISTANCE_FROM_CENTER) {
        // Player is within bounds, apply movement
        anchor.position.x = newX;
        anchor.position.z = newZ;
        distance += currentSpeed * deltaSeconds;
      } else {
        // Player hit wall, clamp to boundary
        const dx = newX - closestPoint.x;
        const dz = newZ - closestPoint.z;
        const angle = Math.atan2(dz, dx);

        anchor.position.x = closestPoint.x + Math.cos(angle) * MAX_DISTANCE_FROM_CENTER;
        anchor.position.z = closestPoint.z + Math.sin(angle) * MAX_DISTANCE_FROM_CENTER;

        // Stop movement when hitting wall
        currentSpeed = 0;
      }

      // Jump animation
      if (jumpTimer > 0) {
        jumpTimer = Math.max(0, jumpTimer - deltaSeconds);
        const progress = 1 - (jumpTimer / JUMP_DURATION);
        const jumpOffset = Math.sin(progress * Math.PI) * JUMP_HEIGHT;
        anchor.position.y = baseY + jumpOffset;
      } else {
        anchor.position.y = baseY;
      }

      // Tilt/banking effect based on lateral movement
      const targetTilt = lateralAxis * MAX_TILT_ANGLE;
      const tiltLerpFactor = Math.min(1, deltaSeconds * TILT_LERP_FACTOR);
      currentTilt = currentTilt + (targetTilt - currentTilt) * tiltLerpFactor;
      anchor.rotation.z = currentTilt;

      if (animationGroups.length > 0) {
        const maxEffectiveSpeed = BASE_SPEED + BOOST_SPEED;
        const normalizedSpeed = Math.max(0.2, Math.min(1.8, currentSpeed / maxEffectiveSpeed));
        animationGroups.forEach((group) => {
          group.speedRatio = normalizedSpeed;
        });
      }

      if (slowdownTimer > 0) {
        slowdownTimer = Math.max(0, slowdownTimer - deltaSeconds);
        if (slowdownTimer === 0) {
          slowdownMultiplier = 1;
        }
      }

      if (boostTimer > 0) {
        boostTimer = Math.max(0, boostTimer - deltaSeconds);
        if (boostTimer === 0) {
          boostMultiplier = 1;
        }
      }
    },
    getDistance() {
      return distance;
    },
    getLap() {
      return Math.min(options.totalLaps, Math.floor(distance / TRACK_LENGTH) + 1);
    },
    setRaceState(isActive: boolean) {
      if (raceActive === isActive) {
        return;
      }

      raceActive = isActive;
      applyAnimationState(isActive);
    },
    applySlowdown(multiplier: number, durationSeconds: number) {
      const clampedMultiplier = Math.min(1, Math.max(0.3, multiplier));
      slowdownMultiplier = Math.min(slowdownMultiplier, clampedMultiplier);
      slowdownTimer = Math.max(slowdownTimer, Math.max(0, durationSeconds));
    },
    applyBoost(multiplier: number, durationSeconds: number) {
      const clampedMultiplier = Math.max(1, Math.min(2.5, multiplier));
      boostMultiplier = Math.max(boostMultiplier, clampedMultiplier);
      boostTimer = Math.max(boostTimer, Math.max(0, durationSeconds));
    },
    getCurrentSpeed() {
      return currentSpeed;
    },
    isSlowdownActive() {
      return slowdownTimer > 0;
    },
    isBoostActive() {
      return boostTimer > 0;
    },
    triggerJump() {
      jumpTimer = JUMP_DURATION;
    },
  };
}
