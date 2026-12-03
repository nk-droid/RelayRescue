import {
  REPORT_REASONS,
  STAMP_STYLES,
  STAMP_UNLOCKS,
  type AdminStatus,
  type Profile,
  type ReportReason,
} from '../../shared/api.ts';
import { formatShortDay } from '../../shared/dates.ts';
import { api, ApiError, track } from '../api.ts';
import { STAMP_NAMES } from '../art/motifs.ts';
import { copyText, toast } from '../platform.ts';
import { settings, updateSettings, type Settings } from '../state/settings.ts';
import { stampImg } from './art.ts';
import { button, h, icon, img, plural, replace } from './dom.ts';
import { errorCopy } from './errors.ts';
import { openModal } from './modal.ts';

/** Secondary panels: rules, settings, sharing, privacy, reports, moderation. */

const toggle = (
  label: string,
  help: string,
  on: boolean,
  change: (v: boolean) => void
): HTMLElement => {
  const t = h('button', {
    class: 'toggle',
    role: 'switch',
    label,
    attrs: { 'aria-checked': String(on) },
    onClick: () => {
      const next = t.getAttribute('aria-checked') !== 'true';
      t.setAttribute('aria-checked', String(next));
      change(next);
    },
  });
  return h(
    'label',
    { class: 'field' },
    h('span', {}, label, h('small', { text: help })),
    t
  );
};

export const openHowTo = (): void => {
  openModal(
    'How to play',
    h('p', {
      text: 'Catch what someone sent. Give the next person a fair chance.',
    }),
    img(
      '/assets/net-diagram.svg',
      'A soft net sags deep to stop the parcel; a firm net stops it fast with a jolt.',
      'diagram'
    ),
    h('h3', { text: '1. Catch' }),
    h('p', {
      text: 'Drag the round handle (or use the arrow keys) to place the net, set soft or firm tension with the slider (or [ and ]), then press Ready (Space). You can keep steering while it flies.',
    }),
    h('p', {
      text: 'A soft net needs room to stop a parcel and can bottom out; a firm net stops it quickly but can jolt it too hard. Catch near the middle so it does not slide off.',
    }),
    h('h3', { text: '2. Send it on' }),
    h('p', {
      text: 'A safe catch is saved, but it only becomes your stamp when you choose one of nine certified launches and press Send. That launch is exactly how the next player’s parcel will fly.',
    }),
    h('h3', { text: '3. Come back' }),
    h('p', {
      text: 'Your journey shows whether the next receiver is pending, has it reserved, or caught it. Twelve safe hands deliver the parcel. Everything resets at 00:00 UTC.',
    }),
    h('h3', { text: 'Fair play' }),
    h('p', {
      text: 'One reservation per account per day, with three tries on the same parcel and a three-minute lease. Every official catch is replayed and verified on the server. Practice is unlimited and never counts.',
    })
  );
};

