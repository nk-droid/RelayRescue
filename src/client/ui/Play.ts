import type {
  ReceiptView,
  ReservationView,
  SendResponse,
  StampStyle,
} from '../../shared/api.ts';
import { clearances } from '../../shared/core/absorber.ts';
import { HOPS_TO_DELIVER, TENSION_MAX } from '../../shared/core/constants.ts';
import { FlightRun, type Controls } from '../../shared/core/flight.ts';
import { clamp } from '../../shared/core/quantize.ts';
import type {
  CatchOutcome,
  CatchResult,
  CatchSetup,
  IncomingVector,
  MissSide,
} from '../../shared/core/types.ts';
import type { TrainingParcel } from '../../shared/content/training.ts';
import {
  ANGLE_NAMES,
  POWER_NAMES,
  launchId,
  type DailyManifest,
} from '../../shared/manifest.ts';
import { api, ApiError, newKey, serverNow, track, withRetry } from '../api.ts';
import { sfx, unlockAudio } from '../audio.ts';
import type { BoardHost } from '../board/host.ts';
import { local } from '../state/local.ts';
import { reducedMotion } from '../state/settings.ts';
import { scoreRing } from './art.ts';
import { LeaseRing, parcelBadge, stampTrack, tryPips } from './kit.ts';
import type { IconName } from './icons.ts';
import { stampRow } from './portraits.ts';
import {
  button,
  h,
  icon,
  iconButton,
  pill,
  plural,
  replace,
  tab,
} from './dom.ts';
import { errorCopy } from './errors.ts';
import { receiverCopy, tensionWord, verdictFor } from './text.ts';

/** What a play session is about. Only `official` ever talks to the relay. */
export type PlaySession =
  | {
      kind: 'official';
      manifest: DailyManifest;
      reservation: ReservationView;
      stampStyle: string;
    }
  | {
      kind: 'practice';
      manifest: DailyManifest | null;
      setup: CatchSetup;
      label: string;
      stamps: string[];
      challengeId: string;
    }
  | {
      kind: 'training';
      parcel: TrainingParcel;
      setup: CatchSetup;
      tutorial: boolean;
    };

export type PlayHooks = {
  loadHost: () => Promise<BoardHost>;
  onExit: () => void;
  onJourney: (chainId: string) => void;
  onCatchToday: () => void;
  onTraining: () => void;
  onReplay: (
    setup: CatchSetup,
    manifest: DailyManifest | null,
    stamps: string[]
  ) => void;
  onShare: (btn: HTMLButtonElement, dayKey?: string) => void;
  onSound: () => void;
  onExpired: () => void;
};

type Phase =
  | 'loading'
  | 'preflight'
  | 'starting'
  | 'flying'
  | 'verifying'
  | 'result'
  | 'outgoing'
  | 'sending'
  | 'checking'
  | 'sent'
  | 'ended';

const HANDLE_DROP = 0.075;

/** The hint chip's glyph for each failure cause. */
const HINT_ICON: Record<CatchResult, IconName> = {
  SAFE: 'check',
  MISS: 'move',
  SIDE_ESCAPE: 'target',
  BOTTOM_OUT: 'up',
  SHOCK: 'netSoft',
};
const KEY_STEP = 0.01;

export const setupFrom = (
  m: DailyManifest,
  incoming: IncomingVector
): CatchSetup => ({
  incoming,
  geometry: m.geometry,
  material: m.material,
  gravity: m.gravity,
  windAx: m.windAx,
});

export class Play {
  readonly root = h('section', {
    class: 'screen play',
    label: 'Catch the parcel',
  });
  private readonly hooks: PlayHooks;
  private readonly titleB = h('b');
  private readonly titleS = h('span');
  private readonly pips = h('div', { class: 'pips', role: 'img' });
  private readonly lease = new LeaseRing('chip dark timer');
  private readonly timer = this.lease.el;
  private readonly tries = h('span', { class: 'tries' });
  private readonly origin = h('span', { class: 'origin' });
  private readonly badgeBox = h('span', { class: 'meta-badge' });
  private readonly meta = h('div', { class: 'play-meta', hidden: true });
  private readonly stage = h('div', {
    class: 'stage',
    label: 'Playfield. Drag the round handle or use the arrow keys.',
  });
  private readonly hint = h('div', { class: 'hint', live: 'polite' });
  private readonly coachBox = h('div', { class: 'coach', hidden: true });
  private readonly windChip = h('span', {
    class: 'chip dark wind-chip',
    hidden: true,
  });
  private readonly sheet = h('div', {
    class: 'sheet',
    hidden: true,
    role: 'dialog',
  });
  private readonly info = h('div', { class: 'side-info' });
  private readonly tabBox = h('div', { class: 'tabbox' });
  private readonly pillsBox = h('div', {
    class: 'stage-pills',
    live: 'polite',
  });
  private readonly topCard = h('div', { class: 'topcard', hidden: true });
  private readonly controlsBox = h('div', { class: 'controls' });
  private readonly handoffBox = h('div', { class: 'handoff', hidden: true });
  private readonly slider = h('input', {
    attrs: {
      type: 'range',
      min: '0',
      max: String(TENSION_MAX),
      step: '1',
      'aria-label': 'Net tension, soft to firm',
    },
  });
  private readonly tensionOut = h('output');
  private readonly readyBtn: HTMLButtonElement;
  private readonly soundBtn: HTMLButtonElement;
  private host: BoardHost | null = null;
  private session: PlaySession | null = null;
  private setup: CatchSetup | null = null;
  private phase: Phase = 'loading';
  private controls: Controls = { x: 0.5, y: 0.34, tension: 8 };
  private run: FlightRun | null = null;
  private spin = 0;
  private attempt: { id: string; nonce: string; expiresAt: string } | null =
    null;
  private reservation: ReservationView | null = null;
  private receipt: ReceiptView | null = null;
  private localOutcome: CatchOutcome | null = null;
  private choice: string | null = null;
  private grabbing = false;
  private grab = { dx: 0, dy: HANDLE_DROP };
  private held = new Set<string>();
  private coachStep = 0;
  private startKey: string | null = null;
  private finishKey: string | null = null;

