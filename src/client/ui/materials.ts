import type { Material, MaterialId } from '../../shared/core/types.ts';
import type { IconName } from './icons.ts';

/** Parcel names, glyphs and fragility, shared by the feed card and the game. */

export const MATERIAL_NAME: Record<MaterialId, string> = {
  padded: 'Padded',
  porcelain: 'Porcelain',
  heavy: 'Heavy',
};

export const MATERIAL_ICON: Record<MaterialId, IconName> = {
  padded: 'cushion',
  porcelain: 'fragile',
  heavy: 'weight',
};

/** 1 sturdy to 3 very fragile, read from the parcel's shock limit. */
export const fragility = (m: Material): 1 | 2 | 3 =>
  m.safeShock < 3.2 ? 3 : m.safeShock < 3.6 ? 2 : 1;

export const FRAGILITY_WORD = [
  '',
  'sturdy',
  'delicate',
  'very fragile',
] as const;
