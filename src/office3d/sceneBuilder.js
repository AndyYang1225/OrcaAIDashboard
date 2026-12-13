import * as THREE from 'three';
import { DEPARTMENT_THEMES, LOUNGE_SEATS, ROOM, SHARED_STATION, WORK_STATIONS } from './constants.js';
import {
  createDepartmentRugTexture,
  createOpsMonitorScreen,
  createPantryTileTexture,
  createResearchMapDisplay,
  createSkillTreeScreen,
  createTerminalDisplay,
  createWallStatsDisplay,
  createWoodFloorTexture,
} from './textures.js';

function matte(color, roughness = 0.84, metalness = 0.05) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function addBox(parent, w, h, d, material, x, y, z, { cast = true, receive = true } = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  parent.add(mesh);
  return mesh;
}

function buildDesk(parent, { x, z, width }, accentColor, screenTexture, dual) {
  const g = new THREE.Group();
  g.position.set(x, 0, z - 0.76);
  const topMat = matte('#efe5d6', 0.78);
  const legMat = matte('#44505c', 0.65, 0.25);
  const frameMat = matte('#252f3a', 0.6, 0.2);

  // Tabletop
  addBox(g, width, 0.09, 0.96, topMat, 0, 0.76, 0);
  // Modesty panel & legs
  addBox(g, 0.07, 0.74, 0.84, legMat, -width / 2 + 0.12, 0.37, 0);
  addBox(g, 0.07, 0.74, 0.84, legMat, width / 2 - 0.12, 0.37, 0);
  addBox(g, width - 0.28, 0.36, 0.05, matte('#d8cbb8', 0.85), 0, 0.54, -0.34);

  // Monitor(s) facing +Z (toward seated character)
  const monScreenMat = new THREE.MeshStandardMaterial({
    map: screenTexture,
    emissive: new THREE.Color('#ffffff'),
    emissiveMap: screenTexture,
    emissiveIntensity: 0.48,
    roughness: 0.35,
    metalness: 0.05,
  });

  if (dual) {
    for (const dx of [-0.46, 0.46]) {
      const mg = new THREE.Group();
      mg.position.set(dx, 1.12, -0.22);
      mg.rotation.y = dx < 0 ? 0.14 : -0.14;
      addBox(mg, 0.84, 0.50, 0.05, frameMat, 0, 0, 0);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.44), monScreenMat);
      scr.position.set(0, 0, 0.028);
      mg.add(scr);
      addBox(mg, 0.07, 0.22, 0.06, legMat, 0, -0.30, -0.02);
      addBox(mg, 0.30, 0.03, 0.20, legMat, 0, -0.31, 0.02);
      g.add(mg);
    }
  } else {
    addBox(g, 0.96, 0.52, 0.05, frameMat, 0, 1.12, -0.24);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.45), monScreenMat);
    scr.position.set(0, 1.12, -0.212);
    g.add(scr);
    addBox(g, 0.08, 0.24, 0.06, legMat, 0, 0.90, -0.26);
    addBox(g, 0.32, 0.03, 0.22, legMat, 0, 0.82, -0.22);
  }

  // Keyboard + mouse + subtle accent desk mat
  addBox(g, 0.92, 0.014, 0.38, matte(accentColor, 0.9), 0, 0.812, 0.14, { cast: false });
  addBox(g, 0.46, 0.024, 0.15, matte('#e6e2da', 0.78), -0.06, 0.828, 0.16);
  addBox(g, 0.09, 0.024, 0.13, matte('#ded9d0', 0.78), 0.30, 0.828, 0.16);

  // Ergonomic office chair behind desk (+Z)
  const chairMat = matte('#3c4b57', 0.86);
  const chairAccent = matte(accentColor, 0.85);
  addBox(g, 0.56, 0.09, 0.54, chairMat, 0, 0.45, 0.76);
  addBox(g, 0.54, 0.56, 0.09, chairAccent, 0, 0.74, 1.00);
  addBox(g, 0.08, 0.42, 0.08, legMat, 0, 0.22, 0.76);
  addBox(g, 0.46, 0.05, 0.46, legMat, 0, 0.04, 0.76);

  parent.add(g);
  return g;
}

