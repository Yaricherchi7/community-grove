import * as THREE from 'three';
import { OrderResultStatus, purchase, showToast } from '@devvit/web/client';
import type {
  CommunityMissionProgress,
  CommunityMissions,
  FlexCardResponse,
  GroveCell,
  GroveLeaderboards,
  GroveResponse,
  GroveTree,
  LeaderboardEntry,
  TreeVariantOption,
  TreeVariantId,
  TreeAuraId,
  UserActivityStats,
  ApplyWaterBoostResponse,
  WaterTreeResponse,
} from '../shared/api';
import { TREE_AURAS, TREE_VARIANTS, getTreeTitle } from '../shared/api';
import { getElement } from './dom';
import { createWateringPrompt } from './wateringPrompt';

type TreeInstance = {
  batchIndex: number;
  currentScale: number;
  phase: number;
  targetScale: number;
  tree: GroveTree;
};

type TreeBatch = {
  crown: THREE.InstancedMesh;
  trees: TreeInstance[];
  trunk: THREE.InstancedMesh;
  upperCrown: THREE.InstancedMesh;
};

type AuraBatch = {
  auraId: TreeAuraId;
  mesh: THREE.InstancedMesh;
  trees: TreeInstance[];
};

type TerrainTile = {
  group: THREE.Group;
};

type MovementState = {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  turnLeft: boolean;
  turnRight: boolean;
};

const DEFAULT_CELL_SIZE = 34;
const PLAYER_SPEED = 13;
const DEFAULT_CAMERA_DISTANCE = 9.5;
const MIN_CAMERA_DISTANCE = 6;
const MAX_CAMERA_DISTANCE = 95;
const CAMERA_ZOOM_STEP = 1.18;
const MIN_CAMERA_LOOK_OFFSET = -2;
const MAX_CAMERA_LOOK_OFFSET = 38;
const CAMERA_LOOK_SENSITIVITY = 0.035;
const CELL_LOAD_CHECK_SECONDS = 0.5;
const GROVE_REFRESH_SECONDS = 18;
const PLANT_DISTANCE = 4.4;
const MIN_TREE_SPACING = 4.8;
const PLANTING_ANGLE_STEPS = 16;
const PLANTING_DISTANCE_STEPS = 3;
const RAIN_DROP_COUNT = 420;
const RAIN_FIELD_SIZE = 46;
const RAIN_HEIGHT = 30;
const RAIN_FALL_SPEED = 24;

const canvas = getElement<HTMLCanvasElement>('#bg');
const welcomeLabel = getElement<HTMLParagraphElement>('#welcome-label');
const waterPanel = getElement<HTMLElement>('#water-panel');
const toggleWaterPanelButton =
  getElement<HTMLButtonElement>('#toggle-water-panel');
const waterCollapseIndicator = getElement<HTMLSpanElement>(
  '#water-collapse-indicator'
);
const titleElement = getElement<HTMLElement>('#title');
const statusElement = getElement<HTMLParagraphElement>('#status-text');
const waterButton = getElement<HTMLButtonElement>('#water-button');
const treeCountElement = getElement<HTMLSpanElement>('#tree-count');
const waterCountElement = getElement<HTMLSpanElement>('#water-count');
const topOwnerElement = getElement<HTMLSpanElement>('#top-owner');
const wateringReminder = getElement<HTMLElement>('#watering-reminder');
const wateringReminderTitle = getElement<HTMLSpanElement>(
  '#watering-reminder-title'
);
const wateringReminderButton = getElement<HTMLButtonElement>(
  '#watering-reminder-button'
);
const hudMenuToggle = getElement<HTMLButtonElement>('#hud-menu-toggle');
const hudBoostToggle = getElement<HTMLButtonElement>('#hud-boost-toggle');
const hudFlexToggle = getElement<HTMLButtonElement>('#hud-flex-toggle');
const hudDrawer = getElement<HTMLElement>('#hud-drawer');
const hudDrawerClose = getElement<HTMLButtonElement>('#hud-drawer-close');
const boostPanel = getElement<HTMLElement>('#boost-panel');
const leaderboardListElement =
  getElement<HTMLOListElement>('#leaderboard-list');
const leaderboardTallestTab =
  getElement<HTMLButtonElement>('#leaderboard-tab-tallest');
const leaderboardWeeklyTab =
  getElement<HTMLButtonElement>('#leaderboard-tab-weekly');
const leaderboardStreakTab =
  getElement<HTMLButtonElement>('#leaderboard-tab-streak');
const missionListElement = getElement<HTMLDivElement>('#mission-list');
const rainStatusElement = getElement<HTMLSpanElement>('#rain-status');
const buyWaterBoostButton = getElement<HTMLButtonElement>('#buy-water-boost');
const buyFastWateringButton =
  getElement<HTMLButtonElement>('#buy-fast-watering');
const auraShop = getElement<HTMLElement>('#aura-shop');
const auraShopSelectedElement =
  getElement<HTMLSpanElement>('#aura-shop-selected');
const auraOptionsElement = getElement<HTMLDivElement>('#aura-options');
const flexPanel = getElement<HTMLElement>('#flex-panel');
const copyFlexCardButton = getElement<HTMLButtonElement>('#copy-flex-card');
const flexCardOwnerElement = getElement<HTMLSpanElement>('#flex-card-owner');
const flexCardTitleElement = getElement<HTMLSpanElement>('#flex-card-title');
const flexCardKindElement = getElement<HTMLSpanElement>('#flex-card-kind');
const flexCardGrowthElement = getElement<HTMLElement>('#flex-card-growth');
const flexCardStreakElement = getElement<HTMLElement>('#flex-card-streak');
const flexCardRankElement = getElement<HTMLElement>('#flex-card-rank');
const selectedPanel = getElement<HTMLElement>('#selected-panel');
const closeSelectedButton = getElement<HTMLButtonElement>('#close-selected');
const selectedOwnerElement = getElement<HTMLHeadingElement>('#selected-owner');
const selectedTitleElement = getElement<HTMLParagraphElement>('#selected-title');
const selectedKindElement = getElement<HTMLParagraphElement>('#selected-kind');
const selectedWateringsElement = getElement<HTMLSpanElement>('#selected-waterings');
const selectedPostsElement = getElement<HTMLSpanElement>('#selected-posts');
const selectedCommentsElement = getElement<HTMLSpanElement>('#selected-comments');
const selectedKarmaElement = getElement<HTMLSpanElement>('#selected-karma');
const treePicker = getElement<HTMLElement>('#tree-picker');
const treePickerSelectedElement = getElement<HTMLSpanElement>(
  '#tree-picker-selected'
);
const treeOptionsElement = getElement<HTMLDivElement>('#tree-options');
const zoomOutButton = getElement<HTMLButtonElement>('#zoom-out');
const zoomInButton = getElement<HTMLButtonElement>('#zoom-in');
const zoomLabel = getElement<HTMLSpanElement>('#zoom-label');
const joystick = getElement<HTMLDivElement>('#joystick');
const joystickKnob = getElement<HTMLDivElement>('#joystick-knob');

const clearSkyColor = new THREE.Color(0x9ed5f0);
const rainySkyColor = new THREE.Color(0x7faeba);
const skyColor = clearSkyColor.clone();
const scene = new THREE.Scene();
scene.background = skyColor;
const fog = new THREE.Fog(skyColor, 38, 96);
scene.fog = fog;

const camera = new THREE.PerspectiveCamera(
  62,
  window.innerWidth / window.innerHeight,
  0.1,
  190
);

