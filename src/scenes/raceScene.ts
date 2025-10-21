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
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { HighlightLayer } from '@babylonjs/core/Layers/highlightLayer';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { ParticleSystem } from '@babylonjs/core/Particles/particleSystem';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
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
import { TRACK_LENGTH, TRACK_WIDTH, TRACK_RADIUS, generatePathPoints } from '../core/trackPath';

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
  // Bright daylight sky color
  scene.clearColor = new Color4(0.53, 0.81, 0.92, 1); // Light blue sky

  // Create procedural environment texture for realistic sky reflection
  const createEnvironmentTexture = () => {
    const envSize = 512;
    const envTexture = new DynamicTexture('environment-sky', envSize, scene, false);
    const ctx = envTexture.getContext();

    // Create gradient sky - lighter at top, darker at bottom
    const gradient = ctx.createLinearGradient(0, 0, 0, envSize);
    gradient.addColorStop(0, '#4A90E2'); // Bright blue sky
    gradient.addColorStop(0.5, '#7CB5E8'); // Mid blue
    gradient.addColorStop(1, '#B8D8F0'); // Horizon light blue

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, envSize, envSize);

    // Add clouds using arcs (ellipse not available in all contexts)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
    for (let i = 0; i < 20; i++) {
      const x = Math.random() * envSize;
      const y = Math.random() * envSize * 0.6; // Upper portion
      const radius = 30 + Math.random() * 50;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    envTexture.update();
    return envTexture;
  };

  const environmentTexture = createEnvironmentTexture();
  scene.environmentTexture = environmentTexture;
  scene.environmentIntensity = 0.6;

  // Lighting - Enhanced for realistic daylight rendering
  const hemi = new HemisphericLight('ambient-light', new Vector3(0.5, 1, 0.5), scene);
  hemi.intensity = 0.8; // Brighter for daylight
  hemi.groundColor = new Color3(0.4, 0.5, 0.4); // Grass-reflected light
  hemi.specular = new Color3(0.1, 0.1, 0.1); // Subtle specular from sky

  // Main directional light with shadows (sun)
  const sun = new DirectionalLight('sun', new Vector3(-1, -2, -1), scene);
  sun.position = new Vector3(20, 40, 20);
  sun.intensity = 1.5; // Brighter sunlight
  sun.shadowMinZ = 1;
  sun.shadowMaxZ = 100;
  sun.diffuse = new Color3(1, 0.98, 0.95); // Warm sunlight color
  sun.specular = new Color3(1, 1, 0.98); // Bright sun specular

  // Shadow generator for realistic depth
  const shadowGenerator = new ShadowGenerator(2048, sun);
  shadowGenerator.useBlurExponentialShadowMap = true;
  shadowGenerator.blurKernel = 32;
  shadowGenerator.depthScale = 50;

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

  // Create procedural texture for realistic running track surface
  const createTrackTexture = () => {
    const textureSize = 1024;
    const texture = new DynamicTexture('track-texture', textureSize, scene, false);
    const ctx = texture.getContext();

    // Base track color - deep red-orange rubber
    ctx.fillStyle = '#C8331E';
    ctx.fillRect(0, 0, textureSize, textureSize);

    // Add rubber grain texture
    for (let i = 0; i < 8000; i++) {
      const x = Math.random() * textureSize;
      const y = Math.random() * textureSize;
      const brightness = 0.85 + Math.random() * 0.15;
      ctx.fillStyle = `rgba(${200 * brightness}, ${51 * brightness}, ${30 * brightness}, 0.6)`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Add fine noise for rubber texture
    for (let i = 0; i < 15000; i++) {
      const x = Math.random() * textureSize;
      const y = Math.random() * textureSize;
      const alpha = Math.random() * 0.3;
      ctx.fillStyle = `rgba(180, 40, 25, ${alpha})`;
      ctx.fillRect(x, y, 1, 1);
    }

    texture.update();
    return texture;
  };

  // Create procedural bump map for track surface detail
  const createTrackBumpMap = () => {
    const bumpSize = 512;
    const bumpTexture = new DynamicTexture('track-bump', bumpSize, scene, false);
    const ctx = bumpTexture.getContext();

    // Gray base
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, bumpSize, bumpSize);

    // Add subtle bumps (rubber granules)
    for (let i = 0; i < 3000; i++) {
      const x = Math.random() * bumpSize;
      const y = Math.random() * bumpSize;
      const size = 1 + Math.random() * 3;
      const intensity = 128 + Math.random() * 30;
      ctx.fillStyle = `rgb(${intensity}, ${intensity}, ${intensity})`;
      ctx.beginPath();
      ctx.arc(x, y, size, 0, Math.PI * 2);
      ctx.fill();
    }

    bumpTexture.update();
    return bumpTexture;
  };

  // Create realistic PBR track material
  const trackMaterial = new PBRMaterial('track-material', scene);
  const trackTexture = createTrackTexture();
  trackTexture.uScale = 8;
  trackTexture.vScale = 8;
  trackMaterial.albedoTexture = trackTexture;
  trackMaterial.albedoColor = new Color3(1, 1, 1); // Let texture control color

  const trackBump = createTrackBumpMap();
  trackBump.uScale = 8;
  trackBump.vScale = 8;
  trackMaterial.bumpTexture = trackBump;
  trackMaterial.bumpTexture.level = 0.5; // Subtle bump

  trackMaterial.metallic = 0.0;
  trackMaterial.roughness = 0.95; // Very matte rubber surface
  trackMaterial.microSurface = 0.92;
  trackMaterial.backFaceCulling = false;
  trackMaterial.useAmbientOcclusionFromMetallicTextureRed = true;

  // Enable specular anti-aliasing for smoother appearance
  trackMaterial.enableSpecularAntiAliasing = true;

  track.material = trackMaterial;
  track.receiveShadows = true;

  // Add start/finish line
  const startLineWidth = TRACK_WIDTH;
  const startLine = MeshBuilder.CreateBox('start-line', {
    width: startLineWidth,
    height: 0.01,
    depth: 0.8,
  }, scene);
  
  const startLineMat = new PBRMaterial('start-line-mat', scene);
  startLineMat.albedoColor = Color3.White();
  startLineMat.metallic = 0.0;
  startLineMat.roughness = 0.85;
  startLineMat.emissiveColor = new Color3(0.2, 0.2, 0.2);
  startLine.material = startLineMat;
  startLine.position = new Vector3(TRACK_RADIUS, 0.01, 0);
  startLine.receiveShadows = true;

  // Enhanced lane lines with better visibility
  const laneWidth = TRACK_WIDTH / LANE_COUNT;
  for (let i = 1; i < LANE_COUNT; i += 1) {
    const laneOffset = -TRACK_WIDTH / 2 + laneWidth * i;
    const lanePoints = generatePathPoints(laneOffset, 200);
    
    // Create tube instead of lines for better visibility
    const laneLine = MeshBuilder.CreateTube(`lane-${i}`, {
      path: lanePoints,
      radius: 0.04,
      tessellation: 8,
      cap: Mesh.CAP_ALL,
    }, scene);
    
    const laneLineMat = new PBRMaterial(`lane-line-mat-${i}`, scene);
    laneLineMat.albedoColor = Color3.White();
    laneLineMat.metallic = 0.0;
    laneLineMat.roughness = 0.7;
    laneLineMat.emissiveColor = new Color3(0.3, 0.3, 0.35);
    laneLine.material = laneLineMat;
    laneLine.position.y = 0.01;
    laneLine.receiveShadows = true;
  }

  // Track walls to prevent shortcuts.
  const WALL_HEIGHT = 2.5;
  const WALL_SEGMENTS = 200;

  // Create procedural wall texture
  const createWallTexture = () => {
    const wallTexSize = 512;
    const wallTex = new DynamicTexture('wall-texture', wallTexSize, scene, false);
    const ctx = wallTex.getContext();

    // Base red color
    ctx.fillStyle = '#F24D3E';
    ctx.fillRect(0, 0, wallTexSize, wallTexSize);

    // Add panel lines (vertical segments)
    ctx.strokeStyle = '#D43D30';
    ctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const x = (i / 8) * wallTexSize;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, wallTexSize);
      ctx.stroke();
    }

    // Add horizontal reinforcement lines
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const y = (i / 4) * wallTexSize;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(wallTexSize, y);
      ctx.stroke();
    }

    // Add texture variation
    for (let i = 0; i < 2000; i++) {
      const x = Math.random() * wallTexSize;
      const y = Math.random() * wallTexSize;
      const alpha = Math.random() * 0.15;
      ctx.fillStyle = `rgba(220, 60, 50, ${alpha})`;
      ctx.fillRect(x, y, 2, 2);
    }

    wallTex.update();
    return wallTex;
  };

  // Enhanced wall material - safety barrier appearance
  const wallMaterial = new PBRMaterial('wall-material', scene);
  const wallTexture = createWallTexture();
  wallTexture.uScale = 2;
  wallTexture.vScale = 1;
  wallMaterial.albedoTexture = wallTexture;
  wallMaterial.albedoColor = new Color3(1, 1, 1);
  wallMaterial.metallic = 0.15; // Slight metallic sheen
  wallMaterial.roughness = 0.65;
  wallMaterial.environmentIntensity = 0.4;
  wallMaterial.enableSpecularAntiAliasing = true;
  
  // Add wall stripe pattern (white top edge)
  const wallStripeMat = new PBRMaterial('wall-stripe-mat', scene);
  wallStripeMat.albedoColor = Color3.White();
  wallStripeMat.metallic = 0.0;
  wallStripeMat.roughness = 0.5;
  wallStripeMat.emissiveColor = new Color3(0.2, 0.2, 0.2);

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
  innerWall.receiveShadows = true;
  
  // White stripe on top of inner wall
  const innerStripePoints = generatePathPoints(innerWallOffset, WALL_SEGMENTS);
  const innerStripe = MeshBuilder.CreateTube('inner-wall-stripe', {
    path: innerStripePoints.map(p => new Vector3(p.x, WALL_HEIGHT - 0.1, p.z)),
    radius: 0.12,
    tessellation: 8,
    cap: Mesh.CAP_ALL,
  }, scene);
  innerStripe.material = wallStripeMat;
  innerStripe.receiveShadows = true;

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
  outerWall.receiveShadows = true;
  
  // White stripe on top of outer wall
  const outerStripePoints = generatePathPoints(outerWallOffset, WALL_SEGMENTS);
  const outerStripe = MeshBuilder.CreateTube('outer-wall-stripe', {
    path: outerStripePoints.map(p => new Vector3(p.x, WALL_HEIGHT - 0.1, p.z)),
    radius: 0.12,
    tessellation: 8,
    cap: Mesh.CAP_ALL,
  }, scene);
  outerStripe.material = wallStripeMat;
  outerStripe.receiveShadows = true;

  // Create procedural grass texture
  const createGrassTexture = () => {
    const grassSize = 1024;
    const grassTex = new DynamicTexture('grass-texture', grassSize, scene, false);
    const ctx = grassTex.getContext();

    // Base grass colors
    const grassColors = ['#2D5016', '#3A6B1E', '#2F5418', '#356020', '#2B4E14'];

    // Fill with base green
    ctx.fillStyle = grassColors[0];
    ctx.fillRect(0, 0, grassSize, grassSize);

    // Add grass blade texture
    for (let i = 0; i < 25000; i++) {
      const x = Math.random() * grassSize;
      const y = Math.random() * grassSize;
      const color = grassColors[Math.floor(Math.random() * grassColors.length)];
      ctx.fillStyle = color;

      // Draw small vertical lines for grass blades
      const bladeHeight = 2 + Math.random() * 6;
      ctx.fillRect(x, y, 1, bladeHeight);
    }

    // Add darker patches
    for (let i = 0; i < 50; i++) {
      const x = Math.random() * grassSize;
      const y = Math.random() * grassSize;
      const radius = 20 + Math.random() * 60;
      ctx.fillStyle = 'rgba(30, 50, 15, 0.3)';
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    grassTex.update();
    return grassTex;
  };

  // Add environment ground outside track
  const groundRadius = TRACK_RADIUS + TRACK_WIDTH + 15;
  const ground = MeshBuilder.CreateDisc('ground', {
    radius: groundRadius,
    tessellation: 64,
  }, scene);
  ground.rotation.x = Math.PI / 2;
  ground.position.y = -0.05;

  const groundMat = new PBRMaterial('ground-mat', scene);
  const grassTexture = createGrassTexture();
  grassTexture.uScale = 20;
  grassTexture.vScale = 20;
  groundMat.albedoTexture = grassTexture;
  groundMat.albedoColor = new Color3(1, 1, 1);
  groundMat.metallic = 0.0;
  groundMat.roughness = 0.98;
  groundMat.microSurface = 0.85;
  groundMat.enableSpecularAntiAliasing = true;
  ground.material = groundMat;
  ground.receiveShadows = true;

  // Create procedural bleacher/stand texture
  const createStandTexture = () => {
    const standSize = 256;
    const standTex = new DynamicTexture('stand-texture', standSize, scene, false);
    const ctx = standTex.getContext();

    // Base color - metallic structure
    ctx.fillStyle = '#3B4A5A';
    ctx.fillRect(0, 0, standSize, standSize);

    // Add seat rows
    const rowCount = 8;
    const rowHeight = standSize / rowCount;
    for (let i = 0; i < rowCount; i++) {
      const y = i * rowHeight;

      // Alternating seat colors
      if (i % 2 === 0) {
        ctx.fillStyle = '#E74C3C'; // Red seats
      } else {
        ctx.fillStyle = '#3498DB'; // Blue seats
      }

      ctx.fillRect(0, y + 5, standSize, rowHeight - 10);

      // Add seat divisions
      ctx.fillStyle = '#2C3E50';
      for (let j = 0; j < 12; j++) {
        const x = (j / 12) * standSize;
        ctx.fillRect(x, y, 2, rowHeight);
      }
    }

    // Add framework lines
    ctx.strokeStyle = '#2C3E50';
    ctx.lineWidth = 2;
    for (let i = 0; i <= rowCount; i++) {
      const y = i * rowHeight;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(standSize, y);
      ctx.stroke();
    }

    standTex.update();
    return standTex;
  };

  const standTexture = createStandTexture();

  // Add decorative elements - spectator stands on outer side
  const standDistance = TRACK_RADIUS + TRACK_WIDTH / 2 + 3;
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const standX = Math.cos(angle) * standDistance;
    const standZ = Math.sin(angle) * standDistance;

    const stand = MeshBuilder.CreateBox(`stand-${i}`, {
      width: 4,
      height: 2,
      depth: 3,
    }, scene);
    stand.position = new Vector3(standX, 1, standZ);

    // Rotate stand to face track center
    stand.rotation.y = angle + Math.PI / 2;

    const standMat = new PBRMaterial(`stand-mat-${i}`, scene);
    standMat.albedoTexture = standTexture;
    standMat.albedoColor = new Color3(1, 1, 1);
    standMat.metallic = 0.3;
    standMat.roughness = 0.7;
    standMat.enableSpecularAntiAliasing = true;
    stand.material = standMat;
    stand.receiveShadows = true;
    shadowGenerator.addShadowCaster(stand);
  }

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

  const makeMaterial = (name: string, albedo: Color3, metallic: number = 0.0, roughness: number = 0.7, emissive?: Color3) => {
    const mat = new PBRMaterial(name, scene);
    mat.albedoColor = albedo;
    mat.metallic = metallic;
    mat.roughness = roughness;
    mat.emissiveColor = emissive ?? new Color3(0, 0, 0);
    mat.environmentIntensity = 0.5;
    return mat;
  };

  const animalSpecs: AnimalSpec[] = [
    {
      id: 'player',
      ability: { type: 'panda_bamboo', label: 'Bamboo Snare' },
      createVisual: (root) => {
        const parts: Mesh[] = [];
        const bodyMat = makeMaterial('panda-body-mat', new Color3(0.12, 0.12, 0.16), 0.0, 0.8);
        const headMat = makeMaterial('panda-head-mat', new Color3(0.92, 0.92, 0.94), 0.0, 0.6);
        const accentMat = makeMaterial('panda-accent-mat', new Color3(0.1, 0.1, 0.13), 0.0, 0.9);

        // Body - higher subdivision for smoothness
        const body = MeshBuilder.CreateSphere('panda-body', { diameter: 1.1, segments: 32 }, scene);
        body.scaling = new Vector3(0.95, 0.6, 1.25);
        body.position = new Vector3(0, -0.1, 0);
        body.material = bodyMat;
        body.parent = root;
        shadowGenerator.addShadowCaster(body);
        parts.push(body);

        // Head - smooth sphere
        const head = MeshBuilder.CreateSphere('panda-head', { diameter: 0.6, segments: 24 }, scene);
        head.position = new Vector3(0, 0.45, 0.35);
        head.material = headMat;
        head.parent = root;
        shadowGenerator.addShadowCaster(head);
        parts.push(head);

        // Eyes - black patches
        const eyeLeft = MeshBuilder.CreateSphere('panda-eye-left', { diameter: 0.18, segments: 16 }, scene);
        eyeLeft.position = new Vector3(-0.15, 0.5, 0.55);
        eyeLeft.material = accentMat;
        eyeLeft.parent = root;
        shadowGenerator.addShadowCaster(eyeLeft);
        parts.push(eyeLeft);

        const eyeRight = eyeLeft.clone('panda-eye-right');
        if (eyeRight) {
          eyeRight.position.x = 0.15;
          eyeRight.parent = root;
          shadowGenerator.addShadowCaster(eyeRight);
          parts.push(eyeRight as Mesh);
        }

        // Ears
        const earLeft = MeshBuilder.CreateSphere('panda-ear-left', { diameter: 0.25, segments: 16 }, scene);
        earLeft.position = new Vector3(-0.25, 0.8, 0.15);
        earLeft.material = accentMat;
        earLeft.parent = root;
        shadowGenerator.addShadowCaster(earLeft);
        parts.push(earLeft);

        const earRight = earLeft.clone('panda-ear-right');
        if (earRight) {
          earRight.position.x = 0.25;
          earRight.parent = root;
          shadowGenerator.addShadowCaster(earRight);
          parts.push(earRight as Mesh);
        }

        // Limbs for more realistic look
        const limbMat = makeMaterial('panda-limb-mat', new Color3(0.12, 0.12, 0.16), 0.0, 0.85);
        
        // Front legs
        const legFL = MeshBuilder.CreateCylinder('panda-leg-fl', { diameter: 0.22, height: 0.5, tessellation: 16 }, scene);
        legFL.position = new Vector3(-0.3, -0.35, 0.3);
        legFL.material = limbMat;
        legFL.parent = root;
        shadowGenerator.addShadowCaster(legFL);
        parts.push(legFL as Mesh);

        const legFR = legFL.clone('panda-leg-fr');
        if (legFR) {
          legFR.position.x = 0.3;
          legFR.parent = root;
          shadowGenerator.addShadowCaster(legFR);
          parts.push(legFR as Mesh);
        }

        return parts;
      },
    },
    {
      id: 'npc-1',
      ability: { type: 'pig_tail', label: 'Tail Whip' },
      createVisual: (root) => {
        const parts: Mesh[] = [];
        const bodyMat = makeMaterial('pig-body-mat', new Color3(0.98, 0.69, 0.73), 0.0, 0.7);
        const accentMat = makeMaterial('pig-accent-mat', new Color3(0.9, 0.5, 0.55), 0.0, 0.6);

        const body = MeshBuilder.CreateSphere('pig-body', { diameter: 1.0, segments: 32 }, scene);
        body.scaling = new Vector3(1.05, 0.65, 1.3);
        body.position = new Vector3(0, -0.1, 0);
        body.material = bodyMat;
        body.parent = root;
        shadowGenerator.addShadowCaster(body);
        parts.push(body);

        const head = MeshBuilder.CreateSphere('pig-head', { diameter: 0.55, segments: 24 }, scene);
        head.position = new Vector3(0, 0.25, 0.55);
        head.material = bodyMat;
        head.parent = root;
        shadowGenerator.addShadowCaster(head);
        parts.push(head);

        const snout = MeshBuilder.CreateCylinder('pig-snout', { diameter: 0.28, height: 0.25, tessellation: 20 }, scene);
        snout.rotation.x = Math.PI / 2;
        snout.position = new Vector3(0, 0.2, 0.85);
        snout.material = accentMat;
        snout.parent = root;
        shadowGenerator.addShadowCaster(snout);
        parts.push(snout as Mesh);

        // Ears - floppy pig ears
        const earMat = makeMaterial('pig-ear-mat', new Color3(0.98, 0.69, 0.73), 0.0, 0.65);
        const earL = MeshBuilder.CreateBox('pig-ear-l', { width: 0.15, height: 0.35, depth: 0.08 }, scene);
        earL.position = new Vector3(-0.25, 0.55, 0.35);
        earL.rotation.z = -Math.PI / 6;
        earL.material = earMat;
        earL.parent = root;
        shadowGenerator.addShadowCaster(earL);
        parts.push(earL);

        const earR = earL.clone('pig-ear-r');
        if (earR) {
          earR.position.x = 0.25;
          earR.rotation.z = Math.PI / 6;
          earR.parent = root;
          shadowGenerator.addShadowCaster(earR);
          parts.push(earR as Mesh);
        }

        // Legs
        const legMat = makeMaterial('pig-leg-mat', new Color3(0.98, 0.69, 0.73), 0.0, 0.75);
        const legFL = MeshBuilder.CreateCylinder('pig-leg-fl', { diameter: 0.18, height: 0.45, tessellation: 16 }, scene);
        legFL.position = new Vector3(-0.35, -0.35, 0.3);
        legFL.material = legMat;
        legFL.parent = root;
        shadowGenerator.addShadowCaster(legFL);
        parts.push(legFL as Mesh);

        const legFR = legFL.clone('pig-leg-fr');
        if (legFR) {
          legFR.position.x = 0.35;
          legFR.parent = root;
          shadowGenerator.addShadowCaster(legFR);
          parts.push(legFR as Mesh);
        }

        return parts;
      },
    },
    {
      id: 'npc-2',
      ability: { type: 'dolphin_wave', label: 'Wave Dash' },
      createVisual: (root) => {
        const parts: Mesh[] = [];
        const bodyMat = makeMaterial('dolphin-body-mat', new Color3(0.48, 0.72, 0.93), 0.1, 0.4, new Color3(0.1, 0.2, 0.3));

        const body = MeshBuilder.CreateSphere('dolphin-body', { diameter: 1.0, segments: 32 }, scene);
        body.scaling = new Vector3(0.6, 0.45, 1.8);
        body.position = new Vector3(0, 0.05, 0);
        body.material = bodyMat;
        body.parent = root;
        shadowGenerator.addShadowCaster(body);
        parts.push(body);

        // Rostrum (snout/beak)
        const rostrum = MeshBuilder.CreateCylinder('dolphin-rostrum', { diameterTop: 0.12, diameterBottom: 0.18, height: 0.4, tessellation: 16 }, scene);
        rostrum.rotation.x = Math.PI / 2;
        rostrum.position = new Vector3(0, 0.05, 0.95);
        rostrum.material = bodyMat;
        rostrum.parent = root;
        shadowGenerator.addShadowCaster(rostrum);
        parts.push(rostrum as Mesh);

        // Dorsal fin - more realistic shape
        const dorsalMat = makeMaterial('dolphin-dorsal-mat', new Color3(0.45, 0.68, 0.88), 0.05, 0.5);
        const dorsal = MeshBuilder.CreateCylinder('dolphin-dorsal', { diameterTop: 0.05, diameterBottom: 0.25, height: 0.45, tessellation: 16 }, scene);
        dorsal.rotation.z = Math.PI / 2;
        dorsal.position = new Vector3(0, 0.35, -0.1);
        dorsal.material = dorsalMat;
        dorsal.parent = root;
        shadowGenerator.addShadowCaster(dorsal);
        parts.push(dorsal as Mesh);

        // Pectoral fins
        const finL = MeshBuilder.CreateBox('dolphin-fin-l', { width: 0.08, height: 0.4, depth: 0.6 }, scene);
        finL.position = new Vector3(-0.35, -0.05, 0.1);
        finL.rotation.y = -Math.PI / 6;
        finL.rotation.z = -Math.PI / 8;
        finL.material = dorsalMat;
        finL.parent = root;
        shadowGenerator.addShadowCaster(finL);
        parts.push(finL);

        const finR = finL.clone('dolphin-fin-r');
        if (finR) {
          finR.position.x = 0.35;
          finR.rotation.y = Math.PI / 6;
          finR.rotation.z = Math.PI / 8;
          finR.parent = root;
          shadowGenerator.addShadowCaster(finR);
          parts.push(finR as Mesh);
        }

        return parts;
      },
    },
    {
      id: 'npc-3',
      ability: { type: 'axolotl_glow', label: 'Glow Burst' },
      createVisual: (root) => {
        const parts: Mesh[] = [];
        const bodyMat = makeMaterial('axolotl-body-mat', new Color3(0.98, 0.74, 0.83), 0.0, 0.6, new Color3(0.2, 0.1, 0.15));

        const body = MeshBuilder.CreateSphere('axolotl-body', { diameter: 0.95, segments: 32 }, scene);
        body.scaling = new Vector3(0.7, 0.5, 1.6);
        body.position = new Vector3(0, 0, 0);
        body.material = bodyMat;
        body.parent = root;
        shadowGenerator.addShadowCaster(body);
        parts.push(body);

        // Head with gentle smile
        const head = MeshBuilder.CreateSphere('axolotl-head', { diameter: 0.5, segments: 24 }, scene);
        head.position = new Vector3(0, 0.1, 0.65);
        head.material = bodyMat;
        head.parent = root;
        shadowGenerator.addShadowCaster(head);
        parts.push(head);

        // External gills (frills) - iconic axolotl feature
        const frillMat = makeMaterial('axolotl-frill-mat', new Color3(0.98, 0.54, 0.72), 0.0, 0.5);
        
        // Left gills - multiple branches
        const frillL1 = MeshBuilder.CreateCylinder('axolotl-frill-l1', { diameterTop: 0.02, diameterBottom: 0.08, height: 0.5, tessellation: 12 }, scene);
        frillL1.rotation.z = Math.PI / 2.5;
        frillL1.rotation.y = Math.PI / 6;
        frillL1.position = new Vector3(-0.35, 0.2, 0.5);
        frillL1.material = frillMat;
        frillL1.parent = root;
        shadowGenerator.addShadowCaster(frillL1);
        parts.push(frillL1 as Mesh);

        const frillL2 = frillL1.clone('axolotl-frill-l2');
        if (frillL2) {
          frillL2.position.z = 0.6;
          frillL2.rotation.y = 0;
          frillL2.parent = root;
          shadowGenerator.addShadowCaster(frillL2);
          parts.push(frillL2 as Mesh);
        }

        const frillL3 = frillL1.clone('axolotl-frill-l3');
        if (frillL3) {
          frillL3.position.z = 0.7;
          frillL3.rotation.y = -Math.PI / 6;
          frillL3.parent = root;
          shadowGenerator.addShadowCaster(frillL3);
          parts.push(frillL3 as Mesh);
        }

        // Right gills - mirror
        const frillR1 = frillL1.clone('axolotl-frill-r1');
        if (frillR1) {
          frillR1.position.x = 0.35;
          frillR1.rotation.z = -Math.PI / 2.5;
          frillR1.rotation.y = -Math.PI / 6;
          frillR1.parent = root;
          shadowGenerator.addShadowCaster(frillR1);
          parts.push(frillR1 as Mesh);
        }

        const frillR2 = frillL2?.clone('axolotl-frill-r2');
        if (frillR2) {
          frillR2.position.x = 0.35;
          frillR2.rotation.z = -Math.PI / 2.5;
          frillR2.parent = root;
          shadowGenerator.addShadowCaster(frillR2);
          parts.push(frillR2 as Mesh);
        }

        const frillR3 = frillL3?.clone('axolotl-frill-r3');
        if (frillR3) {
          frillR3.position.x = 0.35;
          frillR3.rotation.z = -Math.PI / 2.5;
          frillR3.rotation.y = Math.PI / 6;
          frillR3.parent = root;
          shadowGenerator.addShadowCaster(frillR3);
          parts.push(frillR3 as Mesh);
        }

        // Legs - small and cute
        const legMat = makeMaterial('axolotl-leg-mat', new Color3(0.98, 0.74, 0.83), 0.0, 0.7);
        const legFL = MeshBuilder.CreateCylinder('axolotl-leg-fl', { diameter: 0.12, height: 0.35, tessellation: 12 }, scene);
        legFL.position = new Vector3(-0.25, -0.3, 0.3);
        legFL.material = legMat;
        legFL.parent = root;
        shadowGenerator.addShadowCaster(legFL);
        parts.push(legFL as Mesh);

        const legFR = legFL.clone('axolotl-leg-fr');
        if (legFR) {
          legFR.position.x = 0.25;
          legFR.parent = root;
          shadowGenerator.addShadowCaster(legFR);
          parts.push(legFR as Mesh);
        }

        return parts;
      },
    },
    {
      id: 'npc-4',
      ability: { type: 'starfish_carry', label: 'Star Carry' },
      createVisual: (root) => {
        const parts: Mesh[] = [];
        const bodyMat = makeMaterial('starfish-body-mat', new Color3(0.93, 0.56, 0.78), 0.05, 0.6, new Color3(0.2, 0.1, 0.15));

        // Central body
        const center = MeshBuilder.CreateSphere('starfish-center', { diameter: 0.5, segments: 24 }, scene);
        center.scaling = new Vector3(1, 0.4, 1);
        center.position = new Vector3(0, 0, 0);
        center.material = bodyMat;
        center.parent = root;
        shadowGenerator.addShadowCaster(center);
        parts.push(center);

        // 5 realistic starfish arms with tapering
        const createArm = (name: string, angle: number) => {
          const arm = MeshBuilder.CreateCylinder(name, { 
            diameterTop: 0.15, 
            diameterBottom: 0.35, 
            height: 0.7,
            tessellation: 16 
          }, scene);
          arm.rotation.x = Math.PI / 2;
          arm.rotation.y = angle;
          const armX = Math.cos(angle) * 0.35;
          const armZ = Math.sin(angle) * 0.35;
          arm.position = new Vector3(armX, 0, armZ);
          arm.material = bodyMat;
          arm.parent = root;
          shadowGenerator.addShadowCaster(arm);
          parts.push(arm as Mesh);
        };

        // Create 5 evenly spaced arms
        for (let i = 0; i < 5; i++) {
          const angle = (i * 2 * Math.PI) / 5;
          createArm(`starfish-arm-${i + 1}`, angle);
        }

        // Add texture details - bumps on surface
        const bumpMat = makeMaterial('starfish-bump-mat', new Color3(0.88, 0.48, 0.68), 0.1, 0.7);
        for (let i = 0; i < 8; i++) {
          const bump = MeshBuilder.CreateSphere(`starfish-bump-${i}`, { diameter: 0.08, segments: 8 }, scene);
          const randAngle = Math.random() * Math.PI * 2;
          const randRadius = Math.random() * 0.2;
          bump.position = new Vector3(
            Math.cos(randAngle) * randRadius,
            0.15,
            Math.sin(randAngle) * randRadius
          );
          bump.material = bumpMat;
          bump.parent = root;
          shadowGenerator.addShadowCaster(bump);
          parts.push(bump);
        }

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
