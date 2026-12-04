import { formatShortDay, isDayKey } from '../shared/dates.ts';
import type { BootstrapResponse } from '../shared/api.ts';
import { openGame, postData } from './platform.ts';
import { ICONS, type IconName } from './ui/icons.ts';
import {
  FRAGILITY_WORD,
  MATERIAL_ICON,
  MATERIAL_NAME,
  fragility,
} from './ui/materials.ts';

/**
 * The inline feed card (RR-POST-004): taps only, natural scrolling, no
 * audio and no game code. Play expands synchronously from the click.
 */

const byId = (id: string): HTMLElement | null => document.getElementById(id);
const setText = (id: string, text: string): void => {
  const el = byId(id);
  if (el) el.textContent = text;
};

const NS = 'http://www.w3.org/2000/svg';

/** One single-colour glyph from the shared icon set. */
const glyph = (name: IconName): SVGSVGElement => {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'icon');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', ICONS[name]);
  path.setAttribute('fill', 'currentColor');
  path.setAttribute('fill-rule', 'evenodd');
  svg.append(path);
  return svg;
};

/** A glyph, a bold value and an optional small word. */
const fill = (
  id: string,
  name: IconName,
  value: string,
  label: string,
  spoken: string
): void => {
  const el = byId(id);
  if (!el) return;
  const b = document.createElement('b');
  b.textContent = value;
  const small = document.createElement('small');
  small.textContent = label;
  el.replaceChildren(glyph(name), b, small);
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', spoken);
  el.hidden = false;
};

const plural = (n: number, one: string, many = `${one}s`): string =>
  `${n} ${n === 1 ? one : many}`;

// The three-step strip and the rule chip draw their glyphs at once.
for (const step of document.querySelectorAll<HTMLElement>('.strip .step')) {
  const name = step.dataset.icon as IconName | undefined;
  if (name && name in ICONS) step.prepend(glyph(name));
}
byId('ruleIcon')?.replaceWith(glyph('ribbon'));

let route: 'home' | 'journey' = 'home';

const data = postData();
if (data && isDayKey(data.dayKey)) {
  setText('date', formatShortDay(data.dayKey));
}

/** Swap the step strip for one status line with its glyph. */
const note = (name: IconName, text: string): void => {
  const el = byId('note');
  const strip = byId('strip');
  if (!el) return;
  const span = document.createElement('span');
  span.textContent = text;
  el.replaceChildren(glyph(name), span);
  el.hidden = false;
  if (strip) strip.hidden = true;
};

const show = (b: BootstrapResponse): void => {
  const m = b.day.manifest;
  setText('date', formatShortDay(b.day.dayKey));
  if (m) {
    setText('title', m.title);
    setText('rule', m.rule);
    const art = byId('parcel');
    if (art instanceof HTMLImageElement && MATERIAL_NAME[m.material.id]) {
      art.src = `/assets/parcel-${m.material.id}.svg`;
    }
    const badge = byId('material');
    if (badge) {
      const level = fragility(m.material);
      const name = document.createElement('b');
      name.textContent = MATERIAL_NAME[m.material.id];
      const meter = document.createElement('span');
      meter.className = 'meter';
      meter.setAttribute('aria-hidden', 'true');
      meter.append(glyph('fragile'));
      for (let i = 1; i <= 3; i += 1) {
        const bar = document.createElement('i');
        bar.className = `b${i}${i <= level ? ' on' : ''}`;
        meter.append(bar);
      }
      badge.replaceChildren(glyph(MATERIAL_ICON[m.material.id]), name, meter);
      badge.setAttribute('role', 'img');
      badge.setAttribute(
        'aria-label',
        `${MATERIAL_NAME[m.material.id]} parcel, ${FRAGILITY_WORD[level]}: fragility ${level} of 3`
      );
      badge.hidden = false;
    }
  }
  const c = b.community;
  const when = c.final ? 'that day' : 'today';
  fill(
    'hops',
    'stamp',
    String(c.uniqueCompletedHops),
    when,
    `${c.uniqueCompletedHops} verified safe ${c.uniqueCompletedHops === 1 ? 'handoff' : 'handoffs'} ${when}`
  );
  if (c.deliveredChains) {
    fill(
      'delivered',
      'star',
      String(c.deliveredChains),
      'delivered',
      `${plural(c.deliveredChains, 'delivery', 'deliveries')} ${when}`
    );
  }
  if (b.post.mode === 'archive') {
    setText('tab', 'Closed');
    setText('play', 'See the final report');
    note('lock', 'Route closed · practice open');
    return;
  }
  const p = b.personal;
  if (p?.status === 'COMPLETED') {
    route = 'journey';
    setText('play', 'Check your parcel');
    note('hourglass', p.journey?.receiver?.message ?? 'See who caught it next');
  } else if (
    p?.reservation &&
    (p.reservation.status === 'ACTIVE' || p.reservation.status === 'CAUGHT')
  ) {
    setText('play', 'Resume your parcel');
  } else if (!b.user.signedIn) {
    setText('play', 'Play');
    note('person', 'Practice now · sign in to join');
  }
};

byId('play')?.addEventListener('click', (event) => {
  try {
    window.localStorage.setItem('relay-rescue:route', `${route}|${Date.now()}`);
  } catch {
    // Without storage the game simply opens on its home screen.
  }
  openGame(event);
});

// Counts arrive after first paint; the card is usable before they do.
void fetch('/api/bootstrap')
  .then((r) => (r.ok ? (r.json() as Promise<BootstrapResponse>) : null))
  .then((b) => {
    if (!b) return;
    show(b);
    void fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'preview_opened',
        dim: b.post.mode === 'archive' ? 'archive' : 'current',
      }),
    }).catch(() => undefined);
  })
  .catch(() => undefined);
