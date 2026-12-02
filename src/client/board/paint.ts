import type { StampStyle } from '../../shared/api.ts';
import type { ThemeId } from '../../shared/manifest.ts';
import { MOTIFS, STAMP_COLORS } from '../art/motifs.ts';
import type { Layout } from './layout.ts';

/**
 * Canvas painters for the miniature postal workshop. Everything here is
 * decoration with baked shading; collision geometry lives in the engine.
 */

type Ctx = CanvasRenderingContext2D;

type Palette = {
  wallTop: string;
  wallBottom: string;
  stripe: string;
  motif: string;
  wain: string;
  wainDark: string;
  floor: string;
  floorDark: string;
  rug: string;
  rugBorder: string;
  sky: 'day' | 'dusk' | 'night';
  tiles?: boolean;
  bricks?: boolean;
  bunting?: boolean;
  curtains?: boolean;
};

export const PALETTES: Record<ThemeId, Palette> = {
  workshop: {
    wallTop: '#F3DFB2',
    wallBottom: '#E9C98C',
    stripe: 'rgba(35,143,132,0.10)',
    motif: 'rgba(201,138,42,0.35)',
    wain: '#A86E3F',
    wainDark: '#7D4C27',
    floor: '#9C6338',
    floorDark: '#6E4222',
    rug: '#238F84',
    rugBorder: '#F2BD55',
    sky: 'day',
  },
  porcelain: {
    wallTop: '#EEF3F1',
    wallBottom: '#D7E3E2',
    stripe: 'rgba(58,110,168,0.10)',
    motif: 'rgba(58,110,168,0.30)',
    wain: '#F7F4EC',
    wainDark: '#B9C6CC',
    floor: '#A9744A',
    floorDark: '#7A4E2C',
    rug: '#3A6EA8',
    rugBorder: '#FFF4D8',
    sky: 'day',
    tiles: true,
  },
  foundry: {
    wallTop: '#E7B48A',
    wallBottom: '#C98A5E',
    stripe: 'rgba(80,40,20,0.12)',
    motif: 'rgba(80,40,20,0.25)',
    wain: '#5B656C',
    wainDark: '#3B454C',
    floor: '#7E5233',
    floorDark: '#563520',
    rug: '#C9553F',
    rugBorder: '#F2BD55',
    sky: 'dusk',
    bricks: true,
  },
  breezy: {
    wallTop: '#E4EEDC',
    wallBottom: '#C9DDBF',
    stripe: 'rgba(35,143,132,0.10)',
    motif: 'rgba(94,158,90,0.35)',
    wain: '#B5835A',
    wainDark: '#86593A',
    floor: '#A06B40',
    floorDark: '#714625',
    rug: '#5E9E5A',
    rugBorder: '#FFF4D8',
    sky: 'day',
    curtains: true,
  },
  lamplight: {
    wallTop: '#30525A',
    wallBottom: '#243C42',
    stripe: 'rgba(242,189,85,0.06)',
    motif: 'rgba(242,189,85,0.22)',
    wain: '#6E4A2E',
    wainDark: '#4B301C',
    floor: '#6B4428',
    floorDark: '#452A17',
    rug: '#7D2F3A',
    rugBorder: '#F2BD55',
    sky: 'night',
  },
  express: {
    wallTop: '#DDF0EA',
    wallBottom: '#BFE0D6',
    stripe: 'rgba(233,120,96,0.12)',
    motif: 'rgba(36,60,66,0.25)',
    wain: '#243C42',
    wainDark: '#16282C',
    floor: '#9C6338',
    floorDark: '#6E4222',
    rug: '#E97860',
    rugBorder: '#243C42',
    sky: 'day',
  },
  festive: {
    wallTop: '#F8E6C4',
    wallBottom: '#F0CFA0',
    stripe: 'rgba(233,120,96,0.12)',
    motif: 'rgba(242,189,85,0.5)',
    wain: '#A86E3F',
    wainDark: '#7D4C27',
    floor: '#9C6338',
    floorDark: '#6E4222',
    rug: '#E97860',
    rugBorder: '#F2BD55',
    sky: 'dusk',
    bunting: true,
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
  c.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
};

const shade = (
  c: Ctx,
  color: string,
  alpha: number,
  draw: () => void
): void => {
  c.save();
  c.globalAlpha = alpha;
  c.fillStyle = color;
  draw();
  c.restore();
};

// --------------------------------------------------------------- backdrop

const paintWall = (c: Ctx, L: Layout, p: Palette): void => {
  const g = c.createLinearGradient(0, 0, 0, L.floorY);
  g.addColorStop(0, p.wallTop);
  g.addColorStop(1, p.wallBottom);
  c.fillStyle = g;
  c.fillRect(0, 0, L.w, L.floorY + 2);
  const k = L.s / 400;
  if (p.bricks) {
    const bh = 14 * k;
    const bw = 34 * k;
    c.strokeStyle = 'rgba(90,45,20,0.16)';
    c.lineWidth = Math.max(1, 1.4 * k);
    for (let row = 0, y = L.floorY; y > 0; row += 1, y -= bh) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(L.w, y);
      c.stroke();
      const shift = row % 2 ? bw / 2 : 0;
      for (let x = -bw + shift; x < L.w; x += bw) {
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x, y - bh);
        c.stroke();
      }
    }
  } else {
    const stripe = 26 * k;
    c.fillStyle = p.stripe;
    for (let x = (L.ox % (stripe * 2)) - stripe * 2; x < L.w; x += stripe * 2) {
      c.fillRect(x, 0, stripe, L.floorY);
    }
    c.fillStyle = p.motif;
    for (
      let x = (L.ox % (stripe * 2)) - stripe * 1.5;
      x < L.w;
      x += stripe * 2
    ) {
      for (let y = 18 * k; y < L.floorY; y += 34 * k) {
        c.save();
        c.translate(x + stripe * 1.0, y);
        c.rotate(Math.PI / 4);
        c.fillRect(-2.2 * k, -2.2 * k, 4.4 * k, 4.4 * k);
        c.restore();
      }
    }
  }
  // Ceiling shade and soft corners give the room depth.
  const top = c.createLinearGradient(0, 0, 0, L.h * 0.3);
  top.addColorStop(0, 'rgba(36,60,66,0.28)');
  top.addColorStop(1, 'rgba(36,60,66,0)');
  c.fillStyle = top;
  c.fillRect(0, 0, L.w, L.h * 0.3);
};

