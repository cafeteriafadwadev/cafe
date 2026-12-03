// Reglas del programa de fidelización.
//
// La definición vive en la plataforma de Fadwa (niveles, multiplicadores, bonos, vencimientos,
// cupones y catálogo). Este módulo solo las expone con los nombres de siempre: el servidor las
// recibe de la plataforma y llama a `aplicarReglas`; las constantes son enlaces vivos, así que
// quien las importa ve siempre la versión vigente sin cambiar su código.
//
// Al navegador no se sirve este archivo: `/shared/reglas.js` lo genera el servidor con las reglas
// vigentes (ver src/reglas/navegador.js). No debe contener secretos.
//
// `REGLAS_INICIALES` es solo el respaldo de desarrollo y pruebas (los valores históricos del
// club). En producción el servidor exige las reglas de la plataforma (ver services/programa.js).

const clonar = (valor) => structuredClone(valor);

export const REGLAS_INICIALES = Object.freeze({
  nombrePrograma: 'Club Fadwa',
  zonaHoraria: 'America/Santiago',
  clpPorPunto: 100,
  ticketPromedio: 5000,
  montoMaximoCompra: 1_000_000,
  niveles: [
    { clave: 'bronce', nombre: 'Bronce', emoji: '☕', gastoMinimo: 0, multiplicador: 1,
      beneficios: ['10 puntos de bienvenida al registrarte'] },
    { clave: 'plata', nombre: 'Plata', emoji: '🥈', gastoMinimo: 60_000, multiplicador: 1.15,
      beneficios: ['Upgrade de tamaño gratis 1 vez al mes', 'Acceso anticipado a novedades', 'Bebida gratis de cumpleaños'] },
    { clave: 'oro', nombre: 'Oro', emoji: '🥇', gastoMinimo: 120_000, multiplicador: 1.3,
      beneficios: ['Upgrade de tamaño gratis 1 vez al mes', 'Acceso anticipado a novedades', 'Bebida gratis de cumpleaños',
        'Bebida gratis mensual automática (té, café, latte o capuccino mediano)', 'Ofertas personalizadas'] },
  ],
  mesesRevisionNivel: 12,
  mesesExpiracionPuntos: 12,
  doblePuntos: { diasSemana: [1, 2], factor: 2 },
  bonos: { bienvenida: 10, cumpleanos: 200, regularidad: { puntos: 10, cadaMeses: 2 } },
  cupones: {
    upgrade_mensual: { nombre: 'Upgrade de tamaño gratis', niveles: ['plata', 'oro'], soloMesCumpleanos: false },
    bebida_mensual: { nombre: 'Bebida gratis del mes (té, café, latte o capuccino mediano)', niveles: ['oro'], soloMesCumpleanos: false },
    bebida_cumpleanos: { nombre: 'Bebida gratis de cumpleaños', niveles: ['plata', 'oro'], soloMesCumpleanos: true },
  },
  descuentoPromocion: { porcentaje: 10, diasVigencia: 15 },
  catalogo: [
    { codigo: 'te-sobre', nombre: 'Té en sobre gratis', descripcion: '', puntos: 150, activa: true },
    { codigo: 'upgrade-tamano', nombre: 'Upgrade de tamaño gratis', descripcion: '', puntos: 250, activa: true },
    { codigo: 'cafe-grano', nombre: 'Café de grano (drip/americano) gratis', descripcion: '', puntos: 500, activa: true },
    { codigo: 'bebida-especialidad', nombre: 'Bebida especialidad gratis (latte, capuccino)', descripcion: '', puntos: 600, activa: true },
    { codigo: 'combo-pasteleria', nombre: 'Combo bebida + pastelería (media luna o waffle solo)', descripcion: '', puntos: 1200, activa: true },
  ],
});

export let NOMBRE_PROGRAMA;
export let ZONA_HORARIA;
/** Pesos CLP por punto, antes de multiplicadores. */
export let CLP_POR_PUNTO;
/** Solo para estimar "visitas aprox." en la interfaz. */
export let TICKET_PROMEDIO;
/** Tope de seguridad para el monto de una compra ingresada en caja. */
export let MONTO_MAXIMO_COMPRA;
/** De menor a mayor. `gastoMinimo` se compara con el gasto de los últimos 12 meses. */
export let NIVELES;
export let MESES_REVISION_NIVEL;
export let MESES_EXPIRACION_PUNTOS;
/** 0 = domingo … 6 = sábado. El factor se multiplica con el del nivel. */
export let DOBLE_PUNTOS;
export let BONOS;
/** Beneficios de nivel entregados como cupones; valen solo durante el mes en que se emiten. */
export let CUPONES;
export let DESCUENTO_PROMOCION;
/** Catálogo de recompensas definido en la plataforma; el club lo sincroniza a su tabla. */
export let CATALOGO;

/**
 * Reemplaza todas las reglas de una vez (de forma síncrona, sin pasos intermedios visibles).
 * Recibe la forma interna (camelCase); la que envía la plataforma se adapta antes en
 * src/reglas/plataforma.js.
 */
export function aplicarReglas(reglas) {
  const r = clonar(reglas);
  NOMBRE_PROGRAMA = r.nombrePrograma;
  ZONA_HORARIA = r.zonaHoraria;
  CLP_POR_PUNTO = r.clpPorPunto;
  TICKET_PROMEDIO = r.ticketPromedio;
  MONTO_MAXIMO_COMPRA = r.montoMaximoCompra;
  NIVELES = r.niveles;
  MESES_REVISION_NIVEL = r.mesesRevisionNivel;
  MESES_EXPIRACION_PUNTOS = r.mesesExpiracionPuntos;
  DOBLE_PUNTOS = r.doblePuntos;
  BONOS = r.bonos;
  CUPONES = r.cupones;
  DESCUENTO_PROMOCION = r.descuentoPromocion;
  CATALOGO = r.catalogo;
}

/** Copia de las reglas vigentes en la forma interna. */
export function reglasActuales() {
  return clonar({
    nombrePrograma: NOMBRE_PROGRAMA,
    zonaHoraria: ZONA_HORARIA,
    clpPorPunto: CLP_POR_PUNTO,
    ticketPromedio: TICKET_PROMEDIO,
    montoMaximoCompra: MONTO_MAXIMO_COMPRA,
    niveles: NIVELES,
    mesesRevisionNivel: MESES_REVISION_NIVEL,
    mesesExpiracionPuntos: MESES_EXPIRACION_PUNTOS,
    doblePuntos: DOBLE_PUNTOS,
    bonos: BONOS,
    cupones: CUPONES,
    descuentoPromocion: DESCUENTO_PROMOCION,
    catalogo: CATALOGO,
  });
}

aplicarReglas(REGLAS_INICIALES);
