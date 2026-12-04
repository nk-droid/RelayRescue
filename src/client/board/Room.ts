import * as Phaser from 'phaser';
import type { StampStyle } from '../../shared/api.ts';
import { TENSION_MAX } from '../../shared/core/constants.ts';
import { flightPath } from '../../shared/core/engine.ts';
import type {
  CatchOutcome,
  CatchSetup,
  IncomingVector,
  LaunchChoice,
  MaterialId,
} from '../../shared/core/types.ts';
import type { ThemeId } from '../../shared/manifest.ts';
import { makeLayout, type Layout } from './layout.ts';
import {
  paintBackdrop,
  paintConfetti,
  paintDot,
  paintGlow,
  paintKnob,
  paintParcel,
  paintShafts,
  paintSpark,
  paintView,
  paintVignette,
  paintVine,
  shaftBox,
  vinePieces,
  windowBox,
} from './paint.ts';

/**
 * Draws the workshop. It never decides an outcome: the shared engine does,
 * and every animation here only shows a result it was handed (RR-SCOPE-002).
 */

export type RoomLook = {
  theme: ThemeId;
  material: MaterialId;
  netWidth: number;
  radius: number;
  incoming: IncomingVector;
  windAx: number;
  stamps: StampStyle[];
};

export type CatcherView = { x: number; y: number; tension: number };
type Pt = { x: number; y: number };

const D = {
  view: -1,
  backdrop: 0,
  glow: 1,
  shafts: 1.5,
  dust: 2,
  vines: 2.5,
  arcs: 3,
  wallShade: 3.5,
  pipe: 4,
  launcherBack: 4.5,
  launcher: 5,
  ghost: 8,
  catcher: 10,
  guide: 11,
  shadow: 12,
  trail: 13,
  parcel: 14,
  net: 15,
  handle: 16,
  fx: 20,
  vignette: 30,
};

const TEAL = 0x238f84;
const TEAL_LIGHT = 0x7fd6c9;
const CREAM = 0xfff4d8;
const CORAL = 0xe97860;
const GOLD = 0xf2bd55;
const INK = 0x243c42;

const PARCEL_TEX = 256;

/** Graphics only reads x and y from its points. */
const vecs = (pts: Pt[]): Phaser.Math.Vector2[] =>
  pts as unknown as Phaser.Math.Vector2[];
/** CSS pixels of spare wall painted each side for the parallax drift. */
const PARALLAX = 16;
/** How far each layer drifts relative to the wall (the playfield is 0). */
const DRIFT = { view: 2.1, shafts: 0.8, vines: 0.45 };
/** Frame-rate independent approach factor for a time constant in ms. */
const approach = (ms: number, tau: number): number =>
  1 - Math.exp(-ms / Math.max(1, tau));

type Vine = {
  img: Phaser.GameObjects.Image;
  ax: number;
  amp: number;
  phase: number;
  period: number;
};

export class Room extends Phaser.Scene {
  reducedMotion = false;
  layout: Layout = makeLayout(400, 600, 1);
  /** Device pixels of floor kept clear for the overlaid controls. */
  private insetBottom = 0;
  /** Called every frame before drawing, with milliseconds elapsed. */
  tick: ((ms: number) => void) | null = null;

  private markReady: () => void = () => undefined;
  readonly ready = new Promise<void>((resolve) => {
    this.markReady = resolve;
  });

  private look: RoomLook | null = null;
  private backdrop: Phaser.GameObjects.Image | null = null;
  private view: Phaser.GameObjects.Image | null = null;
  private viewX = 0;
  private shafts: Phaser.GameObjects.Image | null = null;
  private shaftsX = 0;
  private vines: Vine[] = [];
  private launcherBack: Phaser.GameObjects.Image | null = null;
  private launcherShade: Phaser.GameObjects.Image | null = null;
  private parcelShade: Phaser.GameObjects.Image | null = null;
  private shadowCore: Phaser.GameObjects.Image | null = null;
  private handleShade: Phaser.GameObjects.Image | null = null;
  /** Eased parallax focus: follows the net, and the parcel in flight. */
  private focusX = 0.5;
  private grabLift = 0;
  /** Drawn firmness glides between tension steps (shape and colour). */
  private shownTension = 8;
  /** The parcel waits at the launcher, breathing a little. */
  private idle = false;
  private catcherTarget: CatcherView | null = null;
  private lastArc: string | null = null;
  private glow: Phaser.GameObjects.Image | null = null;
  private vignette: Phaser.GameObjects.Image | null = null;
  private launcher: Phaser.GameObjects.Image | null = null;
  private parcel: Phaser.GameObjects.Image | null = null;
  private shadow: Phaser.GameObjects.Image | null = null;
  private handle: Phaser.GameObjects.Image | null = null;
  private gfxCatcher: Phaser.GameObjects.Graphics | null = null;
  private gfxNet: Phaser.GameObjects.Graphics | null = null;
  private gfxGuide: Phaser.GameObjects.Graphics | null = null;
  private gfxGhost: Phaser.GameObjects.Graphics | null = null;
  private gfxTrail: Phaser.GameObjects.Graphics | null = null;
  private gfxArcs: Phaser.GameObjects.Graphics | null = null;
  private gfxRing: Phaser.GameObjects.Graphics | null = null;
  private gfxPipe: Phaser.GameObjects.Graphics | null = null;
  private gfxCrack: Phaser.GameObjects.Graphics | null = null;
  private sparks: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  private dust: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  private puffs: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  private confetti: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  private motes: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  private wind: Phaser.GameObjects.Particles.ParticleEmitter | null = null;

  private catcher: CatcherView = { x: 0.5, y: 0.34, tension: 8 };
  private launcherScale = { x: 1, y: 1 };
  private ghost: CatcherView | null = null;
  private grabbed = false;
  private netDepth = 0;
  private netWobble = 0;
  private guideOn = true;
  private catcherVisible = true;
  private parcelAt: Pt | null = null;
  private parcelSpin = 0;
  private trail: Pt[] = [];
  private trailing = false;
  private faint: Pt[] = [];
  private clock = 0;
  private busy: Phaser.Tweens.Tween[] = [];

  constructor() {
    super('Room');
  }

  preload(): void {
    this.load.svg('mailbox', '/assets/mailbox.svg', {
      width: 240,
      height: 340,
    });
    for (const m of ['padded', 'porcelain', 'heavy']) {
      this.load.svg(`art-${m}`, `/assets/parcel-${m}.svg`, {
        width: PARCEL_TEX,
        height: PARCEL_TEX,
      });
    }
  }