const paintWindow = (
  c: Ctx,
  L: Layout,
  p: Palette,
  seed: () => number
): void => {
  const k = L.s / 400;
  const x0 = L.x(0.37);
  const x1 = L.x(0.63);
  const yTop = L.y(0.93);
  const yBot = L.y(0.6);
  const w = x1 - x0;
  const arch = w / 2;
  const frame = 9 * k;
  const path = (inset: number): void => {
    c.beginPath();
    c.moveTo(x0 + inset, yBot - inset);
    c.lineTo(x0 + inset, yTop + arch);
    c.arc(x0 + w / 2, yTop + arch, arch - inset, Math.PI, 0);
    c.lineTo(x1 - inset, yBot - inset);
    c.closePath();
  };
  // Frame with a shadow.
  c.save();
  c.shadowColor = 'rgba(36,60,66,0.35)';
  c.shadowBlur = 14 * k;
  c.shadowOffsetY = 5 * k;
  path(-frame);
  c.fillStyle = '#8A5634';
  c.fill();
  c.restore();
  path(-frame * 0.45);
  c.fillStyle = '#B57A45';
  c.fill();
  // Sky.
  const sky = c.createLinearGradient(0, yTop, 0, yBot);
  if (p.sky === 'day') {
    sky.addColorStop(0, '#7EC4D8');
    sky.addColorStop(1, '#DDF1EE');
  } else if (p.sky === 'dusk') {
    sky.addColorStop(0, '#E98A6B');
    sky.addColorStop(0.6, '#F7C27A');
    sky.addColorStop(1, '#FCE3B0');
  } else {
    sky.addColorStop(0, '#13233A');
    sky.addColorStop(1, '#2C4768');
  }
  path(0);
  c.fillStyle = sky;
  c.fill();
  c.save();
  path(0);
  c.clip();
  if (p.sky === 'night') {
    c.fillStyle = '#FFF4D8';
    for (let i = 0; i < 26; i += 1) {
      const r = (0.6 + seed() * 1.4) * k;
      c.globalAlpha = 0.5 + seed() * 0.5;
      c.beginPath();
      c.arc(
        x0 + seed() * w,
        yTop + seed() * (yBot - yTop) * 0.8,
        r,
        0,
        Math.PI * 2
      );
      c.fill();
    }
    c.globalAlpha = 1;
    c.fillStyle = '#FBE7B0';
    c.beginPath();
    c.arc(x0 + w * 0.7, yTop + arch * 0.8, 12 * k, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#13233A';
    c.beginPath();
    c.arc(
      x0 + w * 0.7 + 5 * k,
      yTop + arch * 0.8 - 3 * k,
      10 * k,
      0,
      Math.PI * 2
    );
    c.fill();
  } else {
    // Rooftops and soft clouds.
    c.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 3; i += 1) {
      const cx = x0 + (0.2 + i * 0.32) * w;
      const cy = yTop + arch * (0.7 + seed() * 0.6);
      for (let j = 0; j < 4; j += 1) {
        c.beginPath();
        c.arc(
          cx + (j - 1.5) * 8 * k,
          cy - (j % 2) * 4 * k,
          (7 + seed() * 4) * k,
          0,
          Math.PI * 2
        );
        c.fill();
      }
    }
    c.fillStyle =
      p.sky === 'dusk' ? 'rgba(120,60,50,0.55)' : 'rgba(60,102,112,0.45)';
    let rx = x0;
    while (rx < x1) {
      const bw = (18 + seed() * 22) * k;
      const bh = (18 + seed() * 34) * k;
      c.fillRect(rx, yBot - bh, bw - 2 * k, bh);
      c.beginPath();
      c.moveTo(rx - 2 * k, yBot - bh);
      c.lineTo(rx + bw / 2, yBot - bh - 10 * k);
      c.lineTo(rx + bw, yBot - bh);
      c.fill();
      rx += bw;
    }
  }
  c.restore();
  // Mullions and glass highlight.
  c.strokeStyle = '#8A5634';
  c.lineWidth = 4 * k;
  c.beginPath();
  c.moveTo(x0 + w / 2, yTop);
  c.lineTo(x0 + w / 2, yBot);
  c.moveTo(x0, yTop + arch + (yBot - yTop - arch) * 0.45);
  c.lineTo(x1, yTop + arch + (yBot - yTop - arch) * 0.45);
  c.stroke();
  c.save();
  path(0);
  c.clip();
  c.strokeStyle = 'rgba(255,255,255,0.35)';
  c.lineWidth = 6 * k;
  c.beginPath();
  c.moveTo(x0 + w * 0.15, yBot);
  c.lineTo(x0 + w * 0.45, yTop);
  c.stroke();
  c.restore();
  // Sill.
  rr(c, x0 - frame * 1.6, yBot, w + frame * 3.2, 7 * k, 3 * k);
  c.fillStyle = '#7D4C27';
  c.fill();
  // A little plant on the sill.
  const px = x0 + w * 0.2;
  rr(c, px - 6 * k, yBot - 10 * k, 12 * k, 10 * k, 2 * k);
  c.fillStyle = '#E97860';
  c.fill();
  c.fillStyle = '#5E9E5A';
  for (let i = -2; i <= 2; i += 1) {
    c.beginPath();
    c.ellipse(
      px + i * 3 * k,
      yBot - 14 * k,
      2.4 * k,
      6 * k,
      i * 0.35,
      0,
      Math.PI * 2
    );
    c.fill();
  }
  if (p.curtains) {
    for (const side of [-1, 1]) {
      const cx = side < 0 ? x0 - frame : x1 + frame;
      const g = c.createLinearGradient(cx - 12 * k, 0, cx + 12 * k, 0);
      g.addColorStop(0, '#D9634B');
      g.addColorStop(0.5, '#F09A80');
      g.addColorStop(1, '#C9553F');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(cx - 10 * k, yTop - 10 * k);
      c.quadraticCurveTo(
        cx + side * 10 * k,
        (yTop + yBot) / 2,
        cx - 4 * k * side,
        yBot + 14 * k
      );
      c.lineTo(cx + 12 * k * side, yBot + 14 * k);
      c.quadraticCurveTo(
        cx + side * 22 * k,
        (yTop + yBot) / 2,
        cx + 12 * k,
        yTop - 10 * k
      );
      c.closePath();
      c.fill();
    }
  }
  // Daylight falling across the room.
  if (p.sky !== 'night') {
    const beam = c.createLinearGradient(0, yTop, 0, L.floorY);
    beam.addColorStop(0, 'rgba(255,248,220,0.22)');
    beam.addColorStop(1, 'rgba(255,248,220,0)');
    c.fillStyle = beam;
    c.beginPath();
    c.moveTo(x0, yBot);
    c.lineTo(x1, yBot);
    c.lineTo(x1 + w * 0.5, L.floorY);
    c.lineTo(x0 + w * 0.2, L.floorY);
    c.closePath();
    c.fill();
  }
};