const renderer = new THREE.WebGLRenderer({ antialias: true, canvas });
renderer.setPixelRatio(Math.min(window.devicePixelRatio ?? 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const clock = new THREE.Clock();
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const treeInstances = new Map<string, TreeInstance>();
const treeBatches: TreeBatch[] = [];
const auraBatches: AuraBatch[] = [];
const terrainTiles = new Map<string, TerrainTile>();
const clickableBatches = new Map<THREE.Object3D, TreeBatch>();
const movement: MovementState = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  turnLeft: false,
  turnRight: false,
};
const playerPosition = new THREE.Vector3(0, 0, 12);
const cameraTarget = new THREE.Vector3();
const forwardVector = new THREE.Vector3();
const rightVector = new THREE.Vector3();
const instanceMatrix = new THREE.Matrix4();
const instancePosition = new THREE.Vector3();
const instanceQuaternion = new THREE.Quaternion();
const instanceScale = new THREE.Vector3();
const plantingSpot = new THREE.Vector3();
const rainPositions = createRainPositions();
const rainPositionAttribute = new THREE.BufferAttribute(rainPositions, 3);
const rainGeometry = new THREE.BufferGeometry();
rainGeometry.setAttribute('position', rainPositionAttribute);
const rainMaterial = new THREE.PointsMaterial({
  color: 0xbfefff,
  opacity: 0.72,
  size: 0.08,
  transparent: true,
});
const rainParticles = new THREE.Points(rainGeometry, rainMaterial);
rainParticles.visible = false;
scene.add(rainParticles);

let activeResponse: GroveResponse | null = null;
let countdownTimer = 0;
let yaw = Math.PI;
let isLooking = false;
let pointerStartX = 0;
let pointerStartY = 0;
let pointerStartTime = 0;
let lastLookX = 0;
let lastLookY = 0;
let joystickPointerId: number | null = null;
let joystickX = 0;
let joystickY = 0;
let knownCellSize = DEFAULT_CELL_SIZE;
let loadedCellKey = '';
let cellLoadTimer = 0;
let groveRefreshTimer = 0;
let groveRequestId = 0;
let selectedTreeVariantId: TreeVariantId = 'oak';
let purchasingTreeVariantId: TreeVariantId | null = null;
let purchasingAuraId: TreeAuraId | null = null;
let equippingAuraId: TreeAuraId | null = null;
let purchasingBoostSku: string | null = null;
let cameraDistance = DEFAULT_CAMERA_DISTANCE;
let cameraLookOffset = 3.2;
let leaderboardMode: 'tallest' | 'weeklyGrowth' | 'bestStreaks' = 'tallest';
let rainVisualMix = 0;
let isRetryingLoad = false;

const ambientLight = new THREE.HemisphereLight(0xe9ffe0, 0x25452a, 1.5);
scene.add(ambientLight);

const sun = new THREE.DirectionalLight(0xfff5ce, 2.6);
sun.position.set(24, 42, 18);
sun.castShadow = true;
sun.shadow.mapSize.set(1536, 1536);
sun.shadow.camera.left = -58;
sun.shadow.camera.right = 58;
sun.shadow.camera.top = 58;
sun.shadow.camera.bottom = -58;
scene.add(sun);

const trunkGeometry = new THREE.CylinderGeometry(0.16, 0.25, 1, 8);
const crownGeometry = new THREE.IcosahedronGeometry(1, 1);
const pineCrownGeometry = new THREE.ConeGeometry(1, 1.8, 8);
const auraGeometry = new THREE.TorusGeometry(1.15, 0.035, 8, 48);
const trunkMaterial = new THREE.MeshStandardMaterial({
  color: 0x6b442d,
  roughness: 0.82,
});
const leafMaterials: readonly [
  THREE.MeshStandardMaterial,
  THREE.MeshStandardMaterial,
  THREE.MeshStandardMaterial,
  THREE.MeshStandardMaterial,
] = [
  new THREE.MeshStandardMaterial({ color: 0x3f8f44, roughness: 0.9 }),
  new THREE.MeshStandardMaterial({ color: 0x65a93f, roughness: 0.9 }),
  new THREE.MeshStandardMaterial({ color: 0x2d7f58, roughness: 0.9 }),
  new THREE.MeshStandardMaterial({ color: 0x86b84c, roughness: 0.9 }),
];
const mapleMaterial = new THREE.MeshStandardMaterial({
  color: 0xc95f35,
  roughness: 0.86,
});
const blossomMaterial = new THREE.MeshStandardMaterial({
  color: 0xffb4c8,
  roughness: 0.86,
});
const goldenMaterial = new THREE.MeshStandardMaterial({
  color: 0xffc857,
  emissive: 0xa65f00,
  emissiveIntensity: 0.18,
  metalness: 0.12,
  roughness: 0.48,
});
const snowyMaterial = new THREE.MeshStandardMaterial({
  color: 0xf4fff4,
  emissive: 0xb5e6ff,
  emissiveIntensity: 0.08,
  roughness: 0.78,
});
const fireflyAuraMaterial = new THREE.MeshStandardMaterial({
  color: 0xffd15a,
  emissive: 0xff9f1c,
  emissiveIntensity: 0.72,
  roughness: 0.5,
  transparent: true,
  opacity: 0.9,
});
const petalAuraMaterial = new THREE.MeshStandardMaterial({
  color: 0xffb4c8,
  emissive: 0xff6aa5,
  emissiveIntensity: 0.52,
  roughness: 0.58,
  transparent: true,
  opacity: 0.86,
});
const moonlightAuraMaterial = new THREE.MeshStandardMaterial({
  color: 0xcde9ff,
  emissive: 0x7dd3fc,
  emissiveIntensity: 0.64,
  roughness: 0.42,
  transparent: true,
  opacity: 0.9,
});

syncTerrain(getNeighborCells({ x: 0, z: 0 }), DEFAULT_CELL_SIZE);

const path = new THREE.Mesh(
  new THREE.RingGeometry(11, 12.4, 128),
  new THREE.MeshStandardMaterial({
    color: 0x9a8058,
    roughness: 0.95,
  })
);
path.rotation.x = -Math.PI / 2;
path.position.y = 0.025;
path.receiveShadow = true;
scene.add(path);

const playerMarker = createPlayerMarker();
scene.add(playerMarker);
const ownTreeMarker = createOwnTreeMarker();
scene.add(ownTreeMarker);
const wateringPrompt = createWateringPrompt({
  camera,
  getTreeScale,
  onWater: () => {
    if (!activeResponse?.player.hasTree || !activeResponse.player.canWater) {
      return;
    }

    wateringPrompt.setWatering(true);
    void waterTree();
  },
  scene,
});

addMeadowDetails();
renderTreePicker();
renderAuraShop();
updateZoomLabel();
setCamera(true);

waterButton.addEventListener('click', () => {
  if (waterButton.dataset.action === 'loading') {
    return;
  }

  if (waterButton.dataset.action === 'retry' || !activeResponse) {
    void loadGrove();
    return;
  }

  void waterTree();
});

toggleWaterPanelButton.addEventListener('click', () => {
  const isCollapsed = waterPanel.classList.toggle('collapsed');
  toggleWaterPanelButton.setAttribute('aria-expanded', String(!isCollapsed));
  waterCollapseIndicator.textContent = isCollapsed ? '+' : '-';
});

closeSelectedButton.addEventListener('click', () => {
  selectedPanel.classList.remove('visible');
  document.body.classList.remove('selected-tree-open');
});

hudMenuToggle.addEventListener('click', () => {
  setHudDrawerOpen(!hudDrawer.classList.contains('open'));
});

hudBoostToggle.addEventListener('click', () => {
  setHudDrawerOpen(true);
  window.requestAnimationFrame(() => {
    boostPanel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
});

hudFlexToggle.addEventListener('click', () => {
  void copyFlexCard();
});

hudDrawerClose.addEventListener('click', () => {
  setHudDrawerOpen(false);
});

leaderboardTallestTab.addEventListener('click', () => {
  setLeaderboardMode('tallest');
});

leaderboardWeeklyTab.addEventListener('click', () => {
  setLeaderboardMode('weeklyGrowth');
});

leaderboardStreakTab.addEventListener('click', () => {
  setLeaderboardMode('bestStreaks');
});

buyWaterBoostButton.addEventListener('click', () => {
  void buyBoostProduct('water_boost_5x');
});

buyFastWateringButton.addEventListener('click', () => {
  void buyBoostProduct('fast_watering_3d');
});

copyFlexCardButton.addEventListener('click', () => {
  void copyFlexCard();
});

zoomOutButton.addEventListener('click', () => {
  zoomCamera(CAMERA_ZOOM_STEP);
});

zoomInButton.addEventListener('click', () => {
  zoomCamera(1 / CAMERA_ZOOM_STEP);
});

wateringReminderButton.addEventListener('click', () => {
  focusOwnTree();
});

canvas.addEventListener('pointerdown', (event) => {
  isLooking = true;
  pointerStartX = event.clientX;
  pointerStartY = event.clientY;
  pointerStartTime = Date.now();
  lastLookX = event.clientX;
  lastLookY = event.clientY;
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener('pointermove', (event) => {
  if (!isLooking) {
    return;
  }

  const deltaX = event.clientX - lastLookX;
  const deltaY = event.clientY - lastLookY;
  yaw -= deltaX * 0.006;
  cameraLookOffset = THREE.MathUtils.clamp(
    cameraLookOffset - deltaY * CAMERA_LOOK_SENSITIVITY,
    MIN_CAMERA_LOOK_OFFSET,
    MAX_CAMERA_LOOK_OFFSET
  );
  lastLookX = event.clientX;
  lastLookY = event.clientY;
});

canvas.addEventListener('pointerup', (event) => {
  const distance = Math.hypot(
    event.clientX - pointerStartX,
    event.clientY - pointerStartY
  );
  const elapsed = Date.now() - pointerStartTime;
  isLooking = false;
  canvas.releasePointerCapture(event.pointerId);

  if (distance < 12 && elapsed < 320) {
    void selectTreeAt(event.clientX, event.clientY);
  }
});

canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    zoomCamera(event.deltaY > 0 ? CAMERA_ZOOM_STEP : 1 / CAMERA_ZOOM_STEP);
  },
  { passive: false }
);

joystick.addEventListener('pointerdown', (event) => {
  joystickPointerId = event.pointerId;
  joystick.setPointerCapture(event.pointerId);
  updateJoystick(event);
});

joystick.addEventListener('pointermove', (event) => {
  if (event.pointerId === joystickPointerId) {
    updateJoystick(event);
  }
});

joystick.addEventListener('pointerup', (event) => {
  if (event.pointerId === joystickPointerId) {
    joystickPointerId = null;
    joystickX = 0;
    joystickY = 0;
    joystickKnob.style.transform = 'translate(-50%, -50%)';
    joystick.releasePointerCapture(event.pointerId);
  }
});

window.addEventListener('keydown', (event) => {
  setMovementKey(event.code, true);
});

window.addEventListener('keyup', (event) => {
  setMovementKey(event.code, false);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

void loadGrove();
animate();

async function loadGrove(): Promise<void> {
  if (isRetryingLoad) {
    return;
  }

  isRetryingLoad = true;
  waterPanel.hidden = false;
  wateringReminder.hidden = true;
  waterButton.disabled = true;
  waterButton.dataset.action = 'loading';
  waterButton.textContent = 'Loading...';
  titleElement.textContent = 'Loading grove';
  statusElement.textContent = 'Checking your tree and the community grove...';

  const requestId = groveRequestId + 1;
  groveRequestId = requestId;

  try {
    const search = new URLSearchParams({
      x: playerPosition.x.toFixed(2),
      z: playerPosition.z.toFixed(2),
    });
    const response = await fetch(`/api/grove?${search.toString()}`);
    const body: unknown = await response.json();

    if (!response.ok) {
      const message = isErrorResponse(body)
        ? body.message
        : `HTTP error ${response.status}`;
      throw new Error(message);
    }

    if (requestId === groveRequestId) {
      renderGrove(body);
    }
  } catch (error) {
    console.error('Could not load grove:', error);
    titleElement.textContent = 'Grove unavailable';
    statusElement.textContent = 'Could not load grove data. Retry before planting or watering.';
    waterButton.dataset.action = 'retry';
    waterButton.textContent = 'Retry loading';
    waterButton.disabled = false;
  } finally {
    isRetryingLoad = false;
  }
}

async function waterTree(): Promise<void> {
  if (activeResponse && !activeResponse.player.hasTree && !isPlantingSpotOpen()) {
    showToast('You cannot plant here. Give the trees a little more room.');
    updatePlantButtonState(activeResponse);
    return;
  }

  waterButton.disabled = true;

  try {
    const spot = getPlantingSpot();
    const response = await fetch('/api/water', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        plantX: spot.x,
        plantZ: spot.z,
        treeVariantId: selectedTreeVariantId,
      }),
    });
    const body: unknown = await response.json();

    if (!response.ok) {
      const message =
        isErrorResponse(body) ? body.message : 'Your tree cannot be watered yet.';
      showToast(message);
      void loadGrove();
      updateHud(activeResponse);
      return;
    }

    if (!isWaterTreeResponse(body)) {
      throw new Error('Unexpected water response');
    }

    renderGrove(body);
    pulseTree(body.wateredTree.owner);
    wateringPrompt.markWatered();
    showToast(body.justPlanted ? 'Your tree is planted.' : 'Your tree grew.');
  } catch (error) {
    console.error('Could not water tree:', error);
    showToast('Could not water your tree.');
    updateHud(activeResponse);
  } finally {
    wateringPrompt.setWatering(false);
  }
}

function renderGrove(response: unknown): void {
  if (!isGroveResponse(response)) {
    throw new Error('Unexpected grove response');
  }

  const wasRaining = activeResponse?.missions.rain.isActive === true;
  activeResponse = response;
  knownCellSize = response.cellSize;
  loadedCellKey = getCellKey(response.centerCell);
  syncTerrain(response.loadedCells, response.cellSize);
  syncTrees(response.trees);
  syncOwnTreeMarker(response);
  updateHud(response);
  renderLeaderboards(response.leaderboards);
  renderMissions(response.missions);
  renderTreePicker();

  if (!wasRaining && response.missions.rain.isActive) {
    showToast('Community rain started. Growth bonus is active.');
  }
}

function syncTrees(trees: GroveTree[]): void {
  const previousTreeInstances = new Map(treeInstances);

  clearTreeBatches();
  clearAuraBatches();
  treeInstances.clear();

  for (const batchTrees of groupTreesByVariant(trees)) {
    if (batchTrees.length === 0) {
      continue;
    }

    const batch = createTreeBatch(batchTrees, previousTreeInstances);
    treeBatches.push(batch);
    scene.add(batch.trunk, batch.crown, batch.upperCrown);
    clickableBatches.set(batch.trunk, batch);
    clickableBatches.set(batch.crown, batch);
    clickableBatches.set(batch.upperCrown, batch);
  }

  syncAuras();
}

function updateHud(response: GroveResponse | null): void {
  if (!response) {
    waterPanel.hidden = false;
    wateringReminder.hidden = true;
    titleElement.textContent = 'Grove unavailable';
    statusElement.textContent = 'Could not load grove data. Retry before planting or watering.';
    waterButton.dataset.action = 'retry';
    waterButton.textContent = 'Retry loading';
    waterButton.disabled = false;
    auraShop.classList.remove('visible');
    flexPanel.classList.remove('visible');
    hudFlexToggle.hidden = true;
    return;
  }

  welcomeLabel.textContent = `u/${response.player.username}`;
  waterPanel.hidden = response.player.hasTree;
  wateringReminder.hidden = !response.player.hasTree;
  titleElement.textContent = 'Plant a tree';
  treePicker.classList.toggle('visible', !response.player.hasTree);
  auraShop.classList.toggle('visible', response.player.hasTree);
  flexPanel.classList.toggle('visible', response.player.hasTree);
  hudFlexToggle.hidden = !response.player.hasTree;
  treeCountElement.textContent = response.stats.treeCount.toString();
  waterCountElement.textContent = response.stats.totalWaterings.toString();
  topOwnerElement.textContent = response.stats.tallestTreeOwner
    ? `u/${response.stats.tallestTreeOwner}`
    : '-';
  renderBoostStore(response);
  renderAuraShop();

  const ownTree = response.trees.find(
    (tree) => tree.owner === response.player.username
  );
  renderFlexCardPreview(response, ownTree ?? null);
  const ownTreeTitle = ownTree ? getTreeTitle(ownTree.growthScore) : null;
  const growthText = ownTree
    ? `${ownTreeTitle?.label}. Watered ${ownTree.waterCount} time${ownTree.waterCount === 1 ? '' : 's'}. Streak ${ownTree.wateringStreak}.`
    : `Choose a tree from Grove, stand on open ground, then plant ${getTreeVariant(selectedTreeVariantId).label}.`;

  if (response.player.hasTree) {
    updateWateringReminder(response, growthText);
    return;
  }

  if (response.player.canWater) {
    statusElement.textContent = growthText;
    waterButton.textContent = `Plant ${getTreeVariant(selectedTreeVariantId).label}`;
    waterButton.dataset.action = 'plant';
    waterButton.disabled = false;
    updatePlantButtonState(response);
    return;
  }

  statusElement.textContent = `${growthText} Next watering in ${formatDuration(
    response.player.msUntilWater
  )}.`;
  waterButton.textContent = `Ready in ${formatDuration(response.player.msUntilWater)}`;
  waterButton.dataset.action = 'cooldown';
  waterButton.disabled = true;
  window.clearTimeout(countdownTimer);
  countdownTimer = window.setTimeout(() => updateCountdown(), 1000);
}

function updateWateringReminder(
  response: GroveResponse,
  growthText: string
): void {
  window.clearTimeout(countdownTimer);

  if (response.player.canWater) {
    wateringReminderTitle.textContent = 'Ready to water';
    wateringReminderButton.textContent = 'Go water it!';
    wateringReminderButton.disabled = false;
    statusElement.textContent = `${growthText} Ready for water.`;
    return;
  }

  const duration = formatDuration(response.player.msUntilWater);
  wateringReminderTitle.textContent = `Next watering in ${duration}`;
  wateringReminderButton.textContent = `Ready in ${duration}`;
  wateringReminderButton.disabled = true;
  countdownTimer = window.setTimeout(() => updateCountdown(), 1000);
}

function setHudDrawerOpen(isOpen: boolean): void {
  hudDrawer.classList.toggle('open', isOpen);
  hudMenuToggle.setAttribute('aria-expanded', String(isOpen));
  hudBoostToggle.setAttribute('aria-expanded', String(isOpen));
  document.body.classList.toggle('hud-menu-open', isOpen);
}

function updatePlantButtonState(response: GroveResponse | null): void {
  if (!response || response.player.hasTree || !response.player.canWater) {
    return;
  }

  const isOpen = isPlantingSpotOpen();
  waterButton.textContent = isOpen
    ? `Plant ${getTreeVariant(selectedTreeVariantId).label}`
    : 'Cannot plant here';
  waterButton.dataset.action = 'plant';
  waterButton.disabled = !isOpen;
}

function renderTreePicker(): void {
  const selectedTreeVariant = getTreeVariant(selectedTreeVariantId);
  treePickerSelectedElement.textContent = `${selectedTreeVariant.label} selected`;
  treeOptionsElement.replaceChildren(
    ...TREE_VARIANTS.map((treeVariant) => {
      const isUnlocked =
        !treeVariant.isPremium ||
        activeResponse?.player.unlockedTreeVariantIds.includes(treeVariant.id);
      const option = document.createElement('button');
      const preview = document.createElement('span');
      const name = document.createElement('span');
      const meta = document.createElement('span');
      const description = document.createElement('span');
      const isPurchasing = purchasingTreeVariantId === treeVariant.id;

      option.type = 'button';
      option.disabled = purchasingTreeVariantId !== null;
      option.className = [
        'tree-option',
        selectedTreeVariantId === treeVariant.id ? 'selected' : '',
        isUnlocked ? '' : 'locked',
      ]
        .filter(Boolean)
        .join(' ');
      preview.className = `tree-option-preview ${treeVariant.id}`;
      name.className = 'tree-option-name';
      name.textContent = treeVariant.label;
      meta.className = 'tree-option-meta';
      meta.textContent = isPurchasing
        ? 'Opening checkout'
        : treeVariant.isPremium
        ? isUnlocked
          ? 'Unlocked'
          : `${treeVariant.priceGold} Gold`
        : 'Free';
      description.className = 'tree-option-desc';
      description.textContent = treeVariant.description;
      option.append(preview, name, meta, description);
      option.addEventListener('click', () => {
        if (isUnlocked) {
          selectedTreeVariantId = treeVariant.id;
          renderTreePicker();
          updatePlantButtonState(activeResponse);
          return;
        }

        if (treeVariant.sku) {
          void buyTreeVariant(treeVariant.id, treeVariant.sku);
        }
      });

      return option;
    })
  );
}

function renderAuraShop(): void {
  const ownTree = getOwnTree();
  const equippedAura = getTreeAura(ownTree?.equippedAuraId ?? 'none');
  const player = activeResponse?.player;

  auraShopSelectedElement.textContent = `${equippedAura.label} equipped`;
  auraOptionsElement.replaceChildren(
    ...TREE_AURAS.map((aura) => {
      const isUnlocked =
        !aura.isPremium || player?.unlockedAuraIds.includes(aura.id) === true;
      const isSelected = ownTree?.equippedAuraId === aura.id;
      const option = document.createElement('button');
      const preview = document.createElement('span');
      const name = document.createElement('span');
      const meta = document.createElement('span');
      const description = document.createElement('span');
      const isBusy = purchasingAuraId === aura.id || equippingAuraId === aura.id;

      option.type = 'button';
      option.disabled =
        !player?.hasTree || purchasingAuraId !== null || equippingAuraId !== null;
      option.className = [
        'aura-option',
        isSelected ? 'selected' : '',
        isUnlocked ? '' : 'locked',
      ]
        .filter(Boolean)
        .join(' ');
      preview.className = `aura-option-preview ${aura.id}`;
      name.className = 'aura-option-name';
      name.textContent = aura.label;
      meta.className = 'aura-option-meta';
      meta.textContent = getAuraOptionMeta(aura.id, isUnlocked, isSelected, isBusy);
      description.className = 'aura-option-desc';
      description.textContent = aura.description;
      option.append(preview, name, meta, description);
      option.addEventListener('click', () => {
        if (isSelected || !activeResponse?.player.hasTree) {
          return;
        }

        if (isUnlocked) {
          void equipTreeAura(aura.id);
          return;
        }

        if (aura.sku) {
          void buyTreeAura(aura.id, aura.sku);
        }
      });

      return option;
    })
  );
}

function getAuraOptionMeta(
  auraId: TreeAuraId,
  isUnlocked: boolean,
  isSelected: boolean,
  isBusy: boolean
): string {
  const aura = getTreeAura(auraId);

  if (isBusy) {
    return isUnlocked ? 'Equipping' : 'Opening checkout';
  }

  if (isSelected) {
    return 'Equipped';
  }

  if (isUnlocked) {
    return 'Equip';
  }

  return aura.priceGold ? `${aura.priceGold} Gold` : 'Free';
}

function renderBoostStore(response: GroveResponse | null): void {
  const canBuyBoost = response?.player.hasTree === true && purchasingBoostSku === null;
  const fastBoostIsActive =
    response?.player.fastWaterUntil !== null &&
    response?.player.fastWaterUntil !== undefined &&
    response.player.fastWaterUntil > Date.now();

  buyWaterBoostButton.disabled = !canBuyBoost;
  buyFastWateringButton.disabled = !canBuyBoost;
  buyWaterBoostButton.querySelector('.boost-price')?.replaceChildren(
    document.createTextNode(
      purchasingBoostSku === 'water_boost_5x'
        ? 'Opening checkout'
        : canBuyBoost
        ? '250 Gold'
        : 'Plant first'
    )
  );
  buyFastWateringButton.querySelector('.boost-price')?.replaceChildren(
    document.createTextNode(
      purchasingBoostSku === 'fast_watering_3d'
        ? 'Opening checkout'
        : fastBoostIsActive
        ? `Active ${formatDuration((response?.player.fastWaterUntil ?? 0) - Date.now())}`
        : canBuyBoost
        ? '500 Gold'
        : 'Plant first'
    )
  );
}

function renderFlexCardPreview(
  response: GroveResponse,
  ownTree: GroveTree | null
): void {
  copyFlexCardButton.disabled = !response.player.hasTree;

  if (!ownTree) {
    flexCardOwnerElement.textContent = 'Plant first';
    flexCardTitleElement.textContent = 'No tree yet';
    flexCardKindElement.textContent = `r/${response.communityName}`;
    flexCardGrowthElement.textContent = '-';
    flexCardStreakElement.textContent = '-';
    flexCardRankElement.textContent = '-';
    return;
  }

  const tallestRank = getPreviewRank(
    response.leaderboards.tallest,
    response.player.username
  );
  const weeklyRank = getPreviewRank(
    response.leaderboards.weeklyGrowth,
    response.player.username
  );
  const strongestRank = weeklyRank ?? tallestRank;

  flexCardOwnerElement.textContent = `u/${ownTree.owner}`;
  flexCardTitleElement.textContent = getTreeTitle(ownTree.growthScore).label;
  flexCardKindElement.textContent = getFlexCardKindText(
    getTreeVariant(ownTree.treeVariantId).label,
    getTreeAura(ownTree.equippedAuraId).label,
    response.communityName
  );
  flexCardGrowthElement.textContent = formatNumber(ownTree.growthScore);
  flexCardStreakElement.textContent = `${ownTree.wateringStreak}x`;
  flexCardRankElement.textContent = strongestRank ? `#${strongestRank}` : 'Flex';
}

async function copyFlexCard(): Promise<void> {
  if (!activeResponse?.player.hasTree) {
    showToast('Plant a tree before flexing it.');
    return;
  }

  try {
    copyFlexCardButton.disabled = true;
    copyFlexCardButton.textContent = 'Rendering';

    const response = await fetch('/api/flex-card');
    const body: unknown = await response.json();

    if (!response.ok) {
      showToast(isErrorResponse(body) ? body.message : 'Could not build your flex card.');
      return;
    }

    if (!isFlexCardResponse(body)) {
      throw new Error('Unexpected flex card response');
    }

    renderCopiedFlexCard(body);

    const flexCardImage = await createFlexCardImage(body);

    if (await copyImageToClipboard(flexCardImage)) {
      showToast('Flex image copied. Paste it into a Reddit post or comment.');
      return;
    }

    if (await copyTextToClipboard(body.shareText)) {
      showToast('Image clipboard was blocked, so I copied the flex text.');
      return;
    }

    showToast('Flex card is ready, but clipboard access was blocked.');
  } catch (error) {
    console.error('Could not copy flex card:', error);
    showToast('Could not copy your flex card.');
  } finally {
    copyFlexCardButton.textContent = 'Copy image';
    copyFlexCardButton.disabled = !activeResponse?.player.hasTree;
  }
}

function renderCopiedFlexCard(flexCard: FlexCardResponse): void {
  const strongestRank = flexCard.weeklyRank ?? flexCard.tallestRank;

  flexCardOwnerElement.textContent = `u/${flexCard.username}`;
  flexCardTitleElement.textContent = flexCard.title;
  flexCardKindElement.textContent = getFlexCardKindText(
    flexCard.treeVariantLabel,
    flexCard.auraLabel,
    flexCard.communityName
  );
  flexCardGrowthElement.textContent = formatNumber(flexCard.growthScore);
  flexCardStreakElement.textContent = `${flexCard.wateringStreak}x`;
  flexCardRankElement.textContent = strongestRank ? `#${strongestRank}` : 'Flex';
}

function getPreviewRank(
  entries: LeaderboardEntry[],
  username: string
): number | null {
  return entries.find((entry) => entry.username === username)?.rank ?? null;
}

function getFlexCardKindText(
  treeVariantLabel: string,
  auraLabel: string | null,
  communityName: string
): string {
  if (!auraLabel || auraLabel === 'No Aura') {
    return `${treeVariantLabel} in r/${communityName}`;
  }

  return `${treeVariantLabel} + ${auraLabel} in r/${communityName}`;
}

function getSelectedTreeKind(tree: GroveTree): string {
  const variantLabel = getTreeVariant(tree.treeVariantId).label;
  const auraLabel = getTreeAura(tree.equippedAuraId).label;

  return auraLabel === 'No Aura' ? variantLabel : `${variantLabel} + ${auraLabel}`;
}

type FlexCardPalette = {
  accent: string;
  aura: string;
  backgroundEnd: string;
  backgroundStart: string;
  leaf: string;
  leafShadow: string;
  trunk: string;
};

async function createFlexCardImage(flexCard: FlexCardResponse): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const width = 1200;
  const height = 675;
  const context2d = canvas.getContext('2d');

  if (!context2d) {
    throw new Error('Could not create flex card canvas');
  }

  canvas.width = width;
  canvas.height = height;

  const palette = getFlexCardPalette(flexCard);
  drawFlexCardBackground(context2d, width, height, palette);
  drawFlexCardTree(context2d, palette, flexCard);
  drawFlexCardText(context2d, flexCard, palette);

  return getCanvasPngBlob(canvas);
}

function drawFlexCardBackground(
  context2d: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: FlexCardPalette
): void {
  const background = context2d.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, palette.backgroundStart);
  background.addColorStop(1, palette.backgroundEnd);
  context2d.fillStyle = background;
  context2d.fillRect(0, 0, width, height);

  context2d.fillStyle = 'rgba(255, 255, 255, 0.08)';
  context2d.beginPath();
  context2d.arc(1040, 120, 230, 0, Math.PI * 2);
  context2d.fill();

  context2d.fillStyle = 'rgba(184, 233, 134, 0.11)';
  context2d.beginPath();
  context2d.arc(160, 650, 330, 0, Math.PI * 2);
  context2d.fill();

  context2d.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  context2d.lineWidth = 3;
  drawRoundedRect(context2d, 42, 42, width - 84, height - 84, 36);
  context2d.stroke();
}

