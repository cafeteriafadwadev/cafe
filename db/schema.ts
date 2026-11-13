import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, check, index } from 'drizzle-orm/sqlite-core';

export const categories = sqliteTable('menu_categories', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull().default(''),
  note: text('note').notNull().default(''),
  extra: text('extra').notNull().default(''),
  position: integer('position').notNull(),
  menu: text('menu').notNull().default('carta'),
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

export const adminUsers = sqliteTable('admin_users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  active: integer('active').notNull().default(1),
  credentialVersion: integer('credential_version').notNull().default(1),
  createdAt: integer('created_at').notNull(),
}, table => [check('admin_active_valid', sql`${table.active} IN (0, 1)`)]);

export const adminSessions = sqliteTable('admin_sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: text('user_id').notNull().references(() => adminUsers.id, { onDelete: 'cascade' }),
  credentialVersion: integer('credential_version').notNull(),
  expiresAt: integer('expires_at').notNull(),
}, table => [index('idx_admin_sessions_user_id').on(table.userId), index('idx_admin_sessions_expires_at').on(table.expiresAt)]);

export const authAttempts = sqliteTable('auth_attempts', {
  key: text('key').primaryKey(),
  attempts: integer('attempts').notNull(),
  expiresAt: integer('expires_at').notNull(),
}, table => [index('idx_auth_attempts_expires_at').on(table.expiresAt)]);
