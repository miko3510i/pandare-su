import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import { getPositionAtDistance, TRACK_LENGTH, TRACK_WIDTH } from '../core/trackPath';

const KEY_FORWARD = new Set(['w', 'arrowup']);
const KEY_BACK = new Set(['s', 'arrowdown']);
const KEY_LEFT = new Set(['a', 'arrowleft']);
const KEY_RIGHT = new Set(['d', 'arrowright']);

const BASE_SPEED = 8.4;
const BOOST_SPEED = 2.5;
const BRAKE_SPEED = 3.0;
const STRAFE_SPEED = 6.0;
const LATERAL_MARGIN = 1.2;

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
};

export function createPlayerController(
  anchor: AbstractMesh,
  options: PlayerControllerOptions,
): PlayerController {
  const pressed = new Set<string>();
  let distance = 0;
  let currentSpeed = BASE_SPEED;
  let raceActive = false;
  let slowdownTimer = 0;
  let slowdownMultiplier = 1;
  let boostTimer = 0;
  let boostMultiplier = 1;
  let laneOffset = 0;

  const animationGroups = options.animationGroups ?? [];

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

      const targetSpeed =
        forwardAxis > 0
          ? BASE_SPEED + BOOST_SPEED
          : forwardAxis < 0
            ? Math.max(0, BASE_SPEED - BRAKE_SPEED)
            : BASE_SPEED;

      const effectiveSpeed = targetSpeed * slowdownMultiplier * boostMultiplier;

      const lerpFactor = Math.min(1, deltaSeconds * 4);
      currentSpeed = currentSpeed + (effectiveSpeed - currentSpeed) * lerpFactor;

      distance += currentSpeed * deltaSeconds;

      const lateralDelta = lateralAxis * STRAFE_SPEED * deltaSeconds;
      const halfWidth = TRACK_WIDTH * 0.5 - LATERAL_MARGIN;
      laneOffset = Math.max(-halfWidth, Math.min(halfWidth, laneOffset + lateralDelta));

      const trackPos = getPositionAtDistance(distance, laneOffset);
      anchor.position.x = trackPos.position.x;
      anchor.position.z = trackPos.position.z;
      anchor.rotation.y = trackPos.rotation;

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
  };
}
