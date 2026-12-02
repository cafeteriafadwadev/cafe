import pg from 'pg';
import { config } from '../config.js';

// DATE → "YYYY-MM-DD" tal cual (evita corrimientos por zona horaria al convertir a Date).
pg.types.setTypeParser(pg.types.builtins.DATE, (valor) => valor);
// BIGINT (count, sum) y NUMERIC → number. Los montos de este sistema caben de sobra en un double.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);
pg.types.setTypeParser(pg.types.builtins.NUMERIC, Number);

export const pool = new pg.Pool({ connectionString: config.databaseUrl });

/** Ejecuta `fn(tx)` dentro de una transacción; hace ROLLBACK si lanza. */
export async function conTransaccion(fn) {
  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    const resultado = await fn(tx);
    await tx.query('COMMIT');
    return resultado;
  } catch (error) {
    await tx.query('ROLLBACK');
    throw error;
  } finally {
    tx.release();
  }
}
