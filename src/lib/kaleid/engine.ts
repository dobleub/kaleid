import { TAU, clamp, foldAngle, mod, sectorOf } from "@/lib/kaleid/symmetry";

export const MODES = [
  { id: "prism", label: "Prism" },
  { id: "jewel", label: "Jewel" },
  { id: "ember", label: "Ember" },
  { id: "tide", label: "Tide" },
  { id: "noir", label: "Noir" },
] as const;

export type ColorMode = (typeof MODES)[number]["id"];

export const MIN_SEGMENTS = 3;
export const MAX_SEGMENTS = 16;

const BG = "#110f16";
const ACCENT = "#e4b15a";

type Ink = { core: string; halo: string };

type Petal = {
  waves: number;
  phase: number;
  hue: number;
  sweep: number;
  width: number;
  scale: number;
  samples: number;
};

type Burst = {
  petals: Petal[];
  index: number;
  u: number;
  dur: number;
};

function hsla(h: number, s: number, l: number, a: number): string {
  return `hsla(${mod(h, 360).toFixed(1)}, ${s}%, ${l}%, ${a})`;
}

function palette(mode: ColorMode, shift: number): Ink {
  if (mode === "noir") {
    return { core: hsla(40, 24, 93, 0.9), halo: hsla(40, 78, 56, 0.2) };
  }
  if (mode === "ember") {
    const h = 6 + mod(shift, 34);
    return { core: hsla(h, 92, 60, 0.72), halo: hsla(h, 100, 48, 0.16) };
  }
  if (mode === "tide") {
    const h = 166 + mod(shift, 46);
    return { core: hsla(h, 64, 62, 0.7), halo: hsla(h + 16, 80, 48, 0.16) };
  }
  if (mode === "jewel") {
    const jewels = [350, 18, 42, 158, 205, 274];
    const h = jewels[Math.floor(mod(shift, jewels.length * 56) / 56)] ?? 42;
    return { core: hsla(h, 76, 62, 0.74), halo: hsla(h, 88, 54, 0.16) };
  }
  return {
    core: hsla(shift, 84, 64, 0.7),
    halo: hsla(shift, 90, 56, 0.15),
  };
}

function openingPetals(): Petal[] {
  return [
    { waves: 3, phase: 0.35, hue: 16, sweep: 210, width: 1, scale: 1, samples: 170 },
    { waves: 5, phase: 1.15, hue: 198, sweep: 150, width: 0.58, scale: 0.64, samples: 120 },
  ];
}

function randomPetals(): Petal[] {
  const hue = Math.random() * 360;
  return [
    {
      waves: 2 + Math.floor(Math.random() * 4),
      phase: Math.random() * TAU,
      hue,
      sweep: 90 + Math.random() * 180,
      width: 0.8 + Math.random() * 0.45,
      scale: 0.85 + Math.random() * 0.15,
      samples: 160,
    },
    {
      waves: 3 + Math.floor(Math.random() * 5),
      phase: Math.random() * TAU,
      hue: hue + 36 + Math.random() * 90,
      sweep: 70 + Math.random() * 140,
      width: 0.4 + Math.random() * 0.35,
      scale: 0.45 + Math.random() * 0.28,
      samples: 110,
    },
  ];
}

const SEGMENT_CHOICES = [5, 6, 6, 8, 8, 8, 10, 12, 12, 16, 7, 9];

export class KaleidEngine {
  readonly size = 1280;
  segments = 8;
  mode: ColorMode = "prism";
  frozen = false;
  reduced = false;
  strokeCount = 0;
  spin = 0;

  private readonly buffer: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private time = 0;
  private age = 0;
  private idle = 0;
  private hold = 0;
  private colorShift = 0;
  private travel = 0;
  private width = 16;
  private last: { x: number; y: number } | null = null;
  private drawing = false;
  private touched = false;
  private burst: Burst | null = null;
  private auto: { x: number; y: number } | null = null;

  constructor() {
    const canvas = document.createElement("canvas");
    canvas.width = this.size;
    canvas.height = this.size;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Canvas unsupported");
    this.buffer = canvas;
    this.ctx = ctx;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    this.clear();
  }

