import { HOPS_TO_DELIVER } from '../../shared/core/constants.ts';
import { MILESTONES, type BootstrapResponse } from '../../shared/api.ts';
import type { DailyManifest } from '../../shared/manifest.ts';
import { formatCountdown, formatShortDay } from '../../shared/dates.ts';
import { serverNow } from '../api.ts';
import { local } from '../state/local.ts';
import { heroArt, stampImg } from './art.ts';
import {
  button,
  h,
  icon,
  iconButton,
  img,
  pill,
  plural,
  replace,
} from './dom.ts';
import type { IconName } from './icons.ts';
import {
  LeaseRing,
  howSteps,
  parcelBadge,
  ribbon,
  tile,
  token,
  tryPips,
} from './kit.ts';
import { stampRow } from './portraits.ts';
import { receiverCopy } from './text.ts';

export type HomeHooks = {
  onCatch: () => void;
  onTraining: () => void;
  onPractice: () => void;
  onReplay: () => void;
  onJourney: (chainId: string) => void;
  onHowTo: () => void;
  onSettings: () => void;
  onSound: () => void;
  onHistory: () => void;
  onPrivacy: () => void;
  onModerator: () => void;
  onDiscuss: () => void;
  onOpenToday: () => void;
  onShare: (btn: HTMLButtonElement) => void;
};

/** A cream chip with a glyph and a few words; never colour alone. */
const note = (glyph: IconName, text: string, cls = ''): HTMLElement =>
  h('p', { class: `cta-chip ${cls}`.trim() }, icon(glyph), h('span', { text }));

/** The entry screen: today's parcel, the player's status and the week. */
export class Home {
  readonly root = h('section', { class: 'screen', label: 'Relay Rescue home' });
  private readonly hooks: HomeHooks;
  private readonly soundBtn: HTMLButtonElement;
  private timer = 0;
  private countdown = h('span', { class: 'tok reset', role: 'timer' });
  private lease: LeaseRing | null = null;
  private boot: BootstrapResponse | null = null;

  constructor(hooks: HomeHooks) {
    this.hooks = hooks;
    this.soundBtn = iconButton('soundOn', 'Sound on', () => hooks.onSound());
  }

  setSound(on: boolean): void {
    replace(this.soundBtn, icon(on ? 'soundOn' : 'soundOff'));
    this.soundBtn.setAttribute(
      'aria-label',
      on ? 'Sound on. Turn off' : 'Sound off. Turn on'
    );
    this.soundBtn.title = on ? 'Mute' : 'Unmute';
  }

  show(boot: BootstrapResponse): void {
    this.boot = boot;
    this.render();
    this.root.hidden = false;
    window.clearInterval(this.timer);
    this.timer = window.setInterval(() => this.tickCountdown(), 1000);
    this.tickCountdown();
  }

  hide(): void {
    this.root.hidden = true;
    window.clearInterval(this.timer);
  }

  /** RR-DAY-001: an accurate reset countdown and the local reset time. */
  private tickCountdown(): void {
    const b = this.boot;
    if (!b) return;
    const left = Date.parse(b.day.closesAt) - serverNow();
    const at = new Date(Date.parse(b.day.closesAt)).toLocaleTimeString(
      undefined,
      { hour: '2-digit', minute: '2-digit' }
    );
    const [value, label, spoken] =
      b.post.mode === 'archive'
        ? [at, 'daily reset', `Today's parcel resets at ${at} your time`]
        : left > 0
          ? [
              formatCountdown(left),
              `new parcel · ${at}`,
              `New parcel in ${formatCountdown(left)}, at ${at} your time`,
            ]
          : ['Soon', 'new parcel', 'A new parcel is being prepared'];
    replace(
      this.countdown,
      icon('clock'),
      h('b', { text: value }),
      h('small', { text: label })
    );
    this.countdown.setAttribute('aria-label', spoken);
    const res = b.personal?.reservation;
    if (this.lease && res) {
      this.lease.set(
        Date.parse(res.expiresAt) - serverNow(),
        Date.parse(res.expiresAt) - Date.parse(res.createdAt)
      );
    }
  }

