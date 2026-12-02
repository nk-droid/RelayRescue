import {
  FLOOR_CLEARANCE,
  FORCE_BASE,
  FORCE_RANGE,
  MAX_COMPRESSION,
  SCORE_WEIGHTS,
  SIDE_ENERGY_SHARE,
  TENSION_MAX,
} from './constants.ts';
import { clamp, q, roundHalfAway } from './quantize.ts';
import type {
  CatchResult,
  Contact,
  Diagnostics,
  Geometry,
  Material,
  MissSide,
} from './types.ts';

/**
 * The bounded absorber (Section 4.2). A soft net needs more room to stop a
 * parcel; a firm net gives it a bigger shock. This is a deliberately small
 * game model, not a cloth solver.
 */

export type Judgement = {
  result: CatchResult;
  careScore: number | null;
  diagnostics: Diagnostics;
  /** For a rim miss: which side of the opening the parcel landed on. */
  missSide: MissSide | null;
};

/** Effective braking force for a tension index (0 soft … 20 firm). */
export const forceFor = (tensionIndex: number): number =>
  q(FORCE_BASE + FORCE_RANGE * q(tensionIndex / TENSION_MAX));

/** Available compression above the floor for a net at height y. */
export const roomAt = (catcherY: number, radius: number): number =>
  q(Math.min(MAX_COMPRESSION, catcherY - radius - FLOOR_CLEARANCE));

export const diagnose = (
  contact: Contact,
  material: Material,
  geometry: Pick<Geometry, 'netWidth' | 'radius'>
): Diagnostics => {
  const m = material.mass;
  const force = forceFor(contact.tensionIndex);
  const vDown = q(Math.max(0, -(contact.parcelVy - contact.catcherVy)));
  const vSide = q(contact.parcelVx - contact.catcherVx);
  const energy = q(
    0.5 * m * (vDown * vDown + SIDE_ENERGY_SHARE * vSide * vSide)
  );
  const compression = q(energy / force);
  const room = roomAt(contact.catcherY, geometry.radius);
  if (room <= 0) throw new RangeError('A net with no room is invalid content.');
  const shock = q(force / m);
  const stopTime = q((m * vDown) / force);
  const drift = q((vSide * stopTime) / 2);
  const halfOpening = q(geometry.netWidth / 2 - geometry.radius);
  const xEnd = q(contact.contactX + drift);
  return {
    force,
    vDown,
    vSide,
    energy,
    compression,
    room,
    shock,
    safeShock: material.safeShock,
    stopTime,
    drift,
    halfOpening,
    xEnd,
  };
};

/** RR-SCORE-001, quantizing each named margin as the checked example does. */
export const careScoreOf = (contact: Contact, d: Diagnostics): number => {
  const shockMargin = q(clamp(1 - d.shock / d.safeShock, 0, 1));
  const depthMargin = q(clamp(1 - d.compression / d.room, 0, 1));
  const centerMargin = q(
    clamp(
      1 -
        Math.abs(contact.contactX + d.drift / 2 - contact.catcherX) /
          d.halfOpening,
      0,
      1
    )
  );
  return roundHalfAway(
    50 +
      50 *
        (SCORE_WEIGHTS.shock * shockMargin +
          SCORE_WEIGHTS.depth * depthMargin +
          SCORE_WEIGHTS.center * centerMargin)
  );
};

/**
 * RR-SIM-004/005: safe only when the parcel lands inside the usable opening,
 * stays inside it while stopping, fits the room and stays under its shock
 * limit. Equal boundaries count as safe. Precedence: a rim miss first, then
 * the largest normalized post-contact violation, ties broken in the order
 * side escape, bottom-out, shock.
 */
export const judge = (
  contact: Contact,
  material: Material,
  geometry: Pick<Geometry, 'netWidth' | 'radius'>
): Judgement => {
  const d = diagnose(contact, material, geometry);
  const offset = q(contact.contactX - contact.catcherX);
  if (Math.abs(offset) > d.halfOpening) {
    return {
      result: 'MISS',
      careScore: null,
      diagnostics: d,
      missSide: offset < 0 ? 'left' : 'right',
    };
  }
  const escape = q(Math.abs(d.xEnd - contact.catcherX) - d.halfOpening);
  const violations: [CatchResult, number][] = [
    ['SIDE_ESCAPE', escape > 0 ? escape / d.halfOpening : 0],
    [
      'BOTTOM_OUT',
      d.compression > d.room ? (d.compression - d.room) / d.room : 0,
    ],
    [
      'SHOCK',
      d.shock > d.safeShock ? (d.shock - d.safeShock) / d.safeShock : 0,
    ],
  ];
  let worst: [CatchResult, number] | null = null;
  for (const v of violations) {
    if (v[1] > 0 && (!worst || v[1] > worst[1])) worst = v;
  }
  if (worst) {
    return {
      result: worst[0],
      careScore: null,
      diagnostics: d,
      missSide: null,
    };
  }
  return {
    result: 'SAFE',
    careScore: careScoreOf(contact, d),
    diagnostics: d,
    missSide: null,
  };
};

/** Margins left on each limit, used by certification (RR-SIM-006). */
export const clearances = (
  contact: Contact,
  d: Diagnostics
): { shock: number; depth: number; side: number } => ({
  shock: 1 - d.shock / d.safeShock,
  depth: 1 - d.compression / d.room,
  side:
    1 -
    Math.max(
      Math.abs(contact.contactX - contact.catcherX),
      Math.abs(d.xEnd - contact.catcherX)
    ) /
      d.halfOpening,
});
