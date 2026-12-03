// Genera el módulo `/shared/reglas.js` que recibe el navegador: las mismas constantes que el
// servidor, con las reglas vigentes. Así portal y caja nunca ven reglas distintas a las del servidor.
import { reglasActuales } from '../shared/reglas.js';

export function moduloNavegador() {
  const r = reglasActuales();
  const exportar = (nombre, valor) => `export const ${nombre} = ${JSON.stringify(valor)};`;
  return [
    '// Generado por el servidor con las reglas vigentes de la plataforma. No editar.',
    exportar('NOMBRE_PROGRAMA', r.nombrePrograma),
    exportar('ZONA_HORARIA', r.zonaHoraria),
    exportar('CLP_POR_PUNTO', r.clpPorPunto),
    exportar('TICKET_PROMEDIO', r.ticketPromedio),
    exportar('MONTO_MAXIMO_COMPRA', r.montoMaximoCompra),
    exportar('NIVELES', r.niveles),
    exportar('MESES_REVISION_NIVEL', r.mesesRevisionNivel),
    exportar('MESES_EXPIRACION_PUNTOS', r.mesesExpiracionPuntos),
    exportar('DOBLE_PUNTOS', r.doblePuntos),
    exportar('BONOS', r.bonos),
    exportar('CUPONES', r.cupones),
    exportar('DESCUENTO_PROMOCION', r.descuentoPromocion),
    exportar('CATALOGO', r.catalogo),
    '',
  ].join('\n');
}