  private render(): void {
    const b = this.boot;
    if (!b) return;
    this.lease = null;
    const m = b.day.manifest;
    const archive = b.post.mode === 'archive';
    const top = h(
      'header',
      { class: 'topbar' },
      this.soundBtn,
      h(
        'div',
        { class: 'banner-wrap' },
        h(
          'div',
          { class: 'banner felt' },
          img('/assets/envelope.svg', '', ''),
          'Relay Rescue'
        )
      ),
      iconButton('gear', 'Settings', () => this.hooks.onSettings())
    );
    const page = h(
      'div',
      { class: 'page home-wide' },
      h(
        'div',
        { class: 'span datechip' },
        pill(
          archive
            ? `Closed · ${formatShortDay(b.day.dayKey)}`
            : formatShortDay(b.day.dayKey),
          'cream',
          'calendar'
        )
      )
    );
    const left = h('div', { class: 'cta', attrs: { style: 'gap:14px' } });
    const right = h('div', { class: 'cta', attrs: { style: 'gap:14px' } });

    if (b.post.state === 'REMOVED') {
      left.append(
        h(
          'div',
          { class: 'card archive-banner' },
          ribbon('Removed', 'lock'),
          h('h1', {
            class: 'title',
            text: 'This post no longer runs the relay',
          }),
          note('practice', 'Practice still works')
        )
      );
    } else if (archive) {
      left.append(this.archiveCard(b));
    }

    const status = this.statusCard(b);
    if (status) left.append(status);
    left.append(m ? this.parcelCard(b, m) : this.preparingCard(b));
    left.append(this.ctaBlock(b));

    const recap = this.recapCard(b);
    if (recap) right.append(recap);
    const fresh = !b.passport.some((d) => d.mark !== 'NONE');
    if (fresh && b.personal?.status !== 'COMPLETED')
      right.append(this.stepsCard());
    if (b.user.signedIn) right.append(this.passportCard(b));
    if (b.user.isModerator) {
      right.append(
        button('Moderator console', 'ghost', () => this.hooks.onModerator(), {
          icon: 'shield',
          class: 'btn-wide',
        })
      );
    }

    const foot = h(
      'footer',
      { class: 'foot span' },
      this.countdown,
      h(
        'nav',
        { class: 'tiles flat', label: 'More' },
        tile('help', 'Help', () => this.hooks.onHowTo(), 'Help: how to play'),
        b.user.signedIn
          ? tile('calendar', 'My week', () => this.hooks.onHistory())
          : null,
        b.post.canonicalUrl
          ? tile(
              'chat',
              'Discuss',
              () => this.hooks.onDiscuss(),
              "Discuss today's deliveries"
            )
          : null,
        b.user.signedIn
          ? tile('lock', 'My data', () => this.hooks.onPrivacy())
          : null
      )
    );
    page.append(left, right, foot);
    replace(this.root, top, h('div', { class: 'scroll' }, page));
  }

  /** Today's parcel: art, title, material badge, rule and the day's tally. */
  private parcelCard(b: BootstrapResponse, m: DailyManifest): HTMLElement {
    const stamps =
      b.personal?.journey?.stamps.map((s) => s.styleId) ??
      b.personal?.reservation?.incomingStamps.map((s) => s.styleId) ??
      [];
    const c = b.community;
    const next = c.milestones.next ?? MILESTONES[MILESTONES.length - 1] ?? 50;
    const max = MILESTONES[MILESTONES.length - 1] ?? 50;
    const meter = h('div', {
      class: 'meter',
      role: 'img',
      label: `${c.uniqueCompletedHops} of ${next} safe handoffs toward the next milestone`,
    });
    meter.append(
      h('i', {
        attrs: {
          style: `width:${Math.min(100, (c.uniqueCompletedHops / max) * 100)}%`,
        },
      })
    );
    for (const mark of MILESTONES) {
      meter.append(
        h('span', {
          class: `mark ${c.uniqueCompletedHops >= mark ? 'done' : ''}`,
          text: String(mark),
          attrs: { style: `left:${(mark / max) * 100}%` },
        })
      );
    }
    const when = c.final ? 'that day' : 'today';
    return h(
      'article',
      { class: 'card parcel-card' },
      h(
        'div',
        { class: 'hero' },
        heroArt(m.material.id, stamps),
        h(
          'div',
          { class: 'hero-tx' },
          h('h1', { class: 'title', text: m.title }),
          h('p', { class: 'sr-only', text: m.hook })
        ),
        iconButton('help', 'How to play', () => this.hooks.onHowTo(), 'info')
      ),
      h(
        'div',
        { class: 'badges' },
        parcelBadge(m.material),
        m.windAx !== 0
          ? h(
              'span',
              {
                class: 'chip wind',
                label: m.windAx > 0 ? 'Wind to the right' : 'Wind to the left',
              },
              icon('wind'),
              h('b', {
                text: m.windAx > 0 ? '→' : '←',
                attrs: { 'aria-hidden': 'true' },
              })
            )
          : null,
        h(
          'span',
          { class: 'rule-chip' },
          icon('ribbon'),
          h('span', { text: m.rule })
        )
      ),
      h(
        'div',
        { class: 'tally' },
        token(
          'stamp',
          c.uniqueCompletedHops,
          when,
          `${plural(c.uniqueCompletedHops, 'safe handoff')} ${when}`
        ),
        token(
          'star',
          c.deliveredChains,
          'delivered',
          `${plural(c.deliveredChains, 'delivery', 'deliveries')} ${when}`,
          'gold'
        )
      ),
      h('div', { class: 'meter-row' }, icon('flag'), meter)
    );
  }

