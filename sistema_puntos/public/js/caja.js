// Panel de caja: atención de clientes (compras, canjes, cupones) y administración.
import {
  $,
  api,
  autoformatearRut,
  barraProgreso,
  el,
  ErrorApi,
  manejarEnvio,
  mensajeRacha,
  signo,
  toast,
} from './comun.js';
import { DESCUENTO_PROMOCION, NIVELES } from '/shared/reglas.js';
import { aplicarDescuento, calcularPuntosCompra, claveMes } from '/shared/calculos.js';
import { formatearRut } from '/shared/rut.js';
import {
  formatoClp,
  formatoDiaMes,
  formatoFecha,
  formatoFechaHora,
  formatoMultiplicador,
  formatoNumero,
} from '/shared/formato.js';

let usuario = null;
/** Estado del cliente en pantalla (respuesta de la API). */
let estado = null;
/** Aviso destacado tras la última operación (p. ej. subida de nivel). */
let avisoFicha = null;

const vistas = {
  login: $('#vista-login'),
  atender: $('#vista-atender'),
  nuevo: $('#vista-nuevo'),
  admin: $('#vista-admin'),
};

function mostrarVista(nombre) {
  for (const [clave, seccion] of Object.entries(vistas)) seccion.hidden = clave !== nombre;
  for (const boton of document.querySelectorAll('#pestanas button')) {
    boton.setAttribute('aria-selected', String(boton.dataset.vista === nombre));
  }
  if (nombre === 'atender') $('#buscar-rut').focus();
  if (nombre === 'admin') cargarAdmin();
}

/** Ejecuta una llamada a la API; si la sesión expiró vuelve al login. */
async function llamar(metodo, ruta, cuerpo) {
  try {
    return await api(metodo, ruta, cuerpo);
  } catch (error) {
    if (error instanceof ErrorApi && error.status === 401 && usuario) cerrarSesionLocal();
    throw error;
  }
}

// ---------------------------------------------------------------- Sesión

function iniciarSesionLocal(datosUsuario) {
  usuario = datosUsuario;
  $('#usuario-actual').textContent = `${usuario.nombre} (${usuario.rol})`;
  $('#pestanas').hidden = false;
  $('#pestana-admin').hidden = usuario.rol !== 'admin';
  $('#btn-salir').hidden = false;
  mostrarVista('atender');
}

function cerrarSesionLocal() {
  usuario = null;
  estado = null;
  $('#ficha').replaceChildren();
  $('#usuario-actual').textContent = '';
  $('#pestanas').hidden = true;
  $('#btn-salir').hidden = true;
  mostrarVista('login');
}

manejarEnvio($('#form-login'), async (datos) => {
  iniciarSesionLocal(await api('POST', '/staff/login', datos));
  $('#form-login').reset();
});

$('#btn-salir').addEventListener('click', async () => {
  await api('POST', '/staff/logout').catch(() => {});
  cerrarSesionLocal();
});

for (const boton of document.querySelectorAll('#pestanas button')) {
  boton.addEventListener('click', () => mostrarVista(boton.dataset.vista));
}

// ---------------------------------------------------------------- Búsqueda y registro

autoformatearRut($('#buscar-rut'));
autoformatearRut($('#nuevo-rut'));

manejarEnvio($('#form-buscar'), async ({ rut }) => {
  await cargarCliente(rut);
});

async function cargarCliente(rut) {
  estado = await llamar('GET', `/staff/clientes?rut=${encodeURIComponent(rut)}`);
  avisoFicha = null;
  $('#buscar-rut').value = formatearRut(estado.cliente.rut);
  renderFicha();
}

manejarEnvio($('#form-nuevo'), async (datos) => {
  estado = await llamar('POST', '/staff/clientes', datos);
  avisoFicha = { tipo: 'exito', texto: `Cliente registrado con ${estado.saldo} pts de bienvenida.` };
  $('#form-nuevo').reset();
  $('#buscar-rut').value = formatearRut(estado.cliente.rut);
  mostrarVista('atender');
  renderFicha();
});

// ---------------------------------------------------------------- Ficha del cliente

