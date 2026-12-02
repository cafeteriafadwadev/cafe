import { pool } from '../db/pool.js';

/** Días sin comprar a partir de los cuales un cliente con saldo se considera "en riesgo". */
const DIAS_RIESGO = 45;

export async function obtenerEstadisticas() {
  const [porNivel, ventas, puntos, saldo, enRiesgo, topCanjes] = await Promise.all([
    pool.query('SELECT nivel, count(*) AS clientes FROM clientes GROUP BY nivel'),
    pool.query(
      `SELECT count(*) AS compras, coalesce(sum(monto), 0) AS gasto, count(DISTINCT cliente_id) AS clientes
         FROM compras WHERE creado_en > now() - interval '30 days'`,
    ),
    pool.query(
      `SELECT coalesce(sum(puntos) FILTER (WHERE puntos > 0), 0)        AS emitidos,
              coalesce(-sum(puntos) FILTER (WHERE tipo = 'canje'), 0)   AS canjeados,
              coalesce(-sum(puntos) FILTER (WHERE tipo = 'expiracion'), 0) AS vencidos
         FROM movimientos_puntos WHERE creado_en > now() - interval '30 days'`,
    ),
    pool.query('SELECT count(*) AS clientes, coalesce(sum(saldo_puntos), 0) AS puntos FROM clientes'),
    pool.query(
      `SELECT c.id, c.rut, c.nombre, c.nivel, c.saldo_puntos AS saldo, max(co.creado_en) AS ultima_compra,
              cd.codigo AS codigo_activo, cd.expira_en AS codigo_expira
         FROM clientes c
         JOIN compras co ON co.cliente_id = c.id
         LEFT JOIN LATERAL (
           SELECT codigo, expira_en FROM codigos_descuento
            WHERE cliente_id = c.id AND usado_en IS NULL AND expira_en > now()
            ORDER BY creado_en DESC, id DESC
            LIMIT 1
         ) cd ON TRUE
        WHERE c.saldo_puntos > 0
        GROUP BY c.id, cd.codigo, cd.expira_en
       HAVING max(co.creado_en) < now() - make_interval(days => $1)
        ORDER BY c.saldo_puntos DESC
        LIMIT 20`,
      [DIAS_RIESGO],
    ),
    pool.query(
      `SELECT r.nombre, count(*) AS canjes
         FROM canjes ca JOIN recompensas r ON r.id = ca.recompensa_id
        WHERE ca.creado_en > now() - interval '30 days'
        GROUP BY r.nombre ORDER BY canjes DESC LIMIT 5`,
    ),
  ]);

  return {
    clientesPorNivel: Object.fromEntries(porNivel.rows.map((r) => [r.nivel, r.clientes])),
    totalClientes: saldo.rows[0].clientes,
    puntosEnCirculacion: saldo.rows[0].puntos,
    ultimos30Dias: { ...ventas.rows[0], ...puntos.rows[0] },
    diasRiesgo: DIAS_RIESGO,
    clientesEnRiesgo: enRiesgo.rows,
    recompensasPopulares: topCanjes.rows,
  };
}
