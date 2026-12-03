# MATHBOT Studio

Consola local en español para simulación matemática y control supervisado del robot MATHBOT. La conexión predeterminada utiliza **MATHBOT Dashboard v3.0**, por Web Serial a 115200 baudios. También están disponibles una simulación explícita del protocolo Dashboard y el adaptador histórico Marlin, seleccionados por separado. La simulación matemática original permanece independiente.

## Inicio en Windows

Instala Node.js LTS, ejecuta `instalar.cmd` (usa `npm ci`) y luego `iniciar.cmd`. Abre http://127.0.0.1:5173 en Chrome o Edge. La primera instalación requiere acceso al registro npm; la aplicación local no necesita backend. No abras el HTML directamente.

Para verificar el proyecto ejecuta `npm test`, `npm run build` y `npm run test:e2e` (requiere Chrome). En simulación, referencia los ejes virtuales, mueve el robot y carga o genera una trayectoria. La simulación geométrica no reproduce dinámica ni tiempos reales.

Para conectar el controlador, revisa primero la [guía de Dashboard v3](docs/dashboard-v3.md): contiene el procedimiento supervisado, las condiciones de parada y recuperación, el estado de implementación y sus limitaciones. Conectar no arma ni mueve el robot. PICK físico permanece bloqueado, y DRY mueve físicamente el robot sin activar el imán. El estado y la posición reportados por el firmware no son mediciones independientes. No se ha validado físicamente esta integración.

La ruta Marlin conserva su protocolo y perfil histórico; no se envían sus comandos al adaptador Dashboard. La vista principal de simulación muestra valores virtuales, no la posición del robot físico. La vista 3D esquemática está inspirada en [Root 2 CNC](https://github.com/RootCNC/Root-2-CNC); no se copiaron STL. El repositorio upstream indica CC BY-NC-SA 4.0. Para documentación anterior consulta [arquitectura](docs/arquitectura.md), [protocolo histórico](docs/protocolo.md) y [calibración y riesgos](docs/integracion.md).