function renderFicha() {
  if (!estado) return $('#ficha').replaceChildren();
  $('#ficha').replaceChildren(
    el('div', { class: 'pila' },
      avisoFicha && el('div', { class: `aviso ${avisoFicha.tipo}` }, avisoFicha.texto),
      el('div', { class: 'grilla-ficha' },
        el('div', { class: 'pila' }, tarjetaResumen(), tarjetaCompra(), tarjetaCupones()),
        el('div', { class: 'pila' }, tarjetaCanje(), tarjetaHistorial(), tarjetaCuenta()),
      ),
    ),
  );
}

/** Aplica la respuesta de una operación y vuelve a dibujar la ficha. */
function actualizar(respuesta, aviso) {
  estado = respuesta.estado;
  avisoFicha = aviso ?? null;
  renderFicha();
}

function tarjetaResumen() {
  const { cliente, saldo, nivel, progreso, mantencion, racha, dobleHoy, gasto12m, visitas12m } = estado;
  const cumpleEsteMes = cliente.fechaNacimiento?.slice(5, 7) === claveMes().slice(5, 7);
  return el('div', { class: `tarjeta tarjeta-nivel nivel-${nivel.clave}` },
    el('div', { class: 'fila' },
      el('div', { class: 'crece' },
        el('h2', null, cliente.nombre),
        el('p', { class: 'pequeno suave' }, `RUT ${formatearRut(cliente.rut)} · cliente desde ${formatoFecha(cliente.miembroDesde)}`),
      ),
      el('span', { class: 'insignia' }, `${nivel.emoji} ${nivel.nombre} · ${formatoMultiplicador(nivel.multiplicador)}`),
    ),
    el('p', { class: 'saldo num' }, formatoNumero(saldo), el('small', null, 'pts')),
    dobleHoy && el('p', { class: 'aviso' }, '⚡ Hoy es día de doble puntos'),
    cumpleEsteMes && el('p', { class: 'aviso exito' }, `🎂 Está de cumpleaños este mes (${formatoDiaMes(cliente.fechaNacimiento)})`),
    el('div', { class: 'metricas' },
      metrica(formatoClp(gasto12m), 'Gasto 12 meses'),
      metrica(visitas12m, 'Compras 12 meses'),
      metrica(`🔥 ${racha.meses}`, 'Meses seguidos'),
    ),
    el('p', { class: 'pequeno suave' }, mensajeRacha(racha, { paraCaja: true })),
    progreso.siguiente
      ? [
          el('p', { class: 'pequeno' }, `Le faltan ${formatoClp(progreso.falta)} (~${progreso.visitasAprox} visitas) para ${progreso.siguiente.emoji} ${progreso.siguiente.nombre}`),
          barraProgreso(progreso.porcentaje),
        ]
      : el('p', { class: 'pequeno' }, '🏆 Nivel máximo'),
    mantencion &&
      el('p', { class: 'pequeno suave' },
        `Revisión de nivel: ${formatoFecha(nivel.proximaRevision)} · `,
        mantencion.cumple ? 'hoy lo mantiene' : `le faltan ${formatoClp(mantencion.falta)} para mantenerlo`,
      ),
  );
}

const metrica = (valor, etiqueta) =>
  el('div', { class: 'metrica' }, el('div', { class: 'valor num' }, valor), el('div', { class: 'etiqueta' }, etiqueta));

