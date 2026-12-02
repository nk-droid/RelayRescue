import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { careScoreOf, diagnose, judge } from '../shared/core/absorber.ts';
import {
  BOUNDS,
  GRAVITY,
  NET_WIDTH,
  PARCEL_RADIUS,
} from '../shared/core/constants.ts';
import {
  CatchSim,
  parcelAt,
  simulate,
  simulateStill,
} from '../shared/core/engine.ts';
import { FlightRun } from '../shared/core/flight.ts';
import { q, roundHalfAway } from '../shared/core/quantize.ts';
import { hashOf, parseFrames } from '../shared/core/serialization.ts';
import type { CatchSetup, Contact, InputFrame } from '../shared/core/types.ts';

const geometry = { radius: PARCEL_RADIUS, netWidth: NET_WIDTH, ...BOUNDS };
const material = { id: 'padded' as const, mass: 1, safeShock: 4 };

/** Section 4.3: the checked contact fixture. */
const fixture = (tensionIndex: number): Contact => ({
  tick: 100,
  fraction: 0.5,
  time: 0.8,
  contactX: 0.5,
  parcelVx: 0.5,
  parcelVy: -0.6,
  catcherX: 0.5,
  catcherY: 0.3,
  catcherVx: 0,
  catcherVy: 0,
  tensionIndex,
});

const setup = (over: Partial<CatchSetup> = {}): CatchSetup => ({
  incoming: { x0: 0.05, y0: 0.7, vx0: 0.42, vy0: 0.3 },
  geometry,
  material,
  gravity: GRAVITY,
  windAx: 0,
  ...over,
});

describe('quantization', () => {
  it('rounds half away from zero at 10^-6', () => {
    assert.equal(roundHalfAway(2.5), 3);
    assert.equal(roundHalfAway(-2.5), -3);
    assert.equal(q(0.0000005), 0.000001);
    assert.equal(q(-0.0000005), -0.000001);
    assert.equal(Object.is(q(-0.0000001), -0), false);
    assert.throws(() => q(Number.NaN));
  });
});

describe('checked scoring example (AT-04)', () => {
  it('matches every row of the Section 4.3 table', () => {
    const d = diagnose(fixture(4), material, geometry);
    assert.equal(d.force, 2.32);
    assert.equal(d.energy, 0.1925);
    assert.equal(d.compression, 0.082974);
    assert.equal(d.room, 0.24);
    assert.equal(d.shock, 2.32);
    assert.equal(d.drift, 0.064655);
    assert.equal(d.halfOpening, 0.115);
    assert.equal(careScoreOf(fixture(4), d), 78);
  });

  it('is a safe catch with care score 78', () => {
    const verdict = judge(fixture(4), material, geometry);
    assert.equal(verdict.result, 'SAFE');
    assert.equal(verdict.careScore, 78);
  });

  it('fails the shock limit when fully firm', () => {
    const verdict = judge(fixture(20), material, geometry);
    assert.equal(verdict.diagnostics.force, 6);
    assert.equal(verdict.result, 'SHOCK');
    assert.equal(verdict.careScore, null);
  });
});

describe('absorber diagnostics', () => {
  it('bottoms out a very soft net on a fast parcel', () => {
    const v = judge({ ...fixture(0), parcelVy: -1.2 }, material, geometry);
    assert.equal(v.result, 'BOTTOM_OUT');
  });

  it('lets a fast sideways parcel escape a centred net', () => {
    const v = judge(
      { ...fixture(2), parcelVx: 1.6, parcelVy: -0.5 },
      material,
      geometry
    );
    assert.equal(v.result, 'SIDE_ESCAPE');
  });

  it('calls a landing on the rim a miss with a side', () => {
    const v = judge({ ...fixture(4), contactX: 0.37 }, material, geometry);
    assert.equal(v.result, 'MISS');
    assert.equal(v.missSide, 'left');
  });

  it('counts an exact boundary as safe', () => {
    const v = judge(
      { ...fixture(4), contactX: 0.385, parcelVx: 0 },
      material,
      geometry
    );
    assert.equal(v.diagnostics.halfOpening, 0.115);
    assert.equal(v.result, 'SAFE');
  });

  it('picks the largest normalized violation', () => {
    // Very firm and fast: shock is far over, compression is fine.
    const v = judge({ ...fixture(20), parcelVy: -1.1 }, material, geometry);
    assert.equal(v.result, 'SHOCK');
  });
});

