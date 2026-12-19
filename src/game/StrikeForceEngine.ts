import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BOARD_EXTENT,
  CELL_SIZE,
  GRID_SIZE,
  HudSnapshot,
  ISLAND_CELLS,
  Orientation,
  STARTING_MISSILES,
  ShipState,
  ShotRecord,
  ShotResult,
  X_LABELS,
  Y_LABELS,
  cellKey,
  createDefaultFleet,
  formatCoord,
  getShipCells,
  getShipCenterWorld,
  gridToWorld,
  isIslandCell,
  isValidPlacement,
  loadBestStats,
  randomizeFleet,
  saveBestStats,
  worldToGrid,
} from './types';
import { SoundEngine } from './audio';
import {
  createFoamRingTexture,
  createGridOverlayTexture,
  createRadialGlowTexture,
  createRailLabelTexture,
  createWaterNormalTexture,
} from './textures';
import {
  DiceRefs,
  LauncherRefs,
  ShipModelRefs,
  buildBattleshipModel,
  buildDice,
  buildDiceTrayIsland,
  buildGridIslet,
  buildMissileLauncherIsland,
  buildMissileProjectile,
  buildScenicIsland,
} from './models';

// Pre-allocated scratch math objects (zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _euler = new THREE.Euler();

const DIE_FACE_QUATS: THREE.Quaternion[] = [
  new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0)), // 0 -> +Y
  new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)), // 1 -> +X
  new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)), // 2 -> +Z
  new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)), // 3 -> -Z
  new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -Math.PI / 2)), // 4 -> -X
  new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI, 0, 0)), // 5 -> -Y
];

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  scaleStart: number;
  scaleEnd: number;
  fade: boolean;
}

interface Ripple {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxScale: number;
}

interface PersistentFire {
  pos: THREE.Vector3;
  shipId: string;
  timer: number;
}

interface DieAnim {
  ref: DiceRefs;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  homePos: THREE.Vector3;
  targetFace: number; // 0..5
  settled: boolean;
  settleTime: number;
  targetQuat: THREE.Quaternion;
}

const DICE_TRAY_POS = new THREE.Vector3(-13.1, 0, 3.6);
const LAUNCHER_ISLAND_POS = new THREE.Vector3(13.5, 0, -3.6);
const HERO_CAM_POS = new THREE.Vector3(24.5, 24.0, 26.0);
const HERO_TARGET = new THREE.Vector3(0.2, 0.2, -0.1);

export class StrikeForceEngine {
  private container: HTMLElement;
  private onStateChange: (snapshot: HudSnapshot) => void;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private controls: OrbitControls;
  private isSoftwareGl: boolean;
  private sound = new SoundEngine();

  private frameId = 0;
  private disposed = false;
  private lastTime = 0;
  private elapsed = 0;
  private frustumSize = 23.5;

  // Game state
  private phase: HudSnapshot['phase'] = 'setup';
  private missiles = STARTING_MISSILES;
  private ships: ShipState[] = createDefaultFleet();
  private selectedShipId: string | null = 'vanguard';
  private shots: ShotRecord[] = [];
  private firedKeys = new Set<string>();
  private diceX: number | null = null;
  private diceY: string | null = null;
  private notice: string | null = null;
  private noticeTimer = 0;
  private bestStats = loadBestStats();

  // Scene objects
  private oceanMesh!: THREE.Mesh;
  private waterNormalTex!: THREE.CanvasTexture;
  private foamTex!: THREE.CanvasTexture;
  private smokeTex!: THREE.CanvasTexture;
  private shipModels = new Map<string, ShipModelRefs>();
  private shipHitboxes: THREE.Mesh[] = [];
  private launcher!: LauncherRefs;
  private xDieAnim!: DieAnim;
  private yDieAnim!: DieAnim;
  private lighthouseBeam?: THREE.Group;

  // Visual overlays on grid
  private previewGroup = new THREE.Group();
  private previewTiles: THREE.Mesh[] = [];
  private targetReticle!: THREE.Group;
  private markersGroup = new THREE.Group();
  private boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();

  // Dragging state
  private draggingShipId: string | null = null;
  private dragOffsetCells = { x: 0, y: 0 };
  private dragHoverCell: { x: number; y: number } | null = null;
  private dragStartScreen = { x: 0, y: 0 };
  private pointerMoved = false;

  // Combat animation state
  private rollTimer = 0;
  private rollDuration = 1.45;
  private pendingTarget: { x: number; y: number } | null = null;
  private aimYawTarget = Math.PI; // pointing left toward board
  private missileObj!: { group: THREE.Group; exhaustGlow: THREE.Mesh };
  private missileFlightActive = false;
  private missileFlightT = 0;
  private missileFlightDuration = 1.05;
  private missileP0 = new THREE.Vector3();
  private missileP1 = new THREE.Vector3();
  private missileP2 = new THREE.Vector3();
  private smokeSpawnTimer = 0;
  private flashLight!: THREE.PointLight;
  private flashIntensity = 0;
  private cameraShake = 0;
  private heroCamTransition = false;

  // Particle & effect pools
  private particles: Particle[] = [];
  private ripples: Ripple[] = [];
  private fires: PersistentFire[] = [];
  private sharedParticleGeo = new THREE.SphereGeometry(0.24, 16, 12);
  private sharedCubeGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  private sharedRippleGeo = new THREE.RingGeometry(0.38, 0.54, 48);

  constructor(container: HTMLElement, onStateChange: (snapshot: HudSnapshot) => void) {
    this.container = container;
    this.onStateChange = onStateChange;

    // Detect software WebGL strictly for rendering cost (pixel ratio, shadows, loop pacing)
    this.isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return false;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.renderer.setSize(w, h);
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    // Scene & crisp sunlit marine atmosphere
    this.scene = new THREE.Scene();
    const skyBg = new THREE.Color(0xb6d6e6);
    this.scene.background = skyBg;
    this.scene.fog = new THREE.FogExp2(0xb6d6e6, 0.0115);

    // Environment reflections for metallic hulls, brass dice tray, glass windows
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // True Isometric Orthographic Camera
    const aspect = w / h;
    this.updateFrustumForAspect(aspect);
    this.camera = new THREE.OrthographicCamera(
      (-this.frustumSize * aspect) / 2,
      (this.frustumSize * aspect) / 2,
      this.frustumSize / 2,
      -this.frustumSize / 2,
      0.5,
      140,
    );
    this.camera.position.copy(HERO_CAM_POS);
    this.camera.lookAt(HERO_TARGET);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(HERO_TARGET);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minZoom = 0.72;
    this.controls.maxZoom = 1.9;
    this.controls.minPolarAngle = 0.35;
    this.controls.maxPolarAngle = 1.12;
    this.controls.addEventListener('start', () => {
      this.heroCamTransition = false;
    });
    this.controls.update();

    this.setupLighting();
    this.buildWorld();
    this.syncShipsToScene();
    this.updateSelectionVisuals();
    this.bindEvents();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.emitState();
    this.lastTime = performance.now();
    this.tick();
  }

