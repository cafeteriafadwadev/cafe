export const config = {
  puerto: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://localhost:5432/sistema_puntos',
  produccion: process.env.NODE_ENV === 'production',
  /** Cada cuántas horas corre el mantenimiento (vencimientos, revisión de nivel, cupones). */
  horasMantenimiento: Number(process.env.HORAS_MANTENIMIENTO ?? 6),
  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === 'true',
    usuario: process.env.SMTP_USER,
    password: process.env.SMTP_PASS,
    remitente: process.env.SMTP_FROM ?? 'Club Fadwa <no-reply@cafeteriafadwa.com>',
  },
};
