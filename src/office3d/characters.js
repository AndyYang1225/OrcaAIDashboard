import * as THREE from 'three';
import {
  DEPARTMENT_THEMES,
  EMPLOYEE_THEMES,
  LOUNGE_SEATS,
} from './constants.js';
import { isDeskStatus, planWaypoints, resolveSeat, routeIsClear, workSeatsFor } from './seating.js';
import { createOpsMonitorScreen } from './textures.js';

function matte(color, roughness = 0.84, metalness = 0.05) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Signature prop: Operations Monitoring Tablet for AI工具視覺化主管 */
function buildTabletProp(screenTex) {
  const g = new THREE.Group();
  g.add(box(0.36, 0.25, 0.032, matte('#26323d', 0.65, 0.25), 0, 0, 0));
  const scr = new THREE.Mesh(
    new THREE.PlaneGeometry(0.31, 0.20),
    new THREE.MeshStandardMaterial({
      map: screenTex,
      emissive: '#ffffff',
      emissiveMap: screenTex,
      emissiveIntensity: 0.52,
      roughness: 0.3,
    }),
  );
  scr.position.z = 0.018;
  g.add(scr);
  return g;
}

/** Signature prop: Game R&D Controller for 遊戲訓練主管 */
function buildGamepadProp() {
  const g = new THREE.Group();
  const bodyMat = matte('#2a3440', 0.72, 0.15);
  const gripMat = matte('#e76f51', 0.80, 0.06);
  // Center bridge + angled grips
  g.add(box(0.30, 0.12, 0.07, bodyMat, 0, 0.02, 0));
  const leftGrip = box(0.10, 0.18, 0.075, gripMat, -0.14, -0.05, 0);
  leftGrip.rotation.z = 0.24;
  const rightGrip = box(0.10, 0.18, 0.075, gripMat, 0.14, -0.05, 0);
  rightGrip.rotation.z = -0.24;
  g.add(leftGrip, rightGrip);
  // D-pad & sticks & colored buttons
  g.add(box(0.06, 0.02, 0.025, matte('#d8e2ea', 0.7), -0.09, 0.03, 0.042));
  g.add(box(0.02, 0.06, 0.025, matte('#d8e2ea', 0.7), -0.09, 0.03, 0.042));
  g.add(box(0.028, 0.028, 0.028, matte('#6ee7d8', 0.6), 0.07, 0.04, 0.042));
  g.add(box(0.028, 0.028, 0.028, matte('#f4c76e', 0.6), 0.11, 0.02, 0.042));
  g.add(box(0.028, 0.028, 0.028, matte('#f4a261', 0.6), 0.07, 0.00, 0.042));
  return g;
}

/** Signature prop: Astrolabe / Skill-Tree Star Disc for PoeSurvivor主管 */
function buildAstrolabeProp() {
  const g = new THREE.Group();
  const goldMat = matte('#d9b45b', 0.48, 0.45);
  const mintGlow = new THREE.MeshStandardMaterial({
    color: '#8ff0ce',
    emissive: '#5ce6b8',
    emissiveIntensity: 0.95,
    roughness: 0.3,
  });

  const outer = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.018, 8, 24), goldMat);
  const inner = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.014, 8, 20), goldMat);
  inner.rotation.x = 0.55;
  inner.rotation.y = 0.4;
  g.add(outer, inner);

  // Cross bars & central glowing star octahedron
  g.add(box(0.34, 0.016, 0.016, goldMat, 0, 0, 0));
  g.add(box(0.016, 0.34, 0.016, goldMat, 0, 0, 0));
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.048, 0), mintGlow);
  g.add(core);
  g.userData.innerRing = inner;
  g.userData.core = core;
  return g;
}