  create(): void {
    const r = this.layout.ratio;
    this.makeCanvas('dot', 32, (c) => paintDot(c, 'rgba(255,255,255,1)'));
    this.makeCanvas('spark', 24, paintSpark);
    this.makeCanvas('confetti', 12, paintConfetti);
    this.makeCanvas('handle', 64, paintKnob);
    this.makeCanvas('core', 32, (c) => paintDot(c, 'rgba(255,255,255,1)'));
    this.gfxPipe = this.add.graphics().setDepth(D.pipe);
    this.launcherShade = this.add
      .image(0, 0, 'dot')
      .setDepth(D.wallShade)
      .setAlpha(0);
    this.launcherBack = this.add
      .image(0, 0, 'mailbox')
      .setDepth(D.launcherBack)
      .setTint(0x8c3f38);
    this.launcher = this.add.image(0, 0, 'mailbox').setDepth(D.launcher);
    this.gfxArcs = this.add.graphics().setDepth(D.arcs);
    this.gfxRing = this.add.graphics().setDepth(D.handle + 1);
    this.gfxGhost = this.add.graphics().setDepth(D.ghost);
    this.gfxCatcher = this.add.graphics().setDepth(D.catcher);
    this.gfxGuide = this.add.graphics().setDepth(D.guide);
    this.gfxTrail = this.add.graphics().setDepth(D.trail);
    this.gfxNet = this.add.graphics().setDepth(D.net);
    this.gfxCrack = this.add.graphics().setDepth(D.parcel + 1);
    this.shadow = this.add
      .image(0, 0, 'dot')
      .setDepth(D.shadow)
      .setTint(0x241408)
      .setAlpha(0.35);
    this.shadowCore = this.add
      .image(0, 0, 'core')
      .setDepth(D.shadow)
      .setTint(0x1a0e05)
      .setAlpha(0);
    this.parcelShade = this.add
      .image(0, 0, 'dot')
      .setDepth(D.parcel - 0.5)
      .setVisible(false);
    this.handleShade = this.add
      .image(0, 0, 'core')
      .setDepth(D.net - 0.5)
      .setTint(0x10302b)
      .setAlpha(0.3);
    this.parcel = this.add
      .image(0, 0, 'dot')
      .setDepth(D.parcel)
      .setOrigin(0.5, 0.55)
      .setVisible(false);
    this.handle = this.add.image(0, 0, 'handle').setDepth(D.handle);
    try {
      this.handle.enableFilters();
      this.handle.filters?.internal.addGlow(GOLD, 3, 0, 1, false, 8, 6);
    } catch {
      // Filters are a WebGL nicety; the handle reads fine without one.
    }
    this.sparks = this.add
      .particles(0, 0, 'spark', {
        emitting: false,
        speed: { min: 60 * r, max: 220 * r },
        angle: { min: 200, max: 340 },
        lifespan: { min: 500, max: 900 },
        scale: { start: 0.9 * r, end: 0 },
        gravityY: 260 * r,
        tint: [GOLD, CREAM, TEAL_LIGHT],
        blendMode: Phaser.BlendModes.ADD,
      })
      .setDepth(D.fx);
    this.puffs = this.add
      .particles(0, 0, 'dot', {
        emitting: false,
        speed: { min: 20 * r, max: 90 * r },
        angle: { min: 180, max: 360 },
        lifespan: { min: 400, max: 800 },
        scale: { start: 0.5 * r, end: 1.6 * r },
        alpha: { start: 0.55, end: 0 },
        tint: [0xe8d3ad, 0xd9bf94, CREAM],
      })
      .setDepth(D.fx);
    this.dust = this.puffs;
    this.confetti = this.add
      .particles(0, 0, 'confetti', {
        emitting: false,
        speed: { min: 120 * r, max: 360 * r },
        angle: { min: 220, max: 320 },
        lifespan: { min: 1100, max: 1800 },
        scale: { min: 0.8 * r, max: 1.5 * r },
        rotate: { min: 0, max: 360 },
        gravityY: 380 * r,
        tint: [CORAL, GOLD, TEAL, CREAM, 0x7d6bb8],
      })
      .setDepth(D.fx);
    this.scale.on('resize', () => this.relayout());
    this.layout = makeLayout(
      this.scale.width,
      this.scale.height,
      this.layout.ratio
    );
    this.markReady();
  }

  private makeCanvas(
    key: string,
    size: number,
    paint: (c: HTMLCanvasElement) => void
  ): void {
    const tex = this.textures.createCanvas(key, size, size);
    if (!tex) return;
    paint(tex.getCanvas());
    tex.refresh();
  }

  /**
   * A soft dark silhouette of `src`, for drop shadows. Blurred once by
   * shrinking and re-enlarging, so it costs nothing per frame.
   */
  private silhouette(
    key: string,
    src: CanvasImageSource,
    w: number,
    h: number,
    blur: number
  ): { pad: number } {
    const pad = Math.ceil(blur * 2);
    const W = Math.max(2, Math.round(w + pad * 2));
    const H = Math.max(2, Math.round(h + pad * 2));
    const tex = this.canvasTexture(key, W, H);
    if (!tex) return { pad };
    const f = Math.max(1, blur / 1.5);
    const small = document.createElement('canvas');
    small.width = Math.max(2, Math.ceil(W / f));
    small.height = Math.max(2, Math.ceil(H / f));
    const sc = small.getContext('2d');
    const c = tex.getCanvas().getContext('2d');
    if (!sc || !c) return { pad };
    sc.drawImage(src, pad / f, pad / f, w / f, h / f);
    sc.globalCompositeOperation = 'source-in';
    sc.fillStyle = '#000';
    sc.fillRect(0, 0, small.width, small.height);
    c.clearRect(0, 0, W, H);
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    c.drawImage(small, 0, 0, W, H);
    tex.refresh();
    return { pad };
  }

  // ------------------------------------------------------------- layout

  /** Re-measures and repaints everything that depends on size. */
  relayout(): void {
    const ratio = this.layout.ratio;
    this.layout = makeLayout(
      this.scale.width,
      this.scale.height,
      ratio,
      this.insetBottom
    );
    this.repaint();
  }

  /** CSS pixels at the bottom covered by the control pills. */
  setInsetBottom(css: number): void {
    this.insetBottom = css * this.layout.ratio;
  }

  /** Safe before the scene boots: only the pixel ratio is recorded. */
  setRatio(ratio: number): void {
    this.layout = makeLayout(this.layout.w, this.layout.h, ratio);
  }

  setLook(look: RoomLook): void {
    this.look = look;
    this.repaint();
  }

  private canvasTexture(
    key: string,
    w: number,
    h: number
  ): Phaser.Textures.CanvasTexture | null {
    if (this.textures.exists(key)) {
      const t = this.textures.get(key) as Phaser.Textures.CanvasTexture;
      if (t.width === w && t.height === h) return t;
      this.textures.remove(key);
    }
    return this.textures.createCanvas(key, w, h);
  }

  private repaint(): void {
    if (!this.look || !this.sys.isActive()) return;
    const L = this.layout;
    const r = L.ratio;
    const side = this.look.incoming.vx0 >= 0 ? 'left' : 'right';
    const m = Math.round(PARALLAX * L.ratio);
    const wide = {
      ...L,
      w: L.w + m * 2,
      ox: L.ox + m,
      x: (wx: number) => L.x(wx) + m,
    };
    const back = this.canvasTexture(
      'backdrop',
      Math.round(L.w + m * 2),
      Math.round(L.h)
    );
    if (back) {
      paintBackdrop(back.getCanvas(), wide, this.look.theme, side);
      back.refresh();
      if (!this.backdrop)
        this.backdrop = this.add.image(0, 0, 'backdrop').setDepth(D.backdrop);
      this.backdrop.setTexture('backdrop').setOrigin(0, 0).setPosition(-m, 0);
    }
    // The far landscape behind the empty pane drifts the most.
    const B = windowBox(L);
    const mx = Math.round(PARALLAX * r * 1.6);
    const my = Math.round(4 * r);
    const view = this.canvasTexture(
      'view',
      Math.ceil(B.w + mx * 2),
      Math.ceil(B.bot - B.top + my * 2)
    );
    if (view) {
      paintView(view.getCanvas(), L, this.look.theme, mx, my);
      view.refresh();
      if (!this.view) this.view = this.add.image(0, 0, 'view').setDepth(D.view);
      this.viewX = B.x0 - mx;
      this.view
        .setTexture('view')
        .setOrigin(0, 0)
        .setPosition(this.viewX, B.top - my);
    }
    // Daylight falling through the panes onto the floor.
    const box = shaftBox(L);
    const shafts = this.canvasTexture('shafts', box.w, box.h);
    if (shafts) {
      paintShafts(shafts.getCanvas(), L, this.look.theme);
      shafts.refresh();
      if (!this.shafts) {
        this.shafts = this.add
          .image(0, 0, 'shafts')
          .setDepth(D.shafts)
          .setBlendMode(Phaser.BlendModes.ADD);
      }
      this.shaftsX = box.x;
      this.shafts
        .setTexture('shafts')
        .setOrigin(0, 0)
        .setPosition(box.x, box.y);
    }
    this.paintVines();
    const glow = this.canvasTexture('glow', Math.round(L.w), Math.round(L.h));
    if (glow) {
      paintGlow(glow.getCanvas(), L, this.look.theme);
      glow.refresh();
      if (!this.glow) {
        this.glow = this.add
          .image(0, 0, 'glow')
          .setDepth(D.glow)
          .setBlendMode(Phaser.BlendModes.ADD);
      }
      this.glow.setTexture('glow').setOrigin(0, 0);
    }
    const vig = this.canvasTexture(
      'vignette',
      Math.round(L.w),
      Math.round(L.h)
    );
    if (vig) {
      paintVignette(vig.getCanvas(), L);
      vig.refresh();
      if (!this.vignette)
        this.vignette = this.add.image(0, 0, 'vignette').setDepth(D.vignette);
      this.vignette.setTexture('vignette').setOrigin(0, 0);
    }
    this.paintParcelTexture();
    this.placeLauncher(this.look.incoming);
    this.startAmbience();
    this.draw();
  }

