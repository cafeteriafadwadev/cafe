// Reglas del programa de fidelización (fuente: estructura_niveles_recompensas.md).
// Este archivo también se sirve al navegador en /shared, así que no debe contener secretos.

export const NOMBRE_PROGRAMA = 'Club Fadwa';

export const ZONA_HORARIA = 'America/Santiago';

/** 1 punto por cada $100 CLP gastados (10 puntos por cada $1.000), antes de multiplicadores. */
export const CLP_POR_PUNTO = 100;

/** Ticket promedio; solo se usa para estimar "visitas aprox." en la interfaz. */
export const TICKET_PROMEDIO = 5000;

/** Tope de seguridad para el monto de una compra ingresada en caja. */
export const MONTO_MAXIMO_COMPRA = 1_000_000;

/**
 * Niveles de menor a mayor. `gastoMinimo` se compara con el gasto de los últimos 12 meses.
 * Cada nivel incluye los beneficios del anterior.
 */
export const NIVELES = [
  {
    clave: 'bronce',
    nombre: 'Bronce',
    emoji: '☕',
    gastoMinimo: 0,
    multiplicador: 1,
    beneficios: ['10 puntos de bienvenida al registrarte'],
  },
  {
    clave: 'plata',
    nombre: 'Plata',
    emoji: '🥈',
    gastoMinimo: 60_000,
    multiplicador: 1.15,
    beneficios: [
      'Upgrade de tamaño gratis 1 vez al mes',
      'Acceso anticipado a novedades',
      'Bebida gratis de cumpleaños',
    ],
  },
  {
    clave: 'oro',
    nombre: 'Oro',
    emoji: '🥇',
    gastoMinimo: 120_000,
    multiplicador: 1.3,
    beneficios: [
      'Upgrade de tamaño gratis 1 vez al mes',
      'Acceso anticipado a novedades',
      'Bebida gratis de cumpleaños',
      'Bebida gratis mensual automática (té, café, latte o capuccino mediano)',
      'Ofertas personalizadas',
    ],
  },
];

/** Cada cuántos meses se revisa el nivel (para bajar; subir es inmediato). */
export const MESES_REVISION_NIVEL = 12;

/** Meses sin actividad (compra, canje o uso de cupón) tras los cuales vence el saldo. */
export const MESES_EXPIRACION_PUNTOS = 12;

/** Días con puntos multiplicados. 0 = domingo … 6 = sábado. Se multiplica con el nivel. */
export const DOBLE_PUNTOS = { diasSemana: [1, 2], factor: 2 };

export const BONOS = {
  bienvenida: 10,
  cumpleanos: 200,
  /** +puntos cada vez que la racha de meses consecutivos con compra llega a un múltiplo de `cadaMeses`. */
  regularidad: { puntos: 10, cadaMeses: 2 },
};

/**
 * Beneficios de nivel que se entregan como cupones canjeables en caja.
 * Un cupón vale solo durante el mes en que se emite.
 */
export const CUPONES = {
  upgrade_mensual: { nombre: 'Upgrade de tamaño gratis', niveles: ['plata', 'oro'] },
  bebida_mensual: { nombre: 'Bebida gratis del mes (té, café, latte o capuccino mediano)', niveles: ['oro'] },
  bebida_cumpleanos: {
    nombre: 'Bebida gratis de cumpleaños',
    niveles: ['plata', 'oro'],
    soloMesCumpleanos: true,
  },
};

/** Descuento que se envía por correo a clientes en riesgo; se aplica en su próxima compra. */
export const DESCUENTO_PROMOCION = { porcentaje: 10, diasVigencia: 15 };

/**
 * Catálogo inicial de recompensas: `npm run db:semilla` lo carga solo si la base no tiene ninguna.
 * Después se administra desde Caja → Administración; editar esta lista ya no cambia la base.
 */
export const CATALOGO = [
  { codigo: 'te-sobre', nombre: 'Té en sobre gratis', puntos: 150 },
  { codigo: 'upgrade-tamano', nombre: 'Upgrade de tamaño gratis', puntos: 250 },
  { codigo: 'cafe-grano', nombre: 'Café de grano (drip/americano) gratis', puntos: 500 },
  { codigo: 'bebida-especialidad', nombre: 'Bebida especialidad gratis (latte, capuccino)', puntos: 600 },
  { codigo: 'combo-pasteleria', nombre: 'Combo bebida + pastelería (media luna o waffle solo)', puntos: 1200 },
];
