import {
  INPUT_SCALE,
  INPUT_STRIDE,
  MAX_FRAMES,
  MAX_TICKS,
  TENSION_MAX,
} from './constants.ts';
import type { Geometry, InputFrame } from './types.ts';

/** Strict runtime schemas: unknown fields and odd numbers are refused. */

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isInt = (
  value: unknown,
  lo: number,
  hi: number
): value is number =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= lo &&
  value <= hi;

/** True when the object has exactly these keys (RR data contract). */
export const hasOnlyKeys = (
  value: Record<string, unknown>,
  allowed: readonly string[],
  required: readonly string[] = allowed
): boolean =>
  Object.keys(value).every((k) => allowed.includes(k)) &&
  required.every((k) => k in value);

const FRAME_KEYS = ['tick', 'targetX1000', 'targetY1000', 'tensionIndex'];

export const inputBounds = (
  geometry: Pick<Geometry, 'minX' | 'maxX' | 'minY' | 'maxY'>
): { minX: number; maxX: number; minY: number; maxY: number } => ({
  minX: Math.round(geometry.minX * INPUT_SCALE),
  maxX: Math.round(geometry.maxX * INPUT_SCALE),
  minY: Math.round(geometry.minY * INPUT_SCALE),
  maxY: Math.round(geometry.maxY * INPUT_SCALE),
});

export const parseFrame = (
  value: unknown,
  geometry: Pick<Geometry, 'minX' | 'maxX' | 'minY' | 'maxY'>
): InputFrame | null => {
  if (!isRecord(value) || !hasOnlyKeys(value, FRAME_KEYS)) return null;
  const b = inputBounds(geometry);
  const { tick, targetX1000, targetY1000, tensionIndex } = value;
  if (
    !isInt(tick, 0, MAX_TICKS) ||
    tick % INPUT_STRIDE !== 0 ||
    !isInt(targetX1000, b.minX, b.maxX) ||
    !isInt(targetY1000, b.minY, b.maxY) ||
    !isInt(tensionIndex, 0, TENSION_MAX)
  ) {
    return null;
  }
  return { tick, targetX1000, targetY1000, tensionIndex };
};

/**
 * RR-SIM-002: a monotonic log, tick zero first, at most one record per four
 * ticks and 121 records in all. NaN, infinity, out-of-bounds targets,
 * duplicate or decreasing ticks all reject the whole log.
 */
export const parseFrames = (
  value: unknown,
  geometry: Pick<Geometry, 'minX' | 'maxX' | 'minY' | 'maxY'>
): InputFrame[] | null => {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_FRAMES) {
    return null;
  }
  const frames: InputFrame[] = [];
  for (const raw of value) {
    const frame = parseFrame(raw, geometry);
    if (!frame) return null;
    const last = frames[frames.length - 1];
    if (last ? frame.tick <= last.tick : frame.tick !== 0) return null;
    frames.push(frame);
  }
  return frames;
};

/** A stable JSON form with sorted keys, so hashes do not depend on order. */
export const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
};

/**
 * A 64-bit non-cryptographic hash (two seeded cyrb53 lanes). It identifies
 * inputs and content; it is not proof of anything (RR-VERIFY-001).
 */
export const hashText = (text: string): string => {
  const lane = (seed: number): string => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
    h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
    h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0))
      .toString(16)
      .padStart(14, '0');
  };
  return `${lane(1)}${lane(7)}`;
};

export const hashOf = (value: unknown): string => hashText(canonical(value));
