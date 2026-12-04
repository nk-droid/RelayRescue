/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ErrorCode } from '../../shared/api.ts';
import { errorCopy } from './errors.ts';
import { fragility } from './materials.ts';
import { receiverCopy, verdictFor } from './text.ts';

const words = (s: string): number => s.trim().split(/\s+/).length;

describe('player copy', () => {
  it('keeps the spec failure hints (RR-GAME-006)', () => {
    assert.equal(verdictFor('MISS', 'left', false).hint, 'Move left');
    assert.equal(verdictFor('MISS', 'right', false).hint, 'Move right');
    assert.equal(verdictFor('SHOCK', null, false).hint, 'Try softer');
    assert.equal(
      verdictFor('BOTTOM_OUT', null, false).hint,
      'Give the net more room'
    );
    assert.equal(
      verdictFor('SIDE_ESCAPE', null, false).hint,
      'Catch closer to the center'
    );
  });

  it('tells pending from continued in one short line (RR-ENG-002, 7.2)', () => {
    const pending = receiverCopy('PENDING', 4, 4);
    assert.equal(pending.title, 'Next receiver pending');
    assert.equal(pending.detail, 'Still waiting for another receiver');
    assert.match(
      pending.spoken,
      /^You were safe hand #4\. Next receiver pending/
    );
    assert.equal(
      receiverCopy('CONTINUED', 5, 4).title,
      'Your parcel reached safe hand #5'
    );
    assert.equal(
      receiverCopy('UNAVAILABLE', 4, 4).detail,
      'Historical hand #4; journey withdrawn'
    );
  });

  it('keeps every receiver line short', () => {
    for (const status of [
      'PENDING',
      'AT_STATION',
      'CONTINUED',
      'WAITING_AGAIN',
      'DELIVERED',
      'DAY_CLOSED',
      'UNAVAILABLE',
    ] as const) {
      const c = receiverCopy(status, 12, 3);
      assert.ok(words(c.title) <= 6, `${status} title: ${c.title}`);
      assert.ok(words(c.detail) <= 12, `${status} detail: ${c.detail}`);
    }
  });

  it('gives every error a short title, one short line and a glyph', () => {
    const codes: (ErrorCode | 'NETWORK')[] = [
      'AUTH_REQUIRED',
      'DAY_PREPARING',
      'DAY_CLOSED',
      'RESERVATIONS_CLOSED',
      'ALREADY_RESERVED',
      'LEASE_EXPIRED',
      'ATTEMPTS_EXHAUSTED',
      'INVALID_INPUT',
      'VERSION_RETIRED',
      'IDEMPOTENCY_CONFLICT',
      'BUSY_RETRY',
      'FORBIDDEN',
      'CONTENT_UNAVAILABLE',
      'POST_REMOVED',
      'GAMEPLAY_PAUSED',
      'NETWORK',
    ];
    for (const code of codes) {
      const c = errorCopy(code);
      assert.ok(words(c.title) <= 6, `${code} title: ${c.title}`);
      assert.ok(words(c.detail) <= 12, `${code} detail: ${c.detail}`);
      assert.ok(c.icon.length > 0);
    }
    const lease = errorCopy('LEASE_EXPIRED');
    assert.equal(lease.title, 'Your reservation ended');
    assert.match(lease.detail, /^This catch is practice now\./);
    assert.match(errorCopy('RESERVATIONS_CLOSED').detail, /90 seconds/);
  });

  it('reads fragility from the shock limit', () => {
    assert.equal(fragility({ id: 'padded', mass: 1, safeShock: 4 }), 1);
    assert.equal(fragility({ id: 'heavy', mass: 1.45, safeShock: 3.4 }), 2);
    assert.equal(fragility({ id: 'porcelain', mass: 0.9, safeShock: 3.1 }), 3);
    assert.equal(fragility({ id: 'porcelain', mass: 0.9, safeShock: 2.9 }), 3);
  });
});
