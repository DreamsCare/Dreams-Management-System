function orderYearAndNumber(orderNumber) {
  const match = /^ORD-(\d{4})-(\d+)$/.exec(String(orderNumber || ''));
  return match ? { year: Number(match[1]), number: Number(match[2]) } : null;
}

export async function initializeOrderNumberStorage(database, orders) {
  await database.query(`CREATE TABLE IF NOT EXISTS dreams_order_number_registry (
    order_number TEXT PRIMARY KEY
  )`);
  await database.query(`CREATE TABLE IF NOT EXISTS dreams_order_number_counters (
    year INTEGER PRIMARY KEY,
    last_number BIGINT NOT NULL DEFAULT 0 CHECK (last_number >= 0)
  )`);

  const orderNumbers = [...new Set((orders || []).map(order => order.order_number).filter(Boolean))];
  if (orderNumbers.length) {
    await database.query(
      `INSERT INTO dreams_order_number_registry (order_number)
       SELECT order_number FROM unnest($1::text[]) AS order_numbers(order_number)
       ON CONFLICT (order_number) DO NOTHING`,
      [orderNumbers]
    );
  }

  const counters = new Map();
  for (const orderNumber of orderNumbers) {
    const parsed = orderYearAndNumber(orderNumber);
    if (parsed) counters.set(parsed.year, Math.max(counters.get(parsed.year) || 0, parsed.number));
  }
  for (const [year, lastNumber] of counters) {
    await database.query(
      `INSERT INTO dreams_order_number_counters (year, last_number)
       VALUES ($1, $2)
       ON CONFLICT (year) DO UPDATE
       SET last_number = GREATEST(dreams_order_number_counters.last_number, EXCLUDED.last_number)`,
      [year, lastNumber]
    );
  }
}

export async function allocateOrderNumber(database, year) {
  const client = await database.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO dreams_order_number_counters (year, last_number)
       VALUES ($1, 0) ON CONFLICT (year) DO NOTHING`,
      [year]
    );

    while (true) {
      const { rows: [counter] } = await client.query(
        `UPDATE dreams_order_number_counters
         SET last_number = last_number + 1
         WHERE year = $1
         RETURNING last_number`,
        [year]
      );
      if (!counter) throw new Error(`Order number counter is missing for ${year}`);
      const orderNumber = `ORD-${year}-${String(counter.last_number).padStart(5, '0')}`;
      const reserved = await client.query(
        `INSERT INTO dreams_order_number_registry (order_number)
         VALUES ($1) ON CONFLICT (order_number) DO NOTHING
         RETURNING order_number`,
        [orderNumber]
      );
      if (reserved.rowCount) {
        await client.query('COMMIT');
        return orderNumber;
      }
    }
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
