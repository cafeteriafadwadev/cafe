import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, fixture } from './helpers.js';
import { menuRepository } from '../db/menu-repository.js';
import { openLocalDatabase } from '../db/local.js';
import interludio from '../interludio.json' with { type: 'json' };

const itemsOf = body => body.categories.flatMap(category => category.items);
const interludioIds = interludio.map(c => c.id);

test('Interludio is seeded as its own menu and rendered at /interludio', async () => {
  const f = await fixture();
  try {
    const data = await (await f.request('/api/menu?menu=interludio')).json();
    assert.deepEqual(data.categories.map(c => c.id), interludioIds);
    assert.ok(data.categories.every(c => c.menu === 'interludio'));
    assert.equal(itemsOf(data).length, 83);
    // A fresh database already matches interludio.json, so the revision is marked done without touching it.
    assert.ok(itemsOf(data).every(item => item.version === 1));
    interludio.forEach(category => category.items.forEach((item, index) => {
      const actual = data.categories.find(c => c.id === category.id).items[index];
      assert.equal(actual.title, item.name);
      assert.equal(actual.price, item.price);
      assert.deepEqual(actual.variants, item.variants || []);
      assert.equal(actual.description, item.description || '');
      assert.equal(actual.note, item.note || '');
    }));
    for (const path of ['/interludio', '/interludio.html']) {
      const response = await f.request(path, 'GET', undefined, {});
      assert.equal(response.status, 200);
      const html = await response.text();
      assert.match(html, /Interludio <em>Cultural<\/em>/);
      assert.match(html, /83 sabores por descubrir/);
      assert.equal(html.match(/class="carta-section"/g).length, 7);
      assert.equal(html.match(/class="dish"/g).length, 83);
      assert.match(html, /<a href="#interludio-despensa" class="chip">Despensa Fadwa<\/a>/);
      assert.match(html, /<dt>Endulzado con miel<\/dt><dd>\$3\.700<\/dd>/);
      assert.match(html, /<a href="#interludio-frios" class="chip">Fríos<\/a>/);
      assert.match(html, /<h3 class="dish-name">Latte<\/h3>[\s\S]*?<dt>Grande<\/dt><dd>\$3\.200<\/dd>/);
      assert.ok(!html.includes('<!-- MENU_SECTIONS -->'));
    }
  } finally { f.close(); }
});

test('the carta and its API stay free of Interludio categories', async () => {
  const f = await fixture();
  try {
    const carta = await (await f.request('/api/menu')).json();
    assert.equal(itemsOf(carta).length, 97);
    assert.ok(carta.categories.every(c => c.menu === 'carta'));
    assert.deepEqual(await (await f.request('/api/menu?menu=carta')).json(), carta);
    const html = await (await f.request('/carta.html')).text();
    assert.ok(!html.includes('interludio-'));
    assert.ok(!html.includes('Makdus'));
    const unknown = await f.request('/api/menu?menu=secreto');
    assert.equal(unknown.status, 404);
    assert.equal((await f.request('/interludio.html', 'POST', {})).status, 405);
  } finally { f.close(); }
});

test('admins edit Interludio products, which escape HTML and are not reseeded once deleted', async () => {
  const f = await fixture();
  try {
    const admin = await (await f.request('/api/admin/menu')).json();
    assert.deepEqual(admin.categories.filter(c => c.menu === 'interludio').map(c => c.id), interludioIds);
    const fadwich = itemsOf(admin).find(i => i.categoryId === 'interludio-salado' && i.title === 'Fadwich');
    let response = await f.request(`/api/admin/menu/${fadwich.id}`, 'PUT', { ...fadwich, title: 'Fadwich <b>', price: 6200 });
    assert.equal(response.status, 200);
    let html = await (await f.request('/interludio.html')).text();
    assert.ok(html.includes('Fadwich &lt;b&gt;'));
    assert.match(html, /\$6\.200/);
    assert.ok(!html.includes('$5.990'));
    // Moving a product into the carta takes it off the Interludio page.
    const edited = itemsOf(await response.json()).find(i => i.id === fadwich.id);
    response = await f.request(`/api/admin/menu/${fadwich.id}`, 'PUT', { ...edited, categoryId: 'sandwiches' });
    assert.equal(response.status, 200);
    assert.ok((await (await f.request('/carta.html')).text()).includes('Fadwich &lt;b&gt;'));
    assert.ok(!(await (await f.request('/interludio.html')).text()).includes('Fadwich &lt;b&gt;'));
    // A deleted Interludio product stays deleted after reopening the database.
    const makdus = itemsOf(await (await f.request('/api/admin/menu')).json()).find(i => i.title === 'Makdus');
    assert.equal((await f.request(`/api/admin/menu/${makdus.id}`, 'DELETE', { version: makdus.version })).status, 200);
    f.reopen();
    html = await (await f.request('/interludio.html')).text();
    assert.ok(!html.includes('Makdus'));
    assert.equal(itemsOf(await (await f.request('/api/menu?menu=interludio')).json()).length, 81);
  } finally { f.close(); }
});

