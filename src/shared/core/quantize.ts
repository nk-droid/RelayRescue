/**
 * The one shared rounding rule (RR-SIM-001): state values are kept at 10^-6
 * world units, rounding half away from zero. Client and server both call this
 * after every authoritative calculation, so replays agree bit for bit.
 */
export const QUANTUM = 1_000_000;

export const roundHalfAway = (value: number): number => {
  const r = Math.floor(Math.abs(value) + 0.5);
  return value < 0 && r !== 0 ? -r : r;
};

export const q = (value: number): number => {
  if (!Number.isFinite(value)) {
    throw new RangeError('A simulation value was not a finite number.');
  }
  return roundHalfAway(value * QUANTUM) / QUANTUM;
};

export const clamp = (value: number, lo: number, hi: number): number =>
  value < lo ? lo : value > hi ? hi : value;
