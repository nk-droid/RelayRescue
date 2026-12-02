import { MILESTONES, type BootstrapResponse } from '../../shared/api.ts';
import { formatCountdown, formatShortDay } from '../../shared/dates.ts';
import { serverNow } from '../api.ts';
import { local } from '../state/local.ts';
import { heroArt, stampImg } from './art.ts';
import { button, h, icon, iconButton, img, plural, replace } from './dom.ts';
import { MATERIAL_LABEL, receiverCopy } from './text.ts';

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
  onShare: () => void;
};

/** The entry screen: today's parcel, the player's status and the week. */
export class Home {
  readonly root = h('section', { class: 'screen', label: 'Relay Rescue home' });
  private readonly hooks: HomeHooks;
  private readonly soundBtn: HTMLButtonElement;
  private timer = 0;
  private countdown = h('span', { class: 'countdown' });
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

  private tickCountdown(): void {
    const b = this.boot;
    if (!b) return;
    const left = Date.parse(b.day.closesAt) - serverNow();
    const local = new Date(Date.parse(b.day.closesAt)).toLocaleTimeString(
      undefined,
      {
        hour: '2-digit',
        minute: '2-digit',
      }
    );
    replace(
      this.countdown,
      icon('clock'),
      b.post.mode === 'archive'
        ? `Today's parcel resets at ${local} your time`
        : left > 0
          ? `New parcel in ${formatCountdown(left)} · ${local} your time`
          : 'A new parcel is being prepared'
    );
  }

