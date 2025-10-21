import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';

export type PickupEvent = {
  readonly entityId: string;
};

export type RaceEntity = {
  readonly id: string;
  readonly mesh: AbstractMesh;
};

// アイテムは取られるまで場に残る（リスポーンしない）
const COLLISION_X_THRESHOLD = 1.2;
const COLLISION_Z_THRESHOLD = 1.4;

function createItemMaterial(scene: Scene): StandardMaterial {
  const material = new StandardMaterial('item-box-material', scene);
  material.diffuseColor = new Color3(0.42, 0.75, 0.98);
  material.emissiveColor = new Color3(0.23, 0.43, 0.85);
  material.specularColor = Color3.Black();
  return material;
}

type ItemBox = {
  readonly id: string;
  readonly mesh: Mesh;
  collected: boolean; // 取得済みフラグ（リスポーンしない）
};

export type ItemManager = {
  readonly update: (now: number, entities: RaceEntity[], onPickup: (event: PickupEvent) => void) => void;
};

export function createItemManager(scene: Scene): ItemManager {
  const material = createItemMaterial(scene);
  const lanePositions = [-5, -1.5, 1.5, 5];
  const segmentPositions = [-24, -8, 8, 24];
  const itemBoxes: ItemBox[] = [];

  let counter = 0;
  for (const z of segmentPositions) {
    for (const x of lanePositions) {
      const mesh = MeshBuilder.CreateBox(`item-box-${counter}`, { size: 0.9 }, scene);
      mesh.position = new Vector3(x, 0.55, z);
      mesh.material = material;
      mesh.isVisible = true; // 最初から表示
      itemBoxes.push({ id: mesh.name, mesh, collected: false });
      counter += 1;
    }
  }

  return {
    update(_now, entities, onPickup) {
      for (const item of itemBoxes) {
        // 既に取得済みのアイテムはスキップ
        if (item.collected) {
          continue;
        }

        // キャラクターとの衝突判定
        for (const entity of entities) {
          const dx = entity.mesh.position.x - item.mesh.position.x;
          const dz = entity.mesh.position.z - item.mesh.position.z;

          if (Math.abs(dx) < COLLISION_X_THRESHOLD && Math.abs(dz) < COLLISION_Z_THRESHOLD) {
            // アイテムを非表示にして取得済みマーク（リスポーンしない）
            item.mesh.isVisible = false;
            item.collected = true;
            onPickup({ entityId: entity.id });
            break;
          }
        }
      }
    },
  };
}