  private preparingCard(b: BootstrapResponse): HTMLElement {
    return h(
      'article',
      { class: 'card' },
      ribbon(formatShortDay(b.day.dayKey), 'calendar', 'teal'),
      h('h1', { class: 'title', text: "Today's route is being prepared" }),
      note('practice', 'A training parcel is ready')
    );
  }

  /** Final report: frozen totals as three stat tokens. */
  private archiveCard(b: BootstrapResponse): HTMLElement {
    const c = b.community;
    return h(
      'div',
      { class: 'card archive-banner' },
      ribbon(`Closed · ${formatShortDay(b.day.dayKey)}`, 'lock'),
      h('h1', { class: 'title', text: 'Final report' }),
      h(
        'div',
        { class: 'tally three' },
        token(
          'stamp',
          c.uniqueCompletedHops,
          'handoffs',
          `${plural(c.uniqueCompletedHops, 'safe handoff')} that day`
        ),
        token(
          'star',
          c.deliveredChains,
          'delivered',
          `${plural(c.deliveredChains, 'delivery', 'deliveries')}`,
          'gold'
        ),
        token(
          'route',
          c.longestChain,
          'longest',
          `Longest chain: ${plural(c.longestChain, 'safe hand')}`
        )
      ),
      note(
        'lock',
        c.final
          ? 'Totals frozen · never rejoins a live queue'
          : 'Totals being finalized',
        'muted'
      )
    );
  }

  /** The sender's journey card (RR-ENG-002), or why today's turn ended. */
  private statusCard(b: BootstrapResponse): HTMLElement | null {
    const p = b.personal;
    if (!p) return null;
    const journey = p.journey;
    if (p.status === 'COMPLETED' && journey) {
      const r = journey.receiver;
      const copy = r
        ? receiverCopy(
            r.status,
            journey.historicalHopCount,
            journey.myHopNumber
          )
        : null;
      const before = local.lastJourney();
      const changed =
        before &&
        before.chainId === journey.chainId &&
        r &&
        (before.status !== r.status ||
          before.hops !== journey.historicalHopCount);
      const delivered = journey.state === 'DELIVERED';
      const open =
        journey.state === 'ACTIVE' &&
        journey.historicalHopCount < HOPS_TO_DELIVER;
      const max = window.innerWidth < 380 ? 3 : 4;
      return h(
        'article',
        { class: 'card status2', attrs: { 'aria-live': 'polite' } },
        h(
          'div',
          { class: 'st-head' },
          delivered
            ? ribbon('Delivered', 'star', 'gold')
            : ribbon('Sent', 'send', 'green'),
          changed ? h('span', { class: 'newbadge', text: 'New' }) : null
        ),
        h('p', { class: 'sr-only', text: copy?.spoken ?? '' }),
        journey.stamps.length
          ? stampRow(journey.stamps, { next: open, max })
          : null,
        h(
          'div',
          {
            class: `st-line tone-${copy?.tone ?? 'wait'}`,
            attrs: { 'aria-hidden': 'true' },
          },
          h('span', { class: 'st-ic' }, icon(copy?.icon ?? 'route')),
          h(
            'span',
            {},
            h('b', { text: copy?.title ?? 'Your parcel is on its way' }),
            copy ? h('small', { text: copy.detail }) : null
          )
        ),
        button(
          'View its journey',
          'primary',
          () => this.hooks.onJourney(journey.chainId),
          { icon: 'route', class: 'btn-wide' }
        )
      );
    }
    if (p.status === 'ENDED' && p.reservation) {
      const reason = p.reservation.endedReason;
      const caught = p.reservation.receipt !== null;
      const title =
        reason === 'ATTEMPTS'
          ? 'All three tries are used'
          : reason === 'WITHDRAWN'
            ? 'That parcel was withdrawn'
            : caught
              ? 'Not sent before the reservation ended'
              : 'Your reservation ended';
      return h(
        'article',
        { class: 'card status' },
        h(
          'div',
          { class: 'status-icon wait' },
          icon(
            reason === 'ATTEMPTS'
              ? 'practice'
              : reason === 'WITHDRAWN'
                ? 'lock'
                : 'clock'
          )
        ),
        h(
          'div',
          {},
          h('h2', { text: title }),
          reason === 'ATTEMPTS' ? tryPips(0, 3, false) : null,
          h('p', {
            text: p.replacementAllowed
              ? 'A moderator withdrew it. Reserve a replacement.'
              : reason === 'LEASE' || caught
                ? 'This catch is practice now.'
                : 'Practice is open.',
          })
        )
      );
    }
    return null;
  }

