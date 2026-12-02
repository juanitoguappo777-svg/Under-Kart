import * as THREE from 'three';
import { SoundEngine } from './audio';
import {
  buildCustomGlbRacerModel,
  loadGlbFromUrl,
  type CustomGlbAsset,
} from './glbRider';
import {
  buildRacerModel,
  createRidersCatalog,
  disposeObject3D,
  MOUNT_AURA,
  type RacerModel,
} from './models';
import { ParticlePool } from './particles';
import { generateCustomGlbPortrait, generatePortraits } from './portraits';
import { createProceduralTextures, createRng, type ProceduralTextures } from './textures';
import {
  buildTrackWorld,
  createSunsetEnvTarget,
  HAZE_COLOR,
  LAPS,
  TRACK_SEGMENTS,
  TRACK_WIDTH,
  type TrackWorld,
} from './track';
import {
  computeCombinedStats,
  MOUNT_KEYS,
  MOUNT_LABELS,
  type CombinedStats,
  type EngineCallbacks,
  type GameMode,
  type ItemType,
  type MountKey,
  type RaceResultRow,
  type RiderDef,
} from './types';

interface Racer {
  name: string;
  riderIndex: number;
  isPlayer: boolean;
  mdl: RacerModel;
  mountKey: MountKey;
  stats: CombinedStats;
  pos: THREE.Vector3;
  h: number;
  md: number;
  sp: number;
  steer: number;
  drift: boolean;
  dd: number;
  charge: number;
  boost: number;
  spin: number;
  spinA: number;
  idx: number;
  lap: number;
  lapStartT: number;
  bestLapT: number | null;
  item: ItemType | null;
  pendingItem: ItemType | null;
  rouletteTime: number;
  rouletteTick: number;
  finished: boolean;
  finT: number;
  cls: number;
  lane: number;
  phase: number;
  itemT: number;
  lean: number;
  hop: number;
  wallT: number;
  invul: number;
  slot: number;
  visPitch: number;
  visPitchVel: number;
  visSquash: number;
  visSquashVel: number;
  visSteer: number;
  prevSp: number;
  prevBoost: number;
  wasHopping: boolean;
  prevX: number;
  prevZ: number;
}

interface BananaHazard {
  mesh: THREE.Mesh;
  owner: Racer;
  age: number;
}

interface MissileProjectile {
  mesh: THREE.Group;
  owner: Racer;
  target: Racer | null;
  h: number;
  age: number;
  idx: number;
}

interface RacerInput {
  steer: number;
  gas: number;
  brake: number;
  drift: boolean;
}

const ROULETTE_CYCLE: ItemType[] = ['boost', 'banana', 'missile'];

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const wrap = (a: number) => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
};

