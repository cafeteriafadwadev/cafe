// Descuentos de reactivación: acceso a la base, sin depender de otros servicios.
import crypto from 'node:crypto';
import { ErrorNegocio } from '../errores.js';
import { DESCUENTO_PROMOCION } from '../shared/reglas.js';

/** Sin 0/O ni 1/I, para que se lea sin dudas en el teléfono del cliente. */
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LARGO_CODIGO = 8;

const generarCodigo = () =>
  Array.from({ length: LARGO_CODIGO }, () => ALFABETO[crypto.randomInt(ALFABETO.length)]).join('');

const aDescuento = (fila) =>
  fila && { id: fila.id, codigo: fila.codigo, porcentaje: fila.porcentaje, expiraEn: fila.expira_en };

/** Descuento vigente más reciente del cliente, o null. */
export async function descuentoActivo(db, clienteId, ahora = new Date(), { bloquear = false } = {}) {
  const { rows } = await db.query(
    `SELECT id, codigo, porcentaje, expira_en FROM codigos_descuento
      WHERE cliente_id = $1 AND usado_en IS NULL AND expira_en > $2
      ORDER BY creado_en DESC, id DESC
      LIMIT 1 ${bloquear ? 'FOR UPDATE' : ''}`,
    [clienteId, ahora],
  );
  return aDescuento(rows[0]) ?? null;
}

export async function crearDescuento(tx, { clienteId, ahora = new Date() }) {
  const expiraEn = new Date(ahora.getTime() + DESCUENTO_PROMOCION.diasVigencia * 24 * 60 * 60 * 1000);
  for (let intento = 1; ; intento++) {
    // SAVEPOINT: un choque del UNIQUE no debe abortar la transacción que lo envuelve.
    await tx.query('SAVEPOINT codigo_descuento');
    try {
      const { rows } = await tx.query(
        `INSERT INTO codigos_descuento (cliente_id, codigo, porcentaje, expira_en, creado_en)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, codigo, porcentaje, expira_en`,
        [clienteId, generarCodigo(), DESCUENTO_PROMOCION.porcentaje, expiraEn, ahora],
      );
      await tx.query('RELEASE SAVEPOINT codigo_descuento');
      return aDescuento(rows[0]);
    } catch (error) {
      await tx.query('ROLLBACK TO SAVEPOINT codigo_descuento');
      if (error.code !== '23505' || intento >= 5) throw error;
    }
  }
}

/** Bloquea el descuento para aplicarlo en una compra; 409 si ya no está vigente. */
export async function bloquearDescuento(tx, { clienteId, descuentoId, ahora = new Date() }) {
  const { rows } = await tx.query(
    `SELECT id, codigo, porcentaje, expira_en FROM codigos_descuento
      WHERE id = $1 AND cliente_id = $2 AND usado_en IS NULL AND expira_en > $3
        FOR UPDATE`,
    [descuentoId, clienteId, ahora],
  );
  if (rows.length === 0) throw new ErrorNegocio('El descuento ya no está disponible (vencido o ya usado)', 409);
  return aDescuento(rows[0]);
}

export async function marcarDescuentoUsado(tx, { id, compraId, usuarioId = null, ahora = new Date() }) {
  await tx.query('UPDATE codigos_descuento SET usado_en = $2, compra_id = $3, usuario_id = $4 WHERE id = $1', [
    id,
    ahora,
    compraId,
    usuarioId,
  ]);
}
