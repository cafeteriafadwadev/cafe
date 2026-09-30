import originalMenu from '../menu.json' with { type: 'json' };

// D1 is injected by the Worker; local development uses the same SQL with SQLite.
export function menuRepository(db) {
  if (!db) throw new Error('Database binding DB is unavailable');
  return {
    async seed() {
      if (await db.prepare('SELECT id FROM data_seeds WHERE id = ?').bind('original-menu-v1').first()) return;
      const guard = "WHERE NOT EXISTS (SELECT 1 FROM data_seeds WHERE id = 'original-menu-v1')";
      const statements = [];
      originalMenu.forEach((category, position) => {
        statements.push(db.prepare(`INSERT INTO menu_categories (id,title,subtitle,note,extra,position) SELECT ?,?,?,?,?,? ${guard}`)
          .bind(category.id, category.title, category.subtitle || '', category.note || '', category.extra || '', position));
        category.items.forEach((item, index) => statements.push(db.prepare(`INSERT INTO menu_items (id,title,description,price,category_id,variants,note,position) SELECT ?,?,?,?,?,?,?,? ${guard}`)
          .bind(`${category.id}-${index + 1}`, item.name, item.description || '', item.price, category.id, JSON.stringify(item.variants || []), item.note || '', index)));
      });
      statements.push(db.prepare('INSERT OR IGNORE INTO data_seeds (id) VALUES (?)').bind('original-menu-v1'));
      // One atomic, guarded batch: never reseed deleted products or overwrite edits.
      await db.batch(statements);
    },
    async list(includeInactive = false) {
      const [categories, items] = await db.batch([
        db.prepare('SELECT * FROM menu_categories ORDER BY position, id'),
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