export const openSettings = (
  profile: Profile | null,
  onChange: (s: Settings) => void,
  onProfile: (p: Profile) => void
): void => {
  const s = settings();
  const motion = h('div', {
    class: 'seg',
    role: 'radiogroup',
    label: 'Motion',
  });
  for (const [value, label] of [
    ['system', 'Device'],
    ['reduced', 'Reduced'],
    ['full', 'Full'],
  ] as const) {
    motion.append(
      h('button', {
        text: label,
        role: 'radio',
        attrs: { 'aria-checked': String(s.motion === value) },
        onClick: (e) => {
          motion
            .querySelectorAll('button')
            .forEach((b) => b.setAttribute('aria-checked', 'false'));
          (e.currentTarget as HTMLElement).setAttribute('aria-checked', 'true');
          updateSettings({ motion: value });
          onChange(settings());
        },
      })
    );
  }
  const styles = h('div', {
    class: 'styles',
    role: 'radiogroup',
    label: 'Stamp design',
  });
  if (profile) {
    STAMP_STYLES.forEach((style, i) => {
      const earned = profile.earnedStyles.includes(style);
      const b = h(
        'button',
        {
          role: 'radio',
          label: earned
            ? `${STAMP_NAMES[style]} stamp`
            : `${STAMP_NAMES[style]} stamp, unlocks after ${plural(STAMP_UNLOCKS[i] ?? 0, 'sent parcel')}`,
          disabled: !earned,
          attrs: { 'aria-checked': String(profile.stampStyleId === style) },
          onClick: async () => {
            try {
              const next = await api.profile({ stampStyleId: style });
              styles
                .querySelectorAll('button')
                .forEach((x) => x.setAttribute('aria-checked', 'false'));
              b.setAttribute('aria-checked', 'true');
              onProfile(next);
            } catch {
              toast('Could not change the stamp design');
            }
          },
        },
        stampImg(style),
        earned ? null : icon('lock')
      );
      styles.append(b);
    });
  }
  openModal(
    'Settings',
    toggle('Sound', 'Synthesized effects; never the only cue', s.sound, (v) => {
      updateSettings({ sound: v });
      onChange(settings());
    }),
    h(
      'div',
      { class: 'field' },
      h(
        'span',
        {},
        'Motion',
        h('small', {
          text: 'Reduced swaps shakes and sparkles for short fades',
        })
      ),
      motion
    ),
    toggle('High contrast', 'Stronger outlines and text', s.contrast, (v) => {
      updateSettings({ contrast: v });
      onChange(settings());
    }),
    profile
      ? toggle(
          'Show my username on stamps',
          'Off by default: stamps are anonymous',
          profile.showName,
          async (v) => {
            try {
              onProfile(await api.profile({ showName: v }));
            } catch {
              toast('Could not save that');
            }
          }
        )
      : null,
    profile ? h('h3', { text: 'Stamp design' }) : null,
    profile
      ? h('p', {
          text: `Earned by sending parcels: ${plural(profile.hopsTotal, 'sent parcel')} so far. Designs are cosmetic only.`,
        })
      : null,
    profile ? styles : null
  );
};

/** RR-POST-011: a preview with selectable text; it never claims to update. */
export const openShare = (text: string, url: string | null): void => {
  track('share_previewed', 'result');
  const full = `${text}${url ? `\n${url}` : ''}`;
  const area = h('textarea', {
    class: 'share-box',
    attrs: { readonly: 'true', 'aria-label': 'Share text' },
  });
  area.value = `${full}\n(as of ${new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })})`;
  openModal(
    'Share your delivery',
    h('p', {
      text: 'Spoiler-light: no exact trajectories. Copying never posts anything for you.',
    }),
    area,
    button(
      'Copy text',
      'primary',
      async () => {
        const ok = await copyText(area.value);
        if (ok) toast('Copied');
        else {
          area.focus();
          area.select();
          toast('Select the text to copy it');
        }
      },
      { class: 'btn-wide', icon: 'share' }
    )
  );
};

export const openReport = (contentId: string): void => {
  const m = openModal(
    'Report this journey',
    h('p', {
      text: 'Moderators see the reason and the journey reference. There is no free text.',
    }),
    h(
      'div',
      { class: 'reasons' },
      ...REPORT_REASONS.map((reason) =>
        button(
          {
            'offensive-name': 'An offensive name on a stamp',
            exploit: 'Looks like an exploit or cheating',
            'broken-parcel': 'The parcel seems broken or impossible',
            spam: 'Spam or abuse',
            other: 'Something else',
          }[reason],
          'secondary',
          async () => {
            try {
              await api.report(contentId, reason as ReportReason);
              toast('Thanks. Moderators will take a look.');
              m.close();
            } catch (e) {
              toast(
                errorCopy(e instanceof ApiError ? e.code : 'NETWORK').title
              );
            }
          },
          { class: 'btn-wide' }
        )
      )
    )
  );
};

