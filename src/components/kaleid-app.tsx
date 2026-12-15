import { useEffect, useRef, useState } from "react";
import { Check, Dices, Download, Eraser, Snowflake } from "lucide-react";
import {
  KaleidEngine,
  MAX_SEGMENTS,
  MIN_SEGMENTS,
  MODES,
  type ColorMode,
} from "@/lib/kaleid/engine";

const STORE_KEY = "kaleid:v1";

type Settings = {
  segments: number;
  mode: ColorMode;
  frozen: boolean;
};

declare global {
  interface Window {
    __kaleid?: {
      strokeCount: number;
      segments: number;
      mode: string;
      frozen: boolean;
    };
  }
}

function isMode(value: unknown): value is ColorMode {
  return MODES.some((mode) => mode.id === value);
}

function readStored(): Pick<Settings, "segments" | "mode"> {
  const fallback = { segments: 8, mode: "prism" as ColorMode };
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as { segments?: unknown; mode?: unknown };
    const segments =
      typeof parsed.segments === "number"
        ? Math.min(MAX_SEGMENTS, Math.max(MIN_SEGMENTS, Math.round(parsed.segments)))
        : fallback.segments;
    const mode = isMode(parsed.mode) ? parsed.mode : fallback.mode;
    return { segments, mode };
  } catch {
    return fallback;
  }
}