function tarjetaCompra() {
  const { descuento } = estado;
  const input = el('input', { id: 'compra-monto', name: 'monto', type: 'number', min: 1, step: 1, inputmode: 'numeric', class: 'grande', placeholder: '5000', required: true });
  const casilla = descuento && el('input', { id: 'compra-descuento', type: 'checkbox', checked: true });
  const vistaPrevia = el('p', { class: 'pequeno suave' }, 'Ingresa el total de la boleta.');
  const actualizarVistaPrevia = () => {
    const monto = Number(input.value);
    if (!Number.isInteger(monto) || monto <= 0) return (vistaPrevia.textContent = 'Ingresa el total de la boleta.');
    const conDescuento = casilla?.checked;
    const montoFinal = conDescuento ? aplicarDescuento(monto, descuento.porcentaje).montoFinal : monto;
    const c = calcularPuntosCompra(montoFinal, estado.nivel.clave);
    vistaPrevia.textContent =
      (conDescuento ? `Paga ${formatoClp(montoFinal)} · ` : '') +
      `Sumará ${c.puntos} pts` +
      (c.multiplicadorTotal !== 1 ? ` (${c.base} base × ${formatoMultiplicador(c.multiplicadorTotal)})` : '') +
      (c.base === 0 ? ' — el mínimo para sumar es $100' : '');
  };
  input.addEventListener('input', actualizarVistaPrevia);
  casilla?.addEventListener('change', actualizarVistaPrevia);

  const form = el('form', { novalidate: true },
    descuento &&
      el('div', { class: 'aviso descuento' },
        el('div', null,
          `🎟️ Descuento ${descuento.porcentaje}% · código `,
          el('strong', { class: 'codigo-descuento' }, descuento.codigo),
          ` · vence ${formatoFecha(descuento.expiraEn)}`,
        ),
        el('label', { class: 'casilla', for: 'compra-descuento' }, casilla, 'Aplicar en esta compra'),
      ),
    el('div', { class: 'fila' },
      el('div', { class: 'crece' }, el('label', { for: 'compra-monto' }, 'Monto de la compra (CLP)'), input),
      el('button', { type: 'submit' }, 'Registrar compra'),
    ),
    vistaPrevia,
    el('p', { class: 'error-form', role: 'alert' }),
  );
  manejarEnvio(form, async ({ monto }) => {
    const conDescuento = casilla?.checked;
    let respuesta;
    try {
      respuesta = await llamar('POST', `/staff/clientes/${estado.cliente.id}/compras`, {
        monto: Number(monto),
        descuentoId: conDescuento ? descuento.id : undefined,
      });
    } catch (error) {
      if (!(conDescuento && error.status === 409)) throw error;
      // El descuento venció o ya se usó en otra caja: se recarga la ficha sin él.
      await cargarCliente(estado.cliente.rut);
      toast(error.message, 'error');
      return;
    }
    const r = respuesta.resultado;
    const detalle = [`+${r.puntos} pts por la compra`, ...r.bonos.map((b) => `${signo(b.puntos)} ${b.descripcion.toLowerCase()}`)];
    const conAhorro = r.descuentoAplicado ? ` (${formatoClp(r.montoOriginal)} − ${r.descuentoAplicado.porcentaje}%)` : '';
    toast(`Compra de ${formatoClp(r.monto)}${conAhorro} registrada: ${detalle.join(', ')}`);
    const nuevo = r.nivelNuevo && NIVELES.find((n) => n.clave === r.nivelNuevo);
    actualizar(respuesta, nuevo && { tipo: 'exito', texto: `🎉 ¡Subió a ${nuevo.emoji} ${nuevo.nombre}! Desde ahora gana ${formatoMultiplicador(nuevo.multiplicador)} puntos.` });
  });

  return el('div', { class: 'tarjeta' }, el('h2', null, 'Registrar compra'), form);
}

function tarjetaCupones() {
  const { cupones } = estado;
  return el('div', { class: 'tarjeta' },
    el('h2', null, '🎁 Beneficios del mes'),
    cupones.length === 0
      ? el('p', { class: 'suave' }, 'No tiene beneficios pendientes este mes.')
      : el('ul', { class: 'lista' },
          cupones.map((c) =>
            el('li', null,
              el('span', { class: 'principal' }, el('strong', null, c.nombre)),
              el('button', {
                class: 'chico',
                onclick: (e) => accion(e.currentTarget, `¿Entregar "${c.nombre}" y marcarlo como usado?`, async () => {
                  actualizar(await llamar('POST', `/staff/clientes/${estado.cliente.id}/cupones/${c.id}/usar`));
                  toast(`${c.nombre}: entregado`);
                }),
              }, 'Usar'),
            ),
          ),
        ),
  );
}

