import { clearances, judge } from '../../shared/core/absorber.ts';
import {
  BOUNDS,
  CERTIFY_CLEARANCE,
  CERTIFY_WITNESSES,
  ENGINE_VERSION,
  GRAVITY,
  INPUT_SCALE,
  PARCEL_RADIUS,
  TENSION_MAX,
} from '../../shared/core/constants.ts';
import { simulateStill } from '../../shared/core/engine.ts';
import { q } from '../../shared/core/quantize.ts';
import { hashOf } from '../../shared/core/serialization.ts';
import type {
  CatchSetup,
  Geometry,
  IncomingVector,
  LaunchChoice,
  WindowLabel,
  Witness,
} from '../../shared/core/types.ts';
import { launchId } from '../../shared/manifest.ts';
import type { Template } from './templates.ts';

/**
 * Offline content certification (RR-SIM-006/007). A search over still
 * catcher configurations, run with the production engine, proves every
 * outgoing choice has at least three forgiving solutions. The server only
 * replays the stored witnesses; it never searches per request.
 */

export const CONTENT_VERSION = 'c1';

export type CertifiedTemplate = {
  templateId: string;
  contentVersion: string;
  engineVersion: string;
  settingsHash: string;
  catalogHash: string;
  certificationId: string;
  seedChoiceId: string;
  launches: LaunchChoice[];
  witnesses: Record<string, Witness[]>;
};

export type Catalog = {
  contentVersion: string;
  engineVersion: string;
  templates: CertifiedTemplate[];
};

export const geometryOf = (template: Pick<Template, 'netWidth'>): Geometry => ({
  radius: PARCEL_RADIUS,
  netWidth: template.netWidth,
  ...BOUNDS,
});

export const setupOf = (
  template: Pick<Template, 'material' | 'netWidth' | 'windAx'>,
  incoming: IncomingVector
): CatchSetup => ({
  incoming,
  geometry: geometryOf(template),
  material: template.material,
  gravity: GRAVITY,
  windAx: template.windAx,
});

export const settingsHashOf = (
  template: Pick<Template, 'material' | 'netWidth' | 'windAx'>
): string =>
  hashOf({
    engine: ENGINE_VERSION,
    material: template.material,
    geometry: geometryOf(template),
    gravity: GRAVITY,
    windAx: template.windAx,
  });

/** The only place trigonometry runs: authoring time. */
export const launchVectors = (
  template: Template
): Omit<LaunchChoice, 'windowLabel'>[] => {
  const { side, x0, y0, angles, speeds } = template.launch;
  const dir = side === 'left' ? 1 : -1;
  const out: Omit<LaunchChoice, 'windowLabel'>[] = [];
  angles.forEach((deg, a) => {
    speeds.forEach((speed, p) => {
      const rad = (deg * Math.PI) / 180;
      out.push({
        id: launchId(a, p),
        angleIndex: a as 0 | 1 | 2,
        powerIndex: p as 0 | 1 | 2,
        incoming: {
          x0: q(x0),
          y0: q(y0),
          vx0: q(dir * speed * Math.cos(rad)),
          vy0: q(speed * Math.sin(rad)),
        },
      });
    });
  });
  return out;
};

type Candidate = Witness & { margin: number };

const GRID_X = 0.01;
const GRID_Y = 0.02;

/** Every still configuration with 10% clearance on all three limits. */
export const robustSolutions = (setup: CatchSetup): Candidate[] => {
  const { minX, maxX, minY, maxY } = setup.geometry;
  const found: Candidate[] = [];
  for (let y = minY; y <= maxY + 1e-9; y += GRID_Y) {
    for (let x = minX; x <= maxX + 1e-9; x += GRID_X) {
      const x1000 = Math.round(x * INPUT_SCALE);
      const y1000 = Math.round(y * INPUT_SCALE);
      // A still net never changes tension in flight, so one flight per spot
      // decides contact; each tension is then judged on that contact.
      const flight = simulateStill(setup, x1000, y1000, 0);
      if (!flight.contact) continue;
      for (let t = 0; t <= TENSION_MAX; t += 1) {
        const contact = { ...flight.contact, tensionIndex: t };
        const verdict = judge(contact, setup.material, setup.geometry);
        if (verdict.result !== 'SAFE') continue;
        const c = clearances(contact, verdict.diagnostics);
        const margin = Math.min(c.shock, c.depth, c.side);
        if (margin >= CERTIFY_CLEARANCE) {
          found.push({ x1000, y1000, tensionIndex: t, margin });
        }
      }
    }
  }
  return found;
};

