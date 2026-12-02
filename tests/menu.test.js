import test from 'node:test';
import assert from 'node:assert/strict';
import { app, fixture } from './helpers.js';
import { menuRepository } from '../db/menu-repository.js';
import original from '../menu.json' with { type: 'json' };

const adminHeaders = { 'oai-authenticated-user-id': 'test-admin', 'oai-authenticated-user-email': 'admin@example.com' };
const sample = { title: 'Café de prueba', description: 'Descripción', price: 3200, categoryId: 'calientes', active: true, variants: [{ name: 'Grande', price: 3800 }], note: 'Nota' };
const itemsOf = body => body.categories.flatMap(category => category.items);

test('migrates all original products and renders the menu from the database', async () => {
  const f = await fixture();
  try {
    const response = await f.request('/api/menu', 'GET', undefined, {});
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(itemsOf(data).length, 97);
    for (const category of original) {
      const actual = data.categories.find(c => c.id === category.id);
      category.items.forEach((item, index) => {
        assert.equal(actual.items[index].title, item.name);
        assert.equal(actual.items[index].price, item.price);
        assert.deepEqual(actual.items[index].variants, item.variants || []);
      });
    }
    const html = await (await f.request('/carta.html', 'GET', undefined, {})).text();
    assert.match(html, /97 sabores por descubrir/);
    assert.match(html, /class="menu-grid"/);
    assert.ok(!html.includes('<!-- MENU_SECTIONS -->'));
  } finally { f.close(); }
});

test('CRUD persists across connections, separates inactive products and prevents stale updates', async () => {
  const f = await fixture();
  try {
    let response = await f.request('/api/admin/menu', 'POST', sample);
    assert.equal(response.status, 201);
    let item = itemsOf(await response.json()).find(i => i.title === sample.title);
    f.reopen();
    assert.ok(itemsOf(await (await f.request('/api/menu')).json()).some(i => i.id === item.id));
    response = await f.request(`/api/admin/menu/${item.id}`, 'PUT', { ...item, title: '<script>alert(1)</script>', price: 4100, categoryId: 'dulces', active: false });
    assert.equal(response.status, 200);
    const edited = itemsOf(await response.json()).find(i => i.id === item.id);
    assert.equal(edited.price, 4100);
    assert.equal(edited.categoryId, 'dulces');
    assert.deepEqual(edited.variants, sample.variants);
    assert.ok(!itemsOf(await (await f.request('/api/menu')).json()).some(i => i.id === item.id));
    assert.equal((await f.request(`/api/admin/menu/${item.id}`, 'PUT', item)).status, 409);
    assert.equal((await f.request(`/api/admin/menu/${item.id}`, 'DELETE', { version: item.version })).status, 409);
    response = await f.request(`/api/admin/menu/${item.id}`, 'PUT', { ...edited, active: true });
    item = itemsOf(await response.json()).find(i => i.id === item.id);
    const html = await (await f.request('/carta.html')).text();
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.equal((await f.request(`/api/admin/menu/${item.id}`, 'DELETE', { version: item.version })).status, 200);
    f.reopen();
    assert.ok(!itemsOf(await (await f.request('/api/admin/menu')).json()).some(i => i.id === item.id));
    // Deleting an original item must not cause the seed to reintroduce it.
    const originalItem = itemsOf(await (await f.request('/api/menu')).json())[0];
    await f.request(`/api/admin/menu/${originalItem.id}`, 'DELETE', { version: originalItem.version });
    f.reopen();
    assert.ok(!itemsOf(await (await f.request('/api/menu')).json()).some(i => i.id === originalItem.id));
  } finally { f.close(); }
});

test('rejects unauthorized access, cross-origin writes and invalid input', async () => {
  const f = await fixture();
  try {
    assert.equal((await f.request('/api/admin/menu', 'GET', undefined, {})).status, 401);
    assert.equal((await f.request('/api/admin/menu', 'POST', sample, {})).status, 401);
    assert.equal((await f.request('/api/admin/menu', 'POST', sample, adminHeaders)).status, 401);
    for (const payload of [{ ...sample, title: '' }, { ...sample, title: '   ' }, { ...sample, price: '' }, { ...sample, price: null }, { ...sample, price: -1 }, { ...sample, price: 2.5 }, { ...sample, price: undefined }, { ...sample, categoryId: 'unknown' }, { ...sample, active: 'true' }]) {
      assert.equal((await f.request('/api/admin/menu', 'POST', payload)).status, 400);
    }
    const response = await app.fetch(new Request('https://cafe.test/api/admin/menu', { method: 'POST', headers: { ...f.headers(), origin: 'https://evil.test', 'content-type': 'application/json' }, body: JSON.stringify(sample) }), f.env);
    assert.equal(response.status, 403);
    assert.equal((await f.request('/api/admin/menu', 'POST', { ...sample, price: 0 })).status, 201);
    const item = itemsOf(await (await f.request('/api/menu')).json())[0];
    for (const method of ['PUT', 'DELETE']) assert.equal((await f.request(`/api/admin/menu/${item.id}`, method, item, {})).status, 401);
    await f.env.DB.prepare('UPDATE admin_users SET active=0 WHERE username=?').bind('admin').run();
    assert.equal((await f.request('/api/admin/menu')).status, 401);
  } finally { f.close(); }
});

test('Para Llevar is offered to admins and stays off the menu until it has products', async () => {
  const f = await fixture();
  try {
    const { categories } = await (await f.request('/api/admin/menu')).json();
    assert.deepEqual(categories.filter(c => c.menu === 'carta').map(c => c.id), [...original.map(c => c.id), 'para-llevar']);
    assert.ok(!(await (await f.request('/carta.html')).text()).includes('Para Llevar'));
    assert.equal((await f.request('/api/admin/menu', 'POST', { ...sample, categoryId: 'para-llevar' })).status, 201);
    assert.match(await (await f.request('/carta.html')).text(), /id="heading-para-llevar">Para Llevar<\/h2><p class="section-subtitle">Tus favoritos, listos para el camino\.<\/p>/);
  } finally { f.close(); }
});

test('empty database menu remains empty after deleting every item and reseeding', async () => {
  const f = await fixture();
  try {
    const menu = await (await f.request('/api/menu')).json();
    const repo = menuRepository(f.env.DB);
    for (const item of itemsOf(menu)) await repo.remove(item.id, item.version);
    f.reopen();
    assert.equal(itemsOf(await (await f.request('/api/menu')).json()).length, 0);
    assert.match(await (await f.request('/carta.html')).text(), /Pronto tendremos nuevos sabores/);
  } finally { f.close(); }
});