function segDistSq2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  px: number,
  pz: number,
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq <= 1e-6) return wx * wx + wz * wz;
  const t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / lenSq));
  const cx = ax + vx * t - px;
  const cz = az + vz * t - pz;
  return cx * cx + cz * cz;
}

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export class KartEngine {
  private readonly stageEl: HTMLElement;
  private readonly canvasEl: HTMLCanvasElement;
  private readonly bloomCtx: CanvasRenderingContext2D | null;
  private readonly miniCtx: CanvasRenderingContext2D | null;
  private readonly callbacks: EngineCallbacks;

  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly envTarget: THREE.WebGLRenderTarget;
  private readonly textures: ProceduralTextures;
  private readonly riders: RiderDef[];
  private readonly track: TrackWorld;
  private readonly dust: ParticlePool;
  private readonly sparks: ParticlePool;
  private readonly sound = new SoundEngine();
  private readonly rng = createRng(11);
  private bleoodAsset: CustomGlbAsset | null = null;

  private racers: Racer[] = [];
  private player: Racer | null = null;
  private bananas: BananaHazard[] = [];
  private missiles: MissileProjectile[] = [];

  private mode: GameMode = 'menu';
  private prePauseMode: 'countdown' | 'race' = 'race';
  private elapsed = 0;
  private cd = 0;
  private raceT = 0;
  private mountSel = 0;
  private riderSel = 0;
  private finMode = false;
  private lastBanner = '';
  private lastHudPush = 0;
  private finishTimerId = 0;
  private resultsShown = false;

  // Rocket start state
  private cdGasHoldTotal = 0;
  private cdGasReady = false;

  // Camera state
  private camH = 0;
  private camBank = 0;
  private camLookOff = 0;
  private shake = 0;
  private readonly camPos = new THREE.Vector3();

  // Reusable zero-GC scratch vectors
  private readonly _v1 = new THREE.Vector3();
  private readonly _v2 = new THREE.Vector3();
  private readonly _fwd = new THREE.Vector3();

  // Input state
  private readonly keys: Record<string, boolean> = {};
  private touchSteer = 0;
  private touchDrift = false;
  private touchGas = false;
  private touchItemQueued = false;
  private frontCamButton = false;
  private prevPadItem = false;
  private prevPadStart = false;

  // Shared hazard geometries/materials
  private readonly bananaGeo = new THREE.TorusGeometry(0.55, 0.2, 5, 8, Math.PI * 1.1);
  private readonly bananaMat = new THREE.MeshLambertMaterial({ color: 0xf0d030, flatShading: true });
  private readonly missileBodyGeo = new THREE.CylinderGeometry(0.28, 0.28, 1.6, 8);
  private readonly missileBodyMat = new THREE.MeshLambertMaterial({ color: 0xe8e4da, flatShading: true });
  private readonly missileNoseGeo = new THREE.ConeGeometry(0.28, 0.6, 8);
  private readonly missileNoseMat = new THREE.MeshLambertMaterial({ color: 0xd22a2a, flatShading: true });

  private frameId = 0;
  private lastNow = performance.now();
  private disposed = false;
  private contextLost = false;

  constructor(opts: {
    stage: HTMLElement;
    canvas: HTMLCanvasElement;
    bloomCanvas: HTMLCanvasElement;
    miniCanvas: HTMLCanvasElement;
    callbacks: EngineCallbacks;
  }) {
    this.stageEl = opts.stage;
    this.canvasEl = opts.canvas;
    this.bloomCtx = opts.bloomCanvas.getContext('2d');
    this.miniCtx = opts.miniCanvas.getContext('2d');
    this.callbacks = opts.callbacks;

    this.isSoftwareGl = detectSoftwareGl();
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvasEl,
      antialias: !this.isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(1);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(HAZE_COLOR, 45, 820);
    this.camera = new THREE.PerspectiveCamera(64, 1, 1, 3500);

    this.envTarget = createSunsetEnvTarget(this.renderer);
    this.scene.environment = this.envTarget.texture;

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso, this.rng);
    this.riders = createRidersCatalog(this.textures);

    // Render initial portraits synchronously, then upgrade Bleood (index 0) with its real 3D GLB model
    const portraits = generatePortraits(
      this.renderer,
      this.riders,
      this.rng,
      this.envTarget.texture,
      this.textures,
    );
    this.renderer.setClearColor(0x1b0f24, 1);
    this.callbacks.onPortraitsReady(portraits);

    void loadGlbFromUrl('/models/bleood.glb', 'Bleood')
      .then((asset) => {
        if (this.disposed) {
          disposeObject3D(asset.template);
          return;
        }
        this.bleoodAsset = asset;
        const bleoodThumb = generateCustomGlbPortrait(
          this.renderer,
          asset.template,
          this.envTarget.texture,
          false,
        );
        this.renderer.setClearColor(0x1b0f24, 1);
        const nextRiders = portraits.riders.slice();
        nextRiders[0] = bleoodThumb;
        this.callbacks.onPortraitsReady({
          riders: nextRiders,
          mounts: portraits.mounts,
        });
        if (this.mode === 'menu' || this.mode === 'select') {
          this.resetRace();
          this.setLights(0, false);
        }
      })
      .catch(() => {
        // Keep procedural fallback if model fails to load
      });

    this.track = buildTrackWorld(this.scene, this.textures, this.rng);
    this.dust = new ParticlePool(this.scene, 220, 2.6, false);
    this.sparks = new ParticlePool(this.scene, 260, 0.9, true);

    this.resetRace();
    this.setLights(0, false);
    this.resize();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    this.canvasEl.addEventListener('webglcontextlost', this.handleContextLost);
    this.canvasEl.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.lastNow = performance.now();
    this.scheduleNextTick();
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
  };

  private handleResize = (): void => {
    this.resize();
  };

  resize(): void {
    const w = this.stageEl.clientWidth || window.innerWidth;
    const h = this.stageEl.clientHeight || window.innerHeight;
    const sc = Math.min(1, 560 / Math.max(1, h));
    this.renderer.setSize(
      Math.max(2, Math.round(w * sc)),
      Math.max(2, Math.round(h * sc)),
      false,
    );
    this.camera.aspect = w / Math.max(1, h);
    if (this.mode === 'select' && w >= 900) {
      this.camera.setViewOffset(w, h, -w * 0.24, 0, w, h);
    } else {
      this.camera.clearViewOffset();
    }
    this.camera.updateProjectionMatrix();
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (e.repeat && (e.code === 'KeyE' || e.code === 'Enter' || e.code === 'ShiftLeft' || e.code === 'Escape' || e.code === 'KeyP')) {
      return;
    }
    this.keys[e.code] = true;

    if ((e.code === 'Escape' || e.code === 'KeyP') && (this.mode === 'race' || this.mode === 'countdown' || this.mode === 'paused')) {
      this.togglePause();
      return;
    }

    if (e.code === 'Enter') {
      if (this.mode === 'menu') {
        this.openSelect();
      } else if (this.mode === 'select') {
        this.startRace();
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys[e.code] = false;
  };

  openSelect(): void {
    this.sound.init();
    this.sound.beep(660, 0.08, 'triangle', 0.06);
    this.mode = 'select';
    this.callbacks.onModeChange('select');
    this.resize();
  }

  setMountSelection(index: number): void {
    this.mountSel = clamp(index, 0, MOUNT_KEYS.length - 1);
    this.sound.init();
    this.sound.beep(780, 0.06, 'triangle', 0.05);
    if (this.mode === 'menu' || this.mode === 'select') {
      this.resetRace();
      this.setLights(0, false);
    }
  }

  setRiderSelection(index: number): void {
    this.riderSel = clamp(index, 0, this.riders.length - 1);
    this.sound.init();
    this.sound.beep(880, 0.06, 'triangle', 0.05);
    if (this.mode === 'menu' || this.mode === 'select') {
      this.resetRace();
      this.setLights(0, false);
    }
  }

  setTouchSteer(val: number): void {
    this.touchSteer = val;
  }

  setTouchDrift(val: boolean): void {
    this.touchDrift = val;
  }

  setTouchGas(val: boolean): void {
    this.touchGas = val;
  }

  setFrontCam(val: boolean): void {
    this.frontCamButton = val;
  }

  triggerItem(): void {
    this.touchItemQueued = true;
  }

  setMuted(muted: boolean): void {
    this.sound.setMuted(muted);
  }

  isMuted(): boolean {
    return this.sound.isMuted();
  }

  togglePause(): void {
    if (this.mode === 'paused') {
      this.mode = this.prePauseMode;
      this.lastNow = performance.now();
      this.callbacks.onModeChange(this.mode);
      this.sound.beep(720, 0.07, 'triangle', 0.05);
    } else if (this.mode === 'race' || this.mode === 'countdown') {
      this.prePauseMode = this.mode;
      this.mode = 'paused';
      this.sound.updateEngine(0, false, false);
      this.callbacks.onModeChange('paused');
      this.sound.beep(420, 0.08, 'triangle', 0.05);
    }
  }

  startRace(): void {
    this.sound.init();
    this.resetRace();
    this.mode = 'countdown';
    this.cd = 4.2;
    this.cdGasHoldTotal = 0;
    this.cdGasReady = false;
    this.lastBanner = '';
    this.resultsShown = false;
    this.callbacks.onBannerChange('');
    this.callbacks.onModeChange('countdown');
    this.resize();
    if (this.player) {
      this.camPos.set(
        this.player.pos.x - Math.sin(this.player.h) * 6.4 - 6,
        6,
        this.player.pos.z - Math.cos(this.player.h) * 6.4,
      );
    }
    this.pushHud(true);
  }

  returnToMenu(): void {
    window.clearTimeout(this.finishTimerId);
    this.mode = 'menu';
    this.lastBanner = '';
    this.callbacks.onBannerChange('');
    this.callbacks.onModeChange('menu');
    this.resetRace();
    this.setLights(0, false);
    this.resize();
  }

  returnToSelect(): void {
    window.clearTimeout(this.finishTimerId);
    this.mode = 'select';
    this.lastBanner = '';
    this.callbacks.onBannerChange('');
    this.callbacks.onModeChange('select');
    this.resetRace();
    this.setLights(0, false);
    this.resize();
  }

  private gridPos(slot: number, out = new THREE.Vector3()): THREE.Vector3 {
    const row = Math.floor(slot / 2);
    const col = slot % 2;
    const back = 8 + row * 9;
    const i = ((-Math.round(back / this.track.DS)) % TRACK_SEGMENTS + TRACK_SEGMENTS) % TRACK_SEGMENTS;
    return this.track.pointAtOffset(i, (col ? 1 : -1) * 6.5, 0, out);
  }

  private nearest(r: Racer, full: boolean): number {
    const pts = this.track.pts;
    let best = 1e12;
    let bi = r.idx;
    if (full) {
      for (let i = 0; i < TRACK_SEGMENTS; i++) {
        const dx = pts[i].x - r.pos.x;
        const dz = pts[i].z - r.pos.z;
        const d = dx * dx + dz * dz;
        if (d < best) {
          best = d;
          bi = i;
        }
      }
    } else {
      for (let k = -40; k <= 40; k++) {
        const i = ((r.idx + k) % TRACK_SEGMENTS + TRACK_SEGMENTS) % TRACK_SEGMENTS;
        const dx = pts[i].x - r.pos.x;
        const dz = pts[i].z - r.pos.z;
        const d = dx * dx + dz * dz;
        if (d < best) {
          best = d;
          bi = i;
        }
      }
    }
    return bi;
  }

  private nearestIdxFor(p: THREE.Vector3, start: number): number {
    const pts = this.track.pts;
    let best = 1e12;
    let bi = start;
    for (let k = -30; k <= 30; k++) {
      const i = ((start + k) % TRACK_SEGMENTS + TRACK_SEGMENTS) % TRACK_SEGMENTS;
      const dx = pts[i].x - p.x;
      const dz = pts[i].z - p.z;
      const d = dx * dx + dz * dz;
      if (d < best) {
        best = d;
        bi = i;
      }
    }
    return bi;
  }

  private makeRacer(
    slot: number,
    riderIndex: number,
    riderDef: RiderDef,
    mountKey: MountKey,
    mcol: number,
    isPlayer: boolean,
  ): Racer {
    const mdl =
      riderIndex === 0 && this.bleoodAsset
        ? buildCustomGlbRacerModel(
            this.bleoodAsset,
            mountKey,
            mcol,
            {
              flip180: false,
              scale: mountKey === 'scooter' ? 1.28 : 1.44,
              heightOffset: 0,
              showSkeleton: false,
              playGlbAnim: false,
            },
            this.textures.glow,
            this.rng,
            this.textures,
          )
        : buildRacerModel(riderDef, mountKey, mcol, this.textures.glow, this.rng, this.textures);
    this.scene.add(mdl.root);
    return {
      name: isPlayer ? `${riderDef.name} (TÚ)` : riderDef.name,
      riderIndex,
      isPlayer,
      mdl,
      mountKey,
      stats: computeCombinedStats(riderIndex, mountKey),
      pos: new THREE.Vector3(),
      h: 0,
      md: 0,
      sp: 0,
      steer: 0,
      drift: false,
      dd: 0,
      charge: 0,
      boost: 0,
      spin: 0,
      spinA: 0,
      idx: 0,
      lap: -1,
      lapStartT: 0,
      bestLapT: null,
      item: null,
      pendingItem: null,
      rouletteTime: 0,
      rouletteTick: 0,
      finished: false,
      finT: 0,
      cls: 0.93 + this.rng() * 0.08,
      lane: (this.rng() - 0.5) * 14,
      phase: this.rng() * 6,
      itemT: 3 + this.rng() * 6,
      lean: 0,
      hop: 0,
      wallT: 0,
      invul: 0,
      slot,
      visPitch: 0,
      visPitchVel: 0,
      visSquash: 0,
      visSquashVel: 0,
      visSteer: 0,
      prevSp: 0,
      prevBoost: 0,
      wasHopping: false,
      prevX: 0,
      prevZ: 0,
    };
  }

  private resetRace(): void {
    window.clearTimeout(this.finishTimerId);
    while (this.racers.length) {
      const r = this.racers.pop();
      if (r) {
        r.mdl.disposeExtra?.();
        this.scene.remove(r.mdl.root);
        disposeObject3D(r.mdl.root);
      }
    }
    this.bananas.splice(0).forEach((b) => this.scene.remove(b.mesh));
    this.missiles.splice(0).forEach((m) => this.scene.remove(m.mesh));

    const myKey = MOUNT_KEYS[this.mountSel];
    const mkeys: MountKey[] = ['boar', 'moose', 'scooter', 'moto', 'seal', 'boar'];
    const mcols = [0, 0, 0, 0, 0, 0x6a4a3a];
    const aiPool = this.riders
      .map((def, idx) => ({ def, idx }))
      .filter((entry) => entry.idx !== this.riderSel);

    let ai = 0;
    for (let s = 0; s < 6; s++) {
      const isP = s === 4;
      let r: Racer;
      if (isP) {
        r = this.makeRacer(s, this.riderSel, this.riders[this.riderSel], myKey, 0, true);
      } else {
        const entry = aiPool[ai % aiPool.length];
        const mk = mkeys[ai % 6];
        r = this.makeRacer(s, entry.idx, entry.def, mk, mcols[ai % 6], false);
        ai++;
      }
      this.gridPos(s, r.pos);
      r.prevX = r.pos.x;
      r.prevZ = r.pos.z;
      r.idx = this.nearest(r, true);
      r.h = Math.atan2(this.track.T[0].x, this.track.T[0].z);
      r.md = r.h;
      r.lap = -1;
      r.mdl.root.position.copy(r.pos);
      r.mdl.root.rotation.y = r.h;
      this.racers.push(r);
      if (isP) this.player = r;
    }

    this.raceT = 0;
    this.resultsShown = false;
    this.track.marshal.visible = true;
    this.setFinish(false);
    (this.track.glow.material as THREE.MeshBasicMaterial).opacity = 0;
    this.track.itemBoxes.forEach((box) => {
      box.mesh.visible = true;
      box.respawn = 0;
      box.aiCooldown = 0;
      box.mesh.scale.setScalar(1);
    });
    if (this.player) {
      const showcase = this.mode === 'menu' || this.mode === 'select';
      this.track.pedestal.visible = showcase;
      this.track.pedestal.position.set(this.player.pos.x, 0.04, this.player.pos.z);
      if (showcase) {
        // Punchy turntable drop-in bounce on selection / menu entry
        this.player.visSquash = -0.14;
        this.player.visSquashVel = 2.6;
        this.player.visPitch = -0.08;
        this.player.visPitchVel = 1.4;
      }
    }
  }

  private setLights(n: number, green: boolean): void {
    for (const l of this.track.lights) {
      const on = green ? true : l.row < n;
      l.mat.color.setHex(green ? 0x30ff50 : on ? 0xff2a1a : 0x3a0a0a);
    }
  }

  private setFinish(f: boolean): void {
    this.finMode = f;
    for (const s of this.track.signs) {
      const mat = s.material as THREE.MeshBasicMaterial;
      mat.map = f ? this.textures.signFinish : this.textures.signStart;
      mat.needsUpdate = true;
    }
    this.setLights(0, f);
  }

  private rankList(): Racer[] {
    return this.racers.slice().sort((a, b) => {
      if (a.finished && b.finished) return a.finT - b.finT;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.lap * TRACK_SEGMENTS + b.idx - (a.lap * TRACK_SEGMENTS + a.idx);
    });
  }

  private giveItem(r: Racer): void {
    const rk = this.rankList().indexOf(r);
    const x = this.rng();
    let chosen: ItemType;
    if (rk <= 1) chosen = x < 0.45 ? 'banana' : x < 0.8 ? 'boost' : 'missile';
    else if (rk <= 3) chosen = x < 0.2 ? 'banana' : x < 0.6 ? 'boost' : 'missile';
    else chosen = x < 0.1 ? 'banana' : x < 0.65 ? 'boost' : 'missile';

    if (r.isPlayer) {
      r.pendingItem = chosen;
      r.rouletteTime = 0.85;
      r.rouletteTick = 0;
      this.sound.beep(620, 0.05, 'triangle', 0.05);
      this.pushHud(true);
    } else {
      r.item = chosen;
    }
  }

  private lockRoulette(r: Racer): void {
    if (!r.pendingItem) return;
    r.item = r.pendingItem;
    r.pendingItem = null;
    r.rouletteTime = 0;
    if (r.isPlayer) {
      this.sound.beep(880, 0.1);
      window.setTimeout(() => {
        if (!this.disposed) this.sound.beep(1320, 0.12);
      }, 80);
      this.pushHud(true);
    }
  }

  private useItem(r: Racer): void {
    if (r.isPlayer && r.pendingItem) {
      this.lockRoulette(r);
      return;
    }
    if (!r.item || (this.mode !== 'race' && this.mode !== 'done')) return;
    const it = r.item;
    r.item = null;
    const fx = Math.sin(r.h);
    const fz = Math.cos(r.h);

    if (it === 'boost') {
      const dur = 1.65 + r.stats.turbo * 0.05;
      this.applyBoost(r, dur, true);
    } else if (it === 'banana') {
      const mesh = new THREE.Mesh(this.bananaGeo, this.bananaMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(r.pos.x - fx * 3.4, 0.5, r.pos.z - fz * 3.4);
      mesh.rotation.z = this.rng() * 6;
      this.scene.add(mesh);
      this.bananas.push({ mesh, owner: r, age: 0 });
    } else if (it === 'missile') {
      const g = new THREE.Group();
      const b = new THREE.Mesh(this.missileBodyGeo, this.missileBodyMat);
      b.rotation.x = Math.PI / 2;
      g.add(b);
      const n = new THREE.Mesh(this.missileNoseGeo, this.missileNoseMat);
      n.rotation.x = Math.PI / 2;
      n.position.z = 1.1;
      g.add(n);
      g.position.set(r.pos.x + fx * 3, 1.3, r.pos.z + fz * 3);
      this.scene.add(g);

      const rk = this.rankList();
      const ix = rk.indexOf(r);
      const target = ix > 0 ? rk[ix - 1] : null;
      this.missiles.push({ mesh: g, owner: r, target, h: r.h, age: 0, idx: r.idx });
      if (r.isPlayer) this.sound.sweep(300, 900, 0.4, 0.06);
    }

    if (r.isPlayer) {
      this.pushHud(true);
    }
  }

  private applyBoost(r: Racer, d: number, withSound: boolean): void {
    r.boost = Math.max(r.boost, d);
    r.sp = Math.max(r.sp, 68);
    r.visPitchVel -= 2.3;
    r.visSquashVel += 1.5;
    if (r.isPlayer) {
      this.callbacks.onFlash();
      if (withSound) this.sound.sweep(200, 1400, 0.5, 0.07);
    }
  }

  private hitSpin(r: Racer): void {
    if (r.invul > 0) return;
    r.spin = 1.1;
    r.spinA = 0;
    r.sp *= 0.35;
    r.boost = 0;
    r.drift = false;
    r.invul = 2.2;
    r.visSquashVel -= 2.8;
    r.visPitchVel += 2.0;
    if (r.isPlayer) this.sound.sweep(500, 90, 0.5, 0.08);
  }

  private onPlayerFinish(): void {
    if (this.resultsShown) return;
    this.resultsShown = true;
    this.mode = 'done';
    this.callbacks.onModeChange('done');
    this.callbacks.onBannerChange('META');

    this.finishTimerId = window.setTimeout(() => {
      if (this.disposed) return;
      this.callbacks.onBannerChange('');
      const rk = this.rankList();
      const rows: RaceResultRow[] = rk.map((r) => ({
        name: r.name,
        riderIndex: r.riderIndex,
        isPlayer: r.isPlayer,
        finished: r.finished,
        finishTime: r.finished ? r.finT : null,
        bestLapTime: r.bestLapT,
        mountKey: r.mountKey,
        mountName: MOUNT_LABELS[r.mountKey],
      }));
      const playerPlace = rk.findIndex((r) => r.isPlayer) + 1;
      this.callbacks.onResults(rows, playerPlace);
    }, 1800);
  }

  private updateCountdown(dt: number): void {
    this.cd -= dt;

    // Rocket start rev tracking
    const gasHeld = !!(this.keys.ArrowUp || this.keys.KeyW || this.touchGas || this.pollGamepad().gas > 0);
    if (gasHeld) {
      this.cdGasHoldTotal += dt;
      if (this.cd <= 1.25 && this.cd > 0.2) {
        this.cdGasReady = true;
      }
    } else {
      this.cdGasHoldTotal = 0;
      this.cdGasReady = false;
    }

    if (this.cd > 0.2) {
      const lights = this.cd > 3.2 ? 0 : this.cd > 2.2 ? 1 : this.cd > 1.2 ? 2 : 3;
      this.setLights(lights === 3 ? 4 : lights, false);
      (this.track.glow.material as THREE.MeshBasicMaterial).opacity =
        lights >= 3 ? 0.5 : lights >= 1 ? 0.2 : 0;
      const num = this.cd > 3.2 ? '' : this.cd > 2.2 ? '3' : this.cd > 1.2 ? '2' : '1';
      if (num !== this.lastBanner) {
        this.lastBanner = num;
        this.callbacks.onBannerChange(num);
        if (num) this.sound.beep(440, 0.2, 'square', 0.07);
      }
    } else {
      this.mode = 'race';
      this.callbacks.onModeChange('race');
      this.setLights(3, true);
      (this.track.glow.material as THREE.MeshBasicMaterial).opacity = 0;
      this.track.marshal.visible = false;
      this.lastBanner = '¡YA!';
      this.callbacks.onBannerChange('¡YA!');
      this.sound.beep(880, 0.5, 'square', 0.08);

      if (this.player) {
        if (this.cdGasHoldTotal > 2.75) {
          this.player.spin = 0.55;
          this.player.spinA = 0;
          this.callbacks.onToast('¡MOTOR AHOGADO!', 1100);
          this.sound.sweep(240, 80, 0.4, 0.07);
        } else if (gasHeld && this.cdGasReady) {
          this.applyBoost(this.player, 1.45, true);
          this.callbacks.onToast('¡SALIDA TURBO!', 1300);
        }
      }

      window.setTimeout(() => {
        if (!this.disposed && this.lastBanner === '¡YA!') {
          this.lastBanner = '';
          this.callbacks.onBannerChange('');
        }
      }, 900);
    }
  }

  private updateRacer(r: Racer, dt: number, inp: RacerInput): void {
    const pts = this.track.pts;
    const NR = this.track.NR;
    const T = this.track.T;
    r.prevX = r.pos.x;
    r.prevZ = r.pos.z;

    // Update roulette timer
    if (r.isPlayer && r.pendingItem) {
      r.rouletteTime -= dt;
      r.rouletteTick += dt;
      if (r.rouletteTick >= 0.09) {
        r.rouletteTick = 0;
        this.sound.beep(620, 0.03, 'triangle', 0.035);
      }
      if (r.rouletteTime <= 0) {
        this.lockRoulette(r);
      }
    }

    r.invul = Math.max(0, r.invul - dt);
    const racing = this.mode === 'race' || this.mode === 'done';
    let gas = racing ? inp.gas : 0;
    const brake = racing ? inp.brake : 0;
    let steer = racing ? inp.steer : 0;

    if (r.spin > 0) {
      r.spin -= dt;
      gas = 0;
      steer = 0;
      r.spinA += (dt * Math.PI * 2) / 1.1;
      r.sp *= Math.pow(0.2, dt);
    }

    const i0 = r.idx;
    r.idx = this.nearest(r, false);
    if (i0 > TRACK_SEGMENTS * 0.75 && r.idx < TRACK_SEGMENTS * 0.25) {
      // Completed a lap if r.lap >= 0
      if (r.lap >= 0) {
        const lapDur = this.raceT - r.lapStartT;
        if (lapDur > 4 && (r.bestLapT === null || lapDur < r.bestLapT)) {
          r.bestLapT = lapDur;
        }
      }
      r.lap++;
      r.lapStartT = this.raceT;

      if (r.lap >= 1 && r.lap < LAPS && r.isPlayer) {
        if (r.lap === LAPS - 1) {
          this.callbacks.onToast('¡ÚLTIMA VUELTA!', 1700);
          this.sound.beep(660, 0.09, 'square', 0.06);
          window.setTimeout(() => {
            if (!this.disposed) this.sound.beep(880, 0.09, 'square', 0.06);
          }, 95);
          window.setTimeout(() => {
            if (!this.disposed) this.sound.beep(1174, 0.18, 'square', 0.07);
          }, 190);
        } else {
          this.callbacks.onToast(`VUELTA ${r.lap + 1} / ${LAPS}`, 1500);
        }
      }
      if (r.lap >= LAPS && !r.finished) {
        r.finished = true;
        r.finT = this.raceT;
        if (r.isPlayer) this.onPlayerFinish();
      }
    } else if (i0 < TRACK_SEGMENTS * 0.25 && r.idx > TRACK_SEGMENTS * 0.75) {
      r.lap--;
    }

    const relX = r.pos.x - pts[r.idx].x;
    const relZ = r.pos.z - pts[r.idx].z;
    const lat = relX * NR[r.idx].x + relZ * NR[r.idx].z;
    const off = Math.abs(lat) > TRACK_WIDTH / 2 + 0.5;

    const baseTopSpeed = 57 + r.stats.speed * 1.1;
    let maxS = baseTopSpeed * (r.isPlayer ? 1 : r.cls);
    if (r.boost > 0) maxS = 94 + r.stats.turbo * 0.5;
    else if (off) maxS *= r.stats.offroad;
    if (r.drift && r.boost <= 0) maxS *= 0.97;

    const accelRate = 29 + r.stats.accel * 1.7;
    if (gas > 0) {
      if (r.sp < maxS) r.sp += (r.boost > 0 ? 72 : accelRate) * gas * dt;
      else r.sp -= 40 * dt;
    } else {
      r.sp -= (brake > 0 ? 0 : 10) * dt;
    }
    if (brake > 0) r.sp -= 74 * brake * dt;
    if (r.sp > maxS) r.sp -= 30 * dt;
    r.sp = clamp(r.sp, -12, 102);
    if (r.boost > 0) r.boost -= dt;

    if (racing && inp.drift && !r.drift && Math.abs(steer) > 0.3 && r.sp > 26 && r.spin <= 0) {
      r.drift = true;
      r.dd = Math.sign(steer);
      r.charge = 0;
      r.hop = 0.28;
    }

    const turnRate = 1.9 + r.stats.handling * 0.11;
    const turboBoostMul = 0.85 + r.stats.turbo * 0.04;
    let rate = steer * turnRate * clamp(Math.abs(r.sp) / 24, 0, 1) * (r.sp < 0 ? -1 : 1);
    if (r.drift) {
      if (!inp.drift || r.sp < 18) {
        if (r.charge >= 3.2) this.applyBoost(r, 2.15 * turboBoostMul, true);
        else if (r.charge >= 2.0) this.applyBoost(r, 1.45 * turboBoostMul, true);
        else if (r.charge >= 1.0) this.applyBoost(r, 0.85 * turboBoostMul, true);
        r.drift = false;
      } else {
        const s2 = clamp(r.dd * 0.6 + steer * 0.45, -1, 1);
        rate = s2 * (turnRate + 0.38);
        const chargeRate = 0.95 + r.stats.turbo * 0.05;
        r.charge += dt * chargeRate * (1 + 0.4 * Math.abs(steer * r.dd > 0 ? steer : 0));
        const sinH = Math.sin(r.h);
        const cosH = Math.cos(r.h);
        const sparkBurst = r.charge >= 3.2 ? 3 : r.charge >= 2.0 ? 2 : 1;
        for (const s of [-1, 1]) {
          const rx = sinH * -1.42 + cosH * s * 0.72;
          const rz = cosH * -1.42 - sinH * s * 0.72;
          for (let b = 0; b < sparkBurst; b++) {
            const col =
              r.charge >= 3.2
                ? (this.rng() < 0.5 ? 0xd840ff : 0xff58e8)
                : r.charge >= 2.0
                  ? (this.rng() < 0.5 ? 0xff7a20 : 0xff003c)
                  : (this.rng() < 0.5 ? 0x28a8ff : 0x86e8ff);
            this.sparks.emit(
              r.pos.x + rx + (this.rng() - 0.5) * 0.22,
              0.28 + this.rng() * 0.14,
              r.pos.z + rz + (this.rng() - 0.5) * 0.22,
              -sinH * (3 + this.rng() * 4) + (this.rng() - 0.5) * 5,
              2.2 + this.rng() * 3.6,
              -cosH * (3 + this.rng() * 4) + (this.rng() - 0.5) * 5,
              col,
              0.38,
            );
          }
        }
      }
    }

    r.h += rate * dt;
    const dAng = wrap(r.h - r.md);
    r.md += dAng * Math.min(1, (r.drift ? 2.2 : 9) * dt);
    r.pos.x += Math.sin(r.md) * r.sp * dt;
    r.pos.z += Math.cos(r.md) * r.sp * dt;

    // Wall bounds
    const rel2X = r.pos.x - pts[r.idx].x;
    const rel2Z = r.pos.z - pts[r.idx].z;
    const lat2 = rel2X * NR[r.idx].x + rel2Z * NR[r.idx].z;
    const lim = TRACK_WIDTH / 2 + 3.4;
    if (Math.abs(lat2) > lim) {
      const ex = lat2 - Math.sign(lat2) * lim;
      r.pos.x -= NR[r.idx].x * ex;
      r.pos.z -= NR[r.idx].z * ex;
      if (r.wallT <= 0) {
        r.sp *= 0.7;
        r.wallT = 0.25;
        if (r.isPlayer) this.sound.beep(110, 0.15, 'sawtooth', 0.1);
        for (let k = 0; k < 8; k++) {
          this.sparks.emit(
            r.pos.x,
            0.8,
            r.pos.z,
            (this.rng() - 0.5) * 8,
            this.rng() * 5,
            (this.rng() - 0.5) * 8,
            0xffd890,
            0.4,
          );
        }
      }
      const th = Math.atan2(T[r.idx].x, T[r.idx].z);
      r.h += wrap(th - r.h) * 0.15;
      r.md += wrap(th - r.md) * 0.3;
      r.drift = false;
    }
    r.wallT -= dt;

    // Dust & boost trails
    if (Math.abs(r.sp) > 10 && (off || r.drift || r.spin > 0) && this.rng() < 0.7) {
      this.dust.emit(
        r.pos.x - Math.sin(r.h) * 1.5,
        0.3,
        r.pos.z - Math.cos(r.h) * 1.5,
        (this.rng() - 0.5) * 3,
        1 + this.rng() * 2,
        (this.rng() - 0.5) * 3,
        0xd8b078,
        0.8,
      );
    }

    if (r.boost > 0) {
      const bpx = r.pos.x - Math.sin(r.h) * 1.8;
      const bpy = 1.1;
      const bpz = r.pos.z - Math.cos(r.h) * 1.8;
      const ac = MOUNT_AURA[r.mountKey];
      for (let k = 0; k < 5; k++) {
        const col =
          ac === 0xff58e8
            ? this.rng() < 0.5
              ? 0xff58e8
              : 0xffa6ff
            : ac === 0x28b8ff
              ? this.rng() < 0.5
                ? 0x28b8ff
                : 0x86e8ff
              : this.rng() < 0.5
                ? 0xff7a20
                : 0xffd048;
        this.sparks.emit(
          bpx + (this.rng() - 0.5) * 2.5,
          bpy + this.rng() * 2.2,
          bpz + (this.rng() - 0.5) * 2.5,
          -Math.sin(r.h) * 9 + (this.rng() - 0.5) * 3.5,
          2.2 + this.rng() * 5.2,
          -Math.cos(r.h) * 9 + (this.rng() - 0.5) * 3.5,
          col,
          0.52,
        );
      }
    }

    r.mdl.aura.visible = r.boost > 0;
    if (r.boost > 0) {
      const s = 7 + Math.sin(this.elapsed * 30) * 0.8;
      r.mdl.aura.scale.set(s, s, 1);
    }

    // Limb / wheel / articulated mount animation + spring chassis physics
    const accel = (r.sp - r.prevSp) / Math.max(0.001, dt);
    r.prevSp = r.sp;
    if (r.boost > 0 && r.prevBoost <= 0) {
      r.visPitchVel -= 2.0;
      r.visSquashVel += 1.3;
    }
    r.prevBoost = r.boost;

    const speedNorm = clamp(Math.abs(r.sp) / 65, 0, 1);
    const revving =
      this.mode === 'countdown' &&
      r.isPlayer &&
      !!(this.keys.ArrowUp || this.keys.KeyW || this.touchGas || this.pollGamepad().gas > 0);

    r.visSteer += (steer - r.visSteer) * (1 - Math.exp(-12 * dt));
    r.phase += dt * Math.abs(r.sp) * 0.32;
    const mt = r.mdl.mount;
    const amp = clamp(Math.abs(r.sp) / 60, 0, 1) * mt.amp;

    if (r.mountKey === 'seal') {
      mt.legs.forEach((l, i) => {
        const side = i === 0 ? -1 : 1;
        const flapP = r.phase * 1.08 + i * Math.PI;
        l.rotation.x = Math.sin(flapP) * amp * 1.1;
        l.rotation.z = side * (0.18 + Math.cos(flapP) * 0.24 * clamp(speedNorm, 0.15, 1));
      });
      if (mt.tail) {
        mt.tail.rotation.x = Math.sin(r.phase * 1.35) * (0.1 + speedNorm * 0.2);
        mt.tail.rotation.y = Math.cos(r.phase * 0.9) * (0.08 + speedNorm * 0.12) - r.visSteer * 0.18;
      }
    } else {
      const gallopOffsets = [0, 0.52, 2.55, 3.05];
      mt.legs.forEach((l, i) => {
        const p = r.phase + gallopOffsets[i % 4];
        l.rotation.x = (Math.sin(p) + 0.22 * Math.sin(2 * p)) * amp;
      });
    }

    if (mt.head) {
      const headBob = Math.sin(r.phase * 2) * 0.065 * speedNorm;
      const headTurn = r.visSteer * (r.drift ? 0.34 : 0.24);
      mt.head.rotation.set(
        headBob - (r.boost > 0 ? 0.14 : 0) + (revving ? Math.sin(this.elapsed * 42) * 0.025 : 0),
        headTurn,
        -r.visSteer * 0.11,
      );
    }

    if (mt.steerFork) {
      mt.steerFork.rotation.y = r.drift
        ? r.visSteer * 0.26 - r.dd * 0.22
        : r.visSteer * 0.42;
    }

    if (mt.wheels) {
      const wheelSpin = r.sp * dt * 3 + (revving ? dt * 6 : 0);
      for (const w of mt.wheels) {
        w.rotation.x += wheelSpin;
      }
    }

    // Hop launch & landing squash-and-stretch spring
    r.hop = Math.max(0, r.hop - dt);
    const isHopping = r.hop > 0;
    if (isHopping && !r.wasHopping) {
      r.visSquashVel += 2.2;
    } else if (!isHopping && r.wasHopping) {
      r.visSquashVel -= 3.8;
      r.visPitchVel += 0.9;
    }
    r.wasHopping = isHopping;

    const targetPitch =
      (r.boost > 0 ? -0.105 : clamp(-accel * 0.0022, -0.09, 0.08)) +
      (mt.amp > 0 ? Math.cos(r.phase * 2) * 0.036 * speedNorm : 0) +
      (revving ? -0.025 + Math.sin(this.elapsed * 46) * 0.012 : 0);

    r.visPitchVel += ((targetPitch - r.visPitch) * 145 - r.visPitchVel * 16) * dt;
    r.visPitch += r.visPitchVel * dt;

    r.visSquashVel += (-r.visSquash * 185 - r.visSquashVel * 14) * dt;
    r.visSquash = clamp(r.visSquash + r.visSquashVel * dt, -0.22, 0.24);

    const bob =
      Math.abs(Math.sin(r.phase)) * 0.12 * clamp(Math.abs(r.sp) / 50, 0, 1) +
      (r.hop > 0 ? Math.sin((r.hop / 0.28) * Math.PI) * 0.45 : 0) +
      (revving ? Math.abs(Math.sin(this.elapsed * 44)) * 0.035 : 0);
    r.lean += (clamp(steer * -0.22 * (r.drift ? 1.4 : 1), -0.4, 0.4) - r.lean) * Math.min(1, 8 * dt);

    const sy = clamp(1 + r.visSquash, 0.78, 1.24);
    const sxz = 1 / Math.sqrt(sy);

    r.mdl.root.position.copy(r.pos);
    r.mdl.root.rotation.y = r.h + (r.spin > 0 ? r.spinA : 0) + (r.drift ? r.dd * 0.3 : 0);
    r.mdl.tilt.position.y = bob;
    r.mdl.tilt.rotation.x = r.visPitch;
    r.mdl.tilt.rotation.z = r.lean;
    r.mdl.tilt.scale.set(sxz, sy, sxz);

    const shadowShrink = 1 - clamp(bob * 0.22, 0, 0.22);
    r.mdl.shadow.scale.set(0.9 * shadowShrink, 1.5 * shadowShrink, 1);
    r.mdl.shadow.visible = true;
    r.mdl.updateRig?.({
      dt,
      steer,
      drift: r.drift,
      speedNorm,
      elapsed: this.elapsed,
      boost: r.boost > 0,
      spin: r.spin,
      accel,
      showcase: false,
      finished: r.finished,
      revving,
    });
  }

  private aiInput(r: Racer, dt: number): RacerInput {
    const look = Math.round(12 + (Math.abs(r.sp) * 0.35) / this.track.DS * 1.2);
    const j = (r.idx + look) % TRACK_SEGMENTS;
    const lane = r.lane + Math.sin(this.raceT * 0.4 + r.phase) * 3;
    const tp = this.track.pointAtOffset(j, lane, 0, this._v1);
    const des = Math.atan2(tp.x - r.pos.x, tp.z - r.pos.z);
    const err = wrap(des - r.h);
    const steer = clamp(err * 2.4, -1, 1);

    const tAhead = this.track.T[(r.idx + 45) % TRACK_SEGMENTS];
    const tCur = this.track.T[r.idx];
    const ca = Math.abs(wrap(Math.atan2(tAhead.x, tAhead.z) - Math.atan2(tCur.x, tCur.z)));
    const gas = ca > 0.7 && r.sp > 45 ? 0.3 : 1;

    const pr = this.player ? this.player.lap * TRACK_SEGMENTS + this.player.idx : 0;
    const me = r.lap * TRACK_SEGMENTS + r.idx;
    const dgap = (me - pr) / TRACK_SEGMENTS;
    r.cls = clamp(0.97 - dgap * 0.35 + (r.slot % 3) * 0.012, 0.88, 1.07);

    r.itemT -= dt;
    if (r.item && r.itemT <= 0) {
      this.useItem(r);
      r.itemT = 4 + this.rng() * 8;
    }
    return { steer, gas, brake: 0, drift: false };
  }

  private pollGamepad(): RacerInput & { item: boolean; frontCam: boolean; start: boolean } {
    try {
      const pads = navigator.getGamepads?.();
      const pad = pads?.[0];
      if (!pad) return { steer: 0, gas: 0, brake: 0, drift: false, item: false, frontCam: false, start: false };
      const ax = pad.axes[0] ?? 0;
      const dLeft = pad.buttons[14]?.pressed ? 1 : 0;
      const dRight = pad.buttons[15]?.pressed ? 1 : 0;
      const rawSteer = Math.abs(ax) > 0.16 ? -ax : dLeft - dRight;
      const gas = pad.buttons[0]?.pressed || (pad.buttons[7]?.value ?? 0) > 0.25 ? 1 : 0;
      const brake = pad.buttons[1]?.pressed || pad.buttons[2]?.pressed ? 1 : 0;
      const drift = !!(pad.buttons[5]?.pressed || pad.buttons[4]?.pressed);
      const item = !!(pad.buttons[3]?.pressed || (pad.buttons[6]?.value ?? 0) > 0.3);
      const frontCam = !!pad.buttons[10]?.pressed;
      const start = !!pad.buttons[9]?.pressed;
      return { steer: clamp(rawSteer, -1, 1), gas, brake, drift, item, frontCam, start };
    } catch {
      return { steer: 0, gas: 0, brake: 0, drift: false, item: false, frontCam: false, start: false };
    }
  }

  private playerInput(): RacerInput {
    const pad = this.pollGamepad();
    const l = (this.keys.ArrowLeft || this.keys.KeyA ? 1 : 0) + (this.touchSteer < 0 ? 1 : 0);
    const rr = (this.keys.ArrowRight || this.keys.KeyD ? 1 : 0) + (this.touchSteer > 0 ? 1 : 0);
    const kbSteer = clamp(l - rr, -1, 1);
    const steer = Math.abs(kbSteer) > 0.05 ? kbSteer : pad.steer;
    return {
      steer,
      gas: this.keys.ArrowUp || this.keys.KeyW || this.touchGas || pad.gas > 0 ? 1 : 0,
      brake: this.keys.ArrowDown || this.keys.KeyS || pad.brake > 0 ? 1 : 0,
      drift: !!(this.keys.Space || this.touchDrift || pad.drift),
    };
  }

  private updateObjects(dt: number): void {
    const canCollect = this.mode === 'race' || this.mode === 'done';
    const player = this.player;

    this.track.itemBoxes.forEach((it, i) => {
      it.mesh.rotation.y += dt * 2.2;
      it.mesh.rotation.x = 0.3 + Math.cos(this.elapsed * 2.2 + i) * 0.14;
      it.mesh.rotation.z = Math.sin(this.elapsed * 2.5 + i) * 0.16;
      it.mesh.position.y = 1.72 + Math.sin(this.elapsed * 2.4 + i) * 0.28;
      const pulse = 1 + Math.sin(this.elapsed * 3.8 + i * 1.4) * 0.06;
      it.mesh.scale.setScalar(pulse);

      if (it.aiCooldown > 0) {
        it.aiCooldown = Math.max(0, it.aiCooldown - dt);
      }

      if (it.respawn > 0) {
        it.respawn -= dt;
        if (it.respawn <= 0) {
          it.respawn = 0;
          it.mesh.visible = true;
        }
        return;
      }

      if (!canCollect) return;

      // Player gets priority and swept segment collision so high-speed karts never tunnel past boxes
      if (player && !player.item && !player.pendingItem) {
        if (segDistSq2D(player.prevX, player.prevZ, player.pos.x, player.pos.z, it.pos.x, it.pos.z) <= 16) {
          it.mesh.visible = false;
          it.respawn = 1.6;
          this.giveItem(player);
          const burstCols = [0xffd44a, 0xff73b6, 0x58ccff];
          for (let k = 0; k < 14; k++) {
            this.sparks.emit(
              it.pos.x + (this.rng() - 0.5) * 0.8,
              1.6 + (this.rng() - 0.5) * 0.6,
              it.pos.z + (this.rng() - 0.5) * 0.8,
              (this.rng() - 0.5) * 14,
              2.5 + this.rng() * 7,
              (this.rng() - 0.5) * 14,
              burstCols[k % burstCols.length],
              0.46,
            );
          }
          return;
        }
      }

      // AI racers use an independent cooldown without hiding the player's visible item boxes
      if (it.aiCooldown <= 0) {
        for (const r of this.racers) {
          if (r.isPlayer || r.item || r.pendingItem || r.finished) continue;
          if (segDistSq2D(r.prevX, r.prevZ, r.pos.x, r.pos.z, it.pos.x, it.pos.z) <= 14) {
            it.aiCooldown = 2.6;
            this.giveItem(r);
            break;
          }
        }
      }
    });

    for (let i = this.bananas.length - 1; i >= 0; i--) {
      const b = this.bananas[i];
      b.age += dt;
      let hit = false;
      for (const r of this.racers) {
        if (b.age < 0.5 && r === b.owner) continue;
        const dx = r.pos.x - b.mesh.position.x;
        const dz = r.pos.z - b.mesh.position.z;
        if (dx * dx + dz * dz < 4.2 && r.invul <= 0) {
          this.hitSpin(r);
          hit = true;
          break;
        }
      }
      if (hit || b.age > 40) {
        this.scene.remove(b.mesh);
        this.bananas.splice(i, 1);
      }
    }

    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.age += dt;
      let hit = false;
      if (m.target && !m.target.finished) {
        const dx = m.target.pos.x - m.mesh.position.x;
        const dz = m.target.pos.z - m.mesh.position.z;
        const des = Math.atan2(dx, dz);
        m.h += clamp(wrap(des - m.h), -3 * dt, 3 * dt);
      } else {
        const j = (m.idx + 18) % TRACK_SEGMENTS;
        const pt = this.track.pts[j];
        const des = Math.atan2(pt.x - m.mesh.position.x, pt.z - m.mesh.position.z);
        m.h += clamp(wrap(des - m.h), -3 * dt, 3 * dt);
      }
      m.mesh.position.x += Math.sin(m.h) * 105 * dt;
      m.mesh.position.z += Math.cos(m.h) * 105 * dt;
      m.mesh.rotation.y = m.h;
      m.idx = this.nearestIdxFor(m.mesh.position, m.idx);

      this.sparks.emit(
        m.mesh.position.x - Math.sin(m.h) * 1.2,
        1.3,
        m.mesh.position.z - Math.cos(m.h) * 1.2,
        (this.rng() - 0.5) * 2,
        this.rng() * 2,
        (this.rng() - 0.5) * 2,
        0xffa040,
        0.3,
      );

      for (const r of this.racers) {
        if (r === m.owner && m.age < 0.6) continue;
        const dx = r.pos.x - m.mesh.position.x;
        const dz = r.pos.z - m.mesh.position.z;
        if (dx * dx + dz * dz < 7) {
          this.hitSpin(r);
          hit = true;
          for (let k = 0; k < 30; k++) {
            this.sparks.emit(
              r.pos.x,
              1.2,
              r.pos.z,
              (this.rng() - 0.5) * 18,
              this.rng() * 12,
              (this.rng() - 0.5) * 18,
              k % 2 ? 0xffb040 : 0xff4a20,
              0.7,
            );
          }
          if (r.isPlayer) this.callbacks.onToast('¡TE HAN DADO!', 1200);
          break;
        }
      }

      if (hit || m.age > 7) {
        this.scene.remove(m.mesh);
        this.missiles.splice(i, 1);
      }
    }
  }

  private separate(): void {
    for (let a = 0; a < this.racers.length; a++) {
      for (let b = a + 1; b < this.racers.length; b++) {
        const A = this.racers[a];
        const B = this.racers[b];
        const dx = B.pos.x - A.pos.x;
        const dz = B.pos.z - A.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 5.8 && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          const ov = (2.4 - d) / 2;
          const nx = dx / d;
          const nz = dz / d;
          A.pos.x -= nx * ov;
          A.pos.z -= nz * ov;
          B.pos.x += nx * ov;
          B.pos.z += nz * ov;
          const avg = (A.sp + B.sp) / 2;
          A.sp += (avg - A.sp) * 0.2;
          B.sp += (avg - B.sp) * 0.2;
        }
      }
    }
  }

  private updateCamera(dt: number): void {
    const r = this.player;
    if (!r) return;

    if (this.mode === 'menu' || this.mode === 'select') {
      const isSel = this.mode === 'select';
      this.track.pedestal.visible = true;
      this.track.pedestal.position.set(r.pos.x, 0.04, r.pos.z);
      this.track.pedestal.rotation.y = this.elapsed * (isSel ? 0.55 : 0.35);

      const a = this.elapsed * (isSel ? 0.55 : 0.35) + 0.55;
      const R = isSel ? 6.0 : 6.8;
      this.camera.position.set(
        r.pos.x + Math.sin(r.h + a) * R,
        isSel ? 2.55 : 2.9,
        r.pos.z + Math.cos(r.h + a) * R,
      );
      this.camera.lookAt(r.pos.x, isSel ? 1.85 : 2.1, r.pos.z);
      this.camPos.copy(this.camera.position);
      this.camH = r.h;
      this.camera.fov += ((isSel ? 48 : 50) - this.camera.fov) * 0.1;
      this.camera.updateProjectionMatrix();
      return;
    }
    this.track.pedestal.visible = false;

    if (this.mode === 'countdown' && this.cd > 1.3) {
      const p0 = this.track.pts[0];
      const t0 = this.track.T[0];
      const k = clamp((4.2 - this.cd) / 3, 0, 1);
      const d = 46 - k * 10;
      this.camera.position.set(p0.x + t0.x * d, 5.5 - k * 1.5, p0.z + t0.z * d);
      this.camera.lookAt(p0.x - t0.x * 14, 3.4, p0.z - t0.z * 14);
      this.camera.fov = 52;
      this.camera.updateProjectionMatrix();
      this.camPos.copy(this.camera.position);
      this.camH = r.h;
      return;
    }

    const pad = this.pollGamepad();
    const front = this.mode === 'done' || !!this.keys.KeyC || this.frontCamButton || pad.frontCam;
    const target = r.h * 0.65 + r.md * 0.35;
    this.camH += wrap(target - this.camH) * (1 - Math.exp(-dt * 5));
    const dist = 5.2 + clamp(r.sp, 0, 90) * 0.02 + (r.boost > 0 ? 0.35 : 0);
    const hgt = 2.5 + clamp(r.sp, 0, 90) * 0.004;
    const f = this._fwd.set(Math.sin(this.camH), 0, Math.cos(this.camH));

    const wantLookOff = front ? 0 : clamp(r.visSteer * 1.35 * (r.drift ? 1.25 : 1), -1.7, 1.7);
    this.camLookOff += (wantLookOff - this.camLookOff) * (1 - Math.exp(-dt * 6));
    const wantBank = front ? 0 : clamp(r.visSteer * 0.028 * clamp(r.sp / 55, 0, 1) * (r.drift ? 1.3 : 1), -0.036, 0.036);
    this.camBank += (wantBank - this.camBank) * (1 - Math.exp(-dt * 6.5));

    const want = front
      ? this._v2.set(r.pos.x + f.x * 10, 2.6, r.pos.z + f.z * 10)
      : this._v2.set(r.pos.x - f.x * dist, hgt, r.pos.z - f.z * dist);

    const k = this.mode === 'countdown' ? 1 - Math.exp(-dt * 2.2) : 1 - Math.exp(-dt * (front ? 16 : 9));
    this.camPos.lerp(want, k);

    const turboActive = r.boost > 0;
    const sh = (turboActive ? 0.22 : 0) + this.shake;
    this.shake = Math.max(0, this.shake - dt * 2);
    const jx = turboActive ? Math.sin(this.elapsed * 54) * 0.07 : 0;
    const jy = turboActive ? Math.cos(this.elapsed * 68) * 0.055 : 0;
    this.camera.position.set(
      this.camPos.x + jx + (this.rng() - 0.5) * sh,
      this.camPos.y + jy + (this.rng() - 0.5) * sh,
      this.camPos.z + (this.rng() - 0.5) * sh,
    );
    if (front) {
      this.camera.lookAt(r.pos.x, 2.1, r.pos.z);
    } else {
      // Look slightly into the corner along right vector (-f.z, 0, f.x)
      this.camera.lookAt(
        r.pos.x + f.x * 6 + f.z * this.camLookOff,
        1.9,
        r.pos.z + f.z * 6 - f.x * this.camLookOff,
      );
      if (Math.abs(this.camBank) > 1e-4) {
        this.camera.rotateZ(this.camBank);
      }
    }
    const tf = 58 + (turboActive ? 15 : 0) + clamp(r.sp, 0, 90) * 0.06;
    this.camera.fov += (tf - this.camera.fov) * (1 - Math.exp(-dt * (turboActive ? 7.5 : 5)));
    this.camera.updateProjectionMatrix();
  }

  private drawMinimap(): void {
    const mg = this.miniCtx;
    if (!mg) return;
    const mb = this.track.minimapBounds;
    mg.clearRect(0, 0, 300, 300);
    mg.drawImage(this.track.minimapBase, 0, 0);
    const sorted = this.racers.slice().sort((a, b) => Number(a.isPlayer) - Number(b.isPlayer));
    for (const r of sorted) {
      const X = mb.ox + (r.pos.x - mb.x0) * mb.s;
      const Z = mb.oz + (r.pos.z - mb.z0) * mb.s;
      mg.fillStyle = r.isPlayer ? '#fff' : '#e0402a';
      mg.strokeStyle = '#000';
      mg.lineWidth = 3;
      mg.beginPath();
      mg.arc(X, Z, r.isPlayer ? 11 : 8, 0, Math.PI * 2);
      mg.fill();
      mg.stroke();
    }
  }

  private pushHud(force = false): void {
    if (!this.player) return;
    const wantFin = this.player.lap >= LAPS - 1 && this.mode !== 'menu' && this.mode !== 'select';
    if (wantFin !== this.finMode) this.setFinish(wantFin);

    this.drawMinimap();

    const now = performance.now();
    if (!force && now - this.lastHudPush < 45) return;
    this.lastHudPush = now;

    const rk = this.rankList();
    const pi = rk.indexOf(this.player);
    let driftLevel: 0 | 1 | 2 | 3 = 0;
    if (this.player.drift) {
      driftLevel = this.player.charge >= 3.2 ? 3 : this.player.charge >= 2.0 ? 2 : this.player.charge >= 1.0 ? 1 : 0;
    }

    let rouletteItem: ItemType | null = null;
    if (this.player.pendingItem) {
      const step = Math.floor((0.85 - this.player.rouletteTime) / 0.09);
      rouletteItem = ROULETTE_CYCLE[Math.abs(step) % ROULETTE_CYCLE.length];
    }

    this.callbacks.onHudUpdate({
      position: pi + 1,
      total: this.racers.length,
      lap: clamp(this.player.lap + 1, 1, LAPS),
      totalLaps: LAPS,
      raceTime: this.raceT,
      bestLapTime: this.player.bestLapT,
      item: this.player.item,
      rouletteItem,
      speedKmh: Math.round(Math.abs(this.player.sp) * 2.1),
      isBoost: this.player.boost > 0,
      driftLevel,
    });
  }

  private scheduleNextTick(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(cb: () => void): void {
    try {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush?.();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } catch {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastNow) / 1000));
    this.lastNow = now;

    // Poll gamepad edge triggers (Start / Item)
    const pad = this.pollGamepad();
    if (pad.start && !this.prevPadStart && (this.mode === 'race' || this.mode === 'countdown' || this.mode === 'paused')) {
      this.togglePause();
    }
    this.prevPadStart = pad.start;
    if (pad.item && !this.prevPadItem && this.mode === 'race') {
      this.touchItemQueued = true;
    }
    this.prevPadItem = pad.item;

    if (this.mode !== 'paused') {
      this.elapsed += dt;
      if (this.mode === 'countdown') this.updateCountdown(dt);
      if (this.mode === 'race' || this.mode === 'done') this.raceT += dt;

      if (this.racers.length) {
        for (const r of this.racers) {
          let inp: RacerInput;
          if (r.isPlayer && this.mode === 'race') inp = this.playerInput();
          else if (this.mode === 'race' || this.mode === 'done') inp = this.aiInput(r, dt);
          else inp = { steer: 0, gas: 0, brake: 0, drift: false };

          if (
            r.isPlayer &&
            this.mode === 'race' &&
            (this.keys.KeyE || this.keys.Enter || this.keys.ShiftLeft || this.touchItemQueued)
          ) {
            this.useItem(r);
            this.keys.KeyE = false;
            this.keys.Enter = false;
            this.keys.ShiftLeft = false;
            this.touchItemQueued = false;
          }

          if (this.mode !== 'menu' && this.mode !== 'select') {
            this.updateRacer(r, dt, inp);
          } else {
            // Showcase idle animation + spring drop-in bounce on selection change
            r.visPitchVel += (-r.visPitch * 130 - r.visPitchVel * 14) * dt;
            r.visPitch += r.visPitchVel * dt;
            r.visSquashVel += (-r.visSquash * 170 - r.visSquashVel * 13) * dt;
            r.visSquash = clamp(r.visSquash + r.visSquashVel * dt, -0.22, 0.22);

            const sy = clamp(1 + r.visSquash, 0.78, 1.22);
            const sxz = 1 / Math.sqrt(sy);
            r.mdl.tilt.scale.set(sxz, sy, sxz);
            r.mdl.tilt.rotation.x = r.visPitch;
            r.mdl.tilt.position.y = Math.max(0, r.visSquash * 0.45);

            const mt = r.mdl.mount;
            if (r.mountKey === 'seal') {
              mt.legs.forEach((l, i) => {
                const side = i === 0 ? -1 : 1;
                l.rotation.x = Math.sin(this.elapsed * 2.4 + i) * 0.08;
                l.rotation.z = side * (0.18 + Math.sin(this.elapsed * 2.4) * 0.07);
              });
              if (mt.tail) {
                mt.tail.rotation.y = Math.sin(this.elapsed * 2.1) * 0.12;
                mt.tail.rotation.x = Math.sin(this.elapsed * 2.8) * 0.05;
              }
            } else {
              mt.legs.forEach((l) => {
                l.rotation.x = 0;
              });
            }
            if (mt.head) {
              mt.head.rotation.set(
                Math.sin(this.elapsed * 2.2) * 0.045,
                Math.sin(this.elapsed * 1.15) * 0.16,
                Math.sin(this.elapsed * 1.4) * 0.04,
              );
            }
            if (mt.steerFork) {
              mt.steerFork.rotation.y = Math.sin(this.elapsed * 1.2) * 0.12;
            }
            r.mdl.updateRig?.({
              dt,
              steer: 0,
              drift: false,
              speedNorm: 0,
              elapsed: this.elapsed,
              boost: false,
              spin: 0,
              accel: 0,
              showcase: true,
              finished: false,
              revving: false,
            });
          }
        }

        if (this.mode !== 'menu' && this.mode !== 'select') this.separate();
        if (this.track.marshal.visible) {
          const rush = this.mode === 'countdown' && this.cd < 1.5 ? 11 : 6;
          this.track.marshalArms.forEach((a, i) => {
            a.rotation.z = (i ? 1 : -1) * (1.15 + Math.sin(this.elapsed * rush + i * 2) * 0.36);
          });
          this.track.marshal.position.y = Math.abs(Math.sin(this.elapsed * rush * 0.5)) * 0.18;
        }

        this.updateObjects(dt);
        this.dust.update(dt, -1);
        this.sparks.update(dt, 6);
        this.updateCamera(dt);

        if (this.mode === 'race' || this.mode === 'countdown' || this.mode === 'done') {
          this.pushHud(false);
        }
      }
    }

    this.track.sky.position.copy(this.camera.position);
    this.track.sunSprite.position.set(
      this.camera.position.x + this.track.sunDir.x * 2600,
      this.camera.position.y + this.track.sunDir.y * 2600,
      this.camera.position.z + this.track.sunDir.z * 2600,
    );
    this.track.sunLight.position.set(
      this.track.sunDir.x * 200,
      this.track.sunDir.y * 200,
      this.track.sunDir.z * 200,
    );

    if (this.player) {
      const v = clamp(Math.abs(this.player.sp) / 90, 0, 1);
      const on = this.mode === 'race' || this.mode === 'countdown' || this.mode === 'done';
      this.sound.updateEngine(v, on, this.player.boost > 0);
    }

    if (!this.contextLost) {
      this.renderer.render(this.scene, this.camera);
      if (this.bloomCtx) {
        try {
          this.bloomCtx.drawImage(this.canvasEl, 0, 0, 96, 54);
        } catch {
          // ignore drawImage during resize
        }
      }
    }

    this.scheduleNextTick();
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    clearTimeout(this.finishTimerId);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.canvasEl.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvasEl.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.sound.dispose();
    this.dust.dispose();
    this.sparks.dispose();
    this.bananaGeo.dispose();
    this.bananaMat.dispose();
    this.missileBodyGeo.dispose();
    this.missileBodyMat.dispose();
    this.missileNoseGeo.dispose();
    this.missileNoseMat.dispose();
    this.textures.dispose();
    this.envTarget.dispose();
    for (const r of this.racers) {
      r.mdl.disposeExtra?.();
    }
    disposeObject3D(this.scene);
    if (this.bleoodAsset) {
      disposeObject3D(this.bleoodAsset.template);
      this.bleoodAsset = null;
    }
    this.renderer.dispose();
  }
}
