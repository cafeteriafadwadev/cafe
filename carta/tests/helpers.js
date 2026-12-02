import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { openLocalDatabase } from '../db/local.js';

export const app = createApp({ menuTemplate: readFileSync(new URL('../scripts/menu-template.html', import.meta.url), 'utf8'), interludioTemplate: readFileSync(new URL('../scripts/interludio-template.html', import.meta.url), 'utf8'), adminTemplate: readFileSync(new URL('../admin.html', import.meta.url), 'utf8') });
export const testPassword = 'Cafe-prueba-segura-2026';
export const setupSecret = 'setup-test-only-secret-not-for-production-12345';
export async function fixture({ initialize = true } = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'fadwa-test-'));
  const filename = join(folder, 'menu.sqlite');
  let db = openLocalDatabase(filename);
  let sessionCookie = '';
  const env = { DB: db, ADMIN_SETUP_TOKEN: setupSecret };
  const f = {
    env,
    headers() { return sessionCookie ? { cookie: sessionCookie } : {}; },
    useSession(response) { sessionCookie = response.headers.get('set-cookie').split(';')[0]; return sessionCookie; },
    async request(path, method = 'GET', body, headers = this.headers()) {
      return app.fetch(new Request(`https://cafe.test${path}`, { method,
        headers: { ...(method !== 'GET' ? { origin: 'https://cafe.test', 'content-type': 'application/json' } : {}), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), env);
    },
    reopen() { db.close(); db = openLocalDatabase(filename); env.DB = db; },
    close() { db.close(); rmSync(folder, { recursive: true, force: true }); },
  };
  if (initialize) {
    try {
      const response = await f.request('/api/auth/setup', 'POST', { username: 'admin', password: testPassword, setupToken: setupSecret });
      assert.equal(response.status, 201);
      f.useSession(response);
    } catch (error) { f.close(); throw error; }
  }
  return f;
}
