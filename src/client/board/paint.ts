import type { StampStyle } from '../../shared/api.ts';
import type { ThemeId } from '../../shared/manifest.ts';
import { MOTIFS, STAMP_COLORS } from '../art/motifs.ts';
import type { Layout } from './layout.ts';

/**
 * Canvas painters for the cosy craft post room: teal plank walls, an arched
 * window, ivy, spools, a drawer cabinet and a stitched coral rug. Day themes
 * are tints and prop swaps of this one room. Decoration only; collision
 * geometry lives in the engine.
 */

type Ctx = CanvasRenderingContext2D;

type Look = {
  wall: [string, string];
  groove: string;
  sky: 'day' | 'dusk' | 'night';
  shelf: 'spools' | 'plates' | 'crates';
  extra: 'none' | 'bunting' | 'curtains' | 'lights' | 'map';
  tint: string | null;
};

const LOOKS: Record<ThemeId, Look> = {
  workshop: {
    wall: ['#4BA79C', '#337F76'],
    groove: '#24665F',
    sky: 'day',
    shelf: 'spools',
    extra: 'none',
    tint: null,
  },
  porcelain: {
    wall: ['#4F9FB0', '#36788C'],
    groove: '#285F70',
    sky: 'day',
    shelf: 'plates',
    extra: 'none',
    tint: null,
  },
  foundry: {
    wall: ['#4A9A8C', '#336F66'],
    groove: '#24544D',
    sky: 'dusk',
    shelf: 'crates',
    extra: 'none',
    tint: 'rgba(255,150,60,0.10)',
  },
  breezy: {
    wall: ['#55AE9C', '#3A8676'],
    groove: '#2A6A5D',
    sky: 'day',
    shelf: 'spools',
    extra: 'curtains',
    tint: null,
  },
  lamplight: {
    wall: ['#336F6C', '#234F4E'],
    groove: '#183A39',
    sky: 'night',
    shelf: 'spools',
    extra: 'lights',
    tint: 'rgba(20,30,60,0.12)',
  },
  express: {
    wall: ['#4BA79C', '#337F76'],
    groove: '#24665F',
    sky: 'day',
    shelf: 'spools',
    extra: 'map',
    tint: null,
  },
  festive: {
    wall: ['#4BA79C', '#337F76'],
    groove: '#24665F',
    sky: 'dusk',
    shelf: 'spools',
    extra: 'bunting',
    tint: null,
  },
};

/** A small seeded random source, so decoration never flickers on resize. */
export const rng = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const rr = (
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void => {
  c.beginPath();
  c.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)));
};

/** A soft clay look: vertical gradient plus a top highlight. */
const clay = (
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  top: string,
  bottom: string
): void => {
  const g = c.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  rr(c, x, y, w, h, r);
  c.fillStyle = g;
  c.fill();
  rr(c, x + w * 0.08, y + h * 0.06, w * 0.84, Math.max(1, h * 0.14), r);
  c.fillStyle = 'rgba(255,255,255,0.22)';
  c.fill();
};

const shadowed = (
  c: Ctx,
  k: number,
  draw: () => void,
  blur = 10,
  dy = 5
): void => {
  c.save();
  c.shadowColor = 'rgba(30,40,40,0.35)';
  c.shadowBlur = blur * k;
  c.shadowOffsetY = dy * k;
  draw();
  c.restore();
};

// ------------------------------------------------------------------ wall

const paintWall = (c: Ctx, L: Layout, look: Look, seed: () => number): void => {
  const k = L.s / 400;
  const g = c.createLinearGradient(0, 0, 0, L.floorY);
  g.addColorStop(0, look.wall[0]);
  g.addColorStop(1, look.wall[1]);
  c.fillStyle = g;
  c.fillRect(0, 0, L.w, L.floorY + 2);
  const plank = L.len(0.075);
  for (let x = (L.ox % plank) - plank; x < L.w; x += plank) {
    c.fillStyle = `rgba(255,255,255,${(seed() * 0.07).toFixed(3)})`;
    c.fillRect(x, 0, plank, L.floorY);
    c.fillStyle = look.groove;
    c.fillRect(x, 0, Math.max(1, 2.2 * k), L.floorY);
    c.fillStyle = 'rgba(255,255,255,0.12)';
    c.fillRect(x + 2.2 * k, 0, Math.max(1, 1.2 * k), L.floorY);
    c.fillStyle = 'rgba(0,0,0,0.18)';
    for (const y of [L.y(0.9), L.y(0.25)]) {
      c.beginPath();
      c.arc(x + plank / 2, y, 1.4 * k, 0, Math.PI * 2);
      c.fill();
    }
  }
  // Ceiling beam.
  const beam = Math.max(14 * k, L.h * 0.02);
  clay(c, -10, 0, L.w + 20, beam, 0, '#C98B55', '#9A6236');
  // Soft light falloff toward the corners.
  const v = c.createRadialGradient(
    L.w / 2,
    L.y(0.7),
    L.s * 0.1,
    L.w / 2,
    L.y(0.6),
    L.w * 0.9
  );
  v.addColorStop(0, 'rgba(255,240,200,0.18)');
  v.addColorStop(1, 'rgba(10,40,40,0.28)');
  c.fillStyle = v;
  c.fillRect(0, 0, L.w, L.floorY);
};

/** The arched window's box in canvas pixels (shared by its layers). */
export type WindowBox = {
  x0: number;
  x1: number;
  top: number;
  bot: number;
  w: number;
  arch: number;
  frame: number;
  /** Depth of the wall around the glass. */
  rev: number;
  k: number;
};

export const windowBox = (L: Layout): WindowBox => {
  const k = L.s / 400;
  const x0 = L.x(0.29);
  const x1 = L.x(0.71);
  const spare = Math.max(0, L.floorY - L.s - L.h * 0.12);
  const top = L.y(0.97) - spare * 0.45;
  const bot = L.y(0.5);
  const w = x1 - x0;
  return { x0, x1, top, bot, w, arch: w / 2, frame: 12 * k, rev: 9 * k, k };
};

const archPath = (c: Ctx, B: WindowBox, inset: number): void => {
  const { x0, x1, top, bot, w, arch } = B;
  c.beginPath();
  c.moveTo(x0 + inset, bot - inset);
  c.lineTo(x0 + inset, top + arch);
  c.arc(x0 + w / 2, top + arch, arch - inset, Math.PI, 0);
  c.lineTo(x1 - inset, bot - inset);
  c.closePath();
};

