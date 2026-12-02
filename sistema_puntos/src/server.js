import { crearApp } from './app.js';
import { config } from './config.js';
import { ejecutarMantenimiento } from './services/mantenimiento.js';

async function mantenimiento() {
  try {
    const { clientes, errores } = await ejecutarMantenimiento();
    console.log(`Mantenimiento: ${clientes} clientes sincronizados${errores ? `, ${errores} con error` : ''}.`);
  } catch (error) {
    console.error('Mantenimiento falló', error);
  }
}

crearApp().listen(config.puerto, () => {
  console.log(`Sistema de puntos en http://localhost:${config.puerto}  (caja: /caja)`);
  mantenimiento();
  setInterval(mantenimiento, config.horasMantenimiento * 60 * 60 * 1000).unref();
});
