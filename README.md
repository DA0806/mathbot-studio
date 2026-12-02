# MATHBOT Studio

Consola local en español para explorar y ejecutar trayectorias **en simulación**. El modo USB es exclusivamente de diagnóstico. Esta entrega no controla motores, homing, electroimán ni sensor reales: requiere implementar y auditar un adaptador de movimiento antes de utilizar la máquina en la defensa.

## Inicio en Windows

Instala Node.js LTS, ejecuta `instalar.cmd` (usa `npm ci`) y luego `iniciar.cmd`. Abre http://127.0.0.1:5173 en Chrome o Edge. Tras instalar dependencias, el funcionamiento local no requiere Internet ni backend. La primera instalación sí necesita acceso al registro npm. No abras el archivo HTML directamente.

Para probar: `npm test`, `npm run build` y `npm run test:e2e` (requiere Chrome instalado). En la aplicación pulsa **Referenciar XYZ**, mueve con los controles y carga el ejemplo desde Programa o genera una trayectoria. La referencia MATLAB optimizada incorpora el CSV local de Avance 2; el acceso desde la posición actual debe revisarse. La simulación es geométrica y no reproduce dinámica ni tiempos reales.

Conectar USB solicita permiso por gesto del usuario y sólo transmite M115. Con una identificación Marlin recibida, se habilitan consultas M114 y M119 en Ajustes. No se habilita movimiento por reconocer la palabra Marlin. La parada en esta versión detiene la simulación y marca recuperación; **no transmite M112**. Un paro por software nunca sustituye un paro físico independiente.

## Alcance

Incluye interfaz adaptable, vista XY y 3D esquemática, control manual virtual, validación modal de G-code, carga por archivo, consola, generador y exportaciones, y secuencia virtual de Física de nueve etapas. Preferencias de velocidad, incremento, baud y límites se guardan localmente, nunca la referencia. El núcleo de transporte maneja fragmentos y cola de una confirmación; un timeout invalida la sesión.

Incluye movimiento absoluto virtual en coordenadas de máquina, offsets de cabezal como datos persistentes (sin compensación), perfil local nombrado, una trayectoria guardada y tema claro opcional. Pendientes: adaptador físico auditado, M400, homing supervisado real, parada M112 verificada, compensación de herramienta, análisis experimental, progreso físico real, y captura/verificación física del sensor y electroimán. La UI no representa telemetría física: los valores del panel están rotulados como simulados incluso durante diagnóstico.

La vista 3D es geometría propia esquemática inspirada en [Root 2 CNC](https://github.com/RootCNC/Root-2-CNC); no se copiaron STL. El repositorio upstream indica CC BY-NC-SA 4.0. Para diseño y alcance de integración consulta [arquitectura](docs/arquitectura.md), [protocolo](docs/protocolo.md) y [calibración y riesgos](docs/integracion.md).
