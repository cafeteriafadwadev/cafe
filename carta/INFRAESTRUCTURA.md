# Infraestructura desplegada de Fadwa Café

**Fecha de verificación:** 30 de septiembre de 2026, zona horaria de Chile.

## 1. Resumen ejecutivo

La solución está desplegada como una aplicación web monolítica en Railway. Un único servicio llamado `web` ejecuta Node.js dentro de un contenedor Docker y atiende tanto el frontend como la API. La información del menú, las cuentas administrativas y las sesiones se almacenan en una base SQLite guardada en un volumen persistente de Railway.

El servicio está en línea y Railway ofrece una URL técnica funcional. Los dominios `cafeteriafadwa.com` y `www.cafeteriafadwa.com` están configurados y verificados, pero sus certificados TLS todavía aparecen como `VALIDATING_OWNERSHIP`. Hasta que Railway termine de emitirlos y la propagación DNS se estabilice, los dominios personalizados pueden mostrar un timeout o un certificado que no corresponde al dominio.

El correo de `@cafeteriafadwa.com` todavía no está implementado: la zona DNS no contiene registros MX ni políticas SPF, DKIM o DMARC.

## 2. Mapa conceptual

```mermaid
flowchart TB
    U[Usuario o administrador] -->|HTTPS| D{Dominio solicitado}

    D -->|cafeteriafadwa.com| CF[Cloudflare DNS autoritativo]
    D -->|www.cafeteriafadwa.com| CF
    CF -->|DNS only: CNAME raíz| R1[i6dxz9me.up.railway.app]
    CF -->|DNS only: CNAME www| R2[nsqyoaql.up.railway.app]
    CF -->|TXT| V[Verificación de propiedad Railway]

    R1 --> EDGE[Edge público de Railway y TLS]
    R2 --> EDGE
    EDGE -->|Puerto interno 8080| WEB[Servicio Railway: web]

    subgraph WEBAPP[Contenedor Docker en Railway]
        NODE[Node.js 24]
        ROUTER[Servidor HTTP y enrutador]
        FRONT[Frontend: carta y administración]
        API[Backend: menú, autenticación y validación]
        REPO[Repositorios de datos]
        NODE --> ROUTER
        ROUTER --> FRONT
        ROUTER --> API
        API --> REPO
    end

    WEB --> NODE
    REPO -->|SQL| DB[(SQLite: menu.sqlite)]
    DB --> VOL[Volumen persistente Railway\n/data, 500 MB]

    ADMIN[Administrador autenticado] -->|Crear, editar, activar o eliminar| API
    CLIENT[Visitante] -->|Solo lectura| FRONT

    MAIL[Correo @cafeteriafadwa.com] -. pendiente: no hay MX .-> CF
```

## 3. Componentes y responsabilidades

### Registro y DNS

- **Registrador y panel:** HostGator Chile; el registrador subyacente es PDR Ltd.
- **Nameservers vigentes en el registro:** `kevin.ns.cloudflare.com` y `shaz.ns.cloudflare.com`.
- **Proveedor DNS autoritativo:** Cloudflare, plan Free.
- **Modo de los CNAME:** `DNS only`, por lo que Cloudflare resuelve los nombres pero no actúa como proxy HTTP. El navegador se conecta directamente al borde de Railway.
- **Registros configurados:**
  - `CNAME @` → `i6dxz9me.up.railway.app`
  - `CNAME www` → `nsqyoaql.up.railway.app`
  - `TXT _railway-verify` → token de verificación del dominio raíz
  - `TXT _railway-verify.www` → token de verificación de `www`

### Railway

- **Workspace:** `mikhailjsb's Projects`
- **Proyecto:** `fadwa-cafe`
- **Entorno:** `production`
- **Servicio:** `web`
- **Estado observado:** `Online`
- **Región:** `sfo`
- **Puerto de la aplicación:** `8080`
- **Dominio técnico:** `web-production-65600.up.railway.app`
- **Dominios personalizados:** raíz y `www`, ambos registrados y verificados.
- **Health check:** `GET /health`; comprueba que el proceso responde y que SQLite acepta una consulta.
- **Política de reinicio:** reinicio ante fallos, con un máximo configurado de tres reintentos.

### Contenedor y aplicación

La imagen parte de `node:24-bookworm-slim`. Durante la construcción instala solo dependencias de producción y copia el servidor, las migraciones, las plantillas y los recursos públicos. El comando de inicio es:

```text
node server/railway.js
```

El mismo proceso Node.js cumple tres responsabilidades:

1. Sirve HTML, CSS, JavaScript e imágenes.
2. Ejecuta la API del menú y la autenticación administrativa.
3. Abre la base SQLite y ejecuta las migraciones pendientes al iniciar.

Esta arquitectura se denomina **monolito modular**: frontend, backend y persistencia están separados en el código, pero se despliegan juntos como una sola unidad.

## 4. Flujo de una solicitud

Cuando una persona abre la carta ocurre lo siguiente:

1. El navegador consulta a DNS dónde está `cafeteriafadwa.com`.
2. Cloudflare responde con el destino asociado a Railway.
3. El navegador establece HTTPS con el borde público de Railway.
4. Railway entrega la solicitud al servicio `web` en el puerto 8080.
5. Node.js reconoce la ruta solicitada.
6. Para `/carta`, `/interludio` o `/api/menu`, el backend consulta SQLite.
7. El servidor devuelve HTML renderizado o JSON, según la ruta.

Para una modificación administrativa, se agregan controles adicionales: sesión válida, origen de la solicitud, tipo de contenido JSON, validación de campos y control de versión del producto.

## 5. Interfaces expuestas