function drawFlexCardTree(
  context2d: CanvasRenderingContext2D,
  palette: FlexCardPalette,
  flexCard: FlexCardResponse
): void {
  const centerX = 850;
  const groundY = 515;
  const auraLabel = flexCard.auraLabel;

  if (auraLabel) {
    context2d.save();
    context2d.strokeStyle = palette.aura;
    context2d.shadowBlur = 30;
    context2d.shadowColor = palette.aura;
    context2d.lineWidth = 10;
    context2d.beginPath();
    context2d.ellipse(centerX, groundY + 18, 178, 42, 0, 0, Math.PI * 2);
    context2d.stroke();
    context2d.restore();
  }

  context2d.fillStyle = 'rgba(0, 0, 0, 0.22)';
  context2d.beginPath();
  context2d.ellipse(centerX, groundY + 28, 190, 38, 0, 0, Math.PI * 2);
  context2d.fill();

  const trunk = context2d.createLinearGradient(centerX - 38, 260, centerX + 38, groundY);
  trunk.addColorStop(0, '#9a6848');
  trunk.addColorStop(1, palette.trunk);
  context2d.fillStyle = trunk;
  drawRoundedRect(context2d, centerX - 34, 278, 68, 238, 22);
  context2d.fill();

  drawFlexLeaf(context2d, centerX - 80, 270, 116, palette.leafShadow);
  drawFlexLeaf(context2d, centerX + 84, 280, 112, palette.leafShadow);
  drawFlexLeaf(context2d, centerX, 210, 142, palette.leaf);
  drawFlexLeaf(context2d, centerX - 8, 342, 120, palette.leaf);
}