  private ctaBlock(b: BootstrapResponse): HTMLElement {
    const block = h('div', { class: 'cta' });
    const p = b.personal;
    const archive = b.post.mode === 'archive';
    const big = (text: string, fn: () => void) =>
      button(text, 'primary', fn, { class: 'btn-big btn-wide' });
    const training = button(
      'Training',
      'secondary',
      () => this.hooks.onTraining(),
      {
        icon: 'practice',
        label: 'Try a training parcel',
      }
    );
    const row = (...items: (HTMLElement | null)[]) =>
      h('div', { class: 'row compact' }, ...items);

    if (archive || b.post.state === 'REMOVED') {
      block.append(
        big("Practice this day's parcel", () => this.hooks.onPractice())
      );
      if (b.post.canonicalUrl && archive) {
        block.append(
          row(
            button(
              "Today's post",
              'secondary',
              () => this.hooks.onOpenToday(),
              {
                icon: 'calendar',
                label: "Open today's post",
              }
            ),
            training
          )
        );
      } else {
        if (archive)
          block.append(note('clock', "Today's route is being prepared"));
        block.append(row(training));
      }
      return block;
    }
    if (!b.user.signedIn) {
      block.append(
        big("Practice today's parcel", () => this.hooks.onPractice()),
        note('person', 'Sign in to join the relay'),
        row(training)
      );
      return block;
    }
    const phase = b.day.phase;
    const res = p?.reservation;
    const live = res && (res.status === 'ACTIVE' || res.status === 'CAUGHT');
    if (live) {
      this.lease = new LeaseRing();
      block.append(
        big(
          res.status === 'CAUGHT'
            ? 'Choose its next launch'
            : 'Resume your parcel',
          () => this.hooks.onCatch()
        ),
        h(
          'div',
          { class: 'rulestrip' },
          h('span', { class: 'rs' }, tryPips(res.attemptsLeft)),
          h('span', { class: 'rs' }, this.lease.el)
        )
      );
      return block;
    }
    if (p?.status === 'COMPLETED') {
      block.append(
        row(
          button('Replay', 'secondary', () => this.hooks.onReplay(), {
            icon: 'practice',
            label: 'Replay: try the catch again',
          }),
          training,
          button(
            'Share',
            'secondary',
            (e) => {
              if (e.currentTarget instanceof HTMLButtonElement) {
                this.hooks.onShare(e.currentTarget);
              }
            },
            { icon: 'share' }
          )
        )
      );
      return block;
    }
    const eligible = !p || p.status === 'NOT_STARTED' || p.replacementAllowed;
    if (eligible && phase === 'OPEN' && !b.paused.gameplay) {
      block.append(
        big("Catch today's parcel", () => this.hooks.onCatch()),
        h(
          'div',
          {
            class: 'rulestrip',
            role: 'img',
            label:
              'Three tries on one parcel, a three-minute reservation, then send it on',
          },
          h('span', { class: 'rs' }, tryPips(3)),
          h('i', { class: 'rs-sep', attrs: { 'aria-hidden': 'true' } }),
          h('span', { class: 'rs' }, icon('clock'), h('b', { text: '3 min' })),
          h('i', { class: 'rs-sep', attrs: { 'aria-hidden': 'true' } }),
          h('span', { class: 'rs' }, icon('send'), h('b', { text: 'Send on' }))
        ),
        row(training)
      );
      return block;
    }
    const why: [IconName, string] = b.paused.gameplay
      ? ['shield', 'Relay paused · practice open']
      : phase === 'CLOSING'
        ? ['clock', 'Reservations closed for today']
        : phase === 'PREPARING'
          ? ['clock', "Today's route is being prepared"]
          : phase === 'CLOSED'
            ? ['lock', "Today's route has closed"]
            : ['check', 'Your turn today is done'];
    block.append(
      big('Try the catch again', () =>
        res?.incoming ? this.hooks.onReplay() : this.hooks.onPractice()
      ),
      note(why[0], why[1]),
      row(training)
    );
    return block;
  }

