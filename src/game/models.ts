import * as THREE from 'three';
import type { ProceduralTextures } from './textures';
import type { MountKey, RiderDef } from './types';

const std = (
  color: number,
  roughness = 0.72,
  metalness = 0.04,
  map?: THREE.Texture,
  flatShading = false,
) =>
  new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    map,
    flatShading,
  });

function bx(
  w: number,
  h: number,
  d: number,
  mat: THREE.Material | THREE.Material[],
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  return m;
}

function sp(
  r: number,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  sx?: number,
  sy?: number,
  sz?: number,
  wSeg = 16,
  hSeg = 12,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, wSeg, hSeg), mat);
  m.position.set(x, y, z);
  if (sx !== undefined && sy !== undefined && sz !== undefined) {
    m.scale.set(sx, sy, sz);
  }
  return m;
}

function cyl(
  rt: number,
  rb: number,
  h: number,
  seg: number,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  return m;
}

export interface HumanModel {
  group: THREE.Group;
  upperBody: THREE.Group;
  head: THREE.Group;
  arms: THREE.Group[];
  legs: THREE.Group[];
}

export interface RacerRigState {
  dt: number;
  steer: number;
  drift: boolean;
  speedNorm: number;
  elapsed: number;
  boost?: boolean;
  spin?: number;
  accel?: number;
  showcase?: boolean;
  finished?: boolean;
  revving?: boolean;
}