function tarjetaCanje() {
  const { saldo, catalogo } = estado;
  return el('div', { class: 'tarjeta' },
    el('h2', null, 'Canjear recompensa'),
    el('ul', { class: 'lista' },
      catalogo.map((r) =>
        el('li', null,
          el('div', { class: 'principal' },
            el('strong', null, r.nombre),
            r.descripcion && el('div', { class: 'pequeno suave' }, r.descripcion),
            el('div', { class: 'pequeno suave' }, r.faltan === 0 ? `${r.puntos} pts` : `${r.puntos} pts · le faltan ${r.faltan}`),
          ),
          el('button', {
            class: 'chico secundario',
            disabled: r.puntos > saldo,
            onclick: (e) => accion(e.currentTarget, `¿Canjear "${r.nombre}" por ${r.puntos} pts?`, async () => {
              try {
                // Se envía el precio mostrado: si un admin lo cambió, el servidor rechaza el canje.
                actualizar(await llamar('POST', `/staff/clientes/${estado.cliente.id}/canjes`, { recompensaId: r.id, puntos: r.puntos }));
              } catch (error) {
                // El catálogo en pantalla quedó desactualizado (precio cambiado o recompensa eliminada).
                if ([404, 409].includes(error.status)) await cargarCliente(estado.cliente.rut);
                throw error;
              }
              toast(`Canje realizado: ${r.nombre} (−${r.puntos} pts)`);
            }),
          }, 'Canjear'),
        ),
      ),
    ),
  );
}

function tarjetaHistorial() {
  const { movimientos } = estado;
  return el('div', { class: 'tarjeta' },
    el('h2', null, 'Últimos movimientos'),
    movimientos.length === 0
      ? el('p', { class: 'suave' }, 'Sin movimientos.')
      : el('ul', { class: 'lista' },
          movimientos.map((m) =>
            el('li', null,
              el('div', { class: 'principal' }, m.descripcion, el('div', { class: 'pequeno suave' }, formatoFechaHora(m.fecha))),
              el('span', { class: `num ${m.puntos > 0 ? 'positivo' : 'negativo'}` }, signo(m.puntos)),
            ),
          ),
        ),
  );
}

function tarjetaCuenta() {
  const formPin = el('form', { novalidate: true },
    el('div', { class: 'fila' },
      el('div', { class: 'crece' },
        el('label', { for: 'nuevo-pin-cliente' }, 'Nuevo PIN (lo escribe el cliente)'),
        el('input', { id: 'nuevo-pin-cliente', name: 'pin', type: 'password', inputmode: 'numeric', maxlength: 4, autocomplete: 'new-password', required: true }),
      ),
      el('button', { type: 'submit', class: 'secundario' }, 'Cambiar PIN'),
    ),
    el('p', { class: 'error-form', role: 'alert' }),
  );
  manejarEnvio(formPin, async ({ pin }) => {
    await llamar('POST', `/staff/clientes/${estado.cliente.id}/pin`, { pin });
    formPin.reset();
    toast('PIN actualizado');
  });

  let formAjuste = null;
  if (usuario.rol === 'admin') {
    formAjuste = el('form', { novalidate: true },
      el('div', { class: 'fila' },
        el('div', null,
          el('label', { for: 'ajuste-puntos' }, 'Puntos (±)'),
          el('input', { id: 'ajuste-puntos', name: 'puntos', type: 'number', step: 1, required: true }),
        ),
        el('div', { class: 'crece' },
          el('label', { for: 'ajuste-motivo' }, 'Motivo'),
          el('input', { id: 'ajuste-motivo', name: 'motivo', maxlength: 200, required: true }),
        ),
        el('button', { type: 'submit', class: 'secundario' }, 'Ajustar'),
      ),
      el('p', { class: 'error-form', role: 'alert' }),
    );
    manejarEnvio(formAjuste, async ({ puntos, motivo }) => {
      actualizar(await llamar('POST', `/staff/clientes/${estado.cliente.id}/ajustes`, { puntos: Number(puntos), motivo }));
      toast(`Ajuste aplicado: ${signo(Number(puntos))} pts`);
    });
  }

  return el('div', { class: 'tarjeta' },
    el('h2', null, 'Cuenta'),
    el('p', { class: 'pequeno suave' }, 'Verifica la identidad del cliente antes de cambiar su PIN.'),
    formPin,
    formAjuste && [el('h3', null, 'Ajuste manual de puntos'), formAjuste],
  );
}

