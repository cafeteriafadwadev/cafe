# Fadwa · Carta administrable

La carta mantiene su diseño y obtiene sus productos de una base de datos compartida. La versión preparada para publicación utiliza Cloudflare D1; el desarrollo local utiliza SQLite en `.data/menu.sqlite`. No se utiliza localStorage ni sessionStorage.

## Usar la carta

- `/carta.html`: carta visible para los visitantes autorizados por la configuración del sitio. Solo muestra productos activos y se renderiza desde la base de datos, incluso sin JavaScript. Con JavaScript se actualiza al recuperar el foco y cada 30 segundos.
- `/interludio`: **Menú Interludio Cultural**, una carta independiente con diseño propio (hoja crema enmarcada sobre fondo teal, línea guía punteada y versión imprimible en A4). Funciona igual que la carta: se renderiza desde la base, solo muestra productos activos y se actualiza sola. No está enlazada desde la portada; se comparte por URL o QR.
- `/admin`: inicia sesión con usuario y contraseña propios. Permite agregar, editar y eliminar productos de ambos menús, cambiar su categoría y estado, y editar sus variantes de precio y notas. Las categorías aparecen agrupadas en «Carta» y «Menú Interludio», y el filtro permite ver un menú completo. Desde la cabecera puedes cambiar tu contraseña y cerrar sesión.
- La carta no enlaza a la administración: se entra escribiendo `/admin` en la barra de direcciones.
- Los formularios validan título y precio en cliente y servidor. El precio es un entero de pesos chilenos, desde 0. La eliminación requiere confirmación; para ocultar temporalmente un producto, desactívalo.
- Después de guardar o eliminar, la interfaz muestra la lista leída nuevamente de la base de datos. Una versión por producto evita sobrescribir cambios de otra sesión.

## Desarrollo

Requiere Node.js 22.13 o posterior.

```sh
npm ci
npm run dev
```

Abre `http://127.0.0.1:4173/carta.html`, `/interludio` o `/admin`. Las migraciones se aplican automáticamente a la base local, conservando los productos existentes.

En la primera visita a `/admin`, completa **Crear cuenta administradora** con tu usuario y una contraseña de al menos 12 caracteres. No hay credenciales predeterminadas. La cuenta se guarda en SQLite y se utiliza en las siguientes visitas, incluso después de reiniciar el servidor. El registro inicial queda cerrado una vez creada la cuenta.

El servidor de desarrollo escucha únicamente en loopback, comprueba el host y permite esta configuración inicial desde el mismo origen. Los archivos de `.data/` están bloqueados para solicitudes HTTP. Las antiguas sesiones de ChatGPT ya no dan acceso a la administración.

```sh
npm test
npm run build
```

Las pruebas verifican migración de los 97 productos de la carta y los 83 del Interludio (incluida la actualización de una base existente y la revisión de un Interludio ya cargado), persistencia al reabrir SQLite, CRUD, productos inactivos, validación, autorización, protección contra solicitudes de otro origen, escape de HTML y conflictos entre sesiones. También cubren creación inicial protegida, inicio y cierre de sesión, expiración, cambios de contraseña, revocación de sesiones, límites de intentos y configuraciones simultáneas.

## Separación de responsabilidades

- **Frontend:** `carta.js`, `admin.html`, `admin.js`, `carta.css`; `interludio.css`, `interludio.js` y `scripts/interludio-template.html` para el Menú Interludio; `shared/render.js` conserva el marcado de ambas cartas y escapa texto.
- **Backend:** `server/worker.js` y `server/app.js` atienden las páginas y API; `server/auth.js` gestiona las sesiones, el acceso y el origen; `server/credentials.js` valida y procesa las contraseñas; `server/validation.js` valida los productos.
- **Base de datos:** `db/schema.ts` define categorías, productos, usuarios administradores, sesiones e intentos de acceso; `db/menu-repository.js` y `db/auth-repository.js` contienen consultas preparadas. `drizzle/` conserva las migraciones de esquema. `db/local.js` es exclusivamente un adaptador de desarrollo y pruebas.

Cada producto guarda `id`, `title`, `description`, `price`, `category_id`, `active`, variantes, nota, posición y versión. Las categorías preservan títulos, subtítulos y notas originales, y su columna `menu` (`carta` o `interludio`) indica en qué página aparecen. Mover un producto a una categoría del otro menú lo cambia de página.

`menu.json` es únicamente la fuente de importación inicial: el primer acceso inserta sus 97 productos en una transacción con registro de importación. No se vuelve a importar, aunque se eliminen todos los productos. Editar ese archivo no cambia la carta guardada. `interludio.json` cumple el mismo papel para el Menú Interludio (registro `interludio-menu-v1`): las bases ya publicadas lo reciben una sola vez en el primer acceso tras actualizar.

