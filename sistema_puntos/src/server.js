import { crearApp } from './app.js';
import { config } from './config.js';
import { ejecutarMantenimiento } from './services/mantenimiento.js';
import { iniciarPrograma, programarRefresco } from './services/programa.js';

async function mantenimiento() {
  try {
    const { clientes, errores } = await ejecutarMantenimiento();
    console.log(`Mantenimiento: ${clientes} clientes sincronizados${errores ? `, ${errores} con error` : ''}.`);
  } catch (error) {
    console.error('Mantenimiento falló', error);
  }
}

// Sin reglas no se atiende: se cargan (plataforma o copia guardada) antes de abrir el puerto.
try {
  const programa = await iniciarPrograma();
  console.log(`Reglas: ${programa.fuente}, versión ${programa.version}${programa.error ? ` (aviso: ${programa.error})` : ''}.`);
} catch (error) {
  console.error(`El sistema de puntos no arranca: ${error.message}`);
  process.exit(1);
}
programarRefresco();

crearApp().listen(config.puerto, () => {
  console.log(`Sistema de puntos en http://localhost:${config.puerto}  (caja: /caja)`);
  mantenimiento();
  setInterval(mantenimiento, config.horasMantenimiento * 60 * 60 * 1000).unref();
});
