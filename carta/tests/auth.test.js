import test from 'node:test';
import assert from 'node:assert/strict';
import { app, fixture, setupSecret, testPassword } from './helpers.js';
import { authRepository } from '../db/auth-repository.js';
import { digest } from '../server/credentials.js';

const credentials = { username: 'admin', password: testPassword };

test('first administrator requires setup authority; secrets are hashed and registration closes', async () => {
  const f = await fixture({ initialize: false });
  try {
    let session = await (await f.request('/api/session')).json();
    assert.equal(session.needsSetup, true);
    assert.equal(session.setupRequiresToken, true);
    assert.equal((await f.request('/api/auth/setup', 'POST', credentials)).status, 403);
    f.env.LOCAL_SETUP = true; // A remote origin must not gain the loopback exception.
    assert.equal((await f.request('/api/auth/setup', 'POST', credentials)).status, 403);
    const response = await f.request('/api/auth/setup', 'POST', { ...credentials, setupToken: setupSecret });
    assert.equal(response.status, 201);
    const setCookie = response.headers.get('set-cookie');
    assert.match(setCookie, /^__Host-fadwa_session=/);
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Max-Age=28800', 'Path=/']) assert.ok(setCookie.includes(flag));
    f.useSession(response);
    const user = await f.env.DB.prepare('SELECT * FROM admin_users').first();
    assert.match(user.password_hash, /^\$2[aby]\$12\$/);
    assert.notEqual(user.password_hash, testPassword);
    const storedSession = await f.env.DB.prepare('SELECT * FROM admin_sessions').first();
    assert.notEqual(storedSession.token_hash, setCookie.split(';')[0].split('=')[1]);
    assert.equal((await f.request('/api/auth/setup', 'POST', { ...credentials, setupToken: setupSecret })).status, 409);
    f.reopen();
    session = await (await f.request('/api/session')).json();
    assert.equal(session.admin, true);
    assert.equal(session.needsSetup, false);
    assert.equal(session.username, 'admin');
    assert.ok(!JSON.stringify(session).includes(user.password_hash));
    assert.ok(!JSON.stringify(session).includes(storedSession.token_hash));
    assert.ok(!Object.hasOwn(session, 'user'));
  } finally { f.close(); }
});

test('login, logout, rotation and session expiry are enforced by the database', async () => {
  const f = await fixture();
  try {
    const oldHeaders = f.headers();
    assert.equal((await f.request('/api/auth/login', 'POST', { ...credentials, password: 'incorrect-password' }, {})).status, 401);
    const unknown = await f.request('/api/auth/login', 'POST', { ...credentials, username: 'unknown' }, {});
    assert.equal(unknown.status, 401);
    assert.equal((await unknown.json()).error, 'Usuario o contraseña incorrectos.');
    const loggedIn = await f.request('/api/auth/login', 'POST', { ...credentials, username: '  ADMIN  ' });
    assert.equal(loggedIn.status, 200);
    f.useSession(loggedIn);
    assert.notDeepEqual(f.headers(), oldHeaders);
    assert.equal((await f.request('/api/admin/menu', 'GET', undefined, oldHeaders)).status, 401);
    const activeHeaders = f.headers();
    const logout = await f.request('/api/auth/logout', 'POST', {});
    assert.equal(logout.status, 200);
    assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
    assert.equal((await f.request('/api/admin/menu', 'GET', undefined, activeHeaders)).status, 401);
    f.reopen();
    const again = await f.request('/api/auth/login', 'POST', credentials, {});
    assert.equal(again.status, 200);
    f.useSession(again);
    assert.equal((await f.request('/api/admin/menu')).status, 200);
    await f.env.DB.prepare('UPDATE admin_sessions SET expires_at=0').run();
    assert.equal((await f.request('/api/admin/menu')).status, 401);
    const forged = { cookie: `__Host-fadwa_session=${'a'.repeat(64)}`, 'oai-authenticated-user-id': 'owner', 'oai-authenticated-user-email': 'mjsalmanb@gmail.com' };
    assert.equal((await f.request('/api/admin/menu', 'GET', undefined, forged)).status, 401);
  } finally { f.close(); }
});

