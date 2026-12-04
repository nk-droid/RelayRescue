import { STAMP_COLORS } from '../art/motifs.ts';
import type { StampStyle } from '../../shared/api.ts';
import { h } from './dom.ts';

/**
 * Journey stamps: cute generic portraits chosen from the stamp's hop
 * number, never from who played (RR-PRIV-001). The earned cosmetic design
 * only tints the stamp's inner border.
 */

type Character = {
  name: string;
  skin: string;
  body: string;
  extra: (skin: string) => string;
};

const CHARACTERS: Character[] = [
  {
    name: 'cap',
    skin: '#D8E8FF',
    body: '#BFD6FA',
    extra: () =>
      '<path d="M17 31 a13 12 0 0 1 26 0 z" fill="#F4F7FB"/><path d="M38 30 h10 a3 3 0 0 1 -3 4 h-8 z" fill="#E2E8F0"/><circle cx="30" cy="20" r="2" fill="#C9D3E0"/>',
  },
  {
    name: 'bow',
    skin: '#FFE1DA',
    body: '#FFB8C2',
    extra: () =>
      '<path d="M17 36 a13 14 0 0 1 26 0 v6 h-4 v-6 a9 9 0 0 0 -18 0 v6 h-4 z" fill="#E0566A"/><path d="M30 20 l-8 -5 v10 z M30 20 l8 -5 v10 z" fill="#E8414E"/><circle cx="30" cy="20" r="2.6" fill="#C9303E"/>',
  },
  {
    name: 'headphones',
    skin: '#8FE6DA',
    body: '#5ED2C3',
    extra: () =>
      '<path d="M16 35 a14 14 0 0 1 28 0" fill="none" stroke="#1F9E8F" stroke-width="3"/><rect x="13" y="32" width="6" height="10" rx="3" fill="#1F9E8F"/><rect x="41" y="32" width="6" height="10" rx="3" fill="#1F9E8F"/>',
  },
  {
    name: 'beanie',
    skin: '#FFE3C6',
    body: '#FFF1D9',
    extra: () =>
      '<path d="M17 32 a13 12 0 0 1 26 0 z" fill="#F7C948"/><rect x="16" y="29" width="28" height="5" rx="2.5" fill="#E7AE24"/><circle cx="30" cy="18" r="3.4" fill="#FBE08A"/><path d="M22 24 v6 M27 22 v8 M33 22 v8 M38 24 v6" stroke="#E7AE24" stroke-width="1.2"/>',
  },
  {
    name: 'glasses',
    skin: '#F0C7A0',
    body: '#8BCB7A',
    extra: () =>
      '<path d="M18 33 a12 11 0 0 1 24 0 c-4 -3 -8 -4 -12 -4 s-8 1 -12 4 z" fill="#5A3D2B"/><g fill="none" stroke="#2E3440" stroke-width="1.8"><circle cx="25" cy="37" r="3.6"/><circle cx="35" cy="37" r="3.6"/><path d="M28.6 37 h2.8"/></g>',
  },
  {
    name: 'bun',
    skin: '#F8D6BE',
    body: '#B79CEB',
    extra: () =>
      '<circle cx="30" cy="20" r="5.5" fill="#8B5A3C"/><path d="M18 34 a12 12 0 0 1 24 0 c-5 -4 -19 -4 -24 0 z" fill="#8B5A3C"/>',
  },
  {
    name: 'bucket',
    skin: '#FFE8D6',
    body: '#FFD776',
    extra: () =>
      '<path d="M20 31 l2 -8 h16 l2 8 z" fill="#E5736A"/><path d="M14 31 h32 a2 2 0 0 1 0 4 h-32 a2 2 0 0 1 0 -4 z" fill="#C9554C"/>',
  },
  {
    name: 'curls',
    skin: '#C98A62',
    body: '#F0928A',
    extra: () =>
      '<g fill="#3B2A20"><circle cx="21" cy="29" r="4.5"/><circle cx="27" cy="25" r="4.8"/><circle cx="33" cy="25" r="4.8"/><circle cx="39" cy="29" r="4.5"/><circle cx="18" cy="35" r="3.6"/><circle cx="42" cy="35" r="3.6"/></g>',
  },
];

let uid = 0;

const perforations = (): string => {
  const out: string[] = [];
  for (let x = 4; x <= 56; x += 6.5)
    out.push(
      `<circle cx="${x}" cy="0" r="2.4"/><circle cx="${x}" cy="72" r="2.4"/>`
    );
  for (let y = 4; y <= 68; y += 6.5)
    out.push(
      `<circle cx="0" cy="${y}" r="2.4"/><circle cx="60" cy="${y}" r="2.4"/>`
    );
  return out.join('');
};

const svgOf = (inner: string, defs: string, maskId: string): SVGSVGElement => {
  const ns = 'http://www.w3.org/2000/svg';
  const el = document.createElementNS(ns, 'svg');
  el.setAttribute('viewBox', '0 0 60 72');
  el.setAttribute('aria-hidden', 'true');
  // Static, app-authored markup only.
  el.innerHTML = `<defs><mask id="${maskId}"><rect width="60" height="72" fill="#fff"/><g fill="#000">${perforations()}</g></mask>${defs}</defs>${inner}`;
  return el;
};