export function makeHuman(def: RiderDef): HumanModel {
  const group = new THREE.Group();
  const skin = std(def.skin, 0.58, 0.02);
  const topMat = def.map
    ? new THREE.MeshStandardMaterial({ map: def.map, roughness: 0.84, metalness: 0.02 })
    : std(def.top, 0.84, 0.02);
  const darkTrim = std(0x16141a, 0.78, 0.05);
  const metal = std(0xe6ecf4, 0.16, 0.9);
  const soleMat = std(0xf2ece0, 0.72, 0.02);

  // Pelvis stays anchored on the saddle; upperBody pivots at waist (y = 0.72)
  const upperBody = new THREE.Group();
  upperBody.position.set(0, 0.72, 0);
  group.add(upperBody);

  const head = new THREE.Group();
  head.position.set(0, 0.84, 0); // 1.56 - 0.72
  upperBody.add(head);

  const UY = 0.72;
  const HY = 1.56;

  // Sculpted smooth-shaded torso: chest + waist taper + collar/hoodie details
  if (def.frontMap) {
    const plain = std(def.top, 0.84, 0.02);
    const front = new THREE.MeshStandardMaterial({ map: def.frontMap, roughness: 0.84, metalness: 0.02 });
    upperBody.add(bx(0.8, 0.92, 0.5, [plain, plain, plain, plain, front, plain], 0, 1.06 - UY, 0));
  } else {
    const chest = cyl(0.42, 0.35, 0.55, 14, topMat, 0, 1.24 - UY, 0);
    chest.scale.set(1.06, 1, 0.70);
    upperBody.add(chest);

    const waist = cyl(0.35, 0.36, 0.39, 14, topMat, 0, 0.82 - UY, 0);
    waist.scale.set(1.04, 1, 0.70);
    upperBody.add(waist);

    // Collar / hoodie neck fold + center seam
    upperBody.add(cyl(0.22, 0.25, 0.12, 12, topMat, 0, 1.50 - UY, 0));
    if (def.name === 'Nuri' || def.name === 'Kiko') {
      // Hoodie hood tucked behind neck & drawstrings
      upperBody.add(sp(0.24, topMat, 0, 1.50 - UY, -0.18, 1.15, 0.65, 0.85, 10, 8));
      for (const s of [-1, 1]) {
        upperBody.add(cyl(0.015, 0.015, 0.26, 6, soleMat, s * 0.065, 1.38 - UY, 0.24, 0.08, 0, 0));
      }
    } else {
      upperBody.add(bx(0.045, 0.70, 0.04, darkTrim, 0, 1.12 - UY, 0.245));
      for (const s of [-1, 1]) {
        upperBody.add(bx(0.15, 0.14, 0.035, darkTrim, s * 0.19, 1.22 - UY, 0.24));
      }
    }
  }

  // Pelvis & belt detail (anchored on root human group)
  const pantMat = std(def.pants ?? 0x222228, 0.88, 0.02);
  const pelvis = cyl(0.355, 0.365, 0.19, 14, pantMat, 0, 0.62, 0);
  pelvis.scale.set(1.04, 1, 0.72);
  group.add(pelvis);

  if (def.beltBuckle || def.name === 'Bruno' || def.name === 'Lola') {
    group.add(bx(0.78, 0.11, 0.52, std(0x141214, 0.55, 0.08), 0, 0.66, 0));
    group.add(bx(0.22, 0.13, 0.06, metal, 0, 0.66, 0.265));
  }

  // Neck
  upperBody.add(cyl(0.125, 0.145, 0.22, 12, skin, 0, 1.56 - UY, 0));

  // Smooth sculpted head: cranium + jaw + ears + brow + expressive eyes + sculpted nose + mouth
  const cranium = sp(0.30, skin, 0, 1.85 - HY, -0.01, 0.96, 1.05, 1.0, 16, 14);
  head.add(cranium);
  const jaw = sp(0.22, skin, 0, 1.72 - HY, 0.05, 0.94, 0.86, 0.98, 14, 10);
  head.add(jaw);

  for (const s of [-1, 1]) {
    head.add(sp(0.065, skin, s * 0.29, 1.82 - HY, -0.01, 0.55, 1.1, 0.75, 10, 8));
  }

  const sclera = new THREE.MeshStandardMaterial({ color: 0xfaf6f0, roughness: 0.25, metalness: 0.0 });
  const pupil = std(0x110c0a, 0.15, 0.05);
  const glint = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const browMat = std(def.hairC ?? 0x151010, 0.82, 0.02);
  for (const s of [-1, 1]) {
    head.add(sp(0.052, sclera, s * 0.112, 1.86 - HY, 0.255, 1.12, 0.78, 0.6, 10, 8));
    head.add(sp(0.032, pupil, s * 0.11, 1.86 - HY, 0.278, 1.0, 1.0, 0.65, 8, 6));
    head.add(sp(0.012, glint, s * 0.10 - 0.01, 1.875 - HY, 0.295, 1, 1, 1, 6, 5));
    head.add(bx(0.115, 0.028, 0.04, browMat, s * 0.115, 1.925 - HY, 0.265, 0, 0, -s * 0.12));
  }

  // Sculpted nose & expressive mouth (Kiko gets his iconic prominent video nose)
  if (def.name === 'Kiko') {
    head.add(cyl(0.055, 0.088, 0.22, 10, skin, 0, 1.80 - HY, 0.36, -0.95, 0, 0));
    head.add(sp(0.075, skin, 0, 1.77 - HY, 0.43, 1.05, 0.85, 1.1, 10, 8));
  } else {
    head.add(cyl(0.038, 0.058, 0.12, 8, skin, 0, 1.81 - HY, 0.295, -0.35, 0, 0));
  }
  head.add(bx(0.11, 0.028, 0.04, std(0x3a1c18, 0.65, 0.02), 0, 1.70 - HY, 0.275));

  // Character-specific jewelry & accessories matching video
  if (def.name === 'Kiko') {
    const gold = std(0xffcf48, 0.2, 0.88);
    const chain = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.028, 8, 16), gold);
    chain.rotation.x = Math.PI * 0.44;
    chain.position.set(0, 1.49 - UY, 0.06);
    upperBody.add(chain);
  } else if (def.name === 'Nuri') {
    // Silver cross pendant necklace + silver pocket wallet chain (0:03!)
    const chain = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.02, 8, 16), metal);
    chain.rotation.x = Math.PI * 0.44;
    chain.position.set(0, 1.48 - UY, 0.06);
    upperBody.add(chain);
    upperBody.add(bx(0.025, 0.11, 0.02, metal, 0, 1.38 - UY, 0.24));
    upperBody.add(bx(0.075, 0.024, 0.02, metal, 0, 1.40 - UY, 0.24));

    const walletChain = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.018, 6, 12, Math.PI * 1.1), metal);
    walletChain.rotation.y = Math.PI / 2;
    walletChain.rotation.z = Math.PI;
    walletChain.position.set(0.36, 0.62, 0.06);
    group.add(walletChain);
  } else if (def.name === 'Bruno') {
    // Subtle chain
    const chain = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.02, 8, 16), metal);
    chain.rotation.x = Math.PI * 0.44;
    chain.position.set(0, 1.49 - UY, 0.06);
    upperBody.add(chain);
  }

  // Hair styles (anchored in head group)
  const hairC = def.hairC ?? 0x151010;
  const hairM = std(hairC, 0.84, 0.02);
  switch (def.hair) {
    case 'afro':
      head.add(sp(0.41, hairM, 0, 1.99 - HY, -0.04, 1.04, 0.94, 1.04, 14, 10));
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        head.add(sp(0.18, hairM, Math.cos(a) * 0.26, 2.02 - HY + (i % 2) * 0.05, Math.sin(a) * 0.26 - 0.04, 1, 1, 1, 8, 6));
      }
      break;
    case 'cap': {
      const capMat = std(hairC, 0.78, 0.04);
      const brimDark = std(0x18181e, 0.78, 0.04);
      head.add(sp(0.33, capMat, 0, 1.94 - HY, -0.01, 1.02, 0.72, 1.05, 14, 10));
      head.add(bx(0.48, 0.045, 0.34, capMat, 0, 1.92 - HY, 0.37, 0.12, 0, 0));
      head.add(bx(0.42, 0.02, 0.22, brimDark, 0, 1.90 - HY, 0.35, 0.12, 0, 0));
      head.add(bx(0.14, 0.11, 0.04, std(0xffd27a, 0.45, 0.3), 0, 2.01 - HY, 0.30));
      head.add(cyl(0.08, 0.05, 0.34, 8, std(0x4a2812), 0, 1.76 - HY, -0.34, 0.45, 0, 0));
      break;
    }
    case 'braids': {
      head.add(sp(0.32, hairM, 0, 1.97 - HY, -0.03, 1.0, 0.74, 1.0, 12, 10));
      const bead = std(0xffd27a, 0.3, 0.7);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const bxP = Math.cos(a) * 0.30;
        const bzP = Math.sin(a) * 0.29 - 0.04;
        if (Math.sin(a) > 0.55) continue;
        head.add(cyl(0.038, 0.032, 0.54, 7, hairM, bxP, 1.68 - HY, bzP, Math.sin(a) * 0.16, 0, -Math.cos(a) * 0.18));
        head.add(sp(0.044, bead, bxP * 1.12, 1.42 - HY, bzP, 1, 1, 1, 6, 5));
      }
      break;
    }
    case 'curly':
      head.add(sp(0.35, hairM, 0, 1.99 - HY, -0.03, 1.02, 0.78, 1.02, 12, 10));
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        head.add(
          cyl(
            0.04,
            0.035,
            0.22 + (i % 3) * 0.05,
            6,
            hairM,
            Math.cos(a) * 0.27,
            2.05 - HY + (i % 2) * 0.04,
            Math.sin(a) * 0.27 - 0.02,
            Math.sin(a) * 0.42,
            0,
            -Math.cos(a) * 0.42,
          ),
        );
      }
      break;
    case 'long': {
      head.add(sp(0.33, hairM, 0, 1.97 - HY, -0.03, 1.04, 0.80, 1.04, 14, 10));
      const backLocks = cyl(0.29, 0.35, 0.84, 10, hairM, 0, 1.58 - HY, -0.20, 0.16, 0, 0);
      backLocks.scale.set(1.14, 1, 0.58);
      head.add(backLocks);
      // Shaggy front bangs & side locks matching Bruno in video
      head.add(bx(0.46, 0.14, 0.12, hairM, 0, 1.97 - HY, 0.25, 0.18, 0, 0));
      for (const s of [-1, 1]) {
        head.add(bx(0.13, 0.44, 0.16, hairM, s * 0.27, 1.78 - HY, 0.10, 0, 0, s * 0.1));
      }
      break;
    }
    case 'bald': {
      const visor = std(0x0b0e18, 0.15, 0.6);
      const rim = std(0xffd27a, 0.28, 0.75);
      head.add(bx(0.54, 0.12, 0.09, visor, 0, 1.87 - HY, 0.285));
      head.add(bx(0.56, 0.025, 0.09, rim, 0, 1.93 - HY, 0.285));
      break;
    }
    case 'dreads': {
      const shadeM = std(0xb8b19d, 0.84, 0.02);
      head.add(sp(0.34, hairM, 0, 1.98 - HY, -0.02, 1, 0.78, 1, 12, 10));
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        const sinA = Math.sin(a);
        const cosA = Math.cos(a);
        const isFront = sinA > 0.35;
        const len = isFront ? 0.36 : 0.48 + (i % 3) * 0.06;
        const loc = cyl(
          0.042,
          0.038,
          len,
          7,
          i % 3 === 0 ? shadeM : hairM,
          cosA * 0.31,
          2.02 - HY - len * 0.5,
          sinA * 0.30 - 0.01,
          sinA * 0.2,
          0,
          -cosA * 0.24,
        );
        head.add(loc);
      }
      for (const bxOff of [-0.15, -0.05, 0.06, 0.16]) {
        const bang = cyl(0.04, 0.036, 0.33, 6, hairM, bxOff, 1.88 - HY, 0.30, 0.22, 0, -bxOff * 0.35);
        head.add(bang);
      }
      break;
    }
  }

  // Sculpted smooth-shaded limbs & chunky sneakers
  const sleeveMat = def.map
    ? new THREE.MeshStandardMaterial({ map: def.map, roughness: 0.84, metalness: 0.02 })
    : std(def.sleeve ?? def.top ?? 0x888888, 0.84, 0.02);
  const shoeMat = std(def.shoe ?? 0x2a262c, 0.62, 0.06);
  const gloveMat = std(def.name === 'Maru' || def.name === 'Lola' ? 0x1a1820 : def.skin, 0.62, 0.04);

  const arms: THREE.Group[] = [];
  const legs: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(s * 0.49, 1.42 - UY, 0);
    if (def.shortSleeve) {
      arm.add(sp(0.145, sleeveMat, 0, -0.03, 0, 1, 1, 1, 10, 8));
      arm.add(cyl(0.13, 0.14, 0.26, 10, sleeveMat, 0, -0.15, 0));
      arm.add(cyl(0.095, 0.082, 0.48, 10, skin, 0, -0.50, 0));
    } else {
      arm.add(sp(0.14, sleeveMat, 0, -0.02, 0, 1, 1, 1, 10, 8));
      arm.add(cyl(0.12, 0.105, 0.36, 10, sleeveMat, 0, -0.20, 0));
      arm.add(sp(0.105, sleeveMat, 0, -0.38, 0, 1, 1, 1, 10, 8));
      arm.add(cyl(0.102, 0.088, 0.34, 10, sleeveMat, 0, -0.56, 0));
      arm.add(cyl(0.096, 0.096, 0.06, 10, darkTrim, 0, -0.71, 0));
    }
    if ((def.watchWrist === 'left' && s === 1) || (def.watchWrist === 'right' && s === -1) || def.name === 'Tito') {
      arm.add(cyl(0.105, 0.105, 0.07, 10, metal, 0, -0.66, 0));
    }
    arm.add(sp(0.105, gloveMat, 0, -0.79, 0.01, 0.95, 1.1, 1.1, 10, 8));
    arm.add(bx(0.06, 0.09, 0.08, gloveMat, -s * 0.08, -0.78, 0.05));
    upperBody.add(arm);
    arms.push(arm);

    const leg = new THREE.Group();
    leg.position.set(s * 0.22, 0.60, 0);
    leg.add(sp(0.165, pantMat, 0, -0.02, 0, 1, 1, 1, 10, 8));
    leg.add(cyl(0.16, 0.135, 0.40, 10, pantMat, 0, -0.22, 0));
    leg.add(sp(0.138, pantMat, 0, -0.43, 0.01, 1, 1, 1, 10, 8));
    leg.add(cyl(0.132, 0.112, 0.36, 10, pantMat, 0, -0.61, 0));
    leg.add(cyl(0.125, 0.125, 0.06, 10, darkTrim, 0, -0.77, 0));
    leg.add(bx(0.27, 0.13, 0.38, shoeMat, 0, -0.84, 0.05));
    leg.add(sp(0.135, shoeMat, 0, -0.84, 0.22, 1.0, 0.55, 0.95, 10, 8));
    leg.add(bx(0.285, 0.05, 0.43, soleMat, 0, -0.915, 0.06));
    leg.add(bx(0.22, 0.05, 0.06, soleMat, 0, -0.79, 0.14, -0.3, 0, 0));
    if (def.name === 'Nuri') {
      // Sky-blue shoe accent stripes matching 0:03 sneakers
      leg.add(bx(0.29, 0.04, 0.16, std(0x66aaff, 0.55, 0.05), 0, -0.83, 0.08));
    }
    group.add(leg);
    legs.push(leg);
  }

  return { group, upperBody, head, arms, legs };
}

