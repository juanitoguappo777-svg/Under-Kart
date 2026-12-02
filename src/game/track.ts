import * as THREE from 'three';
import { makeHuman } from './models';
import type { ProceduralTextures } from './textures';

export const TRACK_WIDTH = 30;
export const LAPS = 3;
export const TRACK_SEGMENTS = 1400;
export const TRACK_SCALE = 1.3;
export const HAZE_COLOR = 0xe3a068;

export interface ItemBox {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  respawn: number;
  aiCooldown: number;
}

export interface GantryLight {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  row: number;
}

export interface MinimapBounds {
  x0: number;
  z0: number;
  s: number;
  ox: number;
  oz: number;
}

export interface TrackWorld {
  pts: THREE.Vector3[];
  T: THREE.Vector3[];
  NR: THREE.Vector3[];
  TL: number;
  DS: number;
  pointAtOffset: (i: number, off: number, y: number, out?: THREE.Vector3) => THREE.Vector3;
  sky: THREE.Mesh;
  sunDir: THREE.Vector3;
  sunSprite: THREE.Sprite;
  sunLight: THREE.DirectionalLight;
  signs: THREE.Mesh[];
  glow: THREE.Mesh;
  lights: GantryLight[];
  marshal: THREE.Group;
  marshalArms: THREE.Group[];
  itemBoxes: ItemBox[];
  pedestal: THREE.Group;
  minimapBase: HTMLCanvasElement;
  minimapBounds: MinimapBounds;
}

export function createSunsetEnvTarget(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();

  const skyGeo = new THREE.SphereGeometry(12, 24, 16);
  const stops: Array<[number, [number, number, number]]> = [
    [-1, [0.09, 0.05, 0.12]],
    [-0.12, [0.16, 0.09, 0.18]],
    [0, [1.0, 0.72, 0.36]],
    [0.14, [0.98, 0.48, 0.25]],
    [0.42, [0.55, 0.32, 0.62]],
    [1, [0.18, 0.12, 0.32]],
  ];
  const cols: number[] = [];
  const pos = skyGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const e = pos.getY(i) / 12;
    let a = stops[0];
    let b = stops[stops.length - 1];
    for (let k = 0; k < stops.length - 1; k++) {
      if (e >= stops[k][0] && e <= stops[k + 1][0]) {
        a = stops[k];
        b = stops[k + 1];
        break;
      }
    }
    const t = b[0] === a[0] ? 0 : Math.max(0, Math.min(1, (e - a[0]) / (b[0] - a[0])));
    cols.push(
      a[1][0] + (b[1][0] - a[1][0]) * t,
      a[1][1] + (b[1][1] - a[1][1]) * t,
      a[1][2] + (b[1][2] - a[1][2]) * t,
    );
  }
  skyGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  const skyMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  // Crisp bright sun & horizon reflection strips for crisp chrome highlights
  const sunGeo = new THREE.SphereGeometry(1.6, 12, 10);
  const sunMat = new THREE.MeshBasicMaterial({ color: 0xffe4a8 });
  const sunMesh = new THREE.Mesh(sunGeo, sunMat);
  sunMesh.position.set(5, 2.2, 7.5);
  envScene.add(sunMesh);

  const rimGeo = new THREE.BoxGeometry(10, 0.6, 0.5);
  const rimMat = new THREE.MeshBasicMaterial({ color: 0xff9a52 });
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.position.set(-4, 4.5, -6);
  envScene.add(rimMesh);

  const rt = pmrem.fromScene(envScene, 0.03);

  skyGeo.dispose();
  skyMat.dispose();
  sunGeo.dispose();
  sunMat.dispose();
  rimGeo.dispose();
  rimMat.dispose();
  pmrem.dispose();

  return rt;
}

