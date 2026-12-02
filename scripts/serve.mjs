import { createServer, loadEnv } from 'vite';
import { mkdir } from 'node:fs/promises';
import { openLocalDatabase } from '../db/local.js';
await mkdir('.data', { recursive: true });
const db = openLocalDatabase('.data/menu.sqlite');
const localEnv = loadEnv('development', process.cwd(), '');
const server = await createServer({
  plugins: [{
    name: 'fadwa-local-api',
    configureServer(vite) {
      vite.middlewares.use(async (req, res, next) => {
        // Bind and validate loopback hosts: first-account setup is local-only.
        const hostname = new URL(`http://${req.headers.host}`).hostname;
        if (!['127.0.0.1', 'localhost', '[::1]'].includes(hostname)) {
          res.writeHead(403); res.end('Host no permitido'); return;
        }
        const path = new URL(req.url, 'http://127.0.0.1:4173').pathname;
        if (!path.startsWith('/api/') && !['/admin', '/admin.html', '/carta', '/carta.html', '/interludio', '/interludio.html'].includes(path)) return next();
        try {
          const chunks = [];
          let bytes = 0;
          for await (const chunk of req) {
            bytes += chunk.length;
            if (bytes > 20000) { res.writeHead(413); res.end('Formulario demasiado grande'); return; }
            chunks.push(chunk);
          }
          const request = new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers,
            ...(!['GET', 'HEAD'].includes(req.method) ? { body: Buffer.concat(chunks) } : {}) });
          const { default: app } = await vite.ssrLoadModule('/server/worker.js');
          const response = await app.fetch(request, { DB: db, LOCAL_SETUP: true, ADMIN_SETUP_TOKEN: localEnv.ADMIN_SETUP_TOKEN });
          res.writeHead(response.status, Object.fromEntries(response.headers));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (error) { vite.ssrFixStacktrace(error); next(error); }
      });
    },
  }],
});
await server.listen();
console.log('Local: http://127.0.0.1:4173/carta.html');
console.log('Administración local: http://127.0.0.1:4173/admin');
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await server.close(); db.close(); process.exit(0); });