/** One portrait stamp for safe hand `number`. */
export const portraitStamp = (
  number: number,
  style: string,
  options: { check?: boolean; mine?: boolean; label?: string } = {}
): HTMLElement => {
  const ch =
    CHARACTERS[(Math.max(1, number) - 1) % CHARACTERS.length] ?? CHARACTERS[0];
  const tint = STAMP_COLORS[style as StampStyle]?.paper ?? '#F2BD55';
  const id = `pm${(uid += 1)}`;
  const inner = `<g mask="url(#${id})"><rect width="60" height="72" rx="2" fill="#FFFDF7"/><rect x="5" y="5" width="50" height="62" rx="3" fill="url(#${id}g)"/><rect x="7" y="7" width="46" height="58" rx="2" fill="none" stroke="${tint}" stroke-width="2"/><ellipse cx="30" cy="70" rx="20" ry="16" fill="${ch?.body ?? '#ccc'}"/><circle cx="30" cy="37" r="12" fill="${ch?.skin ?? '#eee'}"/>${ch?.extra(ch.skin) ?? ''}<circle cx="24" cy="42" r="2" fill="#FF8FA0" opacity=".45"/><circle cx="36" cy="42" r="2" fill="#FF8FA0" opacity=".45"/></g>`;
  const defs = `<linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4C8BEA"/><stop offset="1" stop-color="#2556B5"/></linearGradient>`;
  const stamp = h(
    'span',
    {
      class: `pstamp ${options.mine ? 'mine' : ''}`,
      role: 'img',
      label: options.label ?? `Safe hand ${number}`,
    },
    svgOf(inner, defs, id),
    h('b', { class: 'pnum', text: String(number) })
  );
  if (options.check)
    stamp.append(h('i', { class: 'pcheck', attrs: { 'aria-hidden': 'true' } }));
  return stamp;
};

/** The next, still empty slot: a dashed stamp with a grey silhouette. */
export const emptyStamp = (label = 'Next receiver'): HTMLElement => {
  const id = `pe${(uid += 1)}`;
  return h(
    'span',
    { class: 'pstamp empty', role: 'img', label },
    svgOf(
      '<rect x="3" y="3" width="54" height="66" rx="5" fill="#F1EFEA" stroke="#B9BDC2" stroke-width="2.5" stroke-dasharray="6 4"/><ellipse cx="30" cy="66" rx="18" ry="14" fill="#9EA4AA"/><circle cx="30" cy="36" r="11" fill="#9EA4AA"/>',
      '',
      id
    )
  );
};

/** A row of stamps linked by dashed arrows, ending at the next slot. */
export const stampRow = (
  stamps: {
    number: number;
    styleId: string;
    mine: boolean;
    name: string | null;
  }[],
  options: { next: boolean; max?: number } = { next: true }
): HTMLElement => {
  const row = h('div', { class: 'stamp-row', role: 'list' });
  const shown = stamps.slice(-(options.max ?? 12));
  shown.forEach((s, i) => {
    if (i > 0)
      row.append(
        h('span', { class: 'plink', attrs: { 'aria-hidden': 'true' } })
      );
    const item = h(
      'span',
      { class: 'pitem', role: 'listitem' },
      portraitStamp(s.number, s.styleId, {
        check: true,
        mine: s.mine,
        label: `Safe hand ${s.number}${s.mine ? ', you' : ''}${s.name ? `, ${s.name}` : ''}, verified`,
      })
    );
    if (s.mine) item.append(h('span', { class: 'pyou', text: 'You' }));
    row.append(item);
  });
  if (options.next) {
    if (shown.length)
      row.append(
        h('span', { class: 'plink arrow', attrs: { 'aria-hidden': 'true' } })
      );
    row.append(h('span', { class: 'pitem', role: 'listitem' }, emptyStamp()));
  }
  return row;
};

/**
 * All twelve slots on the road to delivery: caught stamps, the next empty
 * slot, the remaining blanks, and the destination star at slot twelve.
 */
export const stampGrid = (
  stamps: {
    number: number;
    styleId: string;
    mine: boolean;
    name: string | null;
  }[],
  options: { total: number; open: boolean; delivered: boolean }
): HTMLElement => {
  const grid = h('div', { class: 'stamp-grid', role: 'list' });
  const byNumber = new Map(stamps.map((s) => [s.number, s]));
  for (let n = 1; n <= options.total; n += 1) {
    const s = byNumber.get(n);
    const cell = h('span', { class: 'gcell', role: 'listitem' });
    if (s) {
      cell.append(
        portraitStamp(s.number, s.styleId, {
          check: true,
          mine: s.mine,
          label: `Safe hand ${s.number}${s.mine ? ', you' : ''}${s.name ? `, ${s.name}` : ''}, verified`,
        })
      );
      if (s.mine) cell.append(h('span', { class: 'pyou', text: 'You' }));
      if (n === options.total && options.delivered)
        cell.classList.add('goal-done');
    } else if (n === options.total) {
      cell.classList.add('goal');
      cell.append(
        h(
          'span',
          {
            class: 'pstamp goal',
            role: 'img',
            label: `Safe hand ${n} delivers the parcel`,
          },
          h('b', { text: String(n) })
        )
      );
    } else {
      const next = options.open && n === stamps.length + 1;
      cell.append(
        emptyStamp(next ? 'Next receiver' : `Safe hand ${n}, not yet`)
      );
      if (next) cell.classList.add('next');
      else cell.classList.add('later');
    }
    grid.append(cell);
  }
  return grid;
};
