# Fadwa · Carta administrable

La carta mantiene su diseño y obtiene sus productos de una base de datos compartida. El sitio publicado utiliza Cloudflare D1; el desarrollo local utiliza SQLite en `.data/menu.sqlite`. No se utiliza localStorage ni sessionStorage.

## Usar la carta

- `/carta.html`: carta visible para los visitantes autorizados por la configuración del sitio. Solo muestra productos activos y se renderiza desde la base de datos, incluso sin JavaScript. Con JavaScript se actualiza al recuperar el foco y cada 30 segundos.
- `/admin`: inicia sesión con ChatGPT usando una cuenta autorizada. Permite agregar, editar y eliminar productos, cambiar su categoría y estado, y editar sus variantes de precio y notas.
- El enlace **Administrar carta** está en el pie de la carta.
- Los formularios validan título y precio en cliente y servidor. El precio es un entero de pesos chilenos, desde 0. La eliminación requiere confirmación; para ocultar temporalmente un producto, desactívalo.
- Después de guardar o eliminar, la interfaz muestra la lista leída nuevamente de la base de datos. Una versión por producto evita sobrescribir cambios de otra sesión.

## Desarrollo

Requiere Node.js 22.13 o posterior.

```sh
npm ci
npm run dev
```

Abre `http://127.0.0.1:4173/carta.html` o `/admin`. Las migraciones se aplican automáticamente a la base local. El inicio de sesión local usa la identidad simulada `seedy@sites.test` del plugin Sites; no se incluye en el Worker de producción. Puedes copiar `.env.example` a `.env` para ajustar la lista local de administradores.

```sh
npm test
npm run build
```

Las pruebas verifican migración de los 97 productos, persistencia al reabrir SQLite, CRUD, productos inactivos, validación, autorización, protección contra solicitudes de otro origen, escape de HTML y conflictos entre sesiones.

## Separación de responsabilidades

- **Frontend:** `carta.js`, `admin.html`, `admin.js`, `carta.css`; `shared/render.js` conserva el marcado de la carta y escapa texto.
- **Backend:** `server/worker.js` y `server/app.js` atienden las páginas y API; `server/auth.js` comprueba identidad, permisos y origen; `server/validation.js` valida los datos.
- **Base de datos:** `db/schema.ts` define categorías, productos y registro de importación; `db/menu-repository.js` contiene consultas preparadas. `drizzle/` conserva las migraciones de esquema. `db/local.js` es exclusivamente un adaptador de desarrollo y pruebas.

Cada producto guarda `id`, `title`, `description`, `price`, `category_id`, `active`, variantes, nota, posición y versión. Las categorías preservan títulos, subtítulos y notas originales.

`menu.json` es únicamente la fuente de importación inicial: el primer acceso inserta sus 97 productos en una transacción con registro de importación. No se vuelve a importar, aunque se eliminen todos los productos. Editar ese archivo no cambia la carta guardada.

## API

| Ruta | Método | Acceso |
| --- | --- | --- |
| `/api/menu` | GET | Lectura de productos activos |
| `/api/session` | GET | Estado de la sesión |
| `/api/admin/menu` | GET / POST | Administrador; listar todos / crear |
| `/api/admin/menu/:id` | PUT / DELETE | Administrador; editar / eliminar |

POST y PUT reciben `title`, `description`, `price`, `categoryId`, `active`, `variants` y `note`. PUT también requiere `version`; DELETE recibe `{ "version": 1 }` con la versión actual. Las escrituras requieren JSON y el mismo origen. Las respuestas de datos no se almacenan en caché.

## Publicación y administración

`.openai/hosting.json` declara el enlace lógico D1 `DB`. Sites provisiona la base y aplica las migraciones antes de publicar el Worker. `npm run build` produce `dist/server/index.js`, recursos públicos en `dist/client/` y metadatos/migraciones en `dist/.openai/`.

La variable de entorno de Sites `ADMIN_EMAILS` contiene la lista separada por comas de cuentas administradoras. Está configurada con la cuenta propietaria del sitio. Si falta, el backend deniega la administración. La identidad procede de las cabeceras autenticadas suministradas por Sites; la aplicación debe mantenerse detrás de su dispatcher. Para alojarla fuera de Sites es necesario integrar un proveedor de autenticación de confianza, nunca aceptar esas cabeceras directamente de Internet.

Después de cambiar `db/schema.ts`, ejecuta `npm run db:generate` y revisa la nueva migración. No modifiques migraciones ya publicadas. Las publicaciones posteriores conservan los datos y no reimportan productos eliminados.

El PDF sigue disponible como documento original: no se regenera al editar productos. Los datos actualizados se consultan en la carta web.
