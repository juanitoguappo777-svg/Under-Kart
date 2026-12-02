import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { makeMount, MOUNT_AURA, type RacerModel, type RacerRigState } from './models';
import type { ProceduralTextures } from './textures';
import type { GlbFitOptions, MountKey } from './types';

export type HumanoidBoneSlot =
  | 'hips'
  | 'spine'
  | 'head'
  | 'leftUpLeg'
  | 'leftLeg'
  | 'rightUpLeg'
  | 'rightLeg'
  | 'leftArm'
  | 'leftForeArm'
  | 'rightArm'
  | 'rightForeArm';

export interface CustomGlbAsset {
  fileName: string;
  displayName: string;
  template: THREE.Group;
  animations: THREE.AnimationClip[];
  autoRigged: boolean;
  boneCount: number;
  tPoseFactor: number;
}

const TARGET_HEIGHT = 2.35;

const BONE_PATTERNS: Record<HumanoidBoneSlot, RegExp[]> = {
  hips: [/^hips?$/i, /^pelvis$/i, /^root$/i, /mixamorig.*hips/i, /^bip0*1$/i],
  spine: [/spine2/i, /spine1/i, /chest/i, /upper.?chest/i, /^spine$/i, /torso/i],
  head: [/^head$/i, /mixamorig.*head$/i, /head_?top/i],
  leftUpLeg: [/l(eft)?[._\-\s]*(up[._\-\s]*leg|thigh|hip)/i, /thigh[._\-\s]*l$/i, /up[._\-\s]*leg[._\-\s]*l$/i],
  leftLeg: [/l(eft)?[._\-\s]*(leg|calf|shin|knee)/i, /(shin|calf|leg)[._\-\s]*l$/i],
  rightUpLeg: [/r(ight)?[._\-\s]*(up[._\-\s]*leg|thigh|hip)/i, /thigh[._\-\s]*r$/i, /up[._\-\s]*leg[._\-\s]*r$/i],
  rightLeg: [/r(ight)?[._\-\s]*(leg|calf|shin|knee)/i, /(shin|calf|leg)[._\-\s]*r$/i],
  leftArm: [/l(eft)?[._\-\s]*(upper[._\-\s]*arm|shoulder|arm)$/i, /(upper.?arm|arm)[._\-\s]*l$/i],
  leftForeArm: [/l(eft)?[._\-\s]*(fore[._\-\s]*arm|lower[._\-\s]*arm|elbow)/i, /(fore.?arm|lower.?arm)[._\-\s]*l$/i],
  rightArm: [/r(ight)?[._\-\s]*(upper[._\-\s]*arm|shoulder|arm)$/i, /(upper.?arm|arm)[._\-\s]*r$/i],
  rightForeArm: [/r(ight)?[._\-\s]*(fore[._\-\s]*arm|lower[._\-\s]*arm|elbow)/i, /(fore.?arm|lower.?arm)[._\-\s]*r$/i],
};

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function cleanDisplayName(fileName: string): string {
  const base = fileName.replace(/\.(glb|gltf)$/i, '').replace(/[_-]+/g, ' ').trim();
  if (!base) return 'Mi GLB';
  return base.slice(0, 18);
}

function cloneMaterialClean(mat: THREE.Material): THREE.Material {
  const std = mat as THREE.MeshStandardMaterial;
  if (std.isMeshStandardMaterial) {
    const isHair = /hair|dread|brow|lash|eyelash/i.test(mat.name);
    return new THREE.MeshLambertMaterial({
      color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
      map: std.map ?? null,
      alphaMap: isHair ? (std.alphaMap ?? null) : null,
      transparent: isHair ? std.transparent : false,
      opacity: std.opacity,
      alphaTest: isHair ? (std.alphaTest || 0.1) : 0,
      depthWrite: true,
      side: THREE.DoubleSide,
      vertexColors: std.vertexColors,
    });
  }
  const cloned = mat.clone();
  cloned.side = THREE.DoubleSide;
  return cloned;
}

