import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CELL_SIZE, ShipState } from './types';
import {
  createDiceTrayMatTexture,
  createDieFaceTexture,
  createHazardPadTexture,
  createHelipadTexture,
} from './textures';

export interface ShipModelRefs {
  group: THREE.Group;
  inner: THREE.Group; // bobs & sinks smoothly
  radar?: THREE.Object3D;
  selectionRing: THREE.Mesh;
  wakeMesh: THREE.Mesh;
  hitAnchors: THREE.Vector3[]; // local positions of each segment center
  hitbox: THREE.Mesh;
}

export interface LauncherRefs {
  islandGroup: THREE.Group;
  turretYaw: THREE.Group;
  launcherPitch: THREE.Group;
  muzzlePoint: THREE.Object3D;
  radar: THREE.Object3D;
  beaconMat: THREE.MeshStandardMaterial;
}

export interface DiceRefs {
  mesh: THREE.Object3D;
  materials: THREE.MeshStandardMaterial[];
}

function createHullShape(length: number, halfWidth: number): THREE.Shape {
  const halfL = length / 2;
  const shape = new THREE.Shape();
  // Pointed bow toward +X, tapered stern toward -X
  shape.moveTo(-halfL + 0.12, -halfWidth * 0.82);
  shape.lineTo(halfL * 0.48, -halfWidth);
  shape.quadraticCurveTo(halfL * 0.85, -halfWidth * 0.62, halfL, 0);
  shape.quadraticCurveTo(halfL * 0.85, halfWidth * 0.62, halfL * 0.48, halfWidth);
  shape.lineTo(-halfL + 0.12, halfWidth * 0.82);
  shape.quadraticCurveTo(-halfL, halfWidth * 0.55, -halfL, 0);
  shape.quadraticCurveTo(-halfL, -halfWidth * 0.55, -halfL + 0.12, -halfWidth * 0.82);
  return shape;
}

function extrudeHull(
  length: number,
  halfWidth: number,
  depth: number,
  bevel = 0.04,
): THREE.BufferGeometry {
  const shape = createHullShape(length, halfWidth);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.7,
    bevelSegments: 4,
    curveSegments: 24,
  });
  geo.rotateX(-Math.PI / 2); // Extrude upwards along +Y (shape X stays +X, shape Y becomes -Z)
  geo.computeVertexNormals();
  return geo;
}

function addTurret(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  steelMat: THREE.Material,
  darkMat: THREE.Material,
  scale = 1,
  twin = false,
): void {
  const turret = new THREE.Group();
  turret.position.set(x, y, z);
  turret.scale.setScalar(scale);

  const barbette = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.2, 0.1, 20),
    darkMat,
  );
  barbette.position.y = 0.05;
  turret.add(barbette);

  const housing = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.14, 0.24, 3, 0.025), steelMat);
  housing.position.y = 0.14;
  housing.castShadow = true;
  housing.receiveShadow = true;
  turret.add(housing);

  const slope = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.22), steelMat);
  slope.position.set(0.12, 0.13, 0);
  slope.rotation.z = -0.4;
  turret.add(slope);

  const barrelGeo = new THREE.CylinderGeometry(0.022, 0.032, 0.42, 14);
  barrelGeo.rotateZ(-Math.PI / 2);
  if (twin) {
    [-0.055, 0.055].forEach((bz) => {
      const b = new THREE.Mesh(barrelGeo, darkMat);
      b.position.set(0.28, 0.15, bz);
      b.rotation.z = 0.06;
      b.castShadow = true;
      turret.add(b);
    });
  } else {
    const b = new THREE.Mesh(barrelGeo, darkMat);
    b.position.set(0.28, 0.15, 0);
    b.rotation.z = 0.07;
    b.castShadow = true;
    turret.add(b);
  }

  parent.add(turret);
}

