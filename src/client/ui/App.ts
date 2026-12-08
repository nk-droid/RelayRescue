import type { BootstrapResponse } from '../../shared/api.ts';
import { TRAINING, trainingSetup } from '../../shared/content/training.ts';
import type { CatchSetup } from '../../shared/core/types.ts';
import { formatDay } from '../../shared/dates.ts';
import type { DailyManifest } from '../../shared/manifest.ts';
import { api, ApiError, newKey, track, withRetry } from '../api.ts';
import { setSound, unlockAudio } from '../audio.ts';
import { local } from '../state/local.ts';
import {
  onSettings,
  reducedMotion,
  settings,
  updateSettings,
  type Settings,
} from '../state/settings.ts';
import { openUrl, toast } from '../platform.ts';
import { button, h, icon, img, replace } from './dom.ts';
import { errorCopy } from './errors.ts';
import { Home } from './Home.ts';
import { Journey } from './Journey.ts';
import { openModal } from './modal.ts';
import {
  openHistory,
  openHowTo,
  openModerator,
  openPrivacy,
  openReport,
  openSettings,
} from './panels.ts';
import { Play, setupFrom } from './Play.ts';

export type Route = 'home' | 'journey';

/** Decides which screen shows and moves sessions between them. */
export class App {
  private readonly root: HTMLElement;
  private readonly cover = h('div', { class: 'cover', role: 'status' });
  private readonly home: Home;
  private readonly play: Play;
  private readonly journey: Journey;
  private boot: BootstrapResponse | null = null;
  private training = 0;

  constructor(root: HTMLElement) {
    this.root = root;
    this.home = new Home({
      onCatch: () => void this.catchToday(),
      onTraining: () => void this.startTraining(),
      onPractice: () => void this.startPractice(),
      onReplay: () => void this.replayOwn(),
      onJourney: (id) => void this.showJourney(id),
      onHowTo: openHowTo,
      onSettings: () => this.openSettings(),
      onSound: () => this.toggleSound(),
      onHistory: () => void openHistory(),
      onPrivacy: () => openPrivacy(() => void this.showHome()),
      onModerator: () => void openModerator(),
      onDiscuss: () =>
        this.boot?.post.canonicalUrl && openUrl(this.boot.post.canonicalUrl),
      onOpenToday: () =>
        this.boot?.post.canonicalUrl && openUrl(this.boot.post.canonicalUrl),
      onShare: (btn) => void this.shareResult(btn),
    });
    this.play = new Play({
      loadHost: async () => {
        const { BoardHost } = await import('../board/host.ts');
        const frame = this.play.root.querySelector<HTMLElement>('.stage');
        if (!frame) throw new Error('No stage');
        return new BoardHost(frame);
      },
      onExit: () => void this.showHome(),
      onJourney: (id) => void this.showJourney(id),
      onCatchToday: () => void this.catchToday(true),
      onTraining: () => void this.startTraining(),
      onReplay: (setup, manifest, stamps) =>
        void this.startReplay(setup, manifest, stamps),
      onShare: (btn, dayKey) => void this.shareResult(btn, dayKey),
      onSound: () => this.toggleSound(),
      onExpired: () => void this.refresh().catch(() => undefined),
    });
    this.journey = new Journey({
      onBack: () => void this.showHome(),
      onReport: (id) => openReport(id),
      onPractice: () => void this.startTraining(),
    });
    this.home.root.hidden = true;
    root.append(this.home.root, this.play.root, this.journey.root, this.cover);
    const unlock = (): void => unlockAudio();
    document.addEventListener('pointerdown', unlock, { once: true });
    document.addEventListener('keydown', unlock, { once: true });
    onSettings((s) => this.applySettings(s));
    this.applySettings(settings());
  }

  private applySettings(s: Settings): void {
    this.root.classList.toggle('reduced', reducedMotion());
    this.root.classList.toggle('hc', s.contrast);
    setSound(s.sound);
    this.home.setSound(s.sound);
    this.play.setSound(s.sound);
  }

  private toggleSound(): void {
    unlockAudio();
    updateSettings({ sound: !settings().sound });
  }

  private openSettings(): void {
    openSettings(
      this.boot?.profile ?? null,
      (s) => this.applySettings(s),
      (p) => {
        if (this.boot) this.boot = { ...this.boot, profile: p };
      }
    );
  }

  private busy(text: string): void {
    replace(
      this.cover,
      img('/assets/workshop.svg', ''),
      h('p', { class: 'dots', text })
    );
    this.cover.hidden = false;
  }

  private ready(): void {
    this.cover.hidden = true;
  }

  private async refresh(): Promise<BootstrapResponse> {
    this.boot = await withRetry(() => api.bootstrap());
    return this.boot;
  }