test('password change requires old password and invalidates every existing session', async () => {
  const f = await fixture();
  try {
    const first = f.headers();
    const login = await f.request('/api/auth/login', 'POST', credentials, {});
    f.useSession(login);
    const second = f.headers();
    const next = 'Otra-clave-segura-2026';
    assert.equal((await f.request('/api/auth/password', 'POST', { currentPassword: 'not-correct', newPassword: next })).status, 400);
    assert.equal((await f.request('/api/auth/password', 'POST', { currentPassword: testPassword, newPassword: next })).status, 200);
    for (const headers of [first, second]) assert.equal((await f.request('/api/admin/menu', 'GET', undefined, headers)).status, 401);
    assert.equal((await f.request('/api/auth/login', 'POST', credentials, {})).status, 401);
    assert.equal((await f.request('/api/auth/login', 'POST', { ...credentials, password: next }, {})).status, 200);
  } finally { f.close(); }
});

test('auth enforces same-origin JSON requests, password bounds and disabled-account access', async () => {
  const f = await fixture({ initialize: false });
  try {
    for (const password of ['short', 'a'.repeat(73), 'ñ'.repeat(37), '', null]) {
      assert.equal((await f.request('/api/auth/setup', 'POST', { ...credentials, password, setupToken: setupSecret })).status, 400);
    }
    const created = await f.request('/api/auth/setup', 'POST', { ...credentials, setupToken: setupSecret });
    assert.equal(created.status, 201);
    f.useSession(created);
    for (const path of ['/api/auth/login', '/api/auth/logout', '/api/auth/password', '/api/auth/setup']) {
      assert.equal((await f.request(path, 'POST', credentials, { ...f.headers(), origin: 'https://other.test' })).status, 403);
      assert.equal((await f.request(path, 'POST', credentials, { ...f.headers(), 'content-type': 'text/plain' })).status, 415);
      assert.equal((await f.request(path)).status, 405);
    }
    await f.env.DB.prepare('UPDATE admin_users SET active=0').run();
    assert.equal((await f.request('/api/auth/login', 'POST', credentials, {})).status, 401);
    assert.equal((await f.request('/api/session')).status, 200);
    assert.equal((await (await f.request('/api/session')).json()).admin, false);
  } finally { f.close(); }
});

test('database-backed attempt limits survive reconnects and expire', async () => {
  const f = await fixture();
  try {
    const timestamp = Math.floor(Date.now() / 1000);
    const repo = authRepository(f.env.DB);
    const key = await digest('account:admin');
    await Promise.all(Array.from({ length: 10 }, () => repo.attempt(key, timestamp, 900)));
    f.reopen();
    assert.equal((await f.request('/api/auth/login', 'POST', credentials, {})).status, 429);
    await f.env.DB.prepare('UPDATE auth_attempts SET expires_at=0').run();
    assert.equal((await f.request('/api/auth/login', 'POST', credentials, {})).status, 200);
  } finally { f.close(); }
});

test('setup fails closed without a server secret; only explicit loopback development can initialize directly', async () => {
  const f = await fixture({ initialize: false });
  try {
    delete f.env.ADMIN_SETUP_TOKEN;
    assert.equal((await (await f.request('/api/session')).json()).setupAvailable, false);
    assert.equal((await f.request('/api/auth/setup', 'POST', credentials)).status, 403);
    f.env.LOCAL_SETUP = true;
    const response = await app.fetch(new Request('http://127.0.0.1:4173/api/auth/setup', {
      method: 'POST', headers: { origin: 'http://127.0.0.1:4173', 'content-type': 'application/json' }, body: JSON.stringify(credentials),
    }), f.env);
    assert.equal(response.status, 201);
    assert.match(response.headers.get('set-cookie'), /^fadwa_session=/);
  } finally { f.close(); }
});

test('concurrent setup creates only one administrator', async () => {
  const f = await fixture({ initialize: false });
  try {
    const responses = await Promise.all(['admin1', 'admin2'].map(username => f.request('/api/auth/setup', 'POST', { username, password: testPassword, setupToken: setupSecret })));
    assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
    assert.equal((await f.env.DB.prepare('SELECT count(*) AS total FROM admin_users').first()).total, 1);
  } finally { f.close(); }
});