export function buildBattleshipModel(
  ship: ShipState,
  anisotropy: number,
  sharedFoamTex: THREE.CanvasTexture,
): ShipModelRefs {
  const group = new THREE.Group();
  const inner = new THREE.Group();
  group.add(inner);

  const totalLen = ship.length * CELL_SIZE - 0.65;
  const beam = ship.length === 4 ? 0.78 : ship.length === 3 ? 0.62 : 0.48;

  // Materials with strong roughness/metalness contrast
  const waterlineMat = new THREE.MeshStandardMaterial({
    color: 0x8e2e26,
    roughness: 0.78,
    metalness: 0.08,
  });
  const hullMat = new THREE.MeshStandardMaterial({
    color: ship.id === 'vanguard' ? 0x3b4958 : ship.id === 'sentinel' ? 0x465868 : ship.id === 'ironclad' ? 0x374c54 : 0x4e5d6b,
    roughness: 0.58,
    metalness: 0.32,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0x5c6b78,
    roughness: 0.74,
    metalness: 0.15,
  });
  const superMat = new THREE.MeshStandardMaterial({
    color: 0x8fa0ad,
    roughness: 0.48,
    metalness: 0.36,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x222c36,
    roughness: 0.32,
    metalness: 0.72,
  });
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0x0b1a24,
    roughness: 0.12,
    metalness: 0.85,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(ship.accentHex),
    roughness: 0.42,
    metalness: 0.2,
  });

  // Lower crimson anti-fouling hull sitting right at waterline
  const lowerHull = new THREE.Mesh(extrudeHull(totalLen * 0.96, beam * 0.92, 0.22, 0.03), waterlineMat);
  lowerHull.position.y = -0.16;
  inner.add(lowerHull);

  // Upper armored hull
  const upperHull = new THREE.Mesh(extrudeHull(totalLen, beam, 0.44, 0.04), hullMat);
  upperHull.position.y = 0.02;
  upperHull.castShadow = true;
  upperHull.receiveShadow = true;
  inner.add(upperHull);

  // Inset deck plate
  const deck = new THREE.Mesh(extrudeHull(totalLen * 0.94, beam * 0.86, 0.05, 0.015), deckMat);
  deck.position.y = 0.46;
  deck.receiveShadow = true;
  inner.add(deck);

  // Subtle accent stripe across bow deck for crisp class identity
  const bowStripe = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.02, beam * 1.48), accentMat);
  bowStripe.position.set(totalLen * 0.24, 0.52, 0);
  inner.add(bowStripe);

  let radar: THREE.Object3D | undefined;

  if (ship.length === 4) {
    // Dreadnought "Vanguard": dual twin turrets, heavy stepped citadel bridge, radar tower, aft helipad
    const bridgeBase = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.42, 0.92), superMat);
    bridgeBase.position.set(-0.2, 0.72, 0);
    bridgeBase.castShadow = true;
    bridgeBase.receiveShadow = true;
    inner.add(bridgeBase);

    const bridgeMid = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.34, 0.74), superMat);
    bridgeMid.position.set(0.0, 1.08, 0);
    bridgeMid.castShadow = true;
    inner.add(bridgeMid);

    const bridgeTop = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.26, 0.62), superMat);
    bridgeTop.position.set(0.15, 1.36, 0);
    bridgeTop.castShadow = true;
    inner.add(bridgeTop);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.71, 0.08, 0.54), windowMat);
    glass.position.set(0.16, 1.4, 0);
    inner.add(glass);

    // Twin armored funnels
    [-0.45, -0.82].forEach((fx) => {
      const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.44, 10), darkMetalMat);
      funnel.position.set(fx, 1.12, 0);
      funnel.rotation.z = 0.16;
      funnel.castShadow = true;
      inner.add(funnel);
    });

    // Helipad aft
    const padTex = createHelipadTexture(anisotropy);
    const padMat = new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.72, metalness: 0.1 });
    const pad = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.04, 1.02), padMat);
    pad.position.set(-totalLen * 0.34, 0.54, 0);
    pad.receiveShadow = true;
    inner.add(pad);

    // Heavy twin gun turrets fore & mid
    addTurret(inner, totalLen * 0.32, 0.5, 0, superMat, darkMetalMat, 1.25, true);
    addTurret(inner, totalLen * 0.17, 0.52, 0, superMat, darkMetalMat, 1.1, true);
    addTurret(inner, -totalLen * 0.19, 0.52, 0, superMat, darkMetalMat, 1.08, true);

    // Mast & rotating radar bar
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.06, 0.62, 8), darkMetalMat);
    mast.position.set(0.12, 1.76, 0);
    inner.add(mast);

    const radarGroup = new THREE.Group();
    radarGroup.position.set(0.12, 2.04, 0);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.52), accentMat);
    radarGroup.add(bar);
    inner.add(radarGroup);
    radar = radarGroup;
  } else if (ship.length === 3 && ship.id === 'sentinel') {
    // Guided-Missile Cruiser "Sentinel"
    const s1 = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.36, 0.74), superMat);
    s1.position.set(-0.1, 0.68, 0);
    s1.castShadow = true;
    s1.receiveShadow = true;
    inner.add(s1);

    const s2 = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.32, 0.56), superMat);
    s2.position.set(0.18, 1.02, 0);
    s2.castShadow = true;
    inner.add(s2);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.07, 0.46), windowMat);
    glass.position.set(0.2, 1.06, 0);
    inner.add(glass);

    // VLS missile cells forward
    const vls = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.07, 0.48), darkMetalMat);
    vls.position.set(totalLen * 0.2, 0.54, 0);
    inner.add(vls);

    // Angled funnel
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.46, 8), darkMetalMat);
    funnel.position.set(-0.48, 1.05, 0);
    funnel.rotation.z = 0.2;
    funnel.castShadow = true;
    inner.add(funnel);

    addTurret(inner, totalLen * 0.36, 0.5, 0, superMat, darkMetalMat, 1.05, false);
    addTurret(inner, -totalLen * 0.31, 0.5, 0, superMat, darkMetalMat, 0.95, true);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.55, 6), darkMetalMat);
    mast.position.set(0.12, 1.44, 0);
    inner.add(mast);

    const radarGroup = new THREE.Group();
    radarGroup.position.set(0.12, 1.7, 0);
    radarGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.42), accentMat));
    inner.add(radarGroup);
    radar = radarGroup;
  } else if (ship.length === 3) {
    // Stealth Destroyer "Ironclad"
    const s1 = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.32, 0.72), superMat);
    s1.position.set(-0.1, 0.66, 0);
    s1.castShadow = true;
    s1.receiveShadow = true;
    inner.add(s1);

    const pyramid = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.52, 0.52, 4), superMat);
    pyramid.rotation.y = Math.PI / 4;
    pyramid.position.set(0.35, 1.06, 0);
    pyramid.castShadow = true;
    inner.add(pyramid);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.07, 0.42), windowMat);
    glass.position.set(0.42, 1.06, 0);
    inner.add(glass);

    // Aft helipad
    const padTex = createHelipadTexture(anisotropy);
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(0.88, 0.04, 0.78),
      new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.75, metalness: 0.1 }),
    );
    pad.position.set(-totalLen * 0.35, 0.52, 0);
    inner.add(pad);

    addTurret(inner, totalLen * 0.34, 0.5, 0, superMat, darkMetalMat, 1.0, false);

    const radarGroup = new THREE.Group();
    radarGroup.position.set(0.35, 1.44, 0);
    radarGroup.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), accentMat));
    inner.add(radarGroup);
    radar = radarGroup;
  } else {
    // Corvette "Corsair" (2 cells)
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.3, 0.56), superMat);
    cabin.position.set(-0.18, 0.65, 0);
    cabin.castShadow = true;
    cabin.receiveShadow = true;
    inner.add(cabin);

    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.24, 0.46), superMat);
    bridge.position.set(0.05, 0.9, 0);
    bridge.castShadow = true;
    inner.add(bridge);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.57, 0.07, 0.38), windowMat);
    glass.position.set(0.08, 0.94, 0);
    inner.add(glass);

    addTurret(inner, totalLen * 0.3, 0.5, 0, superMat, darkMetalMat, 0.85, false);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.04, 0.44, 6), darkMetalMat);
    mast.position.set(-0.02, 1.22, 0);
    inner.add(mast);

    const radarGroup = new THREE.Group();
    radarGroup.position.set(-0.02, 1.42, 0);
    radarGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.045, 0.34), accentMat));
    inner.add(radarGroup);
    radar = radarGroup;
  }

  // Wake foam plane hugging the water underneath the ship
  const wakeGeo = new THREE.PlaneGeometry(totalLen + 1.05, beam * 2 + 1.15);
  wakeGeo.rotateX(-Math.PI / 2);
  const wakeMat = new THREE.MeshBasicMaterial({
    map: sharedFoamTex,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const wakeMesh = new THREE.Mesh(wakeGeo, wakeMat);
  wakeMesh.position.y = 0.045;
  group.add(wakeMesh);

  // Subtle crisp selection frame sitting on waterline
  const ringGeo = new THREE.PlaneGeometry(ship.length * CELL_SIZE - 0.1, CELL_SIZE - 0.1);
  ringGeo.rotateX(-Math.PI / 2);
  const edges = new THREE.EdgesGeometry(ringGeo);
  const lineMat = new THREE.LineBasicMaterial({ color: 0xfbbf24 });
  const ringBorder = new THREE.LineSegments(edges, lineMat);
  const selectionRing = new THREE.Mesh(
    ringGeo,
    new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  selectionRing.add(ringBorder);
  selectionRing.position.y = 0.07;
  selectionRing.visible = false;
  group.add(selectionRing);

  // Simple invisible raycast proxy hitbox
  const hitbox = new THREE.Mesh(
    new THREE.BoxGeometry(ship.length * CELL_SIZE - 0.16, 1.65, CELL_SIZE - 0.16),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitbox.position.y = 0.72;
  hitbox.userData.shipId = ship.id;
  group.add(hitbox);

  // Segment center anchors (along local X axis)
  const hitAnchors: THREE.Vector3[] = [];
  const half = (ship.length - 1) / 2;
  for (let i = 0; i < ship.length; i++) {
    hitAnchors.push(new THREE.Vector3((i - half) * CELL_SIZE, 0.72, 0));
  }

  return { group, inner, radar, selectionRing, wakeMesh, hitAnchors, hitbox };
}

export function buildDice(anisotropy: number): { xDie: DiceRefs; yDie: DiceRefs } {
  const size = 1.48;
  const bodyGeo = new RoundedBoxGeometry(size, size, size, 5, 0.18);
  const plateGeo = new THREE.PlaneGeometry(size * 0.78, size * 0.78);

  const xLabels = ['1', '2', '3', '4', '5', '6'];
  const yLabels = ['A', 'B', 'C', 'D', 'E', 'F'];

  const buildSingleDie = (
    labels: string[],
    variant: 'number' | 'letter',
    bodyColor: number,
    roughness: number,
    metalness: number,
  ): DiceRefs => {
    const group = new THREE.Group();
    const shellMat = new THREE.MeshStandardMaterial({
      color: bodyColor,
      roughness,
      metalness,
    });
    const shell = new THREE.Mesh(bodyGeo, shellMat);
    shell.castShadow = true;
    shell.receiveShadow = true;
    group.add(shell);

    const materials = labels.map(
      (lbl) =>
        new THREE.MeshStandardMaterial({
          map: createDieFaceTexture(lbl, variant, anisotropy),
          roughness: variant === 'number' ? 0.34 : 0.4,
          metalness: variant === 'number' ? 0.06 : 0.26,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        }),
    );

    const d = size / 2 + 0.004;
    // Matches DIE_FACE_QUATS: 0:+Y, 1:+X, 2:+Z, 3:-Z, 4:-X, 5:-Y
    const faceTransforms: { pos: [number, number, number]; rot: [number, number, number] }[] = [
      { pos: [0, d, 0], rot: [-Math.PI / 2, 0, 0] }, // 0 -> +Y
      { pos: [d, 0, 0], rot: [0, Math.PI / 2, 0] }, // 1 -> +X
      { pos: [0, 0, d], rot: [0, 0, 0] }, // 2 -> +Z
      { pos: [0, 0, -d], rot: [0, Math.PI, 0] }, // 3 -> -Z
      { pos: [-d, 0, 0], rot: [0, -Math.PI / 2, 0] }, // 4 -> -X
      { pos: [0, -d, 0], rot: [Math.PI / 2, 0, 0] }, // 5 -> -Y
    ];

    faceTransforms.forEach((ft, idx) => {
      const plate = new THREE.Mesh(plateGeo, materials[idx]);
      plate.position.set(ft.pos[0], ft.pos[1], ft.pos[2]);
      plate.rotation.set(ft.rot[0], ft.rot[1], ft.rot[2]);
      plate.receiveShadow = true;
      group.add(plate);
    });

    return { mesh: group, materials };
  };

  return {
    xDie: buildSingleDie(xLabels, 'number', 0xe6decb, 0.34, 0.08),
    yDie: buildSingleDie(yLabels, 'letter', 0x1b2d3c, 0.38, 0.34),
  };
}

export function buildDiceTrayIsland(anisotropy: number, foamTex: THREE.CanvasTexture): THREE.Group {
  const group = new THREE.Group();

  // Smooth coastal basalt plinth anchored in the sea
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x565e61,
    roughness: 0.9,
    metalness: 0.05,
  });
  const baseRock = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.7, 1.35, 32), rockMat);
  baseRock.position.y = -0.22;
  baseRock.receiveShadow = true;
  baseRock.castShadow = true;
  group.add(baseRock);

  // Shoreline foam ring
  const foam = new THREE.Mesh(
    new THREE.PlaneGeometry(10.8, 10.8),
    new THREE.MeshBasicMaterial({
      map: foamTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    }),
  );
  foam.rotation.x = -Math.PI / 2;
  foam.position.y = 0.03;
  group.add(foam);

  // Teak/mahogany outer frame
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x4b3222,
    roughness: 0.65,
    metalness: 0.08,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4a24a,
    roughness: 0.28,
    metalness: 0.85,
  });

  // Tray deck slab
  const deck = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.34, 4.6), woodMat);
  deck.position.y = 0.52;
  deck.castShadow = true;
  deck.receiveShadow = true;
  group.add(deck);

  // Felt rolling mat
  const feltMat = new THREE.MeshStandardMaterial({
    map: createDiceTrayMatTexture(anisotropy),
    roughness: 0.92,
    metalness: 0.02,
  });
  const matMesh = new THREE.Mesh(new THREE.PlaneGeometry(4.9, 3.9), feltMat);
  matMesh.rotation.x = -Math.PI / 2;
  matMesh.position.y = 0.705;
  matMesh.receiveShadow = true;
  group.add(matMesh);

  // 4 raised tray walls + brass corner caps
  const wallH = 0.72;
  const wallT = 0.34;
  const walls: [number, number, number, number][] = [
    [0, -2.14, 5.6, wallT],
    [0, 2.14, 5.6, wallT],
    [-2.64, 0, wallT, 4.6],
    [2.64, 0, wallT, 4.6],
  ];
  walls.forEach(([wx, wz, sx, sz]) => {
    const w = new THREE.Mesh(new THREE.BoxGeometry(sx, wallH, sz), woodMat);
    w.position.set(wx, 0.98, wz);
    w.castShadow = true;
    w.receiveShadow = true;
    group.add(w);
  });

  // Brass corner brackets
  [
    [-2.65, -2.15],
    [2.65, -2.15],
    [-2.65, 2.15],
    [2.65, 2.15],
  ].forEach(([cx, cz]) => {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.8, 0.46), brassMat);
    cap.position.set(cx, 1.0, cz);
    cap.castShadow = true;
    group.add(cap);
  });

  return group;
}

