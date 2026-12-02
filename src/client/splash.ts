import { formatShortDay, isDayKey } from '../shared/dates.ts';
import type { BootstrapResponse } from '../shared/api.ts';
import { openGame, postData } from './platform.ts';

/**
 * The inline feed card (RR-POST-004): taps only, natural scrolling, no
 * audio and no game code. Play expands synchronously from the click.
 */

const byId = (id: string): HTMLElement | null => document.getElementById(id);
const setText = (id: string, text: string): void => {
  const el = byId(id);
  if (el) el.textContent = text;
};

const MATERIAL: Record<string, string> = {
  padded: 'padded',
  porcelain: 'porcelain',
  heavy: 'heavy',
};

let route: 'home' | 'journey' = 'home';

const data = postData();
if (data && isDayKey(data.dayKey)) {
  setText('date', formatShortDay(data.dayKey));
}

const show = (b: BootstrapResponse): void => {
  const m = b.day.manifest;
  setText('date', formatShortDay(b.day.dayKey));
  if (m) {
    setText('title', m.title);
    setText('rule', m.rule);
    const art = byId('parcel');
    if (art instanceof HTMLImageElement && MATERIAL[m.material.id]) {
      art.src = `/assets/parcel-${m.material.id}.svg`;
    }
  }
  const c = b.community;
  const count = byId('count');
  if (count) {
    count.textContent = `${c.uniqueCompletedHops} verified safe ${c.uniqueCompletedHops === 1 ? 'handoff' : 'handoffs'}${c.final ? ' that day' : ' today'}${c.deliveredChains ? ` · ${c.deliveredChains} delivered` : ''}`;
    count.hidden = false;
  }
  if (b.post.mode === 'archive') {
    setText('eyebrow', `Closed · ${formatShortDay(b.day.dayKey)}`);
    setText('play', 'See the final report');
    setText('note', 'This route has closed. Practice or open today’s post.');
    return;
  }
  const p = b.personal;
  if (p?.status === 'COMPLETED') {
    route = 'journey';
    setText('play', 'Check your parcel');
    setText('note', p.journey?.receiver?.message ?? 'See who caught it next.');
  } else if (
    p?.reservation &&
    (p.reservation.status === 'ACTIVE' || p.reservation.status === 'CAUGHT')
  ) {
    setText('play', 'Resume your parcel');
  } else if (!b.user.signedIn) {
    setText('play', 'Play');
    setText('note', 'Practice now; sign in to join the relay.');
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
