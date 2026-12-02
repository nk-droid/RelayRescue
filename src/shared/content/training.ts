import {
  BOUNDS,
  GRAVITY,
  NET_WIDTH,
  PARCEL_RADIUS,
} from '../core/constants.ts';
import type { CatchSetup, IncomingVector, Witness } from '../core/types.ts';

/**
 * Authored training parcels (RR-UX-002). They never touch today's relay
 * seed, so practising reveals nothing about the official parcel.
 */
export type TrainingParcel = {
  id: string;
  name: string;
  incoming: IncomingVector;
  /** A certified still solution, drawn as the tutorial's ghost catcher. */
  ghost: Witness;
};

export const TRAINING: TrainingParcel[] = [
  {
    id: 'training-lob',
    name: 'Training parcel: an easy lob',
    incoming: { x0: 0.05, y0: 0.68, vx0: 0.46, vy0: 0.34 },
    ghost: { x1000: 490, y1000: 500, tensionIndex: 3 },
  },
  {
    id: 'training-mirror',
    name: 'Training parcel: from the right',
    incoming: { x0: 0.95, y0: 0.7, vx0: -0.5, vy0: 0.42 },
    ghost: { x1000: 390, y1000: 480, tensionIndex: 4 },
  },
  {
    id: 'training-flat',
    name: 'Training parcel: a flat throw',
    incoming: { x0: 0.05, y0: 0.62, vx0: 0.7, vy0: 0.16 },
    ghost: { x1000: 500, y1000: 480, tensionIndex: 2 },
  },
];

export const trainingSetup = (parcel: TrainingParcel): CatchSetup => ({
  incoming: parcel.incoming,
  geometry: { radius: PARCEL_RADIUS, netWidth: NET_WIDTH, ...BOUNDS },
  material: { id: 'padded', mass: 1, safeShock: 4 },
  gravity: GRAVITY,
  windAx: 0,
});
