import path from 'node:path';
import express from 'express';
import { pool } from './db/pool.js';
import { cabecerasSeguridad, exigirJson, manejarErrores } from './http/middleware.js';
import { rutasCliente } from './http/rutas-cliente.js';
import { rutasStaff } from './http/rutas-staff.js';
import { moduloNavegador } from './reglas/navegador.js';
import { versionActual } from './services/programa.js';

const raiz = path.join(import.meta.dirname, '..');

export function crearApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(cabecerasSeguridad);

  // Health check del despliegue: el proceso responde y la base acepta consultas.
  app.get('/health', async (req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  app.use('/api', exigirJson, express.json({ limit: '10kb' }), (req, res, next) => {
    req.body ??= {}; // Express 5 deja req.body sin definir cuando no hay cuerpo.
    next();
  });
  app.use('/api/cliente', rutasCliente);
  app.use('/api/staff', rutasStaff);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));

  // Reglas vigentes para el navegador: se generan con las que definió la plataforma (no es el archivo estático).
  app.get('/shared/reglas.js', (req, res) => {
    const etag = `"${versionActual().huella}"`;
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    res.set({ 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', ETag: etag }).send(moduloNavegador());
  });

  // Módulos compartidos con el navegador (cálculos, RUT, formato).
  app.use('/shared', express.static(path.join(raiz, 'src', 'shared')));
  app.use(express.static(path.join(raiz, 'public'), { extensions: ['html'] }));

  app.use(manejarErrores);
  return app;
}
