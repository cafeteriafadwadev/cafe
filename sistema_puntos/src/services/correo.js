import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { ErrorNegocio } from '../errores.js';

let transporte = null;

export async function enviarCorreo({ para, asunto, html, texto }) {
  const { host, port, secure, usuario, password, remitente } = config.smtp;
  if (!host) throw new ErrorNegocio('El envío de correo no está configurado (faltan variables SMTP_*)', 500);
  transporte ??= nodemailer.createTransport({
    host,
    port,
    secure,
    auth: usuario ? { user: usuario, pass: password } : undefined,
  });
  try {
    await transporte.sendMail({ from: remitente, to: para, subject: asunto, html, text: texto });
  } catch (error) {
    console.error('Error SMTP:', error);
    throw new ErrorNegocio('No se pudo enviar el correo. Intenta de nuevo en unos segundos.', 502);
  }
}