## API

| Ruta | Método | Acceso |
| --- | --- | --- |
| `/api/menu` | GET | Lectura de productos activos de la carta; `?menu=interludio` devuelve el Menú Interludio |
| `/api/session` | GET | Estado de la sesión |
| `/api/auth/setup` | POST | Crear el primer administrador; cerrado tras la configuración |
| `/api/auth/login` | POST | Iniciar sesión con usuario y contraseña |
| `/api/auth/logout` | POST | Revocar la sesión actual |
| `/api/auth/password` | POST | Cambiar contraseña; requiere sesión y contraseña actual |
| `/api/admin/menu` | GET / POST | Administrador; listar todos / crear |
| `/api/admin/menu/:id` | PUT / DELETE | Administrador; editar / eliminar |

POST y PUT reciben `title`, `description`, `price`, `categoryId`, `active`, `variants` y `note`. PUT también requiere `version`; DELETE recibe `{ "version": 1 }` con la versión actual. Las escrituras requieren JSON y el mismo origen. Las respuestas de datos no se almacenan en caché.

## Publicación y administración

`.openai/hosting.json` declara el enlace lógico D1 `DB`. Sites provisiona la base y aplica las migraciones antes de publicar el Worker. `npm run build` produce `dist/server/index.js`, recursos públicos en `dist/client/` y metadatos/migraciones en `dist/.openai/`.

Las credenciales pertenecen a la aplicación: `admin_users` guarda el usuario normalizado, hash bcrypt con sal aleatoria y coste 12, estado y versión de credenciales. Las contraseñas se limitan a 72 bytes para evitar el truncamiento de bcrypt y no se guardan en texto plano. La aplicación ignora las cabeceras de identidad de ChatGPT y ya no utiliza `ADMIN_EMAILS`.

Las sesiones duran 8 horas. El navegador recibe una cookie `HttpOnly`, `SameSite=Strict` y `Secure` en HTTPS, con prefijo `__Host-`. La base solo guarda el SHA-256 de un token aleatorio de 256 bits. Cerrar sesión revoca ese token; cambiar contraseña invalida todas las sesiones de la cuenta. Los intentos de acceso se limitan en base de datos por usuario (10 por 15 minutos) y origen de red (30 por 15 minutos).

Para la primera configuración en un servidor publicado, establece `ADMIN_SETUP_TOKEN` como secreto aleatorio de al menos 32 caracteres. Accede a `/admin` y usa esa clave junto con tu nuevo usuario y contraseña. Sin ese secreto no se permite crear una cuenta en un servidor remoto. Después de crear el administrador, elimina el secreto del entorno: la inicialización permanece cerrada por un registro en la base de datos. No publiques `LOCAL_SETUP`; esa opción se inyecta solo desde el servidor de desarrollo y se comprueba contra el host loopback.

La política de acceso del alojamiento Sites es independiente del inicio de sesión de la aplicación. Si el alojamiento sigue privado, puede pedir acceso a ChatGPT antes de llegar al sitio; cambiar esa política requiere una acción de publicación/acceso separada. Los cambios de este proyecto todavía deben publicarse para estar disponibles online.

Después de cambiar `db/schema.ts`, ejecuta `npm run db:generate` y revisa la nueva migración. No modifiques migraciones ya publicadas. Las publicaciones posteriores conservan los datos y no reimportan productos eliminados.

Para reemplazar un menú ya cargado (por ejemplo, con una carta nueva en PDF), edita su JSON y cambia el id de su revisión en `REVISIONS` (`db/menu-repository.js`) por uno nuevo: `interludio-menu-v3`, etc. Se aplica una sola vez: los productos cargados desde el JSON toman su contenido, se eliminan los que ya no aparecen y se conservan los creados desde `/admin`.

El PDF sigue disponible como documento original: no se regenera al editar productos. Los datos actualizados se consultan en la carta web.

## Railway

La versión de Railway usa `Dockerfile` y `npm start` (Node 24), con SQLite en un volumen persistente montado en `/data`. El servicio `web` tiene `DATA_DIRECTORY=/data/live`; no elimines el volumen al actualizar la aplicación. Las migraciones se ejecutan al iniciar. Se conserva la cuenta administradora local migrada; el acceso es `/admin`.

Proyecto: https://railway.com/project/dd705c6a-9794-473b-8763-c82d731d2dec

Para actualizar: `npx @railway/cli up`. La base de datos y los archivos `.env` están excluidos del código que se sube. Para una instalación vacía, configura `ADMIN_SETUP_TOKEN` con al menos 32 caracteres y crea la primera cuenta desde `/admin`.