  /** Each hanging vine on its own sprite, pivoting at the ceiling beam. */
  private paintVines(): void {
    const L = this.layout;
    vinePieces(L).forEach((p, i) => {
      const key = `vine-${i}`;
      const tex = this.canvasTexture(key, p.w, p.h);
      if (!tex) return;
      paintVine(tex.getCanvas(), L, p);
      tex.refresh();
      let vine = this.vines[i];
      if (!vine) {
        vine = {
          img: this.add.image(0, 0, key).setDepth(D.vines),
          ax: 0,
          amp: 0,
          phase: 0,
          period: 1,
        };
        this.vines[i] = vine;
      }
      vine.img
        .setTexture(key)
        .setOrigin((p.ax - p.x) / p.w, (p.ay - p.y) / p.h)
        .setPosition(p.ax, p.ay);
      vine.ax = p.ax;
      vine.amp = 0.014 + p.v * 0.004;
      vine.phase = i * 1.7 + (p.side === 'left' ? 0 : 0.9);
      vine.period = 4300 + p.v * 650 + (p.side === 'left' ? 0 : 420);
    });
  }

  private paintParcelTexture(): void {
    if (!this.look) return;
    const tex = this.canvasTexture('parcel', PARCEL_TEX, PARCEL_TEX);
    if (!tex) return;
    const key = `art-${this.look.material}`;
    const art = this.textures.exists(key)
      ? (this.textures.get(key).getSourceImage() as CanvasImageSource)
      : null;
    paintParcel(tex.getCanvas(), art, this.look.material, this.look.stamps);
    tex.refresh();
    this.parcel?.setTexture('parcel');
    const size = this.layout.len(this.look.radius * 3.3);
    this.parcel?.setDisplaySize(size, size);
    const { pad } = this.silhouette(
      'parcel-shade',
      tex.getCanvas(),
      size,
      size,
      4 * this.layout.ratio
    );
    this.parcelShade
      ?.setTexture('parcel-shade')
      .setOrigin(0.5, (pad + size * 0.55) / (size + pad * 2))
      .setScale(1)
      .setTint(0x10302b)
      .setAlpha(0.3);
  }

  /** Adds earlier stamps to the flying parcel's art. */
  setStamps(stamps: StampStyle[]): void {
    if (!this.look) return;
    this.look = { ...this.look, stamps };
    this.paintParcelTexture();
  }

  private startAmbience(): void {
    const L = this.layout;
    const r = L.ratio;
    this.motes?.destroy();
    this.wind?.destroy();
    this.motes = null;
    this.wind = null;
    if (this.reducedMotion || !this.look) return;
    this.motes = this.add
      .particles(0, 0, 'dot', {
        x: { min: L.x(0.3), max: L.x(0.75) },
        y: { min: L.y(0.85), max: L.y(0.1) },
        lifespan: 6000,
        frequency: 260,
        speedX: { min: -6 * r, max: 6 * r },
        speedY: { min: -4 * r, max: 5 * r },
        scale: { min: 0.06 * r, max: 0.14 * r },
        alpha: { start: 0, end: 0, ease: 'Sine.easeInOut' },
        tint: 0xfff4d8,
        blendMode: Phaser.BlendModes.ADD,
      })
      .setDepth(D.dust);
    this.motes.setParticleAlpha({
      onEmit: () => 0.5,
      onUpdate: (_p, _k, t) => Math.sin(t * Math.PI) * 0.55,
    });
    if (this.look.windAx !== 0) {
      const dir = Math.sign(this.look.windAx);
      this.wind = this.add
        .particles(0, 0, 'dot', {
          x: dir > 0 ? L.x(-0.05) : L.x(1.05),
          y: { min: L.y(0.95), max: L.y(0.25) },
          lifespan: 2400,
          frequency: 180,
          speedX: { min: dir * 160 * r, max: dir * 260 * r },
          scaleX: { start: 1.2 * r, end: 0.4 * r },
          scaleY: 0.06 * r,
          alpha: { start: 0.35, end: 0 },
          tint: 0xffffff,
        })
        .setDepth(D.dust);
    }
  }

  /**
   * The mailbox launcher stands at the manifest's real launch origin: its
   * mouth is exactly (x0, y0) and it faces into the room.
   */
  private placeLauncher(incoming: IncomingVector): void {
    const L = this.layout;
    if (!this.launcher || !this.gfxPipe) return;
    const right = incoming.vx0 < 0;
    const w = L.len(0.2);
    const h = (w * 170) / 120;
    const mx = L.x(incoming.x0);
    const my = L.y(incoming.y0);
    const ox = right ? 1 - 83 / 120 : 83 / 120;
    const oy = 36 / 170;
    this.tweens.killTweensOf(this.launcher);
    this.launcher
      .setFlipX(right)
      .setOrigin(ox, oy)
      .setDisplaySize(w, h)
      .setPosition(mx, my);
    this.launcherScale = { x: this.launcher.scaleX, y: this.launcher.scaleY };
    const r = L.ratio;
    // Thickness: the box's shaded side, set back toward the wall.
    this.launcherBack
      ?.setFlipX(right)
      .setOrigin(ox, oy)
      .setDisplaySize(w, h)
      .setPosition(mx + (right ? 5 : -5) * r, my - 4 * r);
    // A soft shadow on the wall behind it.
    const src = this.textures
      .get('mailbox')
      .getSourceImage() as CanvasImageSource;
    const shadeKey = 'mailbox-shade';
    const have = this.textures.exists(shadeKey)
      ? this.textures.get(shadeKey).getSourceImage()
      : null;
    const pad = Math.ceil(7 * r * 2);
    if (!have || Math.abs(have.width - Math.round(w + pad * 2)) > 1)
      this.silhouette(shadeKey, src, w, h, 7 * r);
    this.launcherShade
      ?.setTexture(shadeKey)
      .setFlipX(right)
      .setOrigin((pad + w * ox) / (w + pad * 2), (pad + h * oy) / (h + pad * 2))
      .setScale(1)
      .setTint(0x10302b)
      .setAlpha(0.32)
      .setPosition(mx + 9 * r, my + 9 * r);
    // A cream pedestal from the mailbox down to the floor.
    const g = this.gfxPipe;
    g.clear();
    const bodyCx = right
      ? mx + (w * (83 - 55)) / 120
      : mx - (w * (83 - 55)) / 120;
    const top = my + h * (1 - 36 / 170) - 6 * L.ratio;
    const pw = w * 0.42;
    if (top < L.floorY) {
      g.fillStyle(0x000000, 0.16);
      g.fillEllipse(bodyCx, L.floorY + 2 * L.ratio, pw * 2.2, 14 * L.ratio);
      g.fillStyle(0x1a0e05, 0.35);
      g.fillEllipse(bodyCx, L.floorY + 1 * L.ratio, pw * 1.5, 6 * L.ratio);
      g.fillStyle(0xd9c29e, 1);
      g.fillRoundedRect(bodyCx - pw / 2, top, pw, L.floorY - top, 6 * L.ratio);
      g.fillStyle(0xfff6e4, 1);
      g.fillRoundedRect(
        bodyCx - pw / 2 + 3 * L.ratio,
        top,
        pw * 0.45,
        L.floorY - top,
        5 * L.ratio
      );
      // The far side of the column turns away from the light.
      g.fillStyle(0xb79a70, 1);
      g.fillRoundedRect(bodyCx + pw * 0.22, top, pw * 0.28, L.floorY - top, {
        tl: 0,
        tr: 6 * L.ratio,
        bl: 0,
        br: 6 * L.ratio,
      });
      const bands = Math.max(1, Math.floor((L.floorY - top) / (40 * L.ratio)));
      for (let i = 1; i <= bands; i += 1) {
        g.fillStyle(0xa9443c, 1);
        g.fillRoundedRect(
          bodyCx - pw / 2 - 2 * L.ratio,
          top + ((L.floorY - top) * i) / (bands + 1) + 2.5 * L.ratio,
          pw + 4 * L.ratio,
          7 * L.ratio,
          3 * L.ratio
        );
        g.fillStyle(0xe5736a, 1);
        g.fillRoundedRect(
          bodyCx - pw / 2 - 2 * L.ratio,
          top + ((L.floorY - top) * i) / (bands + 1),
          pw + 4 * L.ratio,
          7 * L.ratio,
          3 * L.ratio
        );
      }
      g.fillStyle(0xe5736a, 1);
      g.fillRoundedRect(
        bodyCx - pw * 0.8,
        L.floorY - 10 * L.ratio,
        pw * 1.6,
        12 * L.ratio,
        6 * L.ratio
      );
    }
  }