export function buildMissileLauncherIsland(
  anisotropy: number,
  foamTex: THREE.CanvasTexture,
): LauncherRefs {
  const islandGroup = new THREE.Group();

  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x5d6466,
    roughness: 0.9,
    metalness: 0.04,
  });
  const sandMat = new THREE.MeshStandardMaterial({
    color: 0xd6c39c,
    roughness: 0.9,
    metalness: 0.0,
  });
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0x456e3e,
    roughness: 0.86,
    metalness: 0.0,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x4e5d6b,
    roughness: 0.44,
    metalness: 0.56,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x242f38,
    roughness: 0.34,
    metalness: 0.72,
  });
  const orangeMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    roughness: 0.4,
    metalness: 0.25,
  });

  // Foam shoreline
  const foam = new THREE.Mesh(
    new THREE.PlaneGeometry(11.4, 11.4),
    new THREE.MeshBasicMaterial({
      map: foamTex,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    }),
  );
  foam.rotation.x = -Math.PI / 2;
  foam.position.y = 0.03;
  islandGroup.add(foam);

  // Smooth island terrain tiers
  const shoal = new THREE.Mesh(new THREE.CylinderGeometry(4.3, 5.2, 0.45, 36), sandMat);
  shoal.position.y = -0.05;
  shoal.receiveShadow = true;
  islandGroup.add(shoal);

  const cliff = new THREE.Mesh(new THREE.CylinderGeometry(3.45, 4.1, 1.35, 32), rockMat);
  cliff.position.y = 0.72;
  cliff.castShadow = true;
  cliff.receiveShadow = true;
  islandGroup.add(cliff);

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.45, 0.38, 32), grassMat);
  cap.position.y = 1.48;
  cap.receiveShadow = true;
  islandGroup.add(cap);

  // Hazard bunker pad
  const padTex = createHazardPadTexture(anisotropy);
  const pad = new THREE.Mesh(
    new THREE.CylinderGeometry(2.35, 2.55, 0.3, 36),
    new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.78, metalness: 0.14 }),
  );
  pad.position.y = 1.74;
  pad.receiveShadow = true;
  pad.castShadow = true;
  islandGroup.add(pad);

  // Static rotating radar tower on side of island
  const radarTower = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.24, 1.65, 18), steelMat);
  radarTower.position.set(1.9, 2.42, -1.3);
  radarTower.castShadow = true;
  islandGroup.add(radarTower);

  const radar = new THREE.Group();
  radar.position.set(1.9, 3.3, -1.3);
  const dish = new THREE.Mesh(new RoundedBoxGeometry(0.14, 0.34, 0.95, 2, 0.03), steelMat);
  dish.castShadow = true;
  radar.add(dish);
  const trim = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.97), orangeMat);
  radar.add(trim);
  islandGroup.add(radar);

  // Beacon light post
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 0.65,
    roughness: 0.22,
  });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.18, 22, 18), beaconMat);
  beacon.position.set(-1.95, 2.25, 1.15);
  islandGroup.add(beacon);
  const bPost = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.6, 16), darkMat);
  bPost.position.set(-1.95, 1.9, 1.15);
  islandGroup.add(bPost);

  // Decorative rock outcrops + small pine trees
  const treeMat = new THREE.MeshStandardMaterial({
    color: 0x2f5934,
    roughness: 0.84,
  });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.92 });
  [
    [2.1, 1.65, 1.45, 0.9],
    [1.6, 1.65, 2.1, 0.72],
    [-1.4, 1.65, -2.05, 0.85],
    [0.5, 1.65, -2.4, 0.78],
  ].forEach(([tx, ty, tz, s]) => {
    const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.07 * s, 0.11 * s, 0.55 * s, 6), trunkMat);
    tr.position.set(tx, ty + 0.22 * s, tz);
    tr.castShadow = true;
    islandGroup.add(tr);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.46 * s, 1.15 * s, 7), treeMat);
    cone.position.set(tx, ty + 0.88 * s, tz);
    cone.castShadow = true;
    islandGroup.add(cone);
  });

  // Turret Yaw Assembly
  const turretYaw = new THREE.Group();
  turretYaw.position.y = 1.92;
  islandGroup.add(turretYaw);

  const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.38, 0.48, 8), darkMat);
  baseRing.position.y = 0.24;
  baseRing.castShadow = true;
  baseRing.receiveShadow = true;
  turretYaw.add(baseRing);

  const turretCab = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.74, 1.55), steelMat);
  turretCab.position.y = 0.76;
  turretCab.castShadow = true;
  turretYaw.add(turretCab);

  // Side armored cheek plates
  [-0.82, 0.82].forEach((cz) => {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.52, 0.18), orangeMat);
    cheek.position.set(0.15, 0.8, cz);
    turretYaw.add(cheek);
  });

  // Launcher Pitch Cradle (+X forward)
  const launcherPitch = new THREE.Group();
  launcherPitch.position.set(0.15, 1.28, 0);
  launcherPitch.rotation.z = 0.45; // Default ready elevation
  turretYaw.add(launcherPitch);

  const pod = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.92, 1.18), darkMat);
  pod.castShadow = true;
  pod.receiveShadow = true;
  launcherPitch.add(pod);

  const podBand = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.98, 1.24), orangeMat);
  podBand.position.set(0.55, 0, 0);
  launcherPitch.add(podBand);

  // 4 missile warhead noses peeking out the front (+X)
  const noseMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.32, metalness: 0.22 });
  [
    [0.2, 0.28],
    [-0.2, 0.28],
    [0.2, -0.28],
    [-0.2, -0.28],
  ].forEach(([ny, nz]) => {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 10), steelMat);
    tube.rotation.z = -Math.PI / 2;
    tube.position.set(1.06, ny, nz);
    launcherPitch.add(tube);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.28, 10), noseMat);
    nose.rotation.z = -Math.PI / 2;
    nose.position.set(1.18, ny, nz);
    launcherPitch.add(nose);
  });

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(1.45, 0.1, 0);
  launcherPitch.add(muzzlePoint);

  return { islandGroup, turretYaw, launcherPitch, muzzlePoint, radar, beaconMat };
}