/** 2D-faithful Accessories for Claude / Codex / Antigravity */
function attachEmployeeAccessories(key, headGroup, torsoGroup) {
  const t = EMPLOYEE_THEMES[key];
  const goldMat = matte(t.gold, 0.55, 0.32);

  if (key === 'claude') {
    // Chestnut hair cap + front bangs + signature ahoge tuft
    const hairMat = matte(t.hair, 0.86);
    headGroup.add(box(0.50, 0.16, 0.48, hairMat, 0, 0.24, -0.01));
    headGroup.add(box(0.50, 0.32, 0.16, hairMat, 0, 0.04, -0.18));
    headGroup.add(box(0.09, 0.24, 0.38, hairMat, -0.23, 0.04, -0.03));
    headGroup.add(box(0.09, 0.24, 0.38, hairMat, 0.23, 0.04, -0.03));
    const ahoge = box(0.07, 0.12, 0.07, hairMat, 0.04, 0.36, 0.04);
    ahoge.rotation.z = -0.3;
    headGroup.add(ahoge);

    // Round amber-framed glasses (from 2D crew-art.js ca-glasses)
    const rimMat = matte('#9e6d40', 0.52, 0.38);
    const lensMat = new THREE.MeshPhysicalMaterial({ color: '#fffdf8', transparent: true, opacity: 0.24, roughness: 0.15 });
    for (const gx of [-0.11, 0.11]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.014, 8, 18), rimMat);
      ring.position.set(gx, -0.01, 0.235);
      headGroup.add(ring);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.068, 14), lensMat);
      lens.position.set(gx, -0.01, 0.232);
      headGroup.add(lens);
    }
    headGroup.add(box(0.07, 0.016, 0.016, rimMat, 0, -0.005, 0.236));

    // Gold asterisk hairclip (from 2D crew-art.js ca-hairclip)
    const clipG = new THREE.Group();
    clipG.position.set(-0.15, 0.17, 0.23);
    for (let a = 0; a < 3; a += 1) {
      const bar = box(0.08, 0.018, 0.018, goldMat);
      bar.rotation.z = (a * Math.PI) / 3;
      clipG.add(bar);
    }
    headGroup.add(clipG);

    // Cardigan cream collar & gold pin
    torsoGroup.add(box(0.24, 0.18, 0.04, matte(t.inner, 0.85), 0, 0.14, 0.16));
    torsoGroup.add(box(0.05, 0.05, 0.04, goldMat, 0, 0.14, 0.175));
  } else if (key === 'codex') {
    // Dark slate-blue hair cap & spiky crest
    const hairMat = matte(t.hair, 0.85);
    headGroup.add(box(0.49, 0.16, 0.47, hairMat, 0, 0.24, -0.01));
    headGroup.add(box(0.49, 0.28, 0.15, hairMat, 0, 0.06, -0.18));
    const tuft = box(0.11, 0.11, 0.11, hairMat, 0.06, 0.34, 0.06);
    tuft.rotation.z = 0.35;
    headGroup.add(tuft);

    // Over-ear Headphones (from 2D crew-art.js ca-headphones)
    const bandMat = matte('#2d3f4c', 0.65, 0.2);
    const stripeMat = matte(t.accent, 0.6);
    const cupMat = matte(t.outfit, 0.72);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.275, 0.032, 8, 22, Math.PI), bandMat);
    band.position.set(0, 0.05, 0);
    headGroup.add(band);
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.292, 0.012, 6, 18, Math.PI * 0.72), stripeMat);
    stripe.position.set(0, 0.05, 0);
    stripe.rotation.z = Math.PI * 0.14;
    headGroup.add(stripe);
    for (const sx of [-0.27, 0.27]) {
      headGroup.add(box(0.08, 0.18, 0.14, cupMat, sx, 0.0, 0.01));
      headGroup.add(box(0.02, 0.045, 0.045, goldMat, sx + (sx < 0 ? -0.042 : 0.042), 0.0, 0.01));
    }

    // Hoodie collar & white drawstrings
    torsoGroup.add(box(0.38, 0.10, 0.34, matte(t.inner, 0.85), 0, 0.22, 0));
    torsoGroup.add(box(0.024, 0.18, 0.024, matte('#eefcf6', 0.85), -0.07, 0.08, 0.17));
    torsoGroup.add(box(0.024, 0.18, 0.024, matte('#eefcf6', 0.85), 0.07, 0.08, 0.17));
  } else if (key === 'antigravity') {
    // Deep plum hair + twin side buns (from 2D crew-art.js)
    const hairMat = matte(t.hair, 0.86);
    const tieMat = matte('#baa4f2', 0.82);
    headGroup.add(box(0.50, 0.16, 0.48, hairMat, 0, 0.24, -0.01));
    headGroup.add(box(0.50, 0.32, 0.16, hairMat, 0, 0.04, -0.18));
    headGroup.add(box(0.08, 0.28, 0.12, hairMat, -0.23, 0.00, 0.10));
    headGroup.add(box(0.08, 0.28, 0.12, hairMat, 0.23, 0.00, 0.10));

    // Twin side buns
    for (const bx of [-0.30, 0.30]) {
      headGroup.add(box(0.17, 0.17, 0.17, hairMat, bx, 0.25, -0.04));
      headGroup.add(box(0.04, 0.12, 0.12, tieMat, bx * 0.78, 0.23, -0.04));
    }

    // Pair of gold 4-point star hairpins (from 2D crew-art.js ca-star-pin)
    for (const px of [-0.18, 0.18]) {
      const pin = new THREE.Mesh(new THREE.OctahedronGeometry(0.048, 0), goldMat);
      pin.scale.set(1, 1, 0.35);
      pin.position.set(px, 0.18, 0.235);
      headGroup.add(pin);
    }

    // Starry violet vest over white collar + gold triangle pin
    torsoGroup.add(box(0.24, 0.16, 0.03, matte(t.inner, 0.88), 0, 0.15, 0.165));
    const tri = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.075, 3), goldMat);
    tri.position.set(0, 0.15, 0.185);
    torsoGroup.add(tri);
  }
}