/** Confirma, deshabilita el botón mientras corre y muestra el error si falla. */
async function accion(boton, pregunta, fn) {
  if (!confirm(pregunta)) return;
  boton.disabled = true;
  try {
    await fn();
  } catch (error) {
    toast(error.message, 'error');
    boton.disabled = false;
  }
}

// ---------------------------------------------------------------- Administración

async function cargarAdmin() {
  const contenedor = vistas.admin;
  contenedor.replaceChildren(el('p', { class: 'suave' }, 'Cargando…'));
  try {
    const [stats, recompensas, usuarios] = await Promise.all([
      llamar('GET', '/staff/admin/estadisticas'),
      llamar('GET', '/staff/admin/recompensas'),
      llamar('GET', '/staff/admin/usuarios'),
    ]);
    contenedor.replaceChildren(
      tarjetaEstadisticas(stats),
      tarjetaEnRiesgo(stats),
      tarjetaRecompensas(recompensas),
      tarjetaPersonal(usuarios),
    );
  } catch (error) {
    contenedor.replaceChildren(el('p', { class: 'aviso error' }, error.message));
  }
}

function tarjetaEstadisticas(s) {
  const d = s.ultimos30Dias;
  return el('div', { class: 'tarjeta' },
    el('h2', null, 'Resumen'),
    el('div', { class: 'metricas' },
      metrica(formatoNumero(s.totalClientes), 'Clientes'),
      ...NIVELES.map((n) => metrica(formatoNumero(s.clientesPorNivel[n.clave] ?? 0), `${n.emoji} ${n.nombre}`)),
      metrica(formatoNumero(s.puntosEnCirculacion), 'Puntos en circulación'),
    ),
    el('h3', null, 'Últimos 30 días'),
    el('div', { class: 'metricas' },
      metrica(formatoNumero(d.compras), 'Compras'),
      metrica(formatoClp(d.gasto), 'Ventas con puntos'),
      metrica(formatoNumero(d.clientes), 'Clientes que compraron'),
      metrica(formatoNumero(d.emitidos), 'Puntos emitidos'),
      metrica(formatoNumero(d.canjeados), 'Puntos canjeados'),
      metrica(formatoNumero(d.vencidos), 'Puntos vencidos'),
    ),
    s.recompensasPopulares.length > 0 && [
      el('h3', null, 'Recompensas más canjeadas'),
      el('ul', { class: 'lista' }, s.recompensasPopulares.map((r) => el('li', null, el('span', { class: 'principal' }, r.nombre), el('span', { class: 'num' }, r.canjes)))),
    ],
  );
}

function tarjetaEnRiesgo(s) {
  return el('div', { class: 'tarjeta' },
    el('h2', null, 'Clientes en riesgo'),
    el('p', { class: 'pequeno suave' },
      `Tienen puntos pero no compran hace más de ${s.diasRiesgo} días. "Enviar" les manda un correo con las recompensas que ya pueden canjear y un ${DESCUENTO_PROMOCION.porcentaje}% de descuento por ${DESCUENTO_PROMOCION.diasVigencia} días; en caja se aplica solo con buscar su RUT.`,
    ),
    s.clientesEnRiesgo.length === 0
      ? el('p', { class: 'suave' }, 'Ninguno por ahora. 🎉')
      : el('div', { class: 'desplazable' },
          el('table', { class: 'tabla' },
            el('thead', null, el('tr', null, ['Cliente', 'RUT', 'Nivel', 'Saldo', 'Última compra', 'Promo', ''].map((t) => el('th', null, t)))),
            el('tbody', null,
              s.clientesEnRiesgo.map((c) =>
                el('tr', null,
                  el('td', null, c.nombre),
                  el('td', null, formatearRut(c.rut)),
                  el('td', null, NIVELES.find((n) => n.clave === c.nivel).nombre),
                  el('td', { class: 'num' }, c.saldo),
                  el('td', null, formatoFecha(c.ultima_compra)),
                  el('td', null,
                    c.codigo_activo
                      ? [el('span', { class: 'codigo-descuento' }, c.codigo_activo), el('div', { class: 'pequeno suave' }, `vence ${formatoFecha(c.codigo_expira)}`)]
                      : '—',
                  ),
                  el('td', null,
                    el('button', {
                      class: 'chico texto',
                      onclick: (e) => accion(e.currentTarget, `¿Enviar correo promocional a ${c.nombre}?`, async () => {
                        const r = await llamar('POST', `/staff/clientes/${c.id}/promocion`);
                        toast(`Correo enviado a ${c.nombre} · código ${r.codigo}`);
                        cargarAdmin();
                      }),
                    }, 'Enviar'),
                  ),
                ),
              ),
            ),
          ),
        ),
  );
}

