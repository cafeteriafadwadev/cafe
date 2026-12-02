import { readFile } from 'node:fs/promises';
import path from 'node:path';

export async function migrar(db) {
  const sql = await readFile(path.join(import.meta.dirname, 'esquema.sql'), 'utf8');
  await db.query(sql);
}

if (process.argv[1] === import.meta.filename) {
  const { pool } = await import('./pool.js');
  try {
    await migrar(pool);
    console.log('Esquema aplicado.');
  } finally {
    await pool.end();
  }
}