function bakeAndAutoRig(sourceScene: THREE.Object3D): {
  template: THREE.Group;
  boneCount: number;
  tPoseFactor: number;
} {
  sourceScene.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(sourceScene);
  if (rawBox.isEmpty()) {
    throw new Error('El archivo GLB no contiene mallas 3D visibles.');
  }

  const rawSize = new THREE.Vector3();
  const rawCenter = new THREE.Vector3();
  rawBox.getSize(rawSize);
  rawBox.getCenter(rawCenter);

  const safeH = Math.max(0.001, rawSize.y);
  const scale = TARGET_HEIGHT / safeH;

  // Bake meshes into normalized character space: height = 2.35, center X/Z = 0, bottom y = 0
  const normMatrix = new THREE.Matrix4().makeTranslation(
    -rawCenter.x * scale,
    -rawBox.min.y * scale,
    -rawCenter.z * scale,
  );
  normMatrix.multiply(new THREE.Matrix4().makeScale(scale, scale, scale));

  interface BakedEntry {
    geometry: THREE.BufferGeometry;
    material: THREE.Material | THREE.Material[];
    name: string;
  }

  const bakedEntries: BakedEntry[] = [];
  const axBins = new Int32Array(12);

  const worldMat = new THREE.Matrix4();
  const vPos = new THREE.Vector3();

  sourceScene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;

    const geom = mesh.geometry.clone();
    worldMat.multiplyMatrices(normMatrix, mesh.matrixWorld);
    geom.applyMatrix4(worldMat);
    if (!geom.attributes.normal) {
      geom.computeVertexNormals();
    }

    const posAttr = geom.attributes.position;
    if (!posAttr || posAttr.count === 0) {
      geom.dispose();
      return;
    }

    for (let i = 0; i < posAttr.count; i++) {
      vPos.fromBufferAttribute(posAttr, i);
      if (vPos.y >= 0.85 && vPos.y <= 1.28) {
        const ax = Math.abs(vPos.x);
        if (ax < 0.6) {
          const bin = Math.min(11, Math.floor(ax / 0.05));
          axBins[bin]++;
        }
      }
    }

    const mat = Array.isArray(mesh.material)
      ? mesh.material.map(cloneMaterialClean)
      : cloneMaterialClean(mesh.material || new THREE.MeshLambertMaterial({ color: 0xcccccc }));

    bakedEntries.push({
      geometry: geom,
      material: mat,
      name: mesh.name || 'part',
    });
  });

  if (bakedEntries.length === 0) {
    throw new Error('No se encontraron mallas válidas dentro del GLB.');
  }

  // Detect exact torso-to-arm gap between ax = 0.15 and 0.35 (for arms-down / A-pose humanoids)
  let torsoHalfW = 0.255;
  let minBin = 5; // 0.25..0.30
  let minCount = Infinity;
  for (let b = 3; b <= 6; b++) {
    if (axBins[b] < minCount) {
      minCount = axBins[b];
      minBin = b;
    }
  }
  const hasOuterArms = axBins[6] + axBins[7] + axBins[8] > 10;
  if (hasOuterArms && minCount < axBins[minBin - 1] * 0.65) {
    torsoHalfW = (minBin + 0.35) * 0.05;
  } else {
    // T-pose or tight torso fallback
    let maxInnerX = 0.22;
    for (let b = 2; b <= 5; b++) {
      if (axBins[b] > 8) maxInnerX = (b + 1) * 0.05;
    }
    torsoHalfW = Math.max(0.21, Math.min(0.28, maxInnerX));
  }

  // Measure arm posture (T-pose vs A-pose vs arms-down) from outer upper-body vertices
  let armDxSum = 0;
  let armDySum = 0;
  let armVerts = 0;
  for (const entry of bakedEntries) {
    const pos = entry.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const ax = Math.abs(x);
      if (ax > torsoHalfW * 1.15 && y >= 0.72 && y <= 1.95) {
        armDxSum += ax - torsoHalfW;
        armDySum += y - 1.62;
        armVerts++;
      }
    }
  }

  let tPoseFactor = 0.25;
  if (armVerts > 12) {
    const avgDx = armDxSum / armVerts;
    const avgDy = armDySum / armVerts;
    // atan2(avgDx, -avgDy): 0 = straight down, PI/2 = straight out T-pose
    const angFromDown = Math.atan2(Math.max(0.01, avgDx), Math.max(-0.5, -avgDy));
    tPoseFactor = Math.max(0, Math.min(1, angFromDown / (Math.PI * 0.5)));
  }

  // Build 11-bone humanoid skeleton
  // 0: Hips, 1: Spine, 2: Head, 3: LeftUpLeg, 4: LeftLeg, 5: RightUpLeg, 6: RightLeg,
  // 7: LeftArm, 8: LeftForeArm, 9: RightArm, 10: RightForeArm
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  hips.position.set(0, 1.05, 0);

  const spine = new THREE.Bone();
  spine.name = 'Spine';
  spine.position.set(0, 0.26, 0);
  hips.add(spine);

  const head = new THREE.Bone();
  head.name = 'Head';
  head.position.set(0, 0.56, 0);
  spine.add(head);

  const leftUpLeg = new THREE.Bone();
  leftUpLeg.name = 'LeftUpLeg';
  leftUpLeg.position.set(0.16, -0.05, 0);
  hips.add(leftUpLeg);

  const leftLeg = new THREE.Bone();
  leftLeg.name = 'LeftLeg';
  leftLeg.position.set(0, -0.46, 0);
  leftUpLeg.add(leftLeg);

  const rightUpLeg = new THREE.Bone();
  rightUpLeg.name = 'RightUpLeg';
  rightUpLeg.position.set(-0.16, -0.05, 0);
  hips.add(rightUpLeg);

  const rightLeg = new THREE.Bone();
  rightLeg.name = 'RightLeg';
  rightLeg.position.set(0, -0.46, 0);
  rightUpLeg.add(rightLeg);

  const shoulderX = torsoHalfW + 0.04;
  const foreOffsetX = 0.05 + tPoseFactor * 0.25;
  const foreOffsetY = -0.28 + tPoseFactor * 0.26;

  const leftArm = new THREE.Bone();
  leftArm.name = 'LeftArm';
  leftArm.position.set(shoulderX, 0.34, 0);
  spine.add(leftArm);

  const leftForeArm = new THREE.Bone();
  leftForeArm.name = 'LeftForeArm';
  leftForeArm.position.set(foreOffsetX, foreOffsetY, 0);
  leftArm.add(leftForeArm);

  const rightArm = new THREE.Bone();
  rightArm.name = 'RightArm';
  rightArm.position.set(-shoulderX, 0.34, 0);
  spine.add(rightArm);

  const rightForeArm = new THREE.Bone();
  rightForeArm.name = 'RightForeArm';
  rightForeArm.position.set(-foreOffsetX, foreOffsetY, 0);
  rightArm.add(rightForeArm);

  const bones = [
    hips,
    spine,
    head,
    leftUpLeg,
    leftLeg,
    rightUpLeg,
    rightLeg,
    leftArm,
    leftForeArm,
    rightArm,
    rightForeArm,
  ];

  const template = new THREE.Group();
  template.add(hips);
  template.updateMatrixWorld(true);

  const skeleton = new THREE.Skeleton(bones);

  // Skin every vertex across the 11 bones in normalized character space
  const weightsArr = new Float32Array(11);
  for (const entry of bakedEntries) {
    const geom = entry.geometry;
    const pos = geom.attributes.position;
    const count = pos.count;
    const skinIndices = new Uint16Array(count * 4);
    const skinWeights = new Float32Array(count * 4);

    for (let i = 0; i < count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const ax = Math.abs(x);

      weightsArr.fill(0);

      const armBlend =
        y >= 0.68 && y <= 1.92
          ? y < 1.38
            ? smoothstep(torsoHalfW - 0.025, torsoHalfW + 0.012, ax)
            : smoothstep(torsoHalfW * 0.9, torsoHalfW * 1.15, ax)
          : 0;
      const bodyBlend = 1 - armBlend;

      if (armBlend > 0) {
        const armDist = Math.hypot(Math.max(0, ax - shoulderX), Math.max(0, 1.65 - y));
        const foreBlend = smoothstep(0.26, 0.4, armDist);
        const upperArmBlend = 1 - foreBlend;
        if (x >= 0) {
          weightsArr[7] += armBlend * upperArmBlend;
          weightsArr[8] += armBlend * foreBlend;
        } else {
          weightsArr[9] += armBlend * upperArmBlend;
          weightsArr[10] += armBlend * foreBlend;
        }
      }

      if (bodyBlend > 0) {
        if (y < 1.04) {
          // Lower body -> Hips / Left & Right UpLeg / Leg
          const hipMask = smoothstep(0.92, 1.08, y);
          const legMask = 1 - hipMask;
          const leftFrac = smoothstep(-0.04, 0.04, x);
          const rightFrac = 1 - leftFrac;
          const kneeUpper = smoothstep(0.46, 0.62, y);
          const kneeLower = 1 - kneeUpper;

          weightsArr[0] += bodyBlend * hipMask;
          weightsArr[3] += bodyBlend * legMask * leftFrac * kneeUpper;
          weightsArr[4] += bodyBlend * legMask * leftFrac * kneeLower;
          weightsArr[5] += bodyBlend * legMask * rightFrac * kneeUpper;
          weightsArr[6] += bodyBlend * legMask * rightFrac * kneeLower;
        } else {
          // Upper body -> Hips / Spine / Head
          const headBlend = smoothstep(1.72, 1.86, y);
          const hipBlend = 1 - smoothstep(0.98, 1.24, y);
          const spineBlend = Math.max(0, 1 - headBlend - hipBlend);
          weightsArr[0] += bodyBlend * hipBlend;
          weightsArr[1] += bodyBlend * spineBlend;
          weightsArr[2] += bodyBlend * headBlend;
        }
      }

      // Pick top 4 bone influences and normalize to 1.0
      const topIdx = [0, 0, 0, 0];
      const topW = [0, 0, 0, 0];
      for (let b = 0; b < 11; b++) {
        const w = weightsArr[b];
        if (w <= 0) continue;
        let minSlot = 0;
        for (let k = 1; k < 4; k++) {
          if (topW[k] < topW[minSlot]) minSlot = k;
        }
        if (w > topW[minSlot]) {
          topW[minSlot] = w;
          topIdx[minSlot] = b;
        }
      }

      const sum = topW[0] + topW[1] + topW[2] + topW[3];
      const inv = sum > 1e-6 ? 1 / sum : 1;
      for (let k = 0; k < 4; k++) {
        skinIndices[i * 4 + k] = topIdx[k];
        skinWeights[i * 4 + k] = sum > 1e-6 ? topW[k] * inv : k === 0 ? 1 : 0;
      }
    }

    geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    geom.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

    const skinnedMesh = new THREE.SkinnedMesh(geom, entry.material);
    skinnedMesh.name = entry.name;
    skinnedMesh.bind(skeleton);
    template.add(skinnedMesh);
  }

  return {
    template,
    boneCount: bones.length,
    tPoseFactor,
  };
}

