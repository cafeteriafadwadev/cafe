// Catálogo de recompensas canjeables con puntos. Lo define la plataforma de Fadwa; el club solo lo
// lee (se sincroniza en services/programa.js). Editar aquí ya no se permite.
import { pool } from '../db/pool.js';
import { ErrorNegocio } from '../errores.js';

const MENSAJE_PLATAFORMA = 'El catálogo de recompensas se administra desde la plataforma de Fadwa';
const gobernadoPorPlataforma = async () => {
  throw new ErrorNegocio(MENSAJE_PLATAFORMA, 409);
};
const COLUMNAS = 'id, nombre, descripcion, puntos, activa';

export const crearRecompensa = gobernadoPorPlataforma;
export const editarRecompensa = gobernadoPorPlataforma;
export const eliminarRecompensa = gobernadoPorPlataforma;
export const restaurarRecompensa = gobernadoPorPlataforma;

/** Todas las recompensas, incluidas las eliminadas (activa = false), que se pueden restaurar. */
export async function listarRecompensas() {
  const { rows } = await pool.query(`SELECT ${COLUMNAS} FROM recompensas ORDER BY activa DESC, puntos, id`);
  return rows;
}
