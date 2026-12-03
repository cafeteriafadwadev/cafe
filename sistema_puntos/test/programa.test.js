// El club consume las reglas de la plataforma: versiones, ETag, caché, caída, respuestas inválidas y
// reglas de arranque en producción. La plataforma se simula con un servidor HTTP local.
// Requiere DATABASE_URL_TEST (servidor PostgreSQL); usa una base temporal propia y la borra.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import pg from 'pg';
import { adaptarReglas, ReglasInvalidas } from '../src/reglas/plataforma.js';
import { aplicarReglas, CLP_POR_PUNTO, NIVELES, REGLAS_INICIALES } from '../src/shared/reglas.js';
import { calcularPuntosCompra } from '../src/shared/calculos.js';
import { calcularDv } from '../src/shared/rut.js';

const URL_TEST = process.env.DATABASE_URL_TEST;
const TOKEN = 't'.repeat(40);
const dia = (iso) => new Date(`${iso}T15:00:00Z`); // miércoles 2026-12-09 si se usa ese día

/** La definición como la publica la plataforma (snake_case), con cambios opcionales. */
function reglasPlataforma(cambios = {}) {
  const i = REGLAS_INICIALES;
  return {
    nombre_programa: i.nombrePrograma, zona_horaria: i.zonaHoraria, clp_por_punto: i.clpPorPunto,
    ticket_promedio: i.ticketPromedio, monto_maximo_compra: i.montoMaximoCompra,
    niveles: i.niveles.map((n) => ({ clave: n.clave, nombre: n.nombre, emoji: n.emoji, gasto_minimo: n.gastoMinimo, multiplicador: n.multiplicador, beneficios: n.beneficios })),
    meses_revision_nivel: i.mesesRevisionNivel, meses_expiracion_puntos: i.mesesExpiracionPuntos,
    doble_puntos: { dias_semana: i.doblePuntos.diasSemana, factor: i.doblePuntos.factor },
    bonos: { bienvenida: i.bonos.bienvenida, cumpleanos: i.bonos.cumpleanos, regularidad: { puntos: i.bonos.regularidad.puntos, cada_meses: i.bonos.regularidad.cadaMeses } },
    cupones: Object.fromEntries(Object.entries(i.cupones).map(([k, c]) => [k, { nombre: c.nombre, niveles: c.niveles, solo_mes_cumpleanos: c.soloMesCumpleanos }])),
    descuento_promocion: { porcentaje: i.descuentoPromocion.porcentaje, dias_vigencia: i.descuentoPromocion.diasVigencia },
    catalogo: i.catalogo.map((c) => ({ ...c })),
    ...cambios,
  };
}

describe('adaptador de reglas de la plataforma', () => {
  test('convierte la definición de la plataforma a la forma interna', () => {
    const r = adaptarReglas(reglasPlataforma({ clp_por_punto: 50 }));
    assert.equal(r.clpPorPunto, 50);
    assert.equal(r.niveles[1].gastoMinimo, 60_000);
    assert.deepEqual(r.bonos.regularidad, { puntos: 10, cadaMeses: 2 });
    assert.equal(r.cupones.bebida_cumpleanos.soloMesCumpleanos, true);
    assert.equal(r.catalogo[0].codigo, 'te-sobre');
  });

  test('rechaza definiciones incompletas o incoherentes', () => {
    const sin = (campo) => { const x = reglasPlataforma(); delete x[campo]; return x; };
    for (const campo of ['niveles', 'bonos', 'catalogo', 'cupones', 'clp_por_punto']) {
      assert.throws(() => adaptarReglas(sin(campo)), ReglasInvalidas, campo);
    }
    const niveles = reglasPlataforma().niveles;
    assert.throws(() => adaptarReglas(reglasPlataforma({ niveles: niveles.map((n, i) => (i === 0 ? { ...n, gasto_minimo: 5 } : n)) })), /partir en gasto 0/);
    assert.throws(() => adaptarReglas(reglasPlataforma({ niveles: [niveles[0], { ...niveles[0] }] })), /misma clave/);
    const cupones = reglasPlataforma().cupones;
    cupones.bebida_mensual.niveles = ['platino'];
    assert.throws(() => adaptarReglas(reglasPlataforma({ cupones })), /no existe/);
    assert.throws(() => adaptarReglas(null), ReglasInvalidas);
  });
});