function normalizePreRigged(sourceScene: THREE.Object3D): {
  template: THREE.Group;
  boneCount: number;
} {
  sourceScene.updateMatrixWorld(true);

  const box = new THREE.Box3();
  const tempBox = new THREE.Box3();
  sourceScene.traverse((obj) => {
    const sm = obj as THREE.SkinnedMesh;
    const mesh = obj as THREE.Mesh;
    if (sm.isSkinnedMesh) {
      sm.computeBoundingBox();
      if (sm.boundingBox) {
        tempBox.copy(sm.boundingBox).applyMatrix4(sm.matrixWorld);
        box.union(tempBox);
      }
    } else if (mesh.isMesh && mesh.geometry) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      if (mesh.geometry.boundingBox) {
        tempBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
        box.union(tempBox);
      }
    }
  });

  if (box.isEmpty()) {
    box.setFromObject(sourceScene);
  }

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const scale = TARGET_HEIGHT / Math.max(0.001, size.y);
  const holder = new THREE.Group();
  holder.scale.setScalar(scale);
  holder.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  holder.add(sourceScene);

  const template = new THREE.Group();
  template.add(holder);

  template.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && mesh.material) {
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(cloneMaterialClean);
      } else {
        mesh.material = cloneMaterialClean(mesh.material);
      }
    }
  });

  let boneCount = 0;
  template.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) boneCount++;
  });

  return { template, boneCount };
}

