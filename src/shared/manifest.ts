import type { DayKey } from './dates.ts';
import type { Geometry, LaunchChoice, Material } from './core/types.ts';

/** The rule that changes from day to day (Section 6.2). */
export type ModifierId =
  | 'standard'
  | 'fragile'
  | 'heavy'
  | 'breeze'
  | 'narrow'
  | 'express'
  | 'celebration';

export type ThemeId =
  | 'workshop'
  | 'porcelain'
  | 'foundry'
  | 'breezy'
  | 'lamplight'
  | 'express'
  | 'festive';

export type ManifestStatus = 'PREPARED' | 'OPEN' | 'CLOSED' | 'WITHDRAWN';

/** A frozen daily manifest (RR-DAY-002). Witnesses stay on the server. */
export type DailyManifest = {
  schemaVersion: 1;
  manifestId: string;
  dayKey: DayKey;
  seed: string;
  engineVersion: string;
  contentVersion: string;
  opensAt: string;
  closesAt: string;
  status: ManifestStatus;
  themeId: ThemeId;
  templateId: string;
  modifier: ModifierId;
  title: string;
  hook: string;
  rule: string;
  material: Material;
  geometry: Geometry;
  gravity: number;
  windAx: number;
  catalogHash: string;
  launches: LaunchChoice[];
  /** The certified choice system seed parcels fly on. */
  seedChoiceId: string;
  certificationId: string;
};

export const MATERIAL_NAMES: Record<Material['id'], string> = {
  padded: 'Padded parcel',
  porcelain: 'Porcelain parcel',
  heavy: 'Heavy crate',
};

export const launchId = (angleIndex: number, powerIndex: number): string =>
  `arc-a${angleIndex}-p${powerIndex}`;

export const ANGLE_NAMES = ['Low', 'Middle', 'High'] as const;
export const POWER_NAMES = ['Gentle', 'Steady', 'Strong'] as const;