/**
 * The window set into a thick wall: a bevelled frame, a shaded reveal and
 * an empty pane, so the far landscape layer shows through and can drift.
 */
const paintWindow = (c: Ctx, L: Layout, look: Look): void => {
  const B = windowBox(L);
  const { x0, x1, top, bot, w, arch, frame, rev, k } = B;
  const path = (inset: number): void => archPath(c, B, inset);
  shadowed(
    c,
    k,
    () => {
      path(-frame);
      const g = c.createLinearGradient(x0, top, x1, bot);
      g.addColorStop(0, '#FFF8EA');
      g.addColorStop(1, '#DCC7A2');
      c.fillStyle = g;
      c.fill();
    },
    18,
    9
  );
  // Bevel: a lit rim toward the light, a shaded rim away from it.
  const bev = c.createLinearGradient(x0, top, x1, bot);
  bev.addColorStop(0, 'rgba(255,255,255,0.9)');
  bev.addColorStop(0.55, 'rgba(255,255,255,0.15)');
  bev.addColorStop(1, 'rgba(120,85,40,0.45)');
  c.strokeStyle = bev;
  c.lineWidth = 2.6 * k;
  path(-frame + 1.6 * k);
  c.stroke();
  // The reveal: the wall's thickness, darker under the arch.
  path(0);
  const rg = c.createLinearGradient(0, top, 0, bot);
  rg.addColorStop(0, '#B49467');
  rg.addColorStop(0.45, '#D8C29B');
  rg.addColorStop(1, '#F4E6CA');
  c.fillStyle = rg;
  c.fill();
  c.strokeStyle = 'rgba(110,80,40,0.35)';
  c.lineWidth = 1.4 * k;
  path(rev);
  c.stroke();
  // The glass is cut out; the landscape layer sits behind it.
  c.save();
  c.globalCompositeOperation = 'destination-out';
  path(rev);
  c.fill();
  c.restore();
  c.save();
  path(rev);
  c.clip();
  // The reveal's shadow falling onto the pane.
  const sh = c.createLinearGradient(0, top + rev, 0, top + rev + arch * 0.7);
  sh.addColorStop(0, 'rgba(20,50,60,0.3)');
  sh.addColorStop(1, 'rgba(20,50,60,0)');
  c.fillStyle = sh;
  c.fillRect(x0, top, w, arch * 0.7 + rev);
  const sl = c.createLinearGradient(x0 + rev, 0, x0 + rev + 16 * k, 0);
  sl.addColorStop(0, 'rgba(20,50,60,0.22)');
  sl.addColorStop(1, 'rgba(20,50,60,0)');
  c.fillStyle = sl;
  c.fillRect(x0, top, rev + 16 * k, bot - top);
  // Mullions and transom, each casting a small shadow on the view.
  const bar = 6 * k;
  const bars: [number, number, number, number][] = [
    ...[1 / 3, 2 / 3].map((t): [number, number, number, number] => [
      x0 + w * t - bar / 2,
      top + arch * 0.35,
      bar,
      bot - top - arch * 0.35,
    ]),
    [x0, top + arch + (bot - top - arch) * 0.32, w, bar],
  ];
  c.fillStyle = 'rgba(20,50,60,0.22)';
  for (const [bx, by, bw, bh] of bars)
    c.fillRect(bx + 2.5 * k, by + 3 * k, bw, bh);
  for (const [bx, by, bw, bh] of bars) {
    c.fillStyle = '#FFF3DC';
    c.fillRect(bx, by, bw, bh);
    c.fillStyle = 'rgba(170,130,80,0.45)';
    if (bw < bh) c.fillRect(bx + bw - 1.4 * k, by, 1.4 * k, bh);
    else c.fillRect(bx, by + bh - 1.4 * k, bw, 1.4 * k);
  }
  c.strokeStyle = 'rgba(255,255,255,0.3)';
  c.lineWidth = 8 * k;
  c.beginPath();
  c.moveTo(x0 + w * 0.12, bot);
  c.lineTo(x0 + w * 0.42, top);
  c.stroke();
  c.restore();
  // Sill: a lit top and a shaded front edge.
  shadowed(
    c,
    k,
    () =>
      clay(
        c,
        x0 - frame * 1.4,
        bot - 2 * k,
        w + frame * 2.8,
        10 * k,
        4 * k,
        '#FFF6E4',
        '#E6D3B0'
      ),
    12,
    7
  );
  rr(c, x0 - frame * 1.4, bot + 6 * k, w + frame * 2.8, 6 * k, 2.5 * k);
  c.fillStyle = '#C8AC80';
  c.fill();
  pottedPlant(c, k, x0 + w * 0.82, bot - 2 * k, 0.8);
  if (look.extra === 'curtains') {
    for (const side of [-1, 1]) {
      const cx = side < 0 ? x0 - frame * 1.2 : x1 + frame * 1.2;
      const g = c.createLinearGradient(cx - 14 * k, 0, cx + 14 * k, 0);
      g.addColorStop(0, '#E5736A');
      g.addColorStop(0.5, '#F5A396');
      g.addColorStop(1, '#D9605A');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(cx - 12 * k, top - 6 * k);
      c.quadraticCurveTo(
        cx + side * 12 * k,
        (top + bot) / 2,
        cx - 4 * k * side,
        bot + 18 * k
      );
      c.lineTo(cx + 12 * k * side, bot + 18 * k);
      c.quadraticCurveTo(
        cx + side * 26 * k,
        (top + bot) / 2,
        cx + 12 * k,
        top - 6 * k
      );
      c.closePath();
      c.fill();
    }
  }
};

/**
 * The view through the window: sky, clouds or stars and rolling hills,
 * painted wider than the pane by `mx`/`my` so it can drift behind it.
 */
