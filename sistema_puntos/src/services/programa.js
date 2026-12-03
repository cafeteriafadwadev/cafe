// Programa de fidelización: las reglas las define la plataforma; el club las consume.
//
// Arranque: se carga la última copia guardada (caché en la base) y se consulta a la plataforma.
// Con caché el club sigue atendiendo aunque la plataforma esté caída (con las últimas reglas
// conocidas); sin caché ni plataforma, en producción no arranca: no puede adivinar las reglas.
// Cada compra queda marcada con la versión de reglas con que se calculó.
import { config } from '../config.js';
import { conTransaccion, pool } from '../db/pool.js';
import { adaptarReglas } from '../reglas/plataforma.js';
import { aplicarReglas } from '../shared/reglas.js';

const estado = {
  fuente: 'iniciales', // iniciales | cache | plataforma
  version: 0,
  huella: 'iniciales',
  obtenidoEn: null,
  ultimoIntento: null,
  error: null,
};

export const estadoPrograma = () => ({ ...estado });
export const versionActual = () => ({ version: estado.version, huella: estado.huella });

async function leerCache(db) {
  const { rows } = await db.query('SELECT version, huella, reglas, obtenido_en FROM programa_reglas WHERE id = 1');
  return rows[0] ?? null;
}

async function guardarCache(tx, { version, huella, reglas }, ahora) {
  await tx.query(
    `INSERT INTO programa_reglas (id, version, huella, reglas, obtenido_en) VALUES (1, $1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE SET version = $1, huella = $2, reglas = $3, obtenido_en = $4`,
    [version, huella, JSON.stringify(reglas), ahora],
  );
}

/**
 * Deja la tabla de recompensas igual al catálogo de la plataforma: crea o actualiza por código
 * y desactiva las que ya no están. Los canjes pasados conservan sus puntos y nombre.
 */
export async function sincronizarCatalogo(tx, catalogo) {
  for (const c of catalogo) {
    await tx.query(
      `INSERT INTO recompensas (codigo, nombre, descripcion, puntos, activa) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (codigo) DO UPDATE
          SET nombre = EXCLUDED.nombre, descripcion = EXCLUDED.descripcion,
              puntos = EXCLUDED.puntos, activa = EXCLUDED.activa`,
      [c.codigo, c.nombre, c.descripcion || null, c.puntos, c.activa],
    );
  }
  await tx.query('UPDATE recompensas SET activa = FALSE WHERE codigo <> ALL($1::text[])', [catalogo.map((c) => c.codigo)]);
}

/** Consulta a la plataforma y, si hay una versión nueva, la aplica. Nunca lanza: guarda el error en el estado. */
export async function refrescarReglas({ fetchFn = fetch, ahora = new Date(), cfg = config.plataforma } = {}) {
  estado.ultimoIntento = ahora;
  try {
    const headers = { 'X-Servicio-Token': cfg.token, Accept: 'application/json' };
    if (estado.fuente !== 'iniciales') headers['If-None-Match'] = `"${estado.huella}"`;
    const respuesta = await fetchFn(`${cfg.url.replace(/\/$/, '')}/servicio/fidelizacion/reglas`, {
      headers,
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });
    if (respuesta.status === 304) {
      estado.obtenidoEn = ahora;
      estado.error = null;
      return { cambio: false };
    }
    if (respuesta.status === 404) throw new Error('la plataforma aún no tiene reglas publicadas');
    if (!respuesta.ok) throw new Error(`la plataforma respondió ${respuesta.status}`);
    const cuerpo = await respuesta.json();
    if (!Number.isSafeInteger(cuerpo.version) || typeof cuerpo.huella !== 'string') {
      throw new Error('respuesta de la plataforma sin versión o huella');
    }
    const reglas = adaptarReglas(cuerpo.reglas);
    // Primero la base (caché y catálogo, en una transacción); la memoria cambia solo si eso salió bien.
    await conTransaccion(async (tx) => {
      await guardarCache(tx, cuerpo, ahora);
      await sincronizarCatalogo(tx, reglas.catalogo);
    });
    aplicarReglas(reglas);
    Object.assign(estado, { fuente: 'plataforma', version: cuerpo.version, huella: cuerpo.huella, obtenidoEn: ahora, error: null });
    return { cambio: true, version: cuerpo.version };
  } catch (error) {
    estado.error = error.message;
    console.error(`Reglas: no se pudieron actualizar desde la plataforma (${error.message})`);
    return { cambio: false, error: error.message };
  }
}

/** Se llama una vez antes de atender: carga la caché y consulta a la plataforma. */
export async function iniciarPrograma({ fetchFn = fetch, cfg = config.plataforma, produccion = config.produccion, reglasLocales = config.reglasLocales } = {}) {
  const cache = await leerCache(pool);
  if (cache) {
    try {
      aplicarReglas(adaptarReglas(cache.reglas));
      Object.assign(estado, { fuente: 'cache', version: cache.version, huella: cache.huella, obtenidoEn: cache.obtenido_en });
    } catch (error) {
      console.error(`Reglas: la copia guardada es inválida (${error.message}); se ignora`);
    }
  }
  if (!cfg.url) {
    if (produccion && !reglasLocales) {
      throw new Error('En producción las reglas vienen de la plataforma: define PLATAFORMA_URL y FIDELIZACION_TOKEN_SERVICIO (REGLAS_LOCALES=1 usa las iniciales)');
    }
    return estadoPrograma();
  }
  if (!cfg.token || cfg.token.length < 32) throw new Error('FIDELIZACION_TOKEN_SERVICIO debe tener al menos 32 caracteres');
  if (produccion && !/^https:\/\//.test(cfg.url) && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(cfg.url)) {
    throw new Error('PLATAFORMA_URL debe ser https en producción (el token viaja en una cabecera)');
  }
  await refrescarReglas({ fetchFn, cfg });
  if (estado.fuente === 'iniciales' && produccion && !reglasLocales) {
    throw new Error(`No hay reglas: la plataforma no respondió y no hay copia guardada (${estado.error})`);
  }
  return estadoPrograma();
}

/** Consulta periódica; si la plataforma no responde, el club sigue con la última versión conocida. */
export function programarRefresco({ cfg = config.plataforma } = {}) {
  if (!cfg.url) return null;
  return setInterval(() => refrescarReglas({ cfg }), cfg.refrescoMinutos * 60 * 1000).unref();
}

/** Solo para pruebas: vuelve al estado inicial. */
export function reiniciarEstadoDePrueba() {
  Object.assign(estado, { fuente: 'iniciales', version: 0, huella: 'iniciales', obtenidoEn: null, ultimoIntento: null, error: null });
}
