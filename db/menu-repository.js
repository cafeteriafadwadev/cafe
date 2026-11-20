import originalMenu from '../menu.json' with { type: 'json' };
import interludioMenu from '../interludio.json' with { type: 'json' };

// Each menu is a page of its own; categories belong to exactly one menu.
export const MENUS = ['carta', 'interludio'];
// Seeds run once each, so deleted products are never reintroduced.
const SEEDS = [
  { id: 'original-menu-v1', menu: 'carta', categories: originalMenu },
  { id: 'interludio-menu-v1', menu: 'interludio', categories: interludioMenu },
];
// A revision brings a database seeded from an earlier version of a menu's JSON in line with it, once.
// Seeded products (`<category id>-<n>`) take the JSON's content and reappear if deleted, seeded
// leftovers are removed, and products created in administration are kept. A database seeded after
// the revision already matches its JSON, so that seed marks the revision as done.
const REVISIONS = [
  { id: 'interludio-menu-v2', seed: 'interludio-menu-v1', menu: 'interludio', categories: interludioMenu },
];

const CATEGORY_INSERT = 'INSERT INTO menu_categories (id,title,subtitle,note,extra,position,menu) SELECT ?,?,?,?,?,?,?';
const ITEM_INSERT = 'INSERT INTO menu_items (id,title,description,price,category_id,variants,note,position) SELECT ?,?,?,?,?,?,?,?';
const categoryRow = (category, position, menu) => [category.id, category.title, category.subtitle || '', category.note || '', category.extra || '', position, menu];
const itemRows = category => category.items.map((item, index) => [`${category.id}-${index + 1}`, item.name, item.description || '', item.price, category.id, JSON.stringify(item.variants || []), item.note || '', index]);
// Every statement re-checks its own marker, so a concurrent request that already applied it makes the batch a no-op.
const guard = 'WHERE NOT EXISTS (SELECT 1 FROM data_seeds WHERE id = ?)';

// D1 is injected by the Worker; local development uses the same SQL with SQLite.
export function menuRepository(db) {
  if (!db) throw new Error('Database binding DB is unavailable');
  const mark = id => db.prepare('INSERT OR IGNORE INTO data_seeds (id) VALUES (?)').bind(id);
  return {
    async seed() {
      const ids = [...SEEDS, ...REVISIONS].map(entry => entry.id);
      const done = await db.prepare(`SELECT id FROM data_seeds WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all();
      const seeded = new Set(done.results.map(row => row.id));
      for (const seed of SEEDS) {
        if (seeded.has(seed.id)) continue;
        const statements = [];
        seed.categories.forEach((category, position) => {
          statements.push(db.prepare(`${CATEGORY_INSERT} ${guard}`).bind(...categoryRow(category, position, seed.menu), seed.id));
          itemRows(category).forEach(row => statements.push(db.prepare(`${ITEM_INSERT} ${guard}`).bind(...row, seed.id)));
        });
        const covered = REVISIONS.filter(revision => revision.seed === seed.id).map(revision => revision.id);
        statements.push(...[seed.id, ...covered].map(mark));
        // One atomic, guarded batch per seed: never reseed deleted products or overwrite edits.
        await db.batch(statements);
        covered.forEach(id => seeded.add(id));
      }
      for (const revision of REVISIONS) {
        if (seeded.has(revision.id)) continue;
        const statements = revision.categories.map((category, position) => db.prepare(`${CATEGORY_INSERT} ${guard}
          ON CONFLICT(id) DO UPDATE SET title=excluded.title, subtitle=excluded.subtitle, note=excluded.note, extra=excluded.extra, position=excluded.position, menu=excluded.menu`)
          .bind(...categoryRow(category, position, revision.menu), revision.id));
        const rows = revision.categories.flatMap(itemRows);
        // Leftovers: seeded ids still on this menu that the JSON no longer lists. Products moved to another menu stay there.
        // Ids go in as one JSON array: D1 caps bound parameters per query at 100.
        statements.push(db.prepare(`DELETE FROM menu_items WHERE id NOT IN (SELECT value FROM json_each(?))
          AND category_id IN (SELECT id FROM menu_categories WHERE menu = ?)
          AND EXISTS (SELECT 1 FROM menu_categories c WHERE c.menu = ? AND substr(menu_items.id, 1, length(c.id) + 1) = c.id || '-')
          AND NOT EXISTS (SELECT 1 FROM data_seeds WHERE id = ?)`).bind(JSON.stringify(rows.map(row => row[0])), revision.menu, revision.menu, revision.id));
        // The version bump makes an administration page opened before the revision reload instead of overwriting it.
        rows.forEach(row => statements.push(db.prepare(`${ITEM_INSERT} ${guard}
          ON CONFLICT(id) DO UPDATE SET title=excluded.title, description=excluded.description, price=excluded.price, category_id=excluded.category_id,
          active=1, variants=excluded.variants, note=excluded.note, position=excluded.position, version=menu_items.version+1`).bind(...row, revision.id)));
        statements.push(mark(revision.id));
        await db.batch(statements);
      }
    },
    // Without a menu (administration) every category is returned, carta first.
    async list(includeInactive = false, menu = null) {
      const categoryQuery = db.prepare(`SELECT * FROM menu_categories ${menu ? 'WHERE menu = ?' : ''} ORDER BY menu, position, id`);
      const [categories, items] = await db.batch([
        menu ? categoryQuery.bind(menu) : categoryQuery,
        db.prepare(`SELECT * FROM menu_items ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY position, id`),
      ]);
      return categories.results.map(category => ({ ...category, items: items.results.filter(item => item.category_id === category.id).map(item => ({
        id: item.id, title: item.title, description: item.description, price: item.price,
        categoryId: item.category_id, active: item.active === 1, variants: JSON.parse(item.variants), note: item.note, version: item.version,
      })) }));
    },
    categoryExists(id) { return db.prepare('SELECT id FROM menu_categories WHERE id = ?').bind(id).first(); },
    get(id) { return db.prepare('SELECT id, version FROM menu_items WHERE id = ?').bind(id).first(); },
    create(item) {
      const id = crypto.randomUUID();
      return db.prepare('INSERT INTO menu_items (id,title,description,price,category_id,active,variants,note) VALUES (?,?,?,?,?,?,?,?)')
        .bind(id, item.title, item.description, item.price, item.categoryId, Number(item.active), JSON.stringify(item.variants), item.note).run();
    },
    update(id, item) {
      return db.prepare('UPDATE menu_items SET title=?,description=?,price=?,category_id=?,active=?,variants=?,note=?,version=version+1 WHERE id=? AND version=?')
        .bind(item.title, item.description, item.price, item.categoryId, Number(item.active), JSON.stringify(item.variants), item.note, id, item.version).run();
    },
    remove(id, version) { return db.prepare('DELETE FROM menu_items WHERE id=? AND version=?').bind(id, version).run(); },
  };
}
