import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Scene } from '@babylonjs/core/scene';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { getPositionAtDistance, TRACK_WIDTH } from '../core/trackPath';

export type NpcManagerOptions = Record<string, never>;

export type RaceNpcManager = {
  readonly startRace: () => void;
  readonly update: () => void;
  readonly getRacers: () => ReadonlyArray<{ id: string; distance: number; mesh: AbstractMesh }>;
  readonly applySlowdown: (id: string, multiplier: number, durationSeconds: number) => void;
  readonly applyBoost: (id: string, multiplier: number, durationSeconds: number) => void;
};

type NpcState = {
  readonly id: string;
  readonly mesh: AbstractMesh;
  speed: number;
  steerSpeed: number;
  laneOffset: number;
  targetLaneOffset: number;
  distance: number;
  slowdownTimer: number;
  slowdownMultiplier: number;
  boostTimer: number;
  boostMultiplier: number;
  currentTilt: number;
};

const NPC_COLOURS = [
  new Color3(0.91, 0.49, 0.45),
  new Color3(0.46, 0.74, 0.91),
  new Color3(0.61, 0.84, 0.51),
  new Color3(0.85, 0.47, 0.78),
];

const NPC_SPEED_RANGE = { min: 7.5, max: 8.8 };
const NPC_STEER_SPEED = { min: 2.2, max: 3.0 };
const LATERAL_MARGIN = 1;
const MAX_TILT_ANGLE = Math.PI / 8; // 22.5 degrees
const MAX_STEER_ANGLE = Math.PI / 6; // 30 degrees
const TILT_LERP_FACTOR = 8;

export function createRaceNpcManager(scene: Scene, _options: NpcManagerOptions): RaceNpcManager {
  const npcs: NpcState[] = NPC_COLOURS.map((colour, index) => {
    const mesh = MeshBuilder.CreateBox(
      `npc-runner-${index}`,
      { width: 0.9, height: 1.4, depth: 1.8 },
      scene,
    );

    const material = new StandardMaterial(`npc-material-${index}`, scene);
    material.diffuseColor = colour;
    material.specularColor = Color3.Black();
    mesh.material = material;

    const initialLaneOffset = -1.5 + index * 1.5;
    const initialDistance = index * 2;

    // Position NPCs using track path
    const trackPos = getPositionAtDistance(initialDistance, initialLaneOffset);
    mesh.position.x = trackPos.position.x;
    mesh.position.y = 0.7;
    mesh.position.z = trackPos.position.z;
    
    return {
      id: `npc-${index + 1}`,
      mesh,
      speed: randomBetween(NPC_SPEED_RANGE.min, NPC_SPEED_RANGE.max),
      steerSpeed: randomBetween(NPC_STEER_SPEED.min, NPC_STEER_SPEED.max),
      laneOffset: initialLaneOffset,
      targetLaneOffset: initialLaneOffset,
      distance: initialDistance,
      slowdownTimer: 0,
      slowdownMultiplier: 1,
      boostTimer: 0,
      boostMultiplier: 1,
      currentTilt: 0,
    } satisfies NpcState;
  });

  let raceActive = false;
  let previousTime = performance.now();

  function chooseNewTargetLaneOffset(state: NpcState) {
    const halfWidth = TRACK_WIDTH * 0.5 - LATERAL_MARGIN;
    state.targetLaneOffset = randomBetween(-halfWidth, halfWidth);
  }

  function updateNpc(state: NpcState, deltaSeconds: number) {
    const effectiveSpeed = state.speed * state.slowdownMultiplier * state.boostMultiplier;
    state.distance += effectiveSpeed * deltaSeconds;

    const deltaOffset = state.targetLaneOffset - state.laneOffset;
    const maxMove = state.steerSpeed * deltaSeconds;
    if (Math.abs(deltaOffset) <= maxMove) {
      state.laneOffset = state.targetLaneOffset;
      chooseNewTargetLaneOffset(state);
    } else {
      state.laneOffset += Math.sign(deltaOffset) * maxMove;
    }

    const trackPos = getPositionAtDistance(state.distance, state.laneOffset);
    state.mesh.position.x = trackPos.position.x;
    state.mesh.position.z = trackPos.position.z;

    // Tilt/banking effect based on lateral movement
    const lateralDirection = Math.sign(deltaOffset);
    const normalizedLateralSpeed = Math.min(1, Math.abs(deltaOffset) / state.steerSpeed);
    const targetTilt = lateralDirection * normalizedLateralSpeed * MAX_TILT_ANGLE;
    const tiltLerpFactor = Math.min(1, deltaSeconds * TILT_LERP_FACTOR);
    state.currentTilt = state.currentTilt + (targetTilt - state.currentTilt) * tiltLerpFactor;
    state.mesh.rotation.z = state.currentTilt;

    // Add steering rotation based on lateral movement
    const steerRotation = lateralDirection * normalizedLateralSpeed * MAX_STEER_ANGLE;
    state.mesh.rotation.y = trackPos.rotation + steerRotation;

    if (state.slowdownTimer > 0) {
      state.slowdownTimer = Math.max(0, state.slowdownTimer - deltaSeconds);
      if (state.slowdownTimer === 0) {
        state.slowdownMultiplier = 1;
      }
    }

    if (state.boostTimer > 0) {
      state.boostTimer = Math.max(0, state.boostTimer - deltaSeconds);
      if (state.boostTimer === 0) {
        state.boostMultiplier = 1;
      }
    }
  }

  return {
    startRace() {
      raceActive = true;
      previousTime = performance.now();
      npcs.forEach((npc) => chooseNewTargetLaneOffset(npc));
    },
    update() {
      if (!raceActive) {
        previousTime = performance.now();
        return;
      }

      const now = performance.now();
      const deltaSeconds = (now - previousTime) / 1000;
      previousTime = now;

      npcs.forEach((npc) => updateNpc(npc, deltaSeconds));
    },
    getRacers() {
      return npcs.map((npc) => ({ id: npc.id, distance: npc.distance, mesh: npc.mesh }));
    },
    applySlowdown(id: string, multiplier: number, durationSeconds: number) {
      const state = npcs.find((npc) => npc.id === id);
      if (!state) {
        return;
      }

      const clampedMultiplier = Math.min(1, Math.max(0.3, multiplier));
      state.slowdownMultiplier = Math.min(state.slowdownMultiplier, clampedMultiplier);
      state.slowdownTimer = Math.max(state.slowdownTimer, Math.max(0, durationSeconds));
    },
    applyBoost(id: string, multiplier: number, durationSeconds: number) {
      const state = npcs.find((npc) => npc.id === id);
      if (!state) {
        return;
      }

      const clamped = Math.max(1, Math.min(2.2, multiplier));
      state.boostMultiplier = Math.max(state.boostMultiplier, clamped);
      state.boostTimer = Math.max(state.boostTimer, Math.max(0, durationSeconds));
    },
  };
}

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}