function tarjetaRecompensas(recompensas) {
  /** Recompensa cargada en el formulario para editar; null = agregar una nueva. */
  let editando = null;
  const titulo = el('h3', null, 'Agregar recompensa');
  const botonGuardar = el('button', { type: 'submit' }, 'Agregar');
  const botonCancelar = el('button', { type: 'button', class: 'texto', hidden: true, onclick: () => cargarEnFormulario(null) }, 'Cancelar');
  const form = el('form', { novalidate: true },
    el('div', { class: 'fila' },
      el('div', { class: 'crece' }, el('label', { for: 'rec-nombre' }, 'Nombre'), el('input', { id: 'rec-nombre', name: 'nombre', maxlength: 100, autocomplete: 'off', required: true })),
      el('div', { class: 'crece' }, el('label', { for: 'rec-descripcion' }, 'Descripción (opcional)'), el('input', { id: 'rec-descripcion', name: 'descripcion', maxlength: 150, autocomplete: 'off', placeholder: 'Ej.: solo tamaño mediano' })),
      el('div', null, el('label', { for: 'rec-puntos' }, 'Puntos'), el('input', { id: 'rec-puntos', name: 'puntos', type: 'number', min: 1, max: 100000, step: 1, inputmode: 'numeric', required: true })),
      botonGuardar,
      botonCancelar,
    ),
    el('p', { class: 'error-form', role: 'alert' }),
  );

  function cargarEnFormulario(r) {
    editando = r;
    form.reset();
    form.querySelector('.error-form').textContent = '';
    titulo.textContent = r ? `Editar "${r.nombre}"` : 'Agregar recompensa';
    botonGuardar.textContent = r ? 'Guardar cambios' : 'Agregar';
    botonCancelar.hidden = !r;
    if (r) {
      form.elements.nombre.value = r.nombre;
      form.elements.descripcion.value = r.descripcion ?? '';
      form.elements.puntos.value = r.puntos;
      form.elements.nombre.focus();
    }
  }

  manejarEnvio(form, async ({ nombre, descripcion, puntos }) => {
    const datos = { nombre, descripcion, puntos: Number(puntos) };
    const guardada = editando
      ? await llamar('PATCH', `/staff/admin/recompensas/${editando.id}`, datos)
      : await llamar('POST', '/staff/admin/recompensas', datos);
    toast(`"${guardada.nombre}" ${editando ? 'actualizada' : 'agregada'} (${guardada.puntos} pts)`);
    cargarAdmin();
  });

  const item = (r) =>
    el('li', null,
      el('div', { class: 'principal' },
        el('strong', null, r.nombre),
        r.descripcion && el('div', { class: 'pequeno suave' }, r.descripcion),
      ),
      el('span', { class: 'num' }, `${r.puntos} pts`),
      r.activa
        ? [
            el('button', { class: 'chico texto', onclick: () => cargarEnFormulario(r) }, 'Editar'),
            el('button', {
              class: 'chico texto',
              onclick: (e) => accion(e.currentTarget, `¿Eliminar "${r.nombre}"? Dejará de aparecer en la caja y el portal. Puedes restaurarla después.`, async () => {
                await llamar('DELETE', `/staff/admin/recompensas/${r.id}`);
                toast(`"${r.nombre}" eliminada`);
                cargarAdmin();
              }),
            }, 'Eliminar'),
          ]
        : el('button', {
            class: 'chico texto',
            onclick: (e) => accion(e.currentTarget, `¿Restaurar "${r.nombre}"? Volverá a aparecer en la caja y el portal.`, async () => {
              await llamar('POST', `/staff/admin/recompensas/${r.id}/restaurar`);
              toast(`"${r.nombre}" restaurada`);
              cargarAdmin();
            }),
          }, 'Restaurar'),
    );

  const activas = recompensas.filter((r) => r.activa);
  const eliminadas = recompensas.filter((r) => !r.activa);
  return el('div', { class: 'tarjeta' },
    el('h2', null, 'Recompensas'),
    el('p', { class: 'pequeno suave' }, 'Los cambios se aplican de inmediato en la caja y el portal. Los canjes ya hechos conservan su nombre y puntos.'),
    activas.length === 0
      ? el('p', { class: 'suave' }, 'No hay recompensas activas.')
      : el('ul', { class: 'lista' }, activas.map(item)),
    titulo,
    form,
    eliminadas.length > 0 && [
      el('h3', null, 'Eliminadas'),
      el('ul', { class: 'lista suave' }, eliminadas.map(item)),
    ],
  );
}

