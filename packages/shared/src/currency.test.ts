import test from 'node:test';
import assert from 'node:assert/strict';
import { formatINR } from './currency.js';
import { PaginationQuerySchema } from './api.js';

test('formatINR formats Indian numbering with rupee symbol', () => {
  const formatted = formatINR(123456.5);
  assert.ok(formatted.includes('1,23,456.50'), `Expected 1,23,456.50 in ${formatted}`);
  assert.ok(formatted.includes('₹'), `Expected ₹ in ${formatted}`);
});

test('PaginationQuerySchema defaults to page 1 and limit 20', () => {
  const parsed = PaginationQuerySchema.parse({});
  assert.deepEqual(parsed, { page: 1, limit: 20 });
});