function drawFlexLeaf(
  context2d: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string
): void {
  context2d.save();
  context2d.fillStyle = color;
  context2d.shadowBlur = 18;
  context2d.shadowColor = 'rgba(0, 0, 0, 0.24)';
  context2d.beginPath();
  context2d.arc(x, y, radius, 0, Math.PI * 2);
  context2d.fill();
  context2d.restore();
}

function drawFlexCardText(
  context2d: CanvasRenderingContext2D,
  flexCard: FlexCardResponse,
  palette: FlexCardPalette
): void {
  const rankText = flexCard.weeklyRank
    ? `Weekly #${flexCard.weeklyRank}`
    : flexCard.tallestRank
    ? `Tallest #${flexCard.tallestRank}`
    : 'Fresh flex';
  const cosmeticText = flexCard.auraLabel
    ? `${flexCard.treeVariantLabel} + ${flexCard.auraLabel}`
    : flexCard.treeVariantLabel;

  context2d.fillStyle = palette.accent;
  context2d.font = '800 28px Inter, system-ui, sans-serif';
  context2d.fillText(`r/${flexCard.communityName} Community Grove`, 88, 110);

  context2d.fillStyle = '#ffffff';
  context2d.font = '900 74px Inter, system-ui, sans-serif';
  fillClippedText(context2d, `u/${flexCard.username}`, 88, 190, 600);

  context2d.font = '900 52px Inter, system-ui, sans-serif';
  fillClippedText(context2d, flexCard.title, 88, 260, 620);

  context2d.fillStyle = '#d7e8d2';
  context2d.font = '800 30px Inter, system-ui, sans-serif';
  fillClippedText(context2d, cosmeticText, 88, 315, 610);

  drawFlexStatBox(
    context2d,
    88,
    380,
    'Growth',
    formatFlexCardNumber(flexCard.growthScore),
    palette
  );
  drawFlexStatBox(
    context2d,
    282,
    380,
    'Streak',
    `${flexCard.wateringStreak}x`,
    palette
  );
  drawFlexStatBox(context2d, 476, 380, 'Rank', rankText, palette);

  context2d.fillStyle = '#ffffff';
  context2d.font = '900 26px Inter, system-ui, sans-serif';
  context2d.fillText('Come grow yours.', 88, 585);
}

function drawFlexStatBox(
  context2d: CanvasRenderingContext2D,
  x: number,
  y: number,
  label: string,
  value: string,
  palette: FlexCardPalette
): void {
  context2d.fillStyle = 'rgba(7, 18, 13, 0.42)';
  drawRoundedRect(context2d, x, y, 166, 118, 18);
  context2d.fill();

  context2d.fillStyle = palette.accent;
  context2d.font = '800 22px Inter, system-ui, sans-serif';
  context2d.fillText(label.toUpperCase(), x + 18, y + 36);

  context2d.fillStyle = '#ffffff';
  context2d.font = '900 38px Inter, system-ui, sans-serif';
  fillClippedText(context2d, value, x + 18, y + 84, 130);
}

function getFlexCardPalette(flexCard: FlexCardResponse): FlexCardPalette {
  if (flexCard.auraLabel === 'Moonlight Ring') {
    return {
      accent: '#cde9ff',
      aura: '#7dd3fc',
      backgroundEnd: '#162432',
      backgroundStart: '#0a151d',
      leaf: '#d7f3ff',
      leafShadow: '#86cde8',
      trunk: '#4b3b38',
    };
  }

  if (flexCard.auraLabel === 'Petal Glow') {
    return {
      accent: '#ffb4c8',
      aura: '#ff7aa8',
      backgroundEnd: '#2b1726',
      backgroundStart: '#111b13',
      leaf: '#ffb4c8',
      leafShadow: '#c95f85',
      trunk: '#6b442d',
    };
  }

  if (flexCard.auraLabel === 'Firefly Aura') {
    return {
      accent: '#ffd15a',
      aura: '#ffd15a',
      backgroundEnd: '#2d2410',
      backgroundStart: '#07120d',
      leaf: '#65a93f',
      leafShadow: '#3f8f44',
      trunk: '#6b442d',
    };
  }

  return {
    accent: '#b8e986',
    aura: '#b8e986',
    backgroundEnd: '#16321f',
    backgroundStart: '#07120d',
    leaf: '#65a93f',
    leafShadow: '#3f8f44',
    trunk: '#6b442d',
  };
}

function drawRoundedRect(
  context2d: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  context2d.beginPath();
  context2d.moveTo(x + radius, y);
  context2d.lineTo(x + width - radius, y);
  context2d.quadraticCurveTo(x + width, y, x + width, y + radius);
  context2d.lineTo(x + width, y + height - radius);
  context2d.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  context2d.lineTo(x + radius, y + height);
  context2d.quadraticCurveTo(x, y + height, x, y + height - radius);
  context2d.lineTo(x, y + radius);
  context2d.quadraticCurveTo(x, y, x + radius, y);
  context2d.closePath();
}

function fillClippedText(
  context2d: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number
): void {
  if (context2d.measureText(text).width <= maxWidth) {
    context2d.fillText(text, x, y);
    return;
  }

  let clippedText = text;

  while (clippedText.length > 1 && context2d.measureText(`${clippedText}...`).width > maxWidth) {
    clippedText = clippedText.slice(0, -1);
  }

  context2d.fillText(`${clippedText}...`, x, y);
}

function formatFlexCardNumber(value: number): string {
  return new Intl.NumberFormat('en', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

function getCanvasPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
        return;
      }

      reject(new Error('Could not render flex card image'));
    }, 'image/png');
  });
}

async function copyImageToClipboard(blob: Blob): Promise<boolean> {
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
    return false;
  }

  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'image/png': blob,
      }),
    ]);
    return true;
  } catch {
    return false;
  }
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.append(textarea);
    textarea.select();

    const didCopy = document.execCommand('copy');
    textarea.remove();
    return didCopy;
  }
}

function setLeaderboardMode(
  mode: 'tallest' | 'weeklyGrowth' | 'bestStreaks'
): void {
  leaderboardMode = mode;
  updateLeaderboardTabs();

  if (activeResponse) {
    renderLeaderboards(activeResponse.leaderboards);
  }
}

function renderLeaderboards(leaderboards: GroveLeaderboards): void {
  const entries = leaderboards[leaderboardMode];

  updateLeaderboardTabs();

  if (!activeResponse) {
    return;
  }

  if (entries.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'leaderboard-empty';
    empty.textContent = 'No contenders yet.';
    leaderboardListElement.replaceChildren(empty);
    return;
  }

  leaderboardListElement.replaceChildren(
    ...entries.map((entry) => createLeaderboardEntry(entry))
  );
}

