import { HttpError } from './validation.js';
// Only trust these headers behind the Sites dispatcher, which supplies identity.
export function identity(request, env) {
  const id = request.headers.get('oai-authenticated-user-id');
  const email = request.headers.get('oai-authenticated-user-email');
  const allowed = (env.ADMIN_EMAILS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
  return { signedIn: Boolean(id && email), admin: Boolean(id && email && allowed.includes(email.toLowerCase())) };
}
export function requireAdmin(request, env) {
  const user = identity(request, env);
  if (!user.signedIn) throw new HttpError(401, 'Inicia sesión para administrar la carta.');
  if (!user.admin) throw new HttpError(403, 'Tu cuenta no tiene permisos de administrador.');
}
export function requireSameOrigin(request) {
  if (request.headers.get('origin') !== new URL(request.url).origin || request.headers.get('sec-fetch-site') === 'cross-site') {
    throw new HttpError(403, 'La solicitud debe realizarse desde esta carta.');
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new HttpError(415, 'Envía los datos como JSON.');
}