  /** Where the mailbox mouth is, in world units. */
  get mouth(): Pt {
    const inc = this.look?.incoming;
    return inc ? { x: inc.x0, y: inc.y0 } : { x: 0.05, y: 0.66 };
  }

  // ------------------------------------------------------------ state in

  /**
   * `ease` glides the drawn net to a new spot (taps, keys, returning after a
   * catch) instead of snapping. Only drawing eases; inputs never do.
   */
  setCatcher(c: CatcherView, grabbed = false, ease = false): void {
    this.grabbed = grabbed;
    if (ease && !this.reducedMotion) {
      this.catcherTarget = c;
      this.catcher = { ...this.catcher, tension: c.tension };
    } else {
      this.catcher = c;
      this.catcherTarget = null;
    }
  }

  setCatcherVisible(on: boolean): void {
    this.catcherVisible = on;
  }

  setGhost(c: CatcherView | null): void {
    this.ghost = c;
  }

  setGuide(on: boolean): void {
    this.guideOn = on;
  }

  /** The parcel's world position, or null to hide it. */
  setParcel(p: Pt | null, spin = 0): void {
    this.parcelAt = p;
    this.parcelSpin = spin;
    if (p && this.trailing && !this.reducedMotion) {
      this.trail.push({ ...p });
      if (this.trail.length > 14) this.trail.shift();
    }
  }

  clearTrail(): void {
    this.trail = [];
    this.trailing = false;
  }

  /** A soft streak follows the parcel only while it flies. */
  beginTrail(): void {
    this.trail = [];
    this.trailing = true;
    this.idle = false;
  }

  /** The faint incoming trail: direction, never the landing spot. */
  setFaintTrail(points: Pt[]): void {
    this.faint = points;
  }

  resetNet(): void {
    this.busy.forEach((t) => t.stop());
    this.busy = [];
    this.netDepth = 0;
    this.netWobble = 0;
    this.gfxCrack?.clear();
    this.parcel?.setAlpha(1).setScale(this.parcel.scaleX, this.parcel.scaleY);
    if (this.look) this.paintParcelTexture();
  }

  /** Puts the parcel back at the launcher muzzle, ready to fly. */
  parcelAtLauncher(): void {
    if (!this.look) return;
    this.resetNet();
    this.clearTrail();
    this.setParcel({ x: this.look.incoming.x0, y: this.look.incoming.y0 });
    this.idle = true;
  }

  // -------------------------------------------------------------- frame

  override update(_time: number, delta: number): void {
    this.clock += delta;
    this.tick?.(delta);
    this.ease(delta);
    this.draw();
  }

  /** Presentation-only easing: the drawn net, the parallax focus, a lift. */
  private ease(ms: number): void {
    const t = this.catcherTarget;
    if (t) {
      const a = approach(ms, 45);
      const x = this.catcher.x + (t.x - this.catcher.x) * a;
      const y = this.catcher.y + (t.y - this.catcher.y) * a;
      const done = Math.abs(t.x - x) < 0.0005 && Math.abs(t.y - y) < 0.0005;
      this.catcher = done ? t : { x, y, tension: t.tension };
      if (done) this.catcherTarget = null;
    }
    const p = this.parcelAt;
    const goal =
      this.trailing && p ? this.catcher.x * 0.55 + p.x * 0.45 : this.catcher.x;
    const clamped = Math.min(0.85, Math.max(0.15, goal));
    this.focusX = this.reducedMotion
      ? 0.5
      : this.focusX + (clamped - this.focusX) * approach(ms, 320);
    this.shownTension = this.reducedMotion
      ? this.catcher.tension
      : this.shownTension +
        (this.catcher.tension - this.shownTension) * approach(ms, 90);
    this.grabLift +=
      ((this.grabbed ? 1 : 0) - this.grabLift) * approach(ms, 70);
  }

  private draw(): void {
    const L = this.layout;
    if (!this.look) return;
    const r = L.ratio;
    const still = this.reducedMotion;
    // Layered parallax: wall, the view through the window, light, vines.
    const m = PARALLAX * r;
    const W = -(this.focusX - 0.5) * m * 1.4;
    if (this.backdrop) this.backdrop.x = -m + W;
    if (this.view) this.view.x = this.viewX + W * DRIFT.view;
    if (this.shafts) {
      const drift = still ? 0 : Math.sin(this.clock / 7000) * 4 * r;
      this.shafts.x = this.shaftsX + W * DRIFT.shafts + drift;
      this.shafts.setAlpha(
        still
          ? 0.85
          : 0.8 +
              Math.sin(this.clock / 2900) * 0.12 +
              Math.sin(this.clock / 1130) * 0.05
      );
    }
    const wind = this.look.windAx;
    const bias = -Math.sign(wind) * 0.035;
    const gust = wind !== 0 ? 1.8 : 1;
    for (const v of this.vines) {
      v.img.x = v.ax + W * DRIFT.vines;
      v.img.rotation = still
        ? bias
        : bias +
          v.amp *
            gust *
            Math.sin((this.clock / v.period) * Math.PI * 2 + v.phase);
    }
    if (this.launcher && this.launcherBack) {
      this.launcherBack.setScale(this.launcher.scaleX, this.launcher.scaleY);
    }
    if (this.glow && !this.reducedMotion) {
      this.glow.setAlpha(0.88 + Math.sin(this.clock / 900) * 0.08);
    }
    this.drawTrail();
    this.drawGhost();
    this.drawCatcher();
    this.drawParcel();
  }

  private netAnchors(
    c: CatcherView,
    depth: number
  ): { ax: number; ay: number; bx: number; by: number; cy: number } {
    const w = this.look?.netWidth ?? 0.3;
    const soft = 1 - c.tension / TENSION_MAX;
    // Decorative only: a soft sling hangs deeper between taller anchors.
    const raise = 0.035 + 0.045 * soft;
    return {
      ax: c.x - w / 2,
      bx: c.x + w / 2,
      ay: c.y + raise,
      by: c.y + raise,
      cy: c.y - depth,
    };
  }

  /** Height of the cloth at world x: where a resting parcel sits. */
  private netSurfaceAt(c: CatcherView, depth: number, x: number): number {
    const { ax, ay, bx, cy } = this.netAnchors(c, depth);
    const t = Math.min(1, Math.max(0, (x - ax) / (bx - ax)));
    const ctrlY = 2 * cy - ay;
    return (1 - t) * (1 - t) * ay + 2 * (1 - t) * t * ctrlY + t * t * ay;
  }

  private curvePoints(
    c: CatcherView,
    depth: number,
    wobble: number,
    n = 18
  ): Pt[] {
    const { ax, ay, bx, cy } = this.netAnchors(c, depth);
    const ctrlY = 2 * cy - ay;
    const pts: Pt[] = [];
    for (let i = 0; i <= n; i += 1) {
      const t = i / n;
      const x = ax + (bx - ax) * t;
      const y = (1 - t) * (1 - t) * ay + 2 * (1 - t) * t * ctrlY + t * t * ay;
      const ripple =
        Math.sin(t * Math.PI * 3 + this.clock / 60) *
        wobble *
        Math.sin(t * Math.PI);
      pts.push({ x, y: y + ripple });
    }
    return pts;
  }

