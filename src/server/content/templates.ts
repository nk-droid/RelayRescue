import type { Material } from '../../shared/core/types.ts';
import type { ModifierId, ThemeId } from '../../shared/manifest.ts';

/**
 * Authored content inputs (RR-ARCH-004). The certification tool turns each
 * template into nine quantized launch vectors plus solution witnesses; trig
 * happens only there, never at runtime (RR-SIM-001).
 */
export type Template = {
  id: string;
  title: string;
  hook: string;
  rule: string;
  modifier: ModifierId;
  themeId: ThemeId;
  material: Material;
  netWidth: number;
  windAx: number;
  launch: {
    side: 'left' | 'right';
    x0: number;
    y0: number;
    /** Degrees above horizontal, low to high. */
    angles: [number, number, number];
    /** World units per second, gentle to strong. */
    speeds: [number, number, number];
  };
};

const PADDED: Material = { id: 'padded', mass: 1, safeShock: 4 };
const PORCELAIN: Material = { id: 'porcelain', mass: 0.9, safeShock: 3.1 };
const HEAVY: Material = { id: 'heavy', mass: 1.45, safeShock: 3.4 };

const STANDARD_LAUNCH: Template['launch'] = {
  side: 'left',
  x0: 0.05,
  y0: 0.7,
  angles: [18, 36, 54],
  speeds: [0.6, 0.7, 0.8],
};
const GENTLE_LAUNCH: Template['launch'] = {
  side: 'left',
  x0: 0.05,
  y0: 0.66,
  angles: [20, 36, 52],
  speeds: [0.56, 0.64, 0.72],
};
const RIGHT_LAUNCH: Template['launch'] = {
  ...STANDARD_LAUNCH,
  side: 'right',
  x0: 0.95,
};
const EXPRESS_LAUNCH: Template['launch'] = {
  side: 'left',
  x0: 0.05,
  y0: 0.64,
  angles: [8, 18, 28],
  speeds: [0.72, 0.8, 0.88],
};

/**
 * The library, in calendar order. Days walk it in sequence, so any seven
 * consecutive days use seven different material/modifier pairs (RR-DAY-005).
 * The first seven follow the Section 6.3 demonstration week.
 */
