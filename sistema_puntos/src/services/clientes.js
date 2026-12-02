import { conTransaccion } from '../db/pool.js';
import { ErrorNegocio } from '../errores.js';
import { hashSecreto } from './auth.js';
import { agregarMovimiento } from './movimientos.js';
import { descuentoActivo } from './descuentos.js';
import {
  emailOpcional,
  fechaNacimientoOpcional,
  pinValido,
  rutValido,
  texto,
} from './validacion.js';
import {
  BONOS,
  CUPONES,
  MESES_EXPIRACION_PUNTOS,
  MESES_REVISION_NIVEL,
  ZONA_HORARIA,
} from '../shared/reglas.js';
import {
  claveMes,
  esDiaDoblePuntos,
  estadoRacha,
  nivelPorClave,
  nivelTrasRevision,
  progresoNivel,
  requisitoMantencion,
} from '../shared/calculos.js';

// ---------------------------------------------------------------- Consultas auxiliares

export async function gastoUltimos12Meses(db, clienteId, ahora = new Date()) {
  const { rows } = await db.query(
    `SELECT coalesce(sum(monto), 0) AS gasto, count(*) AS visitas
       FROM compras
      WHERE cliente_id = $1
        AND creado_en > $2::timestamptz - interval '12 months'
        AND creado_en <= $2::timestamptz`,
    [clienteId, ahora],
  );
  return rows[0];
}

/** Meses ("YYYY-MM", hora de Chile) en que el cliente tuvo al menos una compra. */
export async function mesesConCompra(db, clienteId) {
  const { rows } = await db.query(
    `SELECT DISTINCT to_char(creado_en AT TIME ZONE $2, 'YYYY-MM') AS mes
       FROM compras WHERE cliente_id = $1`,
    [clienteId, ZONA_HORARIA],
  );
  return rows.map((r) => r.mes);
}

export async function registrarCambioNivel(tx, { clienteId, anterior, nuevo, motivo, fecha }) {
  await tx.query('UPDATE clientes SET nivel = $2, nivel_desde = $3 WHERE id = $1', [clienteId, nuevo, fecha]);
  if (anterior !== nuevo) {
    await tx.query(
      `INSERT INTO historial_niveles (cliente_id, nivel_anterior, nivel_nuevo, motivo, creado_en)
       VALUES ($1, $2, $3, $4, $5)`,
      [clienteId, anterior, nuevo, motivo, fecha],
    );
  }
}

// ---------------------------------------------------------------- Registro y búsqueda

export async function registrarCliente(datos, ahora = new Date()) {
  const rut = rutValido(datos.rut);
  const nombre = texto(datos.nombre, 'el nombre', { requerido: true });
  const email = emailOpcional(datos.email);
  const telefono = texto(datos.telefono, 'el teléfono', { max: 20 });
  const fechaNacimiento = fechaNacimientoOpcional(datos.fechaNacimiento, ahora);
  const pinHash = await hashSecreto(pinValido(datos.pin));

  return conTransaccion(async (tx) => {
    const { rows } = await tx.query(
      `INSERT INTO clientes (rut, nombre, email, telefono, fecha_nacimiento, pin_hash, nivel_desde, creado_en)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
       ON CONFLICT (rut) DO NOTHING
       RETURNING id`,
      [rut, nombre, email, telefono, fechaNacimiento, pinHash, ahora],
    );
    if (rows.length === 0) throw new ErrorNegocio('Ya existe un cliente registrado con ese RUT', 409);
    const clienteId = rows[0].id;

    await agregarMovimiento(tx, {
      clienteId,
      tipo: 'bienvenida',
      puntos: BONOS.bienvenida,
      descripcion: 'Bono de bienvenida',
      referencia: 'registro',
      fecha: ahora,
    });
    await sincronizarCliente(tx, clienteId, ahora);
    return clienteId;
  });
}

export async function idPorRut(db, valorRut) {
  const { rows } = await db.query('SELECT id FROM clientes WHERE rut = $1', [rutValido(valorRut)]);
  if (rows.length === 0) throw new ErrorNegocio('No hay ningún cliente registrado con ese RUT', 404);
  return rows[0].id;
}

export async function cambiarPin(clienteId, pin) {
  const pinHash = await hashSecreto(pinValido(pin));
  return conTransaccion(async (tx) => {
    const { rowCount } = await tx.query(
      `UPDATE clientes SET pin_hash = $2, intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = $1`,
      [clienteId, pinHash],
    );
    if (rowCount === 0) throw new ErrorNegocio('Cliente no encontrado', 404);
    // Cierra las sesiones abiertas en el portal con el PIN anterior.
    await tx.query(`DELETE FROM sesiones WHERE tipo = 'cliente' AND sujeto_id = $1`, [clienteId]);
  });
}

// ---------------------------------------------------------------- Sincronización

/**
 * Aplica todo lo que depende del paso del tiempo. Es idempotente y se llama antes de cada
 * operación sobre el cliente y en el mantenimiento periódico. Bloquea la fila del cliente.
 *   1. Vencimiento del saldo tras 12 meses sin actividad.
 *   2. Revisión anual de nivel (baja como máximo un nivel).
 *   3. Bono de cumpleaños (una vez al año, durante su mes, solo clientes activos).
 *   4. Cupones de beneficios del mes según el nivel.
 */