  private drawCatcher(): void {
    const L = this.layout;
    const g = this.gfxCatcher;
    const net = this.gfxNet;
    const guide = this.gfxGuide;
    if (!g || !net || !guide || !this.handle || !this.look) return;
    g.clear();
    net.clear();
    guide.clear();
    this.handle.setVisible(this.catcherVisible);
    this.handleShade?.setVisible(false);
    if (!this.catcherVisible) return;
    const c = { ...this.catcher, tension: this.shownTension };
    const depth = this.netDepth;
    const { ax, ay, bx, by } = this.netAnchors(c, 0);
    const r = L.ratio;
    const beam = Math.max(9 * r, L.len(0.034));
    // Wooden base plank on the rug.
    const baseL = L.x(ax - 0.06);
    const baseR = L.x(bx + 0.06);
    const baseTop = L.y(0.05);
    const baseBot = L.y(0.0);
    g.fillStyle(0x000000, 0.2);
    g.fillEllipse(
      (baseL + baseR) / 2,
      baseBot + 3 * r,
      baseR - baseL + 24 * r,
      12 * r
    );
    // Where the plank presses into the rug.
    g.fillStyle(0x1a0e05, 0.38);
    g.fillEllipse(
      (baseL + baseR) / 2,
      baseBot + 1 * r,
      baseR - baseL + 4 * r,
      5 * r
    );
    // The plank's top face, seen from just above.
    const lip = 7 * r;
    g.fillStyle(0xc88a52, 1);
    g.fillPoints(
      vecs([
        { x: baseL + 1 * r, y: baseTop + 4 * r },
        { x: baseL + 7 * r, y: baseTop - lip },
        { x: baseR - 7 * r, y: baseTop - lip },
        { x: baseR - 1 * r, y: baseTop + 4 * r },
      ]),
      true
    );
    g.fillStyle(0xf2c48e, 1);
    g.fillPoints(
      vecs([
        { x: baseL + 4 * r, y: baseTop + 2 * r },
        { x: baseL + 8 * r, y: baseTop - lip + 1.5 * r },
        { x: baseR - 8 * r, y: baseTop - lip + 1.5 * r },
        { x: baseR - 4 * r, y: baseTop + 2 * r },
      ]),
      true
    );
    g.fillStyle(0xa86a3a, 1);
    g.fillRoundedRect(baseL, baseTop, baseR - baseL, baseBot - baseTop, 6 * r);
    g.fillStyle(0xd99a5e, 1);
    g.fillRoundedRect(
      baseL,
      baseTop,
      baseR - baseL,
      (baseBot - baseTop) * 0.55,
      6 * r
    );
    g.fillStyle(0xffffff, 0.28);
    g.fillRoundedRect(
      baseL + 6 * r,
      baseTop + 2 * r,
      baseR - baseL - 12 * r,
      3 * r,
      2 * r
    );
    // Two slanted wooden legs, each from a foot joint up to its anchor.
    const feet = [
      { fx: ax + 0.045, tx: ax, ty: ay },
      { fx: bx - 0.045, tx: bx, ty: by },
    ];
    const footY = L.y(0.05);
    for (const f of feet) {
      const x0 = L.x(f.fx);
      const x1 = L.x(f.tx);
      const y1 = L.y(f.ty);
      g.lineStyle(beam + 3 * r, 0xb98a52, 1);
      g.lineBetween(x0, footY, x1, y1);
      g.lineStyle(beam, 0xe8c48c, 1);
      g.lineBetween(x0, footY, x1, y1);
      g.lineStyle(beam * 0.34, 0xc99a5e, 1);
      g.lineBetween(x0 + beam * 0.26, footY, x1 + beam * 0.26, y1);
      g.lineStyle(beam * 0.3, 0xf8e4bd, 1);
      g.lineBetween(x0 - beam * 0.18, footY, x1 - beam * 0.18, y1);
      for (const [jx, jy] of [
        [x0, footY],
        [x1, y1],
      ] as const) {
        g.fillStyle(0xb9483f, 1);
        g.fillCircle(jx, jy + 1.5 * r, beam * 0.95);
      }
      g.fillStyle(0xe5736a, 1);
      g.fillCircle(x0, footY, beam * 0.85);
      g.fillStyle(0xf3e3c3, 1);
      g.fillCircle(x0, footY, beam * 0.42);
    }
    // The knitted teal sling, darker when firm (shape and colour both).
    const firm = c.tension / TENSION_MAX;
    const top = this.curvePoints(c, depth, this.netWobble);
    const thick = L.len(0.03) + (1 - firm) * 4 * r;
    const px = top.map((p) => ({ x: L.x(p.x), y: L.y(p.y) }));
    // A hammock bowl: thin at the anchors, full in the middle.
    const bottom = px.map((p, i) => ({
      x: p.x,
      y:
        p.y + thick * (0.45 + Math.sin((i / (px.length - 1)) * Math.PI) * 1.05),
    }));
    const bandColor = Phaser.Display.Color.Interpolate.ColorWithColor(
      Phaser.Display.Color.ValueToColor(0x3cb8a8),
      Phaser.Display.Color.ValueToColor(0x16665d),
      100,
      firm * 100
    );
    const band = Phaser.Display.Color.GetColor(
      bandColor.r,
      bandColor.g,
      bandColor.b
    );
    net.fillStyle(0x000000, 0.16);
    net.fillPoints(
      vecs([
        ...px.map((p) => ({ x: p.x, y: p.y + thick * 0.8 })),
        ...bottom.map((p) => ({ x: p.x, y: p.y + thick * 0.8 })).reverse(),
      ]),
      true
    );
    net.fillStyle(band, 1);
    net.fillPoints(vecs([...px, ...bottom.slice().reverse()]), true);
    // Knit texture: little v stitches across the band.
    net.lineStyle(Math.max(1, 1.1 * r), 0x0e4a43, 0.35);
    for (let i = 1; i < px.length - 1; i += 1) {
      const a = px[i];
      const b = bottom[i];
      if (!a || !b) continue;
      const mid = (a.y + b.y) / 2;
      net.lineBetween(a.x - 3 * r, a.y + 3 * r, a.x, mid);
      net.lineBetween(a.x + 3 * r, a.y + 3 * r, a.x, mid);
      net.lineBetween(a.x - 3 * r, mid, a.x, b.y - 2 * r);
      net.lineBetween(a.x + 3 * r, mid, a.x, b.y - 2 * r);
    }
    net.lineStyle(Math.max(1.5, 1.6 * r), 0x7fe0d2, 0.7);
    net.strokePoints(vecs(px), false);
    // Cream running stitch along the inside edge.
    net.lineStyle(Math.max(1.5, 1.8 * r), 0xfff1d6, 0.95);
    const stitch = px.map((p, i) => ({
      x: p.x,
      y: p.y + (bottom[i]?.y ?? p.y) - p.y > 0 ? p.y + thick * 0.35 : p.y,
    }));
    for (let i = 1; i < stitch.length - 2; i += 2) {
      const a = stitch[i];
      const b = stitch[i + 1];
      if (a && b) net.lineBetween(a.x, a.y, b.x, b.y);
    }
    // Coral joint caps at the anchors.
    for (const [kx, ky] of [
      [ax, ay],
      [bx, by],
    ] as const) {
      const jx = L.x(kx);
      const jy = L.y(ky);
      net.fillStyle(0xb9483f, 1);
      net.fillCircle(jx, jy + 2 * r, beam * 1.15);
      net.fillStyle(0xe5736a, 1);
      net.fillCircle(jx, jy, beam * 1.1);
      net.fillStyle(0xdad7d0, 1);
      net.fillCircle(jx, jy, beam * 0.55);
      net.fillStyle(0xffffff, 0.75);
      net.fillCircle(jx - beam * 0.22, jy - beam * 0.25, beam * 0.2);
    }
    // Landing guide: exactly the collision plane and opening (RR-SIM-003).
    if (this.guideOn) {
      const gy = L.y(c.y);
      const gx0 = L.x(c.x - this.look.netWidth / 2);
      const gx1 = L.x(c.x + this.look.netWidth / 2);
      const dash = 6 * r;
      guide.lineStyle(Math.max(1.5, 2 * r), 0xffffff, 0.9);
      for (let x = gx0; x < gx1; x += dash * 2) {
        guide.lineBetween(x, gy, Math.min(gx1, x + dash), gy);
      }
      guide.lineStyle(Math.max(1.5, 2 * r), INK, 0.5);
      guide.lineBetween(gx0, gy - 5 * r, gx0, gy + 5 * r);
      guide.lineBetween(gx1, gy - 5 * r, gx1, gy + 5 * r);
    }
    // The centre handle hangs below the sling, above the player's finger.
    const hx = L.x(c.x);
    const hy = L.y(c.y - depth - 0.075);
    net.lineStyle(Math.max(3, 4 * r), 0x1d6e64, 1);
    net.lineBetween(hx, L.y(c.y - depth) + thick, hx, hy);
    // Grabbing lifts the knob: bigger, higher, its shadow further below.
    const lift = this.grabLift;
    const hs = Math.max(32 * r, L.len(0.075)) * (1 + 0.15 * lift);
    this.handle.setPosition(hx, hy - lift * 3 * r).setDisplaySize(hs, hs);
    this.handleShade
      ?.setVisible(true)
      .setPosition(hx + (2 + lift * 3) * r, hy + hs * 0.36 + lift * 7 * r)
      .setDisplaySize(hs * (0.9 + 0.25 * lift), hs * (0.36 + 0.08 * lift))
      .setAlpha(this.handle.alpha * (0.34 - 0.14 * lift));
  }