/** Distinct hairstyles & attire for the 3 Bot Leads */
function attachBotLeadDetails(key, headGroup, torsoGroup) {
  if (key === 'ops') {
    const hair = matte('#243640', 0.84);
    headGroup.add(box(0.50, 0.16, 0.48, hair, 0, 0.24, -0.01));
    headGroup.add(box(0.50, 0.26, 0.15, hair, 0, 0.07, -0.18));
    // Crisp teal lapel & white executive shirt
    torsoGroup.add(box(0.22, 0.28, 0.03, matte('#f2f7f7', 0.85), 0, 0.08, 0.165));
    torsoGroup.add(box(0.055, 0.22, 0.035, matte('#1b6e65', 0.8), 0, 0.08, 0.18));
  } else if (key === 'vision') {
    const hair = matte('#4b2e22', 0.85);
    headGroup.add(box(0.50, 0.16, 0.48, hair, 0, 0.24, -0.01));
    headGroup.add(box(0.50, 0.28, 0.16, hair, 0, 0.06, -0.18));
    // Visor cap brim accent on forehead
    headGroup.add(box(0.42, 0.06, 0.12, matte('#2d3a46', 0.78), 0, 0.17, 0.24));
    // R&D jacket zipper & badge
    torsoGroup.add(box(0.04, 0.40, 0.03, matte('#fff2e6', 0.85), 0, 0.02, 0.17));
    torsoGroup.add(box(0.09, 0.06, 0.03, matte('#f4c76e', 0.6), 0.11, 0.12, 0.17));
  } else if (key === 'game') {
    const hair = matte('#233c36', 0.85);
    headGroup.add(box(0.50, 0.16, 0.48, hair, 0, 0.24, -0.01));
    headGroup.add(box(0.50, 0.30, 0.16, hair, 0, 0.05, -0.18));
    // Mint-gold scholar scarf
    torsoGroup.add(box(0.46, 0.11, 0.36, matte('#2a6e59', 0.86), 0, 0.22, 0.01));
    torsoGroup.add(box(0.12, 0.24, 0.04, matte('#d9b45b', 0.62, 0.3), -0.10, 0.08, 0.18));
  }
}