function tarjetaPersonal(usuarios) {
  const form = el('form', { novalidate: true },
    el('div', { class: 'fila' },
      el('div', { class: 'crece' }, el('label', { for: 'usr-usuario' }, 'Usuario'), el('input', { id: 'usr-usuario', name: 'usuario', autocapitalize: 'none', autocomplete: 'off', required: true })),
      el('div', { class: 'crece' }, el('label', { for: 'usr-nombre' }, 'Nombre'), el('input', { id: 'usr-nombre', name: 'nombre', autocomplete: 'off', required: true })),
      el('div', { class: 'crece' }, el('label', { for: 'usr-password' }, 'Contraseña'), el('input', { id: 'usr-password', name: 'password', type: 'password', autocomplete: 'new-password', minlength: 8, required: true })),
      el('div', null,
        el('label', { for: 'usr-rol' }, 'Rol'),
        el('select', { id: 'usr-rol', name: 'rol' }, el('option', { value: 'cajero' }, 'Cajero'), el('option', { value: 'admin' }, 'Admin')),
      ),
      el('button', { type: 'submit' }, 'Crear'),
    ),
    el('p', { class: 'error-form', role: 'alert' }),
  );
  manejarEnvio(form, async (datos) => {
    const creado = await llamar('POST', '/staff/admin/usuarios', datos);
    toast(`Usuario ${creado.usuario} creado`);
    cargarAdmin();
  });

  return el('div', { class: 'tarjeta' },
    el('h2', null, 'Personal'),
    el('div', { class: 'desplazable' },
      el('table', { class: 'tabla' },
        el('thead', null, el('tr', null, ['Usuario', 'Nombre', 'Rol', 'Estado', ''].map((t) => el('th', null, t)))),
        el('tbody', null,
          usuarios.map((u) =>
            el('tr', null,
              el('td', null, u.usuario),
              el('td', null, u.nombre),
              el('td', null, u.rol),
              el('td', null, u.activo ? 'Activo' : 'Inactivo'),
              el('td', null,
                u.id !== usuario.id &&
                  el('button', {
                    class: 'chico texto',
                    onclick: (e) => accion(e.currentTarget, `¿${u.activo ? 'Desactivar' : 'Activar'} a ${u.usuario}?`, async () => {
                      await llamar('PATCH', `/staff/admin/usuarios/${u.id}`, { activo: !u.activo });
                      cargarAdmin();
                    }),
                  }, u.activo ? 'Desactivar' : 'Activar'),
              ),
            ),
          ),
        ),
      ),
    ),
    el('h3', null, 'Agregar persona'),
    form,
  );
}

// ---------------------------------------------------------------- Inicio

try {
  iniciarSesionLocal(await api('GET', '/staff/yo'));
} catch {
  cerrarSesionLocal();
}
