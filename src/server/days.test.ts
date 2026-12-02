import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addDays } from '../shared/dates.ts';
import {
  CATALOG,
  chooseContent,
  ensureManifest,
  phaseOf,
} from './core/days.ts';
import type { Catalog } from './content/certify.ts';
import { createWorld } from './testing/fixtures.ts';

describe('daily manifests', () => {
  it('opens the demonstration week in order on the UTC calendar', () => {
    const titles = Array.from(
      { length: 7 },
      (_, i) => chooseContent(addDays('2026-12-03', i)).template.title
    );
    assert.deepEqual(titles, [
      'Start the first delivery chain',
      'Handle with care: porcelain day',
      'A heavy little delivery',
      "Today's breeze changes the landing",
      'Find the center',
      'The express route',
      'Complete your week of deliveries',
    ]);
  });

  it('freezes a manifest once and keeps it bound to its day', async () => {
    const w = createWorld('2026-12-03T10:00:00Z');
    const a = await ensureManifest(w.deps, '2026-12-03');
    const b = await ensureManifest(w.deps, '2026-12-03');
    assert.deepEqual(a, b);
    assert.equal(a.manifestId, 'rr:2026-12-03:v1');
    assert.equal(a.opensAt, '2026-12-03T00:00:00.000Z');
    assert.equal(a.closesAt, '2026-12-04T00:00:00.000Z');
    assert.equal(a.launches.length, 9);
    // A stored manifest is authoritative even if the library changes.
    const stored = JSON.parse(
      (await w.redis.get('rr:v1:manifest:2026-12-03')) ?? '{}'
    );
    stored.title = 'Changed by a later deploy';
    await w.redis.set('rr:v1:manifest:2026-12-03', JSON.stringify(stored));
    const c = await ensureManifest(w.deps, '2026-12-03');
    assert.equal(c.title, 'Changed by a later deploy');
  });

  it('falls back to the authored standard before a day opens (RR-SIM-008)', () => {
    const disabled = chooseContent('2026-12-04', ['porcelain-fragile']);
    assert.equal(disabled.fallback, true);
    assert.equal(disabled.template.id, 'padded-standard');
    const broken: Catalog = structuredClone(CATALOG);
    const entry = broken.templates.find((t) => t.templateId === 'heavy-heavy');
    assert.ok(entry);
    for (const list of Object.values(entry.witnesses)) {
      for (const witness of list) witness.tensionIndex = 0;
    }
    const replaced = chooseContent('2026-12-05', [], broken);
    assert.equal(replaced.fallback, true);
    assert.equal(replaced.template.id, 'padded-standard');
  });

  it('derives the phase from the clock alone (RR-NFR-007)', async () => {
    const w = createWorld('2026-12-03T10:00:00Z');
    const m = await ensureManifest(w.deps, '2026-12-03');
    const t = (iso: string) => Date.parse(iso);
    assert.equal(phaseOf(m, t('2026-12-02T23:59:59Z')), 'PREPARING');
    assert.equal(phaseOf(m, t('2026-12-03T00:00:00Z')), 'OPEN');
    assert.equal(phaseOf(m, t('2026-12-03T23:58:29Z')), 'OPEN');
    assert.equal(phaseOf(m, t('2026-12-03T23:58:30Z')), 'CLOSING');
    assert.equal(phaseOf(m, t('2026-12-04T00:00:00Z')), 'CLOSED');
  });
});
