import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aplicarDescuento,
  calcularPuntosCompra,
  claveMes,
  correspondeBonoRegularidad,
  esDiaDoblePuntos,
  estadoRacha,
  largoRacha,
  mesAnterior,
  nivelPorGasto,
  nivelTrasRevision,
  progresoNivel,
  requisitoMantencion,
} from '../src/shared/calculos.js';

// Mediodía UTC cae el mismo día en Chile (UTC-3/-4).
const MIERCOLES = new Date('2025-01-15T15:00:00Z');
const LUNES = new Date('2025-02-10T15:00:00Z');
const MARTES = new Date('2025-02-11T15:00:00Z');

test('días de doble puntos: lunes y martes en hora de Chile', () => {
  assert.equal(esDiaDoblePuntos(LUNES), true);
  assert.equal(esDiaDoblePuntos(MARTES), true);
  assert.equal(esDiaDoblePuntos(MIERCOLES), false);
  // Martes 23:30 en Chile ya es miércoles en UTC: sigue contando como martes.
  assert.equal(esDiaDoblePuntos(new Date('2025-02-12T02:30:00Z')), true);
});

test('puntos por compra: base × nivel × día, redondeado', () => {
  assert.equal(calcularPuntosCompra(5000, 'bronce', MIERCOLES).puntos, 50);
  assert.equal(calcularPuntosCompra(5999, 'bronce', MIERCOLES).puntos, 59); // solo cientos completos
  assert.equal(calcularPuntosCompra(999, 'bronce', MIERCOLES).puntos, 9);
  assert.equal(calcularPuntosCompra(99, 'bronce', MIERCOLES).puntos, 0);
  assert.equal(calcularPuntosCompra(5000, 'plata', MIERCOLES).puntos, 58); // 57,5
  assert.equal(calcularPuntosCompra(5000, 'oro', MIERCOLES).puntos, 65);
  assert.equal(calcularPuntosCompra(10000, 'plata', MIERCOLES).puntos, 115);
});

test('doble puntos se multiplica con el nivel', () => {
  const oroLunes = calcularPuntosCompra(5000, 'oro', LUNES);
  assert.equal(oroLunes.factorDia, 2);
  assert.equal(oroLunes.multiplicadorTotal, 2.6);
  assert.equal(oroLunes.puntos, 130);
  assert.equal(calcularPuntosCompra(5000, 'bronce', LUNES).puntos, 100);
});

test('nivel según gasto de 12 meses, con umbrales exactos', () => {
  assert.equal(nivelPorGasto(0).clave, 'bronce');
  assert.equal(nivelPorGasto(59_999).clave, 'bronce');
  assert.equal(nivelPorGasto(60_000).clave, 'plata');
  assert.equal(nivelPorGasto(119_999).clave, 'plata');
  assert.equal(nivelPorGasto(120_000).clave, 'oro');
});

test('revisión anual: mantiene si cumple, baja un solo nivel si no', () => {
  assert.equal(nivelTrasRevision('oro', 130_000), 'oro');
  assert.equal(nivelTrasRevision('oro', 80_000), 'plata');
  assert.equal(nivelTrasRevision('oro', 0), 'plata'); // degradación suave: no cae directo a bronce
  assert.equal(nivelTrasRevision('plata', 0), 'bronce');
  assert.equal(nivelTrasRevision('bronce', 0), 'bronce');
  assert.equal(nivelTrasRevision('plata', 125_000), 'oro');
});

test('progreso y mantención de nivel', () => {
  assert.deepEqual(progresoNivel('bronce', 30_000), {
    siguiente: { clave: 'plata', nombre: 'Plata', emoji: '🥈', gastoMinimo: 60_000 },
    falta: 30_000,
    porcentaje: 50,
    visitasAprox: 6,
  });
  assert.equal(progresoNivel('oro', 500_000).siguiente, null);
  assert.equal(requisitoMantencion('bronce', 0), null);
  assert.deepEqual(requisitoMantencion('plata', 50_000), { gastoMinimo: 60_000, falta: 10_000, cumple: false });
});

test('meses y racha cruzando el cambio de año', () => {
  assert.equal(mesAnterior('2026-01'), '2025-12');
  assert.equal(mesAnterior('2026-10'), '2026-09');
  assert.equal(claveMes(new Date('2026-01-01T02:00:00Z')), '2025-12'); // aún 31-dic en Chile

  const meses = ['2025-11', '2025-12', '2026-01', '2025-08'];
  assert.equal(largoRacha(meses, '2026-01'), 3);
  assert.equal(largoRacha(meses, '2025-08'), 1);
  assert.equal(largoRacha(meses, '2026-02'), 0);
});

test('bono de regularidad cada 2 meses seguidos', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(correspondeBonoRegularidad), [false, true, false, true, false, true]);
  assert.equal(correspondeBonoRegularidad(0), false);
});

test('estado de racha para mostrar al cliente', () => {
  // Compró el mes pasado y no este: racha viva, con bono si vuelve este mes.
  assert.deepEqual(estadoRacha(['2026-08'], '2026-09'), { meses: 1, visitoEsteMes: false, faltanMeses: 1 });
  // Ya compró este mes y completó 2: el próximo bono está a 2 meses.
  assert.deepEqual(estadoRacha(['2026-08', '2026-09'], '2026-09'), { meses: 2, visitoEsteMes: true, faltanMeses: 2 });
  // Última compra hace 2 meses: racha perdida.
  assert.deepEqual(estadoRacha(['2026-07'], '2026-09'), { meses: 0, visitoEsteMes: false, faltanMeses: 2 });
});

test('descuento porcentual redondeado al peso', () => {
  assert.deepEqual(aplicarDescuento(5000, 10), { descuento: 500, montoFinal: 4500 });
  assert.deepEqual(aplicarDescuento(4990, 10), { descuento: 499, montoFinal: 4491 });
  assert.deepEqual(aplicarDescuento(1995, 10), { descuento: 200, montoFinal: 1795 }); // 199,5 → 200
  assert.deepEqual(aplicarDescuento(4, 10), { descuento: 0, montoFinal: 4 });
});