  private render(): void {
    const b = this.boot;
    if (!b) return;
    const m = b.day.manifest;
    const archive = b.post.mode === 'archive';
    const top = h(
      'header',
      { class: 'topbar' },
      h(
        'div',
        { class: 'brand' },
        img('/assets/emblem.svg', '', ''),
        h(
          'div',
          { class: 'wordmark' },
          'Relay Rescue',
          h('small', { text: formatShortDay(b.day.dayKey) })
        )
      ),
      this.soundBtn,
      iconButton('gear', 'Settings', () => this.hooks.onSettings())
    );
    const page = h('div', { class: 'page home-wide' });
    const left = h('div', { class: 'cta', attrs: { style: 'gap:14px' } });
    const right = h('div', { class: 'cta', attrs: { style: 'gap:14px' } });

    if (b.post.state === 'REMOVED') {
      left.append(
        h(
          'div',
          { class: 'card archive-banner' },
          h('p', { class: 'eyebrow', text: 'Post removed' }),
          h('h1', {
            class: 'title',
            text: 'This post no longer runs the relay',
          }),
          h('p', {
            class: 'lede',
            text: 'Nothing here changes the community relay. Practice still works.',
          })
        )
      );
    } else if (archive) {
      left.append(this.archiveCard(b));
    }

    const status = this.statusCard(b);
    if (status) left.append(status);

    if (m) {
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
      left.append(
        h(
          'article',
          { class: 'card' },
          h(
            'div',
            { class: 'hero' },
            heroArt(m.material.id, stamps),
            h(
              'div',
              {},
              h('p', {
                class: 'eyebrow',
                text: archive
                  ? `Closed · ${formatShortDay(m.dayKey)}`
                  : `Today · ${formatShortDay(m.dayKey)}`,
              }),
              h('h1', { class: 'title', text: m.title }),
              h('p', { class: 'lede', text: m.hook })
            )
          ),
          h(
            'div',
            { class: 'chips' },
            h(
              'span',
              { class: 'chip gold' },
              icon('parcel'),
              MATERIAL_LABEL[m.material.id]
            ),
            h('span', { class: 'chip teal' }, icon('ribbon'), m.rule),
            m.windAx !== 0
              ? h(
                  'span',
                  { class: 'chip' },
                  icon('wind'),
                  m.windAx > 0 ? 'Wind to the right' : 'Wind to the left'
                )
              : null
          ),
          h(
            'div',
            { class: 'community' },
            icon('people'),
            `${plural(c.uniqueCompletedHops, 'safe handoff')} ${c.final ? 'that day' : 'today'} · ${plural(c.deliveredChains, 'delivery', 'deliveries')}`
          ),
          meter
        )
      );
    } else {
      left.append(
        h(
          'article',
          { class: 'card' },
          h('p', { class: 'eyebrow', text: formatShortDay(b.day.dayKey) }),
          h('h1', { class: 'title', text: "Today's route is being prepared" }),
          h('p', {
            class: 'lede',
            text: 'A training parcel is ready while the workshop opens.',
          })
        )
      );
    }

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
          attrs: {
            style:
              'color:var(--cream);box-shadow:inset 0 0 0 2px rgba(255,244,216,.3)',
          },
        })
      );
    }

    const foot = h(
      'footer',
      { class: 'foot span' },
      this.countdown,
      h(
        'div',
        { class: 'links' },
        b.post.canonicalUrl
          ? h('button', {
              class: 'link-btn',
              text: "Discuss today's deliveries",
              onClick: () => this.hooks.onDiscuss(),
            })
          : null,
        h('button', {
          class: 'link-btn',
          text: 'How to play',
          onClick: () => this.hooks.onHowTo(),
        }),
        b.user.signedIn
          ? h('button', {
              class: 'link-btn',
              text: 'My week',
              onClick: () => this.hooks.onHistory(),
            })
          : null,
        b.user.signedIn
          ? h('button', {
              class: 'link-btn',
              text: 'My data',
              onClick: () => this.hooks.onPrivacy(),
            })
          : null
      )
    );
    page.append(left, right, foot);
    replace(this.root, top, h('div', { class: 'scroll' }, page));
  }

  private archiveCard(b: BootstrapResponse): HTMLElement {
    const c = b.community;
    return h(
      'div',
      { class: 'card archive-banner' },
      h('p', {
        class: 'eyebrow',
        text: `Final report · ${formatShortDay(b.day.dayKey)}`,
      }),
      h('h1', { class: 'title', text: 'This route has closed' }),
      h('p', {
        class: 'lede',
        text: c.final
          ? 'These totals are frozen. Old posts never join a live queue.'
          : 'Totals are being finalized.',
      }),
      h(
        'div',
        { class: 'stats' },
        h(
          'div',
          { class: 'stat' },
          h('b', { text: String(c.uniqueCompletedHops) }),
          h('span', { text: 'safe handoffs' })
        ),
        h(
          'div',
          { class: 'stat' },
          h('b', { text: String(c.deliveredChains) }),
          h('span', { text: 'delivered' })
        ),
        h(
          'div',
          { class: 'stat' },
          h('b', { text: String(c.longestChain) }),
          h('span', { text: 'longest chain' })
        )
      )
    );
  }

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
      return h(
        'article',
        { class: 'card status', attrs: { 'aria-live': 'polite' } },
        h(
          'div',
          {
            class: `status-icon ${copy?.tone === 'ok' ? '' : copy?.tone === 'bad' ? 'bad' : 'wait'}`,
          },
          icon(copy?.icon ?? 'route')
        ),
        h(
          'div',
          {},
          h('p', {
            class: 'eyebrow',
            text: changed
              ? 'New since your last visit'
              : `You were safe hand #${journey.myHopNumber ?? '?'}`,
          }),
          h('h2', { text: copy?.title ?? 'Your parcel is on its way' }),
          h('p', { text: copy?.detail ?? '' })
        ),
        button(
          'View its journey',
          'teal',
          () => this.hooks.onJourney(journey.chainId),
          { icon: 'route', class: 'btn-wide' }
        )
      );
    }
    if (p.status === 'ENDED' && p.reservation) {
      const reason = p.reservation.endedReason;
      const caught = p.reservation.receipt !== null;
      return h(
        'article',
        { class: 'card status' },
        h(
          'div',
          { class: 'status-icon wait' },
          icon(reason === 'ATTEMPTS' ? 'practice' : 'clock')
        ),
        h(
          'div',
          {},
          h('p', { class: 'eyebrow', text: "Today's reservation" }),
          h('h2', {
            text:
              reason === 'ATTEMPTS'
                ? 'All three tries are used'
                : reason === 'WITHDRAWN'
                  ? 'That parcel was withdrawn'
                  : caught
                    ? 'Not sent before the reservation ended'
                    : 'Your reservation ended',
          }),
          h('p', {
            text: p.replacementAllowed
              ? 'A moderator withdrew the parcel. You can reserve a replacement.'
              : 'This catch is practice now. Another player may already have the parcel.',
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
    const big = (
      text: string,
      fn: () => void,
      kind: 'primary' | 'teal' = 'primary'
    ) =>
      button(text, kind === 'teal' ? 'secondary' : 'primary', fn, {
        class: `btn-big btn-wide ${kind === 'teal' ? 'btn-teal' : ''}`,
      });
    const training = button(
      'Training parcel',
      'secondary',
      () => this.hooks.onTraining(),
      { icon: 'practice' }
    );
    const note = (text: string) => h('p', { class: 'cta-note', text });

    if (archive || b.post.state === 'REMOVED') {
      block.append(
        big("Practice this day's parcel", () => this.hooks.onPractice())
      );
      if (b.post.canonicalUrl && archive) {
        block.append(
          button(
            "Open today's post",
            'secondary',
            () => this.hooks.onOpenToday(),
            { icon: 'calendar', class: 'btn-wide' }
          )
        );
      } else if (archive) {
        block.append(note("Today's route is being prepared."));
      }
      block.append(h('div', { class: 'row' }, training));
      return block;
    }
    if (!b.user.signedIn) {
      block.append(
        big("Practice today's parcel", () => this.hooks.onPractice()),
        note(
          'Sign in to Reddit to join the persistent relay. Practice never becomes an official record.'
        ),
        h(
          'div',
          { class: 'row' },
          training,
          button('How to play', 'secondary', () => this.hooks.onHowTo(), {
            icon: 'help',
          })
        )
      );
      return block;
    }
    const phase = b.day.phase;
    const res = p?.reservation;
    const live = res && (res.status === 'ACTIVE' || res.status === 'CAUGHT');
    if (live) {
      block.append(
        big(
          res.status === 'CAUGHT'
            ? 'Choose its next launch'
            : 'Resume your parcel',
          () => this.hooks.onCatch()
        ),
        note(
          `${plural(res.attemptsLeft, 'try', 'tries')} left · reservation ends in ${formatCountdown(Date.parse(res.expiresAt) - serverNow())}`
        )
      );
      return block;
    }
    if (p?.status === 'COMPLETED') {
      block.append(
        h(
          'div',
          { class: 'row' },
          button(
            'Try the catch again',
            'secondary',
            () => this.hooks.onReplay(),
            { icon: 'practice' }
          ),
          training
        ),
        h(
          'div',
          { class: 'row' },
          button('Share', 'ghost', () => this.hooks.onShare(), {
            icon: 'share',
            attrs: {
              style:
                'color:var(--cream);box-shadow:inset 0 0 0 2px rgba(255,244,216,.3)',
            },
          })
        )
      );
      return block;
    }
    const eligible = !p || p.status === 'NOT_STARTED' || p.replacementAllowed;
    if (eligible && phase === 'OPEN' && !b.paused.gameplay) {
      block.append(
        big("Catch today's parcel", () => this.hooks.onCatch()),
        note(
          '3 tries on one parcel · a 3-minute reservation · then send it on'
        ),
        h(
          'div',
          { class: 'row' },
          training,
          button('How to play', 'secondary', () => this.hooks.onHowTo(), {
            icon: 'help',
          })
        )
      );
      return block;
    }
    const why = b.paused.gameplay
      ? 'Moderators paused the relay for a moment. Practice stays open.'
      : phase === 'CLOSING'
        ? 'New reservations stop 90 seconds before the daily reset.'
        : phase === 'PREPARING'
          ? "Today's route is being prepared."
          : phase === 'CLOSED'
            ? "Today's route has closed."
            : 'Your official turn for today is done.';
    block.append(
      big('Try the catch again', () =>
        res?.incoming ? this.hooks.onReplay() : this.hooks.onPractice()
      ),
      note(why),
      h('div', { class: 'row' }, training)
    );
    return block;
  }

  /** Three steps for newcomers: catch, send, come back. */
  private stepsCard(): HTMLElement {
    const step = (
      n: number,
      glyph: Parameters<typeof icon>[0],
      title: string,
      text: string
    ) =>
      h(
        'li',
        { class: 'step' },
        h(
          'span',
          { class: 'step-icon' },
          icon(glyph),
          h('b', { text: String(n) })
        ),
        h('div', {}, h('strong', { text: title }), h('p', { text }))
      );
    return h(
      'article',
      { class: 'card' },
      h('p', { class: 'eyebrow', text: 'How the relay works' }),
      h(
        'ol',
        { class: 'steps' },
        step(
          1,
          'parcel',
          'Catch',
          'Place the net and pick soft or firm. Three tries on one parcel.'
        ),
        step(
          2,
          'send',
          'Send it on',
          'Choose one of nine certified launches for the next player.'
        ),
        step(
          3,
          'route',
          'Come back',
          'Watch your stamp travel. Twelve safe hands deliver it.'
        )
      )
    );
  }

  private recapCard(b: BootstrapResponse): HTMLElement | null {
    const y = b.yesterday;
    if (!y || local.dismissedRecap() === y.dayKey) return null;
    const card = h('article', { class: 'card recap', label: 'Yesterday' });
    const text = y.withdrawn
      ? 'Yesterday’s journey was withdrawn.'
      : y.hopNumber
        ? `Yesterday: you were hand #${y.hopNumber}; your parcel reached ${plural(y.finalHops, 'safe hand')}${y.delivered ? ' and was delivered' : ''}.`
        : 'Yesterday you tried but did not send a parcel.';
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
      h('p', { class: 'eyebrow', text: `Yesterday · ${y.title}` }),
      h('p', { attrs: { style: 'margin:6px 36px 0 0;font-weight:700' }, text })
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
      h('p', { class: 'eyebrow', text: 'Your week' }),
      h('p', {
        attrs: { style: 'margin:4px 0 0;font-weight:700' },
        text: `${plural(sent, 'parcel')} sent in the last seven days`,
      }),
      h('div', { class: 'passport' }, ...days)
    );
  }
}