function updateLeaderboardTabs(): void {
  leaderboardTallestTab.classList.toggle('active', leaderboardMode === 'tallest');
  leaderboardWeeklyTab.classList.toggle(
    'active',
    leaderboardMode === 'weeklyGrowth'
  );
  leaderboardStreakTab.classList.toggle(
    'active',
    leaderboardMode === 'bestStreaks'
  );
}

function createLeaderboardEntry(entry: LeaderboardEntry): HTMLLIElement {
  const item = document.createElement('li');
  const rank = document.createElement('span');
  const details = document.createElement('span');
  const name = document.createElement('span');
  const meta = document.createElement('span');
  const score = document.createElement('span');

  item.className = 'leaderboard-entry';
  rank.className = 'leaderboard-rank';
  rank.textContent = `#${entry.rank}`;
  details.className = 'leaderboard-details';
  name.className = 'leaderboard-name';
  name.textContent = `u/${entry.username}`;
  meta.className = 'leaderboard-entry-meta';
  meta.textContent =
    leaderboardMode === 'tallest'
      ? getTreeTitle(entry.score).label
      : getTreeVariant(entry.treeVariantId).label;
  score.className = 'leaderboard-score';
  score.textContent = formatLeaderboardScore(entry.score);
  details.append(name, meta);
  item.append(rank, details, score);
  item.addEventListener('click', () => {
    pulseTree(entry.username);
  });

  return item;
}

function formatLeaderboardScore(score: number): string {
  if (leaderboardMode === 'bestStreaks') {
    return `${Math.round(score)}x`;
  }

  const normalizedScore = Number.isInteger(score) ? score : Number(score.toFixed(1));
  return leaderboardMode === 'weeklyGrowth'
    ? `+${formatNumber(normalizedScore)}`
    : formatNumber(normalizedScore);
}

function renderMissions(communityMissions: CommunityMissions): void {
  const { rain } = communityMissions;

  rainStatusElement.classList.toggle('active', rain.isActive);
  rainStatusElement.textContent =
    rain.isActive && rain.endsAt
      ? `Rain ${formatDuration(rain.endsAt - Date.now())}`
      : 'No rain';
  missionListElement.replaceChildren(
    ...communityMissions.missions.map((mission) => createMissionEntry(mission))
  );
}

function createMissionEntry(
  mission: CommunityMissionProgress
): HTMLDivElement {
  const entry = document.createElement('div');
  const row = document.createElement('div');
  const name = document.createElement('span');
  const progress = document.createElement('span');
  const track = document.createElement('div');
  const fill = document.createElement('div');
  const cappedProgress = Math.min(mission.progress, mission.target);
  const progressPercent = (cappedProgress / mission.target) * 100;

  entry.className = 'mission-entry';
  row.className = 'mission-row';
  name.className = 'mission-name';
  name.textContent = mission.label;
  progress.className = 'mission-progress';
  progress.textContent = mission.completed
    ? 'Done'
    : `${formatNumber(cappedProgress)}/${formatNumber(mission.target)}`;
  track.className = 'mission-track';
  fill.className = 'mission-fill';
  fill.style.width = `${progressPercent}%`;
  row.append(name, progress);
  track.append(fill);
  entry.append(row, track);

  return entry;
}

async function buyTreeVariant(
  treeVariantId: TreeVariantId,
  sku: string
): Promise<void> {
  if (!activeResponse) {
    return;
  }

  try {
    purchasingTreeVariantId = treeVariantId;
    renderTreePicker();
    const result = await purchase(sku, {
      treeVariantId,
      username: activeResponse.player.username,
    });

    if (result.status !== OrderResultStatus.STATUS_SUCCESS) {
      showToast(result.errorMessage ?? 'Purchase was not completed.');
      return;
    }

    selectedTreeVariantId = treeVariantId;
    showToast('Premium tree unlocked.');
    await loadGrove();
  } catch (error) {
    console.error('Could not purchase tree:', error);
    showToast('Could not start the purchase.');
  } finally {
    purchasingTreeVariantId = null;
    renderTreePicker();
  }
}

async function buyTreeAura(auraId: TreeAuraId, sku: string): Promise<void> {
  if (!activeResponse?.player.hasTree) {
    showToast('Plant your tree before buying cosmetics.');
    return;
  }

  try {
    purchasingAuraId = auraId;
    renderAuraShop();
    const result = await purchase(sku, {
      treeAuraId: auraId,
      username: activeResponse.player.username,
    });

    if (result.status !== OrderResultStatus.STATUS_SUCCESS) {
      showToast(result.errorMessage ?? 'Purchase was not completed.');
      return;
    }

    showToast('Aura unlocked.');
    await equipTreeAura(auraId);
  } catch (error) {
    console.error('Could not purchase aura:', error);
    showToast('Could not start the cosmetic purchase.');
  } finally {
    purchasingAuraId = null;
    renderAuraShop();
  }
}

async function equipTreeAura(auraId: TreeAuraId): Promise<void> {
  if (!activeResponse?.player.hasTree || equippingAuraId !== null) {
    return;
  }

  try {
    equippingAuraId = auraId;
    renderAuraShop();
    const response = await fetch('/api/cosmetics/aura/equip', {
      body: JSON.stringify({ auraId }),
      headers: {
        'Content-Type': 'application/json',
      },
      method: 'POST',
    });
    const body: unknown = await response.json();

    if (!response.ok) {
      showToast(isErrorResponse(body) ? body.message : 'Could not equip this aura.');
      return;
    }

    if (!isGroveResponse(body)) {
      throw new Error('Unexpected equip aura response');
    }

    renderGrove(body);
    showToast(`${getTreeAura(auraId).label} equipped.`);
  } catch (error) {
    console.error('Could not equip aura:', error);
    showToast('Could not equip this aura.');
  } finally {
    equippingAuraId = null;
    renderAuraShop();
  }
}

async function buyBoostProduct(sku: string): Promise<void> {
  if (!activeResponse?.player.hasTree || purchasingBoostSku !== null) {
    showToast('Plant your tree before buying boosts.');
    return;
  }

  try {
    purchasingBoostSku = sku;
    renderBoostStore(activeResponse);
    const result = await purchase(sku, {
      communityName: activeResponse.communityName,
      username: activeResponse.player.username,
    });

    if (result.status !== OrderResultStatus.STATUS_SUCCESS) {
      showToast(result.errorMessage ?? 'Purchase was not completed.');
      return;
    }

    if (sku === 'water_boost_5x') {
      await applyWaterBoostWithRetry();
      return;
    }

    showToast('Fast Watering is active.');
    await loadGrove();
  } catch (error) {
    console.error('Could not purchase boost:', error);
    showToast('Could not start this boost.');
  } finally {
    purchasingBoostSku = null;
    renderBoostStore(activeResponse);
  }
}

async function applyWaterBoostWithRetry(): Promise<void> {
  const retryDelays = [0, 450, 1100, 2200];

  for (const retryDelay of retryDelays) {
    if (retryDelay > 0) {
      await wait(retryDelay);
    }

    const isApplied = await applyWaterBoost();

    if (isApplied) {
      return;
    }
  }

  showToast('Water Boost purchased. Open Boosts again if it is not applied yet.');
  await loadGrove();
}

async function applyWaterBoost(): Promise<boolean> {
  const response = await fetch('/api/boosts/water/apply', {
    method: 'POST',
  });
  const body: unknown = await response.json();

  if (!response.ok) {
    return false;
  }

  if (!isApplyWaterBoostResponse(body)) {
    throw new Error('Unexpected water boost response');
  }

  renderGrove(body);
  pulseTree(body.wateredTree.owner);
  wateringPrompt.markWatered();
  showToast(`Water Boost applied: ${body.appliedWaterings} waterings.`);
  return true;
}

function wait(delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, delayMs);
  });
}

function updateCountdown(): void {
  if (!activeResponse?.player.nextWaterAt) {
    return;
  }

  const msUntilWater = Math.max(0, activeResponse.player.nextWaterAt - Date.now());
  activeResponse = {
    ...activeResponse,
    player: {
      ...activeResponse.player,
      canWater: msUntilWater === 0,
      msUntilWater,
    },
  };
  updateHud(activeResponse);
}

async function selectTreeAt(clientX: number, clientY: number): Promise<void> {
  pointer.x = (clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);

  const hits = raycaster.intersectObjects([...clickableBatches.keys()], true);
  const firstHit = hits[0];
  const batch = firstHit ? clickableBatches.get(firstHit.object) : undefined;
  const instanceId = firstHit?.instanceId;
  const treeInstance =
    batch && typeof instanceId === 'number' ? batch.trees[instanceId] : undefined;
  const owner = treeInstance?.tree.owner;

  if (!owner) {
    return;
  }

  const visual = treeInstances.get(owner);

  if (!visual) {
    return;
  }

  selectedPanel.classList.add('visible');
  document.body.classList.add('selected-tree-open');
  selectedOwnerElement.textContent = `u/${owner}`;
  selectedTitleElement.textContent = getTreeTitle(visual.tree.growthScore).label;
  selectedKindElement.textContent = `${getSelectedTreeKind(visual.tree)} - ${formatNumber(visual.tree.growthScore)} growth`;
  selectedWateringsElement.textContent = visual.tree.waterCount.toString();
  selectedPostsElement.textContent = '...';
  selectedCommentsElement.textContent = '...';
  selectedKarmaElement.textContent = '...';
  pulseTree(owner);

  try {
    const response = await fetch(`/api/user/${encodeURIComponent(owner)}/stats`);
    const body: unknown = await response.json();

    if (!response.ok || !isUserActivityStats(body)) {
      throw new Error('Unexpected user stats response');
    }

    selectedPostsElement.textContent = body.recentPosts.toString();
    selectedCommentsElement.textContent = body.recentComments.toString();
    selectedKarmaElement.textContent = formatNumber(
      body.postKarma + body.commentKarma
    );
  } catch (error) {
    console.error('Could not load selected user:', error);
    selectedPostsElement.textContent = '-';
    selectedCommentsElement.textContent = '-';
    selectedKarmaElement.textContent = '-';
  }
}

function createPlayerMarker(): THREE.Group {
  const group = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.45, 0.52, 0.26, 24),
    new THREE.MeshStandardMaterial({ color: 0xff6a2a, roughness: 0.55 })
  );
  base.position.y = 0.13;
  base.castShadow = true;
  group.add(base);

  const top = new THREE.Mesh(
    new THREE.SphereGeometry(0.34, 24, 16),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xff6a2a,
      emissiveIntensity: 0.18,
      roughness: 0.45,
    })
  );
  top.position.y = 0.62;
  top.castShadow = true;
  group.add(top);
  return group;
}

function createOwnTreeMarker(): THREE.Group {
  const group = new THREE.Group();
  const arrow = new THREE.Mesh(
    new THREE.ConeGeometry(0.34, 0.78, 3),
    new THREE.MeshStandardMaterial({
      color: 0xfff07a,
      emissive: 0xff8d2a,
      emissiveIntensity: 0.32,
      roughness: 0.42,
    })
  );
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.035, 8, 24),
    new THREE.MeshStandardMaterial({
      color: 0xfff07a,
      emissive: 0xff8d2a,
      emissiveIntensity: 0.22,
      roughness: 0.55,
    })
  );

  arrow.rotation.x = Math.PI;
  halo.rotation.x = Math.PI / 2;
  halo.position.y = 0.36;
  group.add(arrow, halo);
  group.visible = false;
  return group;
}

