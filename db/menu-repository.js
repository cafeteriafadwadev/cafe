import originalMenu from '../menu.json' with { type: 'json' };
import interludioMenu from '../interludio.json' with { type: 'json' };

// Each menu is a page of its own; categories belong to exactly one menu.
export const MENUS = ['carta', 'interludio'];
// Seeds run once each, so deleted products are never reintroduced.
const SEEDS = [
  { id: 'original-menu-v1', menu: 'carta', categories: originalMenu },
  { id: 'interludio-menu-v1', menu: 'interludio', categories: interludioMenu },
];

// D1 is injected by the Worker; local development uses the same SQL with SQLite.
export function menuRepository(db) {
  if (!db) throw new Error('Database binding DB is unavailable');
  return {
    async seed() {
      const done = await db.prepare(`SELECT id FROM data_seeds WHERE id IN (${SEEDS.map(() => '?').join(',')})`).bind(...SEEDS.map(seed => seed.id)).all();
      const seeded = new Set(done.results.map(row => row.id));
      for (const seed of SEEDS) {
        if (seeded.has(seed.id)) continue;
        const guard = 'WHERE NOT EXISTS (SELECT 1 FROM data_seeds WHERE id = ?)';
        const statements = [];
        seed.categories.forEach((category, position) => {
          statements.push(db.prepare(`INSERT INTO menu_categories (id,title,subtitle,note,extra,position,menu) SELECT ?,?,?,?,?,?,? ${guard}`)
            .bind(category.id, category.title, category.subtitle || '', category.note || '', category.extra || '', position, seed.menu, seed.id));
          category.items.forEach((item, index) => statements.push(db.prepare(`INSERT INTO menu_items (id,title,description,price,category_id,variants,note,position) SELECT ?,?,?,?,?,?,?,? ${guard}`)
            .bind(`${category.id}-${index + 1}`, item.name, item.description || '', item.price, category.id, JSON.stringify(item.variants || []), item.note || '', index, seed.id)));
        });
        statements.push(db.prepare('INSERT OR IGNORE INTO data_seeds (id) VALUES (?)').bind(seed.id));
        // One atomic, guarded batch per seed: never reseed deleted products or overwrite edits.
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