function buildVoxelCharacter(config, tabletTex) {
  const root = new THREE.Group();
  root.userData.actorId = config.id;
  root.userData.kind = config.kind;

  const skinMat = matte('#f7d8be', 0.86);
  const blushMat = matte('#f0a298', 0.88);
  const eyeMat = matte('#252024', 0.72);
  const outfitMat = matte(config.outfitColor, 0.84);
  const sleeveMat = matte(config.sleeveColor ?? config.outfitColor, 0.84);
  const pantsMat = matte('#35404b', 0.88);
  const shoeMat = matte('#262d34', 0.82);

  // Body container (moves up/down smoothly between standing and seated)
  const rig = new THREE.Group();
  root.add(rig);

  // Legs (articulated at hip y = 0.56)
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.11, 0.56, 0);
  leftLeg.add(box(0.15, 0.46, 0.16, pantsMat, 0, -0.23, 0));
  leftLeg.add(box(0.16, 0.10, 0.22, shoeMat, 0, -0.50, 0.03));

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.11, 0.56, 0);
  rightLeg.add(box(0.15, 0.46, 0.16, pantsMat, 0, -0.23, 0));
  rightLeg.add(box(0.16, 0.10, 0.22, shoeMat, 0, -0.50, 0.03));
  rig.add(leftLeg, rightLeg);

  // Torso (layered matte silhouette)
  const torso = new THREE.Group();
  torso.position.set(0, 0.84, 0);
  torso.add(box(0.44, 0.52, 0.30, outfitMat, 0, 0, 0));
  // Subtle lower hem bevel
  torso.add(box(0.46, 0.08, 0.32, matte(config.trimColor ?? config.outfitColor, 0.86), 0, -0.24, 0));
  rig.add(torso);

  // Arms (articulated at shoulder y = 1.04)
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.30, 1.03, 0);
  leftArm.add(box(0.13, 0.36, 0.14, sleeveMat, 0, -0.15, 0));
  leftArm.add(box(0.11, 0.11, 0.11, skinMat, 0, -0.36, 0));

  const rightArm = new THREE.Group();
  rightArm.position.set(0.30, 1.03, 0);
  rightArm.add(box(0.13, 0.36, 0.14, sleeveMat, 0, -0.15, 0));
  rightArm.add(box(0.11, 0.11, 0.11, skinMat, 0, -0.36, 0));
  rig.add(leftArm, rightArm);

  // Head (refined rounded-stepped matte block head)
  const head = new THREE.Group();
  head.position.set(0, 1.38, 0);
  head.add(box(0.46, 0.44, 0.42, skinMat, 0, 0, 0));
  // Minimalist matte eyes & soft blush
  head.add(box(0.055, 0.075, 0.02, eyeMat, -0.105, -0.01, 0.215));
  head.add(box(0.055, 0.075, 0.02, eyeMat, 0.105, -0.01, 0.215));
  head.add(box(0.065, 0.032, 0.016, blushMat, -0.155, -0.075, 0.213));
  head.add(box(0.065, 0.032, 0.016, blushMat, 0.155, -0.075, 0.213));
  rig.add(head);

  // Role-specific accessories & props
  let signatureProp = null;
  if (config.kind === 'bot') {
    attachBotLeadDetails(config.id, head, torso);
    if (config.id === 'ops') {
      signatureProp = buildTabletProp(tabletTex);
      signatureProp.position.set(0.02, -0.34, 0.22);
      signatureProp.rotation.x = -0.45;
      rightArm.add(signatureProp);
    } else if (config.id === 'vision') {
      signatureProp = buildGamepadProp();
      signatureProp.position.set(0, 0.78, 0.32);
      signatureProp.rotation.x = -0.35;
      rig.add(signatureProp);
    } else if (config.id === 'game') {
      signatureProp = buildAstrolabeProp();
      signatureProp.position.set(0.0, -0.34, 0.22);
      rightArm.add(signatureProp);
    }
  } else {
    attachEmployeeAccessories(config.id, head, torso);
  }

  // Handoff parcel (hidden unless genuinely delivering a handoff!)
  const parcel = new THREE.Group();
  parcel.add(box(0.32, 0.05, 0.24, matte('#f7efe1', 0.75), 0, 0, 0));
  parcel.add(box(0.33, 0.055, 0.06, matte(config.outfitColor, 0.7), 0, 0, 0));
  parcel.position.set(0, 0.86, 0.34);
  parcel.visible = false;
  rig.add(parcel);

  // Subtle status indicator gem (ONLY visible on waiting or error — zero clutter on idle/working)
  const alertGem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.11, 0),
    new THREE.MeshStandardMaterial({
      color: '#f4a261',
      emissive: '#f4a261',
      emissiveIntensity: 0.9,
      roughness: 0.3,
    }),
  );
  alertGem.position.set(0, 1.98, 0);
  alertGem.visible = false;
  rig.add(alertGem);

  // Tag every child mesh for clean raycasting
  root.traverse((obj) => {
    if (obj.isMesh) obj.userData.actorId = config.id;
  });

  return {
    id: config.id,
    kind: config.kind,
    shortLabel: config.shortLabel,
    fullName: config.fullName,
    role: config.role,
    root,
    rig,
    head,
    torso,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    signatureProp,
    parcel,
    alertGem,
  };
}

