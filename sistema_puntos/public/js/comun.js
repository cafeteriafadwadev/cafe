// Utilidades de interfaz compartidas por el portal y la caja.
import { formatearRut } from '/shared/rut.js';
import { BONOS } from '/shared/reglas.js';

export class ErrorApi extends Error {
  constructor(mensaje, status) {
    super(mensaje);
    this.status = status;
  }
}

/** Llama a la API JSON. Lanza ErrorApi con el mensaje del servidor si la respuesta no es 2xx. */
export async function api(metodo, ruta, cuerpo) {
  const opciones = { method: metodo, credentials: 'same-origin', headers: {} };
  if (metodo !== 'GET') {
    opciones.headers['Content-Type'] = 'application/json';
    opciones.body = JSON.stringify(cuerpo ?? {});
  }
  let respuesta;
  try {
    respuesta = await fetch(`/api${ruta}`, opciones);
  } catch {
    throw new ErrorApi('No hay conexión con el servidor', 0);
  }
  const datos = respuesta.status === 204 ? null : await respuesta.json().catch(() => null);
  if (!respuesta.ok) throw new ErrorApi(datos?.error ?? 'Ocurrió un error inesperado', respuesta.status);
  return datos;
}

/**
 * Crea un elemento. Los hijos de texto se insertan como texto (nunca como HTML),
 * así que es seguro pasarle datos ingresados por usuarios.
 */
export function el(etiqueta, props, ...hijos) {
  const nodo = document.createElement(etiqueta);
  for (const [clave, valor] of Object.entries(props ?? {})) {
    if (valor == null || valor === false) continue;
    if (clave === 'class') nodo.className = valor;
    else if (clave === 'style') Object.assign(nodo.style, valor);
    else if (clave.startsWith('on')) nodo.addEventListener(clave.slice(2), valor);
    else nodo.setAttribute(clave, valor === true ? '' : valor);
  }
  for (const hijo of hijos.flat(Infinity)) {
    if (hijo == null || hijo === false) continue;
    nodo.append(hijo instanceof Node ? hijo : String(hijo));
  }
  return nodo;
}

export const $ = (selector, raiz = document) => raiz.querySelector(selector);

export function toast(mensaje, tipo = 'exito') {
  let contenedor = $('#toasts');
  if (!contenedor) {
    contenedor = el('div', { id: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(contenedor);
  }
  const aviso = el('div', { class: `toast ${tipo}` }, mensaje);
  contenedor.append(aviso);
  setTimeout(() => aviso.remove(), tipo === 'error' ? 6000 : 4000);
}

export function barraProgreso(porcentaje, clase = '') {
  const relleno = el('span');
  // Se asigna en el siguiente frame para que la transición de CSS se vea.
  requestAnimationFrame(() => (relleno.style.width = `${Math.max(0, Math.min(100, porcentaje))}%`));
  return el('div', { class: `progreso ${clase}`, role: 'progressbar', 'aria-valuenow': Math.round(porcentaje), 'aria-valuemin': 0, 'aria-valuemax': 100 }, relleno);
}

/** Formatea el RUT mientras se escribe ("123456785" → "12.345.678-5"). */
export function autoformatearRut(input) {
  input.addEventListener('input', () => {
    input.value = formatearRut(input.value);
  });
}

/** Lee un formulario como objeto plano. */
export const datosFormulario = (form) => Object.fromEntries(new FormData(form));

/**
 * Envía un formulario deshabilitando su botón mientras espera, y muestra el error en `.error-form`.
 */
export function manejarEnvio(form, accion) {
  form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const boton = form.querySelector('button[type=submit]');
    const zonaError = form.querySelector('.error-form');
    if (zonaError) zonaError.textContent = '';
    if (boton) boton.disabled = true;
    try {
      await accion(datosFormulario(form));
    } catch (error) {
      if (zonaError) zonaError.textContent = error.message;
      else toast(error.message, 'error');
    } finally {
      if (boton) boton.disabled = false;
    }
  });
}

export function signo(puntos) {
  return puntos > 0 ? `+${puntos}` : String(puntos);
}

/**
 * Texto sobre la racha de regularidad (ver estadoRacha en shared/calculos.js), dirigido al cliente
 * en el portal o en tercera persona para la caja.
 */
export function mensajeRacha({ meses, visitoEsteMes, faltanMeses }, { paraCaja = false } = {}) {
  const bono = `+${BONOS.regularidad.puntos} pts`;
  const tu = !paraCaja;
  if (meses === 0) {
    return tu
      ? `Visítanos ${BONOS.regularidad.cadaMeses} meses seguidos y ganas ${bono}.`
      : `Sin racha activa. Con ${BONOS.regularidad.cadaMeses} meses seguidos gana ${bono}.`;
  }
  if (!visitoEsteMes) {
    if (faltanMeses === 1) return tu ? `¡Visítanos este mes y ganas ${bono}!` : `Si compra este mes gana ${bono}.`;
    return tu ? 'Visítanos este mes para no perder tu racha.' : 'Aún no compra este mes: la racha está en riesgo.';
  }
  if (faltanMeses === 1) return tu ? `Vuelve el próximo mes y ganas ${bono}.` : `Si vuelve el próximo mes gana ${bono}.`;
  return tu ? `Ganaste ${bono} por tu racha. ¡Sigue así!` : `Recibió ${bono} por su racha este mes.`;
}