export async function loadGlbFromArrayBuffer(
  buffer: ArrayBuffer,
  fileName: string,
): Promise<CustomGlbAsset> {
  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
  loader.setDRACOLoader(draco);

  try {
    const gltf = await loader.parseAsync(buffer, '');
    let hasSkinned = false;
    gltf.scene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        hasSkinned = true;
      }
    });

    if (hasSkinned) {
      const { template, boneCount } = normalizePreRigged(gltf.scene);
      return {
        fileName,
        displayName: cleanDisplayName(fileName),
        template,
        animations: gltf.animations ?? [],
        autoRigged: false,
        boneCount,
        tPoseFactor: 0.35,
      };
    }

    const { template, boneCount, tPoseFactor } = bakeAndAutoRig(gltf.scene);
    // Clean up original unbaked scene geometries
    gltf.scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });

    return {
      fileName,
      displayName: cleanDisplayName(fileName),
      template,
      animations: gltf.animations ?? [],
      autoRigged: true,
      boneCount,
      tPoseFactor,
    };
  } finally {
    draco.dispose();
  }
}

export async function loadGlbFromUrl(
  url: string,
  fileName: string,
): Promise<CustomGlbAsset> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`No se pudo cargar ${fileName} (${res.status})`);
  }
  const buffer = await res.arrayBuffer();
  return loadGlbFromArrayBuffer(buffer, fileName);
}

