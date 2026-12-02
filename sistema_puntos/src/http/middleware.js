import { config } from '../config.js';
import { ErrorNegocio } from '../errores.js';
import { leerSesion } from '../services/auth.js';
import { obtenerUsuarioActivo } from '../services/usuarios.js';

export const COOKIES = { staff: 'sp_staff', cliente: 'sp_cliente' };

export function leerCookie(req, nombre) {
  for (const parte of (req.headers.cookie ?? '').split(';')) {
    const [clave, ...valor] = parte.trim().split('=');
    if (clave === nombre) return decodeURIComponent(valor.join('='));
  }
  return null;
}

export function fijarCookieSesion(res, tipo, { token, expira }) {
  res.cookie(COOKIES[tipo], token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.produccion,
    expires: expira,
    path: '/',
  });
}

export function borrarCookieSesion(res, tipo) {
  res.clearCookie(COOKIES[tipo], { path: '/' });
}

/** Exige sesión de personal; con `roles` además restringe por rol. Deja el usuario en req.usuario. */
export function requiereStaff(...roles) {
  return async (req, res, next) => {
    const id = await leerSesion('staff', leerCookie(req, COOKIES.staff));
    const usuario = id && (await obtenerUsuarioActivo(id));
    if (!usuario) return res.status(401).json({ error: 'Tu sesión expiró; vuelve a iniciar sesión' });
    if (roles.length > 0 && !roles.includes(usuario.rol)) {
      return res.status(403).json({ error: 'No tienes permiso para esta acción' });
    }
    req.usuario = usuario;
    next();
  };
}

/** Exige sesión de cliente. Deja el id en req.clienteId. */
export async function requiereCliente(req, res, next) {
  const id = await leerSesion('cliente', leerCookie(req, COOKIES.cliente));
  if (!id) return res.status(401).json({ error: 'Tu sesión expiró; vuelve a iniciar sesión' });
  req.clienteId = id;
  next();
}

/**
 * Las peticiones que modifican datos deben ser JSON. Un formulario de otro sitio no puede enviar
 * application/json sin preflight CORS, así que esto (junto a SameSite=Lax) bloquea CSRF.
 */
export function exigirJson(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.is('application/json')) return next();
  res.status(415).json({ error: 'Se esperaba un cuerpo JSON' });
}

export function cabecerasSeguridad(req, res, next) {
  res.set({
    'Content-Security-Policy':
      "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
  });
  next();
}

export function idParam(valor) {
  const id = Number(valor);
  if (!Number.isSafeInteger(id) || id <= 0) throw new ErrorNegocio('Identificador inválido', 404);
  return id;
}

export function manejarErrores(error, req, res, _next) {
  if (error instanceof ErrorNegocio) return res.status(error.status).json({ error: error.message });
  // Errores de Express/body-parser (JSON mal formado, cuerpo demasiado grande…)
  if (error.status >= 400 && error.status < 500) return res.status(error.status).json({ error: 'Solicitud inválida' });
  console.error(error);
  res.status(500).json({ error: 'Ocurrió un error inesperado. Intenta de nuevo.' });
}
