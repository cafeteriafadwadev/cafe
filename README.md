# Fadwa · Carta web

La página `carta.html` convierte las 15 páginas de `carta.pdf` en contenido adaptable a móvil y escritorio. `index.html` conserva la portada y enlaza a la nueva carta.

- 97 productos, 6 variantes de precio y salsa adicional, cotejados con el PDF.
- Navegación por categorías, búsqueda sin distinción de tildes o mayúsculas y estado sin resultados.
- Contenido y navegación disponibles sin JavaScript; versión de impresión incluida.
- Se conservan el logo, los enlaces de Instagram y reseñas y el PDF original.

## Abrir

Abre `carta.html` directamente en un navegador. No necesita instalación ni conexión para leer la carta; si no hay Internet, utiliza tipografías del sistema.

Para servir el sitio localmente con Node.js:

```sh
npm run dev
```

La carta estará en `http://127.0.0.1:4173/carta.html`.

## Editar la carta

Modifica `menu.json`: los precios son números enteros en pesos chilenos. Los campos `variants` contienen las alternativas de precio. El generador escapa el texto al producir HTML.

```sh
npm run build
```

Este comando regenera `carta.html` y reúne los archivos públicos en `dist/`. Para modificar la estructura, edita `scripts/menu-template.html`; los estilos y comportamiento están en `carta.css` y `carta.js`.

El sitio es estático y no necesita dependencias externas de JavaScript ni servidor de aplicaciones. Para alojarlo en otro dominio, actualiza las URL absolutas de las etiquetas Open Graph y X en `index.html` y `scripts/menu-template.html` antes de construir.
