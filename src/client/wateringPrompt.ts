import * as THREE from 'three';
import type { GroveResponse, GroveTree } from '../shared/api';
import { getElement } from './dom';

type WateringPromptOptions = {
  camera: THREE.Camera;
  getTreeScale: (growthScore: number) => number;
  onWater: () => void;
  scene: THREE.Scene;
};

type WateringPromptState = {
  isBlockedByPanel: boolean;
  playerPosition: THREE.Vector3;
  response: GroveResponse | null;
};

export type WateringPromptController = {
  actionButton: HTMLButtonElement;
  markWatered: () => void;
  setWatering: (isWatering: boolean) => void;
  update: (state: WateringPromptState) => void;
  updateMarker: (elapsed: number, state: WateringPromptState) => void;
};

const screenPosition = new THREE.Vector3();

export function createWateringPrompt({
  camera,
  getTreeScale,
  onWater,
  scene,
}: WateringPromptOptions): WateringPromptController {
  const actionButton = getElement<HTMLButtonElement>('#tree-water-action');
  const marker = createWateringMarker();
  scene.add(marker);

  actionButton.addEventListener('click', () => {
    onWater();
  });

  return {
    actionButton,
    markWatered: () => {
      actionButton.classList.remove('watering');
      actionButton.classList.add('watered');
      window.setTimeout(() => {
        actionButton.classList.remove('watered');
      }, 800);
    },
    setWatering: (isWatering) => {
      actionButton.classList.toggle('watering', isWatering);
    },
    update: (state) => {
      updateWaterAction(actionButton, camera, getTreeScale, state);
    },
    updateMarker: (elapsed, state) => {
      updateWateringMarker(marker, elapsed, state);
    },
  };
}

function updateWaterAction(
  actionButton: HTMLButtonElement,
  camera: THREE.Camera,
  getTreeScale: (growthScore: number) => number,
  state: WateringPromptState
): void {
  const ownTree = getOwnTree(state.response);
  const canShow =
    state.response?.player.hasTree === true &&
    state.response.player.canWater &&
    ownTree !== null &&
    !state.isBlockedByPanel;

  actionButton.hidden = !canShow;

  if (!canShow || !ownTree) {
    return;
  }

  const treeScale = getTreeScale(ownTree.growthScore);
  screenPosition.set(
    ownTree.x,
    3.15 + Math.min(ownTree.growthScore, 20) * 0.11 + treeScale * 0.8,
    ownTree.z
  );
  screenPosition.project(camera);

  const isBehindCamera = screenPosition.z < -1 || screenPosition.z > 1;

  if (isBehindCamera) {
    actionButton.hidden = true;
    return;
  }

  const x = (screenPosition.x * 0.5 + 0.5) * window.innerWidth;
  const y = (-screenPosition.y * 0.5 + 0.5) * window.innerHeight;
  actionButton.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
}

function updateWateringMarker(
  marker: THREE.Group,
  elapsed: number,
  state: WateringPromptState
): void {
  const ownTree = getOwnTree(state.response);
  const canShow =
    state.response?.player.hasTree === true &&
    state.response.player.canWater &&
    ownTree !== null &&
    !state.isBlockedByPanel;

  marker.visible = canShow && Math.floor(elapsed / 3) % 2 === 0;

  if (!marker.visible || !ownTree) {
    return;
  }

  const direction = new THREE.Vector3(
    ownTree.x - state.playerPosition.x,
    0,
    ownTree.z - state.playerPosition.z
  );
  const distance = Math.max(1, Math.hypot(direction.x, direction.z));
  marker.position.set(
    state.playerPosition.x + (direction.x / distance) * 2.25,
    2.1 + Math.sin(elapsed * 5.2) * 0.18,
    state.playerPosition.z + (direction.z / distance) * 2.25
  );
  marker.rotation.y = Math.atan2(direction.x, direction.z);
  marker.scale.setScalar(1 + Math.sin(elapsed * 5.2) * 0.08);
}

function getOwnTree(response: GroveResponse | null): GroveTree | null {
  return (
    response?.trees.find((tree) => tree.owner === response.player.username) ?? null
  );
}

function createWateringMarker(): THREE.Group {
  const group = new THREE.Group();
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(0.34, 1.1, 3),
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x1d7aa7,
      emissiveIntensity: 0.35,
      roughness: 0.38,
    })
  );
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.38, 0.045, 8, 28),
    new THREE.MeshStandardMaterial({
      color: 0xbfefff,
      emissive: 0x7dd3fc,
      emissiveIntensity: 0.3,
      roughness: 0.42,
    })
  );

  cone.rotation.x = Math.PI / 2;
  cone.position.z = 0.26;
  ring.rotation.x = Math.PI / 2;
  ring.position.z = -0.28;
  group.add(cone, ring);
  group.visible = false;

  return group;
}
