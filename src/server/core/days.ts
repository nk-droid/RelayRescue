import {
  milestonesFor,
  type CommunitySummary,
  type DayPhase,
} from '../../shared/api.ts';
import { hashOf } from '../../shared/core/serialization.ts';
import {
  dayEnd,
  dayNumber,
  dayStart,
  type DayKey,
} from '../../shared/dates.ts';
import type { DailyManifest } from '../../shared/manifest.ts';
import catalogJson from '../content/catalog.json' with { type: 'json' };
import {
  verifyCertified,
  type Catalog,
  type CertifiedTemplate,
} from '../content/certify.ts';
import {
  FALLBACK_TEMPLATE_ID,
  TEMPLATES,
  type Template,
} from '../content/templates.ts';
import type { Deps } from '../deps.ts';
import { K, TTL } from './keys.ts';
import { logOp } from './ops.ts';
import { DEFAULT_SETTINGS, type SettingsRecord } from './records.ts';
import { putJson, readJson, transact } from './store.ts';

/** Section 6: immutable manifests on the UTC calendar. */

export const CATALOG = catalogJson as Catalog;

/** Day one of the demonstration week (Section 6.3). */
export const CALENDAR_START: DayKey = '2026-12-03';

/** New official reservations stop this long before close (RR-RELAY-004). */
export const RESERVATION_CUTOFF_MS = 90_000;

export const manifestIdFor = (dayKey: DayKey): string => `rr:${dayKey}:v1`;
export const markerFor = (dayKey: DayKey): string => `rr:${dayKey}`;

export const getSettings = async (deps: Deps): Promise<SettingsRecord> => ({
  ...DEFAULT_SETTINGS,
  ...((await readJson<SettingsRecord>(deps, K.settings)) ?? {}),
});

export type Choice = {
  template: Template;
  certified: CertifiedTemplate;
  fallback: boolean;
};

/**
 * The calendar walks the library in order, so seven consecutive days never
 * repeat a material/modifier pair (RR-DAY-005). A disabled or uncertifiable
 * entry falls back to the authored standard (RR-SIM-008, RR-NFR-008).
 */
export const chooseContent = (
  dayKey: DayKey,
  disabled: readonly string[] = [],
  catalog: Catalog = CATALOG,
  templates: readonly Template[] = TEMPLATES
): Choice => {
  const n = templates.length;
  const offset = dayNumber(dayKey) - dayNumber(CALENDAR_START);
  const wanted = templates[((offset % n) + n) % n];
  const usable = (t: Template | undefined): Choice | null => {
    if (!t || disabled.includes(t.id)) return null;
    const certified = catalog.templates.find((c) => c.templateId === t.id);
    if (!certified || certified.contentVersion !== catalog.contentVersion) {
      return null;
    }
    return verifyCertified(t, certified)
      ? { template: t, certified, fallback: false }
      : null;
  };
  const chosen = usable(wanted);
  if (chosen) return chosen;
  const standard = templates.find((t) => t.id === FALLBACK_TEMPLATE_ID);
  const certified = catalog.templates.find(
    (c) => c.templateId === FALLBACK_TEMPLATE_ID
  );
  if (!standard || !certified) {
    throw new Error('The authored fallback manifest is missing.');
  }
  return { template: standard, certified, fallback: true };
};

export const buildManifest = (
  dayKey: DayKey,
  { template, certified }: Choice
): DailyManifest => ({
  schemaVersion: 1,
  manifestId: manifestIdFor(dayKey),
  dayKey,
  seed: hashOf({ dayKey, template: template.id }).slice(0, 16),
  engineVersion: certified.engineVersion,
  contentVersion: certified.contentVersion,
  opensAt: new Date(dayStart(dayKey)).toISOString(),
  closesAt: new Date(dayEnd(dayKey)).toISOString(),
  status: 'PREPARED',
  themeId: template.themeId,
  templateId: template.id,
  modifier: template.modifier,
  title: template.title,
  hook: template.hook,
  rule: template.rule,
  material: template.material,
  geometry: {
    radius: 0.035,
    netWidth: template.netWidth,
    minX: 0.18,
    maxX: 0.82,
    minY: 0.24,
    maxY: 0.52,
  },
  gravity: 1.2,
  windAx: template.windAx,
  catalogHash: certified.catalogHash,
  launches: certified.launches,
  seedChoiceId: certified.seedChoiceId,
  certificationId: certified.certificationId,
});