function buildPottedPlant(parent, x, z, { scale = 1, potColor = '#c97b5d', tall = false } = {}) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.scale.setScalar(scale);

  const potMat = matte(potColor, 0.85);
  const soilMat = matte('#4d3c30', 0.95);
  const stemMat = matte('#4f6b47', 0.88);
  const leafDark = matte('#3f7a53', 0.82);
  const leafMid = matte('#539464', 0.82);
  const leafLight = matte('#70ad78', 0.82);

  // Tapered ceramic/terracotta planter
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.24, 0.52, 8), potMat);
  pot.position.y = 0.26;
  pot.castShadow = true;
  pot.receiveShadow = true;
  g.add(pot);

  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.34, 0.08, 8), potMat);
  rim.position.y = 0.52;
  rim.castShadow = true;
  g.add(rim);

  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.04, 8), soilMat);
  soil.position.y = 0.51;
  g.add(soil);

  // Layered matte voxel/botanical foliage clusters
  const h = tall ? 1.35 : 0.78;
  addBox(g, 0.08, h, 0.08, stemMat, 0, 0.52 + h * 0.45, 0);

  const clusters = tall
    ? [
      [0, 1.85, 0, 0.48, 0.38, 0.48, leafLight],
      [-0.30, 1.52, 0.16, 0.42, 0.32, 0.42, leafMid],
      [0.32, 1.48, -0.14, 0.44, 0.32, 0.40, leafDark],
      [0.14, 1.24, 0.28, 0.38, 0.28, 0.38, leafMid],
      [-0.22, 1.18, -0.24, 0.36, 0.28, 0.36, leafDark],
    ]
    : [
      [0, 1.24, 0, 0.46, 0.34, 0.46, leafLight],
      [-0.28, 0.98, 0.18, 0.38, 0.28, 0.38, leafMid],
      [0.26, 1.00, -0.16, 0.38, 0.28, 0.38, leafDark],
      [0.06, 0.88, 0.26, 0.34, 0.24, 0.34, leafMid],
    ];

  for (const [lx, ly, lz, w, hh, d, mat] of clusters) {
    const leaf = addBox(g, w, hh, d, mat, lx, ly, lz);
    leaf.rotation.y = (lx + lz) * 1.3;
  }

  parent.add(g);
  return g;
}

function buildSofa(parent, x, z, rotY, width, cushionColor) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rotY;

  const baseMat = matte('#7a6552', 0.84);
  const fabric = matte(cushionColor, 0.92);
  const fabricDark = matte('#d4c9b8', 0.92);
  const pillowA = matte('#539d92', 0.90);
  const pillowB = matte('#e08a6b', 0.90);

  // Wooden base & legs
  addBox(g, width, 0.12, 0.96, baseMat, 0, 0.16, 0);
  for (const lx of [-width / 2 + 0.14, width / 2 - 0.14]) {
    for (const lz of [-0.36, 0.36]) {
      addBox(g, 0.08, 0.14, 0.08, baseMat, lx, 0.07, lz);
    }
  }
  // Seat cushion & backrest & armrests
  addBox(g, width - 0.24, 0.22, 0.82, fabric, 0, 0.33, 0.04);
  addBox(g, width - 0.12, 0.56, 0.22, fabricDark, 0, 0.66, -0.36);
  addBox(g, 0.18, 0.44, 0.94, fabricDark, -width / 2 + 0.09, 0.46, 0);
  addBox(g, 0.18, 0.44, 0.94, fabricDark, width / 2 - 0.09, 0.46, 0);

  // Accent throw pillows
  if (width >= 2.2) {
    const p1 = addBox(g, 0.34, 0.30, 0.12, pillowA, -width / 2 + 0.42, 0.60, -0.18);
    p1.rotation.z = 0.12;
    const p2 = addBox(g, 0.34, 0.30, 0.12, pillowB, width / 2 - 0.42, 0.60, -0.18);
    p2.rotation.z = -0.12;
  }

  parent.add(g);
  return g;
}

