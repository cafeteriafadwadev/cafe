import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createApp } from './app.js';
import { openLocalDatabase } from '../db/local.js';

const root = resolve(import.meta.dirname, '..');
const dataDirectory = process.env.DATA_DIRECTORY || process.env.RAILWAY_VOLUME_MOUNT_PATH || resolve(root, '.data');
await mkdir(dataDirectory, { recursive: true });
const db = openLocalDatabase(resolve(dataDirectory, 'menu.sqlite'));
const app = createApp({
  menuTemplate: await readFile(resolve(root, 'scripts/menu-template.html'), 'utf8'),
  interludioTemplate: await readFile(resolve(root, 'scripts/interludio-template.html'), 'utf8'),
  adminTemplate: await readFile(resolve(root, 'admin.html'), 'utf8'),
});
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const assets = { async fetch(request) {
  const path = decodeURIComponent(new URL(request.url).pathname);
  let file;
  if (path === '/' || path === '/index.html') file = 'index.html';
  else if (['/carta.css', '/carta.js', '/interludio.css', '/interludio.js', '/admin.js', '/shared/render.js'].includes(path)) file = path.slice(1);
  else if (/^\/img\/[a-zA-Z0-9_./-]+$/.test(path) && !path.includes('..')) file = path.slice(1);
  else if (/^\/[a-zA-Z0-9_.-]+$/.test(path)) file = `public${path}`;
  if (!file || !['GET', 'HEAD'].includes(request.method)) return new Response('No encontrado', { status: 404 });
  try {
    const body = await readFile(resolve(root, file));
    const extension = file.slice(file.lastIndexOf('.'));
    return new Response(request.method === 'HEAD' ? null : body, { headers: { 'Content-Type': types[extension] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' } });
  } catch { return new Response('No encontrado', { status: 404 }); }
} };
const server = createServer(async (req, res) => {
  try {
    if (req.url === '/health') { await db.prepare('SELECT 1').first(); res.writeHead(200); res.end('ok'); return; }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 20000) { res.writeHead(413); res.end('Formulario demasiado grande'); return; }
      chunks.push(chunk);
    }
    const protocol = process.env.RAILWAY_ENVIRONMENT_ID ? 'https' : 'http';
    const headers = new Headers(req.headers);
    headers.delete('cf-connecting-ip');
    const request = new Request(`${protocol}://${req.headers.host}${req.url}`, {
      method: req.method, headers,
      ...(!['GET', 'HEAD'].includes(req.method) ? { body: Buffer.concat(chunks) } : {}),
    });
    const response = await app.fetch(request, { DB: db, ADMIN_SETUP_TOKEN: process.env.ADMIN_SETUP_TOKEN, ASSETS: assets });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) { console.error(error); res.writeHead(500); res.end('Error del servidor'); }
});
server.listen(Number(process.env.PORT || 3000), '0.0.0.0');
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(() => { db.close(); process.exit(0); }));