function matchHumanoidBones(root: THREE.Object3D): Partial<Record<HumanoidBoneSlot, THREE.Bone>> {
  const allBones: THREE.Bone[] = [];
  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      allBones.push(obj as THREE.Bone);
    }
  });

  const matched: Partial<Record<HumanoidBoneSlot, THREE.Bone>> = {};
  const used = new Set<THREE.Bone>();

  // Exact direct match for our auto-rigged names first
  const directMap: Array<[string, HumanoidBoneSlot]> = [
    ['Hips', 'hips'],
    ['Spine', 'spine'],
    ['Head', 'head'],
    ['LeftUpLeg', 'leftUpLeg'],
    ['LeftLeg', 'leftLeg'],
    ['RightUpLeg', 'rightUpLeg'],
    ['RightLeg', 'rightLeg'],
    ['LeftArm', 'leftArm'],
    ['LeftForeArm', 'leftForeArm'],
    ['RightArm', 'rightArm'],
    ['RightForeArm', 'rightForeArm'],
  ];

  for (const [exactName, slot] of directMap) {
    const found = allBones.find((b) => b.name === exactName);
    if (found) {
      matched[slot] = found;
      used.add(found);
    }
  }

  for (const slot of Object.keys(BONE_PATTERNS) as HumanoidBoneSlot[]) {
    if (matched[slot]) continue;
    const patterns = BONE_PATTERNS[slot];
    for (const pat of patterns) {
      const found = allBones.find((b) => !used.has(b) && pat.test(b.name.replace(/^mixamorig:/i, '')));
      if (found) {
        matched[slot] = found;
        used.add(found);
        break;
      }
    }
  }

  return matched;
}

const _parentQ = new THREE.Quaternion();
const _rootQ = new THREE.Quaternion();
const _rootInvQ = new THREE.Quaternion();
const _deltaQ = new THREE.Quaternion();
const _localDeltaQ = new THREE.Quaternion();
const _axisVec = new THREE.Vector3();

function rotateBoneInModelSpace(
  bone: THREE.Bone,
  modelRoot: THREE.Object3D,
  ax: number,
  ay: number,
  az: number,
  angleRad: number,
): void {
  if (Math.abs(angleRad) < 1e-4) return;
  modelRoot.updateMatrixWorld(true);
  modelRoot.getWorldQuaternion(_rootQ);
  _rootInvQ.copy(_rootQ).invert();
  if (bone.parent) {
    bone.parent.getWorldQuaternion(_parentQ);
  } else {
    _parentQ.identity();
  }

  _axisVec.set(ax, ay, az).normalize();
  _deltaQ.setFromAxisAngle(_axisVec, angleRad);

  // Q_local_new = Q_parent^-1 * (Q_root * dq * Q_root^-1) * Q_parent * Q_local
  _localDeltaQ
    .copy(_parentQ)
    .invert()
    .multiply(_rootQ)
    .multiply(_deltaQ)
    .multiply(_rootInvQ)
    .multiply(_parentQ);

  bone.quaternion.premultiply(_localDeltaQ);
}

