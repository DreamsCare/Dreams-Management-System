import test from 'node:test';
import assert from 'node:assert/strict';
import { allocateReceiptNumber, initializeReceiptNumberStorage } from './receipt-number.js';

function fakeDatabase() {
  const registry = new Set();
  const counters = new Map();
  const query = async (sql, values = []) => {
    if (sql.includes('INSERT INTO dreams_receipt_number_registry') && sql.includes('unnest')) {
      values[0].forEach(number => registry.add(number));
    } else if (sql.includes('INSERT INTO dreams_receipt_number_counters') && sql.includes('GREATEST')) {
      const [year, number] = values;
      counters.set(year, Math.max(counters.get(year) || 0, number));
    }
  };
  return {
    query,
    connect: async () => ({
      query: async (sql, values = []) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rowCount: 0, rows: [] };
        if (sql.includes('INSERT INTO dreams_receipt_number_counters')) {
          if (!counters.has(values[0])) counters.set(values[0], 0);
          return { rowCount: 1, rows: [] };
        }
        if (sql.includes('UPDATE dreams_receipt_number_counters')) {
          const number = counters.get(values[0]) + 1;
          counters.set(values[0], number);
          return { rowCount: 1, rows: [{ last_number: String(number) }] };
        }
        if (sql.includes('INSERT INTO dreams_receipt_number_registry')) {
          const [number] = values;
          if (registry.has(number)) return { rowCount: 0, rows: [] };
          registry.add(number);
          return { rowCount: 1, rows: [{ receipt_number: number }] };
        }
        throw new Error(`Unexpected SQL in test: ${sql}`);
      },
      release() {}
    })
  };
}

test('receipt numbers continue past existing receipts and stay unique across concurrent allocations', async () => {
  const database = fakeDatabase();
  await initializeReceiptNumberStorage(database, [
    { receipt_number: 'RCPT-2026-00009' },
    { receipt_number: 'LEG-20261210-ABC12345' }
  ]);

  const receipts = await Promise.all(
    Array.from({ length: 20 }, () => allocateReceiptNumber(database, 2026))
  );
  assert.equal(new Set(receipts).size, receipts.length);
  assert.deepEqual(receipts.sort(), Array.from({ length: 20 }, (_, index) =>
    `RCPT-2026-${String(index + 10).padStart(5, '0')}`));
});

test('receipt allocations never reuse a previously reserved number', async () => {
  const database = fakeDatabase();
  await initializeReceiptNumberStorage(database, []);
  assert.equal(await allocateReceiptNumber(database, 2026), 'RCPT-2026-00001');
  assert.equal(await allocateReceiptNumber(database, 2026), 'RCPT-2026-00002');
});
