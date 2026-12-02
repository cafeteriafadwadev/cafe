import { pool } from '../db/pool.js';
import { ErrorNegocio } from '../errores.js';
import { hashSecreto } from './auth.js';
import { passwordValida, texto } from './validacion.js';

const ROLES = ['cajero', 'admin'];

export async function obtenerUsuarioActivo(id) {
  const { rows } = await pool.query('SELECT id, usuario, nombre, rol FROM usuarios WHERE id = $1 AND activo', [id]);
  return rows[0] ?? null;
}

export async function listarUsuarios() {
  const { rows } = await pool.query('SELECT id, usuario, nombre, rol, activo, creado_en FROM usuarios ORDER BY usuario');
  return rows;
}

export async function crearUsuario(datos) {
  const usuario = texto(datos.usuario, 'el usuario', { requerido: true, max: 40 })?.toLowerCase();
  if (!/^[a-z0-9._-]+$/.test(usuario)) {
    throw new ErrorNegocio('El usuario solo puede tener letras minúsculas, números, punto, guion y guion bajo');
  }
  const nombre = texto(datos.nombre, 'el nombre', { requerido: true });
  if (!ROLES.includes(datos.rol)) throw new ErrorNegocio('Rol inválido');
  const passwordHash = await hashSecreto(passwordValida(datos.password));

  const { rows } = await pool.query(
    `INSERT INTO usuarios (usuario, nombre, password_hash, rol) VALUES ($1, $2, $3, $4)
     ON CONFLICT (usuario) DO NOTHING
     RETURNING id, usuario, nombre, rol, activo, creado_en`,
    [usuario, nombre, passwordHash, datos.rol],
  );
  if (rows.length === 0) throw new ErrorNegocio('Ese nombre de usuario ya existe', 409);
  return rows[0];
}

export async function cambiarEstadoUsuario({ id, activo, solicitanteId }) {
  if (typeof activo !== 'boolean') throw new ErrorNegocio('Estado inválido');
  if (id === solicitanteId && !activo) throw new ErrorNegocio('No puedes desactivar tu propia cuenta');
  const { rows } = await pool.query('UPDATE usuarios SET activo = $2 WHERE id = $1 RETURNING id, activo', [id, activo]);
  if (rows.length === 0) throw new ErrorNegocio('Usuario no encontrado', 404);
  if (!activo) await pool.query(`DELETE FROM sesiones WHERE tipo = 'staff' AND sujeto_id = $1`, [id]);
  return rows[0];
}
