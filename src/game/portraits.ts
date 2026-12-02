import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { disposeObject3D, makeHuman, makeMount } from './models';
import type { ProceduralTextures } from './textures';
import { MOUNT_KEYS, type MountKey, type PortraitAssets, type RiderDef } from './types';

export function generatePortraits(
  renderer: THREE.WebGLRenderer,
  riders: RiderDef[],
  rng: () => number,
  envTexture: THREE.Texture | null = null,
  textures?: ProceduralTextures,
): PortraitAssets {
  const prevSize = new THREE.Vector2();
  renderer.getSize(prevSize);

  const prevClearColor = new THREE.Color();
  renderer.getClearColor(prevClearColor);
  const prevClearAlpha = renderer.getClearAlpha();

  const size = 192;
  renderer.setSize(size, size, false);
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  if (envTexture) {
    scene.environment = envTexture;
  }
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);

  const hemi = new THREE.HemisphereLight(0xffe0c0, 0x4b2c5e, 1.15);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffd29a, 1.28);
  key.position.set(3, 4, 5);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xb88eff, 0.72);
  rim.position.set(-3, 2.5, -2.5);
  scene.add(rim);

  const riderThumbs: string[] = [];
  for (let i = 0; i < riders.length; i++) {
    const human = makeHuman(riders[i]);
    human.group.rotation.y = 0.28;
    scene.add(human.group);

    camera.position.set(0.18, 1.76, 1.85);
    camera.lookAt(0, 1.66, 0);
    renderer.clear();
    renderer.render(scene, camera);
    riderThumbs.push(renderer.domElement.toDataURL('image/png'));

    scene.remove(human.group);
    disposeObject3D(human.group);
  }

  const mountThumbs = {} as Record<MountKey, string>;
  for (const mk of MOUNT_KEYS) {
    const m = makeMount(mk, 0, rng, textures);
    m.group.rotation.y = 0.65;
    scene.add(m.group);

    const box = new THREE.Box3().setFromObject(m.group);
    const center = new THREE.Vector3();
    const boxSize = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(boxSize);

    const maxDim = Math.max(boxSize.x, boxSize.y, boxSize.z, 1.5);
    const dist = maxDim * 2.05;
    camera.position.set(center.x + dist * 0.25, center.y + maxDim * 0.36, center.z + dist);
    camera.lookAt(center.x, center.y, center.z);
    renderer.clear();
    renderer.render(scene, camera);
    mountThumbs[mk] = renderer.domElement.toDataURL('image/png');

    scene.remove(m.group);
    disposeObject3D(m.group);
  }

  renderer.setClearColor(prevClearColor, prevClearAlpha);
  renderer.setSize(prevSize.x, prevSize.y, false);
  return {
    riders: riderThumbs,
    mounts: mountThumbs,
  };
}

export function generateCustomGlbPortrait(
  renderer: THREE.WebGLRenderer,
  template: THREE.Group,
  envTexture: THREE.Texture | null,
  flip180 = false,
): string {
  const prevSize = new THREE.Vector2();
  renderer.getSize(prevSize);

  const prevClearColor = new THREE.Color();
  renderer.getClearColor(prevClearColor);
  const prevClearAlpha = renderer.getClearAlpha();

  const size = 192;
  renderer.setSize(size, size, false);
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  if (envTexture) {
    scene.environment = envTexture;
  }
  const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 100);

  const hemi = new THREE.HemisphereLight(0xffe0c2, 0x4b2c5e, 1.32);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffdca8, 1.48);
  key.position.set(2.5, 4, 4.5);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xc29eff, 0.85);
  rim.position.set(-3, 3, -2);
  scene.add(rim);

  const cloned = SkeletonUtils.clone(template) as THREE.Group;
  cloned.rotation.y = (flip180 ? Math.PI : 0) + 0.28;
  scene.add(cloned);

  // Frame head & upper shoulders cleanly like Mario Kart roster portraits
  camera.position.set(0.20, 1.90, 2.05);
  camera.lookAt(0, 1.78, 0);
  renderer.clear();
  renderer.render(scene, camera);
  const dataUrl = renderer.domElement.toDataURL('image/png');

  scene.remove(cloned);
  renderer.setClearColor(prevClearColor, prevClearAlpha);
  renderer.setSize(prevSize.x, prevSize.y, false);
  return dataUrl;
}
