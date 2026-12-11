function receiptYearAndNumber(receiptNumber) {
  const match = /^RCPT-(\d{4})-(\d+)$/.exec(String(receiptNumber || ''));
  return match ? { year: Number(match[1]), number: Number(match[2]) } : null;
}

export async function initializeReceiptNumberStorage(database, sales) {
  await database.query(`CREATE TABLE IF NOT EXISTS dreams_receipt_number_registry (
    receipt_number TEXT PRIMARY KEY
  )`);
  await database.query(`CREATE TABLE IF NOT EXISTS dreams_receipt_number_counters (
    year INTEGER PRIMARY KEY,
    last_number BIGINT NOT NULL DEFAULT 0 CHECK (last_number >= 0)
  )`);

  const receiptNumbers = [...new Set((sales || []).map(sale => sale.receipt_number).filter(Boolean))];
  if (receiptNumbers.length) {
    await database.query(
      `INSERT INTO dreams_receipt_number_registry (receipt_number)
       SELECT receipt_number FROM unnest($1::text[]) AS receipt_numbers(receipt_number)
       ON CONFLICT (receipt_number) DO NOTHING`,
      [receiptNumbers]
    );
  }

  const counters = new Map();
  for (const receiptNumber of receiptNumbers) {
    const parsed = receiptYearAndNumber(receiptNumber);
    if (parsed) counters.set(parsed.year, Math.max(counters.get(parsed.year) || 0, parsed.number));
  }
  for (const [year, lastNumber] of counters) {
    await database.query(
      `INSERT INTO dreams_receipt_number_counters (year, last_number)
       VALUES ($1, $2)
       ON CONFLICT (year) DO UPDATE
       SET last_number = GREATEST(dreams_receipt_number_counters.last_number, EXCLUDED.last_number)`,
      [year, lastNumber]
    );
  }
}

export async function allocateReceiptNumber(database, year) {
  const client = await database.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO dreams_receipt_number_counters (year, last_number)
       VALUES ($1, 0) ON CONFLICT (year) DO NOTHING`,
      [year]
    );

    while (true) {
      const { rows: [counter] } = await client.query(
        `UPDATE dreams_receipt_number_counters
         SET last_number = last_number + 1
         WHERE year = $1
         RETURNING last_number`,
        [year]
      );
      if (!counter) throw new Error(`Receipt number counter is missing for ${year}`);
      const receiptNumber = `RCPT-${year}-${String(counter.last_number).padStart(5, '0')}`;
      const reserved = await client.query(
        `INSERT INTO dreams_receipt_number_registry (receipt_number)
         VALUES ($1) ON CONFLICT (receipt_number) DO NOTHING
         RETURNING receipt_number`,
        [receiptNumber]
      );
      if (reserved.rowCount) {
        await client.query('COMMIT');
        return receiptNumber;
      }
    }
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
