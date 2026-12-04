import type { Material, MaterialId } from '../../shared/core/types.ts';
import { formatCountdown } from '../../shared/dates.ts';
import { h, icon } from './dom.ts';
import type { IconName } from './icons.ts';

/**
 * Small game artifacts that stand in for sentences: parcel badges, try
 * pips, a lease ring, stamp counters, ribbons and icon tiles. Every one
 * pairs its picture with a word or number and a full screen-reader label.
 */

const NS = 'http://www.w3.org/2000/svg';

/** Static, app-authored markup only. */
const art = (viewBox: string, cls: string, inner: string): SVGSVGElement => {
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('viewBox', viewBox);
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('class', cls);
  el.innerHTML = inner;
  return el;
};

export const MATERIAL_NAME: Record<MaterialId, string> = {
  padded: 'Padded',
  porcelain: 'Porcelain',
  heavy: 'Heavy',
};

export const MATERIAL_ICON: Record<MaterialId, IconName> = {
  padded: 'cushion',
  porcelain: 'fragile',
  heavy: 'weight',
};

/** 1 sturdy to 3 very fragile, read from the parcel's shock limit. */
export const fragility = (m: Material): 1 | 2 | 3 =>
  m.safeShock < 3.2 ? 3 : m.safeShock < 3.6 ? 2 : 1;

const FRAGILITY_WORD = ['', 'sturdy', 'delicate', 'very fragile'] as const;

/** Three bars, filled up to the level and hollow after it. */
export const fragilityMeter = (level: 1 | 2 | 3): HTMLElement =>
  h(
    'span',
    { class: 'fmeter', attrs: { 'aria-hidden': 'true' } },
    icon('fragile', 'fm-ic'),
    ...[1, 2, 3].map((i) =>
      h('i', { class: `fbar b${i} ${i <= level ? 'on' : ''}`.trim() })
    )
  );

/** The day's parcel: material glyph, name and fragility meter. */
export const parcelBadge = (m: Material, cls = ''): HTMLElement => {
  const level = fragility(m);
  return h(
    'span',
    {
      class: `pbadge m-${m.id} ${cls}`.trim(),
      role: 'img',
      label: `${MATERIAL_NAME[m.id]} parcel, ${FRAGILITY_WORD[level]}: fragility ${level} of 3`,
      title: `Fragility ${level} of 3`,
    },
    h('span', { class: 'pb-ic' }, icon(MATERIAL_ICON[m.id])),
    h('b', { text: MATERIAL_NAME[m.id] }),
    fragilityMeter(level)
  );
};

/** Try pips: gold for each try left, hollow rings for used ones. */
export const tryPips = (
  left: number,
  total = 3,
  word: string | boolean = true
): HTMLElement =>
  h(
    'span',
    {
      class: 'trypips',
      role: 'img',
      label: `${left} of ${total} tries left`,
    },
    h(
      'span',
      { class: 'pips' },
      ...Array.from({ length: total }, (_, i) =>
        h('span', { class: `pip ${i < total - left ? 'used' : ''}`.trim() })
      )
    ),
    word === false
      ? null
      : h('b', {
          text:
            typeof word === 'string'
              ? word
              : `${left} ${left === 1 ? 'try' : 'tries'}`,
        })
  );

/**
 * The road to delivery: one small stamp per safe hand, filled for the
 * ones already caught, the last slot a gold star when `goal` is set.
 */
export const stampTrack = (
  done: number,
  total: number,
  goal = false
): HTMLElement =>
  h(
    'div',
    {
      class: 'stamptrack',
      role: 'img',
      label: `${done} of ${total} safe hands${goal ? '; the next one delivers it' : ''}`,
    },
    ...Array.from({ length: total }, (_, i) =>
      goal && i === total - 1
        ? h('i', { class: 'st-goal' }, icon('star'))
        : h('i', { class: i < done ? 'on' : '' }, icon(i < done ? 'stamp' : 'stampEmpty'))
    )
  );

/** A countdown ring that drains as the reservation runs down. */
export class LeaseRing {
  readonly el: HTMLElement;
  private readonly arc: SVGCircleElement;
  private readonly text = h('b');

