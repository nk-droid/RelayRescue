import type { StampStyle } from '../../shared/api.ts';
import { flightPath } from '../../shared/core/engine.ts';
import type {
  CatchSetup,
  IncomingVector,
  MaterialId,
} from '../../shared/core/types.ts';
import { STAMP_NAMES } from '../art/motifs.ts';
import { h, img } from './dom.ts';

/** Small DOM illustrations built from the shipped SVG art. */

const NS = 'http://www.w3.org/2000/svg';

const svg = (viewBox: string, cls: string, inner: string): SVGSVGElement => {
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('viewBox', viewBox);
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('class', cls);
  // Static, app-authored markup only.
  el.innerHTML = inner;
  return el;
};

export const parcelSrc = (m: MaterialId): string => `/assets/parcel-${m}.svg`;
export const stampSrc = (s: string): string => `/assets/stamps/${s}.svg`;

export const stampImg = (style: string, cls = ''): HTMLImageElement =>
  img(
    stampSrc(style),
    `${STAMP_NAMES[style as StampStyle] ?? 'Postage'} stamp`,
    cls
  );

/** The parcel with its journey so far: today's material and stamps. */
export const heroArt = (
  material: MaterialId,
  stamps: string[]
): HTMLElement => {
  const art = h('div', {
    class: 'hero-art',
    role: 'img',
    label: `${material} parcel`,
  });
  art.append(
    svg(
      '0 0 132 132',
      'arc',
      '<path d="M-6 46 C 26 6, 70 4, 96 30" fill="none" stroke="#E97860" stroke-width="3" stroke-linecap="round" stroke-dasharray="1 8"/>'
    ),
    img(parcelSrc(material), '', 'parcel'),
    svg(
      '0 0 100 22',
      'net',
      '<path d="M4 6 Q 50 26 96 6" fill="none" stroke="#1B6F67" stroke-width="6" stroke-linecap="round"/><path d="M8 8 Q 50 22 92 8" fill="none" stroke="#7FD6C9" stroke-width="1.5" stroke-dasharray="3 3"/><circle cx="4" cy="6" r="4.5" fill="#8A5634"/><circle cx="96" cy="6" r="4.5" fill="#8A5634"/>'
    )
  );
  const spots = [
    { left: '6px', top: '62px', rot: -14 },
    { left: '100px', top: '10px', rot: 12 },
    { left: '98px', top: '66px', rot: -6 },
  ];
  stamps.slice(-3).forEach((s, i) => {
    const spot = spots[i];
    if (!spot) return;
    const el = stampImg(s, 'mini-stamp');
    el.alt = '';
    el.style.left = spot.left;
    el.style.top = spot.top;
    el.style.transform = `rotate(${spot.rot}deg)`;
    art.append(el);
  });
  return art;
};

/** A tiny arc glyph for one cell of the 3×3 launch choice. */
export const arcGlyph = (angle: number, power: number): SVGSVGElement => {
  const height = [6, 12, 18][angle] ?? 12;
  const reach = [24, 32, 40][power] ?? 32;
  return svg(
    '0 0 44 26',
    '',
    `<path d="M3 22 Q ${3 + reach / 2} ${22 - height * 2} ${3 + reach} 22" fill="none" stroke="#E97860" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="0.1 5"/><circle cx="3" cy="22" r="3" fill="#243C42"/><circle cx="${3 + reach}" cy="22" r="2.5" fill="#238F84"/>`
  );
};

/** The care score as a ring, with its number as text. */
export const scoreRing = (score: number): HTMLElement => {
  const c = 2 * Math.PI * 46;
  const ring = h('div', {
    class: 'ring',
    role: 'img',
    label: `Care score ${score} out of 100`,
  });
  ring.append(
    svg(
      '0 0 112 112',
      '',
      `<circle cx="56" cy="56" r="46" fill="none" stroke="rgba(36,60,66,0.1)" stroke-width="12"/><circle cx="56" cy="56" r="46" fill="none" stroke="url(#rg)" stroke-width="12" stroke-linecap="round" stroke-dasharray="${(c * score) / 100} ${c}"/><defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F2BD55"/><stop offset="1" stop-color="#238F84"/></linearGradient></defs>`
    ),
    h('b', {}, String(score), h('small', { text: 'care' }))
  );
  return ring;
};

/**
 * The nine certified arcs drawn from data (Section 9.3): the chosen one in
 * coral with its catch window in teal, the rest faint.
 */
export const arcPreview = (
  launches: readonly { id: string; incoming: IncomingVector }[],
  selected: string | null,
  setupFor: (incoming: IncomingVector) => CatchSetup
): SVGSVGElement => {
  const W = 320;
  const H = 168;
  const pad = 10;
  const s = (H - pad * 2 - 14) / 1;
  const ox = (W - s) / 2;
  const fy = H - pad - 14;
  const X = (x: number): number => ox + x * s;
  const Y = (y: number): number => fy - y * s;
  const parts: string[] = [
    `<rect x="0" y="0" width="${W}" height="${H}" rx="14" fill="#F3DFB2"/>`,
    `<rect x="0" y="${fy}" width="${W}" height="${H - fy}" fill="#9C6338"/>`,
    `<rect x="0" y="${fy - 0.17 * s}" width="${W}" height="${0.17 * s}" fill="#A86E3F" opacity=".35"/>`,
  ];
  let window = '';
  const first = launches[0];
  if (first) {
    const g = setupFor(first.incoming).geometry;
    parts.push(
      `<rect x="${X(g.minX - g.netWidth / 2)}" y="${Y(g.maxY)}" width="${(g.maxX - g.minX + g.netWidth) * s}" height="${(g.maxY - g.minY) * s}" rx="6" fill="#238F84" opacity=".12" stroke="#238F84" stroke-opacity=".5" stroke-dasharray="4 4"/>`
    );
  }
  for (const l of launches) {
    const pts = flightPath(setupFor(l.incoming), 4, 6);
    const d = pts
      .map(
        (p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)} ${Y(p.y).toFixed(1)}`
      )
      .join(' ');
    if (l.id !== selected) {
      parts.push(
        `<path d="${d}" fill="none" stroke="#243C42" stroke-opacity=".22" stroke-width="1.5" stroke-dasharray="2 4"/>`
      );
      continue;
    }
    const setup = setupFor(l.incoming);
    const g = setup.geometry;
    const reach = g.netWidth / 2 - g.radius;
    const fine = flightPath(setup, 4, 2);
    const win = fine.filter(
      (p) =>
        p.vy < 0 &&
        p.y >= g.minY + g.radius &&
        p.y <= g.maxY + g.radius &&
        p.x >= g.minX - reach &&
        p.x <= g.maxX + reach
    );
    const wd = win
      .map(
        (p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)} ${Y(p.y).toFixed(1)}`
      )
      .join(' ');
    window = `<path d="${wd}" fill="none" stroke="#7FD6C9" stroke-width="12" stroke-linecap="round" opacity=".55"/><path d="${wd}" fill="none" stroke="#238F84" stroke-width="4" stroke-linecap="round"/>`;
    parts.push(
      `<path d="${d}" fill="none" stroke="#E97860" stroke-width="3" stroke-linecap="round" stroke-dasharray="0.1 7"/>`
    );
    const start = pts[0];
    if (start) {
      parts.push(
        `<circle cx="${X(start.x)}" cy="${Y(start.y)}" r="7" fill="#E97860" stroke="#FFF4D8" stroke-width="2"/>`
      );
    }
  }
  parts.push(window);
  return svg(`0 0 ${W} ${H}`, 'arc-preview', parts.join(''));
};