  constructor(hooks: PlayHooks) {
    this.hooks = hooks;
    this.soundBtn = iconButton('soundOn', 'Sound', () => hooks.onSound());
    this.readyBtn = button('Ready', 'primary', () => void this.ready(), {
      class: 'btn-big',
      icon: 'target',
      attrs: { 'aria-keyshortcuts': 'Space' },
    });
    const soft = h(
      'button',
      {
        class: 'end',
        label: 'Softer ([ key)',
        onClick: () => this.nudgeTension(-1),
      },
      icon('netSoft'),
      h('span', { text: 'Soft' })
    );
    const firm = h(
      'button',
      {
        class: 'end',
        label: 'Firmer (] key)',
        onClick: () => this.nudgeTension(1),
      },
      icon('netFirm'),
      h('span', { text: 'Firm' })
    );
    this.slider.addEventListener('input', () => {
      this.setTension(Number(this.slider.value));
    });
    const pad = h('div', {
      class: 'pad',
      role: 'group',
      label: 'Move the catcher',
    });
    for (const [name, dx, dy, label] of [
      ['left', -1, 0, 'Move left'],
      ['up', 0, 1, 'Move up'],
      ['down', 0, -1, 'Move down'],
      ['right', 1, 0, 'Move right'],
    ] as const) {
      const b = iconButton(name, label, () => this.nudge(dx, dy));
      b.addEventListener('pointerdown', () => this.held.add(name));
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) {
        b.addEventListener(ev, () => this.held.delete(name));
      }
      pad.append(b);
    }
    this.tensionOut.className = 'sr-only';
    this.controlsBox.append(
      h(
        'div',
        { class: 'tension', role: 'group', label: 'Net tension, soft to firm' },
        soft,
        h('div', { class: 'slider' }, this.slider, this.tensionOut),
        firm
      ),
      h('div', { class: 'action-row' }, pad, this.readyBtn)
    );
    this.stage.append(
      h('div', { class: 'stage-top' }, this.tabBox, this.pillsBox),
      this.topCard,
      this.coachBox,
      this.windChip,
      h('div', { class: 'dock' }, this.controlsBox, this.handoffBox, this.sheet)
    );
    this.root.append(
      h(
        'header',
        { class: 'play-top' },
        iconButton('back', 'Back', () => this.exit()),
        h('div', { class: 'play-title' }, this.titleB, this.titleS),
        this.soundBtn,
        this.meta
      ),
      h(
        'div',
        { class: 'play-body' },
        this.stage,
        h('div', { class: 'side' }, h('div', { class: 'card' }, this.info))
      )
    );
    this.meta.append(
      h('span', { class: 'meta-tries' }, this.pips, this.tries),
      this.timer,
      this.origin,
      this.badgeBox
    );
    this.timer.hidden = true;
    this.root.hidden = true;
    this.bindPointer();
    document.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('keyup', (e) =>
      this.held.delete(this.keyName(e.key) ?? '')
    );
    document.addEventListener('visibilitychange', () => this.onVisibility());
    window.setInterval(() => this.tickTimer(), 250);
  }

  /** The numbered felt tab for one of the four SRS states. */
  private setTab(n: 1 | 2 | 3 | 4): void {
    replace(this.tabBox, tab(n));
  }

  private setPills(...nodes: (Node | null | false)[]): void {
    replace(this.pillsBox, ...nodes);
  }

  /** Origin and prompt pills while the parcel is incoming. */
  private incomingPills(): void {
    const s = this.session;
    const r = this.reservation;
    const origin =
      s?.kind === 'official'
        ? r?.source === 'SYSTEM_SEED'
          ? 'First parcel on this route'
          : 'A stranger sent this'
        : s?.kind === 'training'
          ? 'Training parcel'
          : 'Practice parcel';
    this.setTab(1);
    this.setPills(
      pill(origin, 'cream', 'person'),
      pill('Catch safely', 'yellow', 'target', this.hint)
    );
  }

  /** Which overlay owns the bottom of the playfield. */
  private dockShow(which: 'controls' | 'handoff' | 'sheet' | 'none'): void {
    this.controlsBox.hidden = which !== 'controls';
    this.handoffBox.hidden = which !== 'handoff';
    if (which !== 'sheet') {
      this.sheet.hidden = true;
      replace(this.sheet);
    }
  }

  setSound(on: boolean): void {
    replace(this.soundBtn, icon(on ? 'soundOn' : 'soundOff'));
    this.soundBtn.setAttribute(
      'aria-label',
      on ? 'Sound on. Turn off' : 'Sound off. Turn on'
    );
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  hide(): void {
    this.root.hidden = true;
    this.host?.setActive(false);
  }

  /** Warm the Phaser chunk early so the first round opens quickly. */
  async prepare(): Promise<BoardHost> {
    if (this.host) return this.host;
    this.host = await this.hooks.loadHost();
    return this.host;
  }

  // ------------------------------------------------------------- opening

  async open(
    session: PlaySession,
    resumeAt?: 'outgoing' | 'abandon' | 'checking'
  ): Promise<void> {
    this.session = session;
    this.root.hidden = false;
    this.closeSheet();
    this.phase = 'loading';
    this.hint.textContent = 'Opening…';
    const host = await this.prepare();
    host.setActive(true);
    const room = host.room;
    await room.ready;
    room.reducedMotion = reducedMotion();
    this.reservation = session.kind === 'official' ? session.reservation : null;
    this.receipt = this.reservation?.receipt ?? null;
    this.attempt = null;
    this.choice = null;
    const setup = this.setupOf(session);
    this.setup = setup;
    if (!setup) {
      this.showEnded('WITHDRAWN');
      return;
    }
    const stamps = this.stampsOf(session);
    room.setLook({
      theme:
        session.kind === 'training'
          ? 'workshop'
          : (session.manifest?.themeId ?? 'workshop'),
      material: setup.material.id,
      netWidth: setup.geometry.netWidth,
      radius: setup.geometry.radius,
      incoming: setup.incoming,
      windAx: setup.windAx,
      stamps: stamps as StampStyle[],
    });
    this.dockShow('controls');
    this.topCard.hidden = true;
    room.setInsetBottom(this.controlsBox.getBoundingClientRect().height + 18);
    room.relayout();
    this.windChip.hidden = setup.windAx === 0;
    replace(
      this.windChip,
      icon('wind'),
      setup.windAx > 0 ? 'Breeze →' : '← Breeze'
    );
    this.renderHeader();
    this.renderInfo(session, stamps);
    room.setGhost(
      session.kind === 'training' && session.tutorial
        ? this.ghostOf(session.parcel)
        : null
    );
    room.setCatcherVisible(true);
    room.clearArcs();
    this.setTension(this.controls.tension);
    if (resumeAt === 'outgoing' && this.receipt) {
      this.toPreflight(false);
      room.setParcel(
        { x: this.controls.x, y: this.controls.y + setup.geometry.radius },
        0
      );
      this.showOutgoing();
      return;
    }
    if (resumeAt === 'checking') {
      this.toPreflight(false);
      this.showChecking();
      return;
    }
    this.toPreflight(true);
    if (resumeAt === 'abandon') this.showAbandon();
    if (session.kind === 'training' && session.tutorial) this.coach(1);
  }

  private setupOf(s: PlaySession): CatchSetup | null {
    if (s.kind === 'official') {
      return s.reservation.incoming
        ? setupFrom(s.manifest, s.reservation.incoming)
        : null;
    }
    return s.setup;
  }

  private stampsOf(s: PlaySession): string[] {
    if (s.kind === 'official')
      return s.reservation.incomingStamps.map((x) => x.styleId);
    if (s.kind === 'practice') return s.stamps;
    return [];
  }

  private ghostOf(p: TrainingParcel): {
    x: number;
    y: number;
    tension: number;
  } {
    return {
      x: p.ghost.x1000 / 1000,
      y: p.ghost.y1000 / 1000,
      tension: p.ghost.tensionIndex,
    };
  }

  private renderHeader(): void {
    const s = this.session;
    if (!s) return;
    this.meta.hidden = s.kind !== 'official';
    this.timer.hidden = s.kind !== 'official';
    const m = s.kind === 'training' ? null : s.manifest;
    replace(this.badgeBox, m ? parcelBadge(m.material, 'small') : null);
    if (s.kind === 'official') {
      const r = this.reservation ?? s.reservation;
      this.titleB.textContent = "Today's parcel";
      this.titleS.textContent = `Become safe hand #${r.hopNumber}`;
      this.origin.textContent =
        r.source === 'SYSTEM_SEED'
          ? 'First parcel on this route'
          : `From safe hand #${r.hopNumber - 1}`;
      replace(
        this.pips,
        ...[0, 1, 2].map((i) =>
          h('span', { class: `pip ${i < r.attemptCount ? 'used' : ''}` })
        )
      );
      this.tries.textContent = `${plural(r.attemptsLeft, 'try', 'tries')} left`;
      this.pips.setAttribute('aria-hidden', 'true');
    } else if (s.kind === 'practice') {
      this.titleB.textContent = s.label;
      this.titleS.textContent = 'Practice · never counts';
    } else {
      // "Training parcel: an easy lob" reads as a title and a short tag.
      const tag = s.parcel.name.replace(/^Training parcel:\s*/, '');
      this.titleB.textContent = 'Training';
      this.titleS.textContent = s.tutorial
        ? 'Uses no official try'
        : `${tag.charAt(0).toUpperCase()}${tag.slice(1)} · no official try`;
    }
  }

  /** Desktop side panel: the parcel's journey so far and the controls. */
  private renderInfo(session: PlaySession, stamps: string[]): void {
    const m = session.kind === 'training' ? null : session.manifest;
    const row = stampRow(
      stamps.slice(-12).map((styleId, i) => ({
        number: i + 1,
        styleId,
        mine: false,
        name: null,
      })),
      { next: false }
    );
    const seed =
      session.kind === 'official' &&
      session.reservation.source === 'SYSTEM_SEED';
    replace(
      this.info,
      h('p', { class: 'eyebrow', text: "This parcel's journey" }),
      stamps.length
        ? row
        : h(
            'p',
            { class: 'cta-chip muted' },
            icon('stampEmpty'),
            h('span', {
              text: seed ? 'First parcel on this route' : 'No stamps yet',
            })
          ),
      m ? h('p', { class: 'eyebrow', text: 'Today' }) : null,
      m ? h('b', { class: 'side-title', text: m.title }) : null,
      m ? parcelBadge(m.material) : null,
      m
        ? h(
            'p',
            { class: 'rule-chip' },
            icon('ribbon'),
            h('span', { text: m.rule })
          )
        : null,
      h('p', { class: 'eyebrow', text: 'Keys' }),
      h(
        'ul',
        { class: 'keys' },
        h(
          'li',
          { label: 'Drag the round handle to place the net' },
          h('kbd', { text: 'Drag' }),
          icon('move')
        ),
        h(
          'li',
          { label: 'Arrow keys move the net' },
          h('kbd', { text: '← → ↑ ↓' }),
          icon('move')
        ),
        h(
          'li',
          { label: 'Bracket keys: softer, firmer' },
          h('kbd', { text: '[' }),
          icon('netSoft'),
          h('kbd', { text: ']' }),
          icon('netFirm')
        ),
        h(
          'li',
          { label: 'Space: Ready' },
          h('kbd', { text: 'Space' }),
          icon('target')
        )
      )
    );
  }

  private tickTimer(): void {
    const r = this.reservation;
    if (!r || this.timer.hidden || !this.visible) return;
    const left = Date.parse(r.expiresAt) - serverNow();
    this.lease.set(left, Date.parse(r.expiresAt) - Date.parse(r.createdAt));
    const live = r.status === 'ACTIVE' || r.status === 'CAUGHT';
    if (
      left <= 0 &&
      live &&
      ['preflight', 'result', 'outgoing'].includes(this.phase)
    ) {
      this.reservation = { ...r, status: 'EXPIRED', endedReason: 'LEASE' };
      this.showEnded('LEASE');
    }
  }

  // ------------------------------------------------------------ controls

  private get room() {
    return this.host?.room ?? null;
  }

  private canMove(): boolean {
    return this.phase === 'preflight' || this.phase === 'flying';
  }

  private clampToBounds(x: number, y: number): { x: number; y: number } {
    const g = this.setup?.geometry;
    if (!g) return { x, y };
    return {
      x: Math.round(clamp(x, g.minX, g.maxX) * 1000) / 1000,
      y: Math.round(clamp(y, g.minY, g.maxY) * 1000) / 1000,
    };
  }

  private moveTo(x: number, y: number): void {
    const p = this.clampToBounds(x, y);
    this.controls = { ...this.controls, ...p };
    if (this.phase === 'preflight') this.drawPreflight();
    if (this.coachStep === 1 && this.session?.kind === 'training') {
      const g = this.ghostOf(this.session.parcel);
      if (Math.abs(g.x - p.x) < 0.05 && Math.abs(g.y - p.y) < 0.06)
        this.coach(2);
    }
  }

  private nudge(dx: number, dy: number, step = KEY_STEP * 2): void {
    if (this.phase !== 'preflight') return;
    unlockAudio();
    this.moveTo(this.controls.x + dx * step, this.controls.y + dy * step);
  }

  private setTension(t: number): void {
    const v = Math.round(clamp(t, 0, TENSION_MAX));
    const changed = v !== this.controls.tension;
    this.controls = { ...this.controls, tension: v };
    this.slider.value = String(v);
    this.slider.style.setProperty('--fill', `${(v / TENSION_MAX) * 100}%`);
    this.slider.setAttribute('aria-valuetext', `${tensionWord(v)}, ${v} of 20`);
    this.tensionOut.textContent = `${tensionWord(v)} · ${v}`;
    if (changed) sfx.tension(v);
    if (this.phase === 'preflight') this.drawPreflight();
    if (changed && this.coachStep === 2) this.coach(3);
  }

  private nudgeTension(d: number): void {
    unlockAudio();
    if (this.canMove()) this.setTension(this.controls.tension + d);
  }

  private bindPointer(): void {
    const world = (e: PointerEvent): { x: number; y: number } | null => {
      if (!this.host) return null;
      const rect = this.stage.getBoundingClientRect();
      return this.host.toWorld(e.clientX - rect.left, e.clientY - rect.top);
    };
    this.stage.addEventListener('pointerdown', (e) => {
      // Only the playfield itself drives the catcher, never its overlays.
      if (!this.canMove() || !(e.target instanceof HTMLCanvasElement)) return;
      unlockAudio();
      const w = world(e);
      if (!w) return;
      const shown =
        this.phase === 'flying' && this.run
          ? this.run.sim.catcher
          : this.controls;
      const hx = shown.x;
      const hy = shown.y - HANDLE_DROP;
      const near =
        Math.abs(w.x - hx) < 0.18 && w.y > hy - 0.12 && w.y < shown.y + 0.1;
      // Grab by the centre handle; a tap elsewhere brings the handle there.
      this.grab = near
        ? { dx: hx - w.x, dy: shown.y - w.y }
        : { dx: 0, dy: HANDLE_DROP };
      this.grabbing = true;
      this.stage.setPointerCapture(e.pointerId);
      this.moveTo(w.x + this.grab.dx, w.y + this.grab.dy);
      e.preventDefault();
    });
    this.stage.addEventListener('pointermove', (e) => {
      if (!this.grabbing || !this.canMove()) return;
      const w = world(e);
      if (w) this.moveTo(w.x + this.grab.dx, w.y + this.grab.dy);
    });
    const end = (): void => {
      this.grabbing = false;
      if (this.phase === 'preflight') this.drawPreflight();
    };
    this.stage.addEventListener('pointerup', end);
    this.stage.addEventListener('pointercancel', end);
  }

  private keyName(key: string): string | null {
    return key === 'ArrowLeft'
      ? 'left'
      : key === 'ArrowRight'
        ? 'right'
        : key === 'ArrowUp'
          ? 'up'
          : key === 'ArrowDown'
            ? 'down'
            : null;
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.visible || document.querySelector('.modal-back')) return;
    const name = this.keyName(e.key);
    if (name && this.canMove()) {
      e.preventDefault();
      unlockAudio();
      if (this.phase === 'preflight') {
        const step = e.shiftKey ? KEY_STEP * 4 : KEY_STEP;
        const d = { left: [-1, 0], right: [1, 0], up: [0, 1], down: [0, -1] }[
          name as 'left'
        ] ?? [0, 0];
        this.nudge(d[0] ?? 0, d[1] ?? 0, step);
      } else {
        this.held.add(name);
      }
      return;
    }
    if (e.key === '[' || e.key === ']') {
      e.preventDefault();
      this.nudgeTension(e.key === '[' ? -1 : 1);
      return;
    }
    if (e.key === ' ' && this.phase === 'preflight') {
      const target = e.target as HTMLElement | null;
      // A visible focused button keeps Space for itself.
      if (
        target &&
        target.tagName === 'BUTTON' &&
        target !== this.readyBtn &&
        target.offsetParent !== null
      ) {
        return;
      }
      e.preventDefault();
      void this.ready();
    }
  }

  private onVisibility(): void {
    if (!this.visible) return;
    if (document.hidden) {
      this.host?.setActive(false);
      return;
    }
    this.host?.setActive(true);
    if (
      this.phase === 'flying' &&
      this.attempt &&
      serverNow() > Date.parse(this.attempt.expiresAt)
    ) {
      if (this.room) this.room.tick = null;
      this.showAbandon();
    }
  }

  private drawPreflight(): void {
    const room = this.room;
    if (!room) return;
    room.setCatcher(
      {
        x: this.controls.x,
        y: this.controls.y,
        tension: this.controls.tension,
      },
      this.grabbing,
      true
    );
  }

  private faintTrail(): { x: number; y: number }[] {
    const s = this.setup;
    if (!s) return [];
    const out: { x: number; y: number }[] = [];
    const { x0, y0, vx0, vy0 } = s.incoming;
    // Show the launch direction and the climb, never where it lands.
    const apex = Math.max(0.12, vy0 / s.gravity);
    for (let t = 0.05; t <= apex * 0.85; t += 0.05) {
      out.push({
        x: x0 + vx0 * t + 0.5 * s.windAx * t * t,
        y: y0 + vy0 * t - 0.5 * s.gravity * t * t,
      });
    }
    return out;
  }

  private toPreflight(resetParcel: boolean): void {
    const room = this.room;
    if (!room || !this.setup) return;
    this.phase = 'preflight';
    this.run = null;
    this.spin = 0;
    room.tick = null;
    if (resetParcel) room.parcelAtLauncher();
    room.setFaintTrail(this.faintTrail());
    room.setGuide(true);
    room.clearArcs();
    this.controls = {
      ...this.controls,
      ...this.clampToBounds(this.controls.x, this.controls.y),
    };
    this.drawPreflight();
    this.dockShow('controls');
    this.topCard.hidden = true;
    this.incomingPills();
    this.readyBtn.disabled = false;
    replace(this.readyBtn, icon('target'), h('span', { text: 'Ready' }));
    this.hint.textContent = '';
  }

  // -------------------------------------------------------------- flight

  private async ready(): Promise<void> {
    if (this.phase !== 'preflight' || !this.setup) return;
    unlockAudio();
    sfx.ready();
    this.coachBox.hidden = true;
    this.pillsBox.hidden = false;
    const s = this.session;
    if (s?.kind === 'official' && this.reservation) {
      this.phase = 'starting';
      this.readyBtn.disabled = true;
      this.hint.textContent = 'Starting a try…';
      const pre = this.preflight();
      this.startKey ??= newKey();
      try {
        const r = await withRetry(() =>
          api.start(this.reservation?.id ?? '', this.startKey ?? newKey(), pre)
        );
        this.startKey = null;
        this.attempt = {
          id: r.attemptId,
          nonce: r.nonce,
          expiresAt: r.expiresAt,
        };
        this.reservation = r.reservation;
        this.renderHeader();
      } catch (e) {
        this.startKey = null;
        this.phase = 'preflight';
        this.readyBtn.disabled = false;
        this.handleError(e);
        return;
      }
    }
    this.launch();
  }

  private preflight(): {
    targetX1000: number;
    targetY1000: number;
    tensionIndex: number;
  } {
    return {
      targetX1000: Math.round(this.controls.x * 1000),
      targetY1000: Math.round(this.controls.y * 1000),
      tensionIndex: this.controls.tension,
    };
  }

  private launch(): void {
    const room = this.room;
    if (!room || !this.setup) return;
    this.run = new FlightRun(this.setup, this.controls);
    this.phase = 'flying';
    this.readyBtn.disabled = true;
    replace(this.readyBtn, icon('target'), h('span', { text: 'In flight…' }));
    this.hint.textContent = 'Keep steering';
    room.setFaintTrail([]);
    room.beginTrail();
    this.stage.classList.add('flying');
    room.playLaunch();
    sfx.launch();
    room.tick = (ms) => this.frame(ms);
  }

  private flightInput(): Controls {
    const run = this.run;
    if (!run || this.held.size === 0) return this.controls;
    const c = run.sim.catcher;
    let dx = 0;
    let dy = 0;
    if (this.held.has('left')) dx -= 1;
    if (this.held.has('right')) dx += 1;
    if (this.held.has('up')) dy += 1;
    if (this.held.has('down')) dy -= 1;
    const target = this.clampToBounds(c.x + dx * 0.1, c.y + dy * 0.1);
    this.controls = { ...this.controls, ...target };
    return this.controls;
  }

  private frame(ms: number): void {
    const run = this.run;
    const room = this.room;
    if (!run || !room || this.phase !== 'flying') return;
    run.advance(ms, () => this.flightInput());
    const v = run.view();
    this.spin += run.sim.parcel.vx * (ms / 1000) * 5;
    room.setCatcher(
      { x: v.catcher.x, y: v.catcher.y, tension: run.sim.tension },
      this.grabbing
    );
    room.setParcel(v.parcel, this.spin);
    if (run.done && run.outcome) void this.landed(run.outcome);
  }

  private async landed(outcome: CatchOutcome): Promise<void> {
    const room = this.room;
    const run = this.run;
    if (!room || !run) return;
    room.tick = null;
    this.stage.classList.remove('flying');
    this.phase = 'verifying';
    this.localOutcome = outcome;
    this.hint.textContent = '';
    if (outcome.contact) {
      room.setCatcher(
        {
          x: outcome.contact.catcherX,
          y: outcome.contact.catcherY,
          tension: outcome.contact.tensionIndex,
        },
        false
      );
      sfx.stretch((outcome.diagnostics?.compression ?? 0) / 0.24);
    }
    if (outcome.result === 'SAFE') sfx.safe();
    else if (outcome.result === 'SHOCK') sfx.twang();
    else if (outcome.result === 'SIDE_ESCAPE') sfx.slide();
    else sfx.thud();
    const animated = new Promise<void>((resolve) =>
      room.playOutcome(outcome, resolve)
    );
    const s = this.session;
    if (s?.kind !== 'official' || !this.attempt) {
      await animated;
      this.showPractice(outcome);
      return;
    }
    this.hint.textContent = 'Checking…';
    this.finishKey = newKey();
    const verified = this.verify(run);
    const [receipt] = await Promise.all([verified, animated]);
    this.hint.textContent = '';
    if (receipt) this.showOfficial(receipt);
  }

  private async verify(run: FlightRun): Promise<ReceiptView | null> {
    const a = this.attempt;
    if (!a) return null;
    for (let i = 0; i < 4; i += 1) {
      try {
        const r = await withRetry(() =>
          api.finish(a.id, a.nonce, run.frames, this.finishKey ?? newKey())
        );
        this.reservation = r.reservation;
        this.receipt = r.receipt.result === 'SAFE' ? r.receipt : null;
        this.renderHeader();
        return r.receipt;
      } catch (e) {
        if (e instanceof ApiError && e.code === 'NETWORK' && i < 3) {
          await new Promise((res) => setTimeout(res, 800 * (i + 1)));
          continue;
        }
        this.handleError(e);
        return null;
      }
    }
    return null;
  }

  // ------------------------------------------------------------ results

  private openSheet(...children: (Node | null | false)[]): void {
    this.dockShow('sheet');
    replace(this.sheet, h('div', { class: 'sheet-inner' }, ...children));
    this.sheet.hidden = false;
    window.setTimeout(
      () =>
        this.sheet
          .querySelector<HTMLElement>('.btn-primary, .btn-teal, .btn')
          ?.focus(),
      60
    );
  }

  private closeSheet(): void {
    this.sheet.hidden = true;
    replace(this.sheet);
  }

  private verdictBlock(
    result: CatchResult,
    missSide: MissSide | null
  ): HTMLElement {
    const rim =
      result === 'MISS' &&
      this.localOutcome?.contact !== null &&
      this.localOutcome?.contact !== undefined;
    const v = verdictFor(result, missSide, rim);
    return h(
      'div',
      { class: 'verdict' },
      h(
        'div',
        { class: `verdict-icon ${result === 'SAFE' ? 'safe' : 'fail'}` },
        icon(v.icon)
      ),
      h(
        'div',
        { class: 'verdict-tx' },
        h('h2', { text: v.title }),
        h('p', { class: 'sr-only', text: v.detail }),
        v.hint
          ? h(
              'span',
              { class: 'hint-chip' },
              icon(
                result === 'MISS'
                  ? missSide === 'right'
                    ? 'right'
                    : 'left'
                  : HINT_ICON[result]
              ),
              v.hint
            )
          : null
      )
    );
  }

  /** A small chip naming the kind of catch: Practice, Training, Try 2 of 3. */
  private kindChip(text: string, glyph: IconName = 'practice'): HTMLElement {
    return h('span', { class: 'kind-chip' }, icon(glyph), text);
  }

  private breakdown(): HTMLElement | null {
    const o = this.localOutcome;
    if (!o?.contact || !o.diagnostics) return null;
    const c = clearances(o.contact, o.diagnostics);
    const bar = (glyph: IconName, label: string, v: number) =>
      h(
        'div',
        { class: 'bar' },
        h(
          'span',
          {},
          icon(glyph),
          `${label} · ${Math.round(clamp(v, 0, 1) * 100)}%`
        ),
        h('i', { attrs: { style: `--v:${Math.round(clamp(v, 0, 1) * 100)}%` } })
      );
    return h(
      'div',
      { class: 'bars' },
      bar('netSoft', 'Gentle stop', c.shock),
      bar('bottom', 'Room to spare', c.depth),
      bar('target', 'Centred', c.side)
    );
  }

  private retryRow(): HTMLElement {
    return h(
      'div',
      { class: 'row' },
      button(
        'Try again',
        'primary',
        () => {
          this.closeSheet();
          this.toPreflight(true);
        },
        { icon: 'refresh' }
      ),
      button('Done', 'secondary', () => this.exit(), { icon: 'back' })
    );
  }

  /** State 2: "Parcel safe", or the one failure cause, as a pill. */
  private resultPills(result: CatchResult, missSide: MissSide | null): void {
    this.setTab(2);
    if (result === 'SAFE') {
      this.setPills(pill('Parcel safe', 'green', 'check'));
      return;
    }
    const v = verdictFor(result, missSide, this.localOutcome?.contact != null);
    this.setPills(pill(v.title, 'red', v.icon));
  }

  private showPractice(o: CatchOutcome): void {
    this.phase = 'result';
    this.resultPills(o.result, o.missSide);
    const s = this.session;
    if (s?.kind === 'training' && s.tutorial)
      track('tutorial_completed', 'completed');
    const label = s?.kind === 'practice' ? s.label : '';
    track(
      'practice_completed',
      s?.kind === 'training'
        ? 'training'
        : label.startsWith('Try the catch')
          ? 'replay'
          : label.includes('today')
            ? 'today'
            : 'archive'
    );
    if (s?.kind === 'training' && s.tutorial) {
      local.setTutorialDone();
      this.coachBox.hidden = true;
      this.room?.setGhost(null);
    }
    if (o.result === 'SAFE' && o.careScore !== null) {
      let best: number | null = null;
      if (s?.kind === 'practice') {
        best = local.practiceBest(s.challengeId);
        local.setPracticeBest(s.challengeId, o.careScore);
      }
      const top = best !== null ? Math.max(best, o.careScore) : null;
      this.openSheet(
        h(
          'div',
          { class: 'sheet-head' },
          this.kindChip(s?.kind === 'training' ? 'Training' : 'Practice'),
          top !== null
            ? h(
                'span',
                {
                  class: 'kind-chip best',
                  label: `Your best on this parcel: ${top}`,
                },
                icon('star'),
                `Best ${top}`
              )
            : null
        ),
        h('div', { class: 'score' }, scoreRing(o.careScore), this.breakdown()),
        s?.kind === 'training' && s.tutorial
          ? h(
              'div',
              { class: 'row' },
              button(
                "Catch today's parcel",
                'primary',
                () => this.hooks.onCatchToday(),
                { icon: 'parcel' }
              ),
              button(
                'Train again',
                'secondary',
                () => this.hooks.onTraining(),
                {
                  icon: 'practice',
                  label: 'Train again on another training parcel',
                }
              )
            )
          : this.retryRow()
      );
      return;
    }
    this.openSheet(
      h(
        'div',
        { class: 'sheet-head' },
        this.kindChip(s?.kind === 'training' ? 'Training' : 'Practice')
      ),
      this.verdictBlock(o.result, o.missSide),
      this.retryRow()
    );
  }

  private showOfficial(receipt: ReceiptView): void {
    const r = this.reservation;
    this.resultPills(receipt.result, receipt.missSide);
    if (receipt.result === 'SAFE' && receipt.careScore !== null) {
      this.phase = 'result';
      this.openSheet(
        h(
          'div',
          { class: 'score' },
          scoreRing(receipt.careScore),
          h(
            'div',
            { class: 'saved-tx' },
            this.kindChip(
              `Try ${receipt.attemptNumber} of 3 · verified`,
              'check'
            ),
            // RR-GAME-007: the staged catch is not a stamp until Send.
            h(
              'h2',
              {},
              'Catch saved.',
              h('span', { class: 'sr-only', text: ' Choose its next launch.' })
            ),
            h(
              'span',
              { class: 'unstamped' },
              icon('stampEmpty'),
              'Stamped only when sent'
            )
          )
        ),
        button('Choose its next launch', 'primary', () => this.showOutgoing(), {
          class: 'btn-big btn-wide',
          icon: 'send',
        })
      );
      return;
    }
    const left = r?.attemptsLeft ?? 0;
    if (left <= 0 || r?.status === 'FAILED') {
      this.phase = 'ended';
      this.meta.hidden = true;
      this.titleS.textContent = 'No tries left · practice open';
      this.openSheet(
        this.verdictBlock(receipt.result, receipt.missSide),
        h(
          'div',
          { class: 'sheet-tries', role: 'status' },
          tryPips(0, 3, 'No tries left'),
          h('span', {
            class: 'sr-only',
            text: 'That was your last official try. The parcel goes back to the queue; practice is open.',
          }),
          h(
            'span',
            { class: 'kind-chip', attrs: { 'aria-hidden': 'true' } },
            icon('refresh'),
            'Back in the queue'
          )
        ),
        this.practiceRow()
      );
      sfx.fail();
      return;
    }
    this.phase = 'result';
    this.openSheet(
      h(
        'div',
        { class: 'sheet-head' },
        this.kindChip(`Try ${receipt.attemptNumber} of 3 · verified`, 'check')
      ),
      this.verdictBlock(receipt.result, receipt.missSide),
      h(
        'div',
        { class: 'sheet-tries' },
        tryPips(left, 3, `${left} left`),
        h(
          'span',
          { class: 'kind-chip', label: 'Same parcel' },
          icon('parcel'),
          'Same parcel'
        )
      ),
      button(
        'Try again',
        'primary',
        () => {
          this.closeSheet();
          this.toPreflight(true);
        },
        { class: 'btn-big btn-wide', icon: 'refresh' }
      )
    );
  }

  private practiceRow(): HTMLElement {
    const s = this.session;
    const setup = this.setup;
    return h(
      'div',
      { class: 'cta' },
      setup && s?.kind === 'official'
        ? button(
            'Try the catch again',
            'primary',
            () => this.hooks.onReplay(setup, s.manifest, this.stampsOf(s)),
            { icon: 'practice', class: 'btn-wide' }
          )
        : null,
      h(
        'div',
        { class: 'row compact' },
        button('Training', 'secondary', () => this.hooks.onTraining(), {
          icon: 'parcel',
          label: 'Try a training parcel',
        }),
        button('Home', 'secondary', () => this.exit(), { icon: 'back' })
      )
    );
  }

  // ----------------------------------------------------------- handoff

  /**
   * State 3 (RR-GAME-008): angle and power steppers over the 3×3 certified
   * catalog, the chosen arc drawn in the room, and a big green Send.
   */
  private showOutgoing(): void {
    const s = this.session;
    const r = this.reservation;
    if (s?.kind !== 'official' || !r || !this.receipt) return;
    this.phase = 'outgoing';
    const delivering = r.hopNumber >= HOPS_TO_DELIVER;
    const m = s.manifest;
    const room = this.room;
    room?.setGuide(false);
    room?.parcelToMouth();
    this.setTab(3);
    if (delivering) {
      this.setPills(pill('Twelfth safe hand', 'green', 'star'));
      this.openSheet(
        h('h2', { text: 'Deliver the parcel' }),
        stampTrack(r.hopNumber - 1, HOPS_TO_DELIVER, true),
        h('p', {
          class: 'sr-only',
          text: 'This parcel has crossed eleven stations. Your send delivers it to its destination; no next receiver is needed.',
        }),
        this.sendButton(true)
      );
      return;
    }
    if (!this.choice) {
      const broad = m.launches.filter((l) => l.windowLabel === 'broad');
      this.choice =
        (broad.find((l) => l.angleIndex === 1) ?? broad[0] ?? m.launches[0])
          ?.id ?? null;
    }
    const current = (): { a: number; p: number } => {
      const l = m.launches.find((x) => x.id === this.choice);
      return { a: l?.angleIndex ?? 1, p: l?.powerIndex ?? 1 };
    };
    const windowChip = h('span', { class: 'chip dark' });
    const steppers: { set: () => void }[] = [];
    const stepper = (
      label: string,
      names: readonly string[],
      get: () => number,
      put: (v: number) => void
    ): HTMLElement => {
      const knob = h('span');
      const fill = h('i');
      const value = h('b');
      const box = h(
        'div',
        {
          class: 'stepper',
          role: 'slider',
          label,
          attrs: { tabindex: '0', 'aria-valuemin': '0', 'aria-valuemax': '2' },
        },
        h(
          'button',
          {
            class: 'arrow',
            label: `Less ${label.toLowerCase()}`,
            onClick: () => put(Math.max(0, get() - 1)),
          },
          icon('left')
        ),
        h(
          'div',
          { class: 'mid' },
          h('div', { class: 'lab' }, h('span', { text: label }), value),
          h('div', { class: 'track' }, fill, knob)
        ),
        h(
          'button',
          {
            class: 'arrow',
            label: `More ${label.toLowerCase()}`,
            onClick: () => put(Math.min(2, get() + 1)),
          },
          icon('right')
        )
      );
      box.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        e.stopPropagation();
        put(Math.max(0, Math.min(2, get() + (e.key === 'ArrowLeft' ? -1 : 1))));
      });
      steppers.push({
        set: () => {
          const v = get();
          const pct = `${4 + v * 46}%`;
          knob.style.left = pct;
          fill.style.width = pct;
          value.textContent = names[v] ?? '';
          box.setAttribute('aria-valuenow', String(v));
          box.setAttribute('aria-valuetext', names[v] ?? '');
        },
      });
      return box;
    };
    const select = (a: number, p: number): void => {
      const id = launchId(a, p);
      const l = m.launches.find((x) => x.id === id);
      if (!l) return;
      if (id !== this.choice) sfx.tap();
      this.choice = id;
      steppers.forEach((x) => x.set());
      replace(
        windowChip,
        h('i', {
          class: `wl ${l.windowLabel}`,
          attrs: { 'aria-hidden': 'true' },
        }),
        `${l.windowLabel} window`
      );
      this.setPills(pill('Safe for the next receiver', 'green', 'check'));
      room?.showArcs(m.launches, id, (inc) => setupFrom(m, inc));
    };
    const angle = stepper(
      'Angle',
      ANGLE_NAMES,
      () => current().a,
      (v) => select(v, current().p)
    );
    const power = stepper(
      'Power',
      POWER_NAMES,
      () => current().p,
      (v) => select(current().a, v)
    );
    replace(
      this.handoffBox,
      h('p', {
        class: 'sr-only',
        text: 'Catch saved. Choose its next launch: all nine launches are certified catchable.',
      }),
      angle,
      power,
      h('div', { class: 'send-row' }, windowChip, this.sendButton(false))
    );
    this.dockShow('handoff');
    const c = current();
    select(c.a, c.p);
  }

  private sendButton(deliver: boolean): HTMLButtonElement {
    return button(
      deliver ? 'Deliver parcel' : 'Send parcel',
      'primary',
      (e) => {
        (e.currentTarget as HTMLButtonElement).disabled = true;
        void this.send(deliver);
      },
      { class: 'btn-big btn-wide', icon: 'play' }
    );
  }

  private async send(deliver: boolean): Promise<void> {
    const receipt = this.receipt;
    if (!receipt) return;
    this.phase = 'sending';
    const pending = local.pendingSend();
    const key =
      pending && pending.receiptId === receipt.id ? pending.key : newKey();
    const body = {
      receiptId: receipt.id,
      ...(deliver ? { deliver: true } : { choiceId: this.choice ?? '' }),
      idempotencyKey: key,
    };
    local.setPendingSend({
      receiptId: receipt.id,
      choiceId: deliver ? null : this.choice,
      deliver,
      key,
      at: Date.now(),
    });
    await this.commit(body);
  }

  /** RR-VERIFY-005: the same key is resubmitted until a definite answer. */
  private async commit(body: {
    receiptId: string;
    choiceId?: string;
    deliver?: boolean;
    idempotencyKey: string;
  }): Promise<void> {
    try {
      const r = await withRetry(() => api.send(body));
      local.setPendingSend(null);
      this.room?.clearArcs();
      this.closeSheet();
      sfx.send();
      await new Promise<void>(
        (res) => this.room?.playSend(r.delivered, res) ?? res()
      );
      this.showSent(r);
    } catch (e) {
      if (
        e instanceof ApiError &&
        (e.code === 'NETWORK' || e.code === 'BUSY_RETRY')
      ) {
        this.showChecking();
        return;
      }
      local.setPendingSend(null);
      this.handleError(e);
    }
  }

  /** Network uncertainty: never offer a new Send until reconciled. */
  showChecking(): void {
    this.phase = 'checking';
    const pending = local.pendingSend();
    this.openSheet(
      h(
        'div',
        { class: 'verdict' },
        h('div', { class: 'verdict-icon wait' }, icon('hourglass')),
        h(
          'div',
          { class: 'verdict-tx' },
          h('h2', {
            class: 'dots',
            text: 'Checking whether your parcel was sent',
          }),
          h(
            'span',
            { class: 'kind-chip', attrs: { 'aria-hidden': 'true' } },
            icon('shield'),
            'Saved here · never stamps twice'
          ),
          h('p', {
            class: 'sr-only',
            text: 'Your send is saved on this device. Checking again uses the same request, so it can never stamp twice.',
          })
        )
      ),
      button(
        'Retry status check',
        'primary',
        () => {
          if (!pending) return;
          void this.commit({
            receiptId: pending.receiptId,
            ...(pending.deliver
              ? { deliver: true }
              : { choiceId: pending.choiceId ?? '' }),
            idempotencyKey: pending.key,
          });
        },
        { class: 'btn-big btn-wide', icon: 'refresh' }
      )
    );
  }

  /** State 4: the parcel waits in the mailbox; its stamps show the way. */
  private showSent(r: SendResponse): void {
    this.phase = 'sent';
    if (this.reservation)
      this.reservation = { ...this.reservation, status: 'SENT' };
    this.meta.hidden = true;
    this.timer.hidden = true;
    this.titleS.textContent = r.delivered
      ? `Delivered as safe hand #${r.hopNumber}`
      : `Sent · you are safe hand #${r.hopNumber}`;
    const s = this.session;
    const j = r.journey;
    const rs = j.receiver;
    const copy = rs
      ? receiverCopy(rs.status, j.historicalHopCount, r.hopNumber)
      : null;
    local.setLastJourney({
      chainId: r.chainId,
      status: rs?.status ?? 'PENDING',
      hops: j.historicalHopCount,
    });
    window.setTimeout(() => sfx.stamp(), 250);
    if (r.delivered) sfx.deliver();
    this.setTab(4);
    this.setPills();
    const max = window.innerWidth < 340 ? 2 : window.innerWidth < 460 ? 3 : 4;
    replace(
      this.topCard,
      pill(
        `${j.historicalHopCount} safe ${j.historicalHopCount === 1 ? 'catch' : 'catches'}`,
        'green',
        'check'
      ),
      h(
        'div',
        { class: 'card' },
        stampRow(j.stamps, { next: !r.delivered, max })
      ),
      pill(
        copy?.title ?? r.receiverMessage,
        r.delivered ? 'green' : 'cream',
        r.delivered ? 'check' : 'hourglass'
      )
    );
    this.topCard.hidden = false;
    this.openSheet(
      h(
        'div',
        { class: 'sheet-head' },
        h('h2', {
          text: r.delivered
            ? `Delivered! You were safe hand #${r.hopNumber}`
            : `You are safe hand #${r.hopNumber}`,
        })
      ),
      h(
        'span',
        { class: 'kind-chip' },
        icon(r.delivered ? 'star' : 'clock'),
        r.delivered ? 'Destination reached' : 'Check back later'
      ),
      h('p', {
        class: 'sr-only',
        text: r.delivered
          ? 'The parcel reached its destination. No more receivers needed.'
          : 'Come back later to see who catches it next.',
      }),
      button(
        'View its journey',
        'primary',
        () => this.hooks.onJourney(r.chainId),
        { class: 'btn-big btn-wide', icon: 'route' }
      ),
      h(
        'div',
        { class: 'row compact' },
        this.setup && s?.kind === 'official'
          ? button(
              'Replay',
              'secondary',
              () =>
                this.setup &&
                this.hooks.onReplay(this.setup, s.manifest, this.stampsOf(s)),
              { icon: 'practice', label: 'Replay: try the catch again' }
            )
          : null,
        button(
          'Share',
          'secondary',
          (e) => {
            if (e.currentTarget instanceof HTMLButtonElement) {
              this.hooks.onShare(
                e.currentTarget,
                s && 'manifest' in s ? s.manifest?.dayKey : undefined
              );
            }
          },
          { icon: 'share' }
        )
      )
    );
  }

  // ------------------------------------------------------------- ending

  showEnded(
    reason: 'LEASE' | 'ATTEMPTS' | 'WITHDRAWN' | 'DAY',
    message?: string
  ): void {
    this.phase = 'ended';
    this.hint.textContent = '';
    if (this.session?.kind === 'official') {
      this.meta.hidden = true;
      this.titleS.textContent = 'Turn ended · practice open';
    }
    if (this.room) this.room.tick = null;
    const title =
      reason === 'WITHDRAWN'
        ? 'This journey is unavailable'
        : reason === 'ATTEMPTS'
          ? 'All three tries are used'
          : reason === 'DAY'
            ? "Today's route has closed"
            : 'Your reservation ended';
    this.openSheet(
      h(
        'div',
        { class: 'verdict' },
        h(
          'div',
          { class: 'verdict-icon fail' },
          icon(
            reason === 'WITHDRAWN'
              ? 'lock'
              : reason === 'ATTEMPTS'
                ? 'practice'
                : reason === 'DAY'
                  ? 'calendar'
                  : 'clock'
          )
        ),
        h(
          'div',
          { class: 'verdict-tx' },
          h('h2', { text: title }),
          h('p', {
            text:
              message ??
              'This catch is practice now. The parcel may be someone else’s.',
          })
        )
      ),
      reason === 'WITHDRAWN'
        ? h(
            'div',
            { class: 'row' },
            button(
              'Try a training parcel',
              'primary',
              () => this.hooks.onTraining(),
              { icon: 'parcel' }
            ),
            button('Home', 'secondary', () => this.exit(), { icon: 'back' })
          )
        : this.practiceRow()
    );
    this.hooks.onExpired();
  }

  private showAbandon(): void {
    const r = this.reservation;
    const a = r?.activeAttempt ?? this.attempt;
    if (!r || !a) return;
    this.phase = 'result';
    this.openSheet(
      h(
        'div',
        { class: 'verdict' },
        h('div', { class: 'verdict-icon wait' }, icon('hourglass')),
        h(
          'div',
          { class: 'verdict-tx' },
          h('h2', { text: 'A try was left in flight' }),
          h('p', {
            text: 'Abandoning it uses one try. The parcel stays yours.',
          }),
          h('p', {
            class: 'sr-only',
            text: 'Its inputs were not kept on this device, so it cannot be finished.',
          })
        )
      ),
      tryPips(r.attemptsLeft),
      button(
        'Abandon that try',
        'primary',
        async (e) => {
          (e.currentTarget as HTMLButtonElement).disabled = true;
          try {
            const res = await api.abandon(a.id, newKey());
            this.reservation = res.reservation;
            this.attempt = null;
            this.renderHeader();
            this.closeSheet();
            if (res.reservation.status === 'ACTIVE') this.toPreflight(true);
            else this.showEnded('ATTEMPTS');
          } catch (err) {
            this.handleError(err);
          }
        },
        { class: 'btn-big btn-wide' }
      )
    );
  }

  private handleError(e: unknown): void {
    const code = e instanceof ApiError ? e.code : 'NETWORK';
    const copy = errorCopy(code);
    sfx.error();
    if (code === 'LEASE_EXPIRED') return this.showEnded('LEASE', copy.detail);
    if (code === 'ATTEMPTS_EXHAUSTED')
      return this.showEnded('ATTEMPTS', copy.detail);
    if (code === 'CONTENT_UNAVAILABLE' || code === 'VERSION_RETIRED')
      return this.showEnded('WITHDRAWN', copy.detail);
    if (
      code === 'DAY_CLOSED' ||
      code === 'POST_REMOVED' ||
      code === 'GAMEPLAY_PAUSED' ||
      code === 'RESERVATIONS_CLOSED'
    ) {
      return this.showEnded('DAY', copy.detail);
    }
    this.phase = this.phase === 'starting' ? 'preflight' : this.phase;
    this.hint.textContent = '';
    this.openSheet(
      h(
        'div',
        { class: 'verdict' },
        h('div', { class: 'verdict-icon wait' }, icon(copy.icon)),
        h(
          'div',
          { class: 'verdict-tx' },
          h('h2', { text: copy.title }),
          h('p', { text: copy.detail })
        )
      ),
      button(
        'OK',
        'primary',
        () => {
          this.closeSheet();
          if (this.phase !== 'preflight') this.toPreflight(true);
        },
        { class: 'btn-wide' }
      )
    );
  }

  // -------------------------------------------------------------- coach

  private coach(step: number): void {
    const s = this.session;
    if (s?.kind !== 'training' || !s.tutorial) return;
    this.coachStep = step;
    const ghost = this.ghostOf(s.parcel);
    const steps: Record<number, [IconName, string, string, string]> = {
      1: [
        'move',
        'Place the net',
        'Match the glowing ghost net',
        'Drag the round handle (or use the arrow keys) so the net sits where the glowing ghost net is.',
      ],
      2: [
        'netSoft',
        'Choose soft or firm',
        `Ghost uses ${tensionWord(ghost.tension).toLowerCase()} · ${ghost.tension}`,
        `A soft net needs room to stop a parcel; a firm net jolts it. The ghost uses ${tensionWord(ghost.tension).toLowerCase()} (${ghost.tension}).`,
      ],
      3: [
        'target',
        'Press Ready',
        'Steer while it flies',
        'The parcel flies from the launcher. You can keep steering while it flies.',
      ],
    };
    const text = steps[step];
    if (!text) {
      this.coachBox.hidden = true;
      this.pillsBox.hidden = false;
      return;
    }
    replace(
      this.coachBox,
      h(
        'div',
        { class: 'coach-head' },
        h(
          'span',
          { class: 'coach-dots', role: 'img', label: `Step ${step} of 3` },
          ...[1, 2, 3].map((i) =>
            h('i', { class: i === step ? 'on' : i < step ? 'done' : '' })
          )
        ),
        h('button', {
          class: 'link-btn',
          text: 'Skip',
          label: 'Skip tutorial',
          onClick: () => {
            local.setTutorialDone();
            track('tutorial_completed', 'skipped');
            this.coachStep = 0;
            this.coachBox.hidden = true;
            this.pillsBox.hidden = false;
            this.room?.setGhost(null);
            this.readyBtn.focus();
          },
        })
      ),
      h(
        'div',
        { class: 'coach-body' },
        h('span', { class: 'coach-ic' }, icon(text[0])),
        h(
          'span',
          {},
          h('b', { text: text[1] }),
          h('small', { text: text[2], attrs: { 'aria-hidden': 'true' } }),
          h('span', { class: 'sr-only', text: text[3] })
        ),
        step < 3
          ? button('Next', 'secondary', () => this.coach(step + 1), {
              icon: 'right',
              class: 'coach-next',
            })
          : null
      )
    );
    this.coachBox.hidden = false;
    this.pillsBox.hidden = true;
  }

  private exit(): void {
    if (this.phase === 'flying' || this.phase === 'sending') return;
    if (this.room) this.room.tick = null;
    this.closeSheet();
    this.coachBox.hidden = true;
    this.hooks.onExit();
  }
}