  private drawGhost(): void {
    const g = this.gfxGhost;
    if (!g) return;
    g.clear();
    const c = this.ghost;
    if (!c || !this.look) return;
    const L = this.layout;
    const r = L.ratio;
    const pts = this.curvePoints(c, 0, 0).map((p) => ({
      x: L.x(p.x),
      y: L.y(p.y),
    }));
    const pulse = 0.55 + Math.sin(this.clock / 280) * 0.2;
    // A glowing outline of a safe net: cloth, anchors and handle.
    g.lineStyle(L.len(0.03), TEAL_LIGHT, pulse * 0.25);
    g.strokePoints(vecs(pts), false);
    g.lineStyle(Math.max(2, 3 * r), CREAM, pulse);
    for (let i = 0; i < pts.length - 1; i += 2) {
      const a = pts[i];
      const b = pts[i + 1];
      if (a && b) g.lineBetween(a.x, a.y, b.x, b.y);
    }
    const first = pts[0];
    const last = pts[pts.length - 1];
    g.fillStyle(CREAM, pulse);
    if (first) g.fillCircle(first.x, first.y, 4 * r);
    if (last) g.fillCircle(last.x, last.y, 4 * r);
    g.lineStyle(Math.max(2, 2.5 * r), CREAM, pulse);
    g.strokeCircle(L.x(c.x), L.y(c.y - 0.075), Math.max(14 * r, L.len(0.035)));
  }

  private drawTrail(): void {
    const g = this.gfxTrail;
    if (!g) return;
    g.clear();
    const L = this.layout;
    const r = L.ratio;
    this.faint.forEach((p, i) => {
      const a = 0.85 * (1 - i / Math.max(1, this.faint.length));
      g.fillStyle(0x000000, a * 0.15);
      g.fillCircle(L.x(p.x), L.y(p.y) + 1.5 * r, 3.4 * r);
      g.fillStyle(0xffffff, a);
      g.fillCircle(L.x(p.x), L.y(p.y), 3.2 * r);
    });
    const n = this.trail.length;
    if (n < 2) return;
    const last = this.trail[n - 1];
    const prev = this.trail[Math.max(0, n - 4)];
    if (!last || !prev) return;
    // Dotted trail behind the parcel.
    this.trail.forEach((p, i) => {
      if (i % 2 || i > n - 3) return;
      g.fillStyle(0xffffff, (i / n) * 0.9);
      g.fillCircle(L.x(p.x), L.y(p.y), (2 + (i / n) * 3) * r);
    });
    // Three soft speed streaks along the direction of flight.
    const dx = L.x(last.x) - L.x(prev.x);
    const dy = L.y(last.y) - L.y(prev.y);
    const len = Math.hypot(dx, dy);
    if (len < 1) return;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const hx = L.x(last.x);
    const hy = L.y(last.y);
    const size = L.len(this.look?.radius ?? 0.035);
    [-0.7, 0, 0.7].forEach((o, i) => {
      const sx = hx - ux * size * 1.4 + nx * size * o;
      const sy = hy - uy * size * 1.4 + ny * size * o;
      const sl = size * (2.4 + (i === 1 ? 1 : 0));
      g.lineStyle(3 * r, 0xffffff, 0.55);
      g.lineBetween(sx, sy, sx - ux * sl, sy - uy * sl);
      g.lineStyle(1.5 * r, 0xffffff, 0.9);
      g.lineBetween(sx, sy, sx - ux * sl * 0.6, sy - uy * sl * 0.6);
    });
  }

  private drawParcel(): void {
    const L = this.layout;
    if (!this.parcel || !this.shadow || !this.look) return;
    const p = this.parcelAt;
    const on = p !== null;
    this.parcel.setVisible(on);
    this.shadow.setVisible(on);
    this.shadowCore?.setVisible(on);
    this.parcelShade?.setVisible(on);
    if (!p) return;
    const r = L.ratio;
    const bob =
      this.idle && !this.reducedMotion
        ? Math.sin(this.clock / 480) * 1.5 * r
        : 0;
    const px = L.x(p.x);
    const py = L.y(p.y) + bob;
    this.parcel.setPosition(px, py).setRotation(this.parcelSpin);
    this.parcelShade
      ?.setPosition(px + 3 * r, py + 8 * r)
      .setRotation(this.parcelSpin);
    // Contact shadow: broad and faint up high, small and dark near the floor.
    const height = Math.max(0, p.y);
    const lift = Math.min(1, height / 0.85);
    const size = L.len(this.look.radius * 3.8) * (1 - 0.55 * lift);
    this.shadow
      .setPosition(px, L.floorY + 2 * r)
      .setDisplaySize(size * 1.15, size * 0.3)
      .setAlpha(0.4 - 0.26 * lift);
    const near = Math.max(0, 1 - height / 0.22);
    this.shadowCore
      ?.setPosition(px, L.floorY + 2 * r)
      .setDisplaySize(size * 0.7, size * 0.14)
      .setAlpha(0.55 * near);
  }

  // ---------------------------------------------------------- previews