  constructor(cls = '') {
    const svg = art(
      '0 0 36 36',
      'ring-svg',
      '<circle cx="18" cy="18" r="14" fill="none" stroke="rgba(47,53,53,.14)" stroke-width="5"/><circle class="ring-arc" cx="18" cy="18" r="14" fill="none" stroke-width="5" stroke-linecap="round" pathLength="100" stroke-dasharray="100 100" transform="rotate(-90 18 18)"/>'
    );
    const arc = svg.querySelector('circle.ring-arc');
    this.arc = arc instanceof SVGCircleElement ? arc : document.createElementNS(NS, 'circle');
    this.el = h('span', { class: `lease ${cls}`.trim(), role: 'timer' }, svg, this.text);
  }

  set(leftMs: number, totalMs: number): void {
    const left = Math.max(0, leftMs);
    const share = totalMs > 0 ? Math.min(1, left / totalMs) : 0;
    this.arc.setAttribute('stroke-dasharray', `${(share * 100).toFixed(1)} 100`);
    this.text.textContent = formatCountdown(left);
    this.el.classList.toggle('low', left < 30_000);
    this.el.setAttribute('aria-label', `Reservation ends in ${formatCountdown(left)}`);
  }
}

/** A counter token: glyph, big number, tiny label. */
export const token = (
  glyph: IconName,
  value: string | number,
  label: string,
  aria: string,
  cls = ''
): HTMLElement =>
  h(
    'span',
    { class: `tok ${cls}`.trim(), role: 'img', label: aria },
    icon(glyph),
    h('b', { text: String(value) }),
    h('small', { text: label })
  );

export type RibbonTone = 'red' | 'green' | 'teal' | 'gold';

/** A stitched felt ribbon naming a state: Incoming, Caught, Sent, … */
export const ribbon = (
  text: string,
  glyph: IconName,
  tone: RibbonTone = 'red'
): HTMLElement =>
  h('span', { class: `ribbon felt r-${tone}` }, icon(glyph), h('span', { text }));

/** A square icon button with a one- or two-word caption. */
export const tile = (
  glyph: IconName,
  label: string,
  onClick: (event: MouseEvent) => void,
  aria = label,
  cls = ''
): HTMLButtonElement =>
  h(
    'button',
    { class: `tile ${cls}`.trim(), label: aria, onClick },
    h('span', { class: 'tile-ic' }, icon(glyph)),
    h('span', { class: 'tile-tx', text: label })
  );

// ------------------------------------------------------ how-it-works art

const POSTS =
  '<rect x="4" y="43" width="56" height="3" rx="1.5" fill="#C98A4F" opacity=".45"/><rect x="10" y="20" width="4" height="23" rx="2" fill="#D9A066"/><rect x="50" y="20" width="4" height="23" rx="2" fill="#D9A066"/><circle cx="12" cy="20" r="3.6" fill="#E5736A"/><circle cx="52" cy="20" r="3.6" fill="#E5736A"/>';