export function buildMissileProjectile(): { group: THREE.Group; exhaustGlow: THREE.Mesh } {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xeef2f6,
    roughness: 0.34,
    metalness: 0.4,
  });
  const noseMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.28,
    metalness: 0.25,
  });
  const finMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.45,
    metalness: 0.65,
  });

  // Oriented along +Z so lookAt(nextPoint) aligns naturally
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.13, 1.05, 20), bodyMat);
  body.rotation.x = Math.PI / 2;
  body.castShadow = true;
  group.add(body);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.42, 20), noseMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.z = 0.72;
  group.add(nose);

  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.128, 0.128, 0.14, 20), noseMat);
  stripe.rotation.x = Math.PI / 2;
  stripe.position.z = 0.24;
  group.add(stripe);

  // 4 cruciform stabilizing fins
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.28, 0.28), finMat);
    const angle = (i * Math.PI) / 2;
    fin.position.set(Math.cos(angle) * 0.17, Math.sin(angle) * 0.17, -0.36);
    fin.rotation.z = angle + Math.PI / 2;
    group.add(fin);
  }

  const exhaustGlow = new THREE.Mesh(
    new THREE.ConeGeometry(0.18, 0.78, 18),
    new THREE.MeshBasicMaterial({
      color: 0xffa62b,
      transparent: true,
      opacity: 0.92,
    }),
  );
  exhaustGlow.rotation.x = -Math.PI / 2;
  exhaustGlow.position.z = -0.85;
  group.add(exhaustGlow);

  return { group, exhaustGlow };
}

