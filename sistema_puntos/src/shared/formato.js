// Formatos de presentación (es-CL). Compartido con el navegador.
import { ZONA_HORARIA } from './reglas.js';

const clp = new Intl.NumberFormat('es-CL', {
  style: 'currency',
  currency: 'CLP',
  maximumFractionDigits: 0,
});
const numero = new Intl.NumberFormat('es-CL');
// La zona horaria la define la plataforma y puede cambiar: los formateadores se arman por zona.
const porZona = new Map();
function formateador(clave, opciones) {
  const k = `${clave}|${ZONA_HORARIA}`;
  if (!porZona.has(k)) porZona.set(k, new Intl.DateTimeFormat('es-CL', { ...opciones, timeZone: ZONA_HORARIA }));
  return porZona.get(k);
}
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export const formatoClp = (monto) => clp.format(monto);
export const formatoNumero = (n) => numero.format(n);
export const formatoFecha = (valor) => formateador('fecha', { dateStyle: 'medium' }).format(new Date(valor));
export const formatoFechaHora = (valor) => formateador('fechaHora', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(valor));
export const formatoMultiplicador = (m) => `${numero.format(m)}x`;

/** Fecha sin hora ("1990-05-10" → "10 de mayo"), sin pasar por Date para evitar corrimientos de zona horaria. */
export function formatoDiaMes(isoFecha) {
  const [, mes, dia] = isoFecha.split('-').map(Number);
  return `${dia} de ${MESES[mes - 1]}`;
}

/** "2026-09" → "septiembre 2026" */
export function formatoMes(claveMes) {
  const [anio, mes] = claveMes.split('-').map(Number);
  return `${MESES[mes - 1]} ${anio}`;
}