export async function sincronizarCliente(tx, clienteId, ahora = new Date()) {
  const { rows } = await tx.query(
    `SELECT id, nivel, saldo_puntos, fecha_nacimiento,
            coalesce(ultima_actividad, creado_en) <= $2::timestamptz - make_interval(months => $3) AS inactivo,
            nivel_desde <= $2::timestamptz - make_interval(months => $4) AS toca_revision
       FROM clientes WHERE id = $1
        FOR UPDATE`,
    [clienteId, ahora, MESES_EXPIRACION_PUNTOS, MESES_REVISION_NIVEL],
  );
  const cliente = rows[0];
  if (!cliente) throw new ErrorNegocio('Cliente no encontrado', 404);

  if (cliente.inactivo && cliente.saldo_puntos > 0) {
    await agregarMovimiento(tx, {
      clienteId,
      tipo: 'expiracion',
      puntos: -cliente.saldo_puntos,
      descripcion: `Puntos vencidos tras ${MESES_EXPIRACION_PUNTOS} meses sin actividad`,
      fecha: ahora,
    });
  }

  let nivel = cliente.nivel;
  if (cliente.toca_revision) {
    const { gasto } = await gastoUltimos12Meses(tx, clienteId, ahora);
    nivel = nivelTrasRevision(cliente.nivel, gasto);
    await registrarCambioNivel(tx, { clienteId, anterior: cliente.nivel, nuevo: nivel, motivo: 'revision_anual', fecha: ahora });
  }

  const mesActual = claveMes(ahora);
  const esMesCumpleanos = cliente.fecha_nacimiento?.slice(5, 7) === mesActual.slice(5, 7);
  if (esMesCumpleanos && !cliente.inactivo) {
    await agregarMovimiento(tx, {
      clienteId,
      tipo: 'cumpleanos',
      puntos: BONOS.cumpleanos,
      descripcion: '¡Feliz cumpleaños!',
      referencia: mesActual.slice(0, 4),
      fecha: ahora,
    });
  }

  for (const [tipo, cupon] of Object.entries(CUPONES)) {
    if (!cupon.niveles.includes(nivel)) continue;
    if (cupon.soloMesCumpleanos && !esMesCumpleanos) continue;
    await tx.query(
      `INSERT INTO cupones (cliente_id, tipo, periodo, creado_en) VALUES ($1, $2, $3, $4)
       ON CONFLICT (cliente_id, tipo, periodo) DO NOTHING`,
      [clienteId, tipo, mesActual, ahora],
    );
  }
}

/** Sincroniza y retorna el estado en una sola transacción. */
export async function estadoSincronizado(clienteId, ahora = new Date()) {
  return conTransaccion(async (tx) => {
    await sincronizarCliente(tx, clienteId, ahora);
    return obtenerEstadoCliente(tx, clienteId, ahora);
  });
}

// ---------------------------------------------------------------- Estado para caja y portal

export async function obtenerEstadoCliente(db, clienteId, ahora = new Date()) {
  const { rows } = await db.query(
    `SELECT id, rut, nombre, email, telefono, fecha_nacimiento, nivel, nivel_desde, saldo_puntos, creado_en,
            nivel_desde + make_interval(months => $2) AS proxima_revision,
            coalesce(ultima_actividad, creado_en) + make_interval(months => $3) AS puntos_vencen_en
       FROM clientes WHERE id = $1`,
    [clienteId, MESES_REVISION_NIVEL, MESES_EXPIRACION_PUNTOS],
  );
  const c = rows[0];
  if (!c) throw new ErrorNegocio('Cliente no encontrado', 404);

  const mesActual = claveMes(ahora);
  const { gasto, visitas } = await gastoUltimos12Meses(db, clienteId, ahora);
  const meses = await mesesConCompra(db, clienteId);
  const { rows: cupones } = await db.query(
    `SELECT id, tipo, periodo FROM cupones
      WHERE cliente_id = $1 AND periodo = $2 AND usado_en IS NULL
      ORDER BY id`,
    [clienteId, mesActual],
  );
  const { rows: recompensas } = await db.query(
    'SELECT id, nombre, descripcion, puntos FROM recompensas WHERE activa ORDER BY puntos, id',
  );
  const { rows: movimientos } = await db.query(
    `SELECT id, tipo, puntos, descripcion, creado_en AS fecha
       FROM movimientos_puntos WHERE cliente_id = $1
      ORDER BY creado_en DESC, id DESC
      LIMIT 30`,
    [clienteId],
  );

  const nivel = nivelPorClave(c.nivel);
  return {
    cliente: {
      id: c.id,
      rut: c.rut,
      nombre: c.nombre,
      email: c.email,
      telefono: c.telefono,
      fechaNacimiento: c.fecha_nacimiento,
      miembroDesde: c.creado_en,
    },
    saldo: c.saldo_puntos,
    puntosVencenEn: c.saldo_puntos > 0 ? c.puntos_vencen_en : null,
    nivel: {
      clave: nivel.clave,
      nombre: nivel.nombre,
      emoji: nivel.emoji,
      multiplicador: nivel.multiplicador,
      beneficios: nivel.beneficios,
      desde: c.nivel_desde,
      proximaRevision: c.proxima_revision,
    },
    gasto12m: gasto,
    visitas12m: visitas,
    progreso: progresoNivel(c.nivel, gasto),
    mantencion: requisitoMantencion(c.nivel, gasto),
    racha: estadoRacha(meses, mesActual),
    dobleHoy: esDiaDoblePuntos(ahora),
    cupones: cupones.map((cu) => ({ ...cu, nombre: CUPONES[cu.tipo].nombre })),
    descuento: await descuentoActivo(db, clienteId, ahora),
    catalogo: recompensas.map((r) => ({ ...r, faltan: Math.max(0, r.puntos - c.saldo_puntos) })),
    movimientos,
  };
}