export interface MountModel {
  group: THREE.Group;
  legs: THREE.Group[];
  wheels?: THREE.Mesh[];
  head?: THREE.Group;
  tail?: THREE.Group;
  steerFork?: THREE.Group;
  seat: number;
  rz: number;
  pose: 'ride' | 'stand';
  amp: number;
}

export const MOUNT_AURA: Record<MountKey, number> = {
  seal: 0xff58e8,
  boar: 0xff7a20,
  moose: 0x28b8ff,
  scooter: 0xff7a20,
  moto: 0xff003c,
};

export function makeMount(
  key: MountKey,
  colorOverride: number,
  rng: () => number,
  textures?: ProceduralTextures,
): MountModel {
  const chromeSilver = new THREE.MeshStandardMaterial({
    color: 0xd8d8d8,
    metalness: 0.85,
    roughness: 0.15,
  });
  const chromeDark = new THREE.MeshStandardMaterial({
    color: 0x1a1a1a,
    metalness: 0.85,
    roughness: 0.15,
  });
  const neonRed = new THREE.MeshStandardMaterial({
    color: 0xff003c,
    emissive: 0xff003c,
    emissiveIntensity: 1.85,
    metalness: 0.25,
    roughness: 0.2,
  });

  if (key === 'seal') {
    const g = new THREE.Group();
    const b = colorOverride
      ? std(colorOverride, 0.78, 0.03)
      : std(0xffffff, 0.78, 0.03, textures?.sealFur);
    const belly = std(0xb9b0a6, 0.82, 0.02);
    const flipperMat = std(0xa89f96, 0.78, 0.03);
    const legs: THREE.Group[] = [];

    // Smooth plump organic seal torso + soft belly (0:00)
    g.add(sp(1.02, b, 0, 0.78, -0.10, 1.04, 0.70, 1.66, 20, 14));
    g.add(sp(0.88, belly, 0, 0.60, 0.05, 0.98, 0.56, 1.48, 16, 10));

    // Articulated tail & split twin flukes
    const tail = new THREE.Group();
    const TX = 0;
    const TY = 0.58;
    const TZ = -1.20;
    tail.position.set(TX, TY, TZ);
    tail.add(cyl(0.64, 0.26, 1.18, 14, b, 0, 0.64 - TY, -1.56 - TZ, Math.PI * 0.46, 0, 0));
    for (const s of [-1, 1]) {
      const fluke = bx(0.58, 0.09, 0.72, flipperMat, s * 0.46, 0.44 - TY, -2.19 - TZ, 0, s * 0.35, 0);
      tail.add(fluke);
    }
    g.add(tail);

    // Articulated neck & rounded seal head + dreadlock wig
    const head = new THREE.Group();
    const HX = 0;
    const HY = 1.06;
    const HZ = 1.10;
    head.position.set(HX, HY, HZ);
    g.add(head);

    head.add(sp(0.70, b, 0, 1.06 - HY, 1.10 - HZ, 1.04, 0.85, 0.92, 16, 12));
    head.add(sp(0.64, b, 0, 1.32 - HY, 1.36 - HZ, 1.04, 0.94, 1.04, 18, 14));

    // Glossy puppy eyes + catchlight + plump snout whisker pads + wet black nose
    const noseMat = std(0x161110, 0.18, 0.12);
    const eyeMat = std(0x070608, 0.08, 0.1);
    const glint = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const muz = std(0xe5ddd4, 0.78, 0.02);
    head.add(sp(0.18, noseMat, 0, 1.24 - HY, 1.97 - HZ, 1.25, 0.82, 0.82, 12, 10));
    for (const s of [-1, 1]) {
      head.add(sp(0.20, muz, s * 0.14, 1.16 - HY, 1.85 - HZ, 1.02, 0.85, 0.96, 12, 10));
      head.add(sp(0.115, eyeMat, s * 0.27, 1.48 - HY, 1.84 - HZ, 1, 1.08, 0.9, 12, 10));
      head.add(sp(0.038, glint, s * 0.25, 1.52 - HY, 1.93 - HZ, 1, 1, 1, 6, 5));
      for (let k = 0; k < 3; k++) {
        head.add(bx(0.022, 0.022, 0.34, std(0x3a322d, 0.7), s * 0.30, 1.19 - HY - k * 0.045, 1.92 - HZ, (k - 1) * 0.08, s * 0.28, 0));
      }
    }

    // Signature blonde & pastel multicolor dreadlock wig crowning the seal's head (0:00!)
    const wigColors = [0xd8c69a, 0xcab688, 0xd8a8b8, 0x9ec4d4, 0xe2d0a8, 0xbfa884];
    const wigMats = wigColors.map((c) => std(c, 0.84, 0.02));
    head.add(sp(0.42, wigMats[0], 0, 1.80 - HY, 1.32 - HZ, 1.05, 0.45, 1.0, 12, 8));
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      const sinA = Math.sin(a);
      const cosA = Math.cos(a);
      const len = 0.56 + (i % 3) * 0.12;
      const loc = cyl(
        0.042,
        0.036,
        len,
        7,
        wigMats[i % wigMats.length],
        cosA * 0.44,
        1.82 - HY - len * 0.45,
        1.32 - HZ + sinA * 0.40,
        sinA * 0.38,
        0,
        -cosA * 0.40,
      );
      head.add(loc);
    }
    // Front hanging dread bangs over forehead
    for (const bxOff of [-0.22, -0.11, 0, 0.11, 0.22]) {
      head.add(cyl(0.04, 0.035, 0.42, 7, wigMats[Math.abs(Math.round(bxOff * 20)) % wigMats.length], bxOff, 1.66 - HY, 1.72 - HZ, 0.26, 0, -bxOff * 0.25));
    }

    // Braided leather reins stretching from seal collar toward rider hands (0:00)
    const reinMat = std(0x6e543a, 0.78, 0.04);
    for (const s of [-1, 1]) {
      g.add(cyl(0.025, 0.025, 1.15, 6, reinMat, s * 0.38, 1.48, 0.92, -0.92, s * 0.12, 0));
    }

    // Underground saddle pad + chrome hardware trim + twin neon-red rear thrusters
    g.add(bx(1.16, 0.13, 0.96, chromeDark, 0, 1.44, -0.15));
    g.add(bx(1.22, 0.045, 1.02, chromeSilver, 0, 1.40, -0.15));
    g.add(bx(0.84, 0.06, 0.07, neonRed, 0, 1.50, -0.66));
    for (const s of [-1, 1]) {
      g.add(cyl(0.10, 0.085, 0.64, 10, chromeSilver, s * 0.44, 1.12, -1.16, Math.PI * 0.44, 0, 0));
      g.add(cyl(0.082, 0.082, 0.07, 10, neonRed, s * 0.44, 1.17, -1.48, Math.PI * 0.44, 0, 0));
    }

    // Paddle front flippers
    for (const s of [-1, 1]) {
      const l = new THREE.Group();
      l.position.set(s * 0.94, 0.46, 0.68);
      const blade = cyl(0.19, 0.30, 0.98, 10, flipperMat, s * 0.18, 0, 0.16, Math.PI / 2, 0, -s * 0.25);
      blade.scale.set(1.25, 1, 0.24);
      l.add(blade);
      l.rotation.z = s * 0.18;
      g.add(l);
      legs.push(l);
    }
    return { group: g, legs, head, tail, seat: 1.48, rz: -0.18, pose: 'ride', amp: 0.5 };
  }

  if (key === 'boar') {
    const g = new THREE.Group();
    const b = colorOverride
      ? std(colorOverride, 0.84, 0.02)
      : std(0xffffff, 0.84, 0.02, textures?.boarFur);
    const darkFur = std(0x2d1e15, 0.86, 0.02);
    const d = std(0x241811, 0.84, 0.02);
    const gold = std(0xe8b93c, 0.22, 0.85);
    const legs: THREE.Group[] = [];

    // Muscular furry boar torso + massive shoulder hump (0:01)
    g.add(sp(1.0, b, 0, 1.55, 0, 1.02, 0.88, 1.56, 18, 12));
    g.add(sp(0.86, b, 0, 1.78, 1.15, 0.98, 0.98, 1.02, 16, 12));

    // Articulated boar head pivoted at shoulders
    const head = new THREE.Group();
    const HY = 1.56;
    const HZ = 1.48;
    head.position.set(0, HY, HZ);
    g.add(head);

    head.add(sp(0.70, darkFur, 0, 1.50 - HY, 1.88 - HZ, 1.0, 0.94, 1.06, 16, 12));

    // Tapered snout + ridged flat nose disk + nostrils
    head.add(cyl(0.26, 0.36, 0.62, 14, darkFur, 0, 1.42 - HY, 2.32 - HZ, Math.PI * 0.48, 0, 0));
    head.add(cyl(0.24, 0.24, 0.10, 14, std(0x8e6b58, 0.7), 0, 1.40 - HY, 2.62 - HZ, Math.PI / 2, 0, 0));
    for (const s of [-1, 1]) {
      head.add(sp(0.055, std(0x160e0b, 0.3), s * 0.09, 1.41 - HY, 2.67 - HZ, 1, 1.2, 0.6, 8, 6));
    }

    // Snarling tooth grin + huge curved ivory tusks + fierce yellow eyes + swept ears
    const ivory = std(0xf4ecd8, 0.35, 0.05);
    for (const s of [-1, 1]) {
      const tusk = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.068, 9, 16, Math.PI * 0.74), ivory);
      tusk.position.set(s * 0.32, 1.46 - HY, 2.36 - HZ);
      tusk.rotation.set(0.3, s * 0.45, s > 0 ? 0.4 : Math.PI - 0.4);
      head.add(tusk);
      for (let t = 0; t < 3; t++) {
        const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.14, 6), ivory);
        tooth.position.set(s * (0.09 + t * 0.08), 1.31 - HY, 2.50 - HZ - t * 0.08);
        head.add(tooth);
      }
      head.add(bx(0.14, 0.08, 0.06, new THREE.MeshBasicMaterial({ color: 0xffe46b }), s * 0.32, 1.80 - HY, 2.18 - HZ, 0, 0, -s * 0.24));
      head.add(bx(0.18, 0.04, 0.08, darkFur, s * 0.32, 1.87 - HY, 2.18 - HZ, 0, 0, -s * 0.34));
      head.add(bx(0.22, 0.44, 0.12, darkFur, s * 0.48, 2.15 - HY, 1.72 - HZ, -0.2, 0, -s * 0.25));
    }

    // Bristled spiky dorsal spine ridge & studded armor saddle
    for (let i = 0; i < 7; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.50, 6), darkFur);
      spike.position.set(0, 2.32 + Math.sin((i / 6) * Math.PI) * 0.14, -0.65 + i * 0.34);
      spike.rotation.x = -0.32;
      g.add(spike);
    }

    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.08, 8, 18), std(0x241610, 0.6));
    collar.scale.set(0.95, 1.02, 1);
    collar.position.set(0, 1.58, 1.15);
    g.add(collar);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      g.add(sp(0.085, gold, Math.cos(a) * 0.82, 1.58 + Math.sin(a) * 0.86, 1.15, 1, 1, 1, 8, 6));
    }

    g.add(bx(1.14, 0.16, 0.94, chromeDark, 0, 2.32, -0.08));
    g.add(bx(1.18, 0.06, 0.98, chromeSilver, 0, 2.27, -0.08));
    for (const s of [-1, 1]) {
      g.add(cyl(0.16, 0.16, 0.65, 10, chromeDark, s * 0.58, 2.02, -0.82, Math.PI * 0.42, 0, 0));
      g.add(cyl(0.11, 0.14, 0.16, 10, chromeSilver, s * 0.58, 1.92, -1.16, Math.PI * 0.42, 0, 0));
      g.add(cyl(0.08, 0.08, 0.06, 10, neonRed, s * 0.58, 1.90, -1.24, Math.PI * 0.42, 0, 0));
    }

    const hoofCoords: Array<[number, number]> = [
      [-0.56, 0.95],
      [0.56, 0.95],
      [-0.56, -0.95],
      [0.56, -0.95],
    ];
    for (const [x, z] of hoofCoords) {
      const l = new THREE.Group();
      l.position.set(x, 1.04, z);
      l.add(cyl(0.22, 0.16, 0.52, 10, b, 0, -0.24, 0));
      l.add(cyl(0.15, 0.13, 0.48, 10, d, 0, -0.68, 0.03));
      l.add(cyl(0.18, 0.21, 0.16, 10, std(0x161214, 0.4), 0, -0.94, 0.05));
      g.add(l);
      legs.push(l);
    }
    return { group: g, legs, head, seat: 2.38, rz: -0.1, pose: 'ride', amp: 0.8 };
  }

  if (key === 'moose') {
    const g = new THREE.Group();
    const b = colorOverride
      ? std(colorOverride, 0.82, 0.02)
      : std(0xffffff, 0.82, 0.02, textures?.mooseFur);
    const dark = std(0x2e211a, 0.84, 0.02);
    const antlerMat = std(0xd8c6a0, 0.56, 0.04);
    const legs: THREE.Group[] = [];

    // Barrel body, high shoulder withers, throat dewlap & thick neck (0:04)
    g.add(sp(1.0, b, 0, 2.52, 0, 0.92, 0.95, 1.65, 18, 14));
    g.add(sp(0.76, dark, 0, 2.92, 1.15, 0.92, 0.98, 0.95, 14, 10));
    g.add(cyl(0.34, 0.52, 1.18, 12, b, 0, 3.22, 1.48, 0.52, 0, 0));
    g.add(sp(0.20, dark, 0, 2.86, 1.88, 0.65, 1.35, 0.8, 10, 8));

    // Articulated moose head + antlers pivoted at top of neck
    const head = new THREE.Group();
    const HY = 3.30;
    const HZ = 1.62;
    head.position.set(0, HY, HZ);
    g.add(head);

    // Bulbous moose muzzle + dark nostrils + expressive ears
    head.add(sp(0.42, dark, 0, 3.56 - HY, 1.98 - HZ, 0.95, 0.95, 1.15, 14, 10));
    head.add(cyl(0.28, 0.34, 0.72, 12, dark, 0, 3.44 - HY, 2.38 - HZ, Math.PI * 0.48, 0, 0));
    head.add(sp(0.30, std(0x1f1511, 0.65), 0, 3.36 - HY, 2.74 - HZ, 1.05, 0.82, 0.95, 12, 10));

    // Broad sculpted palmate antler blade using beveled ExtrudeGeometry
    const palmShape = new THREE.Shape();
    palmShape.moveTo(0, -0.35);
    palmShape.quadraticCurveTo(0.48, -0.45, 0.82, -0.15);
    palmShape.quadraticCurveTo(0.95, 0.25, 0.55, 0.55);
    palmShape.quadraticCurveTo(0.15, 0.62, -0.15, 0.25);
    palmShape.closePath();
    const palmGeo = new THREE.ExtrudeGeometry(palmShape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 2,
    });

    for (const s of [-1, 1]) {
      head.add(sp(0.08, std(0x050505, 0.12), s * 0.28, 3.72 - HY, 2.26 - HZ, 1, 1, 0.8, 10, 8));
      head.add(sp(0.028, new THREE.MeshBasicMaterial({ color: 0xffffff }), s * 0.27, 3.75 - HY, 2.32 - HZ, 1, 1, 1, 6, 5));
      head.add(cyl(0.07, 0.11, 0.44, 8, dark, s * 0.38, 3.92 - HY, 1.72 - HZ, -0.35, 0, -s * 0.6));

      const beam = cyl(0.085, 0.115, 0.82, 9, antlerMat, s * 0.46, 4.02 - HY, 1.76 - HZ, 0, 0, -s * 1.18);
      head.add(beam);

      const palm = new THREE.Mesh(palmGeo, antlerMat);
      palm.position.set(s * 0.86, 4.24 - HY, 1.82 - HZ);
      palm.rotation.set(-Math.PI * 0.38, s * 0.35, s > 0 ? 0.15 : Math.PI - 0.15);
      palm.scale.set(1.15, 1.15, 1);
      head.add(palm);

      for (let k = 0; k < 6; k++) {
        const tz = 1.32 - HZ + k * 0.25;
        const tx = s * (1.28 + Math.sin((k / 5) * Math.PI) * 0.42);
        const tine = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.62, 7), antlerMat);
        tine.position.set(tx, 4.50 - HY + k * 0.04, tz);
        tine.rotation.set(0.28 - k * 0.1, 0, -s * 0.38);
        head.add(tine);
      }
    }

    // Bridle, reins & saddle pad
    g.add(bx(1.12, 0.15, 1.05, chromeDark, 0, 3.38, -0.1));
    g.add(bx(1.16, 0.055, 1.10, chromeSilver, 0, 3.33, -0.1));
    g.add(bx(0.76, 0.05, 0.07, neonRed, 0, 3.40, -0.64));
    head.add(bx(0.58, 0.08, 0.58, std(0x4e2b16, 0.72), 0, 3.42 - HY, 2.38 - HZ));

    const legCoords: Array<[number, number]> = [
      [-0.46, 1.0],
      [0.46, 1.0],
      [-0.46, -1.0],
      [0.46, -1.0],
    ];
    for (const [x, z] of legCoords) {
      const l = new THREE.Group();
      l.position.set(x, 1.92, z);
      l.add(cyl(0.18, 0.12, 0.95, 10, b, 0, -0.46, 0));
      l.add(sp(0.125, dark, 0, -0.95, 0.02, 1, 1, 1, 10, 8));
      l.add(cyl(0.11, 0.095, 0.88, 10, dark, 0, -1.40, 0));
      l.add(cyl(0.13, 0.16, 0.14, 10, std(0x161210, 0.4), 0, -1.86, 0.04));
      g.add(l);
      legs.push(l);
    }
    return { group: g, legs, head, seat: 3.44, rz: -0.1, pose: 'ride', amp: 0.9 };
  }

  if (key === 'scooter') {
    const g = new THREE.Group();
    const dk = colorOverride ? std(colorOverride, 0.45, 0.65) : std(0x282a30, 0.42, 0.68);
    const alloy = chromeSilver;
    const redCable = std(0xe02828, 0.35, 0.25);
    const legs: THREE.Group[] = [];
    const wheels: THREE.Mesh[] = [];

    // Sleek matte charcoal Xiaomi M365 style e-scooter deck + grip pad (0:03)
    g.add(bx(0.58, 0.13, 1.76, dk, 0, 0.40, 0));
    g.add(bx(0.48, 0.035, 1.54, std(0x121215, 0.9, 0.02), 0, 0.48, -0.02));
    for (const s of [-1, 1]) {
      g.add(bx(0.035, 0.04, 1.58, redCable, s * 0.29, 0.40, 0));
    }

    // Articulated front steering column + handlebar + front wheel
    const steerFork = new THREE.Group();
    const SY = 0.34;
    const SZ = 0.98;
    steerFork.position.set(0, SY, SZ);
    g.add(steerFork);

    steerFork.add(cyl(0.062, 0.072, 1.48, 12, dk, 0, 1.12 - SY, 0.92 - SZ, -0.22, 0, 0));
    steerFork.add(cyl(0.095, 0.095, 0.24, 12, alloy, 0, 0.68 - SY, 1.02 - SZ, -0.22, 0, 0));
    const cable = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.018, 6, 12), redCable);
    cable.position.set(-0.04, 1.55 - SY, 0.84 - SZ);
    cable.rotation.set(0.4, 0.3, 0);
    steerFork.add(cable);

    steerFork.add(bx(0.20, 0.11, 0.14, chromeDark, 0, 1.84 - SY, 0.78 - SZ, -0.25, 0, 0));
    steerFork.add(bx(0.12, 0.05, 0.04, neonRed, 0, 1.86 - SY, 0.72 - SZ, -0.25, 0, 0));
    steerFork.add(cyl(0.038, 0.038, 1.16, 10, dk, 0, 1.82 - SY, 0.78 - SZ, 0, 0, Math.PI / 2));
    for (const s of [-1, 1]) {
      steerFork.add(cyl(0.055, 0.055, 0.24, 10, std(0x18181c, 0.7), s * 0.48, 1.82 - SY, 0.78 - SZ, 0, 0, Math.PI / 2));
      steerFork.add(bx(0.12, 0.028, 0.07, alloy, s * 0.36, 1.79 - SY, 0.84 - SZ, 0, s * 0.2, 0));
    }
    // Glowing front circular LED headlight
    steerFork.add(sp(0.11, new THREE.MeshBasicMaterial({ color: 0xfff8dc }), 0, 1.66 - SY, 0.89 - SZ, 1, 1, 0.7, 10, 8));

    // Front wheel (attached to steerFork)
    const fw = cyl(0.34, 0.34, 0.16, 16, std(0x16161a, 0.85, 0.05), 0, 0, 0, 0, 0, Math.PI / 2);
    fw.add(cyl(0.22, 0.22, 0.165, 12, redCable, 0, 0, 0));
    fw.add(cyl(0.17, 0.17, 0.172, 12, alloy, 0, 0, 0));
    fw.add(cyl(0.10, 0.10, 0.18, 10, chromeDark, 0, 0, 0));
    steerFork.add(fw);
    wheels.push(fw);

    // Rear mudguard + neon red LED brake light
    const fender = new THREE.Mesh(
      new THREE.CylinderGeometry(0.38, 0.38, 0.22, 12, 1, true, -0.4, Math.PI * 0.7),
      dk,
    );
    fender.rotation.z = Math.PI / 2;
    fender.position.set(0, 0.32, -0.85);
    g.add(fender);
    g.add(bx(0.18, 0.07, 0.10, neonRed, 0, 0.56, -0.92));

    // Rear wheel
    const rw = cyl(0.34, 0.34, 0.16, 16, std(0x16161a, 0.85, 0.05), 0, 0.34, -0.85, 0, 0, Math.PI / 2);
    rw.add(cyl(0.22, 0.22, 0.165, 12, redCable, 0, 0, 0));
    rw.add(cyl(0.17, 0.17, 0.172, 12, alloy, 0, 0, 0));
    rw.add(cyl(0.10, 0.10, 0.18, 10, chromeDark, 0, 0, 0));
    g.add(rw);
    wheels.push(rw);

    return { group: g, legs, wheels, steerFork, seat: 0.5, rz: 0, pose: 'stand', amp: 0 };
  }

  // moto (Underground Chrome E-moto)
  const g = new THREE.Group();
  const dk = colorOverride ? std(colorOverride, 0.35, 0.75) : chromeDark;
  const chrome = chromeSilver;
  const legs: THREE.Group[] = [];
  const wheels: THREE.Mesh[] = [];

  g.add(bx(0.70, 0.58, 1.54, dk, 0, 0.86, -0.05));
  g.add(sp(0.46, chrome, 0, 1.38, 0.38, 0.92, 0.65, 1.35, 14, 10));
  g.add(bx(0.56, 0.20, 1.15, std(0x141418, 0.7), 0, 1.28, -0.35, -0.08, 0, 0));
  g.add(bx(0.54, 0.22, 0.68, chrome, 0, 1.36, -0.92, 0.22, 0, 0));
  for (const s of [-1, 1]) {
    g.add(bx(0.10, 0.34, 0.95, chrome, s * 0.38, 1.05, 0.25, -0.18, 0, 0));
    g.add(bx(0.06, 0.08, 0.72, neonRed, s * 0.41, 1.08, 0.22, -0.18, 0, 0));
    g.add(cyl(0.10, 0.08, 0.88, 10, chrome, s * 0.28, 0.96, -1.08, Math.PI * 0.38, 0, 0));
    g.add(cyl(0.072, 0.072, 0.09, 10, neonRed, s * 0.28, 1.13, -1.48, Math.PI * 0.38, 0, 0));
    g.add(bx(0.14, 0.10, 0.34, neonRed, s * 0.20, 1.32, -1.24));
  }

  // Articulated front steering forks, cowl, handlebars & front wheel
  const steerFork = new THREE.Group();
  const MY = 0.56;
  const MZ = 1.14;
  steerFork.position.set(0, MY, MZ);
  g.add(steerFork);

  for (const s of [-1, 1]) {
    steerFork.add(cyl(0.065, 0.055, 1.36, 10, chrome, s * 0.24, 1.24 - MY, 0.92 - MZ, -0.34, 0, 0));
    steerFork.add(sp(0.15, new THREE.MeshBasicMaterial({ color: 0xf4fbff }), s * 0.19, 1.56 - MY, 1.24 - MZ, 1, 1, 0.7, 10, 8));
    steerFork.add(cyl(0.065, 0.065, 0.26, 10, neonRed, s * 0.56, 1.86 - MY, 0.78 - MZ, 0, 0, Math.PI / 2));
  }
  steerFork.add(sp(0.42, dk, 0, 1.56 - MY, 0.98 - MZ, 0.92, 0.76, 1.1, 12, 10));
  steerFork.add(bx(0.44, 0.30, 0.08, std(0x0d0f16, 0.18, 0.5), 0, 1.82 - MY, 0.98 - MZ, -0.68, 0, 0));
  steerFork.add(cyl(0.045, 0.045, 1.32, 10, chrome, 0, 1.86 - MY, 0.78 - MZ, 0, 0, Math.PI / 2));

  const fw = cyl(0.56, 0.56, 0.38, 16, std(0x141418, 0.85, 0.05), 0, 0, 0, 0, 0, Math.PI / 2);
  fw.add(cyl(0.32, 0.32, 0.40, 12, chrome, 0, 0, 0));
  fw.add(cyl(0.18, 0.18, 0.42, 10, neonRed, 0, 0, 0));
  for (let spk = 0; spk < 3; spk++) {
    fw.add(bx(0.08, 0.41, 0.54, chrome, 0, 0, 0, 0, (spk / 3) * Math.PI, 0));
  }
  steerFork.add(fw);
  wheels.push(fw);

  const rw = cyl(0.56, 0.56, 0.38, 16, std(0x141418, 0.85, 0.05), 0, 0.56, -1.02, 0, 0, Math.PI / 2);
  rw.add(cyl(0.32, 0.32, 0.40, 12, chrome, 0, 0, 0));
  rw.add(cyl(0.18, 0.18, 0.42, 10, neonRed, 0, 0, 0));
  for (let spk = 0; spk < 3; spk++) {
    rw.add(bx(0.08, 0.41, 0.54, chrome, 0, 0, 0, 0, (spk / 3) * Math.PI, 0));
  }
  g.add(rw);
  wheels.push(rw);

  return { group: g, legs, wheels, steerFork, seat: 1.24, rz: -0.2, pose: 'ride', amp: 0 };
}

