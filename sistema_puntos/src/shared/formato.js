// Formatos de presentación (es-CL). Compartido con el navegador.
import { ZONA_HORARIA } from './reglas.js';

const clp = new Intl.NumberFormat('es-CL', {
  style: 'currency',
  currency: 'CLP',
  maximumFractionDigits: 0,
});
const numero = new Intl.NumberFormat('es-CL');
const fecha = new Intl.DateTimeFormat('es-CL', { dateStyle: 'medium', timeZone: ZONA_HORARIA });
const fechaHora = new Intl.DateTimeFormat('es-CL', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: ZONA_HORARIA,
});
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export const formatoClp = (monto) => clp.format(monto);
export const formatoNumero = (n) => numero.format(n);
export const formatoFecha = (valor) => fecha.format(new Date(valor));
export const formatoFechaHora = (valor) => fechaHora.format(new Date(valor));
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
