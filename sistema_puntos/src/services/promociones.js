import { conTransaccion, pool } from '../db/pool.js';
import { ErrorNegocio } from '../errores.js';
import { sincronizarCliente } from './clientes.js';
import { enviarCorreo } from './correo.js';
import { crearDescuento, descuentoActivo } from './descuentos.js';
import { NOMBRE_PROGRAMA } from '../shared/reglas.js';
import { formatoFecha } from '../shared/formato.js';

/**
 * Envía al cliente un correo de reactivación con las recompensas que ya puede canjear y un
 * descuento para su próxima compra. Si ya tiene un descuento vigente se reenvía el mismo (mismo
 * código y vencimiento), así varios clics o un reintento no generan códigos nuevos.
 */
export async function enviarPromocion({ clienteId, ahora = new Date(), enviarCorreoFn = enviarCorreo }) {
  const datos = await conTransaccion(async (tx) => {
    await sincronizarCliente(tx, clienteId, ahora);
    const {
      rows: [cliente],
    } = await tx.query('SELECT nombre, email, saldo_puntos FROM clientes WHERE id = $1', [clienteId]);
    if (!cliente.email) throw new ErrorNegocio('El cliente no tiene correo registrado');

    const existente = await descuentoActivo(tx, clienteId, ahora, { bloquear: true });
    const descuento = existente ?? (await crearDescuento(tx, { clienteId, ahora }));
    const { rows: recompensas } = await tx.query(
      'SELECT nombre, puntos FROM recompensas WHERE activa AND puntos <= $1 ORDER BY puntos, id',
      [cliente.saldo_puntos],
    );
    return { cliente, descuento, recompensas, esNuevo: !existente };
  });

  // Fuera de la transacción: no se mantiene bloqueado al cliente durante la llamada SMTP.
  try {
    await enviarCorreoFn({ para: datos.cliente.email, ...plantillaPromocion(datos) });
  } catch (error) {
    // Si el correo no salió, un descuento recién creado no debe aparecer en caja.
    if (datos.esNuevo) {
      await pool.query('DELETE FROM codigos_descuento WHERE id = $1 AND usado_en IS NULL', [datos.descuento.id]);
    }
    throw error;
  }

  return {
    codigo: datos.descuento.codigo,
    expiraEn: datos.descuento.expiraEn,
    recompensasIncluidas: datos.recompensas.length,
  };
}

const escaparHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function plantillaPromocion({ cliente, descuento, recompensas }) {
  const nombre = cliente.nombre.split(' ')[0];
  const vence = formatoFecha(descuento.expiraEn);
  const asunto = `☕ Te extrañamos: ${descuento.porcentaje}% de descuento en tu próxima visita`;

  const texto = [
    `Hola, ${nombre}:`,
    '',
    `Hace un tiempo que no te vemos en ${NOMBRE_PROGRAMA} y queremos invitarte de vuelta.`,
    '',
    ...(recompensas.length > 0
      ? [
          `Con tus ${cliente.saldo_puntos} puntos ya puedes canjear:`,
          ...recompensas.map((r) => `  • ${r.nombre} (${r.puntos} pts)`),
          '',
        ]
      : []),
    `Además, tienes un ${descuento.porcentaje}% de descuento en tu próxima compra.`,
    `Código: ${descuento.codigo}`,
    `Válido hasta el ${vence}.`,
    '',
    'Solo di tu RUT en caja: el descuento se aplica automáticamente.',
    '',
    `¡Te esperamos! — ${NOMBRE_PROGRAMA}`,
  ].join('\n');

  const html = `<!doctype html>
<html lang="es"><body style="margin:0;padding:24px;background:#f7f0e2;font-family:Georgia,serif;color:#362114">
<div style="max-width:520px;margin:0 auto;background:#fffdf8;border:1px solid #c9a45c;padding:28px">
  <p style="margin:0 0 4px;font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#22696b">${escaparHtml(NOMBRE_PROGRAMA)}</p>
  <h1 style="margin:0 0 16px;font-size:26px;font-weight:normal">Hola, ${escaparHtml(nombre)}</h1>
  <p style="font-size:16px;line-height:1.5">Hace un tiempo que no te vemos y queremos invitarte de vuelta.</p>
  ${
    recompensas.length > 0
      ? `<h2 style="margin:24px 0 8px;font-size:18px;font-weight:normal">Con tus ${cliente.saldo_puntos} puntos ya puedes canjear</h2>
  <ul style="margin:0;padding-left:20px;font-size:16px;line-height:1.6">${recompensas
    .map((r) => `<li>${escaparHtml(r.nombre)} <span style="color:#6e5646">(${r.puntos} pts)</span></li>`)
    .join('')}</ul>`
      : ''
  }
  <div style="margin:24px 0;padding:20px;text-align:center;background:#f3ead8;border-left:3px solid #c9a45c">
    <p style="margin:0;font-size:22px">${descuento.porcentaje}% de descuento en tu próxima compra</p>
    <p style="margin:12px 0 4px;font-family:monospace;font-size:24px;letter-spacing:4px;color:#22696b">${escaparHtml(descuento.codigo)}</p>
    <p style="margin:0;font-size:14px;color:#6e5646">Válido hasta el ${escaparHtml(vence)}</p>
  </div>
  <p style="font-size:16px;line-height:1.5"><strong>Solo di tu RUT en caja:</strong> el descuento se aplica automáticamente.</p>
  <p style="margin-top:24px;font-size:16px">¡Te esperamos!</p>
</div>
</body></html>`;

  return { asunto, html, texto };
}