  private updateFrustumForAspect(aspect: number): void {
    // Frame the enlarged 6x6 board, Dice Basin (left), and Missile Launcher (right) comfortably
    this.frustumSize = aspect < 1.25 ? (31.0 / Math.max(0.65, aspect)) * 0.92 : 27.6;
  }

  private setupLighting(): void {
    // Cool sky / deep cerulean sea hemisphere fill
    const hemi = new THREE.HemisphereLight(0xdff2ff, 0x164259, 0.92);
    hemi.position.set(0, 40, 0);
    this.scene.add(hemi);

    // Warm afternoon directional sun (key light + shadows)
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.1);
    sun.position.set(22, 34, 18);
    sun.castShadow = !this.isSoftwareGl;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    const d = 30;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 96;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.025;
    sun.shadow.radius = 3.5;
    this.scene.add(sun);

    // Cool rim/backlight to separate battleship silhouettes cleanly
    const rim = new THREE.DirectionalLight(0x7ac7f0, 0.65);
    rim.position.set(-24, 14, -18);
    this.scene.add(rim);

    // Dynamic transient explosion/launch flash light
    this.flashLight = new THREE.PointLight(0xff9b38, 0, 18, 1.5);
    this.flashLight.position.set(0, 3, 0);
    this.scene.add(this.flashLight);
  }

  private buildWorld(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.foamTex = createFoamRingTexture();
    this.smokeTex = createRadialGlowTexture('rgba(255,255,255,0.9)', 'rgba(200,200,200,0.4)');
    this.waterNormalTex = createWaterNormalTexture(maxAniso);

    // Expansive sunlit ocean surface fading into horizon fog
    const oceanGeo = new THREE.PlaneGeometry(180, 180, 1, 1);
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f5678,
      roughness: 0.24,
      metalness: 0.12,
      normalMap: this.waterNormalTex,
      normalScale: new THREE.Vector2(0.26, 0.26),
      clearcoat: 0.45,
      clearcoatRoughness: 0.26,
    });
    this.oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
    this.oceanMesh.receiveShadow = true;
    this.scene.add(this.oceanMesh);

    // Subtle shallow turquoise shelf glow under the tactical board & islands
    const shelfTex = createRadialGlowTexture('rgba(34,174,188,0.48)', 'rgba(18,116,144,0.18)');
    const shelf = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 36),
      new THREE.MeshBasicMaterial({
        map: shelfTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );
    shelf.rotation.x = -Math.PI / 2;
    shelf.position.y = 0.015;
    this.scene.add(shelf);

    // Build floating chamfered tactical 6x6 board frame + coordinate rails
    this.buildBoardFrame(maxAniso);

    // Build 2 small rocky islands INSIDE the grid (B5 and E2)
    ISLAND_CELLS.forEach((c, idx) => {
      const wp = gridToWorld(c.x, c.y);
      const islet = buildGridIslet(idx + 1, this.foamTex);
      islet.position.set(wp.x, 0, wp.z);
      this.scene.add(islet);
    });

    // Build scenic archipelago islands framing the enlarged playing arena
    const archCoords: { x: number; z: number; r: number; h: number; seed: number; lh?: boolean }[] = [
      { x: -12.2, z: -13.4, r: 3.3, h: 1.6, seed: 1.2, lh: true },
      { x: 13.6, z: 11.4, r: 3.0, h: 1.4, seed: 2.4 },
      { x: -16.2, z: 13.8, r: 2.6, h: 1.2, seed: 3.8 },
      { x: 4.2, z: -15.4, r: 2.4, h: 1.05, seed: 5.1 },
      { x: 19.8, z: -13.8, r: 2.8, h: 1.45, seed: 6.3 },
      { x: -14.8, z: -5.4, r: 2.1, h: 0.95, seed: 7.4 },
      { x: 15.2, z: 4.8, r: 2.0, h: 0.9, seed: 8.6 },
    ];
    archCoords.forEach((cfg) => {
      const isl = buildScenicIsland(cfg.r, cfg.h, cfg.seed, this.foamTex, cfg.lh);
      isl.group.position.set(cfg.x, 0, cfg.z);
      this.scene.add(isl.group);
      if (isl.lightBeam) {
        this.lighthouseBeam = isl.lightBeam;
      }
    });

    // Near-left side: Dice Basin Island & 2 beveled 3D dice
    const diceTray = buildDiceTrayIsland(maxAniso, this.foamTex);
    diceTray.position.copy(DICE_TRAY_POS);
    this.scene.add(diceTray);

    const { xDie, yDie } = buildDice(maxAniso);
    xDie.mesh.position.set(DICE_TRAY_POS.x - 1.12, 1.46, DICE_TRAY_POS.z);
    yDie.mesh.position.set(DICE_TRAY_POS.x + 1.12, 1.46, DICE_TRAY_POS.z);
    this.scene.add(xDie.mesh);
    this.scene.add(yDie.mesh);

    this.xDieAnim = {
      ref: xDie,
      pos: xDie.mesh.position.clone(),
      vel: new THREE.Vector3(),
      angVel: new THREE.Vector3(),
      homePos: new THREE.Vector3(DICE_TRAY_POS.x - 1.12, 1.46, DICE_TRAY_POS.z),
      targetFace: 0,
      settled: true,
      settleTime: 0,
      targetQuat: DIE_FACE_QUATS[0].clone(),
    };
    this.yDieAnim = {
      ref: yDie,
      pos: yDie.mesh.position.clone(),
      vel: new THREE.Vector3(),
      angVel: new THREE.Vector3(),
      homePos: new THREE.Vector3(DICE_TRAY_POS.x + 1.12, 1.46, DICE_TRAY_POS.z),
      targetFace: 0,
      settled: true,
      settleTime: 0,
      targetQuat: DIE_FACE_QUATS[0].clone(),
    };

    // Opposite (far-right) side: Fortified Missile Launcher Battery Island
    this.launcher = buildMissileLauncherIsland(maxAniso, this.foamTex);
    this.launcher.islandGroup.position.copy(LAUNCHER_ISLAND_POS);
    this.launcher.turretYaw.rotation.y = this.aimYawTarget;
    this.scene.add(this.launcher.islandGroup);

    // Flying Missile projectile (hidden until launched)
    this.missileObj = buildMissileProjectile();
    this.missileObj.group.visible = false;
    this.scene.add(this.missileObj.group);

    // Placement preview footprint tiles (max length 4)
    this.scene.add(this.previewGroup);
    const tileGeo = new THREE.PlaneGeometry(CELL_SIZE - 0.14, CELL_SIZE - 0.14);
    tileGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(
        tileGeo,
        new THREE.MeshBasicMaterial({
          color: 0x10b981,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        }),
      );
      m.position.y = 0.08;
      m.visible = false;
      this.previewTiles.push(m);
      this.previewGroup.add(m);
    }

    // Target laser reticle for incoming missile coordinate
    this.targetReticle = this.buildTargetReticle();
    this.targetReticle.visible = false;
    this.scene.add(this.targetReticle);

    // Group holding permanent hit/miss markers
    this.scene.add(this.markersGroup);

    this.sharedRippleGeo.rotateX(-Math.PI / 2);
  }

  private buildBoardFrame(maxAniso: number): void {
    const half = BOARD_EXTENT / 2;
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x1c2f3e,
      roughness: 0.48,
      metalness: 0.52,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd4a24a,
      roughness: 0.3,
      metalness: 0.82,
    });

    // 4 perimeter rails (outer rim around the 6x6 water grid)
    const railW = 1.05;
    const railH = 0.32;
    const span = BOARD_EXTENT + railW * 2;
    const railConfigs: [number, number, number, number][] = [
      [0, half + railW / 2, span, railW], // +Z front rail (X labels 1..6)
      [0, -half - railW / 2, span, railW], // -Z back rail
      [-half - railW / 2, 0, railW, BOARD_EXTENT], // -X left rail (Y labels A..F)
      [half + railW / 2, 0, railW, BOARD_EXTENT], // +X right rail
    ];
    railConfigs.forEach(([x, z, sx, sz]) => {
      const r = new THREE.Mesh(new THREE.BoxGeometry(sx, railH, sz), frameMat);
      r.position.set(x, 0.14, z);
      r.receiveShadow = true;
      r.castShadow = true;
      this.scene.add(r);
    });

    // Brass corner studs
    [
      [-half - railW / 2, half + railW / 2],
      [half + railW / 2, half + railW / 2],
      [-half - railW / 2, -half - railW / 2],
      [half + railW / 2, -half - railW / 2],
    ].forEach(([cx, cz]) => {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(railW + 0.08, railH + 0.08, railW + 0.08), brassMat);
      cap.position.set(cx, 0.16, cz);
      cap.castShadow = true;
      this.scene.add(cap);
    });

    // Ultra-smooth anti-aliased grid overlay texture (replaces jagged 1px WebGL lines)
    const gridTex = createGridOverlayTexture(GRID_SIZE, maxAniso);
    const gridPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(BOARD_EXTENT, BOARD_EXTENT),
      new THREE.MeshBasicMaterial({
        map: gridTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );
    gridPlane.rotation.x = -Math.PI / 2;
    gridPlane.position.y = 0.04;
    this.scene.add(gridPlane);

    // Coordinate label plates on rails (both front/left and back/right for clarity from any orbit angle)
    const plateGeo = new THREE.PlaneGeometry(0.86, 0.86);
    plateGeo.rotateX(-Math.PI / 2);

    X_LABELS.forEach((lbl, idx) => {
      const tex = createRailLabelTexture(lbl, 'X', maxAniso);
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.25 });
      const wx = gridToWorld(idx, 0).x;

      const front = new THREE.Mesh(plateGeo, mat);
      front.position.set(wx, 0.31, half + railW / 2);
      this.scene.add(front);

      const back = new THREE.Mesh(plateGeo, mat);
      back.position.set(wx, 0.31, -half - railW / 2);
      this.scene.add(back);
    });

    Y_LABELS.forEach((lbl, idx) => {
      const tex = createRailLabelTexture(lbl, 'Y', maxAniso);
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.25 });
      const wz = gridToWorld(0, idx).z;

      const left = new THREE.Mesh(plateGeo, mat);
      left.position.set(-half - railW / 2, 0.31, wz);
      this.scene.add(left);

      const right = new THREE.Mesh(plateGeo, mat);
      right.position.set(half + railW / 2, 0.31, wz);
      this.scene.add(right);
    });
  }

  private buildTargetReticle(): THREE.Group {
    const g = new THREE.Group();
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.76, 0.92, 28), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.09;
    g.add(ring);

    const inner = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.36, 20), ringMat);
    inner.rotation.x = -Math.PI / 2;
    inner.position.y = 0.1;
    g.add(inner);

    // 4 crisp crosshair ticks
    for (let i = 0; i < 4; i++) {
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.03, 0.09), ringMat);
      const a = (i * Math.PI) / 2;
      tick.position.set(Math.cos(a) * 0.78, 0.11, Math.sin(a) * 0.78);
      tick.rotation.y = -a;
      g.add(tick);
    }
    return g;
  }

  private syncShipsToScene(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    // Remove existing ship meshes cleanly
    this.shipModels.forEach((m) => {
      this.scene.remove(m.group);
    });
    this.shipModels.clear();
    this.shipHitboxes = [];

    for (const ship of this.ships) {
      const model = buildBattleshipModel(ship, maxAniso, this.foamTex);
      const center = getShipCenterWorld(ship);
      model.group.position.set(center.x, 0, center.z);
      // Local bow points +X (horizontal 'H'). Vertical 'V' points along +Z -> rotateY(-PI/2)
      model.group.rotation.y = ship.orientation === 'H' ? 0 : -Math.PI / 2;
      this.scene.add(model.group);
      this.shipModels.set(ship.id, model);
      this.shipHitboxes.push(model.hitbox);
    }
  }

  private updateShipTransform(ship: ShipState): void {
    const model = this.shipModels.get(ship.id);
    if (!model) return;
    const center = getShipCenterWorld(ship);
    model.group.position.set(center.x, 0, center.z);
    model.group.rotation.y = ship.orientation === 'H' ? 0 : -Math.PI / 2;
  }

  private updateSelectionVisuals(): void {
    const showSelection = this.phase === 'setup';
    this.shipModels.forEach((model, id) => {
      model.selectionRing.visible = showSelection && id === this.selectedShipId;
    });
  }

  private showPreview(
    x: number,
    y: number,
    length: ShipState['length'],
    orientation: Orientation,
    valid: boolean,
  ): void {
    const cells = getShipCells({ x, y, length, orientation });
    const color = valid ? 0x10b981 : 0xef4444;
    for (let i = 0; i < this.previewTiles.length; i++) {
      const tile = this.previewTiles[i];
      if (i < cells.length) {
        const c = cells[i];
        if (c.x >= 0 && c.x < GRID_SIZE && c.y >= 0 && c.y < GRID_SIZE) {
          const wp = gridToWorld(c.x, c.y);
          tile.position.set(wp.x, 0.08, wp.z);
          (tile.material as THREE.MeshBasicMaterial).color.setHex(color);
          tile.visible = true;
        } else {
          tile.visible = false;
        }
      } else {
        tile.visible = false;
      }
    }
  }

  private hidePreview(): void {
    this.previewTiles.forEach((t) => {
      t.visible = false;
    });
  }

  // ---- Public API called from React HUD ----

  public selectShip(shipId: string): void {
    if (this.phase !== 'setup') return;
    this.selectedShipId = shipId;
    this.updateSelectionVisuals();
    this.sound.playSnap();
    this.emitState();
  }

  public rotateSelectedShip(): void {
    if (this.phase !== 'setup' || !this.selectedShipId) return;
    const ship = this.ships.find((s) => s.id === this.selectedShipId);
    if (!ship) return;
    const nextOrient: Orientation = ship.orientation === 'H' ? 'V' : 'H';

    // Try anchor first, then small nudge back if near board edge
    const candidates = [
      { x: ship.x, y: ship.y },
      {
        x: nextOrient === 'H' ? Math.min(ship.x, GRID_SIZE - ship.length) : ship.x,
        y: nextOrient === 'V' ? Math.min(ship.y, GRID_SIZE - ship.length) : ship.y,
      },
      { x: Math.max(0, ship.x - 1), y: ship.y },
      { x: ship.x, y: Math.max(0, ship.y - 1) },
    ];

    for (const cand of candidates) {
      if (isValidPlacement(ship.id, cand.x, cand.y, ship.length, nextOrient, this.ships)) {
        ship.x = cand.x;
        ship.y = cand.y;
        ship.orientation = nextOrient;
        this.updateShipTransform(ship);
        this.sound.playSnap();
        this.setNotice(`Rotated ${ship.name} ${nextOrient === 'H' ? 'horizontal' : 'vertical'}`);
        this.emitState();
        return;
      }
    }
    this.sound.playInvalid();
    this.setNotice(`No clear water to rotate ${ship.name}`);
  }

  public autoArrangeFleet(): void {
    if (this.phase !== 'setup') return;
    this.ships = randomizeFleet();
    this.syncShipsToScene();
    this.updateSelectionVisuals();
    this.sound.playSnap();
    this.setNotice('Fleet repositioned');
    this.emitState();
  }

  public resetCamera(): void {
    this.heroCamTransition = true;
  }

  public toggleMute(): void {
    this.sound.toggleMute();
    this.emitState();
  }

  public newGame(): void {
    // Clear combat markers & particles
    while (this.markersGroup.children.length > 0) {
      this.markersGroup.remove(this.markersGroup.children[0]);
    }
    this.particles.forEach((p) => this.scene.remove(p.mesh));
    this.particles = [];
    this.ripples.forEach((r) => this.scene.remove(r.mesh));
    this.ripples = [];
    this.fires = [];
    this.missileObj.group.visible = false;
    this.missileFlightActive = false;
    this.targetReticle.visible = false;
    this.pendingTarget = null;
    this.draggingShipId = null;
    this.hidePreview();

    this.phase = 'setup';
    this.missiles = STARTING_MISSILES;
    this.ships = randomizeFleet();
    this.selectedShipId = this.ships[0].id;
    this.shots = [];
    this.firedKeys.clear();
    this.diceX = null;
    this.diceY = null;
    this.notice = 'Drag or click ships to arrange, then roll';
    this.noticeTimer = 3.5;

    this.syncShipsToScene();
    this.updateSelectionVisuals();
    this.sound.playSnap();
    this.emitState();
  }

  public rollAndFire(): void {
    if (this.phase !== 'setup' && this.phase !== 'combat') return;
    if (this.missiles <= 0) return;

    // Pick randomly among remaining un-struck water cells
    const candidates: { x: number; y: number }[] = [];
    for (let x = 0; x < GRID_SIZE; x++) {
      for (let y = 0; y < GRID_SIZE; y++) {
        if (!isIslandCell(x, y) && !this.firedKeys.has(cellKey(x, y))) {
          candidates.push({ x, y });
        }
      }
    }
    if (candidates.length === 0) return;

    const target = candidates[Math.floor(Math.random() * candidates.length)];
    this.pendingTarget = target;
    this.selectedShipId = null;
    this.draggingShipId = null;
    this.hidePreview();
    this.updateSelectionVisuals();

    // Spend 1 missile immediately on launch cycle
    this.missiles = Math.max(0, this.missiles - 1);
    this.diceX = target.x + 1;
    this.diceY = Y_LABELS[target.y];
    this.phase = 'rolling';
    this.rollTimer = 0;
    this.rollDuration = 1.85;
    this.setNotice(`Rolling coordinates…`);

    // Launch both 3D dice so they tumble dramatically across the screen before bouncing into the Dice Basin
    this.startDieRoll(this.xDieAnim, target.x, -1.12);
    this.startDieRoll(this.yDieAnim, target.y, 1.12);
    this.sound.playDiceRattle();

    // Pre-aim turret toward target cell
    const tw = gridToWorld(target.x, target.y);
    const dx = tw.x - LAUNCHER_ISLAND_POS.x;
    const dz = tw.z - LAUNCHER_ISLAND_POS.z;
    this.aimYawTarget = Math.atan2(-dz, dx);

    this.emitState();
  }

  private startDieRoll(die: DieAnim, faceIdx: number, xOffset: number): void {
    die.targetFace = faceIdx;
    die.targetQuat.copy(DIE_FACE_QUATS[faceIdx]);
    die.settled = false;
    die.settleTime = 0;
    // Start high on the opposite upper side of the enlarged board so both dice sweep across the screen
    const startX = xOffset < 0 ? 5.8 : 9.0;
    const startZ = xOffset < 0 ? 4.8 : 2.0;
    die.pos.set(startX, 10.6 + (xOffset < 0 ? 0.6 : -0.4), startZ);
    die.ref.mesh.position.copy(die.pos);
    die.ref.mesh.scale.setScalar(1.38);
    die.vel.set(0, 0, 0);
    die.angVel.set(
      (Math.random() > 0.5 ? 1 : -1) * (11 + Math.random() * 5),
      (Math.random() > 0.5 ? 1 : -1) * (9 + Math.random() * 5),
      (Math.random() > 0.5 ? 1 : -1) * (10 + Math.random() * 5),
    );
  }

  private launchMissile(): void {
    if (!this.pendingTarget) return;
    this.phase = 'firing';

    const tw = gridToWorld(this.pendingTarget.x, this.pendingTarget.y);
    this.targetReticle.position.set(tw.x, 0, tw.z);
    this.targetReticle.visible = true;

    // World muzzle position
    this.launcher.muzzlePoint.getWorldPosition(this.missileP0);
    this.missileP2.set(tw.x, 0.35, tw.z);
    this.missileP1.set(
      (this.missileP0.x + this.missileP2.x) * 0.5,
      Math.max(this.missileP0.y, 3) + 8.8,
      (this.missileP0.z + this.missileP2.z) * 0.5,
    );

    this.missileObj.group.position.copy(this.missileP0);
    this.missileObj.group.visible = true;
    this.missileFlightActive = true;
    this.missileFlightT = 0;
    this.smokeSpawnTimer = 0;

    // Flash & rear back-blast smoke at launcher
    this.flashLight.position.copy(this.missileP0);
    this.flashLight.color.setHex(0xffb44c);
    this.flashIntensity = 4.5;
    this.spawnSmokeBurst(this.missileP0, 10, 0xdfe7eb);
    this.sound.playLaunch();
    this.setNotice(`Missile inbound to ${formatCoord(this.pendingTarget.x, this.pendingTarget.y)}`);
    this.emitState();
  }

  private resolveImpact(): void {
    if (!this.pendingTarget) return;
    const { x, y } = this.pendingTarget;
    const key = cellKey(x, y);
    this.firedKeys.add(key);
    this.missileObj.group.visible = false;
    this.missileFlightActive = false;
    this.targetReticle.visible = false;

    const tw = gridToWorld(x, y);

    // Check if any ship occupies (x, y)
    let hitShip: ShipState | null = null;
    let hitSegIdx = -1;
    for (const s of this.ships) {
      const cells = getShipCells(s);
      const idx = cells.findIndex((c) => c.x === x && c.y === y);
      if (idx !== -1) {
        hitShip = s;
        hitSegIdx = idx;
        break;
      }
    }

    let result: ShotResult = 'miss';
    if (hitShip) {
      if (!hitShip.hits.includes(hitSegIdx)) {
        hitShip.hits.push(hitSegIdx);
      }
      // Refill missile by +1 on hit
      this.missiles += 1;

      if (hitShip.hits.length >= hitShip.length) {
        hitShip.sunk = true;
        result = 'sunk';
        this.sound.playHitExplosion();
        this.sound.playShipSunk();
        this.setNotice(`Direct hit! ${hitShip.name} sunk · +1 missile`);
        this.cameraShake = 0.55;
      } else {
        result = 'hit';
        this.sound.playHitExplosion();
        this.setNotice(`Hit on ${hitShip.name} · +1 missile refilled`);
        this.cameraShake = 0.34;
      }

      // Dramatic fireball explosion VFX
      this.flashLight.position.set(tw.x, 2.1, tw.z);
      this.flashLight.color.setHex(0xff7722);
      this.flashIntensity = 7.5;
      this.spawnExplosion(tw.x, 0.75, tw.z, result === 'sunk' ? 1.45 : 1.0);
      this.spawnRipple(tw.x, tw.z, 3.6, 0xffaa55);
      this.addHitMarker(tw.x, tw.z);
      this.fires.push({
        pos: new THREE.Vector3(tw.x, 0.95, tw.z),
        shipId: hitShip.id,
        timer: 0,
      });
    } else {
      result = 'miss';
      this.sound.playSplash();
      this.setNotice(`Miss at ${formatCoord(x, y)} · no refill`);
      this.cameraShake = 0.12;
      this.spawnSplash(tw.x, tw.z);
      this.spawnRipple(tw.x, tw.z, 3.2, 0xe8faff);
      this.addMissMarker(tw.x, tw.z);
    }

    const record: ShotRecord = {
      x,
      y,
      coordLabel: formatCoord(x, y),
      result,
      shipName: hitShip?.name,
    };
    this.shots = [record, ...this.shots];
    this.pendingTarget = null;

    // Check end-of-game conditions
    const allSunk = this.ships.every((s) => s.sunk);
    if (allSunk) {
      this.phase = 'victory';
      this.sound.playVictory();
      this.setNotice('All enemy ships destroyed');
      this.recordBestStats(true);
    } else if (this.missiles <= 0) {
      this.phase = 'defeat';
      this.sound.playDefeat();
      this.setNotice('Out of missiles');
      this.recordBestStats(false);
    } else {
      this.phase = 'combat';
    }

    this.emitState();
  }

  private recordBestStats(won: boolean): void {
    const totalHits = this.ships.reduce((acc, s) => acc + s.hits.length, 0);
    const next = {
      gamesPlayed: this.bestStats.gamesPlayed + 1,
      wins: this.bestStats.wins + (won ? 1 : 0),
      bestHits: Math.max(this.bestStats.bestHits, totalHits),
      bestShots:
        won && (this.bestStats.bestShots === 0 || this.shots.length < this.bestStats.bestShots)
          ? this.shots.length
          : this.bestStats.bestShots,
    };
    this.bestStats = next;
    saveBestStats(next);
  }

  // ---- VFX helpers ----

  private addHitMarker(x: number, z: number): void {
    const g = new THREE.Group();
    g.position.set(x, 0.92, z);
    const mat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    const bar1 = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.18), mat);
    bar1.rotation.y = Math.PI / 4;
    const bar2 = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.18), mat);
    bar2.rotation.y = -Math.PI / 4;
    g.add(bar1, bar2);
    this.markersGroup.add(g);
  }

  private addMissMarker(x: number, z: number): void {
    const g = new THREE.Group();
    g.position.set(x, 0.08, z);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.32, 0.56, 20),
      new THREE.MeshBasicMaterial({
        color: 0xe6f7ff,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    g.add(ring);
    const buoy = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.15, 0.24, 10),
      new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.5 }),
    );
    buoy.position.y = 0.08;
    g.add(buoy);
    this.markersGroup.add(g);
  }

  private spawnRipple(x: number, z: number, maxScale: number, colorHex: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.sharedRippleGeo, mat);
    mesh.position.set(x, 0.06, z);
    this.scene.add(mesh);
    this.ripples.push({ mesh, life: 0, maxLife: 1.05, maxScale });
  }

  private spawnExplosion(x: number, y: number, z: number, scale: number): void {
    const fireColors = [0xfff0a0, 0xffa62b, 0xef4444, 0x451a03];
    for (let i = 0; i < 20; i++) {
      const col = fireColors[Math.floor(Math.random() * fireColors.length)];
      const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(this.sharedParticleGeo, mat);
      mesh.position.set(x + (Math.random() - 0.5) * 0.6, y, z + (Math.random() - 0.5) * 0.6);
      this.scene.add(mesh);
      const ang = Math.random() * Math.PI * 2;
      const spd = (1.5 + Math.random() * 4.2) * scale;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 2.8 + Math.random() * 5.2 * scale, Math.sin(ang) * spd),
        life: 0,
        maxLife: 0.55 + Math.random() * 0.45,
        gravity: -8.5,
        scaleStart: (0.7 + Math.random() * 0.7) * scale,
        scaleEnd: 0.15,
        fade: true,
      });
    }

    // Dark smoke plume & debris shards
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: i < 5 ? 0x2a2e33 : 0x5c3e2e,
        roughness: 0.9,
        transparent: true,
        opacity: 0.85,
      });
      const mesh = new THREE.Mesh(i < 5 ? this.sharedParticleGeo : this.sharedCubeGeo, mat);
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      const ang = Math.random() * Math.PI * 2;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(ang) * (1.2 + Math.random() * 2.5), 3.2 + Math.random() * 3.8, Math.sin(ang) * (1.2 + Math.random() * 2.5)),
        life: 0,
        maxLife: 0.95 + Math.random() * 0.6,
        gravity: i < 5 ? 0.6 : -11.5,
        scaleStart: i < 5 ? 0.9 * scale : 0.7,
        scaleEnd: i < 5 ? 2.4 * scale : 0.3,
        fade: true,
      });
    }
  }

  private spawnSplash(x: number, z: number): void {
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xffffff : 0xcbefff,
        transparent: true,
        opacity: 0.92,
      });
      const mesh = new THREE.Mesh(this.sharedParticleGeo, mat);
      mesh.position.set(x + (Math.random() - 0.5) * 0.4, 0.2, z + (Math.random() - 0.5) * 0.4);
      this.scene.add(mesh);
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.8 + Math.random() * 2.6;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 4.0 + Math.random() * 4.5, Math.sin(ang) * spd),
        life: 0,
        maxLife: 0.65 + Math.random() * 0.35,
        gravity: -12.0,
        scaleStart: 0.45 + Math.random() * 0.4,
        scaleEnd: 0.12,
        fade: true,
      });
    }
  }

  private spawnSmokeBurst(pos: THREE.Vector3, count: number, colorHex: number): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.smokeTex,
        color: colorHex,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.sharedParticleGeo, mat);
      mesh.position.copy(pos);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3((Math.random() - 0.5) * 1.8, 0.8 + Math.random() * 1.4, (Math.random() - 0.5) * 1.8),
        life: 0,
        maxLife: 0.55 + Math.random() * 0.4,
        gravity: 0.5,
        scaleStart: 0.55,
        scaleEnd: 1.9,
        fade: true,
      });
    }
  }

  private setNotice(text: string): void {
    this.notice = text;
    this.noticeTimer = 3.2;
  }

  // ---- Input & Raycasting ----

  private updatePointerNdc(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private getGridCellFromPointer(): { x: number; y: number } | null {
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.boardPlane, _v1);
    if (!hit) return null;
    return worldToGrid(hit.x, hit.z);
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.phase !== 'setup') return;
    if (e.button === 2) return; // right-click handled on contextmenu

    this.updatePointerNdc(e);
    this.dragStartScreen = { x: e.clientX, y: e.clientY };
    this.pointerMoved = false;

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const shipHits = this.raycaster.intersectObjects(this.shipHitboxes, false);
    if (shipHits.length > 0) {
      const shipId = shipHits[0].object.userData.shipId as string;
      const ship = this.ships.find((s) => s.id === shipId);
      if (ship) {
        this.selectedShipId = shipId;
        this.draggingShipId = shipId;
        this.controls.enabled = false;
        const cell = this.getGridCellFromPointer();
        if (cell) {
          this.dragOffsetCells = { x: cell.x - ship.x, y: cell.y - ship.y };
          this.dragHoverCell = { x: ship.x, y: ship.y };
          this.showPreview(ship.x, ship.y, ship.length, ship.orientation, true);
        }
        this.updateSelectionVisuals();
        this.emitState();
      }
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.phase !== 'setup') return;
    this.updatePointerNdc(e);

    if (Math.hypot(e.clientX - this.dragStartScreen.x, e.clientY - this.dragStartScreen.y) > 6) {
      this.pointerMoved = true;
    }

    if (this.draggingShipId) {
      const ship = this.ships.find((s) => s.id === this.draggingShipId);
      const cell = this.getGridCellFromPointer();
      if (ship && cell) {
        const targetX = cell.x - this.dragOffsetCells.x;
        const targetY = cell.y - this.dragOffsetCells.y;
        this.dragHoverCell = { x: targetX, y: targetY };
        const valid = isValidPlacement(ship.id, targetX, targetY, ship.length, ship.orientation, this.ships);
        this.showPreview(targetX, targetY, ship.length, ship.orientation, valid);
        const model = this.shipModels.get(ship.id);
        if (model) {
          const fake = { ...ship, x: targetX, y: targetY };
          const c = getShipCenterWorld(fake);
          model.group.position.set(c.x, 0.25, c.z);
        }
      }
      this.renderer.domElement.style.cursor = 'grabbing';
      return;
    }

    // Hover cursor feedback over ships
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const overShip = this.raycaster.intersectObjects(this.shipHitboxes, false).length > 0;
    this.renderer.domElement.style.cursor = overShip ? 'grab' : 'default';
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (this.phase !== 'setup') return;
    this.updatePointerNdc(e);

    if (this.draggingShipId) {
      const ship = this.ships.find((s) => s.id === this.draggingShipId);
      this.controls.enabled = true;
      this.hidePreview();

      if (ship && this.pointerMoved && this.dragHoverCell) {
        const { x, y } = this.dragHoverCell;
        if (isValidPlacement(ship.id, x, y, ship.length, ship.orientation, this.ships)) {
          ship.x = x;
          ship.y = y;
          this.sound.playSnap();
          this.setNotice(`Moved ${ship.name} to ${formatCoord(x, y)}`);
        } else {
          this.sound.playInvalid();
          this.setNotice('Blocked by island, ship, or grid edge');
        }
      }
      if (ship) {
        this.updateShipTransform(ship);
      }
      this.draggingShipId = null;
      this.dragHoverCell = null;
      this.renderer.domElement.style.cursor = 'default';
      this.emitState();
      return;
    }

    // Tap empty water tile to move the currently selected ship there
    if (!this.pointerMoved && this.selectedShipId) {
      const cell = this.getGridCellFromPointer();
      const ship = this.ships.find((s) => s.id === this.selectedShipId);
      if (cell && ship && !isIslandCell(cell.x, cell.y)) {
        if (isValidPlacement(ship.id, cell.x, cell.y, ship.length, ship.orientation, this.ships)) {
          ship.x = cell.x;
          ship.y = cell.y;
          this.updateShipTransform(ship);
          this.sound.playSnap();
          this.setNotice(`Placed ${ship.name} at ${formatCoord(cell.x, cell.y)}`);
          this.emitState();
        }
      }
    }
  };

  private handleContextMenu = (e: MouseEvent): void => {
    if (this.phase !== 'setup') return;
    e.preventDefault();
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.shipHitboxes, false);
    if (hits.length > 0) {
      this.selectedShipId = hits[0].object.userData.shipId as string;
      this.updateSelectionVisuals();
      this.rotateSelectedShip();
    }
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    this.updateFrustumForAspect(aspect);
    this.camera.left = (-this.frustumSize * aspect) / 2;
    this.camera.right = (this.frustumSize * aspect) / 2;
    this.camera.top = this.frustumSize / 2;
    this.camera.bottom = -this.frustumSize / 2;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('contextmenu', this.handleContextMenu);
    dom.addEventListener('webglcontextlost', this.handleContextLost);
    window.addEventListener('resize', this.handleResize);
  }

  // ---- Main Simulation & Render Loop ----

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 6);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 6);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    this.updateScene(dt);

    // Optional transient impact camera shake offset
    const shakeX = this.cameraShake > 0.005 ? (Math.random() - 0.5) * this.cameraShake : 0;
    const shakeY = this.cameraShake > 0.005 ? (Math.random() - 0.5) * this.cameraShake : 0;
    this.cameraShake = THREE.MathUtils.damp(this.cameraShake, 0, 8, dt);

    if (this.heroCamTransition) {
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, HERO_CAM_POS.x, 5, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, HERO_CAM_POS.y, 5, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, HERO_CAM_POS.z, 5, dt);
      this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, HERO_TARGET.x, 5, dt);
      this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, HERO_TARGET.y, 5, dt);
      this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, HERO_TARGET.z, 5, dt);
      this.camera.zoom = THREE.MathUtils.damp(this.camera.zoom, 1, 5, dt);
      this.camera.updateProjectionMatrix();
      if (this.camera.position.distanceTo(HERO_CAM_POS) < 0.08 && Math.abs(this.camera.zoom - 1) < 0.01) {
        this.heroCamTransition = false;
      }
    }

    this.controls.update();
    if (shakeX !== 0 || shakeY !== 0) {
      this.camera.position.x += shakeX;
      this.camera.position.y += shakeY;
    }

    this.renderer.render(this.scene, this.camera);

    if (shakeX !== 0 || shakeY !== 0) {
      this.camera.position.x -= shakeX;
      this.camera.position.y -= shakeY;
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private updateScene(dt: number): void {
    // Scroll water normal map gently for sunlit shimmer
    this.waterNormalTex.offset.x += dt * 0.025;
    this.waterNormalTex.offset.y += dt * 0.016;

    // Spin lighthouse beam & launcher radar
    if (this.lighthouseBeam) {
      this.lighthouseBeam.rotation.y += dt * 0.52;
    }
    if (this.launcher) {
      this.launcher.radar.rotation.y += dt * 1.1;
      // Smoothly yaw turret toward aimed target
      let diff = this.aimYawTarget - this.launcher.turretYaw.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.launcher.turretYaw.rotation.y += diff * Math.min(1, dt * 6);
      const targetPitch = this.phase === 'rolling' || this.phase === 'firing' ? 0.72 : 0.44;
      this.launcher.launcherPitch.rotation.z = THREE.MathUtils.damp(
        this.launcher.launcherPitch.rotation.z,
        targetPitch,
        6,
        dt,
      );
      this.launcher.beaconMat.emissiveIntensity =
        this.phase === 'rolling' || this.phase === 'firing'
          ? 1.4 + Math.sin(this.elapsed * 12) * 0.6
          : 0.45;
    }

    // Gentle ship ocean bobbing & radar spinning + smooth sinking animation
    this.ships.forEach((ship, idx) => {
      const m = this.shipModels.get(ship.id);
      if (!m) return;
      if (m.radar) m.radar.rotation.y += dt * (1.2 + idx * 0.15);
      if (ship.sunk) {
        m.inner.position.y = THREE.MathUtils.damp(m.inner.position.y, -0.78, 1.8, dt);
        m.inner.rotation.x = THREE.MathUtils.damp(m.inner.rotation.x, 0.34, 1.6, dt);
        m.inner.rotation.z = THREE.MathUtils.damp(m.inner.rotation.z, -0.14, 1.5, dt);
      } else {
        const wave = Math.sin(this.elapsed * 1.8 + idx * 1.7);
        m.inner.position.y = wave * 0.055;
        m.inner.rotation.x = Math.cos(this.elapsed * 1.4 + idx) * 0.02;
        m.inner.rotation.z = Math.sin(this.elapsed * 1.2 + idx * 2.1) * 0.015;
      }
      // Subtle wake shimmer
      const ws = 1 + Math.sin(this.elapsed * 2.2 + idx) * 0.035;
      m.wakeMesh.scale.set(ws, 1, ws);
    });

    // Update target reticle pulse scale
    if (this.targetReticle.visible) {
      const rs = 0.94 + Math.sin(this.elapsed * 10) * 0.08;
      this.targetReticle.scale.set(rs, 1, rs);
      this.targetReticle.rotation.y += dt * 1.4;
    }

    // Decay transient flash light
    if (this.flashIntensity > 0.01) {
      this.flashIntensity = THREE.MathUtils.damp(this.flashIntensity, 0, 9, dt);
      this.flashLight.intensity = this.flashIntensity;
    }

    // Dice rolling physics
    if (this.phase === 'rolling') {
      this.rollTimer += dt;
      this.updateDiePhysics(this.xDieAnim, dt, -1.12);
      this.updateDiePhysics(this.yDieAnim, dt, 1.12);
      if (this.rollTimer >= this.rollDuration) {
        this.snapDieToTarget(this.xDieAnim, -1.12);
        this.snapDieToTarget(this.yDieAnim, 1.12);
        this.launchMissile();
      }
    }

    // Ballistic missile flight
    if (this.missileFlightActive) {
      this.missileFlightT += dt / this.missileFlightDuration;
      const t = Math.min(1, this.missileFlightT);
      const it = 1 - t;
      // Quadratic Bezier curve
      _v1.set(
        it * it * this.missileP0.x + 2 * it * t * this.missileP1.x + t * t * this.missileP2.x,
        it * it * this.missileP0.y + 2 * it * t * this.missileP1.y + t * t * this.missileP2.y,
        it * it * this.missileP0.z + 2 * it * t * this.missileP1.z + t * t * this.missileP2.z,
      );
      const tNext = Math.min(1, t + 0.025);
      const itN = 1 - tNext;
      _v2.set(
        itN * itN * this.missileP0.x + 2 * itN * tNext * this.missileP1.x + tNext * tNext * this.missileP2.x,
        itN * itN * this.missileP0.y + 2 * itN * tNext * this.missileP1.y + tNext * tNext * this.missileP2.y,
        itN * itN * this.missileP0.z + 2 * itN * tNext * this.missileP1.z + tNext * tNext * this.missileP2.z,
      );
      this.missileObj.group.position.copy(_v1);
      if (tNext > t) {
        this.missileObj.group.lookAt(_v2);
      }
      this.missileObj.exhaustGlow.scale.set(
        1,
        0.85 + Math.sin(this.elapsed * 45) * 0.28,
        1,
      );

      this.smokeSpawnTimer += dt;
      if (this.smokeSpawnTimer >= 0.032) {
        this.smokeSpawnTimer = 0;
        this.spawnSmokeBurst(_v1, 1, 0xedf2f7);
      }

      if (t >= 1) {
        this.resolveImpact();
      }
    }

    // Persistent smoke/embers rising from damaged ship segments
    for (const f of this.fires) {
      f.timer += dt;
      if (f.timer >= 0.16) {
        f.timer = 0;
        const isEmber = Math.random() < 0.35;
        const mat = new THREE.MeshBasicMaterial({
          color: isEmber ? 0xff922b : 0x2d333a,
          transparent: true,
          opacity: isEmber ? 0.9 : 0.48,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(this.sharedParticleGeo, mat);
        mesh.position.set(f.pos.x + (Math.random() - 0.5) * 0.32, f.pos.y, f.pos.z + (Math.random() - 0.5) * 0.32);
        this.scene.add(mesh);
        this.particles.push({
          mesh,
          vel: new THREE.Vector3((Math.random() - 0.5) * 0.45, 1.4 + Math.random() * 0.9, (Math.random() - 0.5) * 0.45),
          life: 0,
          maxLife: isEmber ? 0.48 : 1.05,
          gravity: 0.25,
          scaleStart: isEmber ? 0.35 : 0.42,
          scaleEnd: isEmber ? 0.1 : 1.15,
          fade: true,
        });
      }
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      const k = p.life / p.maxLife;
      p.vel.y += p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      const s = THREE.MathUtils.lerp(p.scaleStart, p.scaleEnd, k);
      p.mesh.scale.setScalar(s);
      if (p.fade) {
        const m = p.mesh.material as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
        m.opacity = (1 - k) * 0.9;
      }
    }

    // Update expanding water ripples
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.life += dt;
      if (r.life >= r.maxLife) {
        this.scene.remove(r.mesh);
        (r.mesh.material as THREE.Material).dispose();
        this.ripples.splice(i, 1);
        continue;
      }
      const k = r.life / r.maxLife;
      const s = 0.5 + k * r.maxScale;
      r.mesh.scale.setScalar(s);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.78;
    }

    // Auto-clear ephemeral notice banner
    if (this.noticeTimer > 0) {
      this.noticeTimer -= dt;
      if (this.noticeTimer <= 0 && this.notice !== null) {
        this.notice = null;
        this.emitState();
      }
    }
  }

  private updateDiePhysics(die: DieAnim, dt: number, xOffset: number): void {
    const floorY = 1.46;
    const homeX = DICE_TRAY_POS.x + xOffset;
    const homeZ = DICE_TRAY_POS.z;
    const startX = xOffset < 0 ? 5.8 : 9.0;
    const startZ = xOffset < 0 ? 4.8 : 2.0;
    const startY = 10.6 + (xOffset < 0 ? 0.6 : -0.4);

    // Phase A (0 -> 0.58): Sweep dramatically across the viewport with multi-axis tumbling
    const flightRatio = 0.58;
    if (this.rollTimer < this.rollDuration * flightRatio) {
      const t = this.rollTimer / (this.rollDuration * flightRatio);
      // Ease-in-out cubic horizontally so it glides boldly across center screen then drops into the tray
      const easeX = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const arch = Math.sin(t * Math.PI) * 3.8;
      // Add subtle lateral weave so the two dice feel lively and never collide awkwardly
      const weave = Math.sin(t * Math.PI * 2) * (xOffset < 0 ? -0.9 : 0.9);
      die.pos.x = THREE.MathUtils.lerp(startX, homeX, easeX) + weave * (1 - t);
      die.pos.z = THREE.MathUtils.lerp(startZ, homeZ, easeX) - weave * 0.45 * (1 - t);
      die.pos.y = THREE.MathUtils.lerp(startY, floorY, t * t) + arch;
      die.ref.mesh.position.copy(die.pos);

      // Slightly larger while soaring so numbers/letters flash clearly as they tumble
      const airScale = THREE.MathUtils.lerp(1.42, 1.0, Math.pow(t, 1.5));
      die.ref.mesh.scale.setScalar(airScale);

      _euler.set(die.angVel.x * dt, die.angVel.y * dt, die.angVel.z * dt);
      _q1.setFromEuler(_euler);
      die.ref.mesh.quaternion.premultiply(_q1);
      return;
    }

    // Phase B (0.58 -> 1.0): Crisp double bounce on the felt mat while snapping rotation to target face
    const localT = (this.rollTimer - this.rollDuration * flightRatio) / (this.rollDuration * (1 - flightRatio));
    const clampedT = Math.min(1, localT);
    const bounceEnv = Math.abs(Math.sin(clampedT * Math.PI * 2.2)) * Math.pow(1 - clampedT, 1.85);
    die.pos.x = THREE.MathUtils.damp(die.pos.x, homeX, 12, dt);
    die.pos.z = THREE.MathUtils.damp(die.pos.z, homeZ, 12, dt);
    die.pos.y = floorY + bounceEnv * 1.65;
    die.ref.mesh.position.copy(die.pos);
    die.ref.mesh.scale.setScalar(1.0);

    // Smoothly slerp into exact target quaternion so the rolled coordinate lands dead-flat face-up
    die.ref.mesh.quaternion.slerp(die.targetQuat, Math.min(1, dt * (7.5 + clampedT * 10)));
  }

  private snapDieToTarget(die: DieAnim, xOffset: number): void {
    die.pos.set(DICE_TRAY_POS.x + xOffset, 1.46, DICE_TRAY_POS.z);
    die.ref.mesh.position.copy(die.pos);
    die.ref.mesh.scale.setScalar(1.0);
    die.ref.mesh.quaternion.copy(die.targetQuat);
    die.settled = true;
  }

  private emitState(): void {
    const totalShipCells = this.ships.reduce((acc, s) => acc + s.length, 0);
    const totalHits = this.ships.reduce((acc, s) => acc + s.hits.length, 0);
    const shipsSunk = this.ships.filter((s) => s.sunk).length;
    this.onStateChange({
      phase: this.phase,
      missiles: this.missiles,
      ships: this.ships.map((s) => ({ ...s, hits: [...s.hits] })),
      selectedShipId: this.selectedShipId,
      shots: this.shots,
      lastShot: this.shots[0] ?? null,
      diceX: this.diceX,
      diceY: this.diceY,
      totalShipCells,
      totalHits,
      shipsSunk,
      muted: this.sound.isMuted(),
      notice: this.notice,
      bestStats: this.bestStats,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('contextmenu', this.handleContextMenu);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);
    window.removeEventListener('resize', this.handleResize);

    this.controls.dispose();
    this.sound.dispose();

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material?.dispose();
        }
      }
    });

    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