test('an existing database gains the menu column and the Interludio seed exactly once', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'fadwa-upgrade-'));
  const previous = join(folder, 'previous-migrations');
  const filename = join(folder, 'menu.sqlite');
  try {
    // Recreate a database as production has it today: migrations 0000–0006 and the carta seeded.
    cpSync(new URL('../drizzle/', import.meta.url), previous, { recursive: true });
    for (const name of readdirSync(previous).filter(name => name.endsWith('.sql') && name >= '0007')) rmSync(join(previous, name));
    let db = openLocalDatabase(filename, pathToFileURL(previous + '/'));
    const legacy = await db.prepare('SELECT * FROM menu_categories').all();
    assert.equal(legacy.results.length, 1);
    assert.ok(!('menu' in legacy.results[0]));
    await db.prepare("INSERT INTO menu_categories (id,title,subtitle,note,extra,position) VALUES ('salado','Salado','','','',0)").run();
    await db.prepare("INSERT INTO menu_items (id,title,price,category_id) VALUES ('salado-1','Sopa del día',1500,'salado')").run();
    await db.prepare("INSERT INTO data_seeds (id) VALUES ('original-menu-v1')").run();
    db.close();

    db = openLocalDatabase(filename);
    const env = { DB: db };
    const carta = await (await app.fetch(new Request('https://cafe.test/api/menu'), env)).json();
    assert.deepEqual(carta.categories.map(c => [c.id, c.menu]), [['salado', 'carta'], ['para-llevar', 'carta']]);
    assert.deepEqual(itemsOf(carta).map(i => i.title), ['Sopa del día']);
    const seeded = await (await app.fetch(new Request('https://cafe.test/api/menu?menu=interludio'), env)).json();
    assert.equal(itemsOf(seeded).length, 83);
    await menuRepository(db).seed();
    const count = await db.prepare("SELECT count(*) AS n FROM menu_items WHERE id LIKE 'interludio-%'").first();
    assert.equal(count.n, 83);
    assert.deepEqual((await db.prepare("SELECT id FROM data_seeds WHERE id LIKE 'interludio-%' ORDER BY id").all()).results.map(r => r.id), ['interludio-menu-v1', 'interludio-menu-v2']);
    db.close();
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('a database seeded from the previous Interludio is revised once to match interludio.json', async () => {
  const f = await fixture();
  try {
    const db = f.env.DB;
    await f.request('/api/menu?menu=interludio');
    // Recreate the state left by interludio-menu-v1: no Fríos category, old content at ids that now
    // hold other products, leftovers beyond the new lists, and the usual administration changes.
    await db.batch([
      db.prepare("DELETE FROM data_seeds WHERE id = 'interludio-menu-v2'"),
      db.prepare("DELETE FROM menu_items WHERE category_id = 'interludio-frios'"),
      db.prepare("DELETE FROM menu_categories WHERE id = 'interludio-frios'"),
      db.prepare("UPDATE menu_categories SET title = 'Bocados viejos', position = 3 WHERE id = 'interludio-dulces'"),
      db.prepare("UPDATE menu_items SET title = 'Capuchino Irish Cream', price = 3500, variants = '[]' WHERE id = 'interludio-cafe-3'"),
      db.prepare("UPDATE menu_items SET price = 6200, version = 2 WHERE id = 'interludio-salado-5'"),
      db.prepare("DELETE FROM menu_items WHERE id = 'interludio-salado-7'"),
      db.prepare("UPDATE menu_items SET active = 0 WHERE id = 'interludio-despensa-1'"),
      db.prepare("INSERT INTO menu_items (id,title,price,category_id,position) VALUES ('interludio-bebidas-4','Smoothie de frutilla',3300,'interludio-bebidas',3)"),
      db.prepare("INSERT INTO menu_items (id,title,price,category_id,position) VALUES ('interludio-bebidas-7','Té helado de variedades',3000,'interludio-bebidas',6)"),
      // A leftover an administrator moved to the carta belongs to the carta now.
      db.prepare("INSERT INTO menu_items (id,title,price,category_id,position) VALUES ('interludio-bebidas-5','Milkshake de vainilla',3990,'sandwiches',4)"),
    ]);
    const created = await f.request('/api/admin/menu', 'POST', { title: 'Waffle de la casa', description: '', price: 1900, categoryId: 'interludio-dulces', active: true, note: '', variants: [] });
    assert.equal(created.status, 201);

    const data = await (await f.request('/api/menu?menu=interludio')).json();
    assert.deepEqual(data.categories.map(c => [c.id, c.title]), interludio.map(c => [c.id, c.title]));
    interludio.forEach(category => {
      const actual = data.categories.find(c => c.id === category.id).items.filter(item => item.id.startsWith(`${category.id}-`));
      assert.deepEqual(actual.map(item => [item.title, item.description, item.price, item.variants, item.note]),
        category.items.map(item => [item.name, item.description || '', item.price, item.variants || [], item.note || '']));
    });
    assert.equal(itemsOf(data).length, 84);
    assert.ok(itemsOf(data).some(item => item.title === 'Waffle de la casa'));
    assert.ok(!itemsOf(data).some(item => item.title === 'Smoothie de frutilla'));
    const versions = Object.fromEntries((await db.prepare("SELECT id, version FROM menu_items WHERE id IN ('interludio-salado-5','interludio-cafe-3','interludio-salado-7')").all()).results.map(r => [r.id, r.version]));
    assert.deepEqual(versions, { 'interludio-salado-5': 3, 'interludio-cafe-3': 2, 'interludio-salado-7': 1 });
    const carta = await (await f.request('/api/menu')).json();
    assert.equal(itemsOf(carta).length, 98);
    assert.ok(itemsOf(carta).some(item => item.id === 'interludio-bebidas-5'));

    // Applied exactly once: later edits and deletions survive further requests and restarts.
    const halawa = itemsOf(data).find(item => item.title === 'Halawa (375 g)');
    assert.equal((await f.request(`/api/admin/menu/${halawa.id}`, 'DELETE', { version: halawa.version })).status, 200);
    f.reopen();
    const after = await (await f.request('/api/menu?menu=interludio')).json();
    assert.equal(itemsOf(after).length, 83);
    assert.ok(!itemsOf(after).some(item => item.title === 'Halawa (375 g)'));
  } finally { f.close(); }
});
