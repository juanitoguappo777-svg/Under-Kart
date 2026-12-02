import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Pause, Play, RotateCcw, Share2, Shuffle, Volume2, VolumeX } from 'lucide-react';
import { KartEngine } from './game/KartEngine';
import {
  computeCombinedStats,
  ITEM_LABELS,
  MOUNT_KEYS,
  MOUNT_LABELS,
  MOUNT_SHORT_LABELS,
  RIDER_OPTIONS,
  type GameMode,
  type HudSnapshot,
  type ItemType,
  type PortraitAssets,
  type RaceResultRow,
} from './game/types';

const STORAGE_BEST_LAP = 'kart_atardecer_best_lap';
const STORAGE_WINS = 'kart_atardecer_wins';

function formatTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
}

function readStoredBestLap(): number | null {
  try {
    const raw = localStorage.getItem(STORAGE_BEST_LAP);
    if (!raw) return null;
    const val = Number(raw);
    return Number.isFinite(val) && val > 0 ? val : null;
  } catch {
    return null;
  }
}

function readStoredWins(): number {
  try {
    const raw = localStorage.getItem(STORAGE_WINS);
    const val = Number(raw);
    return Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
  } catch {
    return 0;
  }
}

const ITEM_COLORS: Record<ItemType, string> = {
  boost: 'bg-[#ff8a3d]/75 border-[#ffd27a] text-[#1b0f24]',
  banana: 'bg-[#f0d030]/75 border-[#fff3dc] text-[#1b0f24]',
  missile: 'bg-[#d8382c]/80 border-white text-white',
};

const INITIAL_HUD: HudSnapshot = {
  position: 4,
  total: 6,
  lap: 1,
  totalLaps: 3,
  raceTime: 0,
  bestLapTime: null,
  item: null,
  rouletteItem: null,
  speedKmh: 0,
  isBoost: false,
  driftLevel: 0,
};