/** Three well-separated witnesses, strongest first. */
export const pickWitnesses = (found: Candidate[]): Witness[] => {
  const sorted = [...found].sort((a, b) => b.margin - a.margin);
  const chosen: Candidate[] = [];
  for (const c of sorted) {
    const apart = chosen.every(
      (w) =>
        Math.abs(w.x1000 - c.x1000) >= 30 ||
        Math.abs(w.y1000 - c.y1000) >= 40 ||
        Math.abs(w.tensionIndex - c.tensionIndex) >= 3
    );
    if (apart) chosen.push(c);
    if (chosen.length === CERTIFY_WITNESSES) break;
  }
  return chosen.map(({ x1000, y1000, tensionIndex }) => ({
    x1000,
    y1000,
    tensionIndex,
  }));
};

/** A witness still holds when the production engine replays it. */
export const witnessHolds = (setup: CatchSetup, w: Witness): boolean => {
  const out = simulateStill(setup, w.x1000, w.y1000, w.tensionIndex);
  if (out.result !== 'SAFE' || !out.contact || !out.diagnostics) return false;
  const c = clearances(out.contact, out.diagnostics);
  return Math.min(c.shock, c.depth, c.side) >= CERTIFY_CLEARANCE;
};

export const catalogHashOf = (
  settingsHash: string,
  launches: readonly LaunchChoice[]
): string =>
  hashOf({
    settingsHash,
    launches: launches.map((l) => ({ id: l.id, incoming: l.incoming })),
  });

export type CertifyFailure = { templateId: string; failed: string[] };

/** RR-SIM-006: all nine choices certified, or the template is rejected. */
export const certifyTemplate = (
  template: Template
): CertifiedTemplate | CertifyFailure => {
  const vectors = launchVectors(template);
  const witnesses: Record<string, Witness[]> = {};
  const robust = new Map<string, number>();
  const failed: string[] = [];
  for (const v of vectors) {
    const found = robustSolutions(setupOf(template, v.incoming));
    const picked = pickWitnesses(found);
    if (picked.length < CERTIFY_WITNESSES) failed.push(v.id);
    witnesses[v.id] = picked;
    robust.set(v.id, found.length);
  }
  if (failed.length > 0) return { templateId: template.id, failed };
  const ranked = [...vectors].sort(
    (a, b) => (robust.get(b.id) ?? 0) - (robust.get(a.id) ?? 0)
  );
  const labelOf = (id: string): WindowLabel => {
    const at = ranked.findIndex((v) => v.id === id);
    return at < 3 ? 'broad' : at < 6 ? 'balanced' : 'precise';
  };
  const launches: LaunchChoice[] = vectors.map((v) => ({
    ...v,
    windowLabel: labelOf(v.id),
  }));
  const settingsHash = settingsHashOf(template);
  const catalogHash = catalogHashOf(settingsHash, launches);
  return {
    templateId: template.id,
    contentVersion: CONTENT_VERSION,
    engineVersion: ENGINE_VERSION,
    settingsHash,
    catalogHash,
    certificationId: `cert:${template.id}:${catalogHash.slice(0, 12)}`,
    seedChoiceId: ranked[0]?.id ?? launches[0]?.id ?? '',
    launches,
    witnesses,
  };
};

export const isFailure = (
  value: CertifiedTemplate | CertifyFailure
): value is CertifyFailure => 'failed' in value;

/**
 * The cheap check the server runs before a day opens: hashes match the
 * authored settings, nine unique choices exist, and every stored witness
 * replays safely with clearance.
 */
export const verifyCertified = (
  template: Template,
  certified: CertifiedTemplate
): boolean => {
  if (certified.engineVersion !== ENGINE_VERSION) return false;
  if (certified.settingsHash !== settingsHashOf(template)) return false;
  const { launches } = certified;
  if (launches.length !== 9) return false;
  const pairs = new Set(launches.map((l) => `${l.angleIndex}:${l.powerIndex}`));
  if (pairs.size !== 9) return false;
  if (
    catalogHashOf(certified.settingsHash, launches) !== certified.catalogHash
  ) {
    return false;
  }
  return launches.every((l) => {
    const ws = certified.witnesses[l.id] ?? [];
    const setup = setupOf(template, l.incoming);
    return (
      ws.length >= CERTIFY_WITNESSES && ws.every((w) => witnessHolds(setup, w))
    );
  });
};
