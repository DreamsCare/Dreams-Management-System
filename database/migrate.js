import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required. Add it to .env.');
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const migrations = ['001_initial_schema.sql', '002_runtime_delete.sql'];

try {
  for (const migration of migrations) {
    const sql = fs.readFileSync(path.join(__dirname, migration), 'utf8');
    await pool.query(sql);
    console.log(`PostgreSQL migration completed: ${migration}`);
  }
} finally {
  await pool.end();
}