  async launch(route: Route): Promise<void> {
    this.busy('Opening the workshop');
    try {
      await this.refresh();
    } catch (e) {
      this.offline(e);
      return;
    }
    this.ready();
    track('expanded_opened', route === 'journey' ? 'journey' : 'home');
    if (
      this.boot?.yesterday &&
      local.dismissedRecap() !== this.boot.yesterday.dayKey
    ) {
      track(
        'next_day_recap_viewed',
        this.boot.yesterday.hopNumber ? 'sent' : 'tried'
      );
    }
    const pending = local.pendingSend();
    const res = this.boot?.personal?.reservation;
    if (
      pending &&
      res &&
      res.status === 'CAUGHT' &&
      res.receipt?.id === pending.receiptId &&
      this.boot?.day.manifest
    ) {
      await this.openOfficial(this.boot.day.manifest, res, 'checking');
    } else {
      if (pending) local.setPendingSend(null);
      const chain = this.boot?.personal?.journey?.chainId;
      if (route === 'journey' && chain) await this.showJourney(chain);
      else await this.showHome(false);
    }
    window.setTimeout(
      () => void this.play.prepare().catch(() => undefined),
      400
    );
  }

  /** Loading failed: keep a usable fallback (Section 9.2). */
  private offline(e: unknown): void {
    const copy = errorCopy(e instanceof ApiError ? e.code : 'NETWORK');
    replace(
      this.cover,
      img('/assets/parcel-lost.svg', ''),
      h('p', { class: 'cover-title', text: copy.title }),
      h(
        'p',
        { class: 'cta-chip' },
        icon('parcel'),
        h('span', { text: 'Training works offline' })
      ),
      h('span', {
        class: 'sr-only',
        text: 'The relay will be here when the connection returns.',
      }),
      h(
        'div',
        { class: 'row', attrs: { style: 'max-width:360px;width:100%' } },
        button('Try again', 'primary', () => void this.launch('home'), {
          icon: 'refresh',
        }),
        button(
          'Training',
          'secondary',
          () => {
            this.ready();
            void this.startTraining();
          },
          { icon: 'practice', label: 'Try a training parcel' }
        )
      )
    );
    this.cover.hidden = false;
  }

  private hideAll(): void {
    this.home.hide();
    this.play.hide();
    this.journey.hide();
  }

  async showHome(reload = true): Promise<void> {
    if (reload) {
      try {
        await this.refresh();
      } catch {
        // Show the last known state; the next action will retry.
      }
    }
    const b = this.boot;
    if (!b) return;
    this.hideAll();
    this.home.show(b);
  }

  private async showJourney(chainId: string): Promise<void> {
    this.hideAll();
    await this.journey.show(
      chainId,
      this.boot?.day.manifest?.material.id ?? 'padded'
    );
  }

  private async openOfficial(
    manifest: DailyManifest,
    reservation: NonNullable<
      NonNullable<BootstrapResponse['personal']>['reservation']
    >,
    resumeAt?: 'outgoing' | 'abandon' | 'checking'
  ): Promise<void> {
    this.hideAll();
    await this.play.open(
      {
        kind: 'official',
        manifest,
        reservation,
        stampStyle: this.boot?.profile?.stampStyleId ?? 'swallow',
      },
      resumeAt
    );
  }