const PICTURES = {
  place: `${POSTS}<path d="M12 21 Q32 40 52 21" fill="none" stroke="#2F9A8C" stroke-width="4.5" stroke-linecap="round"/><circle cx="32" cy="30.5" r="4.2" fill="#FFF7E8" stroke="#E5736A" stroke-width="2.6"/><path d="M32 1.5l3.2 3.4h-2.1V8.6h3.7V6.5L40.2 10l-3.4 3.2v-2.1h-3.7v3.7h2.1L32 18.2l-3.2-3.4h2.1v-3.7h-3.7v2.1L23.8 10l3.4-3.5v2.1h3.7V4.9h-2.1Z" fill="#2F3535"/>`,
  soft: `${POSTS}<path d="M12 21 Q32 49 52 21" fill="none" stroke="#2F9A8C" stroke-width="4.5" stroke-linecap="round"/><rect x="25" y="22" width="14" height="12" rx="3" fill="#F2BD55"/><path d="M32 22v12M25 27.5h14" stroke="#C98A2A" stroke-width="1.8"/><path d="M32 6v6M23.5 9l3 3.5M40.5 9l-3 3.5" stroke="#2F3535" stroke-width="2.4" stroke-linecap="round"/>`,
  launch: `<rect x="4" y="43" width="56" height="3" rx="1.5" fill="#C98A4F" opacity=".45"/><rect x="3" y="18" width="17" height="25" rx="5" fill="#E5736A"/><rect x="6" y="22" width="11" height="7" rx="2.5" fill="#2F3535"/><rect x="7" y="32" width="9" height="5" rx="1.5" fill="#2F9A8C"/><path d="M9 33.5l2 1-2 1M12 33.5l2 1-2 1" stroke="#FFE38A" stroke-width="1.1" fill="none"/><path d="M19 22 Q34 -2 49 33" fill="none" stroke="#2F3535" stroke-width="2.8" stroke-linecap="round" stroke-dasharray="0.1 5.6"/><ellipse cx="50" cy="40" rx="10" ry="3.4" fill="#E2F5D8" stroke="#43A047" stroke-width="2" stroke-dasharray="3 2.4"/><path d="M50 40V27" stroke="#2F3535" stroke-width="1.8"/><path d="M50 27l7.5 2.6-7.5 2.6Z" fill="#43A047"/>`,
  stamps: [0, 16, 32]
    .map(
      (x, i) =>
        `<g transform="translate(${x} ${i === 1 ? 14 : 17})"><rect x="1" y="0" width="13" height="16" rx="1.5" fill="#FFFDF7" stroke="#D7CDBA" stroke-width=".8"/><rect x="2.6" y="1.6" width="9.8" height="12.8" rx="1" fill="${['#4C8BEA', '#E0566A', '#2F9A8C'][i]}"/><circle cx="7.5" cy="6.8" r="2.4" fill="#FFE3C6"/><path d="M3.8 14.4a3.7 3.2 0 0 1 7.4 0Z" fill="#FFF1D9"/></g>`
    )
    .join('') +
    '<path d="M15 25h2M31 25h2" stroke="#2F3535" stroke-width="1.6" stroke-dasharray="1.2 1.2"/><path d="M47 25h3" stroke="#2F3535" stroke-width="1.6"/><path d="M50 22.5l3 2.5-3 2.5Z" fill="#2F3535"/><path d="M57.5 17l2.1 4.5 4.9.5-3.7 3.3 1.1 4.8-4.4-2.5-4.4 2.5 1.1-4.8-3.7-3.3 4.9-.5Z" fill="#F2BD55" stroke="#C98A2A" stroke-width="1"/><rect x="4" y="43" width="56" height="3" rx="1.5" fill="#C98A4F" opacity=".45"/>',
} as const;

export type StepPicture = keyof typeof PICTURES;

export const stepPicture = (name: StepPicture): SVGSVGElement =>
  art('0 0 64 48', 'step-pic', PICTURES[name]);

export const HOW_STEPS: { pic: StepPicture; label: string; aria: string }[] = [
  {
    pic: 'place',
    label: 'Place the net',
    aria: 'Place the net: drag the handle and pick soft or firm.',
  },
  {
    pic: 'soft',
    label: 'Catch it softly',
    aria: 'Catch it softly: a soft net needs room, a firm net jolts.',
  },
  {
    pic: 'launch',
    label: 'Pick its launch',
    aria: 'Pick its launch: one of nine certified arcs for the next player.',
  },
  {
    pic: 'stamps',
    label: '12 stamps deliver',
    aria: 'Collect stamps: twelve safe hands deliver the parcel.',
  },
];

/** Four illustrated steps, one picture and a few words each. */
export const howSteps = (cls = ''): HTMLElement =>
  h(
    'ol',
    { class: `howsteps ${cls}`.trim() },
    ...HOW_STEPS.map((s, i) =>
      h(
        'li',
        {},
        h(
          'span',
          { class: 'hs-pic', attrs: { 'aria-hidden': 'true' } },
          stepPicture(s.pic),
          h('b', { text: String(i + 1) })
        ),
        h('span', {
          class: 'hs-tx',
          text: s.label,
          attrs: { 'aria-hidden': 'true' },
        }),
        h('span', { class: 'sr-only', text: s.aria })
      )
    )
  );