export function buildGridIslet(seed: number, foamTex: THREE.CanvasTexture): THREE.Group {
  const g = new THREE.Group();
  const sandMat = new THREE.MeshStandardMaterial({
    color: 0xdccaa2,
    roughness: 0.9,
  });
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x626b6e,
    roughness: 0.9,
  });
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0x4b7b43,
    roughness: 0.86,
  });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6a4b36, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x3b7a38, roughness: 0.78 });

  // Turquoise shallow lagoon ring
  const lagoon = new THREE.Mesh(
    new THREE.CircleGeometry(1.12, 36),
    new THREE.MeshBasicMaterial({
      color: 0x26b2ba,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  lagoon.rotation.x = -Math.PI / 2;
  lagoon.position.y = 0.03;
  g.add(lagoon);

  // White surf foam ring
  const foam = new THREE.Mesh(
    new THREE.PlaneGeometry(2.15, 2.15),
    new THREE.MeshBasicMaterial({
      map: foamTex,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    }),
  );
  foam.rotation.x = -Math.PI / 2;
  foam.position.y = 0.05;
  g.add(foam);

  // Smooth rounded sandbar fitting cleanly inside 1 grid cell
  const sand = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.92, 0.34, 28), sandMat);
  sand.position.y = 0.04;
  sand.rotation.y = seed * 1.1;
  sand.receiveShadow = true;
  sand.castShadow = true;
  g.add(sand);

  const rock = new THREE.Mesh(new THREE.SphereGeometry(0.42, 22, 16), rockMat);
  rock.scale.set(1.12, 0.74, 0.94);
  rock.position.set(0.16, 0.28, -0.14);
  rock.rotation.set(0.2, seed, 0.3);
  rock.castShadow = true;
  rock.receiveShadow = true;
  g.add(rock);

  const tuft = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.52, 0.16, 24), grassMat);
  tuft.position.set(-0.14, 0.25, 0.08);
  tuft.receiveShadow = true;
  g.add(tuft);

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.065, 0.88, 14), trunkMat);
  trunk.position.set(-0.16, 0.66, 0.06);
  trunk.rotation.z = seed % 2 === 0 ? 0.18 : -0.18;
  trunk.castShadow = true;
  g.add(trunk);

  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + seed;
    const frond = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.52, 12), leafMat);
    frond.position.set(
      -0.16 + Math.cos(a) * 0.18 + (seed % 2 === 0 ? -0.08 : 0.08),
      1.04,
      0.06 + Math.sin(a) * 0.18,
    );
    frond.rotation.order = 'YXZ';
    frond.rotation.y = -a + Math.PI / 2;
    frond.rotation.x = 1.15;
    frond.castShadow = true;
    g.add(frond);
  }

  return g;
}

