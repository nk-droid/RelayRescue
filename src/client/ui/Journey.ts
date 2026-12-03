import { HOPS_TO_DELIVER } from '../../shared/core/constants.ts';
import type { JourneyView } from '../../shared/api.ts';
import { formatShortDay } from '../../shared/dates.ts';
import { api, ApiError, track } from '../api.ts';
import { local } from '../state/local.ts';
import { stampRow } from './portraits.ts';
import { button, h, iconButton, pill, replace, tab } from './dom.ts';
import { errorCopy } from './errors.ts';
import { clockTime, receiverCopy } from './text.ts';

const POLL_MS = 30_000;

/**
 * The stamped journey (Section 9.2): numbered anonymous stamps, the latest
 * verified receiver status, polled at most every 30 s while visible.
 */
export class Journey {
  readonly root = h('section', { class: 'screen', label: 'Parcel journey' });
  private readonly body = h('div', { class: 'page' });
  private chainId: string | null = null;
  private material: string = 'padded';
  private timer = 0;
  private readonly onBack: () => void;
  private readonly onReport: (chainId: string) => void;
  private readonly onPractice: () => void;

  constructor(hooks: {
    onBack: () => void;
    onReport: (chainId: string) => void;
    onPractice: () => void;
  }) {
    this.onBack = hooks.onBack;
    this.onReport = hooks.onReport;
    this.onPractice = hooks.onPractice;
    this.root.append(
      h(
        'header',
        { class: 'topbar' },
        iconButton('back', 'Back', () => this.back()),
        h(
          'div',
          { class: 'banner-wrap' },
          h(
            'div',
            { class: 'banner felt' },
            h('img', { attrs: { src: '/assets/envelope.svg', alt: '' } }),
            'Its journey'
          )
        ),
        h('span', { attrs: { style: 'width:44px;flex:none' } })
      ),
      h('div', { class: 'scroll' }, this.body)
    );
    this.root.hidden = true;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) window.clearInterval(this.timer);
      else if (!this.root.hidden) this.schedule();
    });
  }

  async show(chainId: string, material = 'padded'): Promise<void> {
    this.chainId = chainId;
    this.material = material;
    this.root.hidden = false;
    replace(
      this.body,
      h('p', { class: 'cta-note dots', text: 'Reading the route' })
    );
    await this.load();
    this.schedule();
  }

  hide(): void {
    this.root.hidden = true;
    window.clearInterval(this.timer);
  }

  private back(): void {
    this.hide();
    this.onBack();
  }

  private schedule(): void {
    window.clearInterval(this.timer);
    this.timer = window.setInterval(() => void this.load(), POLL_MS);
  }

  private async load(): Promise<void> {
    if (!this.chainId || this.root.hidden) return;
    try {
      const { journey } = await api.journey(this.chainId);
      const before = local.lastJourney();
      if (before?.chainId === journey.chainId && journey.receiver) {
        track(
          'journey_revisited',
          journey.state !== 'ACTIVE'
            ? 'final'
            : before.hops !== journey.historicalHopCount
              ? 'new_hop'
              : before.status !== journey.receiver.status
                ? 'new_receiver'
                : 'unchanged'
        );
      }
      this.render(journey);
      if (journey.receiver) {
        local.setLastJourney({
          chainId: journey.chainId,
          status: journey.receiver.status,
          hops: journey.historicalHopCount,
        });
      }
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'NETWORK';
      const copy = errorCopy(code);
      replace(
        this.body,
        h(
          'div',
          { class: 'card' },
          h('img', {
            attrs: {
              src: '/assets/parcel-lost.svg',
              alt: '',
              style: 'width:140px;display:block;margin:0 auto',
            },
          }),
          h('h2', { class: 'title', text: copy.title }),
          h('p', { class: 'lede', text: copy.detail })
        ),
        button('Try a training parcel', 'primary', () => this.onPractice(), {
          class: 'btn-wide btn-big',
        })
      );
    }
  }

  private render(j: JourneyView): void {
    const withdrawn = j.state === 'WITHDRAWN';
    const r = j.receiver;
    const copy = r
      ? receiverCopy(r.status, j.historicalHopCount, j.myHopNumber)
      : null;
    const open = j.state === 'ACTIVE' && j.historicalHopCount < HOPS_TO_DELIVER;
    const statusPill = copy
      ? pill(
          copy.title,
          copy.tone === 'ok' ? 'green' : copy.tone === 'bad' ? 'red' : 'cream',
          copy.tone === 'ok'
            ? 'check'
            : copy.icon === 'clock'
              ? 'hourglass'
              : copy.icon
        )
      : null;
    const timeline = h(
      'ol',
      { class: 'timeline' },
      ...j.stamps
        .slice()
        .reverse()
        .map((s) =>
          h(
            'li',
            { class: s.mine ? 'mine' : '' },
            h('b', { text: String(s.number) }),
            h('span', {
              text: s.mine
                ? 'You caught it and sent it on'
                : s.number === 1
                  ? 'Caught from the first parcel on this route'
                  : `Safe hand #${s.number}${s.name ? ` · ${s.name}` : ''}`,
            }),
            h('time', { text: clockTime(s.committedAt) })
          )
        )
    );
    replace(
      this.body,
      h(
        'article',
        { class: 'card journey-card', attrs: { 'aria-live': 'polite' } },
        tab(4),
        h(
          'div',
          { class: 'journey-head' },
          h('img', {
            attrs: { src: `/assets/parcel-${this.material}.svg`, alt: '' },
          }),
          h('h2', {
            class: 'title',
            text: withdrawn
              ? 'Journey withdrawn'
              : j.state === 'DELIVERED'
                ? 'Delivered!'
                : 'Parcel route',
          }),
          h('p', {
            text: withdrawn
              ? `Historical length ${j.historicalHopCount}; ${j.eligibleHopCount} still counted`
              : `${formatShortDay(j.dayKey)} · ${j.historicalHopCount} of ${HOPS_TO_DELIVER} safe hands`,
          })
        ),
        withdrawn
          ? null
          : h(
              'div',
              { class: 'journey-pills' },
              pill(
                `${j.historicalHopCount} safe ${j.historicalHopCount === 1 ? 'catch' : 'catches'}`,
                'green',
                'check'
              )
            ),
        withdrawn
          ? null
          : stampRow(j.stamps, { next: open, max: HOPS_TO_DELIVER }),
        statusPill ? h('div', { class: 'journey-pills' }, statusPill) : null,
        copy ? h('p', { class: 'lede center', text: copy.detail }) : null,
        h('p', {
          class: 'updated center',
          text: `Updated ${clockTime(j.updatedAt)} · checks every 30 seconds while open`,
        })
      ),
      j.stamps.length
        ? h(
            'article',
            { class: 'card' },
            h('p', { class: 'eyebrow', text: 'Stamp log' }),
            timeline
          )
        : null,
      h(
        'div',
        { class: 'row' },
        button('Back', 'secondary', () => this.back(), { icon: 'back' }),
        button('Report', 'ghost', () => this.onReport(j.chainId), {
          icon: 'flag',
        })
      )
    );
  }
}
