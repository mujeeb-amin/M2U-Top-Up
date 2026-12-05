import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commissionAmount } from '../src/commission.js';

test('commission rounds exact minor units under explicit policy', () => {
  assert.equal(commissionAmount(1000n, 100, 'HALF_UP'), 10n);
  assert.equal(commissionAmount(1000n, 200, 'HALF_UP'), 20n);
  assert.equal(commissionAmount(1n, 5000, 'FLOOR'), 0n);
  assert.equal(commissionAmount(1n, 5000, 'HALF_UP'), 1n);
  assert.throws(() => commissionAmount(100n, -1, 'FLOOR'));
});