function addMeadowDetails(): void {
  const stoneMaterial = new THREE.MeshStandardMaterial({
    color: 0x98a38b,
    roughness: 0.96,
  });
  const flowerMaterials = [
    new THREE.MeshStandardMaterial({ color: 0xf8d85a, roughness: 0.8 }),
    new THREE.MeshStandardMaterial({ color: 0xf7f0f5, roughness: 0.8 }),
    new THREE.MeshStandardMaterial({ color: 0xff9d7a, roughness: 0.8 }),
  ];

  for (let index = 0; index < 90; index += 1) {
    const angle = index * 2.399;
    const radius = 5 + ((index * 17) % 45);
    const stone = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.06 + (index % 3) * 0.03, 0),
      stoneMaterial
    );
    stone.position.set(Math.cos(angle) * radius, 0.08, Math.sin(angle) * radius);
    stone.scale.y = 0.35;
    stone.castShadow = true;
    scene.add(stone);
  }

  for (let index = 0; index < 70; index += 1) {
    const angle = index * 3.71;
    const radius = 8 + ((index * 11) % 38);
    const material = flowerMaterials[index % flowerMaterials.length];
    const flower = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), material);
    flower.position.set(Math.cos(angle) * radius, 0.16, Math.sin(angle) * radius);
    scene.add(flower);
  }
}

function clearTreeBatches(): void {
  for (const batch of treeBatches) {
    scene.remove(batch.trunk, batch.crown, batch.upperCrown);
    clickableBatches.delete(batch.trunk);
    clickableBatches.delete(batch.crown);
    clickableBatches.delete(batch.upperCrown);
    batch.trunk.dispose();
    batch.crown.dispose();
    batch.upperCrown.dispose();
  }

  treeBatches.length = 0;
}

function clearAuraBatches(): void {
  for (const batch of auraBatches) {
    scene.remove(batch.mesh);
    batch.mesh.dispose();
  }

  auraBatches.length = 0;
}

function syncAuras(): void {
  const treesByAura = new Map<TreeAuraId, TreeInstance[]>();

  for (const treeInstance of treeInstances.values()) {
    if (treeInstance.tree.equippedAuraId === 'none') {
      continue;
    }

    const auraTrees = treesByAura.get(treeInstance.tree.equippedAuraId) ?? [];
    auraTrees.push(treeInstance);
    treesByAura.set(treeInstance.tree.equippedAuraId, auraTrees);
  }

  for (const [auraId, trees] of treesByAura.entries()) {
    const material = getAuraMaterial(auraId);

    if (!material) {
      continue;
    }

    const mesh = new THREE.InstancedMesh(auraGeometry, material, trees.length);
    const batch = {
      auraId,
      mesh,
      trees,
    };

    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);
    auraBatches.push(batch);
    updateAuraBatch(batch, clock.elapsedTime);
  }
}

function groupTreesByVariant(trees: GroveTree[]): GroveTree[][] {
  const batches = new Map<string, GroveTree[]>();

  for (const tree of trees) {
    const batchKey = `${tree.treeVariantId}:${Math.abs(tree.variant) % 4}`;
    const batch = batches.get(batchKey) ?? [];
    batch.push(tree);
    batches.set(batchKey, batch);
  }

  return [...batches.values()];
}

function createTreeBatch(
  trees: GroveTree[],
  previousTreeInstances: Map<string, TreeInstance>
): TreeBatch {
  const firstTree = trees[0];
  const renderProfile = getTreeRenderProfile(firstTree);
  const trunk = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, trees.length);
  const crown = new THREE.InstancedMesh(
    renderProfile.crownGeometry,
    renderProfile.crownMaterial,
    trees.length
  );
  const upperCrown = new THREE.InstancedMesh(
    renderProfile.upperCrownGeometry,
    renderProfile.upperCrownMaterial,
    trees.length
  );
  const instances = trees.map((tree, batchIndex) => {
    const previousTreeInstance = previousTreeInstances.get(tree.owner);
    const treeInstance: TreeInstance = {
      batchIndex,
      currentScale: previousTreeInstance?.currentScale ?? 0.01,
      phase: getTreePhase(tree),
      targetScale: getTreeScale(tree.growthScore),
      tree,
    };

    treeInstances.set(tree.owner, treeInstance);
    return treeInstance;
  });
  const batch = {
    crown,
    trees: instances,
    trunk,
    upperCrown,
  };

  trunk.castShadow = true;
  crown.castShadow = true;
  upperCrown.castShadow = true;
  trunk.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  crown.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  upperCrown.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  updateTreeBatch(batch, clock.elapsedTime);

  return batch;
}

function getTreeRenderProfile(tree: GroveTree | undefined): {
  crownGeometry: THREE.BufferGeometry;
  crownMaterial: THREE.Material;
  upperCrownGeometry: THREE.BufferGeometry;
  upperCrownMaterial: THREE.Material;
} {
  if (!tree) {
    return {
      crownGeometry,
      crownMaterial: leafMaterials[0],
      upperCrownGeometry: crownGeometry,
      upperCrownMaterial: leafMaterials[0],
    };
  }

  if (tree.treeVariantId === 'pine') {
    return {
      crownGeometry: pineCrownGeometry,
      crownMaterial: leafMaterials[1],
      upperCrownGeometry: pineCrownGeometry,
      upperCrownMaterial: leafMaterials[1],
    };
  }

  if (tree.treeVariantId === 'maple') {
    return {
      crownGeometry,
      crownMaterial: mapleMaterial,
      upperCrownGeometry: crownGeometry,
      upperCrownMaterial: mapleMaterial,
    };
  }

  if (tree.treeVariantId === 'blossom') {
    return {
      crownGeometry,
      crownMaterial: blossomMaterial,
      upperCrownGeometry: crownGeometry,
      upperCrownMaterial: blossomMaterial,
    };
  }

  if (tree.treeVariantId === 'premium-golden') {
    return {
      crownGeometry,
      crownMaterial: goldenMaterial,
      upperCrownGeometry: crownGeometry,
      upperCrownMaterial: goldenMaterial,
    };
  }

  if (tree.treeVariantId === 'premium-snow') {
    return {
      crownGeometry: pineCrownGeometry,
      crownMaterial: snowyMaterial,
      upperCrownGeometry: pineCrownGeometry,
      upperCrownMaterial: snowyMaterial,
    };
  }

  const leafMaterial =
    leafMaterials[Math.abs(tree.variant) % leafMaterials.length] ?? leafMaterials[0];

  return {
    crownGeometry,
    crownMaterial: leafMaterial,
    upperCrownGeometry: crownGeometry,
    upperCrownMaterial: leafMaterial,
  };
}

function updateTreeBatches(elapsed: number): void {
  for (const batch of treeBatches) {
    updateTreeBatch(batch, elapsed);
  }
}

function updateAuraBatches(elapsed: number): void {
  for (const batch of auraBatches) {
    updateAuraBatch(batch, elapsed);
  }
}

function updateAuraBatch(batch: AuraBatch, elapsed: number): void {
  let index = 0;

  for (const treeInstance of batch.trees) {
    const auraScale =
      (1.2 + Math.min(treeInstance.tree.growthScore, 60) * 0.018) *
      treeInstance.currentScale;
    const pulse = 1 + Math.sin(elapsed * 2.2 + treeInstance.phase) * 0.045;
    const rotation = elapsed * getAuraRotationSpeed(batch.auraId) + treeInstance.phase;

    instanceQuaternion.setFromEuler(new THREE.Euler(Math.PI / 2, 0, rotation));
    instancePosition.set(treeInstance.tree.x, 0.12, treeInstance.tree.z);
    instanceScale.set(auraScale * pulse, auraScale * pulse, auraScale * pulse);
    instanceMatrix.compose(instancePosition, instanceQuaternion, instanceScale);
    batch.mesh.setMatrixAt(index, instanceMatrix);
    index += 1;
  }

  batch.mesh.instanceMatrix.needsUpdate = true;
}

function updateTreeBatch(batch: TreeBatch, elapsed: number): void {
  for (const treeInstance of batch.trees) {
    treeInstance.currentScale = THREE.MathUtils.lerp(
      treeInstance.currentScale,
      treeInstance.targetScale,
      0.07
    );
    setTreeInstanceMatrices(batch, treeInstance, elapsed);
  }

  batch.trunk.instanceMatrix.needsUpdate = true;
  batch.crown.instanceMatrix.needsUpdate = true;
  batch.upperCrown.instanceMatrix.needsUpdate = true;
}

function setTreeInstanceMatrices(
  batch: TreeBatch,
  treeInstance: TreeInstance,
  elapsed: number
): void {
  const { tree } = treeInstance;
  const sway = Math.sin(elapsed * 1.4 + treeInstance.phase) * 0.012;
  const rotation = tree.variant * 0.7 + sway;
  const trunkHeight = 1.35 + Math.min(tree.growthScore, 18) * 0.08;
  const crownSize = 0.98 + Math.min(tree.growthScore, 20) * 0.05;
  const scale = treeInstance.currentScale;

  instanceQuaternion.setFromEuler(new THREE.Euler(0, rotation, sway));
  instancePosition.set(tree.x, trunkHeight * scale * 0.5, tree.z);
  instanceScale.set(scale, trunkHeight * scale, scale);
  instanceMatrix.compose(instancePosition, instanceQuaternion, instanceScale);
  batch.trunk.setMatrixAt(treeInstance.batchIndex, instanceMatrix);

  instancePosition.set(tree.x, (trunkHeight + crownSize * 0.62) * scale, tree.z);
  instanceScale.set(crownSize * scale, crownSize * scale, crownSize * scale);
  instanceMatrix.compose(instancePosition, instanceQuaternion, instanceScale);
  batch.crown.setMatrixAt(treeInstance.batchIndex, instanceMatrix);

  if (tree.growthScore >= 4) {
    instancePosition.set(
      tree.x + 0.12 * scale,
      (trunkHeight + crownSize * 1.28) * scale,
      tree.z + 0.02 * scale
    );
    instanceScale.set(
      crownSize * 0.72 * scale,
      crownSize * 0.72 * scale,
      crownSize * 0.72 * scale
    );
  } else {
    instancePosition.set(tree.x, -1000, tree.z);
    instanceScale.set(0.001, 0.001, 0.001);
  }

  instanceMatrix.compose(instancePosition, instanceQuaternion, instanceScale);
  batch.upperCrown.setMatrixAt(treeInstance.batchIndex, instanceMatrix);
}

function animate(): void {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 0.04);
  const elapsed = clock.elapsedTime;

  updatePlayer(delta);
  updateLoadedCells(delta);
  updateGroveRefresh(delta);

  updateTreeBatches(elapsed);
  updateAuraBatches(elapsed);
  updateOwnTreeMarker(elapsed);
  wateringPrompt.updateMarker(elapsed, getWateringPromptState());
  wateringPrompt.update(getWateringPromptState());
  updateRain(delta);
  updatePlantButtonState(activeResponse);

  playerMarker.position.y = Math.sin(elapsed * 4.2) * 0.035;
  setCamera(false);
  renderer.render(scene, camera);
}

