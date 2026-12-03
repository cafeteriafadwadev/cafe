-- Esquema del sistema de puntos. Idempotente: se puede ejecutar varias veces.

CREATE TABLE IF NOT EXISTS usuarios (
  id                 SERIAL PRIMARY KEY,
  usuario            TEXT NOT NULL UNIQUE,
  nombre             TEXT NOT NULL,
  password_hash      TEXT NOT NULL,
  rol                TEXT NOT NULL CHECK (rol IN ('cajero', 'admin')),
  activo             BOOLEAN NOT NULL DEFAULT TRUE,
  intentos_fallidos  INTEGER NOT NULL DEFAULT 0,
  bloqueado_hasta    TIMESTAMPTZ,
  creado_en          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS clientes (
  id                    SERIAL PRIMARY KEY,
  rut                   TEXT NOT NULL UNIQUE,              -- forma canónica "12345678-5"
  nombre                TEXT NOT NULL,
  email                 TEXT,
  telefono              TEXT,
  fecha_nacimiento      DATE,
  pin_hash              TEXT NOT NULL,
  nivel                 TEXT NOT NULL DEFAULT 'bronce', -- clave de un nivel definido en la plataforma
  nivel_desde           TIMESTAMPTZ NOT NULL DEFAULT now(), -- base de la revisión anual
  saldo_puntos          INTEGER NOT NULL DEFAULT 0 CHECK (saldo_puntos >= 0),
  ultima_actividad      TIMESTAMPTZ,                        -- última compra, canje o cupón usado
  intentos_fallidos     INTEGER NOT NULL DEFAULT 0,
  bloqueado_hasta       TIMESTAMPTZ,
  creado_en             TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- El programa de referidos se eliminó; se quitan sus columnas de las bases que ya existían.
ALTER TABLE clientes DROP COLUMN IF EXISTS referido_por, DROP COLUMN IF EXISTS bono_referido_pagado;

CREATE TABLE IF NOT EXISTS recompensas (
  id           SERIAL PRIMARY KEY,
  codigo       TEXT NOT NULL UNIQUE,
  nombre       TEXT NOT NULL,
  descripcion  TEXT,
  puntos       INTEGER NOT NULL CHECK (puntos > 0),
  activa       BOOLEAN NOT NULL DEFAULT TRUE -- FALSE = eliminada por un admin (se puede restaurar)
);
-- Columna agregada después de la primera versión; así también llega a bases ya creadas.
ALTER TABLE recompensas ADD COLUMN IF NOT EXISTS descripcion TEXT;

CREATE TABLE IF NOT EXISTS compras (
  id             SERIAL PRIMARY KEY,
  cliente_id     INTEGER NOT NULL REFERENCES clientes (id),
  monto          INTEGER NOT NULL CHECK (monto > 0),
  nivel          TEXT NOT NULL,
  multiplicador  NUMERIC(4, 2) NOT NULL,
  factor_dia     SMALLINT NOT NULL,
  puntos         INTEGER NOT NULL,
  usuario_id     INTEGER REFERENCES usuarios (id),
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS compras_cliente_fecha ON compras (cliente_id, creado_en);

CREATE TABLE IF NOT EXISTS canjes (
  id             SERIAL PRIMARY KEY,
  cliente_id     INTEGER NOT NULL REFERENCES clientes (id),
  recompensa_id  INTEGER NOT NULL REFERENCES recompensas (id),
  puntos         INTEGER NOT NULL,
  usuario_id     INTEGER REFERENCES usuarios (id),
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Libro de puntos: toda variación del saldo queda registrada aquí.
CREATE TABLE IF NOT EXISTS movimientos_puntos (
  id           SERIAL PRIMARY KEY,
  cliente_id   INTEGER NOT NULL REFERENCES clientes (id),
  tipo         TEXT NOT NULL CHECK (tipo IN (
                 'bienvenida', 'compra', 'regularidad', 'cumpleanos',
                 'referido', 'canje', 'expiracion', 'ajuste')),
  puntos       INTEGER NOT NULL,
  descripcion  TEXT NOT NULL,
  referencia   TEXT, -- impide bonos duplicados, p. ej. '2026-09' para regularidad o '2026' para cumpleaños
  compra_id    INTEGER REFERENCES compras (id),
  canje_id     INTEGER REFERENCES canjes (id),
  usuario_id   INTEGER REFERENCES usuarios (id),
  creado_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (cliente_id, tipo, referencia)
);
CREATE INDEX IF NOT EXISTS movimientos_cliente_fecha ON movimientos_puntos (cliente_id, creado_en DESC);

-- Beneficios de nivel canjeables en caja. Solo valen durante el mes `periodo` ("YYYY-MM").
CREATE TABLE IF NOT EXISTS cupones (
  id          SERIAL PRIMARY KEY,
  cliente_id  INTEGER NOT NULL REFERENCES clientes (id),
  tipo        TEXT NOT NULL, -- clave de un cupón definido en la plataforma
  periodo     TEXT NOT NULL,
  usado_en    TIMESTAMPTZ,
  usuario_id  INTEGER REFERENCES usuarios (id),
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (cliente_id, tipo, periodo)
);

CREATE TABLE IF NOT EXISTS historial_niveles (
  id              SERIAL PRIMARY KEY,
  cliente_id      INTEGER NOT NULL REFERENCES clientes (id),
  nivel_anterior  TEXT NOT NULL,
  nivel_nuevo     TEXT NOT NULL,
  motivo          TEXT NOT NULL CHECK (motivo IN ('subida', 'revision_anual')),
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Se guarda el hash SHA-256 del token, nunca el token de la cookie.
CREATE TABLE IF NOT EXISTS sesiones (
  token_hash  TEXT PRIMARY KEY,
  tipo        TEXT NOT NULL CHECK (tipo IN ('staff', 'cliente')),
  sujeto_id   INTEGER NOT NULL,
  expira_en   TIMESTAMPTZ NOT NULL
);

-- Descuento de reactivación enviado por correo. Se aplica en caja buscando al cliente por RUT.
CREATE TABLE IF NOT EXISTS codigos_descuento (
  id          SERIAL PRIMARY KEY,
  cliente_id  INTEGER NOT NULL REFERENCES clientes (id),
  codigo      TEXT NOT NULL UNIQUE,
  porcentaje  SMALLINT NOT NULL CHECK (porcentaje > 0 AND porcentaje <= 100),
  expira_en   TIMESTAMPTZ NOT NULL,
  usado_en    TIMESTAMPTZ,
  compra_id   INTEGER REFERENCES compras (id),
  usuario_id  INTEGER REFERENCES usuarios (id), -- quien lo aplicó en caja
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS codigos_descuento_cliente ON codigos_descuento (cliente_id);

-- Los niveles y los tipos de cupón los define la plataforma: ya no se fijan en la base.
ALTER TABLE clientes DROP CONSTRAINT IF EXISTS clientes_nivel_check;
ALTER TABLE cupones DROP CONSTRAINT IF EXISTS cupones_tipo_check;

-- Versión de las reglas con que se calculó cada compra (auditoría de qué regla se aplicó).
ALTER TABLE compras ADD COLUMN IF NOT EXISTS regla_version INTEGER;
ALTER TABLE compras ADD COLUMN IF NOT EXISTS regla_huella TEXT;

-- Última definición recibida de la plataforma: permite atender si la plataforma no responde.
CREATE TABLE IF NOT EXISTS programa_reglas (
  id          SMALLINT PRIMARY KEY CHECK (id = 1),
  version     INTEGER NOT NULL,
  huella      TEXT NOT NULL,
  reglas      JSONB NOT NULL,
  obtenido_en TIMESTAMPTZ NOT NULL
);
