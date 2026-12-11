import test from 'node:test';
import assert from 'node:assert/strict';
import { allocateOrderNumber, initializeOrderNumberStorage } from './order-number.js';

function fakeDatabase() {
  const registry = new Set();
  const counters = new Map();
  const query = async (sql, values = []) => {
    if (sql.includes('INSERT INTO dreams_order_number_registry') && sql.includes('unnest')) {
      values[0].forEach(number => registry.add(number));
    } else if (sql.includes('INSERT INTO dreams_order_number_counters') && sql.includes('GREATEST')) {
      const [year, number] = values;
      counters.set(year, Math.max(counters.get(year) || 0, number));
    }
  };
  return {
    query,
    connect: async () => ({
      query: async (sql, values = []) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rowCount: 0, rows: [] };
        if (sql.includes('INSERT INTO dreams_order_number_counters')) {
          if (!counters.has(values[0])) counters.set(values[0], 0);
          return { rowCount: 1, rows: [] };
        }
        if (sql.includes('UPDATE dreams_order_number_counters')) {
          const number = counters.get(values[0]) + 1;
          counters.set(values[0], number);
          return { rowCount: 1, rows: [{ last_number: String(number) }] };
        }
        if (sql.includes('INSERT INTO dreams_order_number_registry')) {
          const [number] = values;
          if (registry.has(number)) return { rowCount: 0, rows: [] };
          registry.add(number);
          return { rowCount: 1, rows: [{ order_number: number }] };
        }
        throw new Error(`Unexpected SQL in test: ${sql}`);
      },
      release() {}
    })
  };
}

test('order numbers continue after existing orders and remain unique', async () => {
  const database = fakeDatabase();
  await initializeOrderNumberStorage(database, [
    { order_number: 'ORD-2026-00009' },
    { order_number: 'ORD-00001' }
  ]);

  const numbers = await Promise.all(
    Array.from({ length: 20 }, () => allocateOrderNumber(database, 2026))
  );
  assert.equal(new Set(numbers).size, numbers.length);
  assert.deepEqual(numbers.sort(), Array.from({ length: 20 }, (_, index) =>
    `ORD-2026-${String(index + 10).padStart(5, '0')}`));
});

test('order allocations do not reuse previously reserved numbers', async () => {
  const database = fakeDatabase();
  await initializeOrderNumberStorage(database, []);
  assert.equal(await allocateOrderNumber(database, 2026), 'ORD-2026-00001');
  assert.equal(await allocateOrderNumber(database, 2026), 'ORD-2026-00002');
});
