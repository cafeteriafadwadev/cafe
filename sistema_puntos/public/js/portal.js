// Portal del cliente: ingreso, registro y panel de puntos.
import { $, api, autoformatearRut, barraProgreso, el, manejarEnvio, mensajeRacha, signo, toast } from './comun.js';
import { BONOS, DOBLE_PUNTOS, NIVELES, NOMBRE_PROGRAMA } from '/shared/reglas.js';
import { formatoClp, formatoFecha, formatoMultiplicador } from '/shared/formato.js';

const vistas = { ingreso: $('#vista-ingreso'), registro: $('#vista-registro'), panel: $('#vista-panel') };
const btnSalir = $('#btn-salir');

function mostrarVista(nombre) {
  for (const [clave, seccion] of Object.entries(vistas)) seccion.hidden = clave !== nombre;
  btnSalir.hidden = nombre !== 'panel';
  document.body.classList.toggle('en-panel', nombre === 'panel');
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- Ingreso, registro y salida

autoformatearRut($('#ingreso-rut'));
autoformatearRut($('#reg-rut'));
$('#ir-registro').addEventListener('click', () => mostrarVista('registro'));
$('#ir-ingreso').addEventListener('click', () => mostrarVista('ingreso'));

manejarEnvio($('#form-ingreso'), async ({ rut, pin }) => {
  mostrarPanel(await api('POST', '/cliente/login', { rut, pin }));
  $('#form-ingreso').reset();
});

manejarEnvio($('#form-registro'), async ({ pin2, ...datos }) => {
  if (datos.pin !== pin2) throw new Error('Los PIN no coinciden');
  mostrarPanel(await api('POST', '/cliente/registro', datos));
  $('#form-registro').reset();
  toast(`¡Te damos la bienvenida al ${NOMBRE_PROGRAMA}! Te regalamos ${BONOS.bienvenida} pts.`);
});

btnSalir.addEventListener('click', async () => {
  await api('POST', '/cliente/logout').catch(() => {});
  mostrarVista('ingreso');
});

// ---------------------------------------------------------------- Panel

function mostrarPanel(estado) {
  const bloques = [
    el('h1', { class: 'saludo' }, `Hola, ${estado.cliente.nombre.split(' ')[0]}`),
    estado.dobleHoy && el('div', { class: 'aviso' }, '⚡ Hoy es día de doble puntos'),
    tarjetaNivel(estado),
    estado.descuento && tarjetaDescuento(estado.descuento),
    estado.cupones.length > 0 && tarjetaCupones(estado.cupones),
    tarjetaRacha(estado.racha),
    tarjetaCatalogo(estado),
    tarjetaNiveles(estado.nivel.clave),
    tarjetaHistorial(estado.movimientos),
  ];
  vistas.panel.replaceChildren(...bloques.filter(Boolean));
  mostrarVista('panel');
}

function tarjetaNivel({ saldo, nivel, progreso, mantencion, puntosVencenEn }) {
  return el(
    'div',
    { class: `tarjeta tarjeta-nivel nivel-${nivel.clave}` },
    el('div', { class: 'fila' },
      el('span', { class: 'insignia' }, `${nivel.emoji} ${nivel.nombre}`),
      nivel.multiplicador > 1 && el('span', { class: 'pequeno suave' }, `Ganas ${formatoMultiplicador(nivel.multiplicador)} puntos`),
    ),
    el('p', { class: 'saldo num' }, saldo, el('small', null, 'pts')),
    puntosVencenEn && el('p', { class: 'pequeno suave' }, `Tus puntos vencen el ${formatoFecha(puntosVencenEn)} si no tienes actividad.`),
    progreso.siguiente
      ? [
          el('p', { class: 'pequeno' },
            `Te faltan ${formatoClp(progreso.falta)} en compras (~${progreso.visitasAprox} visitas) para `,
            el('strong', null, `${progreso.siguiente.emoji} ${progreso.siguiente.nombre}`),
          ),
          barraProgreso(progreso.porcentaje),
        ]
      : el('p', { class: 'pequeno' }, '🏆 Estás en el nivel más alto del club.'),
    mantencion &&
      el('p', { class: 'pequeno suave' },
        mantencion.cumple
          ? `Con tus compras del último año mantienes ${nivel.nombre} en la revisión del ${formatoFecha(nivel.proximaRevision)}.`
          : `Para mantener ${nivel.nombre} en la revisión del ${formatoFecha(nivel.proximaRevision)} te faltan ${formatoClp(mantencion.falta)} en compras.`,
      ),
  );
}

function tarjetaDescuento({ porcentaje, codigo, expiraEn }) {
  return el('div', { class: 'tarjeta tarjeta-descuento' },
    el('h2', null, `🎟️ ${porcentaje}% de descuento en tu próxima compra`),
    el('p', { class: 'codigo-descuento grande' }, codigo),
    el('p', { class: 'pequeno suave' }, `Válido hasta el ${formatoFecha(expiraEn)}. Solo di tu RUT en caja y se aplica automáticamente.`),
  );
}

function tarjetaCupones(cupones) {
  return el('div', { class: 'tarjeta' },
    el('h2', null, '🎁 Tus beneficios de este mes'),
    el('ul', { class: 'lista' }, cupones.map((c) => el('li', null, el('span', { class: 'principal' }, el('strong', null, c.nombre))))),
    el('p', { class: 'pequeno suave' }, 'Pídelos en caja. Son válidos hasta fin de mes.'),
  );
}

function tarjetaRacha(racha) {
  return el('div', { class: 'tarjeta' },
    el('h2', null, `🔥 Racha: ${racha.meses} ${racha.meses === 1 ? 'mes seguido' : 'meses seguidos'}`),
    el('p', { class: 'suave' }, mensajeRacha(racha)),
  );
}

function tarjetaCatalogo({ saldo, catalogo }) {
  return el('div', { class: 'tarjeta' },
    el('h2', null, 'Recompensas'),
    el('ul', { class: 'lista' },
      catalogo.map((r) =>
        el('li', { class: `recompensa ${r.faltan === 0 ? 'alcanzable' : ''}` },
          el('div', { class: 'principal' },
            el('strong', null, r.nombre),
            r.descripcion && el('div', { class: 'pequeno suave' }, r.descripcion),
            barraProgreso((saldo / r.puntos) * 100, 'delgado'),
            el('span', { class: 'pequeno suave' }, r.faltan === 0 ? '¡Disponible! Canjéala en caja.' : `Te faltan ${r.faltan} pts`),
          ),
          el('span', { class: 'num' }, `${r.puntos} pts`),
        ),
      ),
    ),
  );
}

function tarjetaNiveles(nivelActual) {
  const dias = DOBLE_PUNTOS.diasSemana.map((d) => ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][d]);
  return el('div', { class: 'tarjeta' },
    el('h2', null, `Niveles del ${NOMBRE_PROGRAMA}`),
    el('p', { class: 'pequeno suave' }, `Tu nivel depende de tus compras de los últimos 12 meses. Los ${dias.join(' y ')} ganas doble puntos.`),
    el('ul', { class: 'lista' },
      NIVELES.map((n) =>
        el('li', { class: `nivel-${n.clave}` },
          el('div', { class: 'principal' },
            el('span', { class: 'insignia' }, `${n.emoji} ${n.nombre}`),
            n.clave === nivelActual && el('span', { class: 'pequeno' }, '  ← tu nivel'),
            el('p', { class: 'pequeno suave' },
              n.gastoMinimo === 0 ? 'Al registrarte' : `Desde ${formatoClp(n.gastoMinimo)} al año`,
              ` · ${formatoMultiplicador(n.multiplicador)} puntos`,
            ),
            el('ul', { class: 'beneficios pequeno' }, n.beneficios.map((b) => el('li', null, b))),
          ),
        ),
      ),
    ),
  );
}

function tarjetaHistorial(movimientos) {
  return el('div', { class: 'tarjeta' },
    el('h2', null, 'Movimientos'),
    movimientos.length === 0
      ? el('p', { class: 'suave' }, 'Aún no tienes movimientos.')
      : el('ul', { class: 'lista' },
          movimientos.map((m) =>
            el('li', null,
              el('div', { class: 'principal' }, m.descripcion, el('div', { class: 'pequeno suave' }, formatoFecha(m.fecha))),
              el('span', { class: `num ${m.puntos > 0 ? 'positivo' : 'negativo'}` }, signo(m.puntos)),
            ),
          ),
        ),
  );
}

// ---------------------------------------------------------------- Inicio

try {
  mostrarPanel(await api('GET', '/cliente/estado'));
} catch {
  mostrarVista('ingreso');
}