const paintShelf = (
  c: Ctx,
  L: Layout,
  side: 'left' | 'right',
  seed: () => number
): void => {
  const k = L.s / 400;
  // Pigeonholes on the wall opposite the launcher.
  const left = side === 'left' ? L.x(0.79) : L.x(0.03);
  const right = side === 'left' ? L.x(0.97) : L.x(0.21);
  const top = L.y(0.98);
  const bottom = L.y(0.5);
  c.save();
  c.shadowColor = 'rgba(36,60,66,0.35)';
  c.shadowBlur = 12 * k;
  c.shadowOffsetY = 6 * k;
  rr(c, left, top, right - left, bottom - top, 6 * k);
  c.fillStyle = '#8A5634';
  c.fill();
  c.restore();
  const cols = 2;
  const rows = 5;
  const pad = 5 * k;
  const cw = (right - left - pad * (cols + 1)) / cols;
  const ch = (bottom - top - pad * (rows + 1)) / rows;
  const colors = [
    '#F2BD55',
    '#E97860',
    '#FFF4D8',
    '#238F84',
    '#F7E2B5',
    '#C9553F',
  ];
  for (let r = 0; r < rows; r += 1) {
    for (let col = 0; col < cols; col += 1) {
      const x = left + pad + col * (cw + pad);
      const y = top + pad + r * (ch + pad);
      rr(c, x, y, cw, ch, 3 * k);
      const g = c.createLinearGradient(0, y, 0, y + ch);
      g.addColorStop(0, '#3B2414');
      g.addColorStop(1, '#5E3A20');
      c.fillStyle = g;
      c.fill();
      const fill = seed();
      if (fill < 0.75) {
        const color = colors[Math.floor(seed() * colors.length)] ?? '#FFF4D8';
        const lw = cw * (0.5 + seed() * 0.35);
        const lh = ch * (0.35 + seed() * 0.4);
        const lx = x + (cw - lw) / 2;
        const ly = y + ch - lh - 2 * k;
        rr(c, lx, ly, lw, lh, 2 * k);
        c.fillStyle = color;
        c.fill();
        c.strokeStyle = 'rgba(0,0,0,0.2)';
        c.lineWidth = 1 * k;
        if (fill < 0.4) {
          c.beginPath();
          c.moveTo(lx, ly);
          c.lineTo(lx + lw / 2, ly + lh * 0.55);
          c.lineTo(lx + lw, ly);
          c.stroke();
        } else {
          c.beginPath();
          c.moveTo(lx + lw / 2, ly);
          c.lineTo(lx + lw / 2, ly + lh);
          c.stroke();
        }
      }
    }
  }
  // Brass label plates.
  c.fillStyle = '#F2BD55';
  for (let r = 0; r < rows; r += 1) {
    const y = top + pad + r * (ch + pad) + ch + 1 * k;
    rr(c, left + (right - left) / 2 - 6 * k, y - 1 * k, 12 * k, 3 * k, 1 * k);
    c.fill();
  }
};