export function KaleidApp() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<KaleidEngine | null>(null);
  const viewRef = useRef({ ox: 0, oy: 0, side: 1 });
  const drawingRef = useRef(false);
  const settingsRef = useRef<Settings>({ segments: 8, mode: "prism", frozen: false });

  const [segments, setSegments] = useState(8);
  const [mode, setMode] = useState<ColorMode>("prism");
  const [frozen, setFrozen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [saved, setSaved] = useState(false);

  settingsRef.current = { segments, mode, frozen };

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(STORE_KEY, JSON.stringify({ segments, mode }));
  }, [hydrated, segments, mode]);

  useEffect(() => {
    const stored = readStored();
    settingsRef.current = { ...stored, frozen: false };
    setSegments(stored.segments);
    setMode(stored.mode);
    setHydrated(true);

    const engine = new KaleidEngine();
    engine.setSegments(stored.segments);
    engine.setMode(stored.mode);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    engine.setReduced(reduce.matches);
    engine.bloom();
    engineRef.current = engine;

    const paint = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const cssW = canvas.clientWidth;
      const cssH = canvas.clientHeight;
      if (cssW < 2 || cssH < 2) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const bw = Math.round(cssW * dpr);
      const bh = Math.round(cssH * dpr);
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#110f16";
      ctx.fillRect(0, 0, cssW, cssH);
      const pad = 12;
      const side = Math.max(32, Math.min(cssW, cssH) - pad * 2);
      const ox = (cssW - side) / 2;
      const oy = (cssH - side) / 2;
      viewRef.current = { ox, oy, side };
      engine.drawTo(ctx, ox, oy, side);
    };

    let frame = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const settings = settingsRef.current;
      engine.setSegments(settings.segments);
      engine.setMode(settings.mode);
      engine.setFrozen(settings.frozen);
      engine.setReduced(reduce.matches);
      engine.tick(dt);
      paint();
      window.__kaleid = {
        strokeCount: engine.strokeCount,
        segments: engine.segments,
        mode: engine.mode,
        frozen: engine.frozen,
      };
      frame = requestAnimationFrame(loop);
    };

    paint();
    frame = requestAnimationFrame(loop);
    const onReduce = () => engine.setReduced(reduce.matches);
    reduce.addEventListener("change", onReduce);

    return () => {
      cancelAnimationFrame(frame);
      reduce.removeEventListener("change", onReduce);
      engineRef.current = null;
      delete window.__kaleid;
    };
  }, []);

  function mapPointer(event: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    const engine = engineRef.current;
    if (!canvas || !engine) return null;
    const rect = canvas.getBoundingClientRect();
    const view = viewRef.current;
    if (view.side < 2) return null;
    return {
      x: ((event.clientX - rect.left - view.ox) / view.side) * engine.size,
      y: ((event.clientY - rect.top - view.oy) / view.side) * engine.size,
    };
  }

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (settingsRef.current.frozen) return;
    const engine = engineRef.current;
    const point = mapPointer(event);
    if (!engine || !point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingRef.current = true;
    engine.pointerDown(point.x, point.y);
  }

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    const engine = engineRef.current;
    const point = mapPointer(event);
    if (!engine || !point) return;
    engine.pointerMove(point.x, point.y);
  }

  function onPointerUp(event: React.PointerEvent<HTMLCanvasElement>) {
    drawingRef.current = false;
    engineRef.current?.pointerUp();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function apply(next: Partial<Settings>) {
    const merged = { ...settingsRef.current, ...next };
    settingsRef.current = merged;
    if (next.segments !== undefined) setSegments(merged.segments);
    if (next.mode !== undefined) setMode(merged.mode);
    if (next.frozen !== undefined) setFrozen(merged.frozen);
    const engine = engineRef.current;
    if (!engine) return;
    engine.setSegments(merged.segments);
    engine.setMode(merged.mode);
    engine.setFrozen(merged.frozen);
  }

  function onRandom() {
    const engine = engineRef.current;
    if (!engine) return;
    const next = engine.shuffle();
    settingsRef.current = { segments: next.segments, mode: next.mode, frozen: false };
    setSegments(next.segments);
    setMode(next.mode);
    setFrozen(false);
  }

  function onClear() {
    engineRef.current?.clear();
    drawingRef.current = false;
  }

  async function onSave() {
    const blob = await engineRef.current?.exportPng();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "kaleid.png";
    link.click();
    URL.revokeObjectURL(url);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1400);
  }

  return (
    <main className="flex h-dvh flex-col bg-bg text-fg">
      <header className="flex shrink-0 items-end justify-between px-5 pt-4 pb-2 sm:px-8 sm:pt-6">
        <div>
          <h1 className="font-display text-3xl leading-none font-medium text-balance italic">Kaleid</h1>
          <p className="hint mt-1 text-sm text-pretty text-muted">
            {frozen ? "Frozen frame" : "Drag to draw"}
          </p>
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full touch-none select-none"
          aria-label="Kaleidoscope drawing surface. Drag to fold a symmetric pattern."
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onContextMenu={(event) => event.preventDefault()}
        />
      </div>

      <footer className="dock shrink-0 border-t border-line px-4 pt-3">
        <div className="mx-auto flex w-full max-w-xl flex-col gap-3">
          <div className="flex items-center gap-3">
            <label htmlFor="segments" className="shrink-0 text-sm font-medium text-muted">
              Segments
            </label>
            <input
              id="segments"
              className="segments min-w-0 flex-1"
              type="range"
              min={MIN_SEGMENTS}
              max={MAX_SEGMENTS}
              step={1}
              value={segments}
              aria-valuemin={MIN_SEGMENTS}
              aria-valuemax={MAX_SEGMENTS}
              aria-valuenow={segments}
              aria-valuetext={`${segments} segments`}
              onChange={(event) => apply({ segments: Number(event.target.value) })}
            />
            <span className="w-8 text-right font-display text-2xl leading-none font-medium text-accent italic tabular-nums">
              {segments}
            </span>
          </div>

          <div role="radiogroup" aria-label="Color mode" className="grid grid-cols-5 gap-1">
            {MODES.map((item) => {
              const active = item.id === mode;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={
                    active
                      ? "h-11 rounded-full bg-fg text-sm font-medium text-bg"
                      : "h-11 rounded-full text-sm font-medium text-muted hover:bg-fg/10 hover:text-fg"
                  }
                  onClick={() => apply({ mode: item.id })}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-4 gap-2 pb-1">
            <button
              type="button"
              aria-pressed={frozen}
              className={
                frozen
                  ? "flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl bg-accent text-sm font-medium text-bg"
                  : "flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl text-sm font-medium text-fg hover:bg-fg/10"
              }
              onClick={() => apply({ frozen: !frozen })}
            >
              <Snowflake className="size-4" strokeWidth={1.75} aria-hidden="true" />
              {frozen ? "Frozen" : "Freeze"}
            </button>
            <button
              type="button"
              className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl bg-fg text-sm font-medium text-bg hover:opacity-90"
              onClick={onRandom}
            >
              <Dices className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Random
            </button>
            <button
              type="button"
              className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl text-sm font-medium text-fg hover:bg-fg/10"
              onClick={onClear}
            >
              <Eraser className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Clear
            </button>
            <button
              type="button"
              aria-label="Export image"
              className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl text-sm font-medium text-fg hover:bg-fg/10"
              onClick={() => void onSave()}
            >
              {saved ? (
                <Check className="size-4" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Download className="size-4" strokeWidth={1.75} aria-hidden="true" />
              )}
              {saved ? "Saved" : "Save"}
            </button>
          </div>
        </div>
      </footer>
    </main>
  );
}