export function buildOfficeScene(scene, anisotropy = 8) {
  const root = new THREE.Group();
  scene.add(root);

  // 1. Architectural Floor Base & Slabs
  const woodTex = createWoodFloorTexture(anisotropy);
  const floorMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    roughness: 0.84,
    metalness: 0.02,
  });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(ROOM.width, 0.32, ROOM.depth), floorMat);
  floor.position.set(0, -0.16, 0);
  floor.receiveShadow = true;
  root.add(floor);

  // Outer architectural plinth rim
  addBox(root, ROOM.width + 0.4, 0.30, ROOM.depth + 0.4, matte('#35404b', 0.85), 0, -0.18, 0, { cast: false, receive: true });

  // 2. Cutaway Back Wall (z = -8) & Left Wall (x = -12)
  const wallMat = matte('#f0eadf', 0.90);
  const wallTrimMat = matte('#d9cfbe', 0.86);
  const slatMat = matte('#bfa688', 0.82);

  addBox(root, ROOM.width, ROOM.wallHeight, 0.32, wallMat, 0, ROOM.wallHeight / 2, -ROOM.depth / 2 - 0.16, { cast: false, receive: true });
  addBox(root, 0.32, ROOM.wallHeight, ROOM.depth, wallMat, -ROOM.width / 2 - 0.16, ROOM.wallHeight / 2, 0, { cast: false, receive: true });
  // Baseboards
  addBox(root, ROOM.width, 0.18, 0.06, wallTrimMat, 0, 0.09, -ROOM.depth / 2 + 0.03, { cast: false });
  addBox(root, 0.06, 0.18, ROOM.depth, wallTrimMat, -ROOM.width / 2 + 0.03, 0.09, 0, { cast: false });

  // Decorative architectural timber slats on left pantry wall
  for (let i = 0; i < 9; i += 1) {
    addBox(root, 0.06, 3.4, 0.12, slatMat, -11.96, 2.2, 2.2 + i * 0.42, { cast: false });
  }

  // 3. Department Rugs with CRISP UNOBSTRUCTED FLOOR TEXT
  // Note: Rugs sit at y = 0.016 (no z-fighting with floor at y = 0).
  // Foreground text sits cleanly along the +Z corridor edge where no furniture blocks it!
  const rugSpecs = [
    {
      x: -7.9, z: -4.2, w: 7.4, d: 6.4,
      tex: createDepartmentRugTexture({
        base: DEPARTMENT_THEMES.ops.rugBase,
        border: DEPARTMENT_THEMES.ops.rugBorder,
        textColor: DEPARTMENT_THEMES.ops.rugText,
        label: 'AI工具視覺化',
        sublabel: '營運主管 · 玻璃角間',
      }, anisotropy),
    },
    {
      x: 0.6, z: -4.2, w: 8.2, d: 6.4,
      tex: createDepartmentRugTexture({
        base: DEPARTMENT_THEMES.vision.rugBase,
        border: DEPARTMENT_THEMES.vision.rugBorder,
        textColor: DEPARTMENT_THEMES.vision.rugText,
        label: '遊戲訓練',
        sublabel: '視覺研發 · 研究終端',
      }, anisotropy),
    },
    {
      x: 8.3, z: -4.2, w: 6.2, d: 6.4,
      tex: createDepartmentRugTexture({
        base: DEPARTMENT_THEMES.game.rugBase,
        border: DEPARTMENT_THEMES.game.rugBorder,
        textColor: DEPARTMENT_THEMES.game.rugText,
        label: 'PoeSurvivor',
        sublabel: '遊戲開發 · 星盤設計',
      }, anisotropy),
    },
    {
      x: 3.4, z: 4.2, w: 11.4, d: 5.4,
      tex: createDepartmentRugTexture({
        base: '#c9bfae',
        border: '#9d8f7b',
        textColor: '#2c3835',
        label: '休息室 · 閒置待命區',
        sublabel: 'Idle 正常靜坐休息',
      }, anisotropy),
    },
  ];

  for (const r of rugSpecs) {
    const mat = new THREE.MeshStandardMaterial({
      map: r.tex,
      roughness: 0.94,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(r.w, r.d), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(r.x, 0.018, r.z);
    mesh.receiveShadow = true;
    root.add(mesh);
  }

  // Pantry ceramic tile zone (Front-Left)
  const pantryTileMat = new THREE.MeshStandardMaterial({
    map: createPantryTileTexture(anisotropy),
    roughness: 0.72,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const pantryFloor = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 5.4), pantryTileMat);
  pantryFloor.rotation.x = -Math.PI / 2;
  pantryFloor.position.set(-7.6, 0.016, 4.2);
  pantryFloor.receiveShadow = true;
  root.add(pantryFloor);

  // 4. ZONE 1: 主管玻璃角間 (Glass Corner Office for AI工具視覺化)
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#c9ece8',
    transparent: true,
    opacity: 0.24,
    roughness: 0.14,
    metalness: 0.05,
    depthWrite: false,
  });
  const mullionMat = matte('#2f3d47', 0.55, 0.32);

  // Right glass partition of corner office (x = -4.1, z from -8 to -1.1)
  const glassWallRight = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.05, 6.7), glassMat);
  glassWallRight.position.set(-4.1, 1.56, -4.55);
  root.add(glassWallRight);
  addBox(root, 0.12, 0.12, 6.9, mullionMat, -4.1, 3.12, -4.55, { cast: false });
  addBox(root, 0.12, 0.10, 6.9, mullionMat, -4.1, 0.05, -4.55, { cast: false });
  for (const mz of [-7.9, -5.6, -3.3, -1.15]) {
    addBox(root, 0.11, 3.12, 0.11, mullionMat, -4.1, 1.56, mz);
  }

  // Front glass partition of corner office (z = -1.15, x from -11.9 to -5.5, leaving open doorway x=-5.5..-4.1)
  // Frameless wide glass pane with posts only at outer edges so the "AI工具視覺化" floor rug text stays 100% unobstructed.
  const glassWallFront = new THREE.Mesh(new THREE.BoxGeometry(6.3, 3.05, 0.08), glassMat);
  glassWallFront.position.set(-8.75, 1.56, -1.15);
  root.add(glassWallFront);
  addBox(root, 7.8, 0.12, 0.12, mullionMat, -8.0, 3.12, -1.15, { cast: false });
  addBox(root, 6.4, 0.10, 0.12, mullionMat, -8.75, 0.05, -1.15, { cast: false });
  for (const mx of [-11.85, -5.6]) {
    addBox(root, 0.11, 3.12, 0.11, mullionMat, mx, 1.56, -1.15);
  }

  // Corner office subtle teal header sign
  addBox(root, 2.8, 0.24, 0.08, matte('#2a9d8f', 0.72), -8.2, 3.30, -1.15);

  const opsScreenTex = createOpsMonitorScreen(anisotropy);
  const skillScreenTex = createSkillTreeScreen(anisotropy);
  const researchDisplay = createResearchMapDisplay(anisotropy);
  const terminalDisplay = createTerminalDisplay(anisotropy);
  const wallStatsDisplay = createWallStatsDisplay(anisotropy);

  const deskDisplays = {
    ops: { lead: opsScreenTex, staff: opsScreenTex, color: '#468a84' },
    vision: { lead: researchDisplay.texture, staff: terminalDisplay.texture, color: '#d4825c' },
    game: { lead: skillScreenTex, staff: skillScreenTex, color: '#59a68b' },
  };
  for (const [department, { desks }] of Object.entries(WORK_STATIONS)) {
    const display = deskDisplays[department];
    for (const [actorId, seat] of Object.entries(desks)) {
      const isLead = actorId === department;
      const color = isLead ? DEPARTMENT_THEMES[department].primary : display.color;
      buildDesk(root, seat, color, isLead ? display.lead : display.staff, isLead);
    }
  }

  // Shared hot-desk bench for working employees with no known department (front-right).
  // Labelled rug + one desk per employee; chairs face +X, so desks sit on the +X side.
  {
    const { rug, desks, rotY, label, sublabel } = SHARED_STATION;
    const sharedRug = new THREE.Mesh(
      new THREE.PlaneGeometry(rug.d, rug.w),
      new THREE.MeshStandardMaterial({
        map: createDepartmentRugTexture({
          base: '#3f4b57', border: '#9fb1c1', textColor: '#eef3f7', label, sublabel,
        }, anisotropy),
        roughness: 0.94,
        metalness: 0,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );
    sharedRug.name = 'shared-workstation-rug';
    sharedRug.rotation.set(-Math.PI / 2, 0, -Math.PI / 2);
    sharedRug.position.set(rug.x, 0.018, rug.z);
    sharedRug.receiveShadow = true;
    root.add(sharedRug);

    for (const seat of Object.values(desks)) {
      const bench = new THREE.Group();
      bench.name = 'shared-workstation-desk';
      bench.position.set(seat.x, 0, seat.z);
      bench.rotation.y = rotY - Math.PI;
      buildDesk(bench, { x: 0, z: 0, width: seat.width }, '#7d8fa0', terminalDisplay.texture, false);
      root.add(bench);
    }
  }

  // Executive credenza on left wall inside corner office
  addBox(root, 0.72, 0.76, 2.6, matte('#6e5b49', 0.84), -11.4, 0.38, -4.6);

  // 5. ZONE 2: 遊戲訓練 視覺研發區 (Animated US Map + Charts + Research Terminal + Desks)
  // Large Research Animated US Map & Chart Screen mounted on back wall
  const resFrame = addBox(root, 4.9, 2.55, 0.14, matte('#1e2a34', 0.65, 0.2), 0.6, 3.05, -7.88);
  const resScreenMat = new THREE.MeshStandardMaterial({
    map: researchDisplay.texture,
    emissive: new THREE.Color('#ffffff'),
    emissiveMap: researchDisplay.texture,
    emissiveIntensity: 0.42,
    roughness: 0.38,
    metalness: 0.04,
  });
  const resScreen = new THREE.Mesh(new THREE.PlaneGeometry(4.64, 2.32), resScreenMat);
  resScreen.position.set(0.6, 3.05, -7.79);
  root.add(resScreen);

  // Standing Research Terminal Console beside the screen
  const termG = new THREE.Group();
  termG.position.set(3.85, 0, -7.30);
  addBox(termG, 1.15, 0.92, 0.72, matte('#2d3a46', 0.74, 0.2), 0, 0.46, 0);
  addBox(termG, 1.12, 0.84, 0.14, matte('#1c2630', 0.65, 0.2), 0, 1.32, -0.18);
  const termScrMat = new THREE.MeshStandardMaterial({
    map: terminalDisplay.texture,
    emissive: new THREE.Color('#ffffff'),
    emissiveMap: terminalDisplay.texture,
    emissiveIntensity: 0.46,
    roughness: 0.35,
  });
  const termScr = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 0.72), termScrMat);
  termScr.position.set(0, 1.32, -0.10);
  termG.add(termScr);
  // Slanted terminal keyboard deck
  const deck = addBox(termG, 0.96, 0.05, 0.34, matte('#405160', 0.72), 0, 0.96, 0.12);
  deck.rotation.x = 0.22;
  root.add(termG);

  // 6. ZONE 3: PoeSurvivor 遊戲開發區 (Game Dev Studio + Skill-Tree Monitor + Desks)

  // Game Design Whiteboard on back wall (x = 7.4)
  addBox(root, 3.1, 1.68, 0.09, matte('#cad3d8', 0.6, 0.2), 7.4, 2.85, -7.90);
  const wbScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(2.92, 1.50),
    new THREE.MeshStandardMaterial({ map: skillScreenTex, roughness: 0.55 }),
  );
  wbScreen.position.set(7.4, 2.85, -7.84);
  root.add(wbScreen);

  // 7. WALL LIVE STATS DISPLAY (Above Glass Corner Office back wall, crystal clear from overview!)
  addBox(root, 5.4, 2.28, 0.14, matte('#1c2630', 0.62, 0.22), -8.0, 3.35, -7.88);
  const wallScreenMat = new THREE.MeshStandardMaterial({
    map: wallStatsDisplay.texture,
    emissive: new THREE.Color('#ffffff'),
    emissiveMap: wallStatsDisplay.texture,
    emissiveIntensity: 0.44,
    roughness: 0.36,
    metalness: 0.04,
  });
  const wallScreen = new THREE.Mesh(new THREE.PlaneGeometry(5.16, 2.08), wallScreenMat);
  wallScreen.position.set(-8.0, 3.35, -7.79);
  root.add(wallScreen);

  // 8. SERVER RACK with STEADY SOFT SERVER LEDs (Back-right corner, no harsh strobe/flicker!)
  const serverG = new THREE.Group();
  serverG.position.set(11.27, 0, -7.39);
  addBox(serverG, 1.32, 2.85, 1.15, matte('#232c35', 0.72, 0.28), 0, 1.425, 0);
  // Tinted front glass frame
  const rackGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(1.12, 2.52),
    new THREE.MeshPhysicalMaterial({ color: '#1b2b36', transparent: true, opacity: 0.34, roughness: 0.2 }),
  );
  rackGlass.position.set(0, 1.44, 0.585);
  serverG.add(rackGlass);

  const serverLeds = [];
  for (let u = 0; u < 6; u += 1) {
    const uy = 0.42 + u * 0.38;
    addBox(serverG, 1.08, 0.26, 0.06, matte('#171f26', 0.75, 0.22), 0, uy, 0.54);
    for (let ledIdx = 0; ledIdx < 3; ledIdx += 1) {
      const ledMat = new THREE.MeshStandardMaterial({
        color: ledIdx === 0 ? '#4fd1a5' : '#63c5da',
        emissive: new THREE.Color(ledIdx === 0 ? '#4fd1a5' : '#63c5da'),
        emissiveIntensity: 0.95,
        roughness: 0.3,
      });
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.04), ledMat);
      led.position.set(-0.36 + ledIdx * 0.14, uy, 0.58);
      serverG.add(led);
      serverLeds.push({ mesh: led, mat: ledMat, phase: u * 0.7 + ledIdx * 1.2, isPrimary: ledIdx === 0 });
    }
  }
  root.add(serverG);

  // 9. ZONE 4: 茶水間 (Pantry — Front-Left)
  const pantryG = new THREE.Group();
  const counterWood = matte('#d7be9d', 0.80);
  const counterTop = matte('#f4efe6', 0.68);
  const cabinetBody = matte('#4b6260', 0.84);

  // Main pantry counter along left wall
  addBox(pantryG, 0.92, 0.92, 3.6, cabinetBody, -11.2, 0.46, 3.9);
  addBox(pantryG, 1.00, 0.07, 3.68, counterTop, -11.18, 0.955, 3.9);
  // Upper floating wooden shelf
  addBox(pantryG, 0.42, 0.06, 2.4, counterWood, -11.65, 2.15, 3.9);
  // Coffee canisters on shelf
  addBox(pantryG, 0.18, 0.26, 0.18, matte('#d98862', 0.8), -11.62, 2.31, 3.2);
  addBox(pantryG, 0.18, 0.22, 0.18, matte('#559e8d', 0.8), -11.62, 2.29, 3.55);
  addBox(pantryG, 0.18, 0.28, 0.18, matte('#e6c993', 0.8), -11.62, 2.32, 3.92);

  // Espresso / Coffee Machine
  addBox(pantryG, 0.48, 0.50, 0.44, matte('#353f49', 0.55, 0.35), -11.18, 1.24, 3.15);
  addBox(pantryG, 0.36, 0.14, 0.36, matte('#c8ced4', 0.45, 0.45), -11.14, 1.06, 3.15);
  // Coffee mugs beside machine
  for (const [mz, col] of [[3.65, '#e27d5b'], [3.92, '#47b28f'], [4.18, '#8e74d1']]) {
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.058, 0.13, 10), matte(col, 0.72));
    mug.position.set(-11.08, 1.055, mz);
    mug.castShadow = true;
    pantryG.add(mug);
  }

  // Water Dispenser with translucent cool blue jug
  addBox(pantryG, 0.52, 1.06, 0.52, matte('#edf0ee', 0.72), -11.2, 0.53, 6.15);
  const jug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.19, 0.19, 0.46, 12),
    new THREE.MeshPhysicalMaterial({ color: '#8ad4eb', transparent: true, opacity: 0.62, roughness: 0.15 }),
  );
  jug.position.set(-11.2, 1.32, 6.15);
  pantryG.add(jug);

  // Mini Fridge
  addBox(pantryG, 0.78, 1.48, 0.76, matte('#d8e2dc', 0.62, 0.12), -11.15, 0.74, 1.55);
  addBox(pantryG, 0.04, 0.38, 0.04, matte('#73828a', 0.5, 0.4), -10.74, 1.05, 1.82);

  // Café Bistro Table & Stools
  const bistroTop = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.07, 16), counterWood);
  bistroTop.position.set(-7.1, 0.76, 4.4);
  bistroTop.castShadow = true;
  bistroTop.receiveShadow = true;
  pantryG.add(bistroTop);
  const bistroLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.74, 10), matte('#3d4852', 0.6, 0.3));
  bistroLeg.position.set(-7.1, 0.37, 4.4);
  pantryG.add(bistroLeg);
  const bistroBase = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.05, 14), matte('#3d4852', 0.6, 0.3));
  bistroBase.position.set(-7.1, 0.03, 4.4);
  pantryG.add(bistroBase);

  const cafeSeat = LOUNGE_SEATS.antigravity;
  buildSofa(pantryG, cafeSeat.x, cafeSeat.z, cafeSeat.rotY, 0.96, '#e8dfd1');

  // Snack bowl on bistro table
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.11, 0.09, 10), matte('#e9c46a', 0.75));
  bowl.position.set(-7.1, 0.84, 4.4);
  pantryG.add(bowl);

  root.add(pantryG);

  // 10. ZONE 5: 休息室 (Lounge — Front-Center & Front-Right, 5 sofa/armchair seats + bistro = 6 total seats)
  // Large 3-seater sofa facing +Z (seats ops at x=0.4, vision at x=2.3, game at x=4.2)
  buildSofa(root, 2.3, 2.95, 0, 5.4, '#e9e1d4');
  // Two plush lounge armchairs facing -X (seats claude at z=3.6, codex at z=5.4)
  buildSofa(root, 7.45, 3.6, -Math.PI * 0.5, 1.32, '#e3d9c8');
  buildSofa(root, 7.45, 5.4, -Math.PI * 0.5, 1.32, '#e3d9c8');

  // Low Wooden Coffee Table in Lounge
  addBox(root, 2.8, 0.08, 1.24, matte('#c8ab89', 0.80), 2.3, 0.42, 4.75);
  for (const lx of [1.1, 3.5]) {
    for (const lz of [4.28, 5.22]) {
      addBox(root, 0.08, 0.40, 0.08, matte('#6e5844', 0.82), lx, 0.20, lz);
    }
  }
  // Tea tray & cups on coffee table
  addBox(root, 0.62, 0.03, 0.42, matte('#59493b', 0.82), 2.1, 0.475, 4.72);
  for (const cx of [1.96, 2.24]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.048, 0.09, 10), matte('#f6f1e6', 0.72));
    cup.position.set(cx, 0.535, 4.72);
    root.add(cup);
  }
  // Warm standing floor lamp beside lounge
  addBox(root, 0.40, 0.05, 0.40, matte('#464e56', 0.65, 0.25), -1.2, 0.03, 2.8);
  addBox(root, 0.06, 1.85, 0.06, matte('#464e56', 0.65, 0.25), -1.2, 0.96, 2.8);
  const lampShade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.36, 0.42, 12),
    new THREE.MeshStandardMaterial({ color: '#f9ecd4', emissive: '#ffdfa8', emissiveIntensity: 0.35, roughness: 0.85 }),
  );
  lampShade.position.set(-1.2, 1.98, 2.8);
  root.add(lampShade);

  // 11. PLANTS & DECOR ("植物裝飾")
  buildPottedPlant(root, -11.1, -7.0, { scale: 1.05, potColor: '#c77a5c', tall: true });
  buildPottedPlant(root, -3.5, -7.1, { scale: 0.95, potColor: '#d9d0c1', tall: true });
  buildPottedPlant(root, 4.7, -7.1, { scale: 0.90, potColor: '#c77a5c', tall: false });
  buildPottedPlant(root, -4.6, 1.9, { scale: 0.92, potColor: '#d5cbb8', tall: true });
  buildPottedPlant(root, 9.6, 2.2, { scale: 1.10, potColor: '#b97156', tall: true });
  buildPottedPlant(root, 9.6, 6.2, { scale: 0.82, potColor: '#d9d0c1', tall: false });
  buildPottedPlant(root, -10.8, 6.9, { scale: 0.78, potColor: '#c77a5c', tall: false });

  // Framed minimal wall art on left wall
  const artColors = ['#2a9d8f', '#e76f51', '#38b28b'];
  artColors.forEach((col, i) => {
    const az = -6.2 + i * 2.1;
    addBox(root, 0.06, 1.05, 0.82, matte('#3a444d', 0.75), -11.96, 2.85, az, { cast: false });
    addBox(root, 0.08, 0.88, 0.66, matte('#f7f2e8', 0.88), -11.94, 2.85, az, { cast: false });
    addBox(root, 0.09, 0.42, 0.34, matte(col, 0.82), -11.93, 2.88, az, { cast: false });
  });

  // Update dynamic displays & steady server LEDs
  let lastDynamicDraw = -1;
  function updateDynamic(elapsedSec, { activeLevel = 0.4, alertActive = false } = {}) {
    // Update research screens at ~12 Hz (smooth, crisp, low CPU, zero flicker)
    if (elapsedSec - lastDynamicDraw >= 0.085 || lastDynamicDraw < 0) {
      lastDynamicDraw = elapsedSec;
      researchDisplay.update(elapsedSec, activeLevel);
      terminalDisplay.update(elapsedSec);
    }

    // Server rack LEDs: calm steady breathing (no strobe); warm amber/red ONLY on alertActive
    for (const led of serverLeds) {
      if (alertActive) {
        const pulse = 0.72 + 0.28 * Math.sin(elapsedSec * 2.2 + led.phase);
        led.mat.color.set('#ef6b61');
        led.mat.emissive.set('#ef6b61');
        led.mat.emissiveIntensity = pulse * 1.1;
      } else {
        const steady = 0.82 + 0.14 * Math.sin(elapsedSec * 0.9 + led.phase);
        const col = led.isPrimary ? '#4fd1a5' : '#67c8dd';
        led.mat.color.set(col);
        led.mat.emissive.set(col);
        led.mat.emissiveIntensity = steady;
      }
    }
  }

  return {
    root,
    wallStatsDisplay,
    updateDynamic,
  };
}