describe('catch simulation', () => {
  it('is deterministic and quantized', () => {
    const s = setup();
    const a = simulateStill(s, 500, 300, 6);
    const b = simulateStill(s, 500, 300, 6);
    assert.deepEqual(a, b);
    const p = parcelAt(s, q(37 / 120));
    for (const v of Object.values(p)) assert.equal(v, q(v));
  });

  it('catches a parcel above a still net and scores it', () => {
    const s = setup();
    let found = null;
    for (let x = 180; x <= 820 && !found; x += 5) {
      const out = simulateStill(s, x, 300, 6);
      if (out.result === 'SAFE') found = out;
    }
    assert.ok(found, 'some still position catches the test parcel');
    assert.ok(found.careScore !== null && found.careScore >= 50);
    assert.ok(found.contact && found.contact.catcherVx === 0);
  });

  it('misses when the net is far away, naming the side', () => {
    const out = simulateStill(setup(), 820, 240, 6);
    assert.equal(out.result, 'MISS');
    assert.equal(out.contact, null);
    assert.equal(out.missSide, 'left');
  });

  it('moves the catcher at one vector speed, diagonals included (AT-05b)', () => {
    const s = setup({ incoming: { x0: 0.05, y0: 0.95, vx0: 0, vy0: 0.6 } });
    const sim = new CatchSim(s, {
      tick: 0,
      targetX1000: 200,
      targetY1000: 250,
      tensionIndex: 0,
    });
    sim.apply({ tick: 1, targetX1000: 800, targetY1000: 500, tensionIndex: 0 });
    sim.step();
    const dx = sim.catcher.x - 0.2;
    const dy = sim.catcher.y - 0.25;
    const moved = Math.sqrt(dx * dx + dy * dy);
    assert.ok(Math.abs(moved - 0.75 / 120) < 2e-6, `moved ${moved}`);
  });

  it('steps tension one index every four ticks without saved credit', () => {
    const s = setup({ incoming: { x0: 0.05, y0: 0.95, vx0: 0, vy0: 0.6 } });
    const sim = new CatchSim(s, {
      tick: 0,
      targetX1000: 500,
      targetY1000: 300,
      tensionIndex: 10,
    });
    const seen: number[] = [];
    sim.apply({
      tick: 1,
      targetX1000: 500,
      targetY1000: 300,
      tensionIndex: 20,
    });
    for (let k = 1; k <= 12; k += 1) {
      sim.step();
      seen.push(sim.tension);
    }
    assert.deepEqual(seen, [10, 10, 10, 11, 11, 11, 11, 12, 12, 12, 12, 13]);
    // Reverse: takes effect at the next eligible tick, one step at a time.
    sim.apply({
      tick: 13,
      targetX1000: 500,
      targetY1000: 300,
      tensionIndex: 0,
    });
    for (let k = 13; k <= 16; k += 1) sim.step();
    assert.equal(sim.tension, 12);
  });

  it('uses the pre-lock catcher velocity at contact (AT-05b)', () => {
    const s = setup();
    const still = simulateStill(s, 560, 300, 6);
    // Same run, but the net rises into the parcel near the end.
    const frames: InputFrame[] = [
      { tick: 0, targetX1000: 560, targetY1000: 300, tensionIndex: 6 },
    ];
    const contactTick = still.contact?.tick ?? 120;
    const from = Math.max(4, Math.floor((contactTick - 20) / 4) * 4);
    frames.push({
      tick: from,
      targetX1000: 560,
      targetY1000: 520,
      tensionIndex: 6,
    });
    const moving = simulate(s, frames);
    assert.ok(moving.contact, 'still makes contact');
    assert.ok(moving.contact.catcherVy > 0, 'net was moving up at contact');
    assert.ok(
      (moving.diagnostics?.vDown ?? 0) > (still.diagnostics?.vDown ?? 0),
      'rising into the parcel hits harder'
    );
  });
});

describe('input log schema (AT-05)', () => {
  const ok: InputFrame[] = [
    { tick: 0, targetX1000: 500, targetY1000: 300, tensionIndex: 6 },
    { tick: 8, targetX1000: 520, targetY1000: 300, tensionIndex: 7 },
  ];

  it('accepts a valid log', () => {
    assert.deepEqual(parseFrames(ok, geometry), ok);
  });

  it('rejects malformed logs', () => {
    const bad: unknown[] = [
      [],
      [{ ...ok[0], tick: 4 }],
      [ok[0], { ...ok[1], tick: 0 }],
      [ok[0], { ...ok[1], tick: 6 }],
      [ok[0], ok[1], { ...ok[1] }],
      [{ ...ok[0], targetX1000: Number.NaN }],
      [{ ...ok[0], targetX1000: Infinity }],
      [{ ...ok[0], targetX1000: 100 }],
      [{ ...ok[0], targetY1000: 600 }],
      [{ ...ok[0], tensionIndex: 21 }],
      [{ ...ok[0], tensionIndex: 2.5 }],
      [{ ...ok[0], careScore: 99 }],
      [ok[0], { ...ok[1], tick: 484 }],
      'nope',
      Array.from({ length: 122 }, (_, i) => ({ ...ok[0], tick: i * 4 })),
    ];
    for (const log of bad) assert.equal(parseFrames(log, geometry), null);
  });

  it('hashes canonically regardless of key order', () => {
    assert.equal(hashOf({ a: 1, b: [2, 3] }), hashOf({ b: [2, 3], a: 1 }));
    assert.notEqual(hashOf({ a: 1 }), hashOf({ a: 2 }));
  });
});

describe('real-time flight driver', () => {
  it('records a log the server replays to the identical outcome', () => {
    const s = setup();
    // An uneven frame rate and a player sweeping the net while it flies.
    const run = new FlightRun(s, { x: 0.3, y: 0.3, tension: 4 });
    let t = 0;
    const steps = [16, 7, 33, 16, 50, 3, 16, 120];
    for (let i = 0; !run.done && i < 2000; i += 1) {
      const ms = steps[i % steps.length] ?? 16;
      t += ms;
      run.advance(ms, () => ({
        x: 0.3 + Math.min(0.4, t / 4000),
        y: 0.3 + Math.sin(t / 500) * 0.05,
        tension: Math.floor(t / 300) % 12,
      }));
    }
    assert.ok(run.done);
    assert.ok(run.frames.length <= 121);
    assert.deepEqual(parseFrames(run.frames, geometry), run.frames);
    assert.deepEqual(simulate(s, run.frames), run.outcome);
  });
});
