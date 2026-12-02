import { conTransaccion } from '../db/pool.js';
import { ErrorNegocio } from '../errores.js';
import { agregarMovimiento } from './movimientos.js';
import { obtenerEstadoCliente, sincronizarCliente } from './clientes.js';
import { texto } from './validacion.js';
import { CUPONES } from '../shared/reglas.js';
import { claveMes } from '../shared/calculos.js';

const AJUSTE_MAXIMO = 100_000;

/**
 * `puntosEsperados` (opcional) es el precio que vio la caja: si un admin lo cambió mientras tanto,
 * se rechaza el canje en vez de cobrar un precio distinto al confirmado.
 */
export async function canjearRecompensa({
  clienteId,
  recompensaId,
  puntosEsperados,
  usuarioId = null,
  ahora = new Date(),
}) {
  return conTransaccion(async (tx) => {
    await sincronizarCliente(tx, clienteId, ahora);
    const {
      rows: [recompensa],
    } = await tx.query('SELECT id, nombre, puntos FROM recompensas WHERE id = $1 AND activa', [recompensaId]);
    if (!recompensa) throw new ErrorNegocio('La recompensa no existe o no está disponible', 404);
    if (puntosEsperados !== undefined && puntosEsperados !== recompensa.puntos) {
      throw new ErrorNegocio(
        `El precio de "${recompensa.nombre}" cambió a ${recompensa.puntos} pts; confirma de nuevo el canje`,
        409,
      );
    }

    const {
      rows: [cliente],
    } = await tx.query('SELECT saldo_puntos FROM clientes WHERE id = $1', [clienteId]);
    if (cliente.saldo_puntos < recompensa.puntos) {
      throw new ErrorNegocio(
        `Saldo insuficiente: tiene ${cliente.saldo_puntos} pts y "${recompensa.nombre}" cuesta ${recompensa.puntos} pts`,
      );
    }

    const {
      rows: [canje],
    } = await tx.query(
      `INSERT INTO canjes (cliente_id, recompensa_id, puntos, usuario_id, creado_en)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [clienteId, recompensa.id, recompensa.puntos, usuarioId, ahora],
    );
    await agregarMovimiento(tx, {
      clienteId,
      tipo: 'canje',
      puntos: -recompensa.puntos,
      descripcion: `Canje: ${recompensa.nombre}`,
      canjeId: canje.id,
      usuarioId,
      fecha: ahora,
    });
    await tx.query('UPDATE clientes SET ultima_actividad = $2 WHERE id = $1', [clienteId, ahora]);

    return {
      resultado: { canjeId: canje.id, recompensa: recompensa.nombre, puntos: recompensa.puntos },
      estado: await obtenerEstadoCliente(tx, clienteId, ahora),
    };
  });
}

export async function usarCupon({ clienteId, cuponId, usuarioId = null, ahora = new Date() }) {
  return conTransaccion(async (tx) => {
    await sincronizarCliente(tx, clienteId, ahora);
    const {
      rows: [cupon],
    } = await tx.query('SELECT id, tipo, periodo, usado_en FROM cupones WHERE id = $1 AND cliente_id = $2 FOR UPDATE', [
      cuponId,
      clienteId,
    ]);
    if (!cupon) throw new ErrorNegocio('Cupón no encontrado', 404);
    if (cupon.usado_en) throw new ErrorNegocio('Este cupón ya fue usado');
    if (cupon.periodo !== claveMes(ahora)) throw new ErrorNegocio('Este cupón ya venció');

    await tx.query('UPDATE cupones SET usado_en = $2, usuario_id = $3 WHERE id = $1', [cupon.id, ahora, usuarioId]);
    await tx.query('UPDATE clientes SET ultima_actividad = $2 WHERE id = $1', [clienteId, ahora]);

    return {
      resultado: { cuponId: cupon.id, nombre: CUPONES[cupon.tipo].nombre },
      estado: await obtenerEstadoCliente(tx, clienteId, ahora),
    };
  });
}

/** Corrección manual de saldo (solo admin). No cuenta como actividad del cliente. */
export async function ajustarPuntos({ clienteId, puntos, motivo, usuarioId, ahora = new Date() }) {
  if (!Number.isSafeInteger(puntos) || puntos === 0 || Math.abs(puntos) > AJUSTE_MAXIMO) {
    throw new ErrorNegocio(`El ajuste debe ser un entero distinto de 0 y de hasta ±${AJUSTE_MAXIMO} pts`);
  }
  const motivoLimpio = texto(motivo, 'el motivo del ajuste', { requerido: true, max: 200 });

  return conTransaccion(async (tx) => {
    await sincronizarCliente(tx, clienteId, ahora);
    const {
      rows: [cliente],
    } = await tx.query('SELECT saldo_puntos FROM clientes WHERE id = $1', [clienteId]);
    if (cliente.saldo_puntos + puntos < 0) {
      throw new ErrorNegocio(`El ajuste dejaría el saldo negativo (saldo actual: ${cliente.saldo_puntos} pts)`);
    }
    await agregarMovimiento(tx, {
      clienteId,
      tipo: 'ajuste',
      puntos,
      descripcion: `Ajuste: ${motivoLimpio}`,
      usuarioId,
      fecha: ahora,
    });
    return { resultado: { puntos }, estado: await obtenerEstadoCliente(tx, clienteId, ahora) };
  });
}
