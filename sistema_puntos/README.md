# Club Fadwa — sistema de puntos

Programa de fidelización de [Cafetería Fadwa](https://cafeteriafadwa.com) (Chillán) según [estructura_niveles_recompensas.md](estructura_niveles_recompensas.md).

- **Caja** (`/caja`): el personal busca clientes por RUT, registra compras, canjea recompensas, entrega beneficios del mes y administra el programa.
- **Portal** (`/`): el cliente entra con RUT + PIN y ve su saldo, nivel, progreso, racha, recompensas e historial.

Stack: Node.js 22 + Express 5 + PostgreSQL, frontend en JavaScript sin frameworks.

## Identidad visual

La interfaz reproduce la de cafeteriafadwa.com: logo (`public/img/logo-fadwa.png`), paleta turquesa, café, dorado y crema, trama geométrica de celosía y esquinas doradas en las tarjetas. Los colores de marca están al inicio de `public/css/estilos.css`.

- **Portal**: igual al sitio, con fondo turquesa y tarjetas café translúcidas.
- **Caja**: la misma marca en versión clara (fondo crema), más legible para uso continuo.
- Las tipografías Jost y Cormorant Garamond están autoalojadas en `public/fonts/` (licencia SIL OFL), así la app no depende de Google Fonts.

## Puesta en marcha

Requisitos: Node.js 22 o superior y PostgreSQL 14 o superior.

```bash
npm install
cp .env.example .env            # ajusta DATABASE_URL
createdb sistema_puntos
npm run db:migrar               # crea las tablas (idempotente)
ADMIN_PASSWORD='una-clave-larga' npm run db:semilla   # catálogo inicial + primer admin
npm start                       # http://localhost:3000  (caja en /caja)
```

`npm run dev` reinicia el servidor al guardar cambios.

## Despliegue en Railway

Corre como el servicio `club` del proyecto `fadwa-cafe`, junto a la carta (`web`) y a un PostgreSQL de Railway, en `club.cafeteriafadwa.com`.

```bash
railway up --service club       # sube el directorio; .railwayignore excluye .env, tests y PDF
```

- `railway.json` aplica `npm run db:migrar` antes de cada despliegue y usa `GET /health` (proceso + base) como health check.
- Variables del servicio: `DATABASE_URL=${{Postgres.DATABASE_URL}}` y `NODE_ENV=production` (cookies `Secure`).
- El portal enlaza a la carta desde el pie; la portada y la carta de cafeteriafadwa.com enlazan al club.

## Tests

```bash
createdb sistema_puntos_test    # se borra y recrea en cada corrida
npm test
```

- `test/calculos.test.js` y `test/rut.test.js`: reglas puras.
- `test/integracion.test.js`: flujos completos contra PostgreSQL y la API HTTP. Corre solo si defines `DATABASE_URL_TEST`, que debe terminar en `_test`.

## Estructura

```
src/
  shared/        Reglas y lógica pura, compartidas con el navegador (/shared)
    reglas.js      ← reglas vigentes (las define la plataforma; los valores del archivo son solo el respaldo de desarrollo)
    calculos.js    puntos, niveles, racha, fechas en hora de Chile
    rut.js         validación y formato de RUT
  services/      Casos de uso sobre la base de datos (clientes, compras, canjes…)
  http/          Rutas Express y middleware (sesiones, roles, seguridad)
  db/            Esquema SQL, pool, migración y semilla
public/          index.html (portal), caja.html, CSS y JS del navegador
test/
```

### Las reglas las define la plataforma de Fadwa

Niveles, multiplicadores, doble puntos, bonos, vencimientos, cupones, descuento de reactivación y catálogo de recompensas **no se editan aquí**: se administran, versionan y publican en la plataforma (`GET /servicio/fidelizacion/reglas`). El club las consulta al arrancar y cada `REGLAS_REFRESCO_MIN` minutos (con ETag), guarda la última copia en la tabla `programa_reglas` y marca cada compra con la versión de reglas con que se calculó (`compras.regla_version` y `regla_huella`).

- Si la plataforma no responde, el club sigue con la última copia guardada; `GET /api/staff/programa` muestra la fuente (`plataforma`, `cache` o `iniciales`), la versión y el último error.
- En producción exige `PLATAFORMA_URL` (https) y `FIDELIZACION_TOKEN_SERVICIO` (mínimo 32 caracteres); sin reglas de la plataforma ni copia guardada no arranca. `REGLAS_LOCALES=1` permite arrancar con las iniciales solo en una emergencia.
- El navegador recibe las reglas vigentes en `/shared/reglas.js`, que el servidor genera; no es el archivo estático.
- Los identificadores de nivel y de cupón vienen de la plataforma (la base ya no los restringe a bronce/plata/oro).

El catálogo de recompensas lo define la plataforma y el club lo sincroniza a su tabla `recompensas` (alta y cambio por código; las que salen del catálogo se desactivan). Caja → Administración solo lo muestra; editarlo desde el club responde 409. Los canjes ya hechos conservan su nombre y puntos. `npm run db:semilla` solo carga el catálogo de respaldo si la base está vacía (desarrollo).

## Cómo funcionan las reglas

| Regla | Implementación |
|---|---|
| Puntos por compra | 1 punto por cada $100 (10 por cada $1.000): `floor(monto / 100) × multiplicador de nivel × 2 (lunes/martes)`, redondeado al entero más cercano. Ej.: Plata $5.000 → 58 pts; Oro un lunes → 130 pts. |
| Nivel | Según el **gasto** (no los puntos) de los últimos 12 meses. Los bonos no suman para el nivel. |
| Subida | Inmediata cuando una compra cruza el umbral. Esa compra suma puntos con el nivel anterior. |
| Revisión y bajada | 12 meses después de obtener (o renovar) el nivel. Si el gasto no alcanza, baja **un** nivel; si alcanza, se renueva por 12 meses más. |
| Bienvenida | 10 pts al registrarse. |
| Regularidad | Meses calendario consecutivos con al menos una compra. +10 pts al completar los meses 2, 4, 6… de la racha. |
| Cumpleaños | 200 pts a todos, una vez al año durante su mes de cumpleaños. Plata y Oro reciben además un cupón de bebida. Requiere haber tenido actividad en los últimos 12 meses. |
| Beneficios de nivel | Se emiten como cupones válidos solo durante el mes: upgrade de tamaño (Plata y Oro), bebida mensual (Oro; limitada a té, café, latte o capuccino mediano) y bebida de cumpleaños (Plata y Oro). No se acumulan. |
| Vencimiento | Todo el saldo vence tras 12 meses sin compras, canjes ni uso de cupones. |
| Zona horaria | Días, meses y cumpleaños se calculan en hora de Chile (`America/Santiago`). |

Todo lo que depende del paso del tiempo (vencimientos, revisiones, cumpleaños, cupones) se aplica al atender al cliente y, además, en un mantenimiento que corre al iniciar el servidor y cada 6 horas.

"Acceso anticipado a novedades" y "ofertas personalizadas" se muestran como beneficios, pero aún no tienen lógica asociada.

## Seguridad

- Contraseñas y PIN guardados con bcrypt. Se bloquea la cuenta 15 minutos tras 5 intentos fallidos. Se rechazan PIN triviales (0000, 1234…).
- Sesiones en cookie `HttpOnly` + `SameSite=Lax` (y `Secure` con `NODE_ENV=production`). La base solo guarda el hash del token.
- Las peticiones que modifican datos deben ser JSON, lo que bloquea CSRF desde formularios de otros sitios.
- CSP estricta: la interfaz no usa scripts ni estilos inline y construye el DOM sin `innerHTML`.
- Roles: `cajero` atiende clientes; `admin` además ve estadísticas, gestiona al personal y el catálogo de recompensas, y hace ajustes manuales de puntos.

## Pendiente / próximos pasos

- Anular una compra: hoy se corrige con un ajuste manual de puntos, que no descuenta el gasto usado para el nivel.
- Editar datos del cliente desde la interfaz.
- Migraciones versionadas: `esquema.sql` es un único script idempotente (`IF NOT EXISTS` / `DROP COLUMN IF EXISTS`), sin historial de versiones.
- Canal de comunicación (email/WhatsApp) para campañas y reactivación de clientes en riesgo.
- Límite de intentos por IP.