function handoffLocation(seat) {
  const entry = seat.approach.at(-1);
  const dx = seat.x - entry.x;
  const dz = seat.z - entry.z;
  const offset = 0.76 / Math.hypot(dx, dz);
  return {
    ...seat,
    x: seat.x - dx * offset,
    z: seat.z - dz * offset,
    rotY: Math.atan2(dx, dz),
    standing: true,
  };
}

export function createCharacterManager(scene, anisotropy = 8) {
  const tabletTex = createOpsMonitorScreen(anisotropy);

  const specs = [
    {
      id: 'ops',
      kind: 'bot',
      shortLabel: DEPARTMENT_THEMES.ops.shortLabel,
      fullName: DEPARTMENT_THEMES.ops.fullName,
      role: DEPARTMENT_THEMES.ops.role,
      outfitColor: DEPARTMENT_THEMES.ops.primary,
      trimColor: '#1f786d',
    },
    {
      id: 'vision',
      kind: 'bot',
      shortLabel: DEPARTMENT_THEMES.vision.shortLabel,
      fullName: DEPARTMENT_THEMES.vision.fullName,
      role: DEPARTMENT_THEMES.vision.role,
      outfitColor: DEPARTMENT_THEMES.vision.primary,
      trimColor: '#ba5037',
    },
    {
      id: 'game',
      kind: 'bot',
      shortLabel: DEPARTMENT_THEMES.game.shortLabel,
      fullName: DEPARTMENT_THEMES.game.fullName,
      role: DEPARTMENT_THEMES.game.role,
      outfitColor: DEPARTMENT_THEMES.game.primary,
      trimColor: '#268062',
    },
    {
      id: 'claude',
      kind: 'employee',
      shortLabel: EMPLOYEE_THEMES.claude.shortLabel,
      fullName: EMPLOYEE_THEMES.claude.fullName,
      role: 'Claude AI 員工',
      outfitColor: EMPLOYEE_THEMES.claude.outfit,
      trimColor: EMPLOYEE_THEMES.claude.outfitDark,
    },
    {
      id: 'codex',
      kind: 'employee',
      shortLabel: EMPLOYEE_THEMES.codex.shortLabel,
      fullName: EMPLOYEE_THEMES.codex.fullName,
      role: 'Codex AI 員工',
      outfitColor: EMPLOYEE_THEMES.codex.outfit,
      trimColor: EMPLOYEE_THEMES.codex.outfitDark,
    },
    {
      id: 'antigravity',
      kind: 'employee',
      shortLabel: EMPLOYEE_THEMES.antigravity.shortLabel,
      fullName: EMPLOYEE_THEMES.antigravity.fullName,
      role: 'Antigravity AI 員工',
      outfitColor: EMPLOYEE_THEMES.antigravity.outfit,
      sleeveColor: EMPLOYEE_THEMES.antigravity.inner,
      trimColor: EMPLOYEE_THEMES.antigravity.outfitDark,
    },
  ];

  const actors = new Map();
  let initializedPlacement = false;
  const seenHandoffIds = new Set();

  for (const spec of specs) {
    const model = buildVoxelCharacter(spec, tabletTex);
    const lounge = LOUNGE_SEATS[spec.id];
    model.root.position.set(lounge.x, 0, lounge.z);
    model.root.rotation.y = lounge.rotY;
    scene.add(model.root);

    actors.set(spec.id, {
      ...model,
      status: 'unknown',
      targetMode: 'lounge', // 'lounge' | 'desk'
      targetSeat: lounge,
      location: lounge,
      walkTarget: null,
      waypoints: [],
      handoff: null,
      phaseOffset: Math.random() * Math.PI * 2,
      activeDepartment: null,
      detailData: null,
    });
  }

  const deskSeats = new Map(specs.map(({ id, kind }) => [id, workSeatsFor(id, kind)]));

  function applyOfficeState(office3d, { instant = false, markInitialized = true } = {}) {
    if (!office3d) return;

    const updateActor = (id, status, activeDept, detailData) => {
      const actor = actors.get(id);
      if (!actor) return;
      actor.status = status;
      actor.activeDepartment = activeDept;
      actor.detailData = detailData;

      const isWorking = isDeskStatus(status);
      const seat = resolveSeat(deskSeats.get(id), id, actor.kind, status, activeDept);
      actor.targetMode = isWorking ? 'desk' : 'lounge';
      actor.targetSeat = seat;

      if (instant || !initializedPlacement) {
        actor.root.position.set(seat.x, 0, seat.z);
        actor.root.rotation.y = seat.rotY;
        actor.location = seat;
        actor.walkTarget = null;
        actor.waypoints = [];
        actor.handoff = null;
        actor.parcel.visible = false;
      }

      // Status indicator gem ONLY for waiting or error (idle & working stay clean!)
      if (status === 'waiting') {
        actor.alertGem.visible = true;
        actor.alertGem.material.color.set('#f4a261');
        actor.alertGem.material.emissive.set('#f4a261');
      } else if (status === 'error') {
        actor.alertGem.visible = true;
        actor.alertGem.material.color.set('#ef6b61');
        actor.alertGem.material.emissive.set('#ef6b61');
      } else {
        actor.alertGem.visible = false;
      }
    };

    for (const dept of office3d.departments ?? []) {
      updateActor(dept.key, dept.status, dept.key, dept);
    }
    for (const emp of office3d.employees ?? []) {
      updateActor(emp.key, emp.status, emp.activeDepartment, emp);
    }

    // Trigger real handoff delivery animation ONLY when a real handoff event is present
    for (const ho of office3d.handoffs ?? []) {
      if (!ho?.id || seenHandoffIds.has(ho.id)) continue;
      seenHandoffIds.add(ho.id);
      if (seenHandoffIds.size > 120) {
        const firstKey = seenHandoffIds.values().next().value;
        seenHandoffIds.delete(firstKey);
      }
      const sender = actors.get(ho.from);
      const receiver = actors.get(ho.to);
      if (sender && receiver && sender !== receiver && !sender.handoff) {
        sender.handoff = { receiver, meeting: null, pauseTimer: 1.1, returning: false };
      }
    }

    if (markInitialized) initializedPlacement = true;
  }

  function resetHandoffs() {
    seenHandoffIds.clear();
    for (const actor of actors.values()) {
      actor.handoff = null;
      actor.parcel.visible = false;
    }
  }

  function startWalk(actor, destination) {
    if (actor.location === destination) return;
    const waypoints = planWaypoints(actor.location, destination);
    if (!routeIsClear(actor, waypoints, actors.values())) return;
    actor.walkTarget = destination;
    actor.waypoints = waypoints;
  }

  function scheduleWalk(actor, dt) {
    const handoff = actor.handoff;
    if (handoff) {
      const receiver = handoff.receiver;
      if (!handoff.meeting && actor.location === actor.targetSeat &&
          receiver.location === receiver.targetSeat && !receiver.walkTarget) {
        handoff.senderSeat = actor.location;
        handoff.receiverSeat = receiver.location;
        handoff.meeting = handoffLocation(receiver.location);
      }
      if (handoff.meeting && (actor.targetSeat !== handoff.senderSeat || receiver.targetSeat !== handoff.receiverSeat)) {
        handoff.returning = true;
        actor.parcel.visible = false;
      }
      if (!handoff.returning && actor.location === handoff.meeting) {
        handoff.pauseTimer -= dt;
        if (handoff.pauseTimer > 0) return;
        handoff.returning = true;
        actor.parcel.visible = false;
      }
      if (handoff.meeting && !handoff.returning) {
        startWalk(actor, handoff.meeting);
        if (actor.walkTarget) actor.parcel.visible = true;
        return;
      }
      if (handoff.returning && actor.location === actor.targetSeat) actor.handoff = null;
    }
    startWalk(actor, actor.targetSeat);
  }

  function update(dt, elapsedSec, reducedMotion = false) {
    const walkSpeed = 3.8;
    for (const actor of actors.values()) {
      if (!actor.walkTarget) scheduleWalk(actor, dt);
      const isWalking = Boolean(actor.walkTarget);
      if (isWalking) {
        const wp = actor.waypoints[0];
        const dx = wp.x - actor.root.position.x;
        const dz = wp.z - actor.root.position.z;
        const dist = Math.hypot(dx, dz);
        const step = walkSpeed * dt;
        if (dist <= step) {
          actor.root.position.x = wp.x;
          actor.root.position.z = wp.z;
          actor.waypoints.shift();
          if (!actor.waypoints.length) {
            actor.location = actor.walkTarget;
            actor.walkTarget = null;
          }
        } else {
          actor.root.position.x += (dx / dist) * step;
          actor.root.position.z += (dz / dist) * step;
          const targetYaw = Math.atan2(dx, dz);
          actor.root.rotation.y = lerpAngle(actor.root.rotation.y, targetYaw, Math.min(1, dt * 10));
        }
      } else {
        actor.root.rotation.y = lerpAngle(actor.root.rotation.y, actor.location.rotY, Math.min(1, dt * 7));
      }

      // Articulated pose & gentle animations
      const t = elapsedSec + actor.phaseOffset;
      if (isWalking) {
        actor.rig.position.y = Math.abs(Math.sin(t * 7.2)) * 0.05;
        const swing = reducedMotion ? 0 : Math.sin(t * 7.2) * 0.45;
        actor.leftLeg.rotation.x = swing;
        actor.rightLeg.rotation.x = -swing;
        if (actor.parcel.visible) {
          actor.leftArm.rotation.x = -0.85;
          actor.rightArm.rotation.x = -0.85;
        } else {
          actor.leftArm.rotation.x = -swing * 0.7;
          actor.rightArm.rotation.x = swing * 0.7;
        }
        actor.head.rotation.x = 0;
        actor.head.rotation.y = 0;
      } else if (actor.location.standing) {
        actor.rig.position.y = 0;
        actor.leftLeg.rotation.x = 0;
        actor.rightLeg.rotation.x = 0;
        actor.leftArm.rotation.x = actor.parcel.visible ? -0.85 : 0;
        actor.rightArm.rotation.x = actor.leftArm.rotation.x;
        actor.head.rotation.x = 0;
        actor.head.rotation.y = 0;
      } else if (actor.location.department) {
        // Seated at workstation desk
        actor.rig.position.y = -0.14;
        actor.leftLeg.rotation.x = -1.35;
        actor.rightLeg.rotation.x = -1.35;

        if (actor.status === 'waiting') {
          // Gently raised hand asking for input
          actor.leftArm.rotation.x = -0.75;
          actor.rightArm.rotation.x = -2.55 + (reducedMotion ? 0 : Math.sin(t * 2.2) * 0.12);
          actor.head.rotation.y = reducedMotion ? 0 : Math.sin(t * 1.1) * 0.12;
          actor.head.rotation.x = 0;
        } else if (actor.status === 'error') {
          // Alert attentive posture (calm, no chaotic jitter)
          actor.leftArm.rotation.x = -1.15;
          actor.rightArm.rotation.x = -1.15;
          actor.head.rotation.x = 0.05;
          actor.head.rotation.y = reducedMotion ? 0 : Math.sin(t * 1.4) * 0.08;
        } else {
          // Focused working at desk / operating tablet / gamepad / astrolabe
          const tap = reducedMotion ? 0 : Math.sin(t * 5.2) * 0.10;
          actor.leftArm.rotation.x = -1.05 + tap;
          actor.rightArm.rotation.x = -1.05 - tap;
          actor.head.rotation.x = 0.08 + (reducedMotion ? 0 : Math.sin(t * 1.6) * 0.03);
          actor.head.rotation.y = reducedMotion ? 0 : Math.sin(t * 0.8) * 0.08;
        }
      } else {
        // Calm idle seated in Lounge ("閒置休息室靜坐", "idle 正常")
        actor.rig.position.y = -0.16;
        actor.leftLeg.rotation.x = -1.38;
        actor.rightLeg.rotation.x = -1.38;
        actor.leftArm.rotation.x = -0.35;
        actor.rightArm.rotation.x = -0.35;
        actor.head.rotation.x = 0.02;
        actor.head.rotation.y = 0;
      }

      // Subtle slow rotation of PoeSurvivor's astrolabe inner ring when active
      if (actor.id === 'game' && actor.signatureProp?.userData?.innerRing && !reducedMotion) {
        const speed = actor.status === 'working' ? 0.9 : 0.25;
        actor.signatureProp.userData.innerRing.rotation.z = elapsedSec * speed;
      }

      // Gentle float on waiting/error gem
      if (actor.alertGem.visible) {
        actor.alertGem.position.y = 1.98 + (reducedMotion ? 0 : Math.sin(elapsedSec * 2.4) * 0.05);
        actor.alertGem.rotation.y = elapsedSec * 1.2;
      }
    }
  }

  return {
    actors,
    applyOfficeState,
    resetHandoffs,
    update,
  };
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return a + diff * t;
}
