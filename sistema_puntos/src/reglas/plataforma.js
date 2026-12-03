// Adapta la definición que publica la plataforma (snake_case) a la forma interna del club
// (camelCase). La plataforma ya valida con un esquema estricto; aquí solo se comprueba lo
// imprescindible para no aplicar a medias un mensaje corrupto o de otra versión del contrato.

export class ReglasInvalidas extends Error {}

const falla = (mensaje) => {
  throw new ReglasInvalidas(`Reglas de la plataforma inválidas: ${mensaje}`);
};
const objeto = (v, ruta) => (v && typeof v === 'object' && !Array.isArray(v) ? v : falla(`${ruta} debe ser un objeto`));
const lista = (v, ruta) => (Array.isArray(v) ? v : falla(`${ruta} debe ser una lista`));
const entero = (v, ruta, min = 0) => (Number.isSafeInteger(v) && v >= min ? v : falla(`${ruta} debe ser un entero ≥ ${min}`));
const numero = (v, ruta) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : falla(`${ruta} debe ser un número positivo`));
const texto = (v, ruta) => (typeof v === 'string' && v.trim() ? v : falla(`${ruta} debe ser un texto`));

export function adaptarReglas(json) {
  const r = objeto(json, 'reglas');
  const niveles = lista(r.niveles, 'niveles').map((n, i) => {
    const ruta = `niveles[${i}]`;
    objeto(n, ruta);
    return {
      clave: texto(n.clave, `${ruta}.clave`),
      nombre: texto(n.nombre, `${ruta}.nombre`),
      emoji: typeof n.emoji === 'string' ? n.emoji : '',
      gastoMinimo: entero(n.gasto_minimo, `${ruta}.gasto_minimo`),
      multiplicador: numero(n.multiplicador, `${ruta}.multiplicador`),
      beneficios: lista(n.beneficios, `${ruta}.beneficios`).map((b) => texto(b, `${ruta}.beneficios`)),
    };
  });
  if (niveles.length === 0 || niveles[0].gastoMinimo !== 0) falla('el primer nivel debe partir en gasto 0');
  const claves = new Set(niveles.map((n) => n.clave));
  if (claves.size !== niveles.length) falla('hay niveles con la misma clave');

  const dp = objeto(r.doble_puntos, 'doble_puntos');
  const bonos = objeto(r.bonos, 'bonos');
  const reg = objeto(bonos.regularidad, 'bonos.regularidad');
  const desc = objeto(r.descuento_promocion, 'descuento_promocion');
  const cupones = {};
  for (const [clave, c] of Object.entries(objeto(r.cupones, 'cupones'))) {
    objeto(c, `cupones.${clave}`);
    const niv = lista(c.niveles, `cupones.${clave}.niveles`);
    if (niv.length === 0 || niv.some((x) => !claves.has(x))) falla(`cupones.${clave}.niveles apunta a un nivel que no existe`);
    cupones[clave] = { nombre: texto(c.nombre, `cupones.${clave}.nombre`), niveles: niv, soloMesCumpleanos: c.solo_mes_cumpleanos === true };
  }
  return {
    nombrePrograma: texto(r.nombre_programa, 'nombre_programa'),
    zonaHoraria: texto(r.zona_horaria, 'zona_horaria'),
    clpPorPunto: entero(r.clp_por_punto, 'clp_por_punto', 1),
    ticketPromedio: entero(r.ticket_promedio, 'ticket_promedio', 1),
    montoMaximoCompra: entero(r.monto_maximo_compra, 'monto_maximo_compra', 1),
    niveles,
    mesesRevisionNivel: entero(r.meses_revision_nivel, 'meses_revision_nivel', 1),
    mesesExpiracionPuntos: entero(r.meses_expiracion_puntos, 'meses_expiracion_puntos', 1),
    doblePuntos: {
      diasSemana: lista(dp.dias_semana, 'doble_puntos.dias_semana').map((d) => entero(d, 'doble_puntos.dias_semana')),
      factor: entero(dp.factor, 'doble_puntos.factor', 1),
    },
    bonos: {
      bienvenida: entero(bonos.bienvenida, 'bonos.bienvenida'),
      cumpleanos: entero(bonos.cumpleanos, 'bonos.cumpleanos'),
      regularidad: { puntos: entero(reg.puntos, 'bonos.regularidad.puntos'), cadaMeses: entero(reg.cada_meses, 'bonos.regularidad.cada_meses', 1) },
    },
    cupones,
    descuentoPromocion: {
      porcentaje: entero(desc.porcentaje, 'descuento_promocion.porcentaje', 1),
      diasVigencia: entero(desc.dias_vigencia, 'descuento_promocion.dias_vigencia', 1),
    },
    catalogo: lista(r.catalogo, 'catalogo').map((c, i) => {
      objeto(c, `catalogo[${i}]`);
      return {
        codigo: texto(c.codigo, `catalogo[${i}].codigo`),
        nombre: texto(c.nombre, `catalogo[${i}].nombre`),
        descripcion: typeof c.descripcion === 'string' ? c.descripcion : '',
        puntos: entero(c.puntos, `catalogo[${i}].puntos`, 1),
        activa: c.activa !== false,
      };
    }),
  };
}
