import bcrypt from 'bcryptjs';
import { HttpError } from './validation.js';

export const HASH_COST = 12;
// Used only to make unknown-user attempts perform the same work as existing users.
const DUMMY_HASH = '$2b$12$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';
export const hashPassword = password => bcrypt.hash(password, HASH_COST);
export const verifyPassword = (password, hash) => bcrypt.compare(password, hash || DUMMY_HASH);

export function usernameValue(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9._@-]{3,100}$/.test(value.trim())) {
    throw new HttpError(400, 'El usuario debe tener entre 3 y 100 caracteres: letras, números, puntos, guiones o @.');
  }
  return value.trim().toLowerCase();
}
export function passwordValue(value, creating = false) {
  if (typeof value !== 'string' || !value.length || new TextEncoder().encode(value).length > 72 || (creating && value.length < 12)) {
    throw new HttpError(400, creating ? 'Usa una contraseña de al menos 12 caracteres y como máximo 72 bytes.' : 'Introduce una contraseña válida.');
  }
  return value;
}
export async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
export function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
}
export async function sameSecret(left, right) {
  const a = await digest(left);
  const b = await digest(right);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}
