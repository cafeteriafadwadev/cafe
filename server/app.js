import { menuRepository } from '../db/menu-repository.js';
import { renderNav, renderSections } from '../shared/render.js';
import { handleAuth, requireAdmin, requireSameOrigin } from './auth.js';
import { HttpError, validateItem, validateVersion } from './validation.js';

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (body, status = 200) => Response.json(body, { status, headers });
const html = (body, status = 200) => new Response(body, { status, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
async function readJSON(request) {
  if (Number(request.headers.get('content-length')) > 20000) throw new HttpError(413, 'El formulario es demasiado grande.');
  const body = await request.text();
  if (body.length > 20000) throw new HttpError(413, 'El formulario es demasiado grande.');
  try { return JSON.parse(body); } catch { throw new HttpError(400, 'El formulario no contiene JSON válido.'); }
}

export function createApp({ menuTemplate, adminTemplate }) {
  return { async fetch(request, env) {
    const path = new URL(request.url).pathname;
    try {
      if (path === '/api/session' || path.startsWith('/api/auth/')) return await handleAuth(request, env, readJSON);
      if (path === '/admin' || path === '/admin.html') {
        if (request.method !== 'GET') throw new HttpError(405, 'Método no permitido.');
        return html(adminTemplate);
      }
      const menuPage = path === '/carta' || path === '/carta.html';
      const publicMenu = path === '/api/menu';
      const adminMenu = path === '/api/admin/menu';
      const itemRoute = path.match(/^\/api\/admin\/menu\/([a-zA-Z0-9-]{1,100})$/);
      if (!menuPage && !publicMenu && !adminMenu && !itemRoute) {
        if (path.startsWith('/api/')) throw new HttpError(404, 'Ruta no encontrada.');
        return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Página no encontrada', { status: 404 });
      }
      if (adminMenu || itemRoute) await requireAdmin(request, env);
      const read = request.method === 'GET';
      if ((menuPage || publicMenu) && !read) throw new HttpError(405, 'Método no permitido.');
      if (!read) requireSameOrigin(request);
      const repo = menuRepository(env.DB);
      await repo.seed();
      if (menuPage) {
        const menu = (await repo.list()).filter(category => category.items.length);
        return html(menuTemplate.replace('<!-- CATEGORY_NAV -->', renderNav(menu))
          .replace('<!-- MENU_SECTIONS -->', menu.length ? renderSections(menu) : '<p>Pronto tendremos nuevos sabores para ti.</p>')
          .replaceAll('<!-- ITEM_COUNT -->', String(menu.reduce((n, c) => n + c.items.length, 0))));
      }
      if (read && (publicMenu || adminMenu)) return json({ categories: await repo.list(adminMenu) });
      if (adminMenu && request.method === 'POST') {
        const item = validateItem(await readJSON(request));
        if (!await repo.categoryExists(item.categoryId)) throw new HttpError(400, 'La categoría no existe.');
        await repo.create(item);
        return json({ categories: await repo.list(true) }, 201);
      }
      if (itemRoute && ['PUT', 'DELETE'].includes(request.method)) {
        const id = itemRoute[1];
        if (!await repo.get(id)) throw new HttpError(404, 'Este producto ya no existe. Recarga la lista.');
        const body = await readJSON(request);
        let result;
        if (request.method === 'PUT') {
          const item = validateItem(body, true);
          if (!await repo.categoryExists(item.categoryId)) throw new HttpError(400, 'La categoría no existe.');
          result = await repo.update(id, item);
        } else result = await repo.remove(id, validateVersion(body?.version));
        if (!result.meta.changes) throw new HttpError(409, 'Otra sesión modificó este producto. Recarga la lista antes de volver a intentarlo.');
        return json({ categories: await repo.list(true) });
      }
      throw new HttpError(405, 'Método no permitido.');
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 503;
      if (!(error instanceof HttpError)) console.error('Menu request failed', error);
      const message = error instanceof HttpError ? error.message : 'No pudimos acceder a la carta. Inténtalo nuevamente en unos momentos.';
      if (path === '/carta' || path === '/carta.html') {
        return html(menuTemplate.replace('<!-- CATEGORY_NAV -->', '').replaceAll('<!-- ITEM_COUNT -->', '')
          .replace('<!-- MENU_SECTIONS -->', `<p role="alert">${message}</p><p><a href="/carta.html">Reintentar</a></p>`), status);
      }
      return json({ error: message }, status);
    }
  } };
}