export const getManifest = (
  deps: Deps,
  dayKey: DayKey
): Promise<DailyManifest | null> =>
  readJson<DailyManifest>(deps, K.manifest(dayKey));

/**
 * Freezes a day's manifest once (RR-DAY-002, RR-DAY-006). The stored copy
 * is authoritative even if the library later changes.
 */
export const ensureManifest = async (
  deps: Deps,
  dayKey: DayKey
): Promise<DailyManifest> => {
  const existing = await getManifest(deps, dayKey);
  if (existing) return existing;
  const settings = await getSettings(deps);
  const choice = chooseContent(dayKey, settings.disabledTemplates);
  const manifest = buildManifest(dayKey, choice);
  const made = await transact(deps, [K.manifest(dayKey)], async () => {
    const raced = await getManifest(deps, dayKey);
    if (raced) return { value: raced, writes: async () => undefined };
    return {
      value: manifest,
      writes: async (tx) => {
        await putJson(tx, K.manifest(dayKey), manifest, TTL.quarter);
        await tx.zAdd(K.days, { member: dayKey, score: dayNumber(dayKey) });
      },
    };
  });
  if (made === manifest) {
    await deps.redis.zRemRangeByRank(K.days, 0, -91);
    await logOp(
      deps,
      choice.fallback ? 'day_preparation_failed' : 'day_prepared',
      {
        day: dayKey,
        template: choice.template.id,
        content: choice.certified.contentVersion,
        ...(choice.fallback ? { fallback: FALLBACK_TEMPLATE_ID } : {}),
      }
    );
  }
  return made;
};

/** Time decides the phase, so cutoffs hold without a scheduler (RR-NFR-007). */
export const phaseOf = (manifest: DailyManifest, now: number): DayPhase => {
  const opens = Date.parse(manifest.opensAt);
  const closes = Date.parse(manifest.closesAt);
  if (manifest.status === 'WITHDRAWN' || now >= closes) return 'CLOSED';
  if (now < opens) return 'PREPARING';
  if (now >= closes - RESERVATION_CUTOFF_MS) return 'CLOSING';
  return 'OPEN';
};

/** The status a reader should see, whether or not a job has run yet. */
export const withLiveStatus = (
  manifest: DailyManifest,
  now: number
): DailyManifest => {
  const phase = phaseOf(manifest, now);
  const status =
    manifest.status === 'WITHDRAWN'
      ? 'WITHDRAWN'
      : phase === 'PREPARING'
        ? 'PREPARED'
        : phase === 'CLOSED'
          ? 'CLOSED'
          : 'OPEN';
  return { ...manifest, status };
};

export const readCommunity = async (
  deps: Deps,
  dayKey: DayKey
): Promise<CommunitySummary> => {
  const [raw, top] = await Promise.all([
    deps.redis.hGetAll(K.community(dayKey)),
    deps.redis.zRange(K.chains(dayKey), 0, 0, { reverse: true }),
  ]);
  const n = (f: string): number => Math.max(0, Number(raw[f] ?? 0) || 0);
  const hops = n('uniqueCompletedHops');
  return {
    dayKey,
    revision: n('revision'),
    uniqueCompletedHops: hops,
    activeChains: n('activeChains'),
    deliveredChains: n('deliveredChains'),
    longestChain: Math.max(0, top[0]?.score ?? 0),
    final: raw.final === '1',
    updatedAt: new Date(
      Number(raw.updatedAt ?? 0) || dayStart(dayKey)
    ).toISOString(),
    milestones: milestonesFor(hops),
  };
};
