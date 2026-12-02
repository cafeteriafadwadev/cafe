// Utilidades para el RUT chileno (validación módulo 11). Compartido con el navegador.

/** Deja solo dígitos y K, en mayúscula: "12.345.678-k" → "12345678K". */
export function limpiarRut(valor) {
  return String(valor ?? '')
    .replace(/[^0-9kK]/g, '')
    .toUpperCase();
}

/** Dígito verificador para el cuerpo numérico de un RUT. */
export function calcularDv(cuerpo) {
  let suma = 0;
  let factor = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const resto = 11 - (suma % 11);
  if (resto === 11) return '0';
  if (resto === 10) return 'K';
  return String(resto);
}

/** Forma canónica "12345678-5" que se guarda en la base de datos, o null si el RUT no es válido. */
export function normalizarRut(valor) {
  const limpio = limpiarRut(valor).replace(/^0+/, '');
  if (!/^\d{6,8}[\dK]$/.test(limpio)) return null;
  const cuerpo = limpio.slice(0, -1);
  const dv = limpio.slice(-1);
  return calcularDv(cuerpo) === dv ? `${cuerpo}-${dv}` : null;
}

export function esRutValido(valor) {
  return normalizarRut(valor) !== null;
}

/** Formato de lectura "12.345.678-5". Acepta RUT parciales para formatear mientras se escribe. */
export function formatearRut(valor) {
  const limpio = limpiarRut(valor);
  if (limpio.length < 2) return limpio;
  const cuerpo = limpio.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${cuerpo}-${limpio.slice(-1)}`;
}