export const openPrivacy = (onDone: () => void): void => {
  const confirm = (scope: 'contribution' | 'all') => {
    const m = openModal(
      scope === 'all' ? 'Delete all my game data?' : 'Delete my contribution?',
      h('p', {
        text:
          scope === 'all'
            ? 'This removes your stamps, journeys, passport, preferences and today’s eligibility record. Any chain you were part of is withdrawn for everyone. This cannot be undone.'
            : 'This removes your stamps and choices and withdraws the chains they were part of. Today’s allowance stays used. This cannot be undone.',
      }),
      h(
        'div',
        { class: 'row' },
        button(
          'Delete',
          'danger',
          async (e) => {
            (e.currentTarget as HTMLButtonElement).disabled = true;
            try {
              await api.deleteData(scope);
              toast('Deleted');
              m.close();
              onDone();
            } catch (err) {
              toast(
                errorCopy(err instanceof ApiError ? err.code : 'NETWORK').title
              );
            }
          },
          { icon: 'trash' }
        ),
        button('Keep it', 'secondary', () => m.close())
      )
    );
  };
  openModal(
    'My data',
    h('p', {
      text: 'Relay Rescue stores only what it needs: your daily eligibility, your stamps and journeys for up to 30 days, and your preferences. Stamps are anonymous unless you choose to show your name. Eligibility limits work only while records are kept; they cannot stop alternate accounts.',
    }),
    button(
      'Delete my contribution',
      'secondary',
      () => confirm('contribution'),
      { class: 'btn-wide', icon: 'trash' }
    ),
    button('Delete all my game data', 'danger', () => confirm('all'), {
      class: 'btn-wide',
      icon: 'trash',
    })
  );
};

export const openHistory = async (): Promise<void> => {
  const list = h(
    'ul',
    { class: 'list' },
    h('li', { class: 'dots', text: 'Loading' })
  );
  openModal('My week', list);
  try {
    const { days } = await api.history();
    replace(
      list,
      ...(days.length
        ? days.map((d) =>
            h(
              'li',
              {},
              h('b', { text: `${formatShortDay(d.dayKey)} · ${d.title}` }),
              d.withdrawn
                ? d.hopNumber
                  ? `Historical hand #${d.hopNumber}; journey withdrawn`
                  : 'Withdrawn'
                : d.hopNumber
                  ? `Safe hand #${d.hopNumber}${d.careScore !== null ? ` · care ${d.careScore}` : ''} · route reached ${plural(d.chainLength ?? 0, 'hand')}${d.delivered ? ' · delivered' : ''}`
                  : 'Tried, not sent'
            )
          )
        : [h('li', { text: 'No official rounds in the last seven days yet.' })])
    );
  } catch (e) {
    replace(
      list,
      h('li', {
        text: errorCopy(e instanceof ApiError ? e.code : 'NETWORK').detail,
      })
    );
  }
};

