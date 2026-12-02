import type { StampStyle } from '../../shared/api.ts';

/**
 * Stamp motifs as 24×24 SVG paths. The same paths draw the DOM stamps,
 * the stamp files in public/assets/stamps and the tiny stamps the playfield
 * paints onto a parcel (through Path2D), so every view matches.
 */
export const MOTIFS: Record<StampStyle, string> = {
  swallow:
    'M1.5 8.5c3.6-.2 6.8 1.4 9.3 4.6.9-3.9 3.7-6.8 9.7-8.1-1.9 1.8-2.9 3.7-3.1 5.9l5.1-.6c-2.6 4.3-6.6 6.9-11.5 7.1-3.3.1-5.8-1.3-7.2-3.6L1 14.6c1.1-1.8 1.3-3.9.5-6.1Z',
  heart:
    'M12 21.2C5.2 15.6 2 12.3 2 8.4A4.9 4.9 0 0 1 12 6a4.9 4.9 0 0 1 10 2.4c0 3.9-3.2 7.2-10 12.8Z',
  star: 'M12 1.8l3 7 7.4.6-5.6 4.8 1.8 7.3L12 17.6l-6.6 3.9 1.8-7.3L1.6 9.4l7.4-.6Z',
  leaf: 'M3.5 20.5C3.4 10.6 9.6 3.9 21 3c-.6 11.3-7.2 17.6-17.5 17.5Zm2.4-2.3 9.6-9.7-.9-.9-9.6 9.7Z',
  anchor:
    'M12 1.6a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6Zm0 1.6a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4ZM11 7.6h2v11.3c3-.4 5.2-2.2 6.1-4.7h-2.2l3.2-4.1 2.3 4.1h-1.8C19.3 18.6 16 21.6 12 22c-4-.4-7.3-3.4-8.6-7.8H1.6L3.9 10l3.2 4.2H4.9c.9 2.5 3.1 4.3 6.1 4.7ZM7.6 9.2h8.8v1.7H7.6Z',
  moon: 'M14.6 2.4A9.6 9.6 0 1 0 21.7 16 7.6 7.6 0 1 1 14.6 2.4Zm5 2.1.7 1.5 1.6.2-1.2 1.1.3 1.6-1.4-.8-1.4.8.3-1.6-1.2-1.1 1.6-.2Z',
  crown:
    'M2.6 18.4 1.6 6.8l5.9 4.4L12 3.6l4.5 7.6 5.9-4.4-1 11.6Zm0 1.6h18.8v2.4H2.6Z',
};

/** Stamp paper and ink colours, one pair per design. */
export const STAMP_COLORS: Record<
  StampStyle,
  { paper: string; deep: string; ink: string }
> = {
  swallow: { paper: '#2A9C90', deep: '#1B6F67', ink: '#FFF4D8' },
  heart: { paper: '#EC8A72', deep: '#C9553F', ink: '#FFF4D8' },
  star: { paper: '#33525A', deep: '#1D3238', ink: '#F2BD55' },
  leaf: { paper: '#6BAA63', deep: '#447F40', ink: '#FFF4D8' },
  anchor: { paper: '#4A7FB8', deep: '#2E5A8A', ink: '#FFF4D8' },
  moon: { paper: '#7D6BB8', deep: '#54468A', ink: '#F9D98A' },
  crown: { paper: '#F2BD55', deep: '#C98A2A', ink: '#243C42' },
};

export const STAMP_NAMES: Record<StampStyle, string> = {
  swallow: 'Swallow',
  heart: 'Heart',
  star: 'Star',
  leaf: 'Leaf',
  anchor: 'Anchor',
  moon: 'Moon',
  crown: 'Crown',
};