  /** Four pictures for newcomers: place, catch, launch, stamps. */
  private stepsCard(): HTMLElement {
    return h(
      'article',
      { class: 'card steps-card' },
      h(
        'div',
        { class: 'card-head' },
        h('p', { class: 'eyebrow', text: 'How the relay works' }),
        iconButton('help', 'How to play', () => this.hooks.onHowTo(), 'info')
      ),
      howSteps()
    );
  }

  /** Yesterday's result (RR-ENG-003) as tokens; dismissible. */
  private recapCard(b: BootstrapResponse): HTMLElement | null {
    const y = b.yesterday;
    if (!y || local.dismissedRecap() === y.dayKey) return null;
    const spoken = y.withdrawn
      ? 'Yesterday’s journey was withdrawn.'
      : y.hopNumber
        ? `Yesterday: you were hand #${y.hopNumber}; your parcel reached ${plural(y.finalHops, 'safe hand')}${y.delivered ? ' and was delivered' : ''}.`
        : 'Yesterday you tried but did not send a parcel.';
    const card = h('article', { class: 'card recap', label: 'Yesterday' });
    card.append(
      iconButton(
        'close',
        'Dismiss yesterday’s recap',
        () => {
          local.dismissRecap(y.dayKey);
          card.remove();
        },
        'light close'
      ),
      h('p', { class: 'eyebrow', text: 'Yesterday' }),
      h('p', { class: 'sr-only', text: `${y.title}. ${spoken}` }),
      h(
        'div',
        { class: 'tally recap-row', attrs: { 'aria-hidden': 'true' } },
        ...(y.withdrawn
          ? [token('lock', '—', 'withdrawn', 'Withdrawn')]
          : y.hopNumber
            ? [
                token('stamp', `#${y.hopNumber}`, 'you', ''),
                h('i', { class: 'rs-sep' }),
                token('route', y.finalHops, 'safe hands', ''),
                y.delivered
                  ? token('star', '✓', 'delivered', '', 'gold')
                  : null,
              ]
            : [token('stampEmpty', '—', 'not sent', '')])
      )
    );
    return card;
  }

  private passportCard(b: BootstrapResponse): HTMLElement {
    const style = b.profile?.stampStyleId ?? 'swallow';
    const days = b.passport.map((d) => {
      const mark = h('div', {
        class: `pmark ${d.mark === 'TRIED' ? 'tried' : ''}`,
      });
      if (d.mark === 'SENT') mark.append(stampImg(style));
      const name = new Date(`${d.dayKey}T00:00:00Z`).toLocaleDateString(
        undefined,
        { weekday: 'narrow', timeZone: 'UTC' }
      );
      return h(
        'div',
        {
          class: `pday ${d.dayKey === b.today ? 'today' : ''}`,
          label: `${formatShortDay(d.dayKey)}: ${d.mark === 'SENT' ? 'sent a parcel' : d.mark === 'TRIED' ? 'tried' : 'no visit'}`,
          role: 'img',
        },
        mark,
        name
      );
    });
    const sent = b.passport.filter((d) => d.mark === 'SENT').length;
    return h(
      'article',
      { class: 'card' },
      h(
        'div',
        { class: 'card-head' },
        h('p', { class: 'eyebrow', text: 'Your week' }),
        h(
          'span',
          {
            class: 'mini-count',
            label: `${plural(sent, 'parcel')} sent in the last seven days`,
            role: 'img',
          },
          icon('stamp'),
          h('b', { text: String(sent) }),
          ' sent'
        )
      ),
      h('div', { class: 'passport' }, ...days)
    );
  }
}