const paintRouteMap = (c: Ctx, L: Layout, side: 'left' | 'right'): void => {
  const k = L.s / 400;
  const x = side === 'left' ? L.x(0.025) : L.x(0.815);
  const w = L.len(0.16);
  const y = L.y(0.5);
  const hgt = L.len(0.19);
  c.save();
  c.translate(x + w / 2, y + hgt / 2);
  c.rotate(side === 'left' ? -0.04 : 0.04);
  c.translate(-w / 2, -hgt / 2);
  c.shadowColor = 'rgba(36,60,66,0.3)';
  c.shadowBlur = 8 * k;
  c.shadowOffsetY = 4 * k;
  rr(c, 0, 0, w, hgt, 3 * k);
  c.fillStyle = '#FFF4D8';
  c.fill();
  c.shadowColor = 'transparent';
  c.strokeStyle = '#C99A52';
  c.lineWidth = 3 * k;
  c.stroke();
  // Twelve stops on a winding dotted route.
  c.strokeStyle = '#E97860';
  c.lineWidth = 1.6 * k;
  c.setLineDash([3 * k, 3 * k]);
  c.beginPath();
  const pts: [number, number][] = [];
  for (let i = 0; i < 12; i += 1) {
    const t = i / 11;
    pts.push([
      w * (0.15 + 0.7 * t),
      hgt * (0.3 + 0.4 * Math.sin(t * Math.PI * 2.2)),
    ]);
  }
  pts.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py)));
  c.stroke();
  c.setLineDash([]);
  pts.forEach(([px, py], i) => {
    c.beginPath();
    c.arc(px, py, (i === 11 ? 3.4 : 2) * k, 0, Math.PI * 2);
    c.fillStyle = i === 11 ? '#F2BD55' : '#238F84';
    c.fill();
  });
  c.fillStyle = '#E97860';
  c.beginPath();
  c.arc(w * 0.5, -1 * k, 3 * k, 0, Math.PI * 2);
  c.fill();
  c.restore();
};