export function createRidersCatalog(textures: ProceduralTextures): RiderDef[] {
  return [
    {
      name: 'Bleood',
      top: 0xf4f2ec,
      frontMap: textures.groveTee,
      skin: 0x5b3a24,
      hair: 'dreads',
      hairC: 0xd6d0be,
      sleeve: 0xf4f2ec,
      shortSleeve: true,
      watchWrist: 'left',
      beltBuckle: true,
      pants: 0x6a492c,
      shoe: 0x9c754d,
    },
    { name: 'Tito', top: 0xe8742a, skin: 0x8d5a3b, hair: 'afro', pants: 0x232329, shoe: 0xd8462c },
    { name: 'Maru', top: 0x2b6f77, skin: 0xe0b08a, hair: 'cap', hairC: 0xc43a3a, pants: 0x3a4a5a, shoe: 0x222630 },
    { name: 'Kiko', map: textures.leo, top: 0xd99a3a, skin: 0x6b4228, hair: 'braids', sleeve: 0xd99a3a, pants: 0x1a1a1e, shoe: 0x1e1b20 },
    { name: 'Nuri', map: textures.hoodieGrey, top: 0xbebbb8, skin: 0x7a4e33, hair: 'curly', sleeve: 0xbebbb8, pants: 0x1b1b20, shoe: 0xf0eee8 },
    { name: 'Bruno', map: textures.flameTee, top: 0x161519, skin: 0xecc4a0, hair: 'long', hairC: 0x4e321e, pants: 0x24262c, shoe: 0xbec0c4 },
    { name: 'Lola', map: textures.stripe, top: 0x3d5fc4, skin: 0x3f2a1c, hair: 'bald', sleeve: 0x3d5fc4, pants: 0x3d5fc4, shoe: 0xf0ede6 },
  ];
}

