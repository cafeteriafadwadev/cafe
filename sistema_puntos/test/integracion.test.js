// Tests contra PostgreSQL real. Requieren DATABASE_URL_TEST apuntando a una base que termine en
// "_test": se borran y recrean todas las tablas en cada corrida.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularDv } from '../src/shared/rut.js';
import { MONTO_MAXIMO_COMPRA, REGLAS_INICIALES } from '../src/shared/reglas.js';

const URL_TEST = process.env.DATABASE_URL_TEST;
const TABLAS = ['programa_reglas', 'codigos_descuento', 'sesiones', 'historial_niveles', 'cupones', 'movimientos_puntos', 'canjes', 'compras', 'recompensas', 'clientes', 'usuarios'];

/** Mediodía en Chile del día indicado, para que no haya dudas de fecha por zona horaria. */
const dia = (iso) => new Date(`${iso}T15:00:00Z`);

let siguienteRut = 20_000_000;
function nuevoRut() {
  const cuerpo = String(siguienteRut++);
  return `${cuerpo}-${calcularDv(cuerpo)}`;
}

describe('integración con PostgreSQL', { skip: URL_TEST ? false : 'define DATABASE_URL_TEST para correrlos' }, () => {
  let pool, conTransaccion, cargarCatalogo, programa, clientes, compras, canjes, recompensas, usuarios, mantenimiento, servidor, base;
  let promociones, descuentos, estadisticas;

  before(async () => {
    if (!new URL(URL_TEST).pathname.endsWith('_test')) {
      throw new Error('DATABASE_URL_TEST debe apuntar a una base cuyo nombre termine en _test');
    }
    process.env.DATABASE_URL = URL_TEST;
    ({ pool, conTransaccion } = await import('../src/db/pool.js'));
    const { migrar } = await import('../src/db/migrar.js');
    ({ cargarCatalogo } = await import('../src/db/semilla.js'));
    clientes = await import('../src/services/clientes.js');
    compras = await import('../src/services/compras.js');
    canjes = await import('../src/services/canjes.js');
    recompensas = await import('../src/services/recompensas.js');
    usuarios = await import('../src/services/usuarios.js');
    mantenimiento = await import('../src/services/mantenimiento.js');
    promociones = await import('../src/services/promociones.js');
    descuentos = await import('../src/services/descuentos.js');
    estadisticas = await import('../src/services/estadisticas.js');
    programa = await import('../src/services/programa.js');

    await pool.query(`DROP TABLE IF EXISTS ${TABLAS.join(', ')} CASCADE`);
    await migrar(pool);
    await cargarCatalogo(pool);

    const { crearApp } = await import('../src/app.js');
    servidor = crearApp().listen(0);
    await new Promise((r) => servidor.once('listening', r));
    base = `http://localhost:${servidor.address().port}/api`;
  });

  after(async () => {
    servidor?.close();
    await pool?.end();
  });

  // ------------------------------------------------------------ helpers

  const crearCliente = (datos = {}, fecha = dia('2025-01-15')) =>
    clientes.registrarCliente({ rut: nuevoRut(), nombre: 'Cliente Test', pin: '4826', ...datos }, fecha);
  const comprar = (clienteId, monto, fecha) => compras.registrarCompra({ clienteId, monto, ahora: dia(fecha) });
  const sincronizar = (clienteId, fecha) =>
    conTransaccion((tx) => clientes.sincronizarCliente(tx, clienteId, dia(fecha)));
  const fila = async (clienteId) => (await pool.query('SELECT * FROM clientes WHERE id = $1', [clienteId])).rows[0];
  const movimientos = async (clienteId, tipo) =>
    (await pool.query('SELECT * FROM movimientos_puntos WHERE cliente_id = $1 AND tipo = $2 ORDER BY id', [clienteId, tipo])).rows;
  const cupones = async (clienteId) =>
    (await pool.query('SELECT tipo, periodo FROM cupones WHERE cliente_id = $1 ORDER BY periodo, tipo', [clienteId])).rows;

  // ------------------------------------------------------------ registro y compras

  test('registro: bono de bienvenida y RUT único', async () => {
    const rut = nuevoRut();
    const id = await crearCliente({ rut });
    const c = await fila(id);
    assert.equal(c.saldo_puntos, 10);
    assert.equal(c.nivel, 'bronce');
    await assert.rejects(crearCliente({ rut }), { status: 409 });
    await assert.rejects(crearCliente({ pin: '1111' }), /fácil de adivinar/);
  });

  test('compra: puntos según día y nivel, doble los lunes', async () => {
    const id = await crearCliente();
    const miercoles = await comprar(id, 5000, '2025-01-15');
    assert.equal(miercoles.resultado.puntos, 50);
    const lunes = await comprar(id, 5000, '2025-02-10');
    assert.equal(lunes.resultado.puntos, 100);
    assert.equal(lunes.resultado.factorDia, 2);
    await assert.rejects(comprar(id, 0, '2025-02-10'), /monto/);
    await assert.rejects(comprar(id, 12.5, '2025-02-10'), /monto/);
  });

  test('bono de regularidad cada 2 meses seguidos, sin duplicar', async () => {
    const id = await crearCliente();
    await comprar(id, 1000, '2025-01-15');
    const feb = await comprar(id, 1000, '2025-02-12');
    assert.equal(feb.resultado.bonos[0]?.tipo, 'regularidad');
    const feb2 = await comprar(id, 1000, '2025-02-19');
    assert.deepEqual(feb2.resultado.bonos, []);
    await comprar(id, 1000, '2025-03-12');
    await comprar(id, 1000, '2025-04-16');
    const bonos = await movimientos(id, 'regularidad');
    assert.deepEqual(bonos.map((m) => m.referencia), ['2025-02', '2025-04']);
  });

  test('subida de nivel inmediata y cupones del nuevo nivel', async () => {
    const id = await crearCliente();
    const primera = await comprar(id, 60_000, '2025-01-15');
    assert.equal(primera.resultado.puntos, 600); // se calcula con el nivel que tenía al comprar
    assert.equal(primera.resultado.nivelNuevo, 'plata');
    assert.deepEqual(await cupones(id), [{ tipo: 'upgrade_mensual', periodo: '2025-01' }]);

    const segunda = await comprar(id, 10_000, '2025-01-22');
    assert.equal(segunda.resultado.puntos, 115); // 100 × 1,15
    const tercera = await comprar(id, 50_000, '2025-01-29');
    assert.equal(tercera.resultado.nivelNuevo, 'oro');
    assert.deepEqual((await cupones(id)).map((c) => c.tipo), ['bebida_mensual', 'upgrade_mensual']);
  });

  test('revisión anual: degradación suave de un nivel por año', async () => {
    const id = await crearCliente();
    await comprar(id, 120_000, '2025-01-15');
    assert.equal((await fila(id)).nivel, 'oro');

    await sincronizar(id, '2026-01-10'); // aún no cumple 12 meses en el nivel
    assert.equal((await fila(id)).nivel, 'oro');
    await sincronizar(id, '2026-01-20');
    assert.equal((await fila(id)).nivel, 'plata'); // sin gasto, pero baja solo uno
    await sincronizar(id, '2026-06-20');
    assert.equal((await fila(id)).nivel, 'plata');
    await sincronizar(id, '2027-01-25');
    assert.equal((await fila(id)).nivel, 'bronce');

    const { rows } = await pool.query('SELECT nivel_nuevo, motivo FROM historial_niveles WHERE cliente_id = $1 ORDER BY id', [id]);
    assert.deepEqual(rows, [
      { nivel_nuevo: 'oro', motivo: 'subida' },
      { nivel_nuevo: 'plata', motivo: 'revision_anual' },
      { nivel_nuevo: 'bronce', motivo: 'revision_anual' },
    ]);
  });

  test('revisión anual: conserva el nivel si mantuvo el gasto', async () => {
    const id = await crearCliente();
    // Parte en Plata desde el 15-01-2025 y gasta justo el umbral dentro de los 12 meses siguientes.
    await pool.query(`UPDATE clientes SET nivel = 'plata', nivel_desde = $2 WHERE id = $1`, [id, dia('2025-01-15')]);
    for (const fecha of ['2025-04-16', '2025-07-16', '2025-10-15', '2026-01-14']) await comprar(id, 15_000, fecha);
    assert.equal((await fila(id)).nivel, 'plata');
    await sincronizar(id, '2026-01-20');
    const c = await fila(id);
    assert.equal(c.nivel, 'plata');
    assert.equal(claveDia(c.nivel_desde), '2026-01-20'); // se renueva el ciclo
  });

  test('vencimiento del saldo tras 12 meses sin actividad', async () => {
    const id = await crearCliente();
    await comprar(id, 5000, '2025-03-12');
    await sincronizar(id, '2026-03-11');
    assert.equal((await fila(id)).saldo_puntos, 60);
    await sincronizar(id, '2026-03-13');
    assert.equal((await fila(id)).saldo_puntos, 0);
    const [vencimiento] = await movimientos(id, 'expiracion');
    assert.equal(vencimiento.puntos, -60);
  });

  // ------------------------------------------------------------ bonos

  test('cumpleaños: 200 pts una vez al año y bebida desde Plata', async () => {
    const id = await crearCliente({ fechaNacimiento: '1990-03-10' });
    await comprar(id, 1000, '2025-01-15');
    await sincronizar(id, '2025-03-01');
    await sincronizar(id, '2025-03-20');
    assert.deepEqual((await movimientos(id, 'cumpleanos')).map((m) => m.referencia), ['2025']);
    assert.equal((await cupones(id)).length, 0); // Bronce no recibe bebida

    await comprar(id, 60_000, '2025-03-26');
    assert.deepEqual((await cupones(id)).map((c) => c.tipo), ['bebida_cumpleanos', 'upgrade_mensual']);
  });

  test('cumpleaños: clientes inactivos no reciben el bono', async () => {
    const id = await crearCliente({ fechaNacimiento: '1990-03-10' }, dia('2025-01-15'));
    await sincronizar(id, '2026-03-05');
    assert.deepEqual(await movimientos(id, 'cumpleanos'), []);
  });

  // ------------------------------------------------------------ canjes, cupones y ajustes

  test('canje: descuenta puntos y valida saldo', async () => {
    const id = await crearCliente();
    const ahora = dia('2025-01-20');
    const { rows } = await pool.query('SELECT id, puntos FROM recompensas ORDER BY puntos');
    const [te] = rows;
    const combo = rows.at(-1);
    await assert.rejects(canjes.canjearRecompensa({ clienteId: id, recompensaId: combo.id, ahora }), /Saldo insuficiente/);
    await canjes.ajustarPuntos({ clienteId: id, puntos: 140, motivo: 'saldo de prueba', ahora }); // 10 de bienvenida + 140 = 150
    const { estado } = await canjes.canjearRecompensa({ clienteId: id, recompensaId: te.id, ahora });
    assert.equal(estado.saldo, 0);
  });

  test('cupón: se usa una sola vez y vence con el mes', async () => {
    const id = await crearCliente();
    await comprar(id, 60_000, '2025-01-15');
    const { rows: [cupon] } = await pool.query('SELECT id FROM cupones WHERE cliente_id = $1', [id]);
    await assert.rejects(canjes.usarCupon({ clienteId: id, cuponId: cupon.id, ahora: dia('2025-02-03') }), /venció/);
    await canjes.usarCupon({ clienteId: id, cuponId: cupon.id, ahora: dia('2025-01-20') });
    await assert.rejects(canjes.usarCupon({ clienteId: id, cuponId: cupon.id, ahora: dia('2025-01-21') }), /ya fue usado/);
  });

  test('ajuste manual: no permite saldo negativo', async () => {
    const id = await crearCliente();
    const ahora = dia('2025-01-20');
    await assert.rejects(canjes.ajustarPuntos({ clienteId: id, puntos: -11, motivo: 'error', ahora }), /negativo/);
    await assert.rejects(canjes.ajustarPuntos({ clienteId: id, puntos: 5, motivo: '', ahora }), /motivo/);
    const { estado } = await canjes.ajustarPuntos({ clienteId: id, puntos: -10, motivo: 'compra anulada', ahora });
    assert.equal(estado.saldo, 0);
  });

  // ------------------------------------------------------------ promoción de reactivación

  /** Reemplaza el envío SMTP: guarda los correos para revisarlos. */
  const buzon = () => {
    const enviados = [];
    return { enviados, enviarCorreoFn: async (correo) => void enviados.push(correo) };
  };
  const enviarPromo = (clienteId, fecha, correo = buzon()) =>
    promociones.enviarPromocion({ clienteId, ahora: dia(fecha), enviarCorreoFn: correo.enviarCorreoFn });

  test('promoción: correo con recompensas canjeables y el mismo código al reenviar', async () => {
    const id = await crearCliente({ nombre: 'Ana Pérez', email: 'ana@example.com' });
    await comprar(id, 14_000, '2025-01-15'); // 10 de bienvenida + 140 = 150 pts
    const correo = buzon();
    const envio = await enviarPromo(id, '2025-03-05', correo);

    assert.match(envio.codigo, /^[A-HJ-NP-Z2-9]{8}$/);
    assert.equal(envio.expiraEn.getTime(), dia('2025-03-20').getTime()); // 15 días
    assert.equal(envio.recompensasIncluidas, 1);
    const [enviado] = correo.enviados;
    assert.equal(enviado.para, 'ana@example.com');
    assert.match(enviado.texto, /Hola, Ana/);
    assert.match(enviado.texto, /Té en sobre gratis \(150 pts\)/);
    assert.doesNotMatch(enviado.texto, /Upgrade de tamaño/); // cuesta 250, no le alcanza
    assert.match(enviado.html, new RegExp(envio.codigo));

    const reenvio = await enviarPromo(id, '2025-03-10', correo);
    assert.equal(reenvio.codigo, envio.codigo);
    assert.equal(reenvio.expiraEn.getTime(), envio.expiraEn.getTime());
    const { rows } = await pool.query('SELECT count(*) AS n FROM codigos_descuento WHERE cliente_id = $1', [id]);
    assert.equal(rows[0].n, 1);
  });

  test('promoción: si el correo falla, no deja un descuento nuevo activo', async () => {
    const id = await crearCliente({ email: 'falla@example.com' });
    const falla = { enviarCorreoFn: async () => { throw new Error('SMTP caído'); } };
    await assert.rejects(enviarPromo(id, '2025-01-20', falla), /SMTP caído/);
    assert.equal((await clientes.estadoSincronizado(id, dia('2025-01-20'))).descuento, null);

    // Un reenvío que falla conserva el descuento que ya se había enviado.
    const { codigo } = await enviarPromo(id, '2025-01-21');
    await assert.rejects(enviarPromo(id, '2025-01-22', falla), /SMTP caído/);
    assert.equal((await clientes.estadoSincronizado(id, dia('2025-01-22'))).descuento.codigo, codigo);
  });

  test('promoción: exige email y omite recompensas si no le alcanza para ninguna', async () => {
    const sinEmail = await crearCliente();
    await assert.rejects(enviarPromo(sinEmail, '2025-01-20'), /no tiene correo/);

    const id = await crearCliente({ email: 'poco@example.com', nombre: 'Luis <b>Soto</b>' });
    await canjes.ajustarPuntos({ clienteId: id, puntos: -5, motivo: 'prueba', ahora: dia('2025-01-20') }); // 5 pts
    const correo = buzon();
    const envio = await enviarPromo(id, '2025-01-21', correo);
    assert.equal(envio.recompensasIncluidas, 0);
    assert.doesNotMatch(correo.enviados[0].texto, /ya puedes canjear/);
    assert.doesNotMatch(correo.enviados[0].html, /ya puedes canjear/);
    assert.doesNotMatch(correo.enviados[0].html, /<b>/); // el nombre se escapa en el HTML
  });

  test('compra con descuento: puntos y gasto sobre lo pagado, una sola vez', async () => {
    const id = await crearCliente({ email: 'vuelve@example.com' });
    await enviarPromo(id, '2025-01-20');
    const { descuento } = await clientes.estadoSincronizado(id, dia('2025-01-20'));
    assert.equal(descuento.porcentaje, 10);

    // Sin descuentoId la compra no lo usa: sigue disponible.
    await comprar(id, 3000, '2025-01-22');
    assert.equal((await clientes.estadoSincronizado(id, dia('2025-01-22'))).descuento.id, descuento.id);

    const { resultado, estado } = await compras.registrarCompra({
      clienteId: id,
      monto: 20_000,
      descuentoId: descuento.id,
      ahora: dia('2025-01-22'),
    });
    assert.equal(resultado.monto, 18_000);
    assert.equal(resultado.montoOriginal, 20_000);
    assert.deepEqual(resultado.descuentoAplicado, { porcentaje: 10, descuento: 2000 });
    assert.equal(resultado.puntos, 180);
    assert.equal(estado.gasto12m, 3000 + 18_000);
    assert.equal(estado.descuento, null);
    assert.equal((await movimientos(id, 'compra')).at(-1).descripcion, 'Compra de $18.000 (10% dcto.)');

    const { rows: [usado] } = await pool.query('SELECT compra_id, usado_en FROM codigos_descuento WHERE id = $1', [descuento.id]);
    assert.equal(usado.compra_id, resultado.compraId);
    assert.ok(usado.usado_en);
    await assert.rejects(
      compras.registrarCompra({ clienteId: id, monto: 5000, descuentoId: descuento.id, ahora: dia('2025-01-23') }),
      { status: 409 },
    );
  });

  test('compra con descuento: rechaza uno ajeno o vencido y valida el tope sobre el total', async () => {
    const id = await crearCliente({ email: 'propio@example.com' });
    const otro = await crearCliente();
    await enviarPromo(id, '2025-01-20'); // vence el 04-02
    const { descuento } = await clientes.estadoSincronizado(id, dia('2025-01-20'));

    await assert.rejects(
      compras.registrarCompra({ clienteId: otro, monto: 5000, descuentoId: descuento.id, ahora: dia('2025-01-21') }),
      { status: 409 },
    );
    await assert.rejects(
      compras.registrarCompra({ clienteId: id, monto: MONTO_MAXIMO_COMPRA + 1, descuentoId: descuento.id, ahora: dia('2025-01-21') }),
      /monto/,
    );
    assert.ok((await clientes.estadoSincronizado(id, dia('2025-02-03'))).descuento);
    assert.equal((await clientes.estadoSincronizado(id, dia('2025-02-05'))).descuento, null);
    await assert.rejects(
      compras.registrarCompra({ clienteId: id, monto: 5000, descuentoId: descuento.id, ahora: dia('2025-02-05') }),
      { status: 409 },
    );
  });

  // ------------------------------------------------------------ administración de recompensas
  // Van después de "canje: …", que depende del orden del catálogo sembrado.

  /** Lo que haría el refresco desde la plataforma: deja la tabla igual al catálogo recibido. */
  const sincronizarCatalogo = (catalogo) => conTransaccion((tx) => programa.sincronizarCatalogo(tx, catalogo));
  const rec = (codigo, nombre, puntos, extra = {}) => ({ codigo, nombre, descripcion: '', puntos, activa: true, ...extra });
  const catalogoInicial = () => REGLAS_INICIALES.catalogo.map((c) => ({ ...c }));

  test('recompensas: el catálogo lo define la plataforma, no se edita en el club', async () => {
    for (const accion of [recompensas.crearRecompensa, recompensas.editarRecompensa, recompensas.eliminarRecompensa, recompensas.restaurarRecompensa]) {
      await assert.rejects(accion({ nombre: 'X', puntos: 1 }), { status: 409, message: /plataforma de Fadwa/ });
    }
  });

  test('recompensas: se sincronizan desde la plataforma (alta, cambio de precio, baja y restauración)', async () => {
    const ahora = dia('2025-01-20');
    const id = await crearCliente();
    await canjes.ajustarPuntos({ clienteId: id, puntos: 100, motivo: 'saldo de prueba', ahora });
    const idDe = async (codigo) => (await pool.query('SELECT id FROM recompensas WHERE codigo = $1', [codigo])).rows[0]?.id;
    const visible = async (codigo) => {
      const recompensaId = await idDe(codigo);
      return (await clientes.estadoSincronizado(id, ahora)).catalogo.find((r) => r.id === recompensaId);
    };

    await sincronizarCatalogo([...catalogoInicial(), rec('cafe-helado', 'Café helado', 40, { descripcion: 'Solo en verano' })]);
    const helado = await visible('cafe-helado');
    assert.deepEqual(helado, { id: helado.id, nombre: 'Café helado', descripcion: 'Solo en verano', puntos: 40, faltan: 0 });

    // La plataforma cambia el precio: una caja que mostraba 40 pts no cobra uno distinto sin confirmar.
    await sincronizarCatalogo([...catalogoInicial(), rec('cafe-helado', 'Café helado', 45)]);
    assert.deepEqual(await visible('cafe-helado'), { id: helado.id, nombre: 'Café helado', descripcion: null, puntos: 45, faltan: 0 });
    await assert.rejects(
      canjes.canjearRecompensa({ clienteId: id, recompensaId: helado.id, puntosEsperados: 40, ahora }),
      { status: 409, message: /cambió a 45 pts/ },
    );

    // Sale del catálogo: deja de aparecer y no se puede canjear.
    await sincronizarCatalogo(catalogoInicial());
    assert.equal(await visible('cafe-helado'), undefined);
    await assert.rejects(canjes.canjearRecompensa({ clienteId: id, recompensaId: helado.id, ahora }), { status: 404 });

    // Vuelve: se reactiva la misma fila.
    await sincronizarCatalogo([...catalogoInicial(), rec('cafe-helado', 'Café helado', 45)]);
    assert.equal((await visible('cafe-helado')).puntos, 45);
    assert.equal(await idDe('cafe-helado'), helado.id);
    await sincronizarCatalogo(catalogoInicial());
  });

  test('recompensas: un cambio en la plataforma no altera canjes pasados', async () => {
    const id = await crearCliente();
    await sincronizarCatalogo([...catalogoInicial(), rec('muffin', 'Muffin', 8)]);
    const { rows: [muffin] } = await pool.query(`SELECT id FROM recompensas WHERE codigo = 'muffin'`);
    const { resultado } = await canjes.canjearRecompensa({
      clienteId: id,
      recompensaId: muffin.id,
      puntosEsperados: 8,
      ahora: dia('2025-01-20'),
    });
    await sincronizarCatalogo([...catalogoInicial(), rec('muffin', 'Muffin de arándanos', 20)]);
    await sincronizarCatalogo(catalogoInicial());

    const { rows: [canje] } = await pool.query('SELECT puntos FROM canjes WHERE id = $1', [resultado.canjeId]);
    assert.equal(canje.puntos, 8);
    const [movimiento] = await movimientos(id, 'canje');
    assert.equal(movimiento.puntos, -8);
    assert.equal(movimiento.descripcion, 'Canje: Muffin');
  });

  test('semilla: solo carga si no hay recompensas y no pisa lo sincronizado', async () => {
    const porCodigo = async (codigo) => (await pool.query('SELECT * FROM recompensas WHERE codigo = $1', [codigo])).rows[0];
    const cambiado = catalogoInicial()
      .filter((c) => c.codigo !== 'combo-pasteleria')
      .map((c) => (c.codigo === 'te-sobre' ? { ...c, nombre: 'Té en hebras', puntos: 18 } : c));
    await sincronizarCatalogo(cambiado);

    assert.equal(await cargarCatalogo(pool), 0);
    assert.equal((await porCodigo('te-sobre')).nombre, 'Té en hebras');
    assert.equal((await porCodigo('te-sobre')).puntos, 18);
    assert.equal((await porCodigo('combo-pasteleria')).activa, false);
  });

  // ------------------------------------------------------------ HTTP y seguridad

  const post = (ruta, cuerpo, cookie) =>
    fetch(`${base}${ruta}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
      body: JSON.stringify(cuerpo),
    });

  test('HTTP: /health responde cuando la base está disponible', async () => {
    const respuesta = await fetch(base.replace(/\/api$/, '/health'));
    assert.equal(respuesta.status, 200);
    assert.deepEqual(await respuesta.json(), { ok: true });
  });

  test('HTTP: el PIN se bloquea tras 5 intentos fallidos', async () => {
    const rut = nuevoRut();
    await crearCliente({ rut });
    for (let i = 0; i < 5; i++) assert.equal((await post('/cliente/login', { rut, pin: '9999' })).status, 401);
    const bloqueado = await post('/cliente/login', { rut, pin: '4826' });
    assert.equal(bloqueado.status, 429);
  });

  test('HTTP: sesiones, roles y JSON obligatorio', async () => {
    assert.equal((await fetch(`${base}/staff/clientes?rut=1-9`)).status, 401);

    await usuarios.crearUsuario({ usuario: 'cajero.test', nombre: 'Cajero', password: 'clave-segura-1', rol: 'cajero' });
    const login = await post('/staff/login', { usuario: 'cajero.test', password: 'clave-segura-1' });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    assert.match(login.headers.get('set-cookie'), /HttpOnly/i);

    const rut = nuevoRut();
    const registro = await post('/staff/clientes', { rut, nombre: 'Por HTTP', pin: '4826' }, cookie);
    assert.equal(registro.status, 201);
    const { cliente } = await registro.json();

    const compra = await post(`/staff/clientes/${cliente.id}/compras`, { monto: 5000 }, cookie);
    assert.equal(compra.status, 201);

    assert.equal((await fetch(`${base}/staff/admin/estadisticas`, { headers: { Cookie: cookie } })).status, 403);
    assert.equal((await post(`/staff/clientes/${cliente.id}/ajustes`, { puntos: 10, motivo: 'x' }, cookie)).status, 403);
    assert.equal((await fetch(`${base}/staff/admin/recompensas`, { headers: { Cookie: cookie } })).status, 403);
    assert.equal((await post('/staff/admin/recompensas', { nombre: 'Por cajero', puntos: 10 }, cookie)).status, 403);

    const formulario = await fetch(`${base}/staff/clientes/${cliente.id}/compras`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
      body: 'monto=5000',
    });
    assert.equal(formulario.status, 415);

    await post('/staff/logout', {}, cookie);
    assert.equal((await fetch(`${base}/staff/yo`, { headers: { Cookie: cookie } })).status, 401);
  });

  test('HTTP: el admin consulta las recompensas pero no las edita, y ve de dónde vienen las reglas', async () => {
    await usuarios.crearUsuario({ usuario: 'admin.test', nombre: 'Admin', password: 'clave-segura-2', rol: 'admin' });
    const login = await post('/staff/login', { usuario: 'admin.test', password: 'clave-segura-2' });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const pedir = (metodo, ruta, cuerpo) =>
      fetch(`${base}/staff/admin/recompensas${ruta}`, {
        method: metodo,
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: metodo === 'GET' ? undefined : JSON.stringify(cuerpo ?? {}),
      });

    const lista = await (await pedir('GET', '')).json();
    assert.ok(lista.some((r) => r.codigo === undefined && r.activa && r.puntos > 0));
    const existente = lista[0].id;
    for (const [metodo, ruta, cuerpo] of [
      ['POST', '', { nombre: 'Alfajor', puntos: 20 }],
      ['PATCH', `/${existente}`, { nombre: 'Alfajor', puntos: 22 }],
      ['DELETE', `/${existente}`],
      ['POST', `/${existente}/restaurar`],
    ]) {
      const r = await pedir(metodo, ruta, cuerpo);
      assert.equal(r.status, 409, `${metodo} ${ruta}`);
      assert.match((await r.json()).error, /plataforma de Fadwa/);
    }

    const programa = await (await fetch(`${base}/staff/programa`, { headers: { Cookie: cookie } })).json();
    assert.equal(programa.fuente, 'iniciales');
    assert.equal((await fetch(`${base}/staff/programa`)).status, 401);
  });

  test('HTTP: promoción, ficha con descuento y compra que lo aplica', async () => {
    await usuarios.crearUsuario({ usuario: 'cajero.promo', nombre: 'Cajero', password: 'clave-segura-3', rol: 'cajero' });
    const login = await post('/staff/login', { usuario: 'cajero.promo', password: 'clave-segura-3' });
    const cookie = login.headers.get('set-cookie').split(';')[0];

    const sinEmail = await post(`/staff/clientes/${await crearCliente()}/promocion`, {}, cookie);
    assert.equal(sinEmail.status, 400);
    assert.match((await sinEmail.json()).error, /no tiene correo/);

    // Cliente en riesgo (compró en 2025) con saldo alto para quedar primero en la lista.
    const rut = nuevoRut();
    const id = await crearCliente({ rut });
    await comprar(id, 5000, '2025-01-15');
    await canjes.ajustarPuntos({ clienteId: id, puntos: 10_000, motivo: 'saldo de prueba', ahora: dia('2025-01-16') });
    const creado = await conTransaccion((tx) => descuentos.crearDescuento(tx, { clienteId: id }));
    const { clientesEnRiesgo } = await estadisticas.obtenerEstadisticas();
    assert.equal(clientesEnRiesgo.find((c) => c.id === id)?.codigo_activo, creado.codigo);

    const ficha = await (await fetch(`${base}/staff/clientes?rut=${rut}`, { headers: { Cookie: cookie } })).json();
    assert.equal(ficha.descuento.codigo, creado.codigo);
    const compra = await post(`/staff/clientes/${id}/compras`, { monto: 5000, descuentoId: ficha.descuento.id }, cookie);
    assert.equal(compra.status, 201);
    assert.equal((await compra.json()).resultado.monto, 4500);
    const repetida = await post(`/staff/clientes/${id}/compras`, { monto: 5000, descuentoId: ficha.descuento.id }, cookie);
    assert.equal(repetida.status, 409);
    assert.equal((await post(`/staff/clientes/${id}/compras`, { monto: 5000, descuentoId: 'x' }, cookie)).status, 404);
  });

  test('mantenimiento: sincroniza a todos sin errores', async () => {
    const resultado = await mantenimiento.ejecutarMantenimiento(dia('2030-01-15'));
    assert.equal(resultado.errores, 0);
    assert.ok(resultado.clientes > 10);
    const { rows } = await pool.query('SELECT count(*) AS n FROM clientes WHERE saldo_puntos > 0');
    assert.equal(rows[0].n, 0); // en 2030 todos llevan más de 12 meses inactivos
  });
});

/** Fecha "YYYY-MM-DD" en hora de Chile de un timestamp. */
function claveDia(fecha) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(fecha);
}
