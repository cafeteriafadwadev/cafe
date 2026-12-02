import { ErrorNegocio } from '../errores.js';
import { normalizarRut } from '../shared/rut.js';

export function rutValido(valor, campo = 'RUT') {
  const rut = normalizarRut(valor);
  if (!rut) throw new ErrorNegocio(`${campo} inválido`);
  return rut;
}

export function texto(valor, campo, { requerido = false, max = 100 } = {}) {
  const limpio = typeof valor === 'string' ? valor.trim() : '';
  if (!limpio) {
    if (requerido) throw new ErrorNegocio(`Falta ${campo}`);
    return null;
  }
  if (limpio.length > max) throw new ErrorNegocio(`${campo} no puede superar ${max} caracteres`);
  return limpio;
}

export function emailOpcional(valor) {
  const email = texto(valor, 'el email', { max: 254 });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ErrorNegocio('Email inválido');
  return email?.toLowerCase() ?? null;
}

export function fechaNacimientoOpcional(valor, ahora = new Date()) {
  if (!valor) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  const fecha = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  // El round-trip descarta fechas imposibles como 2026-02-30.
  if (!fecha || fecha.toISOString().slice(0, 10) !== valor) throw new ErrorNegocio('Fecha de nacimiento inválida');
  const edad = ahora.getUTCFullYear() - fecha.getUTCFullYear();
  if (fecha > ahora || edad > 120) throw new ErrorNegocio('Fecha de nacimiento fuera de rango');
  return valor;
}

/** PIN de 4 dígitos, sin secuencias triviales (0000, 1234, 4321…). */
export function pinValido(valor) {
  const pin = String(valor ?? '');
  if (!/^\d{4}$/.test(pin)) throw new ErrorNegocio('El PIN debe tener 4 dígitos');
  const d = [...pin].map(Number);
  const paso = d[1] - d[0];
  const esSecuencia = [0, 1, -1].includes(paso) && d.every((x, i) => i === 0 || x - d[i - 1] === paso);
  if (esSecuencia) throw new ErrorNegocio('Ese PIN es muy fácil de adivinar; elige otro');
  return pin;
}

export function passwordValida(valor) {
  const password = String(valor ?? '');
  if (password.length < 8) throw new ErrorNegocio('La contraseña debe tener al menos 8 caracteres');
  if (password.length > 72) throw new ErrorNegocio('La contraseña no puede superar 72 caracteres');
  return password;
}

export function enteroPositivo(valor, campo) {
  const n = Number(valor);
  if (!Number.isSafeInteger(n) || n <= 0) throw new ErrorNegocio(`${campo} inválido`);
  return n;
}
