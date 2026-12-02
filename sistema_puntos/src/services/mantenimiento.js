import { conTransaccion, pool } from '../db/pool.js';
import { limpiarSesionesVencidas } from './auth.js';
import { sincronizarCliente } from './clientes.js';

/**
 * Sincroniza a todos los clientes: vence saldos inactivos, aplica revisiones anuales,
 * entrega bonos de cumpleaños y emite los cupones del mes aunque el cliente no aparezca.
 * Cada cliente va en su propia transacción para que un error no frene al resto.
 */
export async function ejecutarMantenimiento(ahora = new Date()) {
  const { rows } = await pool.query('SELECT id FROM clientes ORDER BY id');
  let errores = 0;
  for (const { id } of rows) {
    try {
      await conTransaccion((tx) => sincronizarCliente(tx, id, ahora));
    } catch (error) {
      errores++;
      console.error(`Mantenimiento: error con el cliente ${id}`, error);
    }
  }
  await limpiarSesionesVencidas();
  return { clientes: rows.length, errores };
}