describe('consumo de la plataforma', { skip: URL_TEST ? false : 'define DATABASE_URL_TEST para correrlos' }, () => {
  let admin, baseDatos, urlBase, pool, programa, compras, clientes, servidorApp, urlApp, plataforma, urlPlataforma;
  const estadoPlataforma = { status: 200, version: 1, reglas: null, peticiones: [] };

  const huella = (reglas) => crypto.createHash('sha256').update(JSON.stringify(reglas)).digest('hex');
  const publicar = (reglas, version) => Object.assign(estadoPlataforma, { status: 200, version, reglas });
  const cfg = () => ({ url: urlPlataforma, token: TOKEN, timeoutMs: 2000, refrescoMinutos: 5 });

  before(async () => {
    const u = new URL(URL_TEST);
    baseDatos = `club_prog_${crypto.randomBytes(4).toString('hex')}_test`;
    admin = new pg.Client({ connectionString: Object.assign(new URL(URL_TEST), { pathname: '/postgres' }).toString() });
    await admin.connect();
    await admin.query(`CREATE DATABASE "${baseDatos}"`);
    urlBase = `${u.protocol}//${u.username}:${u.password}@${u.host}/${baseDatos}`;
    process.env.DATABASE_URL = urlBase;
    ({ pool } = await import('../src/db/pool.js'));
    await (await import('../src/db/migrar.js')).migrar(pool);
    programa = await import('../src/services/programa.js');
    compras = await import('../src/services/compras.js');
    clientes = await import('../src/services/clientes.js');

    plataforma = http.createServer((req, res) => {
      estadoPlataforma.peticiones.push({ url: req.url, token: req.headers['x-servicio-token'], inm: req.headers['if-none-match'] });
      if (req.url !== '/servicio/fidelizacion/reglas') return res.writeHead(404).end();
      if (req.headers['x-servicio-token'] !== TOKEN) return res.writeHead(403).end();
      if (estadoPlataforma.status !== 200) return res.writeHead(estadoPlataforma.status).end();
      const h = huella(estadoPlataforma.reglas);
      if (req.headers['if-none-match'] === `"${h}"`) return res.writeHead(304, { ETag: `"${h}"` }).end();
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: `"${h}"` });
      res.end(JSON.stringify({ version: estadoPlataforma.version, huella: h, reglas: estadoPlataforma.reglas }));
    });
    await new Promise((r) => plataforma.listen(0, r));
    urlPlataforma = `http://127.0.0.1:${plataforma.address().port}`;

    const { crearApp } = await import('../src/app.js');
    servidorApp = crearApp().listen(0);
    await new Promise((r) => servidorApp.once('listening', r));
    urlApp = `http://127.0.0.1:${servidorApp.address().port}`;
  });

  after(async () => {
    aplicarReglas(REGLAS_INICIALES);
    programa?.reiniciarEstadoDePrueba();
    servidorApp?.close();
    plataforma?.close();
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS "${baseDatos}" WITH (FORCE)`);
    await admin?.end();
  });

  test('sin haber consultado, el club arranca con las reglas iniciales y lo informa', () => {
    assert.equal(programa.estadoPrograma().fuente, 'iniciales');
    assert.equal(CLP_POR_PUNTO, 100);
  });

  test('aplica las reglas de la plataforma: cálculo, catálogo, caché y versión', async () => {
    publicar(reglasPlataforma({ clp_por_punto: 50, catalogo: [{ codigo: 'galleta', nombre: 'Galleta', descripcion: '', puntos: 90, activa: true }] }), 7);
    const r = await programa.refrescarReglas({ cfg: cfg() });
    assert.deepEqual(r, { cambio: true, version: 7 });
    assert.equal(estadoPlataforma.peticiones.at(-1).token, TOKEN);

    assert.equal(CLP_POR_PUNTO, 50); // enlace vivo: quien importa la constante ve el valor nuevo
    assert.equal(calcularPuntosCompra(5000, 'bronce', dia('2026-12-09')).puntos, 100); // 5000/50, miércoles
    const e = programa.estadoPrograma();
    assert.deepEqual([e.fuente, e.version, e.error], ['plataforma', 7, null]);

    const { rows: catalogo } = await pool.query('SELECT codigo, activa FROM recompensas ORDER BY codigo');
    assert.deepEqual(catalogo, [{ codigo: 'galleta', activa: true }]);
    const { rows: [cache] } = await pool.query('SELECT version, huella FROM programa_reglas WHERE id = 1');
    assert.equal(cache.version, 7);

    const cliente = await clientes.registrarCliente({ rut: `20000001-${calcularDv('20000001')}`, nombre: 'Ana', pin: '4826' }, dia('2026-12-01'));
    await compras.registrarCompra({ clienteId: cliente, monto: 5000, ahora: dia('2026-12-09') });
    const { rows: [compra] } = await pool.query('SELECT puntos, regla_version, regla_huella FROM compras WHERE cliente_id = $1', [cliente]);
    assert.deepEqual([compra.puntos, compra.regla_version, compra.regla_huella], [100, 7, e.huella]);
  });

  test('si no cambió, la plataforma responde 304 y no se vuelve a aplicar nada', async () => {
    const r = await programa.refrescarReglas({ cfg: cfg() });
    assert.deepEqual(r, { cambio: false });
    assert.match(estadoPlataforma.peticiones.at(-1).inm, /^"[0-9a-f]{64}"$/);
  });

  test('el navegador recibe las reglas vigentes, con ETag', async () => {
    const r = await fetch(`${urlApp}/shared/reglas.js`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /javascript/);
    const texto = await r.text();
    const modulo = await import(`data:text/javascript;base64,${Buffer.from(texto).toString('base64')}`);
    assert.equal(modulo.CLP_POR_PUNTO, 50);
    assert.equal(modulo.NIVELES.length, NIVELES.length);
    const igual = await fetch(`${urlApp}/shared/reglas.js`, { headers: { 'If-None-Match': r.headers.get('etag') } });
    assert.equal(igual.status, 304);
  });

  test('una versión nueva se aplica y reemplaza el catálogo', async () => {
    publicar(reglasPlataforma({ clp_por_punto: 25, bonos: { bienvenida: 33, cumpleanos: 200, regularidad: { puntos: 10, cada_meses: 2 } } }), 8);
    assert.deepEqual(await programa.refrescarReglas({ cfg: cfg() }), { cambio: true, version: 8 });
    assert.equal(CLP_POR_PUNTO, 25);
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM recompensas WHERE activa`);
    assert.equal(rows[0].n, 5); // el catálogo inicial volvió a la plataforma
    const { rows: [g] } = await pool.query(`SELECT activa FROM recompensas WHERE codigo = 'galleta'`);
    assert.equal(g.activa, false);
  });

  test('si la plataforma cae, el club sigue con la última versión y lo informa', async () => {
    estadoPlataforma.status = 503;
    const r = await programa.refrescarReglas({ cfg: cfg() });
    assert.equal(r.cambio, false);
    assert.match(programa.estadoPrograma().error, /503/);
    assert.equal(CLP_POR_PUNTO, 25);
    assert.equal(programa.estadoPrograma().version, 8);
    estadoPlataforma.status = 200;
  });

  test('una respuesta inválida se rechaza sin tocar la memoria ni la caché', async () => {
    const mala = reglasPlataforma();
    delete mala.niveles;
    publicar(mala, 9);
    const r = await programa.refrescarReglas({ cfg: cfg() });
    assert.equal(r.cambio, false);
    assert.match(r.error, /niveles/);
    assert.equal(CLP_POR_PUNTO, 25);
    const { rows: [cache] } = await pool.query('SELECT version FROM programa_reglas WHERE id = 1');
    assert.equal(cache.version, 8);
  });

  test('token incorrecto: no se aplica nada', async () => {
    publicar(reglasPlataforma({ clp_por_punto: 10 }), 10);
    const r = await programa.refrescarReglas({ cfg: { ...cfg(), token: 'x'.repeat(40) } });
    assert.equal(r.cambio, false);
    assert.match(r.error, /403/);
    assert.equal(CLP_POR_PUNTO, 25);
  });

  test('arranque: con caché y plataforma caída sigue con la última copia', async () => {
    aplicarReglas(REGLAS_INICIALES);
    programa.reiniciarEstadoDePrueba();
    estadoPlataforma.status = 503;
    const e = await programa.iniciarPrograma({ cfg: cfg(), produccion: true, reglasLocales: false });
    assert.deepEqual([e.fuente, e.version], ['cache', 8]);
    assert.equal(CLP_POR_PUNTO, 25);
    estadoPlataforma.status = 200;
  });

  test('arranque en producción: exige plataforma, https y token; sin copia ni plataforma no arranca', async () => {
    const reiniciar = () => { aplicarReglas(REGLAS_INICIALES); programa.reiniciarEstadoDePrueba(); };
    reiniciar();
    await assert.rejects(programa.iniciarPrograma({ cfg: { url: undefined }, produccion: true, reglasLocales: false }), /PLATAFORMA_URL/);
    await assert.rejects(programa.iniciarPrograma({ cfg: { ...cfg(), token: 'corto' }, produccion: true, reglasLocales: false }), /32 caracteres/);
    await assert.rejects(programa.iniciarPrograma({ cfg: { ...cfg(), url: 'http://plataforma.example', token: TOKEN }, produccion: true, reglasLocales: false }), /https/);
    // emergencia explícita: sin plataforma, con las reglas iniciales (sigue habiendo copia guardada)
    reiniciar();
    const e = await programa.iniciarPrograma({ cfg: { url: undefined }, produccion: true, reglasLocales: true });
    assert.equal(e.fuente, 'cache');
    // sin copia guardada y sin plataforma, producción no arranca
    await pool.query('DELETE FROM programa_reglas');
    reiniciar();
    estadoPlataforma.status = 503;
    await assert.rejects(programa.iniciarPrograma({ cfg: cfg(), produccion: true, reglasLocales: false }), /no respondió y no hay copia/);
    // en desarrollo sí arranca con las iniciales
    reiniciar();
    assert.equal((await programa.iniciarPrograma({ cfg: cfg(), produccion: false, reglasLocales: false })).fuente, 'iniciales');
    estadoPlataforma.status = 200;
  });
});
