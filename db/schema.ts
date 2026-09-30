import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, check } from 'drizzle-orm/sqlite-core';

export const categories = sqliteTable('menu_categories', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull().default(''),
  note: text('note').notNull().default(''),
  extra: text('extra').notNull().default(''),
  position: integer('position').notNull(),
});

export const items = sqliteTable('menu_items', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  price: integer('price').notNull(),
  categoryId: text('category_id').notNull().references(() => categories.id),
  active: integer('active').notNull().default(1),
  variants: text('variants').notNull().default('[]'),
  note: text('note').notNull().default(''),
  position: integer('position').notNull().default(10000),
  version: integer('version').notNull().default(1),
}, table => [
  check('title_required', sql`length(trim(${table.title})) BETWEEN 1 AND 160`),
  check('price_valid', sql`typeof(${table.price}) = 'integer' AND ${table.price} BETWEEN 0 AND 999999999`),
  check('active_valid', sql`${table.active} IN (0, 1)`),
  check('variants_valid', sql`json_valid(${table.variants})`),
]);

export const seeds = sqliteTable('data_seeds', { id: text('id').primaryKey() });