const paintLamps = (c: Ctx, L: Layout): void => {
  const k = L.s / 400;
  for (const wx of [0.22, 0.78]) {
    const x = L.x(wx);
    const y = Math.max(L.y(1.02), 34 * k);
    c.strokeStyle = '#2A1A10';
    c.lineWidth = 2 * k;
    c.beginPath();
    c.moveTo(x, 0);
    c.lineTo(x, y);
    c.stroke();
    const g = c.createLinearGradient(x - 16 * k, 0, x + 16 * k, 0);
    g.addColorStop(0, '#C9553F');
    g.addColorStop(0.5, '#F29A82');
    g.addColorStop(1, '#B9503C');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(x - 6 * k, y);
    c.lineTo(x + 6 * k, y);
    c.lineTo(x + 17 * k, y + 13 * k);
    c.lineTo(x - 17 * k, y + 13 * k);
    c.closePath();
    c.fill();
    c.fillStyle = '#FFF0B8';
    c.beginPath();
    c.ellipse(x, y + 13 * k, 9 * k, 3.5 * k, 0, 0, Math.PI * 2);
    c.fill();
  }
};

const paintBunting = (c: Ctx, L: Layout, seed: () => number): void => {
  const k = L.s / 400;
  const colors = ['#E97860', '#F2BD55', '#238F84', '#FFF4D8', '#7D6BB8'];
  for (const [a, b, sag] of [
    [-0.05, 0.52, 0.06],
    [0.48, 1.05, 0.07],
  ] as const) {
    const x0 = L.x(a);
    const x1 = L.x(b);
    const y0 = L.y(1.0);
    c.strokeStyle = '#7D4C27';
    c.lineWidth = 1.5 * k;
    c.beginPath();
    c.moveTo(x0, y0);
    c.quadraticCurveTo((x0 + x1) / 2, y0 + L.len(sag) * 2, x1, y0);
    c.stroke();
    const n = 9;
    for (let i = 1; i < n; i += 1) {
      const t = i / n;
      const px = x0 + (x1 - x0) * t;
      const py = y0 + L.len(sag) * 2 * 2 * t * (1 - t);
      c.fillStyle = colors[Math.floor(seed() * colors.length)] ?? '#E97860';
      c.beginPath();
      c.moveTo(px - 7 * k, py);
      c.lineTo(px + 7 * k, py);
      c.lineTo(px, py + 15 * k);
      c.closePath();
      c.fill();
    }
  }
  for (let i = 0; i < 40; i += 1) {
    c.fillStyle = colors[Math.floor(seed() * colors.length)] ?? '#F2BD55';
    c.globalAlpha = 0.35;
    c.save();
    c.translate(seed() * L.w, seed() * L.floorY);
    c.rotate(seed() * 3);
    c.fillRect(-2 * k, -1 * k, 4 * k, 2 * k);
    c.restore();
  }
  c.globalAlpha = 1;
};

