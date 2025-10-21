import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { FollowCamera } from '@babylonjs/core/Cameras/followCamera';
import { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { HighlightLayer } from '@babylonjs/core/Layers/highlightLayer';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { ParticleSystem } from '@babylonjs/core/Particles/particleSystem';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import '@babylonjs/core/Layers/effectLayerSceneComponent';
import '@babylonjs/core/Particles/particleSystemComponent';
import { createRaceHud } from '../ui/hud';
import type { MinimapEntity } from '../ui/hud';
import { createRaceNpcManager } from '../managers/npcManager';
import { loadModel } from '../managers/modelLoader';
import { createPlayerController } from '../managers/playerController';
import type { AbilitySystem, AbilityDefinition, AbilityEffects } from '../managers/abilitySystem';
import { createItemManager } from '../managers/itemManager';
import { createAbilitySystem } from '../managers/abilitySystem';
import { playCollision, playCountdownTick, playRaceStart, playSlowdown } from '../managers/audioManager';
import { TRACK_LENGTH, TRACK_WIDTH, generatePathPoints } from '../core/trackPath';

const LANE_COUNT = 4;
const TOTAL_LAPS = 3;
const COUNTDOWN_MS = 3000;
const START_BANNER_DURATION_MS = 1000;
const COLLISION_X_THRESHOLD = 1.2;
const COLLISION_Z_THRESHOLD = 1.5;
const PLAYER_COLLISION_SLOWDOWN = { multiplier: 0.6, duration: 0.6 } as const;
const NPC_COLLISION_SLOWDOWN = { multiplier: 0.7, duration: 0.6 } as const;

/**
 * Temporary prototype scene: renders a stylised track, camera rig, and NPC placeholders
 * so that Babylon.js integration can be smoke-tested.
 */
export async function createRaceScene(engine: Engine): Promise<Scene> {
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.02, 0.03, 0.06, 1);

  // Lighting.
  const hemi = new HemisphericLight('ambient-light', new Vector3(0.5, 1, 0.5), scene);
  hemi.intensity = 1.2;

  // Camera rig positioned behind the origin placeholder "runner".
  const camera = new FollowCamera('race-camera', new Vector3(0, 2.5, -8), scene);
  camera.radius = 10;
  camera.heightOffset = 3;
  camera.rotationOffset = 180;
  camera.cameraAcceleration = 0.05;
  camera.maxCameraSpeed = 10;

  const runnerAnchor = MeshBuilder.CreateBox('player-anchor', { width: 0.1, height: 0.1, depth: 0.1 }, scene);
  runnerAnchor.isVisible = false;
  runnerAnchor.isPickable = false;
  runnerAnchor.position = new Vector3(0, 0.7, 0);

  const highlightLayer = new HighlightLayer('collision-highlight', scene);
  const collisionHighlights: Array<{ mesh: Mesh; timer: number }> = [];
  const playerVisualMeshes: Mesh[] = [];
  const collisionParticles: Array<{ system: ParticleSystem; timer: number }> = [];

  // Load placeholder or production model and parent to the player anchor.
  let playerAnimationGroups: AnimationGroup[] = [];
  const playerModelCandidates = ['player-run.glb', 'player-placeholder.gltf'];
  let modelLoaded = false;

  for (const candidate of playerModelCandidates) {
    if (modelLoaded) {
      break;
    }

    try {
      const model = await loadModel(scene, candidate);
      model.meshes.forEach((mesh) => {
        if (mesh === runnerAnchor || !(mesh instanceof Mesh)) {
          return;
        }
        mesh.parent = runnerAnchor;
        mesh.position = Vector3.Zero();
        playerVisualMeshes.push(mesh);
      });
      playerAnimationGroups = model.animationGroups;
      modelLoaded = true;
    } catch (error) {
      // noop, try next candidate
    }
  }

  if (!modelLoaded) {
    const fallback = MeshBuilder.CreateBox('player-fallback', { width: 1, height: 1.4, depth: 2 }, scene);
    const material = new StandardMaterial('player-material', scene);
    material.diffuseColor = new Color3(0.95, 0.85, 0.4);
    material.specularColor = Color3.Black();
    fallback.material = material;
    fallback.parent = runnerAnchor;
    fallback.position = Vector3.Zero();
    fallback.isVisible = false;
    fallback.visibility = 0;
  }

  camera.lockedTarget = runnerAnchor;

  // Oval track ground using ribbon mesh.
  const TRACK_VISUAL_WIDTH = TRACK_WIDTH - 1; // Match player movement range
  const innerPath = generatePathPoints(-TRACK_VISUAL_WIDTH / 2, 200);
  const outerPath = generatePathPoints(TRACK_VISUAL_WIDTH / 2, 200);
  
  const track = MeshBuilder.CreateRibbon('track', {
    pathArray: [innerPath, outerPath],
    closeArray: true,
    closePath: true,
  }, scene);

  const trackMaterial = new StandardMaterial('track-material', scene);
  trackMaterial.diffuseColor = new Color3(1.0, 0.5, 0.0); // Orange
  trackMaterial.specularColor = Color3.Black();
  trackMaterial.backFaceCulling = false;
  track.material = trackMaterial;

  // Lane lines along the oval path.
  const lineMaterial = new StandardMaterial('lane-line', scene);
  lineMaterial.diffuseColor = Color3.White();
  lineMaterial.emissiveColor = new Color3(0.9, 0.9, 1);
  lineMaterial.specularColor = Color3.Black();

  const laneWidth = TRACK_WIDTH / LANE_COUNT;
  for (let i = 1; i < LANE_COUNT; i += 1) {
    const laneOffset = -TRACK_WIDTH / 2 + laneWidth * i;
    const lanePoints = generatePathPoints(laneOffset, 200);
    const laneLine = MeshBuilder.CreateLines(`lane-${i}`, {
      points: lanePoints,
    }, scene);
    laneLine.color = new Color3(0.9, 0.9, 1);
    laneLine.position.y = 0.02;
  }

  // Track walls to prevent shortcuts.
  const WALL_HEIGHT = 2.5;
  const WALL_SEGMENTS = 200;

  // Shared wall material
  const wallMaterial = new StandardMaterial('wall-material', scene);
  wallMaterial.diffuseColor = new Color3(0.75, 0.75, 0.75); // Silver
  wallMaterial.specularColor = new Color3(0.5, 0.5, 0.5);

  // Inner wall (placed at track boundary)
  const innerWallOffset = -TRACK_WIDTH / 2;
  const innerWallPoints = generatePathPoints(innerWallOffset, WALL_SEGMENTS);
  const innerWallBottom = innerWallPoints.map(p => new Vector3(p.x, 0, p.z));
  const innerWallTop = innerWallPoints.map(p => new Vector3(p.x, WALL_HEIGHT, p.z));

  const innerWall = MeshBuilder.CreateRibbon('inner-wall', {
    pathArray: [innerWallBottom, innerWallTop],
    closeArray: false,
    closePath: true,
    sideOrientation: Mesh.DOUBLESIDE,
  }, scene);
  innerWall.material = wallMaterial;

  // Outer wall (placed at track boundary)
  const outerWallOffset = TRACK_WIDTH / 2;
  const outerWallPoints = generatePathPoints(outerWallOffset, WALL_SEGMENTS);
  const outerWallBottom = outerWallPoints.map(p => new Vector3(p.x, 0, p.z));
  const outerWallTop = outerWallPoints.map(p => new Vector3(p.x, WALL_HEIGHT, p.z));

  const outerWall = MeshBuilder.CreateRibbon('outer-wall', {
    pathArray: [outerWallBottom, outerWallTop],
    closeArray: false,
    closePath: true,
    sideOrientation: Mesh.DOUBLESIDE,
  }, scene);
  outerWall.material = wallMaterial;

  // HUD and controllers.
  const hud = createRaceHud(scene);
  hud.setLap(1, TOTAL_LAPS);
  const itemManager = createItemManager(scene);
  let abilitySystem: AbilitySystem;

  type AnimalSpec = {
    readonly id: string;
    readonly ability: AbilityDefinition;
    readonly createVisual: (root: TransformNode) => Mesh[];
  };

  const makeMaterial = (name: string, diffuse: Color3, emissive?: Color3) => {
    const mat = new StandardMaterial(name, scene);
    mat.diffuseColor = diffuse;
    mat.specularColor = Color3.Black();
    mat.emissiveColor = emissive ?? diffuse.scale(0.4);
    return mat;
  };

  const animalSpecs: AnimalSpec[] = [
    {
      id: 'player',
      ability: { type: 'panda_bamboo', label: 'Bamboo Snare' },
      createVisual: (root) => {
        const parts: Mesh[] = [];
        const bodyMat = makeMaterial('panda-body-mat', new Color3(0.12, 0.12, 0.16));
        const headMat = makeMaterial('panda-head-mat', new Color3(0.92, 0.92, 0.94));
        const accentMat = makeMaterial('panda-accent-mat', new Color3(0.1, 0.1, 0.13));

        const body = MeshBuilder.CreateSphere('panda-body', { diameter: 1.1 }, scene);
        body.scaling = new Vector3(0.95, 0.6, 1.25);
        body.position = new Vector3(0, -0.1, 0);
        body.material = bodyMat;
        body.parent = root;
        parts.push(body);

        const head = MeshBuilder.CreateSphere('panda-head', { diameter: 0.6 }, scene);
        head.position = new Vector3(0, 0.45, 0.35);
        head.material = headMat;
        head.parent = root;
        parts.push(head);

        const earLeft = MeshBuilder.CreateSphere('panda-ear-left', { diameter: 0.25 }, scene);
        earLeft.position = new Vector3(-0.25, 0.8, 0.15);
        earLeft.material = accentMat;
        earLeft.parent = root;
        parts.push(earLeft);

        const earRight = earLeft.clone('panda-ear-right');
        if (earRight) {
          earRight.position.x = 0.25;
          earRight.parent = root;
          parts.push(earRight as Mesh);
        }

        return parts;
      },
    },
    {
      id: 'npc-1',
      ability: { type: 'pig_tail', label: 'Tail Whip' },
      createVisual: (root) => {
        const parts: Mesh[] = [];
        const bodyMat = makeMaterial('pig-body-mat', new Color3(0.98, 0.69, 0.73));
        const accentMat = makeMaterial('pig-accent-mat', new Color3(0.9, 0.5, 0.55));

        const body = MeshBuilder.CreateSphere('pig-body', { diameter: 1.0 }, scene);
        body.scaling = new Vector3(1.05, 0.65, 1.3);
        body.position = new Vector3(0, -0.1, 0);
        body.material = bodyMat;
        body.parent = root;
        parts.push(body);

        const head = MeshBuilder.CreateSphere('pig-head', { diameter: 0.55 }, scene);
        head.position = new Vector3(0, 0.25, 0.55);
        head.material = bodyMat;
        head.parent = root;
        parts.push(head);

        const snout = MeshBuilder.CreateCylinder('pig-snout', { diameter: 0.28, height: 0.25 }, scene);
        snout.rotation.x = Math.PI / 2;
        snout.position = new Vector3(0, 0.2, 0.85);
        snout.material = accentMat;
        snout.parent = root;
        parts.push(snout as Mesh);

        return parts;
      },
    },
    {
      id: 'npc-2',
      ability: { type: 'dolphin_wave', label: 'Wave Dash' },
      createVisual: (root) => {
        const parts: Mesh[] = [];
        const bodyMat = makeMaterial('dolphin-body-mat', new Color3(0.48, 0.72, 0.93), new Color3(0.3, 0.6, 0.9));

        const body = MeshBuilder.CreateSphere('dolphin-body', { diameter: 1.0 }, scene);
        body.scaling = new Vector3(0.6, 0.45, 1.8);
        body.position = new Vector3(0, 0.05, 0);
        body.material = bodyMat;
        body.parent = root;
        parts.push(body);

        const dorsal = MeshBuilder.CreateBox('dolphin-dorsal', { width: 0.15, height: 0.35, depth: 0.4 }, scene);
        dorsal.position = new Vector3(0, 0.35, -0.2);
        dorsal.material = bodyMat;
        dorsal.parent = root;
        parts.push(dorsal);

        return parts;
      },
    },
    {
      id: 'npc-3',
      ability: { type: 'axolotl_glow', label: 'Glow Burst' },
      createVisual: (root) => {
        const parts: Mesh[] = [];
        const bodyMat = makeMaterial('axolotl-body-mat', new Color3(0.98, 0.74, 0.83), new Color3(0.92, 0.5, 0.7));

        const body = MeshBuilder.CreateSphere('axolotl-body', { diameter: 0.95 }, scene);
        body.scaling = new Vector3(0.7, 0.5, 1.6);
        body.position = new Vector3(0, 0, 0);
        body.material = bodyMat;
        body.parent = root;
        parts.push(body);

        const frillMat = makeMaterial('axolotl-frill-mat', new Color3(0.98, 0.54, 0.72));
        const frillLeft = MeshBuilder.CreateBox('axolotl-frill-left', { width: 0.1, height: 0.45, depth: 1.1 }, scene);
        frillLeft.position = new Vector3(-0.35, 0.15, 0);
        frillLeft.rotation.z = Math.PI / 8;
        frillLeft.material = frillMat;
        frillLeft.parent = root;
        parts.push(frillLeft);

        const frillRight = frillLeft.clone('axolotl-frill-right');
        if (frillRight) {
          frillRight.position.x = 0.35;
          frillRight.rotation.z = -Math.PI / 8;
          frillRight.parent = root;
          parts.push(frillRight as Mesh);
        }

        return parts;
      },
    },
    {
      id: 'npc-4',
      ability: { type: 'starfish_carry', label: 'Star Carry' },
      createVisual: (root) => {
        const parts: Mesh[] = [];
        const bodyMat = makeMaterial('starfish-body-mat', new Color3(0.93, 0.56, 0.78), new Color3(0.93, 0.35, 0.6));

        const arm1 = MeshBuilder.CreateBox('starfish-arm-1', { width: 1.4, height: 0.15, depth: 0.3 }, scene);
        arm1.position = new Vector3(0, 0, 0);
        arm1.material = bodyMat;
        arm1.parent = root;
        parts.push(arm1);

        const arm2 = MeshBuilder.CreateBox('starfish-arm-2', { width: 1.4, height: 0.15, depth: 0.3 }, scene);
        arm2.rotation.y = Math.PI / 2;
        arm2.material = bodyMat;
        arm2.parent = root;
        parts.push(arm2);

        const arm3 = MeshBuilder.CreateBox('starfish-arm-3', { width: 1.2, height: 0.15, depth: 0.3 }, scene);
        arm3.rotation.y = Math.PI / 4;
        arm3.material = bodyMat;
        arm3.parent = root;
        parts.push(arm3);

        return parts;
      },
    },
  ];

  const abilityDefinitions: Record<string, AbilityDefinition> = {};
  const specById = new Map<string, AnimalSpec>();
  animalSpecs.forEach((spec) => {
    abilityDefinitions[spec.id] = spec.ability;
    specById.set(spec.id, spec);
  });

  const animalRoots = new Map<string, TransformNode>();

  const attachAnimalVisual = (
    spec: AnimalSpec,
    parentMesh: AbstractMesh,
  ): { root: TransformNode; visuals: Mesh[] } => {
    const root = new TransformNode(`${spec.id}-visual-root`, scene);
    root.parent = parentMesh;
    root.position = Vector3.Zero();
    const visuals = spec.createVisual(root);
    return { root, visuals };
  };

  const playerController = createPlayerController(runnerAnchor, {
    totalLaps: TOTAL_LAPS,
    animationGroups: playerAnimationGroups,
    onAbilityRequest: () => {
      if (isPaused || raceFinished) {
        return;
      }
      abilitySystem?.handlePlayerActivation();
    },
  });

  const npcManager = createRaceNpcManager(scene, {});

  const activeVfx: Array<{ meshes: Mesh[]; timer: number }> = [];

  const bambooMaterial = new StandardMaterial('bamboo-snare-mat', scene);
  bambooMaterial.diffuseColor = new Color3(0.36, 0.68, 0.42);
  bambooMaterial.emissiveColor = new Color3(0.18, 0.42, 0.2);

  const tailMaterial = new StandardMaterial('tail-whip-mat', scene);
  tailMaterial.diffuseColor = new Color3(0.96, 0.62, 0.7);
  tailMaterial.emissiveColor = new Color3(0.86, 0.32, 0.4);

  const waveMaterial = new StandardMaterial('wave-dash-mat', scene);
  waveMaterial.diffuseColor = new Color3(0.5, 0.78, 0.98);
  waveMaterial.emissiveColor = new Color3(0.24, 0.58, 0.92);

  const glowMaterial = new StandardMaterial('axolotl-glow-mat', scene);
  glowMaterial.diffuseColor = new Color3(0.97, 0.76, 0.86);
  glowMaterial.emissiveColor = new Color3(1.0, 0.52, 0.74);

  const starMaterial = new StandardMaterial('starfish-trail-mat', scene);
  starMaterial.diffuseColor = new Color3(0.95, 0.62, 0.82);
  starMaterial.emissiveColor = new Color3(0.93, 0.42, 0.68);

  const registerVfx = (meshes: Mesh[], lifetime: number) => {
    activeVfx.push({ meshes, timer: lifetime });
  };

  const abilityEffects: AbilityEffects = {
    panda_bamboo: (entityId: string) => spawnBambooSnareEffect(entityId),
    pig_tail: (entityId: string) => spawnTailWhipEffect(entityId),
    dolphin_wave: (entityId: string) => spawnWaveDashEffect(entityId),
    axolotl_glow: (entityId: string) => spawnGlowBurstEffect(entityId),
    starfish_carry: (entityId: string) => spawnStarCarryEffect(entityId),
  };

  abilitySystem = createAbilitySystem(playerController, npcManager, hud, abilityDefinitions, abilityEffects);

  const npcHighlightMeshes = new Map<string, Mesh>();

  const playerSpec = specById.get('player');
  if (playerSpec) {
    const { root, visuals } = attachAnimalVisual(playerSpec, runnerAnchor);
    animalRoots.set('player', root);
    playerVisualMeshes.push(...visuals);
  }

  npcManager.getRacers().forEach((npc) => {
    const spec = specById.get(npc.id);
    if (!spec) {
      return;
    }
    const { root, visuals } = attachAnimalVisual(spec, npc.mesh);
    animalRoots.set(npc.id, root);
    npc.mesh.isVisible = false;
    npc.mesh.visibility = 0;
    if (visuals.length > 0) {
      npcHighlightMeshes.set(npc.id, visuals[0]);
    }
  });

  const countdownStart = performance.now();
  let countdownComplete = false;
  let raceStarted = false;
  let previousUpdate = performance.now();
  let currentLapStart = performance.now();
  let previousLap = 1;
  let lastLapDuration: number | null = null;
  let lastCountdownSecond = 0;
  let bestLapMs: number | null = null;
  let raceStartTime = performance.now();
  let raceFinished = false;
  let isPaused = false;

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' || event.key === 'Esc' || event.key.toLowerCase() === 'p') {
      isPaused = !isPaused;
      hud.setPaused(isPaused);
      playerController.setRaceState(!isPaused && raceStarted);
      if (isPaused) {
        previousUpdate = performance.now();
      } else {
        previousUpdate = performance.now();
      }
    }
  };

  window.addEventListener('keydown', handleKeyDown);

  scene.onBeforeRenderObservable.add(() => {
    const now = performance.now();

    if (!countdownComplete) {
      const elapsed = now - countdownStart;
      const remaining = COUNTDOWN_MS - elapsed;

      if (remaining > 0) {
        const seconds = Math.ceil(remaining / 1000);
        hud.setCountdown(seconds.toString());
        if (seconds !== lastCountdownSecond) {
          playCountdownTick();
          lastCountdownSecond = seconds;
        }
        previousUpdate = now;
        return;
      }

      if (elapsed < COUNTDOWN_MS + START_BANNER_DURATION_MS) {
        hud.setCountdown('START!');
        if (lastCountdownSecond !== -1) {
          playRaceStart();
          lastCountdownSecond = -1;
        }
        return;
      }

      countdownComplete = true;
      hud.setCountdown('');
    }

    if (!raceStarted) {
      raceStarted = true;
      npcManager.startRace();
      playerController.setRaceState(true);
      previousUpdate = now;
      currentLapStart = now;
      previousLap = 1;
      lastLapDuration = null;
      bestLapMs = null;
      raceStartTime = now;
      raceFinished = false;
      hud.hideRaceSummary();
    }

    if (isPaused) {
      previousUpdate = now;
      return;
    }

    const deltaSeconds = (now - previousUpdate) / 1000;
    previousUpdate = now;

    playerController.update(deltaSeconds);
    npcManager.update();

    const playerLap = playerController.getLap();
    hud.setLap(playerLap, TOTAL_LAPS);
    hud.setSpeed(playerController.getCurrentSpeed());
    hud.setSlowdownActive(playerController.isSlowdownActive());

    if (playerLap > previousLap && playerLap <= TOTAL_LAPS) {
      lastLapDuration = now - currentLapStart;
      currentLapStart = now;
      previousLap = playerLap;
      if (bestLapMs === null || lastLapDuration < bestLapMs) {
        bestLapMs = lastLapDuration;
      }
    }

    hud.setLapTimes(now - currentLapStart, lastLapDuration);

    const playerDistance = playerController.getDistance();
    const npcSnapshot = npcManager.getRacers();
    const place = 1 + npcSnapshot.filter((npc) => npc.distance > playerDistance).length;
    hud.setPosition(place, npcSnapshot.length + 1);

    const minimapEntities: MinimapEntity[] = [
      {
        id: 'player',
        normalizedX: runnerAnchor.position.x / (TRACK_WIDTH * 0.5),
        normalizedZ: runnerAnchor.position.z / (TRACK_LENGTH * 0.5),
        isPlayer: true,
      },
      ...npcSnapshot.map((npc) => ({
        id: npc.id,
        normalizedX: npc.mesh.position.x / (TRACK_WIDTH * 0.5),
        normalizedZ: npc.mesh.position.z / (TRACK_LENGTH * 0.5),
        isPlayer: false,
      })),
    ];
    hud.setMinimapEntities(minimapEntities);

    if (!raceFinished) {
      itemManager.update(
        now,
        [
          { id: 'player', mesh: runnerAnchor },
          ...npcSnapshot.map((npc) => ({ id: npc.id, mesh: npc.mesh })),
        ],
        (event) => abilitySystem.handlePickup(event.entityId, now),
      );

      abilitySystem.update(now);
    }

    if (!raceFinished && playerDistance >= TRACK_LENGTH * TOTAL_LAPS) {
      raceFinished = true;
      const totalTime = now - raceStartTime;
      const finalPlace = place;
      hud.showRaceSummary({
        finalPosition: finalPlace,
        totalRacers: npcSnapshot.length + 1,
        totalTimeMs: totalTime,
        bestLapMs,
      });
    }

    npcSnapshot.forEach((npc) => {
      const dx = npc.mesh.position.x - runnerAnchor.position.x;
      const dz = npc.mesh.position.z - runnerAnchor.position.z;

      if (Math.abs(dx) < COLLISION_X_THRESHOLD && Math.abs(dz) < COLLISION_Z_THRESHOLD) {
        if (playerDistance >= npc.distance) {
          npcManager.applySlowdown(npc.id, NPC_COLLISION_SLOWDOWN.multiplier, NPC_COLLISION_SLOWDOWN.duration);
          const highlightMesh = npcHighlightMeshes.get(npc.id) ?? npc.mesh;
          addCollisionHighlight(highlightMesh);
          spawnCollisionBurst(npc.mesh.position);
          playCollision(now);
        } else {
          playerController.applySlowdown(PLAYER_COLLISION_SLOWDOWN.multiplier, PLAYER_COLLISION_SLOWDOWN.duration);
          playerVisualMeshes.forEach((mesh) => addCollisionHighlight(mesh));
          spawnCollisionBurst(runnerAnchor.position);
          playSlowdown(now);
        }
      }
    });

    for (let i = collisionHighlights.length - 1; i >= 0; i -= 1) {
      const effect = collisionHighlights[i];
      effect.timer -= deltaSeconds;
      if (effect.timer <= 0) {
        highlightLayer.removeMesh(effect.mesh);
        collisionHighlights.splice(i, 1);
      }
    }

    for (let i = collisionParticles.length - 1; i >= 0; i -= 1) {
      const entry = collisionParticles[i];
      entry.timer -= deltaSeconds;
      if (entry.timer <= 0) {
        entry.system.stop();
        entry.system.dispose();
        collisionParticles.splice(i, 1);
      }
    }

    for (let i = activeVfx.length - 1; i >= 0; i -= 1) {
      const effect = activeVfx[i];
      effect.timer -= deltaSeconds;
      if (effect.timer <= 0) {
        effect.meshes.forEach((mesh) => mesh.dispose());
        activeVfx.splice(i, 1);
      }
    }
  });

  scene.onDisposeObservable.add(() => {
    window.removeEventListener('keydown', handleKeyDown);
  });

  return scene;

  function addCollisionHighlight(target: AbstractMesh) {
    if (!target || !(target instanceof Mesh)) {
      return;
    }

    const existing = collisionHighlights.find((entry) => entry.mesh === target);
    if (existing) {
      existing.timer = 0.35;
      return;
    }

    highlightLayer.addMesh(target, new Color3(1, 0.45, 0.2));
    collisionHighlights.push({ mesh: target, timer: 0.35 });
  }

  function spawnCollisionBurst(origin: Vector3) {
    const particleSystem = new ParticleSystem('collision-burst', 80, scene);
    particleSystem.particleTexture = new Texture('/assets/textures/collision.png', scene);
    particleSystem.emitter = origin.clone();
    particleSystem.minEmitBox = new Vector3(-0.4, 0, -0.4);
    particleSystem.maxEmitBox = new Vector3(0.4, 0.4, 0.4);
    particleSystem.minSize = 0.25;
    particleSystem.maxSize = 0.6;
    particleSystem.minLifeTime = 0.25;
    particleSystem.maxLifeTime = 0.45;
    particleSystem.direction1 = new Vector3(-0.5, 1.8, -0.5);
    particleSystem.direction2 = new Vector3(0.5, 2.2, 0.5);
    particleSystem.minEmitPower = 1.5;
    particleSystem.maxEmitPower = 2.4;
    particleSystem.gravity = new Vector3(0, -6, 0);
    particleSystem.disposeOnStop = true;
    particleSystem.manualEmitCount = 60;
    particleSystem.start();
    collisionParticles.push({ system: particleSystem, timer: 0.45 });
  }

  function spawnBambooSnareEffect(entityId: string) {
    const root = animalRoots.get(entityId);
    if (!root) {
      return;
    }

    const origin = root.getAbsolutePosition();
    const meshes: Mesh[] = [];
    const offsets = [-0.9, 0, 0.9];
    offsets.forEach((offset, index) => {
      const bamboo = MeshBuilder.CreateCylinder(`bamboo-snare-${entityId}-${Date.now()}-${index}`, {
        diameter: 0.18,
        height: 2.4,
      });
      bamboo.material = bambooMaterial;
      bamboo.position = new Vector3(origin.x + offset, 1.2, origin.z - 1.3);
      meshes.push(bamboo);
    });

    registerVfx(meshes, 2.6);
  }

  function spawnTailWhipEffect(entityId: string) {
    const root = animalRoots.get(entityId);
    if (!root) {
      return;
    }
    const origin = root.getAbsolutePosition();
    const torus = MeshBuilder.CreateTorus(`tail-whip-${entityId}-${Date.now()}`, {
      diameter: 2.6,
      thickness: 0.2,
    });
    torus.material = tailMaterial;
    torus.position = new Vector3(origin.x, 0.25, origin.z);
    registerVfx([torus], 1.2);
  }

  function spawnWaveDashEffect(entityId: string) {
    const root = animalRoots.get(entityId);
    if (!root) {
      return;
    }
    const origin = root.getAbsolutePosition();
    const ring = MeshBuilder.CreateTorus(`wave-dash-${entityId}-${Date.now()}`, {
      diameter: 2.4,
      thickness: 0.25,
    });
    ring.material = waveMaterial;
    ring.position = new Vector3(origin.x, 0.3, origin.z + 1.1);
    registerVfx([ring], 1.4);
  }

  function spawnGlowBurstEffect(entityId: string) {
    const root = animalRoots.get(entityId);
    if (!root) {
      return;
    }
    const origin = root.getAbsolutePosition();
    const sphere = MeshBuilder.CreateSphere(`axolotl-glow-${entityId}-${Date.now()}`, {
      diameter: 1.6,
    });
    sphere.material = glowMaterial;
    sphere.position = new Vector3(origin.x, origin.y + 0.5, origin.z);
    registerVfx([sphere], 2.0);
  }

  function spawnStarCarryEffect(entityId: string) {
    const root = animalRoots.get(entityId);
    if (!root) {
      return;
    }
    const origin = root.getAbsolutePosition();
    const meshes: Mesh[] = [];
    const offsets = [0, -1.0, -2.0];
    offsets.forEach((offset, index) => {
      const star = MeshBuilder.CreateBox(`star-trail-${entityId}-${Date.now()}-${index}`, {
        size: 0.6,
      });
      star.scaling = new Vector3(1, 0.25, 1);
      star.material = starMaterial;
      star.position = new Vector3(origin.x, 0.3, origin.z + offset);
      meshes.push(star);
    });
    registerVfx(meshes, 2.2);
  }
}
