import * as Phaser from 'phaser';
import { Room } from './Room.ts';

/** Owns the one Phaser game and keeps its canvas the size of its frame. */
export class BoardHost {
  readonly room = new Room();
  private readonly game: Phaser.Game;
  private readonly frame: HTMLElement;

  constructor(frame: HTMLElement) {
    this.frame = frame;
    const { w, h, ratio } = this.measure();
    this.room.setRatio(ratio);
    this.game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: frame,
      backgroundColor: '#243C42',
      scale: {
        mode: Phaser.Scale.NONE,
        width: w * ratio,
        height: h * ratio,
        zoom: 1 / ratio,
      },
      render: { antialias: true, powerPreference: 'low-power' },
      audio: { noAudio: true },
      input: { keyboard: false, mouse: false, touch: false },
      banner: false,
      scene: this.room,
    });
    new ResizeObserver(() => this.resize()).observe(frame);
  }

  private measure(): { w: number; h: number; ratio: number } {
    return {
      w: Math.max(1, Math.round(this.frame.clientWidth)),
      h: Math.max(1, Math.round(this.frame.clientHeight)),
      ratio: Math.min(2, Math.max(1, window.devicePixelRatio || 1)),
    };
  }

  private resize(): void {
    const { w, h, ratio } = this.measure();
    if (w < 20 || h < 20 || !this.game.isBooted) return;
    this.room.setRatio(ratio);
    this.game.scale.setZoom(1 / ratio);
    this.game.scale.resize(Math.round(w * ratio), Math.round(h * ratio));
  }

  /** CSS pixels inside the frame to world coordinates. */
  toWorld(cssX: number, cssY: number): { x: number; y: number } {
    const r = this.room.layout.ratio;
    return this.room.layout.toWorld(cssX * r, cssY * r);
  }

  /** World coordinates to CSS pixels inside the frame. */
  toCss(x: number, y: number): { x: number; y: number } {
    const L = this.room.layout;
    return { x: L.x(x) / L.ratio, y: L.y(y) / L.ratio };
  }

  /** The room only runs while it is on screen (RR-UI-004). */
  setActive(active: boolean): void {
    if (active) {
      this.game.loop.wake();
      this.resize();
    } else {
      this.room.settle();
      this.game.loop.sleep();
    }
  }
}
