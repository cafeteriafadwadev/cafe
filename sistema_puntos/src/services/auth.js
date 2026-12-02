import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { pool } from '../db/pool.js';
import { ErrorNegocio } from '../errores.js';
import { normalizarRut } from '../shared/rut.js';

const COSTO_BCRYPT = 10;
const MAX_INTENTOS = 5;
const MINUTOS_BLOQUEO = 15;
const DURACION_SESION_MS = { staff: 12 * 60 * 60 * 1000, cliente: 30 * 24 * 60 * 60 * 1000 };
// Se compara contra este hash cuando la cuenta no existe, para que el tiempo de respuesta no la delate.
const HASH_FICTICIO = bcrypt.hashSync('cuenta-inexistente', COSTO_BCRYPT);

export const hashSecreto = (secreto) => bcrypt.hash(secreto, COSTO_BCRYPT);

/**
 * Verifica un secreto con bloqueo temporal tras MAX_INTENTOS fallidos seguidos.
 * `tabla` es siempre una constante interna ('usuarios' o 'clientes'), nunca entrada del usuario.
 */
async function verificarConBloqueo(tabla, fila, secreto, hash) {
  if (!fila) {
    await bcrypt.compare(secreto, HASH_FICTICIO);
    return false;
  }
  if (fila.bloqueado_hasta && fila.bloqueado_hasta > new Date()) {
    throw new ErrorNegocio(`Demasiados intentos fallidos. Intenta de nuevo en ${MINUTOS_BLOQUEO} minutos.`, 429);
  }
  if (await bcrypt.compare(secreto, hash)) {
    if (fila.intentos_fallidos > 0) {
      await pool.query(`UPDATE ${tabla} SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = $1`, [fila.id]);
    }
    return true;
  }
  await pool.query(
    `UPDATE ${tabla}
        SET intentos_fallidos = CASE WHEN intentos_fallidos + 1 >= $2 THEN 0 ELSE intentos_fallidos + 1 END,
            bloqueado_hasta   = CASE WHEN intentos_fallidos + 1 >= $2
                                     THEN now() + make_interval(mins => $3) ELSE bloqueado_hasta END
      WHERE id = $1`,
    [fila.id, MAX_INTENTOS, MINUTOS_BLOQUEO],
  );
  return false;
}

export async function autenticarStaff(usuario, password) {
  const { rows } = await pool.query(
    'SELECT id, password_hash, intentos_fallidos, bloqueado_hasta FROM usuarios WHERE usuario = $1 AND activo',
    [String(usuario ?? '').trim().toLowerCase()],
  );
  const ok = await verificarConBloqueo('usuarios', rows[0], String(password ?? ''), rows[0]?.password_hash);
  if (!ok) throw new ErrorNegocio('Usuario o contraseña incorrectos', 401);
  return rows[0].id;
}

export async function autenticarCliente(rut, pin) {
  const { rows } = await pool.query(
    'SELECT id, pin_hash, intentos_fallidos, bloqueado_hasta FROM clientes WHERE rut = $1',
    [normalizarRut(rut)],
  );
  const ok = await verificarConBloqueo('clientes', rows[0], String(pin ?? ''), rows[0]?.pin_hash);
  if (!ok) throw new ErrorNegocio('RUT o PIN incorrectos', 401);
  return rows[0].id;
}

// ---------------------------------------------------------------- Sesiones

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

export async function crearSesion(tipo, sujetoId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expira = new Date(Date.now() + DURACION_SESION_MS[tipo]);
  await pool.query('INSERT INTO sesiones (token_hash, tipo, sujeto_id, expira_en) VALUES ($1, $2, $3, $4)', [
    hashToken(token),
    tipo,
    sujetoId,
    expira,
  ]);
  return { token, expira };
}

/** Retorna el id del usuario o cliente dueño de la sesión, o null si no es válida. */
export async function leerSesion(tipo, token) {
  if (!token) return null;
  const { rows } = await pool.query(
    'SELECT sujeto_id FROM sesiones WHERE token_hash = $1 AND tipo = $2 AND expira_en > now()',
    [hashToken(token), tipo],
  );
  return rows[0]?.sujeto_id ?? null;
}

export async function cerrarSesion(token) {
  if (token) await pool.query('DELETE FROM sesiones WHERE token_hash = $1', [hashToken(token)]);
}

export async function limpiarSesionesVencidas() {
  await pool.query('DELETE FROM sesiones WHERE expira_en <= now()');
}