  /**
   * The outgoing choice (RR-GAME-008): every certified arc as it will fly
   * in the next room, the chosen one bold with its catch window marked.
   */
  showArcs(
    launches: readonly LaunchChoice[],
    selected: string | null,
    setupFor: (incoming: IncomingVector) => CatchSetup
  ): void {
    const g = this.gfxArcs;
    if (!g || !this.look) return;
    g.clear();
    const L = this.layout;
    const r = L.ratio;
    const chosen = launches.find((l) => l.id === selected) ?? null;
    if (selected !== this.lastArc && !this.reducedMotion) {
      const targets = [g, this.gfxRing].filter(
        (t): t is Phaser.GameObjects.Graphics => t !== null
      );
      this.tweens.killTweensOf(targets);
      targets.forEach((t) => t.setAlpha(0.2));
      this.tweens.add({
        targets,
        alpha: 1,
        duration: 240,
        ease: 'Sine.easeOut',
      });
    }
    this.lastArc = selected;
    for (const l of launches) {
      if (l === chosen) continue;
      const pts = flightPath(setupFor(l.incoming), 4, 4).map((p) => ({
        x: L.x(p.x),
        y: L.y(p.y),
      }));
      g.lineStyle(2 * r, 0xffffff, 0.18);
      g.strokePoints(vecs(pts), false);
    }
    if (!chosen) return;
    const setup = setupFor(chosen.incoming);
    const path = flightPath(setup, 4, 2);
    const { geometry } = setup;
    const reach = geometry.netWidth / 2 - geometry.radius;
    const win = path.filter(
      (p) =>
        p.vy < 0 &&
        p.y >= geometry.minY + geometry.radius &&
        p.y <= geometry.maxY + geometry.radius &&
        p.x >= geometry.minX - reach &&
        p.x <= geometry.maxX + reach
    );
    const target = win[Math.floor(win.length / 2)] ?? path[path.length - 1];
    if (!target) return;
    const end = path.indexOf(target);
    // Thick rounded white dashes from the mailbox mouth to the ring.
    const pts = path
      .slice(0, end + 1)
      .map((p) => ({ x: L.x(p.x), y: L.y(p.y) }));
    const dash = 16 * r;
    const gap = 11 * r;
    let carry = 0;
    let on = true;
    const segs: [number, number, number, number][] = [];
    for (let i = 1; i < pts.length; i += 1) {
      const a = pts[i - 1];
      const b = pts[i];
      if (!a || !b) continue;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      let t = 0;
      while (t < len) {
        const step = Math.min(len - t, (on ? dash : gap) - carry);
        if (on) {
          const x0 = a.x + ((b.x - a.x) * t) / len;
          const y0 = a.y + ((b.y - a.y) * t) / len;
          const x1 = a.x + ((b.x - a.x) * (t + step)) / len;
          const y1 = a.y + ((b.y - a.y) * (t + step)) / len;
          segs.push([x0, y0, x1, y1]);
        }
        t += step;
        carry += step;
        if (carry >= (on ? dash : gap) - 0.01) {
          carry = 0;
          on = !on;
        }
      }
    }
    for (const [x0, y0, x1, y1] of segs) {
      g.lineStyle(9 * r, 0x1d4a44, 0.28);
      g.lineBetween(x0, y0 + 2 * r, x1, y1 + 2 * r);
    }
    for (const [x0, y0, x1, y1] of segs) {
      g.fillStyle(0xffffff, 1);
      g.fillCircle(x0, y0, 3 * r);
      g.fillCircle(x1, y1, 3 * r);
      g.lineStyle(6 * r, 0xffffff, 1);
      g.lineBetween(x0, y0, x1, y1);
    }
    // Arrow head at the ring.
    const tip = pts[pts.length - 1];
    const before = pts[Math.max(0, pts.length - 4)];
    if (tip && before) {
      const ang = Math.atan2(tip.y - before.y, tip.x - before.x);
      g.fillStyle(0xffffff, 1);
      g.fillTriangle(
        tip.x,
        tip.y,
        tip.x - Math.cos(ang - 0.45) * 14 * r,
        tip.y - Math.sin(ang - 0.45) * 14 * r,
        tip.x - Math.cos(ang + 0.45) * 14 * r,
        tip.y - Math.sin(ang + 0.45) * 14 * r
      );
    }
    // A flat landing marker on the catch plane, with a flag standing on it:
    // where the next receiver's parcel will come down.
    const rg = this.gfxRing;
    if (!rg) return;
    rg.clear();
    this.setCatcherDim(true);
    const cx = L.x(target.x);
    const cy = L.y(Math.max(geometry.minY, target.y - geometry.radius));
    const rx = L.len(Math.max(0.07, reach * 0.95));
    const ry = rx * 0.26;
    // Soft glow and a translucent disc lying flat.
    for (let i = 6; i >= 1; i -= 1) {
      rg.fillStyle(0x7dff8a, 0.035);
      rg.fillEllipse(cx, cy, rx * 2 + i * 7 * r, ry * 2 + i * 2.6 * r);
    }
    rg.fillStyle(0x7dff8a, 0.2);
    rg.fillEllipse(cx, cy, rx * 2, ry * 2);
    rg.fillStyle(0xffffff, 0.18);
    rg.fillEllipse(cx, cy - ry * 0.25, rx * 1.2, ry * 0.9);
    // Dashed rim: short segments along the ellipse, thicker at the front.
    const dashes = 22;
    for (let i = 0; i < dashes; i += 1) {
      const t0 = (i / dashes) * Math.PI * 2;
      const t1 = t0 + (Math.PI * 2) / dashes / 1.8;
      const front = Math.sin((t0 + t1) / 2) > 0;
      const p0 = { x: cx + Math.cos(t0) * rx, y: cy + Math.sin(t0) * ry };
      const pm = {
        x: cx + Math.cos((t0 + t1) / 2) * rx,
        y: cy + Math.sin((t0 + t1) / 2) * ry,
      };
      const p1 = { x: cx + Math.cos(t1) * rx, y: cy + Math.sin(t1) * ry };
      rg.lineStyle((front ? 4.5 : 3) * r, 0x5fe36c, front ? 1 : 0.8);
      rg.lineBetween(p0.x, p0.y, pm.x, pm.y);
      rg.lineBetween(pm.x, pm.y, p1.x, p1.y);
    }
    // The flag stands on the marker, slightly behind its centre.
    const fx = cx + rx * 0.38;
    const fy = cy - ry * 0.25;
    const pole = L.len(0.1);
    rg.fillStyle(0x1f6e40, 0.35);
    rg.fillEllipse(fx, fy + 1.5 * r, 10 * r, 3.5 * r);
    rg.lineStyle(3.2 * r, 0xffffff, 1);
    rg.lineBetween(fx, fy, fx, fy - pole);
    rg.fillStyle(0xffffff, 1);
    rg.fillCircle(fx, fy - pole, 2.6 * r);
    rg.fillStyle(0x43a047, 1);
    rg.fillTriangle(
      fx + 1.5 * r,
      fy - pole,
      fx + L.len(0.055),
      fy - pole + L.len(0.018),
      fx + 1.5 * r,
      fy - pole + L.len(0.036)
    );
    rg.fillStyle(0xffffff, 0.35);
    rg.fillTriangle(
      fx + 1.5 * r,
      fy - pole,
      fx + L.len(0.03),
      fy - pole + L.len(0.01),
      fx + 1.5 * r,
      fy - pole + L.len(0.016)
    );
    this.placeLauncher(chosen.incoming);
  }

  /**
   * While preparing the handoff the player's own cradle steps back, so the
   * arc and marker read as the next receiver's landing, not this net.
   */
  private setCatcherDim(dim: boolean): void {
    const parts = [this.gfxCatcher, this.gfxNet, this.gfxGuide].filter(
      (t): t is NonNullable<typeof t> => t !== null
    );
    type Fadable = { alpha: number; setAlpha: (a: number) => unknown };
    const fades: [Fadable[], number][] = [
      [parts, dim ? 0.32 : 1],
      [this.handle ? [this.handle] : [], dim ? 0 : 1],
    ];
    for (const [targets, alpha] of fades) {
      if (targets.length === 0) continue;
      if (targets.every((t) => Math.abs(t.alpha - alpha) < 0.01)) continue;
      this.tweens.killTweensOf(targets);
      if (this.reducedMotion) targets.forEach((t) => t.setAlpha(alpha));
      else
        this.tweens.add({
          targets,
          alpha,
          duration: 260,
          ease: 'Sine.easeOut',
        });
    }
  }

  clearArcs(): void {
    this.lastArc = null;
    this.gfxArcs?.clear();
    this.gfxRing?.clear();
    this.setCatcherDim(false);
    if (this.look) this.placeLauncher(this.look.incoming);
  }

  // ------------------------------------------------------------ effects

  /** Recoil and a puff of dust as the launcher fires. */
  playLaunch(): void {
    const L = this.layout;
    if (!this.look || !this.launcher) return;
    const { x0, y0 } = this.look.incoming;
    if (!this.reducedMotion) {
      this.puffs?.explode(10, L.x(x0), L.y(y0));
      const launcher = this.launcher;
      const { x: sx, y: sy } = this.launcherScale;
      this.tweens.killTweensOf(launcher);
      launcher.setScale(sx, sy);
      this.tweens.add({
        targets: launcher,
        scaleX: sx * 1.06,
        scaleY: sy * 0.86,
        duration: 80,
        ease: 'Quad.easeOut',
        onComplete: () => {
          this.tweens.add({
            targets: launcher,
            scaleX: sx,
            scaleY: sy,
            duration: 420,
            ease: 'Back.easeOut',
          });
        },
      });
    }
  }

  /** The caught parcel hops into the mailbox mouth, ready to go. */
  parcelToMouth(onDone?: () => void): void {
    this.idle = false;
    const start = this.parcelAt ?? { x: 0.5, y: 0.4 };
    const m = this.mouth;
    const dest = {
      x: m.x + (this.look && this.look.incoming.vx0 < 0 ? -0.02 : 0.02),
      y: m.y,
    };
    this.netDepth = 0;
    this.tweens.addCounter({
      from: 0,
      to: 1,
      duration: this.reducedMotion ? 120 : 650,
      ease: 'Sine.easeInOut',
      onUpdate: (tw) => {
        const t = tw.getValue() ?? 0;
        const hop = this.reducedMotion ? 0 : Math.sin(t * Math.PI) * 0.12;
        this.setParcel(
          {
            x: start.x + (dest.x - start.x) * t,
            y: start.y + (dest.y - start.y) * t + hop,
          },
          (1 - t) * this.parcelSpin
        );
      },
      onComplete: () => {
        this.idle = true;
        onDone?.();
      },
    });
  }