const paintWainscot = (c: Ctx, L: Layout, p: Palette): void => {
  const k = L.s / 400;
  const top = L.y(0.17);
  const g = c.createLinearGradient(0, top, 0, L.floorY);
  g.addColorStop(0, p.wain);
  g.addColorStop(1, p.wainDark);
  c.fillStyle = g;
  c.fillRect(0, top, L.w, L.floorY - top);
  if (p.tiles) {
    const t = L.len(0.055);
    for (let y = top; y < L.floorY; y += t) {
      for (let x = (L.ox % t) - t; x < L.w; x += t) {
        rr(c, x + 1 * k, y + 1 * k, t - 2 * k, t - 2 * k, 2 * k);
        c.fillStyle = '#FBF8F1';
        c.fill();
        c.strokeStyle = 'rgba(58,110,168,0.55)';
        c.lineWidth = 1.2 * k;
        c.beginPath();
        c.arc(x + t / 2, y + t / 2, t * 0.22, 0, Math.PI * 2);
        c.moveTo(x + t * 0.15, y + t / 2);
        c.lineTo(x + t * 0.85, y + t / 2);
        c.stroke();
      }
    }
  } else {
    const panel = L.len(0.14);
    for (let x = (L.ox % panel) - panel; x < L.w; x += panel) {
      rr(
        c,
        x + 5 * k,
        top + 9 * k,
        panel - 10 * k,
        L.floorY - top - 16 * k,
        3 * k
      );
      c.strokeStyle = 'rgba(0,0,0,0.22)';
      c.lineWidth = 2 * k;
      c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.14)';
      c.lineWidth = 1 * k;
      c.beginPath();
      c.moveTo(x + 6 * k, top + 10 * k);
      c.lineTo(x + panel - 6 * k, top + 10 * k);
      c.stroke();
    }
  }
  // Top rail with a highlight and a cast shadow on the wall.
  shade(c, '#000', 0.18, () => c.fillRect(0, top - 5 * k, L.w, 5 * k));
  c.fillStyle = '#6B4021';
  c.fillRect(0, top - 2 * k, L.w, 7 * k);
  c.fillStyle = 'rgba(255,255,255,0.18)';
  c.fillRect(0, top - 2 * k, L.w, 2 * k);
};

