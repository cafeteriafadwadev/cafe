import { conTransaccion } from '../db/pool.js';
import { ErrorNegocio } from '../errores.js';
import { agregarMovimiento } from './movimientos.js';
import { bloquearDescuento, marcarDescuentoUsado } from './descuentos.js';
import {
  gastoUltimos12Meses,
  mesesConCompra,
  obtenerEstadoCliente,
  registrarCambioNivel,
  sincronizarCliente,
} from './clientes.js';
import { BONOS, MONTO_MAXIMO_COMPRA } from '../shared/reglas.js';
import {
  aplicarDescuento,
  calcularPuntosCompra,
  claveMes,
  correspondeBonoRegularidad,
  largoRacha,
  nivelPorGasto,
  rangoNivel,
} from '../shared/calculos.js';
import { formatoClp } from '../shared/formato.js';
import { versionActual } from './programa.js';

/**
 * Registra una compra y aplica, en este orden:
 *   descuento de reactivación (si viene `descuentoId`) → puntos de la compra (con el nivel que tenía
 *   al comprar) → bono de regularidad → subida de nivel
 *   inmediata si el gasto de 12 meses cruza un umbral.
 * Con descuento, puntos y gasto se calculan sobre lo pagado; el tope se valida sobre el total.
 */
export async function registrarCompra({ clienteId, monto: montoOriginal, descuentoId, usuarioId = null, ahora = new Date() }) {
  if (!Number.isSafeInteger(montoOriginal) || montoOriginal <= 0 || montoOriginal > MONTO_MAXIMO_COMPRA) {
    throw new ErrorNegocio(`El monto debe ser un número entero entre 1 y ${formatoClp(MONTO_MAXIMO_COMPRA)}`);
  }

  const reglas = versionActual(); // versión con que se calcula esta compra
  return conTransaccion(async (tx) => {
    await sincronizarCliente(tx, clienteId, ahora);
    const {
      rows: [cliente],
    } = await tx.query('SELECT nivel FROM clientes WHERE id = $1', [clienteId]);

    let monto = montoOriginal;
    let descuento = null;
    if (descuentoId !== undefined) {
      descuento = await bloquearDescuento(tx, { clienteId, descuentoId, ahora });
      monto = aplicarDescuento(montoOriginal, descuento.porcentaje).montoFinal;
    }

    const calculo = calcularPuntosCompra(monto, cliente.nivel, ahora);
    const {
      rows: [compra],
    } = await tx.query(
      `INSERT INTO compras (cliente_id, monto, nivel, multiplicador, factor_dia, puntos, usuario_id, creado_en, regla_version, regla_huella)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [clienteId, monto, cliente.nivel, calculo.multiplicador, calculo.factorDia, calculo.puntos, usuarioId, ahora, reglas.version, reglas.huella],
    );
    if (descuento) await marcarDescuentoUsado(tx, { id: descuento.id, compraId: compra.id, usuarioId, ahora });
    if (calculo.puntos > 0) {
      await agregarMovimiento(tx, {
        clienteId,
        tipo: 'compra',
        puntos: calculo.puntos,
        descripcion:
          `Compra de ${formatoClp(monto)}` +
          (descuento ? ` (${descuento.porcentaje}% dcto.)` : '') +
          (calculo.factorDia > 1 ? ' (doble puntos)' : ''),
        compraId: compra.id,
        usuarioId,
        fecha: ahora,
      });
    }
    await tx.query('UPDATE clientes SET ultima_actividad = $2 WHERE id = $1', [clienteId, ahora]);

    const bonos = [];

    const mes = claveMes(ahora);
    const racha = largoRacha(await mesesConCompra(tx, clienteId), mes);
    if (correspondeBonoRegularidad(racha)) {
      const bono = await agregarMovimiento(tx, {
        clienteId,
        tipo: 'regularidad',
        puntos: BONOS.regularidad.puntos,
        descripcion: `Bono de regularidad: ${racha} meses seguidos`,
        referencia: mes,
        fecha: ahora,
      });
      if (bono) bonos.push(bono);
    }

    let nivelNuevo = null;
    const { gasto } = await gastoUltimos12Meses(tx, clienteId, ahora);
    const nivelGasto = nivelPorGasto(gasto);
    if (rangoNivel(nivelGasto.clave) > rangoNivel(cliente.nivel)) {
      nivelNuevo = nivelGasto.clave;
      await registrarCambioNivel(tx, {
        clienteId,
        anterior: cliente.nivel,
        nuevo: nivelNuevo,
        motivo: 'subida',
        fecha: ahora,
      });
      // Emite los cupones del nuevo nivel para este mes.
      await sincronizarCliente(tx, clienteId, ahora);
    }

    return {
      resultado: {
        compraId: compra.id,
        monto,
        montoOriginal,
        descuentoAplicado: descuento && { porcentaje: descuento.porcentaje, descuento: montoOriginal - monto },
        ...calculo,
        bonos,
        puntosTotales: calculo.puntos + bonos.reduce((suma, b) => suma + b.puntos, 0),
        nivelAnterior: cliente.nivel,
        nivelNuevo,
      },
      estado: await obtenerEstadoCliente(tx, clienteId, ahora),
    };
  });
}