export function buildScenicIsland(
  radius: number,
  height: number,
  seed: number,
  foamTex: THREE.CanvasTexture,
  withLighthouse = false,
): { group: THREE.Group; lightBeam?: THREE.Group } {
  const group = new THREE.Group();

  const sandMat = new THREE.MeshStandardMaterial({
    color: 0xd8c69f,
    roughness: 0.9,
  });
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x5d676a,
    roughness: 0.9,
  });
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0x416e3d,
    roughness: 0.86,
  });
  const treeMat = new THREE.MeshStandardMaterial({
    color: 0x2f5f35,
    roughness: 0.84,
  });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5e4230, roughness: 0.9 });

  const foam = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2.85, radius * 2.85),
    new THREE.MeshBasicMaterial({
      map: foamTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
  );
  foam.rotation.x = -Math.PI / 2;
  foam.position.y = 0.025;
  group.add(foam);

  const beach = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.86, radius * 1.12, 0.42, 32), sandMat);
  beach.position.y = 0.02;
  beach.rotation.y = seed;
  beach.receiveShadow = true;
  group.add(beach);

  const hill = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.54, radius * 0.82, height, 30),
    rockMat,
  );
  hill.position.y = height * 0.5 + 0.1;
  hill.rotation.y = seed * 0.7;
  hill.castShadow = true;
  hill.receiveShadow = true;
  group.add(hill);

  const meadow = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.5, radius * 0.58, 0.25, 30),
    grassMat,
  );
  meadow.position.y = height + 0.12;
  meadow.receiveShadow = true;
  group.add(meadow);

  // Smooth cluster of coastal pines via InstancedMesh
  const treeCount = Math.max(4, Math.floor(radius * 2.4));
  const coneGeo = new THREE.ConeGeometry(0.45, 1.25, 16);
  const instCones = new THREE.InstancedMesh(coneGeo, treeMat, treeCount);
  instCones.castShadow = true;
  const dummy = new THREE.Object3D();
  const c = new THREE.Color();

  for (let i = 0; i < treeCount; i++) {
    const a = (i / treeCount) * Math.PI * 2 + seed * 1.3;
    const r = radius * (withLighthouse ? 0.34 : 0.12 + ((i * 37) % 100) / 300);
    const s = 0.7 + ((i * 23) % 100) / 220;
    const tx = Math.cos(a) * r;
    const tz = Math.sin(a) * r;
    dummy.position.set(tx, height + 0.25 + 0.52 * s, tz);
    dummy.scale.setScalar(s);
    dummy.rotation.y = a;
    dummy.updateMatrix();
    instCones.setMatrixAt(i, dummy.matrix);

    c.setHSL(0.32 + ((i * 17) % 20) * 0.002, 0.36, 0.24 + ((i * 13) % 15) * 0.008);
    instCones.setColorAt(i, c);

    const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.06 * s, 0.09 * s, 0.45 * s, 12), trunkMat);
    tr.position.set(tx, height + 0.22 * s + 0.15, tz);
    group.add(tr);
  }
  instCones.instanceMatrix.needsUpdate = true;
  if (instCones.instanceColor) instCones.instanceColor.needsUpdate = true;
  instCones.computeBoundingSphere();
  group.add(instCones);

  let lightBeam: THREE.Group | undefined;
  if (withLighthouse) {
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.6 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.5 });
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.44, 1.9, 28), whiteMat);
    tower.position.y = height + 1.15;
    tower.castShadow = true;
    group.add(tower);

    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.42, 28), redMat);
    stripe.position.y = height + 1.3;
    group.add(stripe);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.42, 28), redMat);
    cap.position.y = height + 2.42;
    group.add(cap);

    const lantern = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.26, 22),
      new THREE.MeshBasicMaterial({ color: 0xfde68a }),
    );
    lantern.position.y = height + 2.16;
    group.add(lantern);

    lightBeam = new THREE.Group();
    lightBeam.position.y = height + 2.16;
    const beamCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.75, 4.2, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffe9a8,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    beamCone.rotation.z = -Math.PI / 2;
    beamCone.position.x = 2.15;
    lightBeam.add(beamCone);
    group.add(lightBeam);
  }

  return { group, lightBeam };
}
