// Carga el catálogo inicial de recompensas y crea el primer administrador si no hay ninguno.
// Uso: ADMIN_USUARIO=admin ADMIN_PASSWORD=... npm run db:semilla
import crypto from 'node:crypto';
import { CATALOGO } from '../shared/reglas.js';

/**
 * Inserta CATALOGO solo si no hay recompensas: después el catálogo se administra desde la caja
 * y volver a sembrarlo pisaría esos cambios. Devuelve cuántas recompensas cargó.
 */
export async function cargarCatalogo(db) {
  const { rows } = await db.query('SELECT count(*) AS n FROM recompensas');
  if (rows[0].n > 0) return 0;
  for (const { codigo, nombre, puntos } of CATALOGO) {
    await db.query('INSERT INTO recompensas (codigo, nombre, puntos) VALUES ($1, $2, $3)', [codigo, nombre, puntos]);
  }
  return CATALOGO.length;
}

if (process.argv[1] === import.meta.filename) {
  const { pool } = await import('./pool.js');
  const { crearUsuario } = await import('../services/usuarios.js');
  try {
    const cargadas = await cargarCatalogo(pool);
    console.log(
      cargadas > 0
        ? `Catálogo: ${cargadas} recompensas cargadas.`
        : 'Catálogo: ya existe; se administra desde Caja → Administración.',
    );

    const { rows } = await pool.query(`SELECT count(*) AS n FROM usuarios WHERE rol = 'admin'`);
    if (rows[0].n === 0) {
      const usuario = process.env.ADMIN_USUARIO ?? 'admin';
      const password = process.env.ADMIN_PASSWORD ?? crypto.randomBytes(9).toString('base64url');
      await crearUsuario({ usuario, nombre: 'Administrador', password, rol: 'admin' });
      console.log(`Administrador creado → usuario: ${usuario}`);
      if (!process.env.ADMIN_PASSWORD) console.log(`Contraseña generada (guárdala, no se vuelve a mostrar): ${password}`);
    } else {
      console.log('Ya existe un administrador; no se creó otro.');
    }
  } finally {
    await pool.end();
  }
}