export interface RacerModel {
  root: THREE.Group;
  tilt: THREE.Group;
  mount: MountModel;
  human: HumanModel;
  shadow: THREE.Mesh;
  aura: THREE.Sprite;
  updateRig?: (state: RacerRigState) => void;
  disposeExtra?: () => void;
}

export function buildRacerModel(
  riderDef: RiderDef,
  mountKey: MountKey,
  mcol: number,
  glowTexture: THREE.Texture,
  rng: () => number,
  textures?: ProceduralTextures,
): RacerModel {
  const root = new THREE.Group();
  const tilt = new THREE.Group();
  root.add(tilt);

  const mount = makeMount(mountKey, mcol, rng, textures);
  tilt.add(mount.group);

  const human = makeHuman(riderDef);
  const hg = human.group;
  const baseBodyPitch = mount.pose === 'ride' ? 0.1 : 0.18;
  const baseArmX = mount.pose === 'ride' ? -1.0 : -1.15;

  if (mount.pose === 'ride') {
    hg.position.set(0, mount.seat - 0.6, mount.rz);
    human.legs.forEach((l, i) => {
      l.rotation.x = -1.25;
      l.rotation.z = (i ? -1 : 1) * 0.38;
    });
    human.arms.forEach((a) => {
      a.rotation.x = baseArmX;
    });
    human.upperBody.rotation.x = baseBodyPitch;
  } else {
    hg.position.set(0, 0.65, -0.2);
    human.legs.forEach((l, i) => {
      l.rotation.z = (i ? -1 : 1) * 0.1;
    });
    human.arms.forEach((a) => {
      a.rotation.x = baseArmX;
    });
    human.upperBody.rotation.x = baseBodyPitch;
  }
  tilt.add(hg);

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1.7, 14),
    new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.13;
  shadow.scale.set(0.9, 1.5, 1);
  root.add(shadow);

  const aura = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: MOUNT_AURA[mountKey] || 0xffa030,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      fog: false,
    }),
  );
  aura.scale.set(8, 8, 1);
  aura.position.y = 2.2;
  aura.visible = false;
  root.add(aura);

  let sSteer = 0;
  let sBoost = 0;
  let sCheer = 0;
  let sSpin = 0;
  let sRev = 0;
  let sSpeed = 0;

  const updateRig = (state: RacerRigState): void => {
    const kSlow = 1 - Math.exp(-8 * state.dt);
    const kFast = 1 - Math.exp(-13 * state.dt);

    const targetSteer = state.showcase ? 0 : state.steer;
    sSteer += (targetSteer - sSteer) * kFast;
    sBoost += ((state.boost ? 1 : 0) - sBoost) * kSlow;
    sCheer += ((state.finished ? 1 : 0) - sCheer) * (1 - Math.exp(-5.5 * state.dt));
    sSpin += (((state.spin ?? 0) > 0 ? 1 : 0) - sSpin) * kFast;
    sRev += ((state.revving ? 1 : 0) - sRev) * kFast;
    sSpeed += (state.speedNorm - sSpeed) * kSlow;

    const el = state.elapsed;
    if (state.showcase) {
      // Lively idle breathing + confident gaze scan + slight rein grip rhythm
      const breathe = Math.sin(el * 2.4) * 0.045;
      const gazeY = Math.sin(el * 1.15) * 0.22;
      const gazeX = Math.sin(el * 2.1 + 0.7) * 0.05;
      human.upperBody.rotation.set(baseBodyPitch + breathe, Math.sin(el * 1.15) * 0.06, Math.sin(el * 1.6) * 0.03);
      human.head.rotation.set(-0.04 + gazeX, gazeY, Math.sin(el * 1.3) * 0.05);
      human.arms.forEach((a, i) => {
        const side = i === 0 ? -1 : 1;
        a.rotation.set(baseArmX + Math.sin(el * 2.4 + i) * 0.05, side * 0.08, side * 0.06);
      });
      return;
    }

    const driftGain = state.drift ? 1.28 : 1.0;
    const bounce = Math.sin(el * (6.5 + sSpeed * 7.5)) * 0.032 * (0.25 + sSpeed * 0.75);
    const revShake = sRev > 0.02 ? Math.sin(el * 42) * 0.028 * sRev : 0;
    const cheerWave = Math.sin(el * 9.5);

    // Upper torso leans into corners, tucks on turbo, and bounces on celebration
    const torsoX =
      baseBodyPitch +
      bounce +
      sBoost * 0.26 +
      sRev * 0.09 +
      revShake -
      sCheer * (0.14 + Math.abs(cheerWave) * 0.08);
    const torsoY = sSteer * 0.18 * driftGain + sCheer * Math.sin(el * 4.5) * 0.14;
    const torsoZ = -sSteer * 0.24 * driftGain;
    human.upperBody.rotation.set(torsoX, torsoY, torsoZ);

    // Head looks into corners, pitches up to stay forward during turbo tuck, or cheers to crowd
    const headX =
      -sBoost * 0.22 -
      sCheer * (0.12 + cheerWave * 0.1) +
      (sSpin > 0.1 ? Math.sin(el * 26) * 0.18 * sSpin : 0);
    const headY = sSteer * 0.44 * driftGain + sCheer * Math.sin(el * 4.2) * 0.38;
    const headZ = -sSteer * 0.12 * driftGain;
    human.head.rotation.set(headX, headY, headZ);

    // Arms steer handlebars/reins, flare out during spin-out, and pump overhead on finish
    human.arms.forEach((arm, i) => {
      const side = i === 0 ? -1 : 1;
      const steerArm = side * sSteer * 0.28 * driftGain;
      const raceX = baseArmX + steerArm + sBoost * -0.18 + revShake * 1.4;
      const spinX = -2.15 + Math.sin(el * 22 + i * 2.2) * 0.35;
      const cheerX = -2.58 + Math.sin(el * 10 + i * 1.1) * 0.38;

      let targetX = raceX;
      let targetY = sSteer * 0.22;
      let targetZ = side * 0.05;

      if (sSpin > 0.01) {
        targetX = targetX * (1 - sSpin) + spinX * sSpin;
        targetZ = targetZ * (1 - sSpin) + side * 0.65 * sSpin;
      }
      if (sCheer > 0.01) {
        targetX = targetX * (1 - sCheer) + cheerX * sCheer;
        targetZ = targetZ * (1 - sCheer) + side * 0.46 * sCheer;
        targetY = targetY * (1 - sCheer) + side * 0.18 * sCheer;
      }
      arm.rotation.set(targetX, targetY, targetZ);
    });
  };

  return { root, tilt, mount, human, shadow, aura, updateRig };
}

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const helper = obj as THREE.SkeletonHelper;
    if (helper.isSkeletonHelper) {
      helper.dispose();
      return;
    }
    if (obj.userData?.sharedGlbClone) {
      return;
    }
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = (mesh as { material?: THREE.Material | THREE.Material[] }).material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => m.dispose());
    } else if (mat) {
      mat.dispose();
    }
  });
}