export function buildCustomGlbRacerModel(
  asset: CustomGlbAsset,
  mountKey: MountKey,
  mcol: number,
  fitOpts: GlbFitOptions,
  glowTexture: THREE.Texture,
  rng: () => number,
  textures?: ProceduralTextures,
): RacerModel {
  const root = new THREE.Group();
  const tilt = new THREE.Group();
  root.add(tilt);

  const mount = makeMount(mountKey, mcol, rng, textures);
  tilt.add(mount.group);

  const cloned = SkeletonUtils.clone(asset.template) as THREE.Group;
  cloned.traverse((obj) => {
    obj.userData.sharedGlbClone = true;
  });

  // Inner fit group so orientation/scale/height adjustments apply cleanly on top of the mount
  const fitGroup = new THREE.Group();
  fitGroup.scale.setScalar(fitOpts.scale);
  fitGroup.rotation.y = fitOpts.flip180 ? Math.PI : 0;
  fitGroup.add(cloned);

  const hg = new THREE.Group();
  hg.add(fitGroup);

  // Normalized human has feet at y = 0, hips at y ~ 1.05.
  // Position hips cleanly atop the saddle with bent thighs straddling the mount flanks.
  if (mount.pose === 'ride') {
    hg.position.set(0, mount.seat - 1.04 * fitOpts.scale + fitOpts.heightOffset, mount.rz);
    hg.rotation.x = 0.09;
  } else {
    hg.position.set(0, 0.42 + fitOpts.heightOffset, -0.2);
    hg.rotation.x = 0.14;
  }
  tilt.add(hg);

  const bones = matchHumanoidBones(cloned);
  const useEmbeddedAnim = fitOpts.playGlbAnim && asset.animations.length > 0;
  let mixer: THREE.AnimationMixer | null = null;

  if (useEmbeddedAnim) {
    mixer = new THREE.AnimationMixer(cloned);
    const clip = asset.animations[0];
    mixer.clipAction(clip).play();
  } else {
    // Apply Kart Rider Auto-Pose to skeleton bones in character space (cloned root frame)
    cloned.updateMatrixWorld(true);
    if (mount.pose === 'ride') {
      const splay = mountKey === 'seal' ? 0.56 : mountKey === 'moto' ? 0.36 : 0.44;
      // Legs forward & splayed over mount saddle, knees bent downward
      if (bones.leftUpLeg) {
        rotateBoneInModelSpace(bones.leftUpLeg, cloned, 1, 0, 0, -1.06);
        rotateBoneInModelSpace(bones.leftUpLeg, cloned, 0, 0, 1, splay);
      }
      if (bones.rightUpLeg) {
        rotateBoneInModelSpace(bones.rightUpLeg, cloned, 1, 0, 0, -1.06);
        rotateBoneInModelSpace(bones.rightUpLeg, cloned, 0, 0, 1, -splay);
      }
      if (bones.leftLeg) {
        rotateBoneInModelSpace(bones.leftLeg, cloned, 1, 0, 0, 0.98);
      }
      if (bones.rightLeg) {
        rotateBoneInModelSpace(bones.rightLeg, cloned, 1, 0, 0, 0.98);
      }
      if (bones.spine) {
        rotateBoneInModelSpace(bones.spine, cloned, 1, 0, 0, 0.14);
      }
    } else {
      // Standing scooter stance: knees slightly relaxed
      if (bones.leftUpLeg) {
        rotateBoneInModelSpace(bones.leftUpLeg, cloned, 0, 0, 1, 0.08);
        rotateBoneInModelSpace(bones.leftUpLeg, cloned, 1, 0, 0, -0.14);
      }
      if (bones.rightUpLeg) {
        rotateBoneInModelSpace(bones.rightUpLeg, cloned, 0, 0, 1, -0.08);
        rotateBoneInModelSpace(bones.rightUpLeg, cloned, 1, 0, 0, -0.14);
      }
      if (bones.leftLeg) rotateBoneInModelSpace(bones.leftLeg, cloned, 1, 0, 0, 0.18);
      if (bones.rightLeg) rotateBoneInModelSpace(bones.rightLeg, cloned, 1, 0, 0, 0.18);
    }

    // Arms reach forward (+Z) to grip handlebars / reins
    const dropZ = asset.autoRigged ? asset.tPoseFactor * 0.72 : 0.48;
    const reachX = mount.pose === 'ride' ? -0.82 : -0.95;
    if (bones.leftArm) {
      rotateBoneInModelSpace(bones.leftArm, cloned, 0, 0, 1, -dropZ);
      rotateBoneInModelSpace(bones.leftArm, cloned, 1, 0, 0, reachX);
      rotateBoneInModelSpace(bones.leftArm, cloned, 0, 1, 0, -0.2);
    }
    if (bones.rightArm) {
      rotateBoneInModelSpace(bones.rightArm, cloned, 0, 0, 1, dropZ);
      rotateBoneInModelSpace(bones.rightArm, cloned, 1, 0, 0, reachX);
      rotateBoneInModelSpace(bones.rightArm, cloned, 0, 1, 0, 0.2);
    }
    if (bones.leftForeArm) {
      rotateBoneInModelSpace(bones.leftForeArm, cloned, 1, 0, 0, -0.22);
    }
    if (bones.rightForeArm) {
      rotateBoneInModelSpace(bones.rightForeArm, cloned, 1, 0, 0, -0.22);
    }
  }

  // Save posed rest quaternions for multi-state live steering, boost, showcase & victory animation
  const headRest = bones.head?.quaternion.clone() ?? null;
  const spineRest = bones.spine?.quaternion.clone() ?? null;
  const leftArmRest = bones.leftArm?.quaternion.clone() ?? null;
  const rightArmRest = bones.rightArm?.quaternion.clone() ?? null;
  const leftForeRest = bones.leftForeArm?.quaternion.clone() ?? null;
  const rightForeRest = bones.rightForeArm?.quaternion.clone() ?? null;

  let skelHelper: THREE.SkeletonHelper | null = null;
  if (fitOpts.showSkeleton) {
    skelHelper = new THREE.SkeletonHelper(cloned);
    const helperMat = skelHelper.material as THREE.LineBasicMaterial;
    helperMat.depthTest = false;
    helperMat.transparent = true;
    helperMat.opacity = 0.95;
    skelHelper.renderOrder = 10;
    cloned.add(skelHelper);
  }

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

  return {
    root,
    tilt,
    mount,
    human: { group: hg, upperBody: hg, head: hg, arms: [], legs: [] },
    shadow,
    aura,
    updateRig: (state: RacerRigState) => {
      if (mixer) {
        mixer.update(state.dt);
        return;
      }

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
        if (bones.head && headRest) {
          bones.head.quaternion.copy(headRest);
          rotateBoneInModelSpace(bones.head, cloned, 0, 1, 0, Math.sin(el * 1.15) * 0.24);
          rotateBoneInModelSpace(bones.head, cloned, 1, 0, 0, Math.sin(el * 2.1 + 0.6) * 0.06);
          rotateBoneInModelSpace(bones.head, cloned, 0, 0, 1, Math.sin(el * 1.4) * 0.05);
        }
        if (bones.spine && spineRest) {
          bones.spine.quaternion.copy(spineRest);
          rotateBoneInModelSpace(bones.spine, cloned, 1, 0, 0, Math.sin(el * 2.4) * 0.045);
          rotateBoneInModelSpace(bones.spine, cloned, 0, 1, 0, Math.sin(el * 1.15) * 0.06);
        }
        if (bones.leftArm && leftArmRest) {
          bones.leftArm.quaternion.copy(leftArmRest);
          rotateBoneInModelSpace(bones.leftArm, cloned, 1, 0, 0, Math.sin(el * 2.4) * 0.05);
        }
        if (bones.rightArm && rightArmRest) {
          bones.rightArm.quaternion.copy(rightArmRest);
          rotateBoneInModelSpace(bones.rightArm, cloned, 1, 0, 0, Math.sin(el * 2.4 + 1.1) * 0.05);
        }
        if (bones.leftForeArm && leftForeRest) bones.leftForeArm.quaternion.copy(leftForeRest);
        if (bones.rightForeArm && rightForeRest) bones.rightForeArm.quaternion.copy(rightForeRest);
        return;
      }

      const driftGain = state.drift ? 1.3 : 1.0;
      const bounce = Math.sin(el * (6.5 + sSpeed * 7.5)) * 0.036 * (0.28 + sSpeed * 0.72);
      const revShake = sRev > 0.02 ? Math.sin(el * 42) * 0.032 * sRev : 0;
      const cheerWave = Math.sin(el * 9.5);

      if (bones.spine && spineRest) {
        bones.spine.quaternion.copy(spineRest);
        const pitch =
          bounce +
          sBoost * 0.25 +
          sRev * 0.08 +
          revShake -
          sCheer * (0.12 + Math.abs(cheerWave) * 0.07);
        rotateBoneInModelSpace(bones.spine, cloned, 1, 0, 0, pitch);
        rotateBoneInModelSpace(bones.spine, cloned, 0, 0, 1, -sSteer * 0.22 * driftGain);
        rotateBoneInModelSpace(bones.spine, cloned, 0, 1, 0, sSteer * 0.16 * driftGain + sCheer * Math.sin(el * 4.5) * 0.12);
      }

      if (bones.head && headRest) {
        bones.head.quaternion.copy(headRest);
        const headX =
          -sBoost * 0.20 -
          sCheer * (0.10 + cheerWave * 0.09) +
          (sSpin > 0.1 ? Math.sin(el * 26) * 0.16 * sSpin : 0);
        const headY = sSteer * 0.42 * driftGain + sCheer * Math.sin(el * 4.2) * 0.34;
        rotateBoneInModelSpace(bones.head, cloned, 0, 1, 0, headY);
        rotateBoneInModelSpace(bones.head, cloned, 1, 0, 0, headX);
        rotateBoneInModelSpace(bones.head, cloned, 0, 0, 1, -sSteer * 0.10 * driftGain);
      }

      if (bones.leftArm && leftArmRest) {
        bones.leftArm.quaternion.copy(leftArmRest);
        const baseL = -sSteer * 0.26 * driftGain - sBoost * 0.16 + revShake * 1.2;
        const spinL = -1.25 + Math.sin(el * 22) * 0.3;
        const cheerL = -1.55 + Math.sin(el * 10) * 0.35;
        let armX = baseL;
        let armZ = 0;
        if (sSpin > 0.01) {
          armX = armX * (1 - sSpin) + spinL * sSpin;
          armZ -= 0.55 * sSpin;
        }
        if (sCheer > 0.01) {
          armX = armX * (1 - sCheer) + cheerL * sCheer;
          armZ -= 0.38 * sCheer;
        }
        rotateBoneInModelSpace(bones.leftArm, cloned, 1, 0, 0, armX);
        rotateBoneInModelSpace(bones.leftArm, cloned, 0, 0, 1, armZ);
        rotateBoneInModelSpace(bones.leftArm, cloned, 0, 1, 0, sSteer * 0.18);
      }

      if (bones.rightArm && rightArmRest) {
        bones.rightArm.quaternion.copy(rightArmRest);
        const baseR = sSteer * 0.26 * driftGain - sBoost * 0.16 + revShake * 1.2;
        const spinR = -1.25 + Math.sin(el * 22 + 2.2) * 0.3;
        const cheerR = -1.55 + Math.sin(el * 10 + 1.1) * 0.35;
        let armX = baseR;
        let armZ = 0;
        if (sSpin > 0.01) {
          armX = armX * (1 - sSpin) + spinR * sSpin;
          armZ += 0.55 * sSpin;
        }
        if (sCheer > 0.01) {
          armX = armX * (1 - sCheer) + cheerR * sCheer;
          armZ += 0.38 * sCheer;
        }
        rotateBoneInModelSpace(bones.rightArm, cloned, 1, 0, 0, armX);
        rotateBoneInModelSpace(bones.rightArm, cloned, 0, 0, 1, armZ);
        rotateBoneInModelSpace(bones.rightArm, cloned, 0, 1, 0, sSteer * 0.18);
      }

      if (bones.leftForeArm && leftForeRest) {
        bones.leftForeArm.quaternion.copy(leftForeRest);
        rotateBoneInModelSpace(bones.leftForeArm, cloned, 1, 0, 0, -sBoost * 0.28 - sCheer * 0.2);
      }
      if (bones.rightForeArm && rightForeRest) {
        bones.rightForeArm.quaternion.copy(rightForeRest);
        rotateBoneInModelSpace(bones.rightForeArm, cloned, 1, 0, 0, -sBoost * 0.28 - sCheer * 0.2);
      }
    },
    disposeExtra: () => {
      if (mixer) {
        mixer.stopAllAction();
        mixer.uncacheRoot(cloned);
      }
      if (skelHelper) {
        skelHelper.dispose();
      }
    },
  };
}
