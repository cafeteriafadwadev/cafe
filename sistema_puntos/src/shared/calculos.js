// Lógica pura del programa: sin base de datos ni DOM, para usarla en servidor, navegador y tests.
import {
  BONOS,
  CLP_POR_PUNTO,
  DOBLE_PUNTOS,
  NIVELES,
  TICKET_PROMEDIO,
  ZONA_HORARIA,
} from './reglas.js';

// ---------------------------------------------------------------- Fechas (siempre en hora de Chile)

// La zona horaria la define la plataforma y puede cambiar: el formateador se arma por zona.
const formateadoresPorZona = new Map();
function formateadorPartes() {
  if (!formateadoresPorZona.has(ZONA_HORARIA)) {
    formateadoresPorZona.set(
      ZONA_HORARIA,
      new Intl.DateTimeFormat('en-US', { timeZone: ZONA_HORARIA, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }),
    );
  }
  return formateadoresPorZona.get(ZONA_HORARIA);
}
const DIAS_SEMANA = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function partesFecha(fecha = new Date()) {
  const p = Object.fromEntries(
    formateadorPartes().formatToParts(new Date(fecha)).map(({ type, value }) => [type, value]),
  );
  return {
    anio: Number(p.year),
    mes: Number(p.month),
    dia: Number(p.day),
    diaSemana: DIAS_SEMANA[p.weekday],
  };
}

/** Mes calendario en formato "YYYY-MM". */
export function claveMes(fecha = new Date()) {
  const { anio, mes } = partesFecha(fecha);
  return `${anio}-${String(mes).padStart(2, '0')}`;
}

export function mesAnterior(clave) {
  const [anio, mes] = clave.split('-').map(Number);
  return mes === 1 ? `${anio - 1}-12` : `${anio}-${String(mes - 1).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- Niveles

export function nivelPorClave(clave) {
  const nivel = NIVELES.find((n) => n.clave === clave);
  if (!nivel) throw new Error(`Nivel desconocido: ${clave}`);
  return nivel;
}

export function rangoNivel(clave) {
  return NIVELES.indexOf(nivelPorClave(clave));
}

/** Nivel que corresponde a un gasto de 12 meses. */
export function nivelPorGasto(gasto) {
  return NIVELES.findLast((n) => gasto >= n.gastoMinimo);
}

/**
 * Nivel tras la revisión anual. Si el gasto alcanza para el nivel actual (o uno mayor) se queda
 * con ese; si no, baja un solo nivel (degradación suave), sin importar cuánto le falte.
 */
export function nivelTrasRevision(claveActual, gasto12m) {
  const actual = rangoNivel(claveActual);
  const porGasto = rangoNivel(nivelPorGasto(gasto12m).clave);
  return porGasto >= actual ? NIVELES[porGasto].clave : NIVELES[actual - 1].clave;
}

/** Avance hacia el siguiente nivel según el gasto de 12 meses. */
export function progresoNivel(claveActual, gasto12m) {
  const siguiente = NIVELES[rangoNivel(claveActual) + 1];
  if (!siguiente) return { siguiente: null, falta: 0, porcentaje: 100, visitasAprox: 0 };
  const falta = Math.max(0, siguiente.gastoMinimo - gasto12m);
  return {
    siguiente: { clave: siguiente.clave, nombre: siguiente.nombre, emoji: siguiente.emoji, gastoMinimo: siguiente.gastoMinimo },
    falta,
    porcentaje: Math.min(100, Math.floor((gasto12m / siguiente.gastoMinimo) * 100)),
    visitasAprox: Math.ceil(falta / TICKET_PROMEDIO),
  };
}

/** Gasto que necesita para conservar su nivel en la próxima revisión (null en Bronce). */
export function requisitoMantencion(claveActual, gasto12m) {
  const { gastoMinimo } = nivelPorClave(claveActual);
  if (gastoMinimo === 0) return null;
  const falta = Math.max(0, gastoMinimo - gasto12m);
  return { gastoMinimo, falta, cumple: falta === 0 };
}

// ---------------------------------------------------------------- Puntos por compra

export function esDiaDoblePuntos(fecha = new Date()) {
  return DOBLE_PUNTOS.diasSemana.includes(partesFecha(fecha).diaSemana);
}

/**
 * Puntos = floor(monto / 100) × multiplicador de nivel × factor del día, redondeado al entero
 * más cercano. Se opera en centésimas para evitar errores de punto flotante.
 */
export function calcularPuntosCompra(monto, claveNivel, fecha = new Date()) {
  const nivel = nivelPorClave(claveNivel);
  const base = Math.floor(monto / CLP_POR_PUNTO);
  const factorDia = esDiaDoblePuntos(fecha) ? DOBLE_PUNTOS.factor : 1;
  const centesimas = Math.round(nivel.multiplicador * 100) * factorDia;
  return {
    base,
    multiplicador: nivel.multiplicador,
    factorDia,
    multiplicadorTotal: centesimas / 100,
    puntos: Math.round((base * centesimas) / 100),
  };
}

/** Descuento porcentual redondeado al peso; los puntos se calculan sobre `montoFinal`. */
export function aplicarDescuento(monto, porcentaje) {
  const descuento = Math.round((monto * porcentaje) / 100);
  return { descuento, montoFinal: monto - descuento };
}

// ---------------------------------------------------------------- Racha de regularidad

/** Meses consecutivos con al menos una compra, contando hacia atrás desde `mesFinal`. */
export function largoRacha(mesesConCompra, mesFinal) {
  const meses = new Set(mesesConCompra);
  let largo = 0;
  for (let m = mesFinal; meses.has(m); m = mesAnterior(m)) largo++;
  return largo;
}

/** El bono se entrega cada vez que la racha completa un múltiplo de `cadaMeses` (2, 4, 6…). */
export function correspondeBonoRegularidad(largo) {
  return largo > 0 && largo % BONOS.regularidad.cadaMeses === 0;
}

/**
 * Estado de la racha para mostrar al cliente. Si aún no compra este mes, la racha sigue viva
 * mientras haya comprado el mes anterior.
 * `faltanMeses`: meses con visita (incluido el actual si todavía no visita) hasta el próximo bono.
 */
export function estadoRacha(mesesConCompra, mesActual) {
  const visitoEsteMes = mesesConCompra.includes(mesActual);
  const meses = largoRacha(mesesConCompra, visitoEsteMes ? mesActual : mesAnterior(mesActual));
  const cada = BONOS.regularidad.cadaMeses;
  return { meses, visitoEsteMes, faltanMeses: cada - (meses % cada) };
}