| Ruta | Uso | Acceso |
|---|---|---|
| `/` | Página principal | Público |
| `/carta` y `/carta.html` | Carta renderizada desde la base | Público |
| `/interludio` y `/interludio.html` | Menú Interludio Cultural renderizado desde la base | Público (sin enlace en la portada) |
| `/api/menu` | Menú en formato JSON (`?menu=interludio` para el Interludio) | Público, solo lectura |
| `/admin` | Interfaz de administración | Página pública; acciones protegidas |
| `/api/session` | Estado de sesión | Público |
| `/api/auth/login` | Inicio de sesión | Credenciales propias |
| `/api/auth/logout` | Cierre de sesión | Sesión actual |
| `/api/auth/password` | Cambio de contraseña | Administrador autenticado |
| `/api/admin/menu` | Listar y crear productos | Administrador autenticado |
| `/api/admin/menu/:id` | Editar o eliminar productos | Administrador autenticado |
| `/health` | Comprobación de salud | Railway y diagnóstico |

## 6. Persistencia y modelo de datos

La base es `menu.sqlite`, ubicada bajo `/data/live` dentro de un volumen persistente montado en `/data`.

- **Capacidad del volumen:** 500 MB.
- **Uso observado:** aproximadamente 0,69 MB.
- **Datos locales verificados:** 6 categorías, 97 productos activos y 1 cuenta administrativa.

Tablas principales:

- `menu_categories`: categorías y su orden de presentación.
- `menu_items`: título, descripción, precio, categoría, estado activo, variantes, posición y versión.
- `admin_users`: usuario, hash de contraseña, estado y versión de credenciales.
- `admin_sessions`: sesiones activas con token almacenado como hash y vencimiento.
- `auth_attempts`: contadores temporales para limitar intentos de acceso.
- `data_seeds`: registra cargas iniciales para evitar duplicarlas.

El campo `version` de cada producto implementa **control de concurrencia optimista**. Si dos administradores editan el mismo registro, la segunda operación detecta que trabaja sobre una versión antigua y devuelve un conflicto, en lugar de sobrescribir silenciosamente el primer cambio.

## 7. Autenticación y seguridad

- Las contraseñas se almacenan con hash bcrypt; no se guarda la contraseña original.
- Los tokens de sesión también se almacenan como hash.
- Las sesiones duran ocho horas.
- En producción, la cookie usa `Secure`, `HttpOnly`, `SameSite=Strict` y el prefijo `__Host-`.
- Las operaciones de escritura exigen solicitudes JSON del mismo origen.
- El cuerpo de una solicitud está limitado a 20 KB.
- El backend valida título, precio, categoría, estado y versión.
- Se limitan intentos de autenticación por cuenta y por origen de red.

Una limitación técnica merece atención: en Railway no se obtiene actualmente una IP real del visitante y el limitador utiliza el grupo `local-or-unknown`. Como consecuencia, muchos usuarios pueden compartir el mismo contador global de intentos fallidos. Conviene adaptar el servidor para usar de forma segura los encabezados de proxy que entrega Railway.

## 8. Estado operacional actual

| Elemento | Estado | Interpretación |
|---|---|---|
| Servicio Railway `web` | En línea | La aplicación está desplegada y el contenedor funciona. |
| Volumen `web-volume` | Ready | Los cambios de menú sobreviven a reinicios y despliegues. |
| Dominio técnico Railway | Activo | Permite acceder sin depender del dominio comercial. |
| `cafeteriafadwa.com` | Verificado; certificado validándose | DNS correcto, HTTPS personalizado todavía no finalizado. |
| `www.cafeteriafadwa.com` | Verificado; certificado validándose | DNS correcto, HTTPS personalizado todavía no finalizado. |
| Cloudflare DNS | Configurado | Los nameservers y los cuatro registros requeridos están publicados. |
| Correo del dominio | No configurado | No existen MX, SPF, DKIM ni DMARC. |

## 9. Riesgos y mejoras recomendadas

1. **Esperar y verificar la emisión TLS.** Antes de anunciar el dominio, ambos nombres deben responder con HTTP 200 y presentar un certificado que incluya exactamente `cafeteriafadwa.com` y `www.cafeteriafadwa.com`.
2. **Definir el servicio de correo.** Hay que elegir entre reenvío de entrada o un buzón completo, y luego cargar MX, SPF, DKIM y DMARC en Cloudflare.
3. **Automatizar copias de seguridad.** El volumen es persistente, pero persistencia no equivale a respaldo. Se recomienda exportar `menu.sqlite` periódicamente a otro almacenamiento.
4. **Mantener una sola réplica.** SQLite y un volumen adjunto no son adecuados para varias réplicas concurrentes. Para escalar horizontalmente convendría migrar a PostgreSQL.
5. **Conectar un repositorio Git.** El despliegue actual se realizó desde la CLI. Un repositorio con integración continua permitiría trazabilidad, revisión y despliegues repetibles.
6. **Mejorar observabilidad.** Añadir alertas de disponibilidad, errores de API, espacio del volumen y fallos de autenticación.
7. **Actualizar la configuración de Railway.** `railway.json` sigue funcionando, pero Railway anunció su reemplazo por Infrastructure as Code; conviene migrar antes de su fecha de retiro indicada por la CLI.

## 10. Evaluación general

La arquitectura es apropiada para una cafetería con tráfico bajo o medio: es simple, económica y fácil de comprender. Su principal ventaja es que todo el ciclo —lectura pública, administración y persistencia— vive en un único despliegue. Sus principales límites son el punto único de fallo, la falta de respaldos automatizados, la dificultad para escalar SQLite horizontalmente y la ausencia actual de correo y TLS definitivo en los dominios personalizados.