/** The moderator console (Section 9.2); every action is re-checked server-side. */
export const openModerator = async (): Promise<void> => {
  const body = h(
    'div',
    { class: 'mod-grid' },
    h('p', { class: 'dots', text: 'Loading' })
  );
  openModal('Moderator console', body);
  const render = (s: AdminStatus): void => {
    const pub = s.publication;
    const flag = (
      label: string,
      help: string,
      key: 'postingEnabled' | 'postingPaused' | 'gameplayPaused'
    ) =>
      toggle(label, help, s.settings[key], async (v) => {
        try {
          const r = await api.admin.settings({ [key]: v });
          s.settings = r.settings;
          toast('Saved');
        } catch (e) {
          toast(errorCopy(e instanceof ApiError ? e.code : 'NETWORK').title);
        }
      });
    const chainInput = h('input', {
      class: 'input',
      attrs: { placeholder: 'chain-…', 'aria-label': 'Journey id to withdraw' },
    });
    const action = (label: string, fn: () => Promise<unknown>) =>
      button(
        label,
        'secondary',
        async () => {
          try {
            await fn();
            toast('Done');
            void openModerator();
          } catch (e) {
            toast(errorCopy(e instanceof ApiError ? e.code : 'NETWORK').title);
          }
        },
        { class: 'btn-wide' }
      );
    replace(
      body,
      h('p', {
        text: `Today (UTC ${s.today}): “${s.manifest?.title ?? '—'}” · ${s.manifest?.templateId ?? ''} · ${s.manifest?.status ?? ''}`,
      }),
      h('p', { class: 'mono', text: s.manifest?.certificationId ?? '' }),
      h('p', {
        text: `${plural(s.community.uniqueCompletedHops, 'safe handoff')} · ${s.community.deliveredChains} delivered · longest ${s.community.longestChain}`,
      }),
      flag('Daily posting', 'Post a new parcel at 00:00 UTC', 'postingEnabled'),
      flag(
        'Pause posting',
        'Keeps history and rules unchanged',
        'postingPaused'
      ),
      flag('Pause official play', 'Practice stays open', 'gameplayPaused'),
      h('h3', { text: 'Publication' }),
      h('p', {
        text: pub
          ? `Outbox ${pub.state}${pub.observedPostId ? ` → ${pub.observedPostId}` : ''}${pub.lastErrorCode ? ` (${pub.lastErrorCode})` : ''}`
          : 'Nothing prepared yet.',
      }),
      action("Post today's parcel now", () => api.admin.publish()),
      pub?.state === 'NEEDS_REVIEW'
        ? action('Look for the post again', () =>
            api.admin.recover(pub.id, 'RECONCILE')
          )
        : null,
      pub?.state === 'NEEDS_REVIEW'
        ? action('I confirmed no post exists: allow a retry', () =>
            api.admin.recover(pub.id, 'CONFIRM_ABSENT')
          )
        : null,
      ...(pub?.candidates ?? []).map((id) =>
        action(`Bind ${id} as canonical`, () =>
          api.admin.recover(pub?.id ?? '', 'BIND', id)
        )
      ),
      h('h3', { text: 'Withdraw a journey' }),
      chainInput,
      action('Withdraw it', () => api.admin.withdraw(chainInput.value.trim())),
      s.manifest
        ? action('Retire this content from future days', () =>
            api.admin.settings({
              disabledTemplates: [
                ...new Set([
                  ...s.settings.disabledTemplates,
                  s.manifest?.templateId ?? '',
                ]),
              ],
            })
          )
        : null,
      h('h3', { text: "Today's counters" }),
      h(
        'ul',
        { class: 'list' },
        ...(Object.keys(s.metrics).length
          ? Object.entries(s.metrics)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 10)
              .map(([k, v]) => h('li', { class: 'mono', text: `${k} · ${v}` }))
          : [h('li', { text: 'No events yet today.' })])
      ),
      h('h3', { text: 'Reports' }),
      h(
        'ul',
        { class: 'list' },
        ...(s.reports.length
          ? s.reports.map((r) =>
              h(
                'li',
                {},
                h('b', { text: r.reason }),
                h('span', {
                  class: 'mono',
                  text: `${r.contentId} · ${r.at.slice(11, 16)}`,
                })
              )
            )
          : [h('li', { text: 'No reports.' })])
      ),
      h('h3', { text: 'Recent operations' }),
      h(
        'ul',
        { class: 'list' },
        ...s.ops.slice(0, 8).map((o) =>
          h('li', {
            class: 'mono',
            text: `${o.at.slice(11, 19)} ${o.event} ${o.detail}`,
          })
        )
      )
    );
  };
  try {
    render(await api.admin.status());
  } catch (e) {
    replace(
      body,
      h('p', {
        text: errorCopy(e instanceof ApiError ? e.code : 'NETWORK').detail,
      })
    );
  }
};