function updatePlayer(delta: number): void {
  if (movement.turnLeft) {
    yaw += delta * 2.4;
  }
  if (movement.turnRight) {
    yaw -= delta * 2.4;
  }

  const keyboardX = Number(movement.right) - Number(movement.left);
  const keyboardY = Number(movement.forward) - Number(movement.backward);
  const inputX = Math.abs(joystickX) > 0.05 ? joystickX : keyboardX;
  const inputY = Math.abs(joystickY) > 0.05 ? joystickY : keyboardY;
  const inputLength = Math.hypot(inputX, inputY);

  if (inputLength > 0) {
    forwardVector.set(Math.sin(yaw), 0, Math.cos(yaw));
    rightVector.set(Math.cos(yaw), 0, -Math.sin(yaw));

    const normalizedX = inputX / Math.max(1, inputLength);
    const normalizedY = inputY / Math.max(1, inputLength);
    playerPosition.addScaledVector(forwardVector, normalizedY * PLAYER_SPEED * delta);
    playerPosition.addScaledVector(rightVector, normalizedX * PLAYER_SPEED * delta);
  }

  playerMarker.position.copy(playerPosition);
  playerMarker.rotation.y = yaw;
}

function updateLoadedCells(delta: number): void {
  cellLoadTimer += delta;

  if (cellLoadTimer < CELL_LOAD_CHECK_SECONDS) {
    return;
  }

  cellLoadTimer = 0;
  const currentCell = getCellFromPosition(playerPosition.x, playerPosition.z);
  const currentCellKey = getCellKey(currentCell);

  if (currentCellKey !== loadedCellKey) {
    loadedCellKey = currentCellKey;
    syncTerrain(getNeighborCells(currentCell), knownCellSize);
    void loadGrove();
  }
}

function updateGroveRefresh(delta: number): void {
  groveRefreshTimer += delta;

  if (groveRefreshTimer < GROVE_REFRESH_SECONDS) {
    return;
  }

  groveRefreshTimer = 0;
  void loadGrove();
}

function setCamera(immediate: boolean): void {
  const cameraHeight = getCameraHeight(cameraDistance);
  const lookHeight = getCameraLookHeight(cameraDistance);
  const offset = new THREE.Vector3(
    -Math.sin(yaw) * cameraDistance,
    cameraHeight,
    -Math.cos(yaw) * cameraDistance
  );
  const desiredPosition = playerPosition.clone().add(offset);
  cameraTarget.copy(playerPosition);
  cameraTarget.y = lookHeight + cameraLookOffset;

  if (immediate) {
    camera.position.copy(desiredPosition);
  } else {
    camera.position.lerp(desiredPosition, 0.12);
  }

  camera.lookAt(cameraTarget);
}

function zoomCamera(multiplier: number): void {
  cameraDistance = THREE.MathUtils.clamp(
    cameraDistance * multiplier,
    MIN_CAMERA_DISTANCE,
    MAX_CAMERA_DISTANCE
  );
  updateZoomLabel();
}

function updateZoomLabel(): void {
  const zoomLevel = DEFAULT_CAMERA_DISTANCE / cameraDistance;
  zoomLabel.textContent = `${zoomLevel.toFixed(1)}x`;
}

function getCameraHeight(distance: number): number {
  return 3.6 + distance * 0.46;
}

function getCameraLookHeight(distance: number): number {
  return 1.25 + Math.max(0, distance - DEFAULT_CAMERA_DISTANCE) * 0.1;
}

function updateJoystick(event: PointerEvent): void {
  const rect = joystick.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const maxDistance = rect.width * 0.34;
  const rawX = event.clientX - centerX;
  const rawY = event.clientY - centerY;
  const distance = Math.min(maxDistance, Math.hypot(rawX, rawY));
  const angle = Math.atan2(rawY, rawX);
  const knobX = Math.cos(angle) * distance;
  const knobY = Math.sin(angle) * distance;

  joystickX = -knobX / maxDistance;
  joystickY = -knobY / maxDistance;
  joystickKnob.style.transform = `translate(calc(-50% + ${knobX}px), calc(-50% + ${knobY}px))`;
}

function setMovementKey(code: string, isPressed: boolean): void {
  if (code === 'KeyW' || code === 'ArrowUp') {
    movement.forward = isPressed;
  }
  if (code === 'KeyS' || code === 'ArrowDown') {
    movement.backward = isPressed;
  }
  if (code === 'KeyA') {
    movement.left = isPressed;
  }
  if (code === 'KeyD') {
    movement.right = isPressed;
  }
  if (code === 'ArrowLeft' || code === 'KeyQ') {
    movement.turnLeft = isPressed;
  }
  if (code === 'ArrowRight' || code === 'KeyE') {
    movement.turnRight = isPressed;
  }
}

function pulseTree(owner: string): void {
  const visual = treeInstances.get(owner);

  if (!visual) {
    return;
  }

  visual.currentScale = visual.targetScale * 1.18;
}

function getTreeScale(growthScore: number): number {
  return 0.85 + Math.sqrt(growthScore) * 0.28;
}

function getTreePhase(tree: GroveTree): number {
  return (Math.abs(tree.x) * 0.31 + Math.abs(tree.z) * 0.47 + tree.variant) % 6.28;
}

function syncOwnTreeMarker(response: GroveResponse): void {
  const ownTree = response.trees.find(
    (tree) => tree.owner === response.player.username
  );

  if (!ownTree || !response.player.canWater) {
    ownTreeMarker.visible = false;
    return;
  }

  ownTreeMarker.visible = true;
  ownTreeMarker.position.x = ownTree.x;
  ownTreeMarker.position.z = ownTree.z;
}

function updateOwnTreeMarker(elapsed: number): void {
  if (!ownTreeMarker.visible || !activeResponse?.player.canWater) {
    ownTreeMarker.visible = false;
    return;
  }

  const ownTree = activeResponse.trees.find(
    (tree) => tree.owner === activeResponse?.player.username
  );

  if (!ownTree) {
    ownTreeMarker.visible = false;
    return;
  }

  const treeScale = getTreeScale(ownTree.growthScore);
  ownTreeMarker.position.x = ownTree.x;
  ownTreeMarker.position.y =
    3.4 + Math.min(ownTree.growthScore, 20) * 0.11 + treeScale * 0.42 +
    Math.sin(elapsed * 4.4) * 0.28;
  ownTreeMarker.position.z = ownTree.z;
  ownTreeMarker.rotation.y = elapsed * 1.4;
}

function getWateringPromptState(): {
  isBlockedByPanel: boolean;
  playerPosition: THREE.Vector3;
  response: GroveResponse | null;
} {
  return {
    isBlockedByPanel:
      selectedPanel.classList.contains('visible') ||
      hudDrawer.classList.contains('open'),
    playerPosition,
    response: activeResponse,
  };
}

function focusOwnTree(): void {
  const ownTree =
    activeResponse?.trees.find(
      (tree) => tree.owner === activeResponse?.player.username
    ) ?? null;

  if (!ownTree) {
    return;
  }

  setHudDrawerOpen(false);
  selectedPanel.classList.remove('visible');
  document.body.classList.remove('selected-tree-open');
  yaw = Math.atan2(
    ownTree.x - playerPosition.x,
    ownTree.z - playerPosition.z
  );
}

function updateRain(delta: number): void {
  const rain = activeResponse?.missions.rain;
  const isRaining =
    rain?.isActive === true && rain.endsAt !== null && rain.endsAt > Date.now();

  rainVisualMix = THREE.MathUtils.lerp(rainVisualMix, isRaining ? 1 : 0, 0.08);
  skyColor.lerpColors(clearSkyColor, rainySkyColor, rainVisualMix);
  fog.color.copy(skyColor);
  rainParticles.visible = rainVisualMix > 0.04;

  if (!rainParticles.visible) {
    return;
  }

  rainParticles.position.x = playerPosition.x;
  rainParticles.position.z = playerPosition.z;

  for (let index = 0; index < rainPositions.length; index += 3) {
    const nextY = (rainPositions[index + 1] ?? 0) - RAIN_FALL_SPEED * delta;
    rainPositions[index + 1] = nextY;

    if (nextY < 0) {
      rainPositions[index] = (Math.random() - 0.5) * RAIN_FIELD_SIZE;
      rainPositions[index + 1] = RAIN_HEIGHT + Math.random() * 12;
      rainPositions[index + 2] = (Math.random() - 0.5) * RAIN_FIELD_SIZE;
    }
  }

  rainPositionAttribute.needsUpdate = true;
}

function createRainPositions(): Float32Array {
  const positions = new Float32Array(RAIN_DROP_COUNT * 3);

  for (let index = 0; index < positions.length; index += 3) {
    positions[index] = (Math.random() - 0.5) * RAIN_FIELD_SIZE;
    positions[index + 1] = Math.random() * RAIN_HEIGHT;
    positions[index + 2] = (Math.random() - 0.5) * RAIN_FIELD_SIZE;
  }

  return positions;
}

function getPlantingSpot(): THREE.Vector3 {
  setPlantingSpot(yaw, PLANT_DISTANCE);

  if (!activeResponse || activeResponse.player.hasTree || isSpotOpen(plantingSpot)) {
    return plantingSpot;
  }

  for (let distanceStep = 1; distanceStep <= PLANTING_DISTANCE_STEPS; distanceStep += 1) {
    const distance = PLANT_DISTANCE + distanceStep * 1.4;

    for (let angleStep = 1; angleStep <= PLANTING_ANGLE_STEPS; angleStep += 1) {
      const direction = angleStep % 2 === 0 ? 1 : -1;
      const angleOffset =
        Math.ceil(angleStep / 2) * ((Math.PI * 2) / PLANTING_ANGLE_STEPS);
      setPlantingSpot(yaw + angleOffset * direction, distance);

      if (isSpotOpen(plantingSpot)) {
        return plantingSpot;
      }
    }
  }

  return plantingSpot;
}

function setPlantingSpot(angle: number, distance: number): void {
  plantingSpot.set(
    playerPosition.x + Math.sin(angle) * distance,
    0,
    playerPosition.z + Math.cos(angle) * distance
  );
}

function isPlantingSpotOpen(): boolean {
  if (!activeResponse || activeResponse.player.hasTree) {
    return true;
  }

  getPlantingSpot();
  return isSpotOpen(plantingSpot);
}

function isSpotOpen(spot: THREE.Vector3): boolean {
  if (!activeResponse) {
    return true;
  }

  return activeResponse.trees.every(
    (tree) => Math.hypot(tree.x - spot.x, tree.z - spot.z) >= MIN_TREE_SPACING
  );
}

function syncTerrain(cells: GroveCell[], cellSize: number): void {
  const visibleCellKeys = new Set(cells.map(getCellKey));

  for (const [cellKey, terrainTile] of terrainTiles.entries()) {
    if (!visibleCellKeys.has(cellKey)) {
      scene.remove(terrainTile.group);
      terrainTiles.delete(cellKey);
    }
  }

  for (const cell of cells) {
    const cellKey = getCellKey(cell);

    if (terrainTiles.has(cellKey)) {
      continue;
    }

    const group = createTerrainTile(cell, cellSize);
    scene.add(group);
    terrainTiles.set(cellKey, { group });
  }
}

function createTerrainTile(cell: GroveCell, cellSize: number): THREE.Group {
  const group = new THREE.Group();
  const seed = hashCell(cell);
  const material = new THREE.MeshStandardMaterial({
    color: seed % 2 === 0 ? 0x2d6536 : 0x2a5d33,
    roughness: 0.92,
    metalness: 0.01,
  });
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(cellSize + 0.3, cellSize + 0.3),
    material
  );

  ground.rotation.x = -Math.PI / 2;
  ground.position.set(
    cell.x * cellSize + cellSize / 2,
    0,
    cell.z * cellSize + cellSize / 2
  );
  ground.receiveShadow = true;
  group.add(ground);

  addTerrainSprinkles(group, cell, cellSize, seed);

  return group;
}