export const paintView = (
  canvas: HTMLCanvasElement,
  L: Layout,
  theme: ThemeId,
  mx: number,
  my: number
): void => {
  const c = canvas.getContext('2d');
  if (!c) return;
  const look = LOOKS[theme];
  const B = windowBox(L);
  const { x0, x1, top, bot, w, arch, k } = B;
  const seed = rng(theme.length * 131 + 7);
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.save();
  c.translate(-(x0 - mx), -(top - my));
  const X0 = x0 - mx;
  const X1 = x1 + mx;
  const T = top - my;
  const BOT = bot + my;
  const sky = c.createLinearGradient(0, top, 0, bot);
  if (look.sky === 'day') {
    sky.addColorStop(0, '#7FC6EE');
    sky.addColorStop(1, '#D4F1FB');
  } else if (look.sky === 'dusk') {
    sky.addColorStop(0, '#F3A07E');
    sky.addColorStop(0.6, '#FBD08F');
    sky.addColorStop(1, '#FFE9BC');
  } else {
    sky.addColorStop(0, '#1C2C55');
    sky.addColorStop(1, '#3E5A86');
  }
  c.fillStyle = sky;
  c.fillRect(X0, T, X1 - X0, BOT - T);
  if (look.sky === 'night') {
    c.fillStyle = '#FFF4D8';
    for (let i = 0; i < 40; i += 1) {
      c.globalAlpha = 0.4 + seed() * 0.6;
      c.beginPath();
      c.arc(
        X0 + seed() * (X1 - X0),
        T + seed() * (bot - T) * 0.7,
        (0.6 + seed() * 1.3) * k,
        0,
        Math.PI * 2
      );
      c.fill();
    }
    c.globalAlpha = 1;
    c.fillStyle = '#FBE7B0';
    c.beginPath();
    c.arc(x0 + w * 0.7, top + arch * 0.75, 13 * k, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#1C2C55';
    c.beginPath();
    c.arc(
      x0 + w * 0.7 + 6 * k,
      top + arch * 0.75 - 3 * k,
      11 * k,
      0,
      Math.PI * 2
    );
    c.fill();
  } else {
    c.fillStyle = 'rgba(255,255,255,0.92)';
    for (let i = 0; i < 4; i += 1) {
      const cx = X0 + (0.12 + i * 0.27) * (X1 - X0);
      const cy = top + arch * (0.6 + seed() * 0.7);
      for (let j = 0; j < 4; j += 1) {
        c.beginPath();
        c.arc(
          cx + (j - 1.5) * 8 * k,
          cy - (j % 2) * 4 * k,
          (6 + seed() * 4) * k,
          0,
          Math.PI * 2
        );
        c.fill();
      }
    }
  }
  const hill = (
    base: number,
    amp: number,
    color: string,
    phase: number
  ): void => {
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(X0, BOT);
    for (let i = 0; i <= 28; i += 1) {
      const t = i / 28;
      const tw = (X0 + t * (X1 - X0) - x0) / w;
      c.lineTo(
        X0 + t * (X1 - X0),
        bot - base - Math.sin(tw * Math.PI * 1.6 + phase) * amp - amp
      );
    }
    c.lineTo(X1, BOT);
    c.closePath();
    c.fill();
  };
  const night = look.sky === 'night';
  hill(L.len(0.08), L.len(0.03), night ? '#2B4A63' : '#9CCBC0', 0.4);
  hill(L.len(0.035), L.len(0.035), night ? '#23413A' : '#79BE72', 2.1);
  hill(L.len(0.0), L.len(0.03), night ? '#1C3530' : '#5EA95A', 4.0);
  c.restore();
};

/** Where the light shafts are painted, in canvas pixels. */
export const shaftBox = (
  L: Layout
): { x: number; y: number; w: number; h: number } => {
  const B = windowBox(L);
  const x = Math.floor(B.x0 - 20 * B.k);
  const y = Math.floor(B.top + B.arch * 0.3);
  return {
    x,
    y,
    w: Math.ceil(B.x1 + L.len(0.32) - x),
    h: Math.ceil(L.h - y),
  };
};

/**
 * Light falling through the panes onto the floor: soft slanted beams and a
 * pool on the rug, added on top of the room.
 */
export const paintShafts = (
  canvas: HTMLCanvasElement,
  L: Layout,
  theme: ThemeId
): void => {
  const c = canvas.getContext('2d');
  if (!c) return;
  const box = shaftBox(L);
  const B = windowBox(L);
  const sky = LOOKS[theme].sky;
  const rgb =
    sky === 'night'
      ? '170,200,255'
      : sky === 'dusk'
        ? '255,196,130'
        : '255,244,214';
  const power = sky === 'night' ? 0.55 : 1;
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.save();
  c.translate(-box.x, -box.y);
  const floorAt = L.floorY + (L.h - L.floorY) * 0.55;
  const drop = floorAt - B.bot;
  const slant = L.len(0.16);
  const panes = [0, 1, 2].map((i) => ({
    a: B.x0 + B.rev + ((B.w - B.rev * 2) * i) / 3 + 4 * B.k,
    b: B.x0 + B.rev + ((B.w - B.rev * 2) * (i + 1)) / 3 - 4 * B.k,
  }));
  // Beams start faint inside the pane and are brightest past the sill,
  // so the view itself never washes out.
  const startY = B.bot - (B.bot - B.top) * 0.22;
  const sill = (B.bot + 14 * B.k - startY) / (floorAt - startY);
  for (const [i, p] of panes.entries()) {
    for (let layer = 0; layer < 4; layer += 1) {
      const grow = layer * 7 * B.k;
      const g = c.createLinearGradient(0, startY, 0, floorAt);
      const a = (0.07 - layer * 0.012) * power * (i === 1 ? 1.1 : 1);
      g.addColorStop(0, `rgba(${rgb},0)`);
      g.addColorStop(Math.min(0.5, sill), `rgba(${rgb},${a.toFixed(3)})`);
      g.addColorStop(0.65, `rgba(${rgb},${(a * 0.6).toFixed(3)})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(p.a - grow * 0.4, startY);
      c.lineTo(p.b + grow * 0.4, startY);
      c.lineTo(
        p.b + slant + (p.b - p.a) * 0.35 + grow,
        startY + drop + 40 * B.k
      );
      c.lineTo(
        p.a + slant - (p.b - p.a) * 0.1 - grow,
        startY + drop + 40 * B.k
      );
      c.closePath();
      c.fill();
    }
  }
  // A warm pool where the beams land.
  const px = (B.x0 + B.x1) / 2 + slant * 1.1;
  const pool = c.createRadialGradient(px, floorAt, 0, px, floorAt, B.w * 0.8);
  pool.addColorStop(0, `rgba(${rgb},${(0.2 * power).toFixed(3)})`);
  pool.addColorStop(1, `rgba(${rgb},0)`);
  c.save();
  c.translate(px, floorAt);
  c.scale(1, 0.32);
  c.translate(-px, -floorAt);
  c.fillStyle = pool;
  c.fillRect(px - B.w, floorAt - B.w, B.w * 2, B.w * 2);
  c.restore();
  c.restore();
};

const pottedPlant = (
  c: Ctx,
  k: number,
  x: number,
  base: number,
  scale: number
): void => {
  const s = k * scale;
  shadowed(
    c,
    k,
    () =>
      clay(
        c,
        x - 13 * s,
        base - 20 * s,
        26 * s,
        20 * s,
        6 * s,
        '#F08A7E',
        '#C9544E'
      ),
    6,
    3
  );
  const leaves: [number, number, number][] = [
    [-12, -34, -0.6],
    [10, -36, 0.6],
    [-2, -44, 0],
    [-16, -24, -1.1],
    [15, -26, 1.1],
  ];
  for (const [dx, dy, rot] of leaves) {
    c.save();
    c.translate(x + dx * s, base - 18 * s + dy * s * 0.5);
    c.rotate(rot);
    const g = c.createLinearGradient(0, -14 * s, 0, 14 * s);
    g.addColorStop(0, '#8FD46A');
    g.addColorStop(1, '#3E9442');
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(0, 0, 6.5 * s, 13 * s, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.35)';
    c.lineWidth = 1.2 * s;
    c.beginPath();
    c.moveTo(0, 10 * s);
    c.lineTo(0, -10 * s);
    c.stroke();
    c.restore();
  }
};

/** One heart-shaped pothos leaf, tip pointing along +y in local space. */
const heartLeaf = (c: Ctx, size: number, dark: boolean): void => {
  const L = size;
  const g = c.createLinearGradient(-L * 0.6, 0, L * 0.6, L);
  if (dark) {
    g.addColorStop(0, '#5FAE4B');
    g.addColorStop(1, '#2C7330');
  } else {
    g.addColorStop(0, '#9BDB6E');
    g.addColorStop(1, '#4C9F3E');
  }
  c.beginPath();
  c.moveTo(0, L * 0.12);
  c.bezierCurveTo(
    -L * 0.18,
    -L * 0.12,
    -L * 0.72,
    -L * 0.04,
    -L * 0.6,
    L * 0.38
  );
  c.bezierCurveTo(-L * 0.5, L * 0.7, -L * 0.18, L * 0.86, 0, L);
  c.bezierCurveTo(L * 0.18, L * 0.86, L * 0.5, L * 0.7, L * 0.6, L * 0.38);
  c.bezierCurveTo(L * 0.72, -L * 0.04, L * 0.18, -L * 0.12, 0, L * 0.12);
  c.closePath();
  c.fillStyle = g;
  c.fill();
  c.strokeStyle = dark ? 'rgba(20,60,25,0.35)' : 'rgba(40,90,40,0.3)';
  c.lineWidth = Math.max(0.6, L * 0.04);
  c.stroke();
  // Light midrib with two side veins.
  c.strokeStyle = 'rgba(235,255,210,0.6)';
  c.lineWidth = Math.max(0.6, L * 0.05);
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(0, L * 0.16);
  c.quadraticCurveTo(L * 0.04, L * 0.55, 0, L * 0.9);
  c.moveTo(L * 0.02, L * 0.42);
  c.lineTo(-L * 0.26, L * 0.3);
  c.moveTo(L * 0.02, L * 0.42);
  c.lineTo(L * 0.28, L * 0.32);
  c.stroke();
  // Soft highlight on one lobe.
  const hl = c.createRadialGradient(
    -L * 0.25,
    L * 0.3,
    0,
    -L * 0.25,
    L * 0.3,
    L * 0.32
  );
  hl.addColorStop(0, 'rgba(255,255,255,0.35)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = hl;
  c.beginPath();
  c.ellipse(-L * 0.25, L * 0.32, L * 0.22, L * 0.3, 0.3, 0, Math.PI * 2);
  c.fill();
};

/** Offset from the corner, length in world units, and curl of each vine. */
const VINES: [number, number, number][] = [
  [10, 0.46, 0.6],
  [34, 0.32, -0.4],
  [58, 0.2, 0.9],
];

/**
 * One hanging pothos vine in its own small canvas, so it can sit on a
 * parallax layer and sway about its anchor on the ceiling beam.
 */
export type VinePiece = {
  side: 'left' | 'right';
  v: number;
  /** Canvas box in room pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Anchor (pivot) in room pixels. */
  ax: number;
  ay: number;
  len: number;
};

const vineShape = (L: Layout, side: 'left' | 'right', v: number) => {
  const k = L.s / 400;
  const dir = side === 'left' ? 1 : -1;
  const edge = side === 'left' ? 0 : L.w;
  const beam = Math.max(14 * k, L.h * 0.02);
  const [offset, lenW, sway] = VINES[v] ?? [10, 0.46, 0.6];
  // Tall phone rooms have spare wall above the world: let vines use it.
  const headroom = Math.max(0, L.floorY - L.s - beam);
  const x0 = edge + dir * offset * k;
  const y0 = beam * 0.6;
  const len = L.len(lenW) + headroom * (lenW / 0.46) * 0.32;
  const x1 = x0 + dir * (18 + sway * 14) * k;
  const c1 = { x: x0 + dir * 26 * k, y: y0 + len * 0.3 };
  const c2 = { x: x1 - dir * 22 * k * sway, y: y0 + len * 0.7 };
  const end = { x: x1, y: y0 + len };
  return { k, dir, edge, beam, x0, y0, len, c1, c2, end };
};

export const vinePieces = (L: Layout): VinePiece[] => {
  const out: VinePiece[] = [];
  for (const side of ['left', 'right'] as const) {
    VINES.forEach((_, v) => {
      const g = vineShape(L, side, v);
      const xs = [g.x0, g.end.x, g.c1.x, g.c2.x];
      if (v === 0)
        xs.push(g.edge - g.dir * 12 * g.k, g.edge + g.dir * 72 * g.k);
      const pad = 34 * g.k;
      const left = Math.floor(Math.min(...xs) - pad);
      const right = Math.ceil(Math.max(...xs) + pad);
      out.push({
        side,
        v,
        x: left,
        y: 0,
        w: right - left,
        h: Math.ceil(g.y0 + g.len + pad),
        ax: g.x0,
        ay: g.y0,
        len: g.len,
      });
    });
  }
  return out;
};

/** Paints one vine (and, for the first, the cluster at the beam). */
export const paintVine = (
  canvas: HTMLCanvasElement,
  L: Layout,
  piece: VinePiece
): void => {
  const c = canvas.getContext('2d');
  if (!c) return;
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.save();
  c.translate(-piece.x, -piece.y);
  const { side, v } = piece;
  const { k, dir, edge, beam, x0, y0, len, c1, c2, end } = vineShape(
    L,
    side,
    v
  );
  const seed = rng(977 + (side === 'left' ? 0 : 50) + v * 7);
  const at = (t: number): { x: number; y: number } => {
    const u = 1 - t;
    return {
      x:
        u * u * u * x0 +
        3 * u * u * t * c1.x +
        3 * u * t * t * c2.x +
        t * t * t * end.x,
      y:
        u * u * u * y0 +
        3 * u * u * t * c1.y +
        3 * u * t * t * c2.y +
        t * t * t * end.y,
    };
  };
  c.strokeStyle = '#2F6B2C';
  c.lineWidth = Math.max(1.2, 2.2 * k);
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(x0, y0);
  c.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, end.x, end.y);
  c.stroke();
  const count = Math.max(3, Math.round((len / L.s) * 13));
  for (let i = 1; i <= count; i += 1) {
    const t = i / count;
    const p = at(t);
    const q = at(Math.min(1, t + 0.02));
    const tangent = Math.atan2(q.y - p.y, q.x - p.x);
    const out = i % 2 === 0 ? 1 : -1;
    const size = (17 + seed() * 6 - t * 5) * k;
    // A short petiole, then the leaf hanging outward and down.
    const angle = tangent - Math.PI / 2 + out * (0.95 + seed() * 0.35);
    const px = p.x + Math.cos(tangent + (out * Math.PI) / 2) * 4 * k;
    const py = p.y + Math.sin(tangent + (out * Math.PI) / 2) * 4 * k;
    c.strokeStyle = '#3B7A33';
    c.lineWidth = Math.max(0.8, 1.4 * k);
    c.beginPath();
    c.moveTo(p.x, p.y);
    c.lineTo(px, py);
    c.stroke();
    c.save();
    c.translate(px, py);
    c.rotate(angle);
    // Leaves sit off the wall: a deeper, softer shadow below each.
    c.shadowColor = 'rgba(10,40,30,0.32)';
    c.shadowBlur = 5 * k;
    c.shadowOffsetY = 3 * k;
    heartLeaf(c, size, (i + v) % 3 === 0);
    c.restore();
  }
  // A last small leaf at the very tip.
  c.save();
  c.translate(end.x, end.y);
  c.rotate(-0.15 * dir);
  heartLeaf(c, 9 * k, false);
  c.restore();
  if (v === 0) {
    // A tidy cluster where the vines hang from the beam.
    for (const [dx, rot, sz, dark] of [
      [8, -0.5, 20, true],
      [28, 0.35, 18, false],
      [48, -0.1, 16, true],
    ] as const) {
      c.save();
      c.translate(edge + dir * dx * k, beam * 0.5);
      c.rotate(rot * dir);
      c.shadowColor = 'rgba(10,40,30,0.3)';
      c.shadowBlur = 4 * k;
      c.shadowOffsetY = 2 * k;
      heartLeaf(c, sz * k, dark);
      c.restore();
    }
  }
  c.restore();
};

/** A soft dark pool where something rests on the floor. */
const contact = (
  c: Ctx,
  cx: number,
  y: number,
  w: number,
  strength = 0.34
): void => {
  c.save();
  c.translate(cx, y);
  c.scale(1, 0.16);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, w / 2);
  g.addColorStop(0, `rgba(40,25,10,${strength})`);
  g.addColorStop(0.6, `rgba(40,25,10,${(strength * 0.45).toFixed(3)})`);
  g.addColorStop(1, 'rgba(40,25,10,0)');
  c.fillStyle = g;
  c.fillRect(-w / 2, -w / 2, w, w);
  c.restore();
};

/** Thread spools, plates or crates on a wooden wall shelf. */
const paintShelf = (
  c: Ctx,
  L: Layout,
  look: Look,
  x0w: number,
  x1w: number,
  yw: number,
  seed: () => number
): void => {
  const k = L.s / 400;
  const x0 = L.x(x0w);
  const x1 = L.x(x1w);
  const y = L.y(yw);
  shadowed(c, k, () =>
    clay(c, x0, y, x1 - x0, 9 * k, 3 * k, '#E2A56B', '#A86A3A')
  );
  for (const bx of [x0 + 10 * k, x1 - 16 * k]) {
    c.fillStyle = '#8A5634';
    c.beginPath();
    c.moveTo(bx, y + 9 * k);
    c.lineTo(bx + 6 * k, y + 9 * k);
    c.lineTo(bx, y + 22 * k);
    c.closePath();
    c.fill();
  }
  const colors = [
    '#E5736A',
    '#3AAE9F',
    '#8C6BC2',
    '#F2BD55',
    '#5B8FD9',
    '#E98FB0',
  ];
  let x = x0 + 8 * k;
  while (x < x1 - 22 * k) {
    const col = colors[Math.floor(seed() * colors.length)] ?? '#E5736A';
    if (look.shelf === 'plates') {
      const r = (11 + seed() * 4) * k;
      c.fillStyle = '#FDFBF4';
      c.beginPath();
      c.ellipse(x + r, y - r, r, r, 0, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#3A6EA8';
      c.lineWidth = 2 * k;
      c.beginPath();
      c.arc(x + r, y - r, r * 0.65, 0, Math.PI * 2);
      c.stroke();
      x += r * 2 + 4 * k;
    } else if (look.shelf === 'crates') {
      const s = (16 + seed() * 6) * k;
      shadowed(
        c,
        k,
        () => clay(c, x, y - s, s, s, 2 * k, '#D9A36A', '#A06A3C'),
        4,
        2
      );
      c.strokeStyle = 'rgba(80,40,10,0.4)';
      c.lineWidth = 1.4 * k;
      c.strokeRect(x + 2 * k, y - s + 2 * k, s - 4 * k, s - 4 * k);
      x += s + 4 * k;
    } else {
      const sw = (12 + seed() * 4) * k;
      const sh = (16 + seed() * 6) * k;
      shadowed(
        c,
        k,
        () => {
          clay(c, x, y - sh, sw, sh, 2 * k, '#E2BE86', '#B98A52');
        },
        4,
        2
      );
      clay(
        c,
        x + 1.5 * k,
        y - sh + 3 * k,
        sw - 3 * k,
        sh - 6 * k,
        1.5 * k,
        col,
        col
      );
      c.strokeStyle = 'rgba(0,0,0,0.15)';
      c.lineWidth = 1 * k;
      for (let ty = y - sh + 5 * k; ty < y - 4 * k; ty += 2.5 * k) {
        c.beginPath();
        c.moveTo(x + 2 * k, ty);
        c.lineTo(x + sw - 2 * k, ty + 1 * k);
        c.stroke();
      }
      x += sw + 5 * k;
    }
  }
};

const paintPicture = (c: Ctx, L: Layout, cxw: number, cyw: number): void => {
  const k = L.s / 400;
  const w = L.len(0.14);
  const h = L.len(0.11);
  c.save();
  c.translate(L.x(cxw), L.y(cyw));
  c.rotate(-0.05);
  shadowed(c, k, () =>
    clay(c, -w / 2, -h / 2, w, h, 4 * k, '#C98B55', '#8A5634')
  );
  clay(
    c,
    -w / 2 + 6 * k,
    -h / 2 + 6 * k,
    w - 12 * k,
    h - 12 * k,
    2 * k,
    '#F7EBD3',
    '#E5D3B1'
  );
  const ew = w * 0.5;
  const eh = h * 0.38;
  c.fillStyle = '#FFF8EA';
  c.strokeStyle = '#B98A52';
  c.lineWidth = 1.5 * k;
  rr(c, -ew / 2, -eh / 2, ew, eh, 2 * k);
  c.fill();
  c.stroke();
  c.beginPath();
  c.moveTo(-ew / 2, -eh / 2);
  c.lineTo(0, eh * 0.1);
  c.lineTo(ew / 2, -eh / 2);
  c.stroke();
  c.strokeStyle = '#7A4A22';
  c.beginPath();
  c.moveTo(-w * 0.18, -h / 2);
  c.lineTo(0, -h / 2 - 12 * k);
  c.lineTo(w * 0.18, -h / 2);
  c.stroke();
  c.restore();
};

const paintCabinet = (
  c: Ctx,
  L: Layout,
  x0w: number,
  x1w: number,
  topw: number
): void => {
  const k = L.s / 400;
  const x0 = L.x(x0w);
  const x1 = L.x(x1w);
  const top = L.y(topw);
  const bottom = L.floorY;
  shadowed(
    c,
    k,
    () => clay(c, x0, top, x1 - x0, bottom - top, 8 * k, '#58B3A6', '#2F8378'),
    12,
    6
  );
  clay(
    c,
    x0 - 4 * k,
    top - 6 * k,
    x1 - x0 + 8 * k,
    10 * k,
    4 * k,
    '#E2A56B',
    '#A86A3A'
  );
  const n = 2;
  const gap = 6 * k;
  const dh = (bottom - top - gap * (n + 1) - 10 * k) / n;
  for (let i = 0; i < n; i += 1) {
    const y = top + gap + i * (dh + gap);
    clay(c, x0 + gap, y, x1 - x0 - gap * 2, dh, 6 * k, '#6CC2B4', '#3F978B');
    clay(
      c,
      (x0 + x1) / 2 - 12 * k,
      y + dh / 2 - 4 * k,
      24 * k,
      8 * k,
      4 * k,
      '#E8C48C',
      '#B98A52'
    );
  }
};

const boxesFor = (
  side: 'left' | 'right'
): [number, number, number, number][] =>
  side === 'left'
    ? [
        [-0.06, 0.0, 0.16, 0.13],
        [0.08, 0.0, 0.12, 0.1],
        [-0.03, 0.13, 0.13, 0.1],
      ]
    : [
        [0.9, 0.0, 0.16, 0.13],
        [0.8, 0.0, 0.12, 0.1],
        [0.9, 0.13, 0.13, 0.1],
      ];

const paintBoxes = (c: Ctx, L: Layout, side: 'left' | 'right'): void => {
  const k = L.s / 400;
  for (const [xw, yw, ww, hw] of boxesFor(side)) {
    const x = L.x(xw);
    const w = L.len(ww);
    const h = L.len(hw);
    const y = L.y(yw) - h;
    shadowed(
      c,
      k,
      () => clay(c, x, y, w, h, 3 * k, '#E7BE84', '#C08A52'),
      8,
      4
    );
    c.fillStyle = 'rgba(160,110,60,0.45)';
    c.fillRect(x + w * 0.42, y, w * 0.16, h);
    c.strokeStyle = 'rgba(120,80,40,0.35)';
    c.lineWidth = 1.4 * k;
    c.beginPath();
    c.moveTo(x, y + 4 * k);
    c.lineTo(x + w, y + 4 * k);
    c.stroke();
  }
};

const paintBunting = (c: Ctx, L: Layout, seed: () => number): void => {
  const k = L.s / 400;
  const colors = ['#E5736A', '#F2BD55', '#3AAE9F', '#FFF4D8', '#8C6BC2'];
  const y0 = L.y(1.0);
  const x0 = L.x(-0.05);
  const x1 = L.x(1.05);
  c.strokeStyle = '#7D4C27';
  c.lineWidth = 1.5 * k;
  c.beginPath();
  c.moveTo(x0, y0);
  c.quadraticCurveTo((x0 + x1) / 2, y0 + L.len(0.12), x1, y0);
  c.stroke();
  for (let i = 1; i < 16; i += 1) {
    const t = i / 16;
    const px = x0 + (x1 - x0) * t;
    const py = y0 + L.len(0.12) * 2 * t * (1 - t);
    c.fillStyle = colors[Math.floor(seed() * colors.length)] ?? '#E5736A';
    c.beginPath();
    c.moveTo(px - 7 * k, py);
    c.lineTo(px + 7 * k, py);
    c.lineTo(px, py + 15 * k);
    c.closePath();
    c.fill();
  }
};

const paintLights = (c: Ctx, L: Layout): void => {
  const k = L.s / 400;
  const y0 = L.y(1.01);
  const x0 = L.x(-0.05);
  const x1 = L.x(1.05);
  c.strokeStyle = '#2A2A2A';
  c.lineWidth = 1.2 * k;
  c.beginPath();
  c.moveTo(x0, y0);
  c.quadraticCurveTo((x0 + x1) / 2, y0 + L.len(0.1), x1, y0);
  c.stroke();
  for (let i = 1; i < 18; i += 1) {
    const t = i / 18;
    const px = x0 + (x1 - x0) * t;
    const py = y0 + L.len(0.1) * 2 * t * (1 - t) + 4 * k;
    const g = c.createRadialGradient(px, py, 0, px, py, 12 * k);
    g.addColorStop(0, 'rgba(255,220,130,0.9)');
    g.addColorStop(1, 'rgba(255,220,130,0)');
    c.fillStyle = g;
    c.fillRect(px - 12 * k, py - 12 * k, 24 * k, 24 * k);
    c.fillStyle = '#FFE9A8';
    c.beginPath();
    c.arc(px, py, 3 * k, 0, Math.PI * 2);
    c.fill();
  }
};

const paintRouteMap = (c: Ctx, L: Layout, cxw: number, cyw: number): void => {
  const k = L.s / 400;
  const w = L.len(0.15);
  const h = L.len(0.17);
  c.save();
  c.translate(L.x(cxw), L.y(cyw));
  c.rotate(0.04);
  shadowed(c, k, () =>
    clay(c, -w / 2, -h / 2, w, h, 4 * k, '#FFF6E4', '#EBD9B9')
  );
  c.strokeStyle = '#E5736A';
  c.lineWidth = 1.8 * k;
  c.setLineDash([3 * k, 3 * k]);
  c.beginPath();
  for (let i = 0; i < 12; i += 1) {
    const t = i / 11;
    const px = -w * 0.35 + w * 0.7 * t;
    const py = Math.sin(t * Math.PI * 2.2) * h * 0.22;
    if (i) c.lineTo(px, py);
    else c.moveTo(px, py);
  }
  c.stroke();
  c.setLineDash([]);
  c.restore();
};

// ----------------------------------------------------------------- floor

const paintFloor = (c: Ctx, L: Layout): void => {
  const k = L.s / 400;
  const g = c.createLinearGradient(0, L.floorY, 0, L.h);
  g.addColorStop(0, '#D9A066');
  g.addColorStop(1, '#B9783F');
  c.fillStyle = g;
  c.fillRect(0, L.floorY, L.w, L.h - L.floorY);
  const depth = L.h - L.floorY;
  c.strokeStyle = 'rgba(110,60,25,0.28)';
  c.lineWidth = 1.4 * k;
  // Planks running toward a vanishing point above the room.
  const vx = L.w / 2;
  for (let i = -12; i <= 12; i += 1) {
    const fx = vx + i * L.len(0.12);
    c.beginPath();
    c.moveTo(vx + (fx - vx) * 0.62, L.floorY);
    c.lineTo(fx, L.h);
    c.stroke();
  }
  for (let t = 0.18; t < 1; t += 0.24) {
    const y = L.floorY + depth * t * t * 1.1;
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(L.w, y);
    c.stroke();
  }
  // Baseboard, with the floor darkening where it meets the wall.
  const seam = c.createLinearGradient(0, L.floorY, 0, L.floorY + 16 * k);
  seam.addColorStop(0, 'rgba(70,35,10,0.3)');
  seam.addColorStop(1, 'rgba(70,35,10,0)');
  c.fillStyle = seam;
  c.fillRect(0, L.floorY, L.w, 16 * k);
  clay(c, -4, L.floorY - 9 * k, L.w + 8, 11 * k, 0, '#E2A56B', '#A86A3A');
  c.fillStyle = 'rgba(90,50,20,0.35)';
  c.fillRect(-4, L.floorY + 1 * k, L.w + 8, 1.5 * k);
  // The stitched coral rug, in perspective.
  const backY = L.floorY + depth * 0.08;
  const frontY = L.h + depth * 0.2;
  const bl = L.x(0.06);
  const br = L.x(0.94);
  const fl = L.x(-0.12);
  const fr = L.x(1.12);
  const rug = (inset: number): void => {
    c.beginPath();
    c.moveTo(bl + inset, backY + inset * 0.6);
    c.lineTo(br - inset, backY + inset * 0.6);
    c.lineTo(fr - inset * 1.6, frontY);
    c.lineTo(fl + inset * 1.6, frontY);
    c.closePath();
  };
  shadowed(
    c,
    k,
    () => {
      rug(0);
      const rg = c.createLinearGradient(0, backY, 0, L.h);
      rg.addColorStop(0, '#E37E71');
      rg.addColorStop(1, '#C95A50');
      c.fillStyle = rg;
      c.fill();
    },
    8,
    3
  );
  c.save();
  rug(0);
  c.clip();
  c.fillStyle = 'rgba(255,255,255,0.05)';
  for (let y = backY; y < L.h; y += 3 * k) c.fillRect(0, y, L.w, 1 * k);
  c.restore();
  c.strokeStyle = '#FFE9D2';
  c.lineWidth = 2.2 * k;
  c.setLineDash([7 * k, 6 * k]);
  rug(9 * k);
  c.stroke();
  c.setLineDash([]);
};

/** The whole static room, painted once per size and theme. */
export const paintBackdrop = (
  canvas: HTMLCanvasElement,
  L: Layout,
  theme: ThemeId,
  side: 'left' | 'right'
): void => {
  const c = canvas.getContext('2d');
  if (!c) return;
  const look = LOOKS[theme];
  const seed = rng(theme.length * 977 + (side === 'left' ? 1 : 2));
  c.clearRect(0, 0, L.w, L.h);
  paintWall(c, L, look, seed);
  paintWindow(c, L, look);
  // Props sit on the wall opposite the launcher.
  const far = side === 'left';
  const px0 = far ? 0.76 : -0.02;
  const px1 = far ? 1.02 : 0.24;
  paintPicture(c, L, (px0 + px1) / 2, 0.9);
  paintShelf(c, L, look, px0, px1, 0.72, seed);
  paintCabinet(c, L, px0 + 0.02, px1 - 0.02, 0.34);
  pottedPlant(c, L.s / 400, L.x((px0 + px1) / 2), L.y(0.35), 1.15);
  if (look.extra === 'map') paintRouteMap(c, L, far ? 0.16 : 0.84, 0.9);
  paintBoxes(c, L, side);
  if (look.extra === 'bunting') paintBunting(c, L, seed);
  if (look.extra === 'lights') paintLights(c, L);
  paintFloor(c, L);
  // Things that stand on the floor press a dark pool into it.
  contact(c, L.x((px0 + px1) / 2), L.floorY + 2, L.len(px1 - px0) * 1.15, 0.4);
  for (const [xw, yw, ww] of boxesFor(side)) {
    if (yw === 0) contact(c, L.x(xw + ww / 2), L.floorY + 2, L.len(ww) * 1.3);
  }
  if (look.tint) {
    c.fillStyle = look.tint;
    c.fillRect(0, 0, L.w, L.h);
  }
};

/** Warm daylight from the window (or lamplight at night), added on top. */
export const paintGlow = (
  canvas: HTMLCanvasElement,
  L: Layout,
  theme: ThemeId
): void => {
  const c = canvas.getContext('2d');
  if (!c) return;
  c.clearRect(0, 0, L.w, L.h);
  const night = LOOKS[theme].sky === 'night';
  const x = L.x(0.5);
  const y = L.y(0.72);
  const g = c.createRadialGradient(x, y, 0, x, y + L.len(0.3), L.len(0.75));
  g.addColorStop(
    0,
    night ? 'rgba(255,200,120,0.30)' : 'rgba(255,245,210,0.30)'
  );
  g.addColorStop(1, 'rgba(255,240,200,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, L.w, L.h);
};

export const paintVignette = (canvas: HTMLCanvasElement, L: Layout): void => {
  const c = canvas.getContext('2d');
  if (!c) return;
  c.clearRect(0, 0, L.w, L.h);
  const g = c.createRadialGradient(
    L.w / 2,
    L.h * 0.5,
    Math.min(L.w, L.h) * 0.4,
    L.w / 2,
    L.h * 0.5,
    Math.max(L.w, L.h) * 0.8
  );
  g.addColorStop(0, 'rgba(20,40,40,0)');
  g.addColorStop(1, 'rgba(20,40,40,0.35)');
  c.fillStyle = g;
  c.fillRect(0, 0, L.w, L.h);
};

// ---------------------------------------------------------------- sprites

/** A soft round dot for particles and glows. */
export const paintDot = (canvas: HTMLCanvasElement, color: string): void => {
  const c = canvas.getContext('2d');
  if (!c) return;
  const r = canvas.width / 2;
  const g = c.createRadialGradient(r, r, 0, r, r, r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, canvas.width, canvas.height);
};

export const paintSpark = (canvas: HTMLCanvasElement): void => {
  const c = canvas.getContext('2d');
  if (!c) return;
  const s = canvas.width;
  c.translate(s / 2, s / 2);
  c.fillStyle = '#FFFFFF';
  c.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const r = i % 2 ? s * 0.14 : s * 0.48;
    const a = (i / 8) * Math.PI * 2;
    c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  c.closePath();
  c.fill();
};

export const paintConfetti = (canvas: HTMLCanvasElement): void => {
  const c = canvas.getContext('2d');
  if (!c) return;
  c.fillStyle = '#FFFFFF';
  rr(c, 0, canvas.height * 0.25, canvas.width, canvas.height * 0.5, 2);
  c.fill();
};

/** The clay drag knob that hangs under the sling. */
export const paintKnob = (canvas: HTMLCanvasElement): void => {
  const c = canvas.getContext('2d');
  if (!c) return;
  const s = canvas.width;
  const g = c.createRadialGradient(
    s * 0.4,
    s * 0.35,
    2,
    s / 2,
    s / 2,
    s * 0.46
  );
  g.addColorStop(0, '#FFB9AC');
  g.addColorStop(0.55, '#E5736A');
  g.addColorStop(1, '#B9483F');
  c.fillStyle = g;
  c.beginPath();
  c.arc(s / 2, s / 2, s * 0.44, 0, Math.PI * 2);
  c.fill();
  const inner = c.createRadialGradient(
    s * 0.46,
    s * 0.42,
    1,
    s / 2,
    s / 2,
    s * 0.22
  );
  inner.addColorStop(0, '#FFFFFF');
  inner.addColorStop(1, '#D9D6CF');
  c.fillStyle = inner;
  c.beginPath();
  c.arc(s / 2, s / 2, s * 0.21, 0, Math.PI * 2);
  c.fill();
};

/**
 * The flying parcel: quilted material art plus the verified stamps it has
 * collected so far, so its journey is visible in flight.
 */
export const paintParcel = (
  canvas: HTMLCanvasElement,
  art: CanvasImageSource | null,
  material: string,
  stamps: StampStyle[]
): void => {
  const c = canvas.getContext('2d');
  if (!c) return;
  const S = canvas.width;
  c.clearRect(0, 0, S, S);
  if (art) {
    c.drawImage(art, 0, 0, S, S);
  } else {
    const fill =
      material === 'heavy'
        ? '#835536'
        : material === 'porcelain'
          ? '#CFE2F5'
          : '#F5C443';
    rr(c, S * 0.14, S * 0.25, S * 0.74, S * 0.62, S * 0.1);
    c.fillStyle = fill;
    c.fill();
  }
  // Left half of the face, around the twine (120-unit art box).
  const u = S / 120;
  const spots: [number, number][] = [
    [22, 70],
    [38, 72],
    [22, 86],
    [38, 88],
    [24, 38],
    [40, 40],
  ];
  stamps.slice(-6).forEach((style, i) => {
    const spot = spots[i];
    if (!spot) return;
    const [x, y] = spot;
    const colors = STAMP_COLORS[style];
    c.save();
    c.translate((x + 6) * u, (y + 7) * u);
    c.rotate(i % 2 ? 0.08 : -0.1);
    c.fillStyle = '#FFF8E6';
    rr(c, -6.5 * u, -7.5 * u, 13 * u, 15 * u, 1 * u);
    c.fill();
    c.fillStyle = colors.paper;
    rr(c, -5 * u, -6 * u, 10 * u, 12 * u, 0.8 * u);
    c.fill();
    c.scale((8 * u) / 24, (8 * u) / 24);
    c.translate(-12, -12);
    c.fillStyle = colors.ink;
    c.fill(new Path2D(MOTIFS[style]), 'evenodd');
    c.restore();
  });
};
