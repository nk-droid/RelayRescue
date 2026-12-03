/**
 * Maps the unit-square room to the canvas. Rendering may scale and
 * letterbox the room; collision geometry never changes (Section 4.1).
 * All values are device pixels.
 */
export type Layout = {
  w: number;
  h: number;
  ratio: number;
  /** Device pixels per world unit. */
  s: number;
  /** Canvas x of world x = 0. */
  ox: number;
  /** Canvas y of the floor (world y = 0). */
  floorY: number;
  x: (wx: number) => number;
  y: (wy: number) => number;
  len: (wl: number) => number;
  toWorld: (px: number, py: number) => { x: number; y: number };
};

/** `bottom` reserves device pixels of floor under the overlaid controls. */
export const makeLayout = (
  w: number,
  h: number,
  ratio: number,
  bottom = 0
): Layout => {
  const floorBand = Math.max(22 * ratio, h * 0.075, Math.min(bottom, h * 0.32));
  const topPad = Math.max(10 * ratio, h * 0.03);
  const s = Math.max(10, Math.min(w * 0.985, h - floorBand - topPad));
  const ox = (w - s) / 2;
  const floorY = h - floorBand;
  return {
    w,
    h,
    ratio,
    s,
    ox,
    floorY,
    x: (wx) => ox + wx * s,
    y: (wy) => floorY - wy * s,
    len: (wl) => wl * s,
    toWorld: (px, py) => ({ x: (px - ox) / s, y: (floorY - py) / s }),
  };
};
