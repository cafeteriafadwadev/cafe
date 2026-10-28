-- Runs before the initial seed, so it covers new and existing databases alike.
-- Not added to menu.json: the seed's plain INSERT would collide with this row.
INSERT OR IGNORE INTO `menu_categories` (`id`, `title`, `subtitle`, `note`, `extra`, `position`) VALUES ('para-llevar', 'Para Llevar', 'Tus favoritos, listos para el camino.', '', '', 6);