  /**
   * Shows a verified outcome. The ~800 ms settle is feedback only; the
   * result was fixed at first contact (RR-GAME-005).
   */
  playOutcome(outcome: CatchOutcome, onDone: () => void): void {
    const L = this.layout;
    const contact = outcome.contact;
    const d = outcome.diagnostics;
    const reduced = this.reducedMotion;
    this.idle = false;
    const finish = (): void => onDone();
    const fall = (
      fromX: number,
      fromY: number,
      toX: number,
      ms: number,
      then?: () => void
    ): void => {
      const radius = this.look?.radius ?? 0.035;
      this.tweens.addCounter({
        from: 0,
        to: 1,
        duration: reduced ? 160 : ms,
        ease: 'Quad.easeIn',
        onUpdate: (tw) => {
          const t = tw.getValue() ?? 0;
          this.setParcel(
            { x: fromX + (toX - fromX) * t, y: fromY + (radius - fromY) * t },
            this.parcelSpin + t * 0.8
          );
        },
        onComplete: () => {
          this.thud(toX);
          if (!reduced) {
            this.tweens.addCounter({
              from: 0,
              to: 1,
              duration: 260,
              ease: 'Sine.easeOut',
              yoyo: true,
              onUpdate: (tw) => {
                const t = tw.getValue() ?? 0;
                this.setParcel(
                  { x: toX + t * 0.01, y: radius + t * 0.035 },
                  this.parcelSpin
                );
              },
            });
          }
          then?.();
        },
      });
    };
    this.clearTrail();
    if (!contact || !d) {
      // A clean miss: the flight already ended at the floor or the wall.
      this.thud(outcome.endX);
      window.setTimeout(finish, reduced ? 250 : 700);
      return;
    }
    const startX = contact.contactX;
    const startY = contact.catcherY + (this.look?.radius ?? 0.035);
    const spring = (
      target: number,
      ms: number,
      overshoot: number,
      then: () => void
    ): void => {
      this.tweens.addCounter({
        from: 0,
        to: 1,
        duration: reduced ? 180 : ms,
        ease: reduced ? 'Sine.easeOut' : 'Linear',
        onUpdate: (tw) => {
          const t = tw.getValue() ?? 0;
          const shape = reduced
            ? t
            : 1 - Math.exp(-5 * t) * Math.cos(t * Math.PI * 2.2 * overshoot);
          this.netDepth = target * shape;
          this.netWobble = reduced ? 0 : (1 - t) * 0.006;
        },
        onComplete: then,
      });
    };
    switch (outcome.result) {
      case 'SAFE': {
        const q = d.compression;
        this.sparkle(L.x(contact.catcherX), L.y(contact.catcherY));
        this.tweens.addCounter({
          from: 0,
          to: 1,
          duration: reduced ? 180 : 800,
          onUpdate: (tw) => {
            const t = tw.getValue() ?? 0;
            const x = startX + d.drift * Math.min(1, t * 1.6);
            const surface = this.netSurfaceAt(this.catcher, this.netDepth, x);
            this.setParcel(
              { x, y: surface + (this.look?.radius ?? 0.035) * 0.9 },
              this.parcelSpin * (1 - t)
            );
          },
        });
        spring(q, 800, 1.2, () => {
          this.tweens.addCounter({
            from: this.netDepth,
            to: q * 0.6,
            duration: reduced ? 80 : 260,
            ease: 'Sine.easeOut',
            onUpdate: (tw) => {
              this.netDepth = tw.getValue() ?? 0;
            },
            onComplete: finish,
          });
        });
        break;
      }
      case 'BOTTOM_OUT': {
        const room = d.room;
        this.tweens.addCounter({
          from: 0,
          to: 1,
          duration: reduced ? 160 : 420,
          ease: 'Quad.easeIn',
          onUpdate: (tw) => {
            const t = tw.getValue() ?? 0;
            this.netDepth = (room + 0.02) * t;
            this.setParcel(
              {
                x: startX,
                y:
                  contact.catcherY -
                  this.netDepth +
                  (this.look?.radius ?? 0.035) * 0.9,
              },
              this.parcelSpin
            );
          },
          onComplete: () => {
            this.thud(startX);
            spring(room * 0.7, 500, 1, finish);
          },
        });
        break;
      }
      case 'SHOCK': {
        this.netDepth = d.compression * 0.5;
        this.jolt(L.x(contact.catcherX), L.y(contact.catcherY));
        this.tweens.addCounter({
          from: 0,
          to: 1,
          duration: reduced ? 200 : 620,
          ease: 'Sine.easeOut',
          onUpdate: (tw) => {
            const t = tw.getValue() ?? 0;
            const hop = reduced ? 0 : Math.sin(t * Math.PI) * 0.06;
            this.netDepth = d.compression * 0.5 * (1 - t);
            this.setParcel(
              { x: startX + d.drift * t, y: startY + hop },
              this.parcelSpin +
                (reduced ? 0 : Math.sin(t * 20) * 0.15 * (1 - t))
            );
          },
          onComplete: finish,
        });
        break;
      }
      case 'SIDE_ESCAPE': {
        const dir = d.xEnd >= contact.catcherX ? 1 : -1;
        const edge =
          contact.catcherX + dir * ((this.look?.netWidth ?? 0.3) / 2 + 0.02);
        spring(d.compression * 0.6, 400, 1, () => undefined);
        this.tweens.addCounter({
          from: 0,
          to: 1,
          duration: reduced ? 160 : 380,
          ease: 'Quad.easeIn',
          onUpdate: (tw) => {
            const t = tw.getValue() ?? 0;
            this.setParcel(
              {
                x: startX + (edge - startX) * t,
                y: startY - this.netDepth * (1 - t) + 0.02 * t,
              },
              this.parcelSpin + dir * t * 1.2
            );
          },
          onComplete: () =>
            fall(edge, startY + 0.02, edge + dir * 0.04, 380, () =>
              window.setTimeout(finish, 200)
            ),
        });
        break;
      }
      case 'MISS': {
        // Landed on the rim: it bounces off to the side it hit.
        const dir = contact.contactX >= contact.catcherX ? 1 : -1;
        this.netWobble = 0.004;
        fall(startX, startY + 0.02, startX + dir * 0.08, 520, () =>
          window.setTimeout(finish, 200)
        );
        break;
      }
    }
  }

  private thud(x: number): void {
    const L = this.layout;
    if (this.reducedMotion) return;
    this.dust?.explode(14, L.x(x), L.floorY);
    this.cameras.main.shake(140, 0.004);
  }

  private sparkle(x: number, y: number): void {
    if (this.reducedMotion) return;
    this.sparks?.explode(26, x, y);
  }

  private jolt(x: number, y: number): void {
    const g = this.gfxCrack;
    const L = this.layout;
    if (!g) return;
    g.clear();
    const r = L.ratio;
    // Zigzag shock marks around the impact; a shape, not only a colour.
    g.lineStyle(3 * r, CORAL, 1);
    for (const dir of [-1, 1]) {
      g.beginPath();
      g.moveTo(x + dir * 18 * r, y - 4 * r);
      g.lineTo(x + dir * 26 * r, y - 14 * r);
      g.lineTo(x + dir * 22 * r, y - 18 * r);
      g.lineTo(x + dir * 32 * r, y - 30 * r);
      g.strokePath();
    }
    if (!this.reducedMotion) this.cameras.main.shake(180, 0.006);
    window.setTimeout(() => g.clear(), 900);
  }

  /** Off it goes: into the launcher and up the tube, or delivered. */
  playSend(deliver: boolean, onDone: () => void): void {
    const L = this.layout;
    if (!this.look) {
      onDone();
      return;
    }
    const reduced = this.reducedMotion;
    this.netDepth = 0;
    this.idle = false;
    if (deliver) {
      const start = this.parcelAt ?? this.mouth;
      this.tweens.addCounter({
        from: 0,
        to: 1,
        duration: reduced ? 300 : 1300,
        ease: 'Cubic.easeInOut',
        onUpdate: (tw) => {
          const t = tw.getValue() ?? 0;
          this.setParcel(
            {
              x: start.x + (0.5 - start.x) * t,
              y: start.y + (0.78 - start.y) * t,
            },
            Math.sin(t * Math.PI) * 0.3
          );
        },
        onComplete: () => {
          if (!reduced) this.confetti?.explode(70, L.x(0.5), L.y(0.78));
          window.setTimeout(onDone, reduced ? 100 : 700);
        },
      });
      return;
    }
    const go = (): void => {
      this.playLaunch();
      if (!reduced)
        this.sparks?.explode(16, L.x(this.mouth.x), L.y(this.mouth.y));
      window.setTimeout(onDone, reduced ? 80 : 420);
    };
    const at = this.parcelAt;
    const m = this.mouth;
    if (at && Math.abs(at.x - m.x) < 0.05 && Math.abs(at.y - m.y) < 0.05) go();
    else this.parcelToMouth(go);
  }

  /** Stops loose tweens and expensive ambience while hidden. */
  settle(): void {
    this.tweens.killAll();
  }
}