export const TEMPLATES: Template[] = [
  {
    id: 'padded-standard',
    title: 'Start the first delivery chain',
    hook: 'A padded parcel and a broad, friendly net.',
    rule: 'Standard padded parcel; broad net',
    modifier: 'standard',
    themeId: 'workshop',
    material: PADDED,
    netWidth: 0.3,
    windAx: 0,
    launch: STANDARD_LAUNCH,
  },
  {
    id: 'porcelain-fragile',
    title: 'Handle with care: porcelain day',
    hook: 'Porcelain cracks under a hard stop. Catch it soft.',
    rule: 'Lower shock limit; gentle arcs',
    modifier: 'fragile',
    themeId: 'porcelain',
    material: { ...PORCELAIN, safeShock: 2.9 },
    netWidth: 0.3,
    windAx: 0,
    launch: GENTLE_LAUNCH,
  },
  {
    id: 'heavy-heavy',
    title: 'A heavy little delivery',
    hook: 'An iron-bound crate needs a firmer net to stop in time.',
    rule: 'Heavier parcel; more compression',
    modifier: 'heavy',
    themeId: 'foundry',
    material: HEAVY,
    netWidth: 0.3,
    windAx: 0,
    launch: STANDARD_LAUNCH,
  },
  {
    id: 'padded-breeze',
    title: "Today's breeze changes the landing",
    hook: 'A small crosswind nudges every parcel to the right.',
    rule: 'Small fixed crosswind',
    modifier: 'breeze',
    themeId: 'breezy',
    material: PADDED,
    netWidth: 0.3,
    windAx: 0.14,
    launch: { ...STANDARD_LAUNCH, speeds: [0.54, 0.64, 0.74] },
  },
  {
    id: 'padded-narrow',
    title: 'Find the center',
    hook: 'A narrower catcher rewards careful placement.',
    rule: 'Narrower certified catcher',
    modifier: 'narrow',
    themeId: 'lamplight',
    material: PADDED,
    netWidth: 0.25,
    windAx: 0,
    launch: STANDARD_LAUNCH,
  },
  {
    id: 'padded-express',
    title: 'The express route',
    hook: 'Flat, fast parcels. Get under them early.',
    rule: 'Faster lateral arcs',
    modifier: 'express',
    themeId: 'express',
    material: PADDED,
    netWidth: 0.3,
    windAx: 0,
    launch: EXPRESS_LAUNCH,
  },
  {
    id: 'padded-celebration',
    title: 'Complete your week of deliveries',
    hook: 'Standard rules in a celebratory workshop.',
    rule: 'Standard rules; festive room',
    modifier: 'celebration',
    themeId: 'festive',
    material: PADDED,
    netWidth: 0.3,
    windAx: 0,
    launch: RIGHT_LAUNCH,
  },
  {
    id: 'porcelain-breeze',
    title: 'Teacups in the wind',
    hook: 'Fragile and drifting: read the breeze, then go soft.',
    rule: 'Crosswind from the right',
    modifier: 'breeze',
    themeId: 'breezy',
    material: PORCELAIN,
    netWidth: 0.3,
    windAx: -0.12,
    launch: { ...GENTLE_LAUNCH, side: 'right', x0: 0.95 },
  },
  {
    id: 'heavy-narrow',
    title: 'A heavy crate, a narrow net',
    hook: 'Firm enough to stop it, centred enough to keep it.',
    rule: 'Heavier parcel; narrower catcher',
    modifier: 'narrow',
    themeId: 'foundry',
    material: HEAVY,
    netWidth: 0.26,
    windAx: 0,
    launch: GENTLE_LAUNCH,
  },
  {
    id: 'porcelain-express',
    title: 'Express porcelain',
    hook: 'Fast sideways flights and a fragile cargo.',
    rule: 'Faster lateral arcs; lower shock limit',
    modifier: 'express',
    themeId: 'porcelain',
    material: PORCELAIN,
    netWidth: 0.3,
    windAx: 0,
    launch: { ...EXPRESS_LAUNCH, speeds: [0.68, 0.76, 0.84] },
  },
  {
    id: 'heavy-breeze',
    title: 'Ballast in the breeze',
    hook: 'The wind barely moves the crate; the net still has to.',
    rule: 'Crosswind; heavier parcel',
    modifier: 'breeze',
    themeId: 'breezy',
    material: HEAVY,
    netWidth: 0.3,
    windAx: 0.1,
    launch: { ...STANDARD_LAUNCH, speeds: [0.54, 0.64, 0.74] },
  },
  {
    id: 'porcelain-narrow',
    title: 'Fine china, fine margins',
    hook: 'Soft and precise on a narrow catcher.',
    rule: 'Narrower catcher; fragile parcel',
    modifier: 'narrow',
    themeId: 'lamplight',
    material: PORCELAIN,
    netWidth: 0.26,
    windAx: 0,
    launch: GENTLE_LAUNCH,
  },
  {
    id: 'heavy-express',
    title: 'Freight express',
    hook: 'A heavy crate on a fast, flat route.',
    rule: 'Faster lateral arcs; heavier parcel',
    modifier: 'express',
    themeId: 'express',
    material: HEAVY,
    netWidth: 0.3,
    windAx: 0,
    launch: { ...EXPRESS_LAUNCH, side: 'right', x0: 0.95 },
  },
  {
    id: 'porcelain-celebration',
    title: 'Party porcelain',
    hook: 'Gifts for the whole workshop. Handle with care.',
    rule: 'Fragile parcel; festive room',
    modifier: 'celebration',
    themeId: 'festive',
    material: PORCELAIN,
    netWidth: 0.3,
    windAx: 0,
    launch: GENTLE_LAUNCH,
  },
];