const paintFloor = (c: Ctx, L: Layout, p: Palette): void => {
  const k = L.s / 400;
  const g = c.createLinearGradient(0, L.floorY, 0, L.h);
  g.addColorStop(0, p.floor);
  g.addColorStop(1, p.floorDark);
  c.fillStyle = g;
  c.fillRect(0, L.floorY, L.w, L.h - L.floorY);
  const plank = Math.max(8 * k, (L.h - L.floorY) / 3);
  c.strokeStyle = 'rgba(40,20,8,0.35)';
  c.lineWidth = 1.2 * k;
  for (let y = L.floorY + plank, row = 0; y < L.h; y += plank, row += 1) {
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(L.w, y);
    c.stroke();
  }
  for (let row = 0; row * plank < L.h - L.floorY; row += 1) {
    const y = L.floorY + row * plank;
    for (let x = (row * 57 * k) % (120 * k); x < L.w; x += 120 * k) {
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x, y + plank);
      c.stroke();
    }
  }
  // Skirting shadow where floor meets wall.
  shade(c, '#000', 0.28, () => c.fillRect(0, L.floorY, L.w, 3 * k));
  // A woven rug under the catching area.
  const rx0 = L.x(0.14);
  const rx1 = L.x(0.86);
  const ry = L.floorY + 2 * k;
  const rh = Math.min(L.h - ry - 2 * k, 18 * k);
  if (rh > 4 * k) {
    rr(c, rx0, ry, rx1 - rx0, rh, 4 * k);
    c.fillStyle = p.rug;
    c.fill();
    c.strokeStyle = p.rugBorder;
    c.lineWidth = 2 * k;
    c.setLineDash([5 * k, 3 * k]);
    rr(c, rx0 + 3 * k, ry + 3 * k, rx1 - rx0 - 6 * k, rh - 6 * k, 3 * k);
    c.stroke();
    c.setLineDash([]);
  }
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
  const p = PALETTES[theme];
  const seed = rng(theme.length * 977 + (side === 'left' ? 1 : 2));
  c.clearRect(0, 0, L.w, L.h);
  paintWall(c, L, p);
  paintWindow(c, L, p, seed);
  paintShelf(c, L, side, seed);
  paintRouteMap(c, L, side);
  paintWainscot(c, L, p);
  paintLamps(c, L);
  if (p.bunting) paintBunting(c, L, seed);
  paintFloor(c, L, p);
  // Wooden pillars frame the room on wide screens.
  const k = L.s / 400;
  for (const x of [L.ox - 10 * k, L.ox + L.s - 4 * k]) {
    if (x < -4 * k || x > L.w - 10 * k) continue;
    const g = c.createLinearGradient(x, 0, x + 14 * k, 0);
    g.addColorStop(0, '#6B4021');
    g.addColorStop(0.5, '#A86E3F');
    g.addColorStop(1, '#5A351B');
    c.fillStyle = g;
    c.fillRect(x, 0, 14 * k, L.floorY);
  }
};

