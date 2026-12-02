// API del portal de clientes: /api/cliente
import { Router } from 'express';
import { autenticarCliente, cerrarSesion, crearSesion } from '../services/auth.js';
import { estadoSincronizado, registrarCliente } from '../services/clientes.js';
import { borrarCookieSesion, COOKIES, fijarCookieSesion, leerCookie, requiereCliente } from './middleware.js';

export const rutasCliente = Router();

rutasCliente.post('/registro', async (req, res) => {
  const clienteId = await registrarCliente(req.body);
  fijarCookieSesion(res, 'cliente', await crearSesion('cliente', clienteId));
  res.status(201).json(await estadoSincronizado(clienteId));
});

rutasCliente.post('/login', async (req, res) => {
  const clienteId = await autenticarCliente(req.body.rut, req.body.pin);
  fijarCookieSesion(res, 'cliente', await crearSesion('cliente', clienteId));
  res.json(await estadoSincronizado(clienteId));
});

rutasCliente.post('/logout', async (req, res) => {
  await cerrarSesion(leerCookie(req, COOKIES.cliente));
  borrarCookieSesion(res, 'cliente');
  res.status(204).end();
});

rutasCliente.get('/estado', requiereCliente, async (req, res) => {
  res.json(await estadoSincronizado(req.clienteId));
});