  setSegments(n: number) {
    this.segments = clamp(Math.round(n), MIN_SEGMENTS, MAX_SEGMENTS);
  }

  setMode(mode: ColorMode) {
    this.mode = mode;
  }

  setFrozen(frozen: boolean) {
    this.frozen = frozen;
    if (frozen) {
      this.drawing = false;
      this.last = null;
    }
  }

  setReduced(reduced: boolean) {
    this.reduced = reduced;
  }

  clear() {
    const ctx = this.ctx;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, this.size, this.size);
    this.last = null;
    this.auto = null;
    this.burst = null;
    this.drawing = false;
    this.spin = 0;
    this.hold = 3;
  }

  bloom() {
    const petals = openingPetals();
    this.paintPetal(petals[0]!, 0, 1);
    if (this.reduced) {
      this.paintPetal(petals[1]!, 0, 1);
      return;
    }
    this.burst = { petals: [petals[1]!], index: 0, u: 0, dur: 1.45 };
  }

  shuffle(): { segments: number; mode: ColorMode } {
    let segments = SEGMENT_CHOICES[Math.floor(Math.random() * SEGMENT_CHOICES.length)] ?? 8;
    if (segments === this.segments) {
      segments = SEGMENT_CHOICES[(segments + 3) % SEGMENT_CHOICES.length] ?? 10;
    }
    const modes = MODES.map((m) => m.id);
    let mode = modes[Math.floor(Math.random() * modes.length)] ?? "prism";
    if (mode === this.mode) mode = modes[(modes.indexOf(mode) + 2) % modes.length] ?? "jewel";
    this.segments = segments;
    this.mode = mode;
    this.frozen = false;
    this.touched = true;
    this.clear();
    const petals = randomPetals();
    if (this.reduced) {
      for (const petal of petals) this.paintPetal(petal, 0, 1);
    } else {
      this.burst = { petals, index: 0, u: 0, dur: 1.15 };
    }
    return { segments, mode };
  }

  pointerDown(x: number, y: number) {
    if (this.frozen) return;
    this.touched = true;
    this.burst = null;
    this.auto = null;
    this.drawing = true;
    const p = this.unspin(x, y);
    this.colorShift = this.time * 36 + this.travel * 0.12;
    this.stamp(p.x, p.y, 11);
    this.last = p;
  }

  pointerMove(x: number, y: number) {
    if (!this.drawing || this.frozen || !this.last) return;
    const p = this.unspin(x, y);
    const dist = Math.hypot(p.x - this.last.x, p.y - this.last.y);
    if (dist < 0.6) return;
    const target = clamp(28 - dist * 0.45, 5, 30);
    this.width += (target - this.width) * 0.4;
    this.travel += dist;
    this.colorShift = this.time * 36 + this.travel * 0.1;
    this.renderLink(this.last.x, this.last.y, p.x, p.y, this.width);
    this.last = p;
  }

  pointerUp() {
    this.drawing = false;
    this.last = null;
  }

  tick(dt: number) {
    if (this.frozen) return;
    const d = clamp(dt, 0, 0.05);
    this.time += d;
    this.age += d;

    if (!this.touched && !this.reduced) this.spin += d * 0.22;

    if (!this.reduced && this.age > 2.2) {
      const fade = this.drawing ? 0.0011 : 0.0024;
      this.ctx.globalCompositeOperation = "source-over";
      this.ctx.fillStyle = `rgba(17, 15, 22, ${fade})`;
      this.ctx.fillRect(0, 0, this.size, this.size);
    }

    if (this.burst) {
      this.idle = 0;
      if (this.hold > 0) this.hold = Math.max(0, this.hold - d);
      this.advanceBurst(d);
      return;
    }

    if (this.hold > 0) {
      this.hold = Math.max(0, this.hold - d);
      this.idle = 0;
      return;
    }

    if (this.drawing || this.reduced) {
      this.idle = 0;
      return;
    }

    this.idle += d;
    if (this.idle > 1.2 && this.age > 8) this.advanceAuto();
  }

  drawTo(ctx: CanvasRenderingContext2D, ox: number, oy: number, side: number) {
    const cx = ox + side / 2;
    const cy = oy + side / 2;
    const radius = side / 2 - 1;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.clip();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.spin);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(this.buffer, -side / 2, -side / 2, side, side);
    ctx.restore();

    const vg = ctx.createRadialGradient(cx, cy, radius * 0.25, cx, cy, radius);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(0.7, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(0,0,0,0.45)");
    ctx.fillStyle = vg;
    ctx.fillRect(ox, oy, side, side);

    if (!this.reduced && !this.frozen) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(this.time * 0.16);
      const sweep = ctx.createConicGradient(0, 0, 0);
      sweep.addColorStop(0, "rgba(255,255,255,0)");
      sweep.addColorStop(0.06, "rgba(243,238,230,0.07)");
      sweep.addColorStop(0.13, "rgba(255,255,255,0)");
      sweep.addColorStop(1, "rgba(255,255,255,0)");
      ctx.globalCompositeOperation = "screen";
      ctx.fillStyle = sweep;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();

    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.lineWidth = this.frozen ? 2 : 1.25;
    ctx.strokeStyle = this.frozen ? "rgba(228,177,90,0.95)" : "rgba(228,177,90,0.42)";
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(1.6, side * 0.0055), 0, TAU);
    ctx.fillStyle = this.frozen ? ACCENT : "rgba(243,238,230,0.92)";
    ctx.fill();
  }

  async exportPng(): Promise<Blob | null> {
    const size = this.size;
    const out = document.createElement("canvas");
    out.width = size;
    out.height = size;
    const ctx = out.getContext("2d");
    if (!ctx) return null;
    const cx = size / 2;
    const cy = size / 2;
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, cx - 2, 0, TAU);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(this.spin);
    ctx.drawImage(this.buffer, -cx, -cy);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const vg = ctx.createRadialGradient(cx, cy, size * 0.2, cx, cy, size * 0.5);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(0,0,0,0.4)");
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, cx - 10, 0, TAU);
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 6;
    ctx.stroke();
    return await new Promise((resolve) => {
      out.toBlob((blob) => resolve(blob), "image/png");
    });
  }

  private advanceBurst(dt: number) {
    const burst = this.burst;
    if (!burst) return;
    const petal = burst.petals[burst.index];
    if (!petal) {
      this.burst = null;
      return;
    }
    const u0 = burst.u;
    burst.u = Math.min(1, burst.u + dt / burst.dur);
    this.paintPetal(petal, u0, burst.u);
    if (burst.u >= 1) {
      burst.index += 1;
      burst.u = 0;
      if (burst.index >= burst.petals.length) this.burst = null;
    }
  }

  private advanceAuto() {
    const cx = this.size / 2;
    const slice = TAU / this.segments;
    const t = this.time;
    const across = 0.5 + 0.42 * Math.sin(t * 0.67);
    const local = slice * across;
    const rad = (0.18 + 0.58 * (0.5 + 0.5 * Math.sin(t * 0.39))) * (this.size / 2);
    const x = cx + Math.cos(local) * rad;
    const y = cx + Math.sin(local) * rad;
    this.colorShift = t * 22;
    if (this.auto) {
      this.renderLink(this.auto.x, this.auto.y, x, y, 5.5 + 2 * Math.sin(t * 1.4));
    }
    this.auto = { x, y };
  }

  private paintPetal(petal: Petal, u0: number, u1: number) {
    if (u1 <= u0) return;
    const steps = Math.max(1, Math.ceil((u1 - u0) * petal.samples));
    let prev = this.petalPoint(petal, u0);
    for (let i = 1; i <= steps; i++) {
      const u = u0 + ((u1 - u0) * i) / steps;
      const p = this.petalPoint(petal, u);
      const env = Math.sin(Math.PI * u);
      this.colorShift = petal.hue + u * petal.sweep;
      this.renderLink(prev.x, prev.y, p.x, p.y, petal.width * (7 + 24 * env));
      prev = p;
    }
  }

  private petalPoint(petal: Petal, u: number) {
    const cx = this.size / 2;
    const slice = TAU / this.segments;
    const across = 0.5 + 0.4 * Math.sin(u * Math.PI * petal.waves + petal.phase);
    const local = slice * clamp(across, 0.08, 0.92);
    const rad = (0.05 + 0.88 * Math.sin(Math.PI * u)) * (this.size / 2) * petal.scale;
    return {
      x: cx + Math.cos(local) * rad,
      y: cx + Math.sin(local) * rad,
    };
  }

  private renderLink(x0: number, y0: number, x1: number, y1: number, width: number) {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    if (dist < 0.35) return;
    const steps = Math.max(1, Math.min(28, Math.ceil(dist / 4.5)));
    this.ctx.globalCompositeOperation = "lighter";
    for (let s = 0; s < steps; s++) {
      const t0 = s / steps;
      const t1 = (s + 1) / steps;
      this.strokeMirrored(
        x0 + (x1 - x0) * t0,
        y0 + (y1 - y0) * t0,
        x0 + (x1 - x0) * t1,
        y0 + (y1 - y0) * t1,
        width,
      );
    }
    this.ctx.globalCompositeOperation = "source-over";
    this.strokeCount += 1;
  }

  private strokeMirrored(x0: number, y0: number, x1: number, y1: number, width: number) {
    const cx = this.size / 2;
    const cy = this.size / 2;
    const a0 = Math.atan2(y0 - cy, x0 - cx);
    const a1 = Math.atan2(y1 - cy, x1 - cx);
    if (sectorOf(a0, this.segments) !== sectorOf(a1, this.segments)) return;
    const r0 = Math.hypot(x0 - cx, y0 - cy);
    const r1 = Math.hypot(x1 - cx, y1 - cx);
    if (r0 < 0.5 && r1 < 0.5) return;
    const f0 = foldAngle(a0, this.segments);
    const f1 = foldAngle(a1, this.segments);
    const ink = palette(this.mode, this.colorShift);
    const ctx = this.ctx;
    const n = this.segments;
    const slice = TAU / n;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const mirrored = i % 2 === 1;
      const ang0 = i * slice + (mirrored ? slice - f0 : f0);
      const ang1 = i * slice + (mirrored ? slice - f1 : f1);
      ctx.moveTo(cx + Math.cos(ang0) * r0, cy + Math.sin(ang0) * r0);
      ctx.lineTo(cx + Math.cos(ang1) * r1, cy + Math.sin(ang1) * r1);
    }
    ctx.strokeStyle = ink.halo;
    ctx.lineWidth = width * 2.4;
    ctx.stroke();
    ctx.strokeStyle = ink.core;
    ctx.lineWidth = Math.max(1.25, width * 0.72);
    ctx.stroke();
  }

  private stamp(x: number, y: number, radius: number) {
    const cx = this.size / 2;
    const cy = this.size / 2;
    const ang = Math.atan2(y - cy, x - cx);
    const r = Math.hypot(x - cx, y - cy);
    const local = foldAngle(ang, this.segments);
    const ink = palette(this.mode, this.colorShift);
    const ctx = this.ctx;
    const slice = TAU / this.segments;
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < this.segments; i++) {
      const mirrored = i % 2 === 1;
      const a = i * slice + (mirrored ? slice - local : local);
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      ctx.beginPath();
      ctx.fillStyle = ink.halo;
      ctx.arc(px, py, radius * 1.35, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.fillStyle = ink.core;
      ctx.arc(px, py, radius * 0.5, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";
    this.strokeCount += 1;
  }

  private unspin(x: number, y: number) {
    if (this.spin === 0) return { x, y };
    const cx = this.size / 2;
    const cy = this.size / 2;
    const dx = x - cx;
    const dy = y - cy;
    const ang = Math.atan2(dy, dx) - this.spin;
    const r = Math.hypot(dx, dy);
    return { x: cx + Math.cos(ang) * r, y: cy + Math.sin(ang) * r };
  }
}