/** Warm pools of lamplight, drawn with additive blending. */
export const paintGlow = (
  canvas: HTMLCanvasElement,
  L: Layout,
  theme: ThemeId
): void => {
  const c = canvas.getContext('2d');
  if (!c) return;
  c.clearRect(0, 0, L.w, L.h);
  const strength = theme === 'lamplight' ? 0.5 : 0.28;
  for (const wx of [0.22, 0.78]) {
    const x = L.x(wx);
    const y = Math.max(L.y(1.02), (34 * L.s) / 400) + (16 * L.s) / 400;
    const g = c.createRadialGradient(x, y, 0, x, y + L.len(0.15), L.len(0.42));
    g.addColorStop(0, `rgba(255,214,140,${strength})`);
    g.addColorStop(1, 'rgba(255,214,140,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, L.w, L.h);
  }
};

export const paintVignette = (canvas: HTMLCanvasElement, L: Layout): void => {
  const c = canvas.getContext('2d');
  if (!c) return;
  c.clearRect(0, 0, L.w, L.h);
  const g = c.createRadialGradient(
    L.w / 2,
    L.h * 0.48,
    Math.min(L.w, L.h) * 0.35,
    L.w / 2,
    L.h * 0.5,
    Math.max(L.w, L.h) * 0.8
  );
  g.addColorStop(0, 'rgba(20,32,36,0)');
  g.addColorStop(1, 'rgba(20,32,36,0.5)');
  c.fillStyle = g;
  c.fillRect(0, 0, L.w, L.h);
};

// ----------------------------------------------------------------- sprites

/** The coral pneumatic launcher, pointing right; rotated at runtime. */
export const paintLauncher = (canvas: HTMLCanvasElement): void => {
  const c = canvas.getContext('2d');
  if (!c) return;
  const W = canvas.width;
  const H = canvas.height;
  const k = W / 120;
  c.clearRect(0, 0, W, H);
  const cy = H / 2;
  // Barrel.
  const g = c.createLinearGradient(0, cy - 18 * k, 0, cy + 18 * k);
  g.addColorStop(0, '#F6A58F');
  g.addColorStop(0.45, '#E97860');
  g.addColorStop(1, '#B9503C');
  c.fillStyle = g;
  rr(c, 18 * k, cy - 15 * k, 86 * k, 30 * k, 8 * k);
  c.fill();
  // Brass rings.
  const brass = c.createLinearGradient(0, cy - 19 * k, 0, cy + 19 * k);
  brass.addColorStop(0, '#FBE09A');
  brass.addColorStop(0.5, '#F2BD55');
  brass.addColorStop(1, '#B9822F');
  c.fillStyle = brass;
  for (const x of [34, 66]) {
    rr(c, x * k, cy - 17 * k, 6 * k, 34 * k, 2 * k);
    c.fill();
  }
  // Muzzle.
  rr(c, 98 * k, cy - 19 * k, 14 * k, 38 * k, 5 * k);
  c.fill();
  c.fillStyle = '#3B2414';
  c.beginPath();
  c.ellipse(110 * k, cy, 4 * k, 13 * k, 0, 0, Math.PI * 2);
  c.fill();
  // Breech cap.
  c.fillStyle = '#8A5634';
  c.beginPath();
  c.arc(18 * k, cy, 16 * k, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#C98A55';
  c.beginPath();
  c.arc(18 * k, cy, 9 * k, 0, Math.PI * 2);
  c.fill();
  // Highlight.
  c.fillStyle = 'rgba(255,255,255,0.35)';
  rr(c, 22 * k, cy - 11 * k, 74 * k, 4 * k, 2 * k);
  c.fill();
};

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
  c.fillStyle = '#FFF4D8';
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

/**
 * The flying parcel: the material art plus the verified stamps it has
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
        ? '#A8703F'
        : material === 'porcelain'
          ? '#F5EBD6'
          : '#F0B858';
    rr(c, S * 0.18, S * 0.22, S * 0.66, S * 0.64, S * 0.06);
    c.fillStyle = fill;
    c.fill();
  }
  // Front face in the 120-unit art box: (44,47) (102,36) (102,92) (44,104).
  const u = S / 120;
  const shown = stamps.slice(-6);
  shown.forEach((style, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = (49 + col * 16) * u;
    const y = (52 + row * 19 - col * 3) * u;
    const colors = STAMP_COLORS[style];
    c.save();
    c.translate(x + 6 * u, y + 7.5 * u);
    c.rotate(-0.19 + (i % 2 ? 0.06 : -0.04));
    c.fillStyle = '#FFF8E6';
    rr(c, -6.5 * u, -8 * u, 13 * u, 16 * u, 1 * u);
    c.fill();
    c.fillStyle = colors.paper;
    rr(c, -5 * u, -6.5 * u, 10 * u, 13 * u, 0.8 * u);
    c.fill();
    c.scale((8 * u) / 24, (8 * u) / 24);
    c.translate(-12, -12);
    c.fillStyle = colors.ink;
    c.fill(new Path2D(MOTIFS[style]), 'evenodd');
    c.restore();
  });
};