export default function App() {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bloomRef = useRef<HTMLCanvasElement>(null);
  const grainRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<KartEngine | null>(null);

  const toastTimerRef = useRef<number>(0);
  const flashTimerRef = useRef<number>(0);

  const [mode, setMode] = useState<GameMode>('menu');
  const [riderSel, setRiderSel] = useState<number>(0);
  const [mountSel, setMountSel] = useState<number>(0);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [banner, setBanner] = useState<string>('');
  const [toast, setToast] = useState<string>('');
  const [flashOn, setFlashOn] = useState<boolean>(false);
  const [muted, setMuted] = useState<boolean>(false);
  const [isTouch, setIsTouch] = useState<boolean>(false);
  const [portraits, setPortraits] = useState<PortraitAssets | null>(null);
  const [results, setResults] = useState<{ rows: RaceResultRow[]; playerPlace: number } | null>(null);

  const [recordBestLap, setRecordBestLap] = useState<number | null>(() => readStoredBestLap());
  const [recordWins, setRecordWins] = useState<number>(() => readStoredWins());

  const [touchDown, setTouchDown] = useState<{
    left: boolean;
    right: boolean;
    item: boolean;
    drift: boolean;
  }>({ left: false, right: false, item: false, drift: false });

  const activeMountKey = MOUNT_KEYS[mountSel];
  const combinedStats = useMemo(
    () => computeCombinedStats(riderSel, activeMountKey),
    [riderSel, activeMountKey],
  );

  useEffect(() => {
    const coarse =
      window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    setIsTouch(coarse);

    const grain = grainRef.current;
    if (grain) {
      const g = grain.getContext('2d');
      if (g) {
        const d = g.createImageData(128, 128);
        for (let i = 0; i < d.data.length; i += 4) {
          const v = Math.random() * 255;
          d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
          d.data[i + 3] = 255;
        }
        g.putImageData(d, 0, 0);
      }
    }

    if (
      !stageRef.current ||
      !canvasRef.current ||
      !bloomRef.current ||
      !miniRef.current
    ) {
      return;
    }

    const engine = new KartEngine({
      stage: stageRef.current,
      canvas: canvasRef.current,
      bloomCanvas: bloomRef.current,
      miniCanvas: miniRef.current,
      callbacks: {
        onModeChange: (nextMode) => {
          setMode(nextMode);
          if (nextMode !== 'done') {
            setResults(null);
          }
        },
        onHudUpdate: (snapshot) => {
          setHud(snapshot);
        },
        onBannerChange: (text) => {
          setBanner(text);
        },
        onToast: (text, durationMs) => {
          setToast(text);
          window.clearTimeout(toastTimerRef.current);
          toastTimerRef.current = window.setTimeout(() => {
            setToast('');
          }, durationMs || 1400);
        },
        onFlash: () => {
          setFlashOn(true);
          window.clearTimeout(flashTimerRef.current);
          flashTimerRef.current = window.setTimeout(() => {
            setFlashOn(false);
          }, 90);
        },
        onPortraitsReady: (assets) => {
          setPortraits(assets);
        },
        onResults: (rows, playerPlace) => {
          setResults({ rows, playerPlace });

          const playerRow = rows.find((r) => r.isPlayer);
          if (playerRow?.bestLapTime !== null && playerRow?.bestLapTime !== undefined) {
            const candidate = playerRow.bestLapTime;
            setRecordBestLap((prev) => {
              const next = prev === null || candidate < prev ? candidate : prev;
              try {
                localStorage.setItem(STORAGE_BEST_LAP, String(next));
              } catch {
                // ignore storage errors
              }
              return next;
            });
          }

          if (playerPlace === 1) {
            setRecordWins((prev) => {
              const next = prev + 1;
              try {
                localStorage.setItem(STORAGE_WINS, String(next));
              } catch {
                // ignore storage errors
              }
              return next;
            });
          }
        },
      },
    });

    engine.setTouchGas(coarse);
    engineRef.current = engine;

    return () => {
      window.clearTimeout(toastTimerRef.current);
      window.clearTimeout(flashTimerRef.current);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleOpenSelect = () => {
    engineRef.current?.openSelect();
  };

  const handleSelectRider = (index: number) => {
    setRiderSel(index);
    engineRef.current?.setRiderSelection(index);
  };

  const handleRandomRider = () => {
    const next = (riderSel + 1 + Math.floor(Math.random() * (RIDER_OPTIONS.length - 1))) % RIDER_OPTIONS.length;
    handleSelectRider(next);
  };

  const handleSelectMount = (index: number) => {
    setMountSel(index);
    engineRef.current?.setMountSelection(index);
  };

  const handleStartRace = () => {
    setResults(null);
    setToast('');
    setBanner('');
    engineRef.current?.startRace();
  };

  const handleTogglePause = () => {
    engineRef.current?.togglePause();
  };

  const handleBackToSelect = () => {
    setResults(null);
    setToast('');
    setBanner('');
    engineRef.current?.returnToSelect();
  };

  const handleBackToMenu = () => {
    setResults(null);
    setToast('');
    setBanner('');
    engineRef.current?.returnToMenu();
  };

  const handleShare = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'Under Kart',
          text: '¡Juega conmigo a Under Kart!',
          url,
        });
      } else {
        await navigator.clipboard.writeText(url);
        setToast('¡ENLACE COPIADO AL PORTAPAPELES!');
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = window.setTimeout(() => setToast(''), 1800);
      }
    } catch {
      // ignore
    }
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    engineRef.current?.setMuted(next);
  };

  const showRaceHud =
    (mode === 'countdown' || mode === 'race' || mode === 'paused' || mode === 'done') &&
    results === null;

  const displayedItem = hud.rouletteItem ?? hud.item;
  const isRoulette = hud.rouletteItem !== null;

  return (
    <div
      ref={stageRef}
      className="relative w-full h-full overflow-hidden bg-[#e3a068]"
    >
      {/* 3D WebGL Scene */}
      <canvas
        ref={canvasRef}
        aria-label="Carrera de karts"
        className="ps2-canvas absolute inset-0 w-full h-full block"
      />

      {/* PS2 Sunset Post-FX Stack */}
      <canvas
        ref={bloomRef}
        width={96}
        height={54}
        aria-hidden="true"
        className="ps2-bloom absolute inset-0 w-full h-full pointer-events-none"
      />
      <div aria-hidden="true" className="ps2-grade absolute inset-0 pointer-events-none" />
      <div aria-hidden="true" className="ps2-vignette absolute inset-0 pointer-events-none" />
      <canvas
        ref={grainRef}
        width={128}
        height={128}
        aria-hidden="true"
        className="ps2-grain absolute inset-0 w-full h-full pointer-events-none"
      />
      <div
        aria-hidden="true"
        className={`ps2-speedlines absolute inset-0 pointer-events-none ${
          showRaceHud && hud.isBoost ? 'opacity-80' : 'opacity-0'
        }`}
      />
      <div
        aria-hidden="true"
        className={`ps2-flash absolute inset-0 pointer-events-none ${flashOn ? 'on opacity-100' : 'opacity-0'}`}
      />

      {/* In-Race HUD */}
      {showRaceHud && (
        <>
          <div
            className="font-mono-hud tabular-nums absolute pointer-events-none flex flex-col items-start"
            style={{
              left: 'max(24px, env(safe-area-inset-left, 0px))',
              top: 'max(20px, env(safe-area-inset-top, 0px))',
            }}
          >
            <span className="text-[10px] tracking-[0.22em] uppercase text-white/65 leading-none mb-1">
              POS
            </span>
            <div
              className="hud-shadow font-bold leading-none text-[#ffd27a] tracking-tight"
              style={{ fontSize: 'clamp(38px, 7.5vw, 76px)' }}
            >
              {hud.position}
              <span className="text-[0.38em] font-semibold text-white/80 ml-1">
                /{hud.total}
              </span>
            </div>
          </div>

          {/* Minimalist Industrial Item Slot / Roulette */}
          <button
            key={hud.item && !isRoulette ? `locked-${hud.item}` : 'slot'}
            type="button"
            onClick={() => engineRef.current?.triggerItem()}
            aria-label={
              displayedItem
                ? `Usar objeto: ${ITEM_LABELS[displayedItem]}`
                : 'Sin objeto'
            }
            className={`font-mono-hud absolute flex flex-col items-center justify-center text-center leading-tight rounded-md border transition-transform duration-150 active:scale-95 focus-visible:outline-3 focus-visible:outline-white focus-visible:outline-offset-2 ${
              hud.item && !isRoulette ? 'uk-item-lock' : ''
            } ${
              displayedItem
                ? `${
                    isRoulette
                      ? 'bg-[#120a1a]/90 border-[#ffd27a] text-[#ffd27a]'
                      : ITEM_COLORS[displayedItem]
                  } cursor-pointer`
                : 'hud-panel text-white/70 pointer-events-none'
            }`}
            style={{
              left: 'max(24px, env(safe-area-inset-left, 0px))',
              top: 'clamp(88px, 13.5vw, 130px)',
              width: 'clamp(64px, 8.5vw, 88px)',
              height: 'clamp(64px, 8.5vw, 88px)',
              fontSize: 'clamp(10px, 1.35vw, 13px)',
            }}
          >
            <span className="text-[9px] tracking-[0.18em] uppercase opacity-65 mb-0.5">
              ITEM
            </span>
            {displayedItem ? (
              <span className="px-1 font-bold uppercase tracking-wider">
                {ITEM_LABELS[displayedItem]}
              </span>
            ) : (
              <span className="text-base opacity-50">—</span>
            )}
          </button>

          <div
            className="absolute flex items-start gap-2.5"
            style={{
              right: 'max(24px, env(safe-area-inset-right, 0px))',
              top: 'max(20px, env(safe-area-inset-top, 0px))',
            }}
          >
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleToggleMute}
                aria-label={muted ? 'Activar sonido' : 'Silenciar sonido'}
                title={muted ? 'Activar sonido' : 'Silenciar'}
                className="hud-panel w-9 h-9 grid place-items-center rounded-md text-[#fff3dc] hover:bg-black/85 cursor-pointer focus-visible:outline-3 focus-visible:outline-white"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={handleTogglePause}
                aria-label={mode === 'paused' ? 'Reanudar carrera' : 'Pausar carrera'}
                title="Pausa (Esc)"
                className="hud-panel w-9 h-9 grid place-items-center rounded-md text-[#fff3dc] hover:bg-black/85 cursor-pointer focus-visible:outline-3 focus-visible:outline-white"
              >
                {mode === 'paused' ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              </button>
            </div>

            <div className="hud-panel font-mono-hud tabular-nums text-right px-3 py-2 rounded-md pointer-events-none flex flex-col gap-0.5">
              <div className="flex items-baseline justify-end gap-2 text-[11px] sm:text-xs tracking-[0.12em] uppercase text-white/70">
                <span>VUELTA</span>
                <span className="text-sm sm:text-base font-bold text-[#ffd27a]">
                  {hud.lap}/{hud.totalLaps}
                </span>
              </div>
              <div className="text-base sm:text-xl font-bold tracking-tight text-white leading-tight">
                {formatTime(hud.raceTime)}
              </div>
              {hud.bestLapTime !== null && (
                <div className="text-[11px] font-medium text-white/65 tracking-wider">
                  MEJOR {formatTime(hud.bestLapTime)}
                </div>
              )}
            </div>
          </div>

          <div
            className="font-mono-hud tabular-nums absolute text-right leading-none pointer-events-none flex flex-col items-end gap-2"
            style={{
              right: 'max(24px, env(safe-area-inset-right, 0px))',
              bottom: 'max(24px, env(safe-area-inset-bottom, 0px))',
            }}
          >
            {hud.driftLevel > 0 && (
              <div className="hud-panel flex items-center gap-1 p-1 rounded">
                {[1, 2, 3].map((tier) => {
                  const active = hud.driftLevel >= tier;
                  const fill =
                    tier === 3
                      ? 'bg-[#d840ff]'
                      : tier === 2
                        ? 'bg-[#ff7a20]'
                        : 'bg-[#28a8ff]';
                  return (
                    <span
                      key={tier}
                      className={`h-1.5 w-5 rounded-[1px] ${active ? fill : 'bg-white/15'}`}
                    />
                  );
                })}
              </div>
            )}
            <div className="hud-panel px-3.5 py-2 rounded-md flex items-baseline gap-1.5">
              <span
                className={`font-bold tracking-tight transition-transform duration-150 ${
                  hud.isBoost ? 'text-[#ff003c] scale-105' : 'text-[#fff3dc]'
                }`}
                style={{ fontSize: 'clamp(28px, 4.8vw, 52px)' }}
              >
                {hud.speedKmh}
              </span>
              <span className="text-[11px] sm:text-xs font-semibold uppercase tracking-[0.16em] text-white/65">
                KM/H
              </span>
            </div>
          </div>
        </>
      )}

      {/* Bottom-Left Safe Container: Minimap + Minimalist Controls Strip */}
      <div
        className={`absolute pointer-events-none flex flex-col items-start gap-2 transition-opacity duration-150 ${
          showRaceHud ? 'opacity-95' : 'opacity-0'
        }`}
        style={{
          left: 'max(24px, env(safe-area-inset-left, 0px))',
          bottom: 'max(24px, env(safe-area-inset-bottom, 0px))',
          maxWidth: 'calc(100vw - 200px)',
        }}
      >
        <div className="hud-panel rounded-md p-1.5">
          <canvas
            ref={miniRef}
            width={300}
            height={300}
            aria-label="Minimapa del circuito"
            className="block"
            style={{
              width: 'clamp(88px, 13vw, 136px)',
              height: 'clamp(88px, 13vw, 136px)',
            }}
          />
        </div>
        {!isTouch && (
          <div className="hud-panel font-mono-hud hidden sm:flex flex-wrap items-center gap-x-2.5 gap-y-1 px-2.5 py-1.5 rounded text-[10px] tracking-[0.08em] uppercase text-white/75">
            <span>
              <b className="text-[#ffd27a]">←/→</b> GIRAR
            </span>
            <span>
              <b className="text-[#ffd27a]">↑</b> GAS
            </span>
            <span>
              <b className="text-[#ffd27a]">ESP</b> DRIFT
            </span>
            <span>
              <b className="text-[#ffd27a]">E</b> ITEM
            </span>
            <span>
              <b className="text-[#ffd27a]">ESC</b> PAUSA
            </span>
          </div>
        )}
      </div>

      {/* Center Countdown / Finish Banner */}
      <div
        key={banner || 'empty-banner'}
        aria-live="polite"
        className={`hud-shadow font-display absolute left-0 right-0 top-[26%] text-center text-white pointer-events-none ${
          banner && mode !== 'paused' ? 'uk-banner-pop opacity-100' : 'opacity-0'
        }`}
        style={{ fontSize: 'clamp(54px, 14vw, 150px)' }}
      >
        {banner}
      </div>

      {/* Lap / Rocket Start / Hit Toast */}
      <div
        key={toast || 'empty-toast'}
        aria-live="polite"
        className={`hud-shadow absolute left-0 right-0 top-[15%] text-center text-[#ffd27a] pointer-events-none ${
          toast && mode !== 'paused' ? 'uk-toast-pop opacity-100' : 'opacity-0'
        }`}
        style={{ fontSize: 'clamp(18px, 3vw, 30px)' }}
      >
        {toast}
      </div>

      {/* Touch Controls (Mobile / Coarse Pointers) */}
      {isTouch && showRaceHud && mode !== 'paused' && (
        <div className="absolute inset-x-0 bottom-0 h-[46%] pointer-events-none">
          <button
            type="button"
            aria-label="Izquierda"
            onPointerDown={(e) => {
              e.preventDefault();
              setTouchDown((s) => ({ ...s, left: true }));
              engineRef.current?.setTouchSteer(-1);
            }}
            onPointerUp={() => {
              setTouchDown((s) => ({ ...s, left: false }));
              engineRef.current?.setTouchSteer(0);
            }}
            onPointerCancel={() => {
              setTouchDown((s) => ({ ...s, left: false }));
              engineRef.current?.setTouchSteer(0);
            }}
            onPointerLeave={() => {
              setTouchDown((s) => ({ ...s, left: false }));
              engineRef.current?.setTouchSteer(0);
            }}
            className={`absolute pointer-events-auto rounded-full border-[3px] border-white/60 grid place-items-center text-white touch-none ${
              touchDown.left ? 'bg-[rgba(255,160,60,0.75)]' : 'bg-[rgba(30,12,44,0.48)]'
            }`}
            style={{
              left: 'max(24px, env(safe-area-inset-left, 0px))',
              bottom: 'max(134px, calc(env(safe-area-inset-bottom, 0px) + 134px))',
              width: 'clamp(64px, 18vw, 92px)',
              height: 'clamp(64px, 18vw, 92px)',
              fontSize: 'clamp(22px, 6vw, 32px)',
            }}
          >
            ◀
          </button>

          <button
            type="button"
            aria-label="Derecha"
            onPointerDown={(e) => {
              e.preventDefault();
              setTouchDown((s) => ({ ...s, right: true }));
              engineRef.current?.setTouchSteer(1);
            }}
            onPointerUp={() => {
              setTouchDown((s) => ({ ...s, right: false }));
              engineRef.current?.setTouchSteer(0);
            }}
            onPointerCancel={() => {
              setTouchDown((s) => ({ ...s, right: false }));
              engineRef.current?.setTouchSteer(0);
            }}
            onPointerLeave={() => {
              setTouchDown((s) => ({ ...s, right: false }));
              engineRef.current?.setTouchSteer(0);
            }}
            className={`absolute pointer-events-auto rounded-full border-[3px] border-white/60 grid place-items-center text-white touch-none ${
              touchDown.right ? 'bg-[rgba(255,160,60,0.75)]' : 'bg-[rgba(30,12,44,0.48)]'
            }`}
            style={{
              left: 'calc(max(24px, env(safe-area-inset-left, 0px)) + clamp(74px, 21vw, 108px))',
              bottom: 'max(134px, calc(env(safe-area-inset-bottom, 0px) + 134px))',
              width: 'clamp(64px, 18vw, 92px)',
              height: 'clamp(64px, 18vw, 92px)',
              fontSize: 'clamp(22px, 6vw, 32px)',
            }}
          >
            ▶
          </button>

          <button
            type="button"
            aria-label="Usar objeto"
            onPointerDown={(e) => {
              e.preventDefault();
              setTouchDown((s) => ({ ...s, item: true }));
              engineRef.current?.triggerItem();
            }}
            onPointerUp={() => setTouchDown((s) => ({ ...s, item: false }))}
            onPointerCancel={() => setTouchDown((s) => ({ ...s, item: false }))}
            onPointerLeave={() => setTouchDown((s) => ({ ...s, item: false }))}
            className={`font-mono-hud absolute pointer-events-auto rounded-full border-[3px] border-white/60 grid place-items-center text-white touch-none ${
              touchDown.item ? 'bg-[rgba(255,160,60,0.75)]' : 'bg-[rgba(30,12,44,0.48)]'
            }`}
            style={{
              right: 'calc(max(24px, env(safe-area-inset-right, 0px)) + clamp(74px, 21vw, 108px))',
              bottom: 'max(134px, calc(env(safe-area-inset-bottom, 0px) + 134px))',
              width: 'clamp(64px, 18vw, 92px)',
              height: 'clamp(64px, 18vw, 92px)',
              fontSize: 'clamp(11px, 3.2vw, 14px)',
            }}
          >
            ITEM
          </button>

          <button
            type="button"
            aria-label="Derrapar"
            onPointerDown={(e) => {
              e.preventDefault();
              setTouchDown((s) => ({ ...s, drift: true }));
              engineRef.current?.setTouchDrift(true);
            }}
            onPointerUp={() => {
              setTouchDown((s) => ({ ...s, drift: false }));
              engineRef.current?.setTouchDrift(false);
            }}
            onPointerCancel={() => {
              setTouchDown((s) => ({ ...s, drift: false }));
              engineRef.current?.setTouchDrift(false);
            }}
            onPointerLeave={() => {
              setTouchDown((s) => ({ ...s, drift: false }));
              engineRef.current?.setTouchDrift(false);
            }}
            className={`font-mono-hud absolute pointer-events-auto rounded-full border-[3px] border-white/60 grid place-items-center text-white touch-none ${
              touchDown.drift ? 'bg-[rgba(255,160,60,0.75)]' : 'bg-[rgba(30,12,44,0.48)]'
            }`}
            style={{
              right: 'max(24px, env(safe-area-inset-right, 0px))',
              bottom: 'max(134px, calc(env(safe-area-inset-bottom, 0px) + 134px))',
              width: 'clamp(64px, 18vw, 92px)',
              height: 'clamp(64px, 18vw, 92px)',
              fontSize: 'clamp(11px, 3.2vw, 14px)',
            }}
          >
            DRIFT
          </button>
        </div>
      )}

      {/* Title Screen */}
      {mode === 'menu' && (
        <section
          aria-label="Pantalla de título"
          className="absolute inset-0 flex flex-col justify-end items-start gap-4 overflow-y-auto"
          style={{
            paddingTop: 'max(24px, env(safe-area-inset-top, 0px))',
            paddingRight: 'max(24px, env(safe-area-inset-right, 0px))',
            paddingBottom: 'max(24px, env(safe-area-inset-bottom, 0px))',
            paddingLeft: 'max(24px, env(safe-area-inset-left, 0px))',
            background:
              'linear-gradient(to top, rgba(16,6,24,0.95), rgba(22,10,32,0.52) 55%, rgba(24,8,34,0) 85%)',
          }}
        >
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? 'Activar sonido' : 'Silenciar sonido'}
            className="hud-panel absolute top-6 right-6 w-10 h-10 grid place-items-center rounded-md text-[#fff3dc] hover:bg-black/85 cursor-pointer focus-visible:outline-3 focus-visible:outline-white"
          >
            {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
          </button>

          <div className="uk-fade-up inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#ff8a3d]/20 border border-[#ffd27a]/60 font-mono-hud text-xs font-bold text-[#ffd27a] tracking-[0.2em] uppercase">
            <span className="w-2 h-2 rounded-full bg-[#ff003c] animate-ping" />
            ARCADE GRAND PRIX · 2026
          </div>

          <h1
            className="uk-fade-up m-0 font-display font-normal leading-[0.92] text-[#ffd27a] title-shadow text-balance uppercase tracking-tight"
            style={{ fontSize: 'clamp(48px, 9vw, 98px)' }}
          >
            Under
            <br />
            <span className="text-white">Kart</span>
          </h1>

          <p
            className="uk-fade-up m-0 max-w-[48ch] font-body font-semibold leading-[1.45] text-[#ffe3c0]"
            style={{ fontSize: 'clamp(14px, 1.7vw, 18px)', animationDelay: '50ms' }}
          >
            Gran premio underground de 3 vueltas al atardecer. Derrapa para cargar turbo, clava la salida y vence a cinco rivales con físicas arcade de alta precisión.
          </p>

          {(recordBestLap !== null || recordWins > 0) && (
            <div className="uk-fade-up font-mono-hud text-xs sm:text-sm font-semibold text-[#ffd27a] tabular-nums flex flex-wrap items-center gap-3 bg-black/45 px-3 py-1.5 rounded-lg border border-[#ffd27a]/30" style={{ animationDelay: '90ms' }}>
              {recordWins > 0 && <span>🏆 VICTORIAS: {recordWins}</span>}
              {recordWins > 0 && recordBestLap !== null && <span aria-hidden="true" className="text-white/35">/</span>}
              {recordBestLap !== null && <span>⚡ MEJOR VUELTA: {formatTime(recordBestLap)}</span>}
            </div>
          )}

          <div className="uk-fade-up flex flex-wrap items-center gap-3 pt-2" style={{ animationDelay: '120ms' }}>
            <button
              type="button"
              onClick={handleOpenSelect}
              className="uk-glow-box font-mono-hud font-bold uppercase bg-gradient-to-r from-[#ffd27a] to-[#ff983d] text-[#12091a] border-2 border-black shadow-[4px_4px_0_#000] transition-transform duration-150 hover:-translate-y-0.5 active:translate-x-[2px] active:translate-y-[2px] active:shadow-[2px_2px_0_#000] px-8 py-3.5 rounded-md tracking-[0.06em] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-3 focus-visible:outline-white focus-visible:outline-offset-2"
              style={{ fontSize: 'clamp(16px, 2.2vw, 22px)' }}
            >
              SELECCIONAR PILOTO
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-2 font-mono-hud font-bold uppercase bg-[#2b183c] text-[#ffd27a] border-2 border-[#ffd27a]/60 shadow-[4px_4px_0_#000] transition-transform duration-150 hover:-translate-y-0.5 active:translate-x-[2px] active:translate-y-[2px] active:shadow-[2px_2px_0_#000] px-5 py-3.5 rounded-md tracking-[0.06em] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-3 focus-visible:outline-white focus-visible:outline-offset-2"
              style={{ fontSize: 'clamp(14px, 1.8vw, 18px)' }}
            >
              <Share2 className="w-5 h-5" />
              <span>COMPARTIR</span>
            </button>
          </div>

          <div className="font-mono-hud max-w-full flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] sm:text-xs font-medium text-[#f3cfa6]/90 leading-relaxed pt-1">
            <span>
              <kbd className="bg-white/15 border border-white/40 rounded px-1.5 py-0.5 text-white font-bold">←</kbd>{' '}
              <kbd className="bg-white/15 border border-white/40 rounded px-1.5 py-0.5 text-white font-bold">→</kbd> GIRAR
            </span>
            <span>
              <kbd className="bg-white/15 border border-white/40 rounded px-1.5 py-0.5 text-white font-bold">↑</kbd> ACELERAR
            </span>
            <span>
              <kbd className="bg-white/15 border border-white/40 rounded px-1.5 py-0.5 text-white font-bold">ESPACIO</kbd> DERRAPAR
            </span>
            <span>
              <kbd className="bg-white/15 border border-white/40 rounded px-1.5 py-0.5 text-white font-bold">E</kbd> OBJETO
            </span>
            <span>
              <kbd className="bg-white/15 border border-white/40 rounded px-1.5 py-0.5 text-white font-bold">ESC</kbd> PAUSA
            </span>
          </div>
        </section>
      )}

      {/* Mario Kart Style Character & Mount Selection Screen */}
      {mode === 'select' && (
        <section
          aria-label="Selección de piloto y montura"
          className="mk-selector-bg absolute inset-0 flex flex-col justify-between pointer-events-none"
        >
          {/* Subtle diagonal arcade stripe texture on the left backdrop */}
          <div aria-hidden="true" className="mk-diagonal-stripes absolute inset-0 pointer-events-none" />

          {/* Top Bar */}
          <header className="relative z-10 flex items-center justify-between gap-4 px-6 pt-4 pointer-events-auto">
            <div className="flex items-baseline gap-3">
              <h2 className="m-0 font-display text-xl sm:text-2xl text-[#ffd27a] title-shadow tracking-wide whitespace-nowrap">
                ELIGE CORREDOR
              </h2>
              <span className="hidden sm:inline font-mono-hud text-xs font-semibold tracking-wider uppercase text-[#ffe3c0]/80">
                UNDER KART · 3 VUELTAS
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleRandomRider}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1b0f24]/82 border border-[#ffd27a]/45 text-[#ffd27a] text-xs hover:bg-[#1b0f24] cursor-pointer focus-visible:outline-3 focus-visible:outline-white"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>Azar</span>
              </button>
              <button
                type="button"
                onClick={handleToggleMute}
                aria-label={muted ? 'Activar sonido' : 'Silenciar sonido'}
                className="w-9 h-9 grid place-items-center rounded-lg bg-[#1b0f24]/82 border border-white/25 text-[#fff3dc] hover:bg-[#1b0f24] cursor-pointer focus-visible:outline-3 focus-visible:outline-white"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
            </div>
          </header>

          {/* Main Content: Left Mario Kart Framed Roster + Open Right 3D Pedestal Showcase */}
          <div className="relative z-10 flex-1 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4 px-4 py-2 lg:px-6 min-h-0">
            {/* Left Framed Roster Card */}
            <div className="pointer-events-auto relative w-full lg:w-[530px] bg-[rgba(22,10,34,0.78)] border-2 border-[#ffd27a]/55 rounded-xl p-3.5 sm:p-4 flex flex-col gap-3 shadow-[8px_8px_0_rgba(0,0,0,0.45)] max-h-full overflow-y-auto">
              {/* Top & Bottom corner decorative ticks matching arcade cabinet frame */}
              <div className="flex items-center justify-between text-[11px] font-body font-bold uppercase tracking-wider text-[#f3cfa6]">
                <span>Pilotos</span>
                <span className="text-[#ffd27a]">{RIDER_OPTIONS[riderSel].tagline}</span>
              </div>

              {/* 4x2 Mario Kart Roster Icon Grid */}
              <div
                className="grid grid-cols-4 gap-2"
                role="group"
                aria-label="Selector de piloto"
              >
                {RIDER_OPTIONS.map((rider, idx) => {
                  const active = idx === riderSel;
                  const thumb = portraits?.riders[idx];
                  return (
                    <button
                      key={rider.name}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectRider(idx)}
                      className={`group relative flex flex-col items-center justify-between p-1.5 rounded-lg border-2 cursor-pointer transition-all focus-visible:outline-3 focus-visible:outline-white ${
                        active
                          ? 'bg-gradient-to-b from-[#ff983d]/45 to-[#ff8a3d]/20 border-[#ffd27a] text-[#ffd27a] shadow-[0_0_16px_rgba(255,210,122,0.45)] scale-[1.03]'
                          : 'bg-white/6 border-white/18 text-[#fff3dc] hover:bg-white/14 hover:border-white/40'
                      }`}
                    >
                      {active && (
                        <span className="absolute -top-2 -left-1.5 px-1.5 py-0.5 rounded bg-[#ffd27a] border border-black text-[10px] leading-none font-hud text-[#1b0f24] shadow-[2px_2px_0_#000]">
                          1P
                        </span>
                      )}
                      <div className="w-14 h-14 sm:w-16 sm:h-16 grid place-items-center overflow-hidden rounded bg-[radial-gradient(circle_at_50%_40%,rgba(255,210,122,0.16),rgba(16,8,24,0.45))]">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={rider.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain drop-shadow-[0_2px_3px_rgba(0,0,0,0.85)]"
                          />
                        ) : (
                          <span
                            className="w-8 h-8 rounded"
                            style={{ background: rider.swatch }}
                          />
                        )}
                      </div>
                      <span className="text-xs mt-1 leading-tight truncate max-w-full">
                        {rider.name}
                      </span>
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={handleRandomRider}
                  aria-label="Piloto aleatorio"
                  className="flex flex-col items-center justify-between p-1.5 rounded-lg border-2 border-dashed border-[#ffd27a]/40 bg-white/5 text-[#f3cfa6] hover:bg-white/14 hover:text-[#ffd27a] cursor-pointer transition-colors focus-visible:outline-3 focus-visible:outline-white"
                >
                  <div className="w-14 h-14 sm:w-16 sm:h-16 grid place-items-center rounded bg-black/25">
                    <Shuffle className="w-6 h-6" />
                  </div>
                  <span className="text-xs mt-1 leading-tight truncate max-w-full">
                    Azar
                  </span>
                </button>
              </div>

              {/* 5-Mount Selector Strip */}
              <div className="flex flex-col gap-1.5 pt-1 border-t border-white/15">
                <div className="flex items-center justify-between text-[11px] font-body font-bold uppercase tracking-wider text-[#f3cfa6]">
                  <span>Montura</span>
                  <span className="text-white">{MOUNT_LABELS[activeMountKey]}</span>
                </div>
                <div
                  className="grid grid-cols-5 gap-1.5"
                  role="group"
                  aria-label="Selector de montura"
                >
                  {MOUNT_KEYS.map((key, idx) => {
                    const active = idx === mountSel;
                    const thumb = portraits?.mounts[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleSelectMount(idx)}
                        className={`flex flex-col items-center justify-between p-1.5 rounded-lg border-2 cursor-pointer transition-all focus-visible:outline-3 focus-visible:outline-white ${
                          active
                            ? 'bg-[#ff8a3d] border-[#ffd27a] text-[#1b0f24] shadow-[0_0_12px_rgba(255,138,61,0.5)]'
                            : 'bg-white/6 border-white/18 text-[#fff3dc] hover:bg-white/14'
                        }`}
                      >
                        <div className="w-11 h-11 sm:w-12 sm:h-12 grid place-items-center overflow-hidden">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={MOUNT_LABELS[key]}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-contain drop-shadow-[0_2px_2px_rgba(0,0,0,0.7)]"
                            />
                          ) : null}
                        </div>
                        <span className="text-[11px] leading-tight truncate max-w-full">
                          {MOUNT_SHORT_LABELS[key]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Compact 4-Stat Bars */}
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 pt-1 border-t border-white/15">
                {(
                  [
                    ['Velocidad', combinedStats.speed],
                    ['Aceleración', combinedStats.accel],
                    ['Manejo', combinedStats.handling],
                    ['Turbo', combinedStats.turbo],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="flex flex-col gap-0.5">
                    <div className="flex items-center justify-between text-[10px] font-mono-hud font-semibold uppercase tracking-wider text-[#ffe3c0] tabular-nums">
                      <span>{label}</span>
                      <span>{value}/10</span>
                    </div>
                    <div className="h-2 bg-black/55 rounded-[3px] overflow-hidden border border-white/15">
                      <div
                        className="h-full bg-gradient-to-r from-[#ff8a3d] to-[#ffd27a] transition-all duration-150"
                        style={{ width: `${(value / 10) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Right area left cleanly open for the rotating 3D showcase turntable pedestal */}
            <div className="hidden lg:block flex-1" aria-hidden="true" />
          </div>

          {/* Mario Kart 8 Style Bottom Arcade Bar: Back (Left) | Active Nameplate (Center) | Go! (Right) */}
          <footer className="relative z-10 pointer-events-auto bg-[rgba(18,8,28,0.92)] border-t-2 border-[#ffd27a]/45 px-4 py-2.5 lg:px-6">
            <div aria-hidden="true" className="mk-checker-edge absolute inset-y-0 left-0 w-24 opacity-35 pointer-events-none" />
            <div aria-hidden="true" className="mk-checker-edge absolute inset-y-0 right-0 w-24 opacity-35 pointer-events-none" />

            <div className="relative flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleBackToMenu}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2b183c] border-2 border-[#ffd27a]/65 text-[#fff3dc] text-sm sm:text-base hover:bg-[#3a2150] cursor-pointer whitespace-nowrap shrink-0 shadow-[3px_3px_0_#000] active:translate-x-[1px] active:translate-y-[1px] focus-visible:outline-3 focus-visible:outline-white"
              >
                <ArrowLeft className="w-4 h-4 text-[#ffd27a]" />
                <span>Volver</span>
              </button>

              <div key={`${riderSel}-${mountSel}`} className="uk-plate-pop text-center min-w-0 px-2">
                <div className="font-display text-lg sm:text-2xl lg:text-[26px] text-white title-shadow leading-none truncate">
                  {RIDER_OPTIONS[riderSel].name}
                  <span className="text-[#ffd27a] mx-2">·</span>
                  <span className="text-[#ffd27a]">{MOUNT_LABELS[activeMountKey]}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleStartRace}
                className="inline-flex items-center gap-1.5 bg-[#ffd27a] text-[#1b0f24] border-[3px] border-black shadow-[4px_4px_0_#000] transition-transform duration-150 hover:-translate-y-0.5 active:translate-x-[2px] active:translate-y-[2px] active:shadow-[2px_2px_0_#000] px-5 sm:px-7 py-2 rounded-lg text-base sm:text-xl tracking-[0.04em] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-3 focus-visible:outline-white focus-visible:outline-offset-2"
              >
                <span>¡A CORRER!</span>
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          </footer>
        </section>
      )}

      {/* Pause Modal */}
      {mode === 'paused' && (
        <section
          aria-label="Menú de pausa"
          className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 bg-[rgba(12,6,18,0.84)]"
        >
          <h2
            className="m-0 font-mono-hud font-bold tracking-[0.14em] text-[#ffd27a] title-shadow"
            style={{ fontSize: 'clamp(34px, 6.5vw, 60px)' }}
          >
            PAUSA
          </h2>

          <div className="font-mono-hud flex flex-col gap-2.5 w-full max-w-[280px]">
            <button
              type="button"
              onClick={handleTogglePause}
              className="font-bold bg-[#ffd27a] text-[#12091a] border-2 border-black shadow-[4px_4px_0_#000] px-6 py-3 rounded-md text-base tracking-[0.06em] cursor-pointer focus-visible:outline-3 focus-visible:outline-white"
            >
              CONTINUAR
            </button>
            <button
              type="button"
              onClick={handleStartRace}
              className="hud-panel text-[#fff3dc] px-6 py-2.5 rounded-md text-sm tracking-[0.06em] hover:bg-black/85 cursor-pointer focus-visible:outline-3 focus-visible:outline-white"
            >
              REINICIAR CARRERA
            </button>
            <button
              type="button"
              onClick={handleBackToSelect}
              className="hud-panel text-[#fff3dc] px-6 py-2.5 rounded-md text-sm tracking-[0.06em] hover:bg-black/85 cursor-pointer focus-visible:outline-3 focus-visible:outline-white"
            >
              CAMBIAR PILOTO
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="hud-panel inline-flex items-center justify-center gap-2 text-[#ffd27a] px-6 py-2.5 rounded-md text-sm tracking-[0.06em] hover:bg-black/85 cursor-pointer focus-visible:outline-3 focus-visible:outline-white"
            >
              <Share2 className="w-4 h-4" />
              <span>COMPARTIR JUEGO</span>
            </button>
            <button
              type="button"
              onClick={handleToggleMute}
              className="hud-panel inline-flex items-center justify-center gap-2 text-[#fff3dc] px-6 py-2.5 rounded-md text-sm tracking-[0.06em] hover:bg-black/85 cursor-pointer focus-visible:outline-3 focus-visible:outline-white"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              <span>{muted ? 'SONIDO: SILENCIADO' : 'SONIDO: ACTIVADO'}</span>
            </button>
            <button
              type="button"
              onClick={handleBackToMenu}
              className="inline-flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#f3cfa6] hover:text-white py-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Salir al título</span>
            </button>
          </div>
        </section>
      )}

      {/* Results Podium Overlay */}
      {results !== null && (
        <section
          aria-label="Resultados de la carrera"
          className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center p-6 bg-[rgba(12,6,18,0.88)]"
        >
          <h1
            className="uk-banner-pop m-0 font-display font-normal leading-[0.95] text-[#ffd27a] title-shadow text-balance"
            style={{ fontSize: 'clamp(38px, 7.5vw, 72px)' }}
          >
            {results.playerPlace === 1 ? '¡1º PUESTO!' : `Quedas ${results.playerPlace}º`}
          </h1>

          <ol
            className="font-mono-hud list-none m-0 p-0 text-left tabular-nums w-full"
            style={{
              maxWidth: 'min(92vw, 480px)',
              fontSize: 'clamp(14px, 2vw, 18px)',
            }}
          >
            {results.rows.map((row, i) => {
              const thumb = portraits?.riders[row.riderIndex];
              return (
                <li
                  key={`${row.name}-${i}`}
                  className={`uk-fade-up flex items-center justify-between gap-3 py-2 border-b border-white/15 ${
                    row.isPlayer ? 'text-[#ffd27a]' : 'text-[#fff3dc]'
                  }`}
                  style={{ animationDelay: `${i * 55}ms` }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-7 shrink-0 font-bold">{i + 1}º</span>
                    {thumb && (
                      <img
                        src={thumb}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-8 h-8 object-contain shrink-0 rounded bg-black/45 border border-white/20"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="truncate leading-tight font-semibold">{row.name}</div>
                      <div className="text-[11px] opacity-70 truncate">
                        {row.mountName}
                        {row.bestLapTime !== null && ` · MEJOR ${formatTime(row.bestLapTime)}`}
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 font-semibold">
                    {row.finished && row.finishTime !== null ? formatTime(row.finishTime) : '—'}
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="font-mono-hud flex flex-wrap items-center justify-center gap-3 mt-2">
            <button
              type="button"
              onClick={handleStartRace}
              className="font-bold bg-[#ffd27a] text-[#12091a] border-2 border-black shadow-[4px_4px_0_#000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[2px_2px_0_#000] px-7 py-3 rounded-md tracking-[0.06em] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-3 focus-visible:outline-white focus-visible:outline-offset-2"
              style={{ fontSize: 'clamp(16px, 2.2vw, 22px)' }}
            >
              REVANCHA
            </button>
            <button
              type="button"
              onClick={handleBackToSelect}
              className="hud-panel text-[#fff3dc] px-6 py-3 rounded-md tracking-[0.06em] whitespace-nowrap shrink-0 cursor-pointer hover:bg-black/85 focus-visible:outline-3 focus-visible:outline-white focus-visible:outline-offset-2"
              style={{ fontSize: 'clamp(14px, 2vw, 18px)' }}
            >
              CAMBIAR PILOTO
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