export function buildTrackWorld(
  scene: THREE.Scene,
  textures: ProceduralTextures,
  rng: () => number,
): TrackWorld {
  // Sky dome with sunset gradient
  const skyGeo = new THREE.SphereGeometry(3000, 24, 16);
  const stops: Array<[number, [number, number, number]]> = [
    [-1, [0.45, 0.25, 0.2]],
    [0, [1, 0.7, 0.36]],
    [0.08, [0.96, 0.6, 0.36]],
    [0.25, [0.85, 0.54, 0.55]],
    [0.5, [0.66, 0.55, 0.74]],
    [1, [0.49, 0.44, 0.69]],
  ];
  const skyColors: number[] = [];
  const skyPos = skyGeo.attributes.position;
  for (let i = 0; i < skyPos.count; i++) {
    const e = skyPos.getY(i) / 3000;
    let a = stops[0];
    let b = stops[stops.length - 1];
    for (let k = 0; k < stops.length - 1; k++) {
      if (e >= stops[k][0] && e <= stops[k + 1][0]) {
        a = stops[k];
        b = stops[k + 1];
        break;
      }
    }
    const t = b[0] === a[0] ? 0 : Math.max(0, Math.min(1, (e - a[0]) / (b[0] - a[0])));
    skyColors.push(
      a[1][0] + (b[1][0] - a[1][0]) * t,
      a[1][1] + (b[1][1] - a[1][1]) * t,
      a[1][2] + (b[1][2] - a[1][2]) * t,
    );
  }
  skyGeo.setAttribute('color', new THREE.Float32BufferAttribute(skyColors, 3));
  const sky = new THREE.Mesh(
    skyGeo,
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    }),
  );
  sky.renderOrder = -10;
  sky.name = 'sky';
  scene.add(sky);

  const sunSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textures.glow,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      transparent: true,
    }),
  );
  sunSprite.scale.set(1500, 1500, 1);
  sunSprite.renderOrder = -9;
  scene.add(sunSprite);

  const hemi = new THREE.HemisphereLight(0xf4c4a0, 0x4c362e, 1.02);
  scene.add(hemi);
  const sunLight = new THREE.DirectionalLight(0xffbd72, 1.45);
  scene.add(sunLight);
  const rimLight = new THREE.DirectionalLight(0xa47cff, 0.52);
  rimLight.position.set(-120, 90, -140);
  scene.add(rimLight);

  // Two-layer distant dunes / mountain ridges for sunset parallax depth
  for (const [radius, baseH, ampA, ampB, col] of [
    [1950, 48, 72, 36, 0x7a5160],
    [1520, 22, 42, 24, 0x8f5b55],
  ] as const) {
    const seg = 72;
    const geo = new THREE.CylinderGeometry(radius, radius, 1, seg, 1, true);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const top = p.getY(i) > 0;
      const a = Math.floor(i % (seg + 1));
      const h = top
        ? baseH + Math.abs(Math.sin(a * 0.7 + radius) * ampA) + Math.abs(Math.sin(a * 2.3) * ampB) + rng() * 14
        : 0;
      p.setY(i, top ? h : -8);
    }
    geo.computeVertexNormals();
    const mountains = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide }),
    );
    mountains.position.y = 0;
    scene.add(mountains);
  }

  // Circuit centerline
  const raw: Array<[number, number]> = [
    [-150, 0],
    [0, 0],
    [150, 0],
    [260, -30],
    [330, -120],
    [300, -230],
    [200, -290],
    [95, -270],
    [30, -320],
    [-70, -385],
    [-220, -335],
    [-275, -220],
    [-235, -115],
    [-245, -35],
  ];
  const curve = new THREE.CatmullRomCurve3(
    raw.map((p) => new THREE.Vector3(p[0] * TRACK_SCALE, 0, p[1] * TRACK_SCALE)),
    true,
    'centripetal',
  );
  let pts = curve.getSpacedPoints(TRACK_SEGMENTS).slice(0, TRACK_SEGMENTS);
  {
    let k = 0;
    let best = 1e9;
    pts.forEach((p, i) => {
      const d = Math.abs(p.x) + Math.abs(p.z);
      if (d < best) {
        best = d;
        k = i;
      }
    });
    pts = pts.slice(k).concat(pts.slice(0, k));
  }

  const T: THREE.Vector3[] = [];
  const NR: THREE.Vector3[] = [];
  for (let i = 0; i < TRACK_SEGMENTS; i++) {
    const a = pts[(i + 1) % TRACK_SEGMENTS];
    const b = pts[(i - 1 + TRACK_SEGMENTS) % TRACK_SEGMENTS];
    const t = new THREE.Vector3(a.x - b.x, 0, a.z - b.z).normalize();
    T.push(t);
    NR.push(new THREE.Vector3(-t.z, 0, t.x));
  }

  let TL = 0;
  for (let i = 0; i < TRACK_SEGMENTS; i++) {
    TL += pts[i].distanceTo(pts[(i + 1) % TRACK_SEGMENTS]);
  }
  const DS = TL / TRACK_SEGMENTS;

  const pointAtOffset = (
    i: number,
    off: number,
    y: number,
    out = new THREE.Vector3(),
  ): THREE.Vector3 => {
    const idx = ((i % TRACK_SEGMENTS) + TRACK_SEGMENTS) % TRACK_SEGMENTS;
    return out.set(
      pts[idx].x + NR[idx].x * off,
      y,
      pts[idx].z + NR[idx].z * off,
    );
  };

  function ribbon(
    offA: number,
    offB: number,
    y: number,
    uvLen: number,
    mat: THREE.Material,
    uA: number,
    uB: number,
  ) {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (let i = 0; i <= TRACK_SEGMENTS; i++) {
      pointAtOffset(i, offA, y, a);
      pointAtOffset(i, offB, y, b);
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
      const v = (i * DS) / uvLen;
      uv.push(uA, v, uB, v);
    }
    for (let i = 0; i < TRACK_SEGMENTS; i++) {
      const a0 = i * 2;
      const b0 = a0 + 1;
      const a1 = a0 + 2;
      const b1 = a0 + 3;
      idx.push(a0, b0, a1, b0, b1, a1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const nn: number[] = [];
    for (let i = 0; i < pos.length / 3; i++) nn.push(0, 1, 0);
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3));
    scene.add(new THREE.Mesh(g, mat));
  }

  function wallStrip(off: number, h: number, mat: THREE.Material) {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (let i = 0; i <= TRACK_SEGMENTS; i++) {
      pointAtOffset(i, off, 0, a);
      pointAtOffset(i, off, h, b);
      pos.push(a.x, 0, a.z, b.x, h, b.z);
      const u = (i * DS) / 16;
      uv.push(u, 0, u, 1);
    }
    for (let i = 0; i < TRACK_SEGMENTS; i++) {
      const a0 = i * 2;
      const b0 = a0 + 1;
      const a1 = a0 + 2;
      const b1 = a0 + 3;
      idx.push(a0, b0, a1, b0, b1, a1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, mat));
  }

  // Sand ground & track ribbons
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(6000, 6000),
    new THREE.MeshLambertMaterial({ map: textures.sand }),
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const asphaltMat = new THREE.MeshStandardMaterial({
    map: textures.asphalt,
    roughnessMap: textures.asphaltRoughness,
    roughness: 0.72,
    metalness: 0.08,
  });
  ribbon(-TRACK_WIDTH / 2, TRACK_WIDTH / 2, 0.06, 24, asphaltMat, 0, 1);
  ribbon(TRACK_WIDTH / 2, TRACK_WIDTH / 2 + 3.2, 0.1, 6, new THREE.MeshLambertMaterial({ map: textures.kerb }), 0, 1);
  ribbon(-TRACK_WIDTH / 2 - 3.2, -TRACK_WIDTH / 2, 0.1, 6, new THREE.MeshLambertMaterial({ map: textures.kerb }), 0, 1);

  const wallMat = new THREE.MeshLambertMaterial({ map: textures.wall, side: THREE.DoubleSide });
  wallStrip(TRACK_WIDTH / 2 + 4, 1.8, wallMat);
  wallStrip(-TRACK_WIDTH / 2 - 4, 1.8, wallMat);

  // Start / Finish line & gantry
  const th0 = Math.atan2(-T[0].z, T[0].x);
  const gantry = new THREE.Group();
  gantry.position.set(pts[0].x, 0, pts[0].z);
  gantry.rotation.y = th0;
  scene.add(gantry);

  const lineMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(4, TRACK_WIDTH),
    new THREE.MeshLambertMaterial({ map: textures.checker }),
  );
  lineMesh.rotation.x = -Math.PI / 2;
  lineMesh.position.y = 0.09;
  gantry.add(lineMesh);

  const steel = new THREE.MeshLambertMaterial({ color: 0x6c6a66, flatShading: true });
  for (const s of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 16, 1.6), steel);
    pillar.position.set(0, 8, s * (TRACK_WIDTH / 2 + 3.5));
    gantry.add(pillar);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(2, 1.6, TRACK_WIDTH + 10), steel);
  beam.position.set(0, 15.5, 0);
  gantry.add(beam);

  const truss = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.6, TRACK_WIDTH + 8), steel);
  truss.position.set(0, 13.6, 0);
  gantry.add(truss);

  const sign1 = new THREE.Mesh(
    new THREE.PlaneGeometry(17, 5.3),
    new THREE.MeshBasicMaterial({ map: textures.signStart, side: THREE.DoubleSide }),
  );
  sign1.rotation.y = -Math.PI / 2;
  sign1.position.set(-1.1, 11.2, 0);
  gantry.add(sign1);

  const sign2 = new THREE.Mesh(
    new THREE.PlaneGeometry(17, 5.3),
    new THREE.MeshBasicMaterial({ map: textures.signStart, side: THREE.DoubleSide }),
  );
  sign2.rotation.y = Math.PI / 2;
  sign2.position.set(1.1, 11.2, 0);
  gantry.add(sign2);
  const signs = [sign1, sign2];

  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(40, TRACK_WIDTH),
    new THREE.MeshBasicMaterial({
      color: 0xff2a10,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    }),
  );
  glow.rotation.x = -Math.PI / 2;
  glow.position.set(-14, 0.14, 0);
  gantry.add(glow);

  const board = new THREE.Mesh(
    new THREE.BoxGeometry(1, 6.6, 11),
    new THREE.MeshLambertMaterial({ color: 0x2a2420 }),
  );
  board.position.set(0, 6.1, 0);
  gantry.add(board);

  const lights: GantryLight[] = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 6; c++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x3a0a0a, side: THREE.DoubleSide });
      const l1 = new THREE.Mesh(new THREE.CircleGeometry(0.7, 10), mat);
      l1.rotation.y = -Math.PI / 2;
      l1.position.set(-0.56, 8.9 - r * 1.5, -4.2 + c * 1.68);
      gantry.add(l1);
      lights.push({ mesh: l1, mat, row: r });

      const l2 = new THREE.Mesh(new THREE.CircleGeometry(0.7, 10), mat);
      l2.rotation.y = Math.PI / 2;
      l2.position.set(0.56, 8.9 - r * 1.5, -4.2 + c * 1.68);
      gantry.add(l2);
    }
  }

  // Grandstands
  const conc = new THREE.MeshLambertMaterial({ color: 0xb7a994, flatShading: true });
  const roofMat = new THREE.MeshLambertMaterial({ color: 0x403d40, flatShading: true });
  function makeStand(len: number): THREE.Group {
    const g = new THREE.Group();
    const crowdTex = textures.crowd.clone();
    crowdTex.repeat.set(len / 14, 1);
    crowdTex.needsUpdate = true;
    const crowdMat = new THREE.MeshLambertMaterial({ map: crowdTex });
    for (let k = 0; k < 6; k++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(len, 1.5, 4.2), crowdMat);
      b.position.set(0, 0.75 + k * 1.5, 2.1 + k * 3.4);
      g.add(b);
    }
    const wall = new THREE.Mesh(new THREE.BoxGeometry(len, 2.2, 0.8), conc);
    wall.position.set(0, 1.1, -0.2);
    g.add(wall);

    const tealTex = textures.teal.clone();
    tealTex.repeat.set(len / 40, 1);
    tealTex.needsUpdate = true;
    const back = new THREE.Mesh(
      new THREE.BoxGeometry(len, 22, 3),
      new THREE.MeshLambertMaterial({ map: tealTex }),
    );
    back.position.set(0, 11, 22);
    g.add(back);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(len + 2, 0.7, 19), roofMat);
    roof.position.set(0, 15.5, 13);
    g.add(roof);

    for (let x = -len / 2 + 2; x <= len / 2; x += len / 4) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.6, 15, 0.6), conc);
      post.position.set(x, 8, 4);
      g.add(post);
    }
    return g;
  }

  {
    const pieces = 9;
    const len = 56;
    const startI = Math.round(-(pieces * len) / 2 / DS);
    for (let k = 0; k < pieces; k++) {
      const i = startI + Math.round(((k + 0.5) * len) / DS);
      for (const s of [1, -1]) {
        const st = makeStand(len);
        const ii = ((i % TRACK_SEGMENTS) + TRACK_SEGMENTS) % TRACK_SEGMENTS;
        const c = pointAtOffset(ii, s * (TRACK_WIDTH / 2 + 9), 0);
        st.position.copy(c);
        st.rotation.y = Math.atan2(-T[ii].z, T[ii].x) + (s > 0 ? 0 : Math.PI);
        scene.add(st);
      }
    }
  }

  // Palm trees, background buildings, streetlights
  {
    const trunkM = new THREE.MeshLambertMaterial({ color: 0x7a5a3a, flatShading: true });
    const frondM = new THREE.MeshLambertMaterial({
      map: textures.frond,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    });
    const coarse: THREE.Vector3[] = [];
    for (let i = 0; i < TRACK_SEGMENTS; i += 6) coarse.push(pts[i]);
    const far = (x: number, z: number, d: number) => {
      for (const p of coarse) {
        const dx = p.x - x;
        const dz = p.z - z;
        if (dx * dx + dz * dz < d * d) return false;
      }
      return true;
    };

    let placed = 0;
    let tries = 0;
    while (placed < 90 && tries < 3000) {
      tries++;
      const x = (rng() - 0.5) * 1100;
      const z = -170 + (rng() - 0.5) * 900;
      if (!far(x, z, 52)) continue;
      const g = new THREE.Group();
      const h = 7 + rng() * 5;
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.45, h, 5), trunkM);
      tr.position.y = h / 2;
      g.add(tr);
      for (let f = 0; f < 7; f++) {
        const frGeo = new THREE.PlaneGeometry(2.4, 6);
        frGeo.translate(0, 3, 0);
        const fr = new THREE.Mesh(frGeo, frondM);
        fr.position.y = h;
        fr.rotation.set(0, (f / 7) * Math.PI * 2, 0);
        fr.rotateX(1.05);
        g.add(fr);
      }
      g.position.set(x, 0, z);
      g.rotation.y = rng() * 6;
      scene.add(g);
      placed++;
    }

    placed = 0;
    tries = 0;
    while (placed < 26 && tries < 3000) {
      tries++;
      const a = rng() * Math.PI * 2;
      const r = 520 + rng() * 500;
      const x = Math.cos(a) * r * 1.1;
      const z = -170 + Math.sin(a) * r * 0.9;
      if (!far(x, z, 120)) continue;
      const w = 24 + rng() * 50;
      const h = 14 + rng() * 40;
      const d = 24 + rng() * 40;
      const t = textures.build.clone();
      t.repeat.set(w / 30, h / 30);
      t.needsUpdate = true;
      const b = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshLambertMaterial({ map: t }),
      );
      b.position.set(x, h / 2, z);
      scene.add(b);
      placed++;
    }

    const lamp = new THREE.MeshLambertMaterial({ color: 0x4c4846 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe4a0 });
    const lampHaloMat = new THREE.SpriteMaterial({
      map: textures.glow,
      color: 0xffb85c,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.7,
    });
    for (let i = 0; i < TRACK_SEGMENTS; i += 65) {
      const s = (i / 65) % 2 ? 1 : -1;
      const p = pointAtOffset(i, s * (TRACK_WIDTH / 2 + 7), 0);
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.25, 9, 5), lamp);
      l.position.set(p.x, 4.5, p.z);
      scene.add(l);

      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.18, 0.18), lamp);
      arm.position.set(p.x - NR[i].x * s * 0.7, 8.95, p.z - NR[i].z * s * 0.7);
      arm.rotation.y = Math.atan2(-T[i].z, T[i].x);
      scene.add(arm);

      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 6, 5), bulbMat);
      bulb.position.set(p.x - NR[i].x * s * 1.3, 8.75, p.z - NR[i].z * s * 1.3);
      scene.add(bulb);

      const halo = new THREE.Sprite(lampHaloMat);
      halo.scale.set(7.5, 7.5, 1);
      halo.position.copy(bulb.position);
      scene.add(halo);
    }

    // Corner chevron warning boards on sharp turns
    const chevronMat = new THREE.MeshBasicMaterial({ map: textures.chevron, side: THREE.DoubleSide });
    const chevronGeo = new THREE.PlaneGeometry(3.2, 2.4);
    const postMat = new THREE.MeshLambertMaterial({ color: 0x2c282e });
    const postGeo = new THREE.BoxGeometry(0.25, 3.2, 0.25);
    let lastSignIdx = -80;
    for (let i = 30; i < TRACK_SEGMENTS - 20; i += 14) {
      const a0 = Math.atan2(T[(i - 12 + TRACK_SEGMENTS) % TRACK_SEGMENTS].x, T[(i - 12 + TRACK_SEGMENTS) % TRACK_SEGMENTS].z);
      const a1 = Math.atan2(T[(i + 12) % TRACK_SEGMENTS].x, T[(i + 12) % TRACK_SEGMENTS].z);
      let dAng = a1 - a0;
      while (dAng > Math.PI) dAng -= Math.PI * 2;
      while (dAng < -Math.PI) dAng += Math.PI * 2;
      if (Math.abs(dAng) > 0.24 && i - lastSignIdx > 32) {
        lastSignIdx = i;
        const outside = dAng > 0 ? -1 : 1;
        const p = pointAtOffset(i, outside * (TRACK_WIDTH / 2 + 5.6), 0);
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(p.x, 1.6, p.z);
        scene.add(post);

        const board = new THREE.Mesh(chevronGeo, chevronMat);
        board.position.set(p.x, 3.1, p.z);
        board.rotation.y = Math.atan2(-T[i].x, -T[i].z) + (dAng > 0 ? Math.PI : 0);
        scene.add(board);
      }
    }
  }

  // Item boxes
  const itemBoxes: ItemBox[] = [];
  const itemBoxMat = new THREE.MeshBasicMaterial({
    map: textures.question,
    transparent: true,
    opacity: 0.9,
  });
  const itemBoxGeo = new THREE.BoxGeometry(2.05, 2.05, 2.05);
  for (let k = 0; k < 8; k++) {
    for (const off of [-9.6, -3.2, 3.2, 9.6]) {
      const i = Math.round(((k + 0.5) * TRACK_SEGMENTS) / 8) % TRACK_SEGMENTS;
      const p = pointAtOffset(i, off, 0);
      const mesh = new THREE.Mesh(itemBoxGeo, itemBoxMat);
      mesh.position.set(p.x, 1.7, p.z);
      scene.add(mesh);
      itemBoxes.push({ mesh, pos: p, respawn: 0, aiCooldown: 0 });
    }
  }

  // Sun direction: ahead-left of start line
  const sunDir = new THREE.Vector3();
  {
    const th = Math.atan2(T[0].x, T[0].z) + 0.5;
    sunDir.set(Math.sin(th) * 0.995, 0.07, Math.cos(th) * 0.995).normalize();
  }

  // Flag marshal matching starter in black tee & white shorts
  const marshalHuman = makeHuman({
    name: 'Marshal',
    top: 0x16161a,
    skin: 0x7a4a30,
    hair: 'afro',
    shortSleeve: true,
    pants: 0xf4efe6,
    shoe: 0xf4efe6,
  });
  const flagMat = new THREE.MeshLambertMaterial({ map: textures.flag, side: THREE.DoubleSide });
  marshalHuman.arms.forEach((arm) => {
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.55, 0.55), flagMat);
    flag.position.set(0, -1.15, 0);
    arm.add(flag);
  });
  const marshal = marshalHuman.group;
  marshal.position.set(pts[0].x + T[0].x * 2, 0, pts[0].z + T[0].z * 2);
  marshal.rotation.y = Math.atan2(-T[0].x, -T[0].z);
  scene.add(marshal);

  // Pre-rendered minimap base
  let x0 = 1e9;
  let x1 = -1e9;
  let z0 = 1e9;
  let z1 = -1e9;
  pts.forEach((p) => {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    z0 = Math.min(z0, p.z);
    z1 = Math.max(z1, p.z);
  });
  const s = Math.min(250 / (x1 - x0), 250 / (z1 - z0));
  const minimapBounds: MinimapBounds = {
    x0,
    z0,
    s,
    ox: (300 - (x1 - x0) * s) / 2,
    oz: (300 - (z1 - z0) * s) / 2,
  };
  const minimapBase = document.createElement('canvas');
  minimapBase.width = minimapBase.height = 300;
  const mg = minimapBase.getContext('2d');
  if (mg) {
    mg.lineJoin = 'round';
    mg.lineCap = 'round';
    mg.strokeStyle = 'rgba(0,0,0,.7)';
    mg.lineWidth = 22;
    mg.beginPath();
    pts.forEach((p, i) => {
      const X = minimapBounds.ox + (p.x - x0) * s;
      const Z = minimapBounds.oz + (p.z - z0) * s;
      if (i) mg.lineTo(X, Z);
      else mg.moveTo(X, Z);
    });
    mg.closePath();
    mg.stroke();
    mg.strokeStyle = '#ffd27a';
    mg.lineWidth = 12;
    mg.stroke();
  }

  // Selector 3D turntable pedestal (shown in menu & Mario Kart selector)
  const pedestal = new THREE.Group();
  const pedTop = new THREE.Mesh(
    new THREE.CylinderGeometry(2.65, 2.85, 0.26, 28),
    [
      new THREE.MeshLambertMaterial({ color: 0x2a1a38, flatShading: true }),
      new THREE.MeshBasicMaterial({ map: textures.pedestal }),
      new THREE.MeshLambertMaterial({ color: 0x160d1f }),
    ],
  );
  pedTop.position.y = 0.14;
  pedestal.add(pedTop);

  const pedRim = new THREE.Mesh(
    new THREE.TorusGeometry(2.68, 0.075, 8, 32),
    new THREE.MeshBasicMaterial({ color: 0xffd27a }),
  );
  pedRim.rotation.x = Math.PI / 2;
  pedRim.position.y = 0.26;
  pedestal.add(pedRim);

  const pedHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textures.glow,
      color: 0xffb454,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.45,
      fog: false,
    }),
  );
  pedHalo.scale.set(9.5, 4.5, 1);
  pedHalo.position.y = 1.1;
  pedestal.add(pedHalo);
  pedestal.visible = false;
  scene.add(pedestal);

  return {
    pts,
    T,
    NR,
    TL,
    DS,
    pointAtOffset,
    sky,
    sunDir,
    sunSprite,
    sunLight,
    signs,
    glow,
    lights,
    marshal,
    marshalArms: marshalHuman.arms,
    itemBoxes,
    pedestal,
    minimapBase,
    minimapBounds,
  };
}
