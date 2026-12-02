# Cafetería Fadwa

Este repositorio tiene dos proyectos independientes, cada uno en su carpeta, con sus propias dependencias, pruebas y configuración de Railway.

| Carpeta | Qué es | Stack |
| --- | --- | --- |
| [`carta/`](carta/) | Carta administrable de la cafetería, con la página del Menú Interludio Cultural (`/interludio`) y el panel de administración (`/admin`). | Node.js, Vite, Drizzle |
| [`sistema_puntos/`](sistema_puntos/) | Club Fadwa: programa de fidelización con la caja para el personal (`/caja`) y el portal para clientes (`/`). | Node.js, Express, PostgreSQL |

## Desarrollo

Cada proyecto se instala y se corre desde su propia carpeta:

```sh
cd carta && npm install && npm run dev
cd sistema_puntos && npm install && npm start
```

Los detalles están en [`carta/README.md`](carta/README.md) y [`sistema_puntos/README.md`](sistema_puntos/README.md).

## Railway

Cada carpeta se despliega como un servicio aparte. En cada servicio, configura **Root Directory** con el nombre de la carpeta (`carta` o `sistema_puntos`) para que Railway instale y construya solo ese proyecto.

Railway no busca el archivo de configuración dentro de Root Directory: en **Settings → Config-as-code** indica su ruta completa (`/carta/railway.json` o `/sistema_puntos/railway.json`).