function addTerrainSprinkles(
  group: THREE.Group,
  cell: GroveCell,
  cellSize: number,
  seed: number
): void {
  const pebbleMaterial = new THREE.MeshStandardMaterial({
    color: 0x9baa83,
    roughness: 0.96,
  });

  for (let index = 0; index < 10; index += 1) {
    const x = cell.x * cellSize + randomUnit(seed, index * 2) * cellSize;
    const z = cell.z * cellSize + randomUnit(seed, index * 2 + 1) * cellSize;
    const pebble = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.05 + (index % 3) * 0.025, 0),
      pebbleMaterial
    );

    pebble.position.set(x, 0.07, z);
    pebble.scale.y = 0.35;
    group.add(pebble);
  }
}

function getNeighborCells(centerCell: GroveCell): GroveCell[] {
  const cells: GroveCell[] = [];

  for (let z = centerCell.z - 1; z <= centerCell.z + 1; z += 1) {
    for (let x = centerCell.x - 1; x <= centerCell.x + 1; x += 1) {
      cells.push({ x, z });
    }
  }

  return cells;
}

function getCellFromPosition(x: number, z: number): GroveCell {
  return {
    x: Math.floor(x / knownCellSize),
    z: Math.floor(z / knownCellSize),
  };
}

function getCellKey(cell: GroveCell): string {
  return `${cell.x}:${cell.z}`;
}

function hashCell(cell: GroveCell): number {
  return Math.abs(Math.imul(cell.x + 1013, 73856093) ^ Math.imul(cell.z + 9176, 19349663));
}

function randomUnit(seed: number, salt: number): number {
  const mixed = Math.imul(seed ^ Math.imul(salt + 1, 2654435761), 2246822507);
  return ((mixed >>> 0) % 10000) / 10000;
}

function getOwnTree(): GroveTree | null {
  if (!activeResponse) {
    return null;
  }

  return (
    activeResponse.trees.find(
      (tree) => tree.owner === activeResponse?.player.username
    ) ?? null
  );
}

function getAuraMaterial(auraId: TreeAuraId): THREE.Material | null {
  if (auraId === 'fireflies') {
    return fireflyAuraMaterial;
  }

  if (auraId === 'petal-glow') {
    return petalAuraMaterial;
  }

  if (auraId === 'moonlight') {
    return moonlightAuraMaterial;
  }

  return null;
}

function getAuraRotationSpeed(auraId: TreeAuraId): number {
  if (auraId === 'petal-glow') {
    return -0.18;
  }

  if (auraId === 'moonlight') {
    return 0.08;
  }

  return 0.28;
}

function formatDuration(ms: number): string {
  const totalMinutes = Math.max(1, Math.ceil(ms / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0) {
    return `${minutes}m`;
  }

  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('en', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

function isGroveResponse(value: unknown): value is GroveResponse {
  if (!isRecord(value)) {
    return false;
  }

  return (
    value.type === 'grove' &&
    typeof value.communityName === 'string' &&
    typeof value.cooldownMs === 'number' &&
    typeof value.cellSize === 'number' &&
    isGroveCell(value.centerCell) &&
    Array.isArray(value.loadedCells) &&
    value.loadedCells.every(isGroveCell) &&
    Array.isArray(value.trees) &&
    value.trees.every(isGroveTree) &&
    isGroveStats(value.stats) &&
    isGroveLeaderboards(value.leaderboards) &&
    isCommunityMissions(value.missions) &&
    isPlayerState(value.player)
  );
}

function isWaterTreeResponse(value: unknown): value is WaterTreeResponse {
  if (!isRecord(value)) {
    return false;
  }

  return (
    value.type === 'grove' &&
    typeof value.communityName === 'string' &&
    typeof value.cooldownMs === 'number' &&
    typeof value.cellSize === 'number' &&
    isGroveCell(value.centerCell) &&
    Array.isArray(value.loadedCells) &&
    value.loadedCells.every(isGroveCell) &&
    Array.isArray(value.trees) &&
    value.trees.every(isGroveTree) &&
    isGroveStats(value.stats) &&
    isGroveLeaderboards(value.leaderboards) &&
    isCommunityMissions(value.missions) &&
    isPlayerState(value.player) &&
    isGroveTree(value.wateredTree) &&
    typeof value.justPlanted === 'boolean'
  );
}

function isApplyWaterBoostResponse(
  value: unknown
): value is ApplyWaterBoostResponse {
  return isGroveResponse(value) && hasWaterBoostFields(value);
}

function hasWaterBoostFields(
  value: unknown
): value is { appliedWaterings: number; wateredTree: GroveTree } {
  if (!isRecord(value)) {
    return false;
  }

  return isGroveTree(value.wateredTree) && typeof value.appliedWaterings === 'number';
}

function isGroveTree(value: unknown): value is GroveTree {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.id === 'string' &&
    typeof value.owner === 'string' &&
    isTreeVariantId(value.treeVariantId) &&
    isTreeAuraId(value.equippedAuraId) &&
    typeof value.waterCount === 'number' &&
    typeof value.wateringStreak === 'number' &&
    typeof value.bestWateringStreak === 'number' &&
    typeof value.growthScore === 'number' &&
    typeof value.createdAt === 'number' &&
    typeof value.lastWateredAt === 'number' &&
    (typeof value.lastActivityAt === 'number' || value.lastActivityAt === null) &&
    typeof value.x === 'number' &&
    typeof value.z === 'number' &&
    typeof value.cellX === 'number' &&
    typeof value.cellZ === 'number' &&
    typeof value.variant === 'number'
  );
}

function isGroveCell(value: unknown): value is GroveCell {
  if (!isRecord(value)) {
    return false;
  }

  return typeof value.x === 'number' && typeof value.z === 'number';
}

function isGroveStats(value: unknown): value is GroveResponse['stats'] {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.treeCount === 'number' &&
    typeof value.totalWaterings === 'number' &&
    (typeof value.tallestTreeOwner === 'string' || value.tallestTreeOwner === null)
  );
}

function isGroveLeaderboards(value: unknown): value is GroveLeaderboards {
  if (!isRecord(value)) {
    return false;
  }

  return (
    Array.isArray(value.tallest) &&
    value.tallest.every(isLeaderboardEntry) &&
    Array.isArray(value.weeklyGrowth) &&
    value.weeklyGrowth.every(isLeaderboardEntry) &&
    Array.isArray(value.bestStreaks) &&
    value.bestStreaks.every(isLeaderboardEntry) &&
    typeof value.weekStartsAt === 'number'
  );
}

function isLeaderboardEntry(value: unknown): value is LeaderboardEntry {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.rank === 'number' &&
    typeof value.username === 'string' &&
    typeof value.score === 'number' &&
    isTreeVariantId(value.treeVariantId)
  );
}

function isCommunityMissions(value: unknown): value is CommunityMissions {
  if (!isRecord(value)) {
    return false;
  }

  return (
    Array.isArray(value.missions) &&
    value.missions.every(isCommunityMissionProgress) &&
    isCommunityRain(value.rain)
  );
}

function isCommunityMissionProgress(
  value: unknown
): value is CommunityMissionProgress {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.id === 'string' &&
    typeof value.label === 'string' &&
    typeof value.description === 'string' &&
    typeof value.target === 'number' &&
    typeof value.unit === 'string' &&
    (value.window === 'daily' || value.window === 'weekly') &&
    typeof value.completed === 'boolean' &&
    typeof value.endsAt === 'number' &&
    typeof value.progress === 'number' &&
    typeof value.resetVersion === 'number'
  );
}

function isCommunityRain(value: unknown): value is CommunityMissions['rain'] {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.isActive === 'boolean' &&
    (typeof value.startedAt === 'number' || value.startedAt === null) &&
    (typeof value.endsAt === 'number' || value.endsAt === null) &&
    typeof value.bonusGrowth === 'number' &&
    (typeof value.sourceMissionLabel === 'string' ||
      value.sourceMissionLabel === null)
  );
}

function isPlayerState(value: unknown): value is GroveResponse['player'] {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.username === 'string' &&
    typeof value.hasTree === 'boolean' &&
    typeof value.canWater === 'boolean' &&
    typeof value.activeCooldownMs === 'number' &&
    (typeof value.fastWaterUntil === 'number' || value.fastWaterUntil === null) &&
    typeof value.waterBoostCredits === 'number' &&
    Array.isArray(value.unlockedTreeVariantIds) &&
    value.unlockedTreeVariantIds.every(isTreeVariantId) &&
    Array.isArray(value.unlockedAuraIds) &&
    value.unlockedAuraIds.every(isTreeAuraId) &&
    (typeof value.nextWaterAt === 'number' || value.nextWaterAt === null) &&
    typeof value.msUntilWater === 'number'
  );
}

function isUserActivityStats(value: unknown): value is UserActivityStats {
  if (!isRecord(value)) {
    return false;
  }

  return (
    value.type === 'user-stats' &&
    typeof value.username === 'string' &&
    typeof value.communityName === 'string' &&
    typeof value.postKarma === 'number' &&
    typeof value.commentKarma === 'number' &&
    typeof value.recentPosts === 'number' &&
    typeof value.recentComments === 'number'
  );
}

function isFlexCardResponse(value: unknown): value is FlexCardResponse {
  if (!isRecord(value)) {
    return false;
  }

  return (
    value.type === 'flex-card' &&
    typeof value.username === 'string' &&
    typeof value.communityName === 'string' &&
    typeof value.title === 'string' &&
    typeof value.treeVariantLabel === 'string' &&
    typeof value.growthScore === 'number' &&
    typeof value.waterCount === 'number' &&
    typeof value.wateringStreak === 'number' &&
    typeof value.bestWateringStreak === 'number' &&
    (typeof value.tallestRank === 'number' || value.tallestRank === null) &&
    (typeof value.weeklyRank === 'number' || value.weeklyRank === null) &&
    (typeof value.auraLabel === 'string' || value.auraLabel === null) &&
    typeof value.shareText === 'string'
  );
}

function isErrorResponse(value: unknown): value is { message: string } {
  return isRecord(value) && typeof value.message === 'string';
}

function isTreeVariantId(value: unknown): value is TreeVariantId {
  return (
    typeof value === 'string' &&
    TREE_VARIANTS.some((treeVariant) => treeVariant.id === value)
  );
}

function isTreeAuraId(value: unknown): value is TreeAuraId {
  return (
    typeof value === 'string' &&
    TREE_AURAS.some((treeAura) => treeAura.id === value)
  );
}

function getTreeVariant(treeVariantId: TreeVariantId): TreeVariantOption {
  const treeVariant = TREE_VARIANTS.find(
    (candidate) => candidate.id === treeVariantId
  );

  if (treeVariant) {
    return treeVariant;
  }

  const defaultTreeVariant = TREE_VARIANTS.find(
    (candidate) => candidate.id === 'oak'
  );

  if (defaultTreeVariant) {
    return defaultTreeVariant;
  }

  throw new Error('Tree variant catalog is empty.');
}

function getTreeAura(treeAuraId: TreeAuraId) {
  const treeAura = TREE_AURAS.find((candidate) => candidate.id === treeAuraId);

  if (treeAura) {
    return treeAura;
  }

  const defaultTreeAura = TREE_AURAS.find((candidate) => candidate.id === 'none');

  if (defaultTreeAura) {
    return defaultTreeAura;
  }

  throw new Error('Tree aura catalog is empty.');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
