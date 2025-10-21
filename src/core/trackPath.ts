import { Vector3 } from '@babylonjs/core/Maths/math.vector';

/**
 * Track path utilities for circular racing track.
 * Simple circular track centered at origin.
 */

export const TRACK_LENGTH = 200;
export const TRACK_WIDTH = 16;
export const TRACK_RADIUS = TRACK_LENGTH / (2 * Math.PI); // ~31.83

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

  // Circular track: center at origin, counter-clockwise
  const angle = (normalizedDistance / TRACK_LENGTH) * 2 * Math.PI;
  const effectiveRadius = TRACK_RADIUS + laneOffset;

  const x = effectiveRadius * Math.cos(angle);
  const z = effectiveRadius * Math.sin(angle);

  // Tangent direction (perpendicular to radius)
  const rotation = angle + Math.PI / 2;

  return {
    position: new Vector3(x, 0, z),
    rotation: rotation,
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
