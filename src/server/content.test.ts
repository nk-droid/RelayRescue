import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  certifyTemplate,
  isFailure,
  verifyCertified,
  witnessHolds,
  type Catalog,
} from './content/certify.ts';
import catalogJson from './content/catalog.json' with { type: 'json' };
import { TEMPLATES, type Template } from './content/templates.ts';
import { addDays } from '../shared/dates.ts';
import { chooseContent } from './core/days.ts';
import { ENGINE_VERSION } from '../shared/core/constants.ts';
import { TRAINING, trainingSetup } from '../shared/content/training.ts';

const catalog = catalogJson as Catalog;

describe('content certification (AT-21)', () => {
  it('ships more than 90 certified manifests built by this engine', () => {
    assert.equal(catalog.engineVersion, ENGINE_VERSION);
    assert.ok(catalog.templates.length > 90);
    assert.equal(catalog.templates.length, 98);
    assert.equal(catalog.templates.length, TEMPLATES.length);
    assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, TEMPLATES.length);
    assert.equal(new Set(TEMPLATES.map((t) => t.title)).size, TEMPLATES.length);
  });

  it('produces 98 unique daily challenges across 98 consecutive days', () => {
    const chosen = Array.from({ length: 98 }, (_, i) =>
      chooseContent(addDays('2026-12-03', i), []).template.id
    );
    assert.equal(new Set(chosen).size, 98);
  });

  it('gives every shipped choice three robust witnesses that replay', () => {
    for (const template of TEMPLATES) {
      const certified = catalog.templates.find(
        (c) => c.templateId === template.id
      );
      assert.ok(certified, `${template.id} is certified`);
      assert.equal(certified.launches.length, 9);
      assert.ok(verifyCertified(template, certified), template.id);
    }
  });

  it('labels three broad, three balanced and three precise windows', () => {
    for (const c of catalog.templates) {
      const labels = c.launches.map((l) => l.windowLabel).sort();
      assert.deepEqual(labels, [
        'balanced',
        'balanced',
        'balanced',
        'broad',
        'broad',
        'broad',
        'precise',
        'precise',
        'precise',
      ]);
    }
  });

  it('uses distinct material and rule pairs across any seven days', () => {
    const pairs = TEMPLATES.map((t) => `${t.material.id}/${t.modifier}`);
    for (let start = 0; start < pairs.length; start += 1) {
      const week = Array.from(
        { length: 7 },
        (_, i) => pairs[(start + i) % pairs.length]
      );
      assert.equal(new Set(week).size, 7);
    }
  });

  it('rejects a deliberately impossible candidate', () => {
    const base = TEMPLATES[0] as Template;
    const impossible: Template = {
      ...base,
      id: 'impossible',
      // No net is soft enough: even the softest force exceeds this limit.
      material: { id: 'porcelain', mass: 1, safeShock: 1 },
    };
    const result = certifyTemplate(impossible);
    assert.ok(isFailure(result));
    assert.equal(result.failed.length, 9);
  });

  it('detects tampered witnesses and settings', () => {
    const template = TEMPLATES[0] as Template;
    const certified = catalog.templates[0];
    assert.ok(certified);
    const moved = structuredClone(certified);
    const first = moved.launches[0];
    assert.ok(first);
    moved.witnesses[first.id] = [
      { x1000: 820, y1000: 240, tensionIndex: 20 },
      { x1000: 810, y1000: 240, tensionIndex: 20 },
      { x1000: 800, y1000: 240, tensionIndex: 20 },
    ];
    assert.equal(verifyCertified(template, moved), false);
    const heavier = {
      ...template,
      material: { ...template.material, mass: 2 },
    };
    assert.equal(verifyCertified(heavier, certified), false);
  });

  it('gives each training parcel a working ghost guide', () => {
    for (const t of TRAINING) {
      assert.ok(witnessHolds(trainingSetup(t), t.ghost), t.id);
    }
  });
});
