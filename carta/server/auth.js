import { authRepository } from '../db/auth-repository.js';
import { HttpError } from './validation.js';
import { digest, hashPassword, passwordValue, randomToken, sameSecret, usernameValue, verifyPassword } from './credentials.js';

const SESSION_SECONDS = 8 * 60 * 60;
const now = () => Math.floor(Date.now() / 1000);
const cookieName = request => new URL(request.url).protocol === 'https:' ? '__Host-fadwa_session' : 'fadwa_session';
function cookie(request, token, maxAge = SESSION_SECONDS) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${cookieName(request)}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}
function tokenFrom(request) {
  const name = cookieName(request);
  const matches = (request.headers.get('cookie') || '').split(';').map(part => part.trim()).filter(part => part.startsWith(`${name}=`));
  if (matches.length !== 1) return null;
  const token = matches[0].slice(name.length + 1);
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}
function isLocalSetup(request, env) {
  return env.LOCAL_SETUP === true && ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(request.url).hostname);
}
function authJSON(body, status = 200, setCookie) {
  return Response.json(body, { status, headers: {
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    ...(setCookie ? { 'Set-Cookie': setCookie } : {}),
  } });
}
export async function identity(request, env) {
  const token = tokenFrom(request);
  const user = token ? await authRepository(env.DB).session(await digest(token), now()) : null;
  return user ? { signedIn: true, admin: true, username: user.username, user } : { signedIn: false, admin: false };
}
export async function requireAdmin(request, env) {
  const session = await identity(request, env);
  if (!session.admin) throw new HttpError(401, 'Tu sesión no está activa. Inicia sesión con tu usuario y contraseña.');
  return session.user;
}
export function requireSameOrigin(request) {
  if (request.headers.get('origin') !== new URL(request.url).origin || request.headers.get('sec-fetch-site') === 'cross-site') {
    throw new HttpError(403, 'La solicitud debe realizarse desde esta carta.');
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new HttpError(415, 'Envía los datos como JSON.');
}
async function limitAttempts(request, repo, accountKey) {
  const timestamp = now();
  await repo.cleanupAttempts(timestamp);
  // Cloudflare sets CF-Connecting-IP. Locally all attempts share the loopback bucket.
  const ip = request.headers.get('cf-connecting-ip') || 'local-or-unknown';
  const network = await repo.attempt(await digest(`network:${ip}`), timestamp, 900);
  if (network.attempts > 30) throw new HttpError(429, 'Demasiados intentos. Espera 15 minutos antes de volver a intentarlo.');
  const account = await repo.attempt(await digest(`account:${accountKey}`), timestamp, 900);
  if (account.attempts > 10) throw new HttpError(429, 'Demasiados intentos. Espera 15 minutos antes de volver a intentarlo.');
}
async function startSession(request, repo, user, status = 200) {
  const token = randomToken();
  const previous = tokenFrom(request);
  await repo.startSession(await digest(token), user, now() + SESSION_SECONDS, now(), previous ? await digest(previous) : null);
  return authJSON({ signedIn: true, admin: true, username: user.username }, status, cookie(request, token));
}

export async function handleAuth(request, env, readJSON) {
  const path = new URL(request.url).pathname;
  const repo = authRepository(env.DB);
  if (path === '/api/session' && request.method === 'GET') {
    const session = await identity(request, env);
    const needsSetup = await repo.needsSetup();
    const localSetup = isLocalSetup(request, env);
    return authJSON({ signedIn: session.signedIn, admin: session.admin, username: session.username,
      needsSetup, setupRequiresToken: !localSetup,
      setupAvailable: needsSetup && (localSetup || Boolean(env.ADMIN_SETUP_TOKEN && env.ADMIN_SETUP_TOKEN.length >= 32)),
    });
  }
  if (request.method !== 'POST') throw new HttpError(405, 'Método no permitido.');
  requireSameOrigin(request);
  const body = await readJSON(request);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Formulario no válido.');
  if (path === '/api/auth/logout') {
    const token = tokenFrom(request);
    if (token) await repo.endSession(await digest(token));
    return authJSON({ signedIn: false, admin: false }, 200, cookie(request, '', 0));
  }
  if (path === '/api/auth/setup') {
    if (!await repo.needsSetup()) throw new HttpError(409, 'La cuenta administradora ya está configurada. Inicia sesión.');
    await limitAttempts(request, repo, 'initial-setup');
    if (!isLocalSetup(request, env)) {
      if (!env.ADMIN_SETUP_TOKEN || env.ADMIN_SETUP_TOKEN.length < 32) throw new HttpError(403, 'La configuración inicial no está habilitada en este servidor.');
      if (typeof body.setupToken !== 'string' || !await sameSecret(body.setupToken, env.ADMIN_SETUP_TOKEN)) throw new HttpError(403, 'La clave de configuración no es válida.');
    }
    const username = usernameValue(body.username);
    const password = passwordValue(body.password, true);
    const user = await repo.createFirstAdmin(username, await hashPassword(password), now());
    if (!user) throw new HttpError(409, 'La cuenta administradora ya está configurada. Inicia sesión.');
    return startSession(request, repo, user, 201);
  }
  if (path === '/api/auth/login') {
    const username = usernameValue(body.username);
    const password = passwordValue(body.password);
    await limitAttempts(request, repo, username);
    const user = await repo.findUser(username);
    const valid = await verifyPassword(password, user?.password_hash);
    if (!valid || !user || user.active !== 1) throw new HttpError(401, 'Usuario o contraseña incorrectos.');
    return startSession(request, repo, user);
  }
  if (path === '/api/auth/password') {
    const sessionUser = await requireAdmin(request, env);
    await limitAttempts(request, repo, sessionUser.username);
    const current = passwordValue(body.currentPassword);
    const next = passwordValue(body.newPassword, true);
    const user = await repo.findUser(sessionUser.username);
    if (!user || !await verifyPassword(current, user.password_hash)) throw new HttpError(400, 'La contraseña actual no es correcta.');
    if (!await repo.changePassword(user.id, sessionUser.credential_version, await hashPassword(next))) {
      throw new HttpError(409, 'Las credenciales cambiaron en otra sesión. Vuelve a iniciar sesión.');
    }
    return authJSON({ signedIn: false, admin: false }, 200, cookie(request, '', 0));
  }
  throw new HttpError(404, 'Ruta no encontrada.');
}