  /** Join today's relay, or resume the reservation already held. */
  private async catchToday(skipTutorialOffer = false): Promise<void> {
    unlockAudio();
    let b: BootstrapResponse;
    try {
      b = await this.refresh();
    } catch (e) {
      toast(errorCopy(e instanceof ApiError ? e.code : 'NETWORK').title);
      return;
    }
    const manifest = b.day.manifest;
    if (!manifest) return;
    if (!b.user.signedIn) {
      openModal(
        'Sign in to join the relay',
        h(
          'div',
          { class: 'chips-row' },
          h(
            'span',
            { class: 'kind-chip' },
            icon('person'),
            'One parcel a day each'
          ),
          h(
            'span',
            { class: 'kind-chip' },
            icon('practice'),
            'Practice is free'
          )
        ),
        h('p', {
          class: 'sr-only',
          text: 'The relay needs a Reddit account so each player gets one parcel a day. Practice works without signing in and never becomes an official record.',
        }),
        button(
          "Practice today's parcel",
          'primary',
          () => {
            document.querySelector<HTMLElement>('.modal .close')?.click();
            void this.startPractice();
          },
          { class: 'btn-wide', icon: 'practice' }
        )
      );
      return;
    }
    const res = b.personal?.reservation;
    if (res && (res.status === 'ACTIVE' || res.status === 'CAUGHT')) {
      await this.openOfficial(
        manifest,
        res,
        res.status === 'CAUGHT'
          ? 'outgoing'
          : res.activeAttempt
            ? 'abandon'
            : undefined
      );
      return;
    }
    if (!skipTutorialOffer && !local.tutorialDone()) {
      const m = openModal(
        'First time here?',
        h(
          'div',
          { class: 'chips-row' },
          h('span', { class: 'kind-chip' }, icon('clock'), '10 seconds'),
          h(
            'span',
            { class: 'kind-chip' },
            icon('shield'),
            'Uses no official try'
          )
        ),
        h('p', {
          class: 'sr-only',
          text: 'Try a 10-second training catch first. It never uses one of your official tries.',
        }),
        h(
          'div',
          { class: 'row' },
          button(
            'Train first',
            'primary',
            () => {
              m.close();
              void this.startTraining(true);
            },
            { icon: 'practice', label: 'Train first with a training catch' }
          ),
          button(
            'Skip',
            'secondary',
            () => {
              m.close();
              local.setTutorialDone();
              void this.catchToday(true);
            },
            { icon: 'right', label: "Skip to today's parcel" }
          )
        )
      );
      return;
    }
    this.busy('Reserving your parcel');
    try {
      const r = await withRetry(() => api.reserve(newKey()));
      this.ready();
      await this.openOfficial(manifest, r.reservation);
    } catch (e) {
      this.ready();
      const code = e instanceof ApiError ? e.code : 'NETWORK';
      const copy = errorCopy(code);
      openModal(
        copy.title,
        h(
          'p',
          { class: 'cta-chip' },
          icon(copy.icon),
          h('span', { text: copy.detail })
        )
      );
      await this.showHome();
    }
  }

  private async startTraining(tutorial = !local.tutorialDone()): Promise<void> {
    unlockAudio();
    const parcel = TRAINING[this.training % TRAINING.length];
    if (!parcel) return;
    this.training += 1;
    this.hideAll();
    await this.play.open({
      kind: 'training',
      parcel,
      setup: trainingSetup(parcel),
      tutorial,
    });
  }

  /** Seeded local practice on the day's own first parcel (logged out, archive). */
  private async startPractice(): Promise<void> {
    const m = this.boot?.day.manifest;
    if (!m) return this.startTraining(false);
    const launch =
      m.launches.find((l) => l.id === m.seedChoiceId) ?? m.launches[0];
    if (!launch) return this.startTraining(false);
    this.hideAll();
    await this.play.open({
      kind: 'practice',
      manifest: m,
      setup: setupFrom(m, launch.incoming),
      label:
        this.boot?.post.mode === 'archive'
          ? `Practice · ${formatDay(m.dayKey)}`
          : "Practice · today's first parcel",
      stamps: [],
      challengeId: `${m.manifestId}:${launch.id}`,
    });
  }

  /** "Try the catch again": the same incoming challenge, as practice. */
  private async replayOwn(): Promise<void> {
    const b = this.boot;
    const res = b?.personal?.reservation;
    const m = b?.day.manifest;
    if (!m || !res?.incoming) {
      toast('Replay unavailable');
      return this.startTraining(false);
    }
    await this.startReplay(
      setupFrom(m, res.incoming),
      m,
      res.incomingStamps.map((s) => s.styleId)
    );
  }

  private async startReplay(
    setup: CatchSetup,
    manifest: DailyManifest | null,
    stamps: string[]
  ): Promise<void> {
    this.hideAll();
    await this.play.open({
      kind: 'practice',
      manifest,
      setup,
      label: 'Try the catch again',
      stamps,
      challengeId: `${manifest?.manifestId ?? 'replay'}:${setup.incoming.x0}:${setup.incoming.vx0}:${setup.incoming.vy0}`,
    });
  }

  private async shareResult(
    btn: HTMLButtonElement,
    dayKey?: string
  ): Promise<void> {
    if (btn.disabled) return;
    btn.disabled = true;
    const label = btn.querySelector('span:last-child');
    const prev = label?.textContent ?? 'Share';
    if (label) label.textContent = 'Posting…';
    try {
      await api.share(dayKey ?? this.boot?.day.dayKey);
      toast('Posted to thread');
      if (label) label.textContent = 'Shared!';
    } catch (error) {
      if (error instanceof ApiError && error.code === 'IDEMPOTENCY_CONFLICT') {
        toast('Already shared on this thread');
        if (label) label.textContent = 'Shared!';
        return;
      }
      toast(errorCopy(error instanceof ApiError ? error.code : 'NETWORK').title);
      btn.disabled = false;
      if (label) label.textContent = prev;
    }
  }
}
