import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularDv, esRutValido, formatearRut, normalizarRut } from '../src/shared/rut.js';

test('calcula el dígito verificador, incluidos 0 y K', () => {
  assert.equal(calcularDv('12345678'), '5');
  assert.equal(calcularDv('11111111'), '1');
  assert.equal(calcularDv('10000013'), 'K');
  assert.equal(calcularDv('10000004'), '0');
});

test('normaliza distintas formas de escribir el mismo RUT', () => {
  for (const variante of ['12.345.678-5', '12345678-5', '123456785', ' 12.345.678 - 5 ']) {
    assert.equal(normalizarRut(variante), '12345678-5');
  }
  assert.equal(normalizarRut('10.000.013-k'), '10000013-K');
});

test('rechaza RUT con dígito incorrecto o formato inválido', () => {
  assert.equal(normalizarRut('12.345.678-9'), null);
  assert.equal(normalizarRut(''), null);
  assert.equal(normalizarRut('1-9'), null);
  assert.equal(normalizarRut('12K45678-5'), null);
  assert.equal(esRutValido(undefined), false);
});

test('formatea con puntos y guion, también mientras se escribe', () => {
  assert.equal(formatearRut('123456785'), '12.345.678-5');
  assert.equal(formatearRut('99999993'), '9.999.999-3');
  assert.equal(formatearRut('1'), '1');
  assert.equal(formatearRut('12'), '1-2');
});
