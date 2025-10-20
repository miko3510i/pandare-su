import { Vector3 } from '@babylonjs/core/Maths/math.vector';

/**
 * Track path utilities for oval/stadium-shaped racing track.
 * The track consists of two straight segments and two semi-circular curves.
 */

export const TRACK_LENGTH = 250;
export const TRACK_WIDTH = 16;
export const STRAIGHT_LENGTH = 80;
export const CURVE_LENGTH = (TRACK_LENGTH - STRAIGHT_LENGTH * 2) / 2; // 45 each
export const CURVE_RADIUS = CURVE_LENGTH / Math.PI; // ~14.32

// Track layout positions
const STRAIGHT_OFFSET_Z = STRAIGHT_LENGTH / 2; // 40

export type TrackPosition = {
  position: Vector3;
  rotation: number; // Y-axis rotation in radians
};

/**
 * Converts distance along track to 3D position and rotation.
 * @param distance Distance traveled along the track (0 to TRACK_LENGTH)
 * @param laneOffset Lateral offset from track center (-TRACK_WIDTH/2 to +TRACK_WIDTH/2)
 * @returns Position and rotation for the entity
 */
export function getPositionAtDistance(distance: number, laneOffset: number): TrackPosition {
  const normalizedDistance = ((distance % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;

  // Segment 1: Bottom straight (0 to STRAIGHT_LENGTH)
  if (normalizedDistance < STRAIGHT_LENGTH) {
    const progress = normalizedDistance;
    return {
      position: new Vector3(laneOffset, 0, -STRAIGHT_OFFSET_Z + progress),
      rotation: 0, // Facing +Z
    };
  }

  // Segment 2: Right curve (STRAIGHT_LENGTH to STRAIGHT_LENGTH + CURVE_LENGTH)
  if (normalizedDistance < STRAIGHT_LENGTH + CURVE_LENGTH) {
    const curveProgress = normalizedDistance - STRAIGHT_LENGTH;
    const angle = (curveProgress / CURVE_LENGTH) * Math.PI; // 0 to π

    const centerX = CURVE_RADIUS + laneOffset;
    const centerZ = STRAIGHT_OFFSET_Z;

    const x = centerX - (CURVE_RADIUS + laneOffset) * Math.cos(angle);
    const z = centerZ + (CURVE_RADIUS + laneOffset) * Math.sin(angle);

    return {
      position: new Vector3(x, 0, z),
      rotation: angle - Math.PI / 2, // Tangent direction
    };
  }

  // Segment 3: Top straight (STRAIGHT_LENGTH + CURVE_LENGTH to STRAIGHT_LENGTH * 2 + CURVE_LENGTH)
  if (normalizedDistance < STRAIGHT_LENGTH * 2 + CURVE_LENGTH) {
    const progress = normalizedDistance - (STRAIGHT_LENGTH + CURVE_LENGTH);
    return {
      position: new Vector3(laneOffset, 0, STRAIGHT_OFFSET_Z - progress),
      rotation: Math.PI, // Facing -Z
    };
  }

  // Segment 4: Left curve (STRAIGHT_LENGTH * 2 + CURVE_LENGTH to TRACK_LENGTH)
  const curveProgress = normalizedDistance - (STRAIGHT_LENGTH * 2 + CURVE_LENGTH);
  const angle = (curveProgress / CURVE_LENGTH) * Math.PI; // 0 to π

  const centerX = -(CURVE_RADIUS + laneOffset);
  const centerZ = -STRAIGHT_OFFSET_Z;

  const x = centerX + (CURVE_RADIUS + laneOffset) * Math.cos(angle);
  const z = centerZ - (CURVE_RADIUS + laneOffset) * Math.sin(angle);

  return {
    position: new Vector3(x, 0, z),
    rotation: Math.PI + angle - Math.PI / 2, // Tangent direction
  };
}

/**
 * Generates path points for visualization (track mesh, lane lines, etc.)
 * @param laneOffset Lateral offset from center
 * @param segments Number of segments to generate
 * @returns Array of Vector3 points along the path
 */
export function generatePathPoints(laneOffset: number, segments: number = 100): Vector3[] {
  const points: Vector3[] = [];
  const step = TRACK_LENGTH / segments;

  for (let i = 0; i <= segments; i++) {
    const distance = i * step;
    const { position } = getPositionAtDistance(distance, laneOffset);
    points.push(position);
  }

  return points;
}
