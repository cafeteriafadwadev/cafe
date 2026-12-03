// API del panel de caja y administración: /api/staff
import { Router } from 'express';
import { autenticarStaff, cerrarSesion, crearSesion } from '../services/auth.js';
import { cambiarPin, estadoSincronizado, idPorRut, registrarCliente } from '../services/clientes.js';
import { registrarCompra } from '../services/compras.js';
import { ajustarPuntos, canjearRecompensa, usarCupon } from '../services/canjes.js';
import { obtenerEstadisticas } from '../services/estadisticas.js';
import { enviarPromocion } from '../services/promociones.js';
import { estadoPrograma } from '../services/programa.js';
import {
  crearRecompensa,
  editarRecompensa,
  eliminarRecompensa,
  listarRecompensas,
  restaurarRecompensa,
} from '../services/recompensas.js';
import { cambiarEstadoUsuario, crearUsuario, listarUsuarios, obtenerUsuarioActivo } from '../services/usuarios.js';
import { pool } from '../db/pool.js';
import {
  borrarCookieSesion,
  COOKIES,
  fijarCookieSesion,
  idParam,
  leerCookie,
  requiereStaff,
} from './middleware.js';

export const rutasStaff = Router();
const soloAdmin = requiereStaff('admin');

// ---------------------------------------------------------------- Sesión

rutasStaff.post('/login', async (req, res) => {
  const usuarioId = await autenticarStaff(req.body.usuario, req.body.password);
  fijarCookieSesion(res, 'staff', await crearSesion('staff', usuarioId));
  res.json(await obtenerUsuarioActivo(usuarioId));
});

rutasStaff.post('/logout', async (req, res) => {
  await cerrarSesion(leerCookie(req, COOKIES.staff));
  borrarCookieSesion(res, 'staff');
  res.status(204).end();
});

rutasStaff.get('/yo', requiereStaff(), (req, res) => res.json(req.usuario));

/** De dónde vienen las reglas que se están aplicando (plataforma, copia guardada o iniciales) y su versión. */
rutasStaff.get('/programa', requiereStaff(), (req, res) => res.json(estadoPrograma()));

// ---------------------------------------------------------------- Atención de clientes

rutasStaff.get('/clientes', requiereStaff(), async (req, res) => {
  res.json(await estadoSincronizado(await idPorRut(pool, req.query.rut)));
});

rutasStaff.post('/clientes', requiereStaff(), async (req, res) => {
  res.status(201).json(await estadoSincronizado(await registrarCliente(req.body)));
});

rutasStaff.post('/clientes/:id/compras', requiereStaff(), async (req, res) => {
  res.status(201).json(
    await registrarCompra({
      clienteId: idParam(req.params.id),
      monto: req.body.monto,
      descuentoId: req.body.descuentoId == null ? undefined : idParam(req.body.descuentoId),
      usuarioId: req.usuario.id,
    }),
  );
});

rutasStaff.post('/clientes/:id/promocion', requiereStaff(), async (req, res) => {
  res.status(201).json(await enviarPromocion({ clienteId: idParam(req.params.id) }));
});

rutasStaff.post('/clientes/:id/canjes', requiereStaff(), async (req, res) => {
  res.status(201).json(
    await canjearRecompensa({
      clienteId: idParam(req.params.id),
      recompensaId: idParam(req.body.recompensaId),
      puntosEsperados: req.body.puntos,
      usuarioId: req.usuario.id,
    }),
  );
});

rutasStaff.post('/clientes/:id/cupones/:cuponId/usar', requiereStaff(), async (req, res) => {
  res.json(
    await usarCupon({
      clienteId: idParam(req.params.id),
      cuponId: idParam(req.params.cuponId),
      usuarioId: req.usuario.id,
    }),
  );
});

/** El cliente escribe su nuevo PIN en caja (p. ej. si lo olvidó), previa verificación de identidad. */
rutasStaff.post('/clientes/:id/pin', requiereStaff(), async (req, res) => {
  await cambiarPin(idParam(req.params.id), req.body.pin);
  res.status(204).end();
});

rutasStaff.post('/clientes/:id/ajustes', soloAdmin, async (req, res) => {
  res.status(201).json(
    await ajustarPuntos({
      clienteId: idParam(req.params.id),
      puntos: req.body.puntos,
      motivo: req.body.motivo,
      usuarioId: req.usuario.id,
    }),
  );
});

// ---------------------------------------------------------------- Administración

rutasStaff.get('/admin/estadisticas', soloAdmin, async (req, res) => {
  res.json(await obtenerEstadisticas());
});

rutasStaff.get('/admin/usuarios', soloAdmin, async (req, res) => {
  res.json(await listarUsuarios());
});

rutasStaff.post('/admin/usuarios', soloAdmin, async (req, res) => {
  res.status(201).json(await crearUsuario(req.body));
});

rutasStaff.patch('/admin/usuarios/:id', soloAdmin, async (req, res) => {
  res.json(await cambiarEstadoUsuario({ id: idParam(req.params.id), activo: req.body.activo, solicitanteId: req.usuario.id }));
});

rutasStaff.get('/admin/recompensas', soloAdmin, async (req, res) => {
  res.json(await listarRecompensas());
});

rutasStaff.post('/admin/recompensas', soloAdmin, async (req, res) => {
  res.status(201).json(await crearRecompensa(req.body));
});

rutasStaff.patch('/admin/recompensas/:id', soloAdmin, async (req, res) => {
  res.json(await editarRecompensa({ ...req.body, id: idParam(req.params.id) }));
});

rutasStaff.delete('/admin/recompensas/:id', soloAdmin, async (req, res) => {
  await eliminarRecompensa(idParam(req.params.id));
  res.status(204).end();
});

rutasStaff.post('/admin/recompensas/:id/restaurar', soloAdmin, async (req, res) => {
  res.json(await restaurarRecompensa(idParam(req.params.id)));
});