const BASE_TEMPLATES: readonly Template[] = [...TEMPLATES];

const CYCLE_PREFIXES: readonly string[] = [
  'Morning',
  'Midday',
  'Lantern',
  'Highland',
  'Harbor',
  'Twilight',
];

const SLOT_TITLES: readonly string[] = [
  'canvas parcel route',
  'porcelain courier run',
  'iron-bound crate drop',
  'crosswind loft pass',
  'center-ring catch',
  'express rail arc',
  'jubilee relay toss',
  'drafty teacup flight',
  'tight-margin anvil',
  'swift porcelain dash',
  'gale-braced freight',
  'pinpoint china toss',
  'bullet crate run',
  'starlight gala drop',
];

const ROUND_OFFSETS: readonly {
  flipSide: boolean;
  yDelta: number;
  angleDelta: number;
  speedDelta: number;
  windScale: number;
  netDelta: number;
}[] = [
  { flipSide: true, yDelta: -0.02, angleDelta: 2, speedDelta: -0.02, windScale: -1, netDelta: 0.01 },
  { flipSide: false, yDelta: 0.02, angleDelta: -2, speedDelta: 0.01, windScale: 0.85, netDelta: 0 },
  { flipSide: true, yDelta: 0, angleDelta: 3, speedDelta: -0.03, windScale: -0.9, netDelta: 0.02 },
  { flipSide: false, yDelta: -0.01, angleDelta: 1, speedDelta: -0.01, windScale: 1.05, netDelta: 0.01 },
  { flipSide: true, yDelta: 0.01, angleDelta: -1, speedDelta: -0.02, windScale: -0.8, netDelta: 0 },
  { flipSide: false, yDelta: -0.02, angleDelta: 2, speedDelta: 0.02, windScale: 0.95, netDelta: 0.02 },
];

const round2 = (n: number): number => Math.round(n * 100) / 100;

ROUND_OFFSETS.forEach((cfg, roundIdx) => {
  const prefix = CYCLE_PREFIXES[roundIdx] ?? `Cycle ${roundIdx + 2}`;
  const tag = `w${roundIdx + 2}`;
  BASE_TEMPLATES.forEach((base, slotIdx) => {
    const flip = cfg.flipSide !== (base.launch.side === 'right');
    const side: 'left' | 'right' = flip ? 'right' : 'left';
    const x0 = side === 'left' ? 0.05 : 0.95;
    const y0 = round2(Math.min(0.74, Math.max(0.6, base.launch.y0 + cfg.yDelta)));
    const a: [number, number, number] = [
      Math.max(8, base.launch.angles[0] + cfg.angleDelta),
      base.launch.angles[1] + cfg.angleDelta,
      Math.min(62, base.launch.angles[2] + cfg.angleDelta),
    ];
    const s: [number, number, number] = [
      round2(base.launch.speeds[0] + cfg.speedDelta),
      round2(base.launch.speeds[1] + cfg.speedDelta),
      round2(base.launch.speeds[2] + cfg.speedDelta),
    ];
    const windSign = base.windAx === 0 ? 0 : round2(base.windAx * cfg.windScale);
    const noun = SLOT_TITLES[slotIdx] ?? base.title.toLowerCase();
    TEMPLATES.push({
      ...base,
      id: `${base.id}-${tag}`,
      title: `${prefix} ${noun}`,
      hook: `${base.hook} (${prefix} shift, route ${slotIdx + 1}.)`,
      windAx: windSign,
      netWidth: round2(Math.min(0.32, base.netWidth + cfg.netDelta)),
      launch: {
        side,
        x0,
        y0,
        angles: a,
        speeds: s,
      },
    });
  });
});

/** The authored fallback when a day's choice fails certification. */
export const FALLBACK_TEMPLATE_ID = 'padded-standard';
