// Catálogo de recompensas canjeables con puntos (lo administra el rol admin).
import { pool } from '../db/pool.js';
import { ErrorNegocio } from '../errores.js';
import { texto } from './validacion.js';

const PUNTOS_MAXIMO = 100_000;
const COLUMNAS = 'id, nombre, descripcion, puntos, activa';

/** Todas las recompensas, incluidas las eliminadas (activa = false), que se pueden restaurar. */
export async function listarRecompensas() {
  const { rows } = await pool.query(`SELECT ${COLUMNAS} FROM recompensas ORDER BY activa DESC, puntos, id`);
  return rows;
}

export async function crearRecompensa(datos) {
  const { nombre, descripcion, puntos } = datosValidos(datos);
  await exigirNombreLibre(nombre);
  const base = codigoDesde(nombre);
  for (let n = 1; ; n++) {
    const { rows } = await pool.query(
      `INSERT INTO recompensas (codigo, nombre, descripcion, puntos) VALUES ($1, $2, $3, $4)
       ON CONFLICT (codigo) DO NOTHING
       RETURNING ${COLUMNAS}`,
      [n === 1 ? base : `${base}-${n}`, nombre, descripcion, puntos],
    );
    if (rows.length > 0) return rows[0];
  }
}

/** Los canjes ya hechos guardan sus puntos y nombre, así que editar no altera el historial. */
export async function editarRecompensa({ id, ...datos }) {
  const { nombre, descripcion, puntos } = datosValidos(datos);
  await exigirNombreLibre(nombre, id);
  const { rows } = await pool.query(
    `UPDATE recompensas SET nombre = $2, descripcion = $3, puntos = $4 WHERE id = $1 RETURNING ${COLUMNAS}`,
    [id, nombre, descripcion, puntos],
  );
  if (rows.length === 0) throw new ErrorNegocio('Recompensa no encontrada', 404);
  return rows[0];
}

/** La oculta de la caja y el portal. No se borra la fila porque los canjes pasados la referencian. */
export async function eliminarRecompensa(id) {
  const { rowCount } = await pool.query('UPDATE recompensas SET activa = FALSE WHERE id = $1', [id]);
  if (rowCount === 0) throw new ErrorNegocio('Recompensa no encontrada', 404);
}

export async function restaurarRecompensa(id) {
  const {
    rows: [recompensa],
  } = await pool.query('SELECT nombre FROM recompensas WHERE id = $1', [id]);
  if (!recompensa) throw new ErrorNegocio('Recompensa no encontrada', 404);
  await exigirNombreLibre(recompensa.nombre, id);
  const { rows } = await pool.query(`UPDATE recompensas SET activa = TRUE WHERE id = $1 RETURNING ${COLUMNAS}`, [id]);
  return rows[0];
}

function datosValidos(datos) {
  const nombre = texto(datos.nombre, 'el nombre', { requerido: true });
  const descripcion = texto(datos.descripcion, 'la descripción', { max: 150 });
  const { puntos } = datos;
  if (!Number.isSafeInteger(puntos) || puntos <= 0 || puntos > PUNTOS_MAXIMO) {
    throw new ErrorNegocio(`Los puntos deben ser un entero entre 1 y ${PUNTOS_MAXIMO}`);
  }
  return { nombre, descripcion, puntos };
}

/**
 * Evita dos recompensas activas con el mismo nombre, que en caja serían indistinguibles.
 * Se compara en JS porque lower() de PostgreSQL no pasa "É" a "é" si la base usa locale C.
 */
async function exigirNombreLibre(nombre, idPropio = null) {
  const { rows } = await pool.query('SELECT id, nombre FROM recompensas WHERE activa');
  const clave = nombre.toLocaleLowerCase('es');
  if (rows.some((r) => r.id !== idPropio && r.nombre.toLocaleLowerCase('es') === clave)) {
    throw new ErrorNegocio(`Ya hay una recompensa activa llamada "${nombre}"`, 409);
  }
}

/** "Café helado" → "cafe-helado". Solo identifica la fila en la base; no se muestra. */
function codigoDesde(nombre) {
  const codigo = nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '');
  return codigo || 'recompensa';
}
