import type * as THREE from 'three';

export type MountKey = 'seal' | 'boar' | 'moose' | 'scooter' | 'moto';

export const MOUNT_KEYS: MountKey[] = ['seal', 'boar', 'moose', 'scooter', 'moto'];

export const MOUNT_LABELS: Record<MountKey, string> = {
  seal: 'Foca',
  boar: 'Jabalí',
  moose: 'Alce',
  scooter: 'Patinete eléctrico',
  moto: 'E-moto',
};

export const MOUNT_SHORT_LABELS: Record<MountKey, string> = {
  seal: 'Foca',
  boar: 'Jabalí',
  moose: 'Alce',
  scooter: 'Patinete',
  moto: 'E-moto',
};

export interface RiderOption {
  name: string;
  swatch: string;
  accent?: string;
  tagline: string;
}

export const RIDER_OPTIONS: RiderOption[] = [
  { name: 'Bleood', swatch: '#f4f2ec', accent: '#6a492c', tagline: 'Modelo 3D · Derrape fino' },
  { name: 'Tito', swatch: '#e8742a', tagline: 'Equilibrado y constante' },
  { name: 'Maru', swatch: '#2b6f77', accent: '#c43a3a', tagline: 'Traza limpia en curva' },
  { name: 'Kiko', swatch: '#d99a3a', accent: '#4a2810', tagline: 'Turbo agresivo' },
  { name: 'Nuri', swatch: '#d9d2c4', tagline: 'Salida rápida' },
  { name: 'Bruno', swatch: '#c43a5a', tagline: 'Velocidad punta' },
  { name: 'Lola', swatch: '#3d5fc4', accent: '#f2efe6', tagline: 'Maestra del derrape' },
];

export interface StatProfile {
  speed: number;    // 1..5
  accel: number;    // 1..5
  handling: number; // 1..5
  turbo: number;    // 1..5
  offroad: number;  // 0.45..0.72 retention on sand
}

export const RIDER_STATS: StatProfile[] = [
  { speed: 4, accel: 4, handling: 4, turbo: 5, offroad: 0.56 }, // Bleood
  { speed: 3, accel: 3, handling: 3, turbo: 3, offroad: 0.52 }, // Tito
  { speed: 2, accel: 4, handling: 5, turbo: 3, offroad: 0.54 }, // Maru
  { speed: 4, accel: 2, handling: 3, turbo: 5, offroad: 0.50 }, // Kiko
  { speed: 3, accel: 5, handling: 4, turbo: 3, offroad: 0.55 }, // Nuri
  { speed: 5, accel: 2, handling: 2, turbo: 4, offroad: 0.50 }, // Bruno
  { speed: 3, accel: 3, handling: 4, turbo: 5, offroad: 0.53 }, // Lola
];

export const MOUNT_STATS: Record<MountKey, StatProfile> = {
  seal: { speed: 3, accel: 3, handling: 4, turbo: 5, offroad: 0.58 },
  boar: { speed: 5, accel: 2, handling: 2, turbo: 3, offroad: 0.56 },
  moose: { speed: 4, accel: 3, handling: 3, turbo: 3, offroad: 0.68 },
  scooter: { speed: 2, accel: 5, handling: 5, turbo: 4, offroad: 0.46 },
  moto: { speed: 5, accel: 4, handling: 3, turbo: 4, offroad: 0.48 },
};

export interface CombinedStats {
  speed: number;    // 1..10 display scale
  accel: number;    // 1..10
  handling: number; // 1..10
  turbo: number;    // 1..10
  offroad: number;
}

export function computeCombinedStats(riderIdx: number, mountKey: MountKey): CombinedStats {
  const rs = RIDER_STATS[riderIdx] ?? RIDER_STATS[0];
  const ms = MOUNT_STATS[mountKey];
  return {
    speed: rs.speed + ms.speed,
    accel: rs.accel + ms.accel,
    handling: rs.handling + ms.handling,
    turbo: rs.turbo + ms.turbo,
    offroad: (rs.offroad + ms.offroad) * 0.5,
  };
}

export type ItemType = 'boost' | 'banana' | 'missile';

export const ITEM_LABELS: Record<ItemType, string> = {
  boost: 'TURBO',
  banana: 'PLÁTANO',
  missile: 'MISIL',
};

export type GameMode = 'menu' | 'select' | 'countdown' | 'race' | 'paused' | 'done';

export interface HudSnapshot {
  position: number;
  total: number;
  lap: number;
  totalLaps: number;
  raceTime: number;
  bestLapTime: number | null;
  item: ItemType | null;
  rouletteItem: ItemType | null;
  speedKmh: number;
  isBoost: boolean;
  driftLevel: 0 | 1 | 2 | 3;
}

export interface RaceResultRow {
  name: string;
  riderIndex: number;
  isPlayer: boolean;
  finished: boolean;
  finishTime: number | null;
  bestLapTime: number | null;
  mountKey: MountKey;
  mountName: string;
}

export interface PortraitAssets {
  riders: string[];
  mounts: Record<MountKey, string>;
}

export interface RiderDef {
  name: string;
  top: number;
  skin: number;
  hair: 'afro' | 'cap' | 'braids' | 'curly' | 'long' | 'bald' | 'dreads';
  hairC?: number;
  sleeve?: number;
  shortSleeve?: boolean;
  watchWrist?: 'left' | 'right';
  beltBuckle?: boolean;
  pants: number;
  shoe?: number;
  map?: THREE.CanvasTexture;
  frontMap?: THREE.CanvasTexture;
}

export interface CustomGlbInfo {
  name: string;
  boneCount: number;
  autoRigged: boolean;
  animationCount: number;
  thumbnail: string;
}

export interface GlbFitOptions {
  flip180: boolean;
  scale: number;
  heightOffset: number;
  showSkeleton: boolean;
  playGlbAnim: boolean;
}

export interface EngineCallbacks {
  onModeChange: (mode: GameMode) => void;
  onHudUpdate: (hud: HudSnapshot) => void;
  onBannerChange: (text: string) => void;
  onToast: (text: string, durationMs: number) => void;
  onFlash: () => void;
  onResults: (rows: RaceResultRow[], playerPlace: number) => void;
  onPortraitsReady: (portraits: PortraitAssets) => void;
}
