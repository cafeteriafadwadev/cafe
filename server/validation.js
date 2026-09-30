export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = message => { throw new HttpError(400, message); };
function text(value, label, max, required = false) {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) fail(`${label}: introduce un texto válido${required ? ' (obligatorio)' : ''}.`);
  return value.trim();
}
function price(value) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 999999999) fail('El precio es obligatorio y debe ser un número entero de pesos, igual o mayor que cero.');
  return value;
}
export function validateVersion(value) {
  if (!Number.isSafeInteger(value) || value < 1) fail('La versión del producto no es válida. Recarga la lista.');
  return value;
}
export function validateItem(body, editing = false) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('Producto no válido.');
  if (typeof body.active !== 'boolean') fail('Selecciona un estado válido.');
  const variants = body.variants ?? [];
  if (!Array.isArray(variants) || variants.length > 20) fail('Las variantes no son válidas.');
  return {
    title: text(body.title, 'Título', 160, true),
    description: text(body.description ?? '', 'Descripción', 2000),
    price: price(body.price), categoryId: text(body.categoryId, 'Categoría', 100, true),
    active: body.active, note: text(body.note ?? '', 'Nota', 500),
    variants: variants.map(v => ({ name: text(v?.name, 'Nombre de variante', 160, true), price: price(v?.price) })),
    ...(editing ? { version: validateVersion(body.version) } : {}),
  };
}
