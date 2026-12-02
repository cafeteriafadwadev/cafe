/**
 * Registra un movimiento en el libro de puntos y actualiza el saldo en la misma transacción.
 * Con `referencia`, el movimiento es idempotente: si ya existe uno igual (cliente, tipo, referencia)
 * no se repite y retorna null.
 */
export async function agregarMovimiento(
  tx,
  { clienteId, tipo, puntos, descripcion, referencia = null, compraId = null, canjeId = null, usuarioId = null, fecha = new Date() },
) {
  const { rows } = await tx.query(
    `INSERT INTO movimientos_puntos
       (cliente_id, tipo, puntos, descripcion, referencia, compra_id, canje_id, usuario_id, creado_en)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (cliente_id, tipo, referencia) DO NOTHING
     RETURNING id, tipo, puntos, descripcion`,
    [clienteId, tipo, puntos, descripcion, referencia, compraId, canjeId, usuarioId, fecha],
  );
  if (rows.length === 0) return null;
  await tx.query('UPDATE clientes SET saldo_puntos = saldo_puntos + $2 WHERE id = $1', [clienteId, puntos]);
  return rows[0];
}
