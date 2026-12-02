# MATHBOT Studio

Consola local en español para simular trayectorias y diagnosticar equipos Marlin por USB. El panel de equipo físico dispone de una integración supervisada y condicionada a un perfil medido y a un firmware MATHBOT coincidente. El firmware provisional incluido anuncia movimiento bloqueado; no hay calibración ni validación física en esta entrega.

## Inicio en Windows

Instala Node.js LTS, ejecuta `instalar.cmd` (usa `npm ci`) y luego `iniciar.cmd`. Abre http://127.0.0.1:5173 en Chrome o Edge. Tras instalar dependencias, el funcionamiento local no requiere Internet ni backend. La primera instalación sí necesita acceso al registro npm. No abras el archivo HTML directamente.

Para probar: `npm test`, `npm run build` y `npm run test:e2e` (requiere Chrome instalado). En la aplicación pulsa **Referenciar XYZ**, mueve con los controles y carga el ejemplo desde Programa o genera una trayectoria. La referencia MATLAB optimizada incorpora el CSV local de Avance 2; el acceso desde la posición actual debe revisarse. La simulación es geométrica y no reproduce dinámica ni tiempos reales.

Conectar USB solicita permiso y consulta M115; sólo si identifica MATHBOT-XYZ con Marlin 2.1.3 consulta M790. Marlin genérico conserva M114 y M119 de diagnóstico. Para autorizar movimiento se requiere además 115200 baudios, capacidad EMERGENCY_PARSER, MOTION:1, perfil válido con SHA-256 idéntico al compilado y revisión explícita de la sesión. El hash comprueba bytes, no autentica el equipo. La parada intenta M112 sin esperar el ACK pendiente cuando la identidad y la capacidad están confirmadas; exige recuperación y no sustituye la parada física independiente.

## Alcance

Incluye interfaz adaptable, vista XY y 3D esquemática, control manual virtual, validación modal de G-code, carga por archivo, consola, generador y exportaciones, y secuencia virtual de Física de nueve etapas. Preferencias de velocidad, incremento, baud y límites se guardan localmente, nunca la referencia. El núcleo de transporte maneja fragmentos y cola de una confirmación; un timeout invalida la sesión.

El panel **Equipo físico** guía mediciones por eje, geometría, origen y revisión. Completa también los datos de drivers en el JSON, expórtalo, úsalo para construir el firmware y vuelve a importar exactamente los mismos bytes. Guardar o importar no autoriza movimiento. Las instrucciones de construcción están en `MATHBOT_Firmware/`. El homing consulta topes y establece G21, G90 y G92.1; después de homing, los movimientos se validan por eje y cada segmento espera M400 y M114. M114 sólo refleja lo informado por el firmware, no una medición independiente. El programa se prevalida, requiere confirmar trayectoria y despeje, y se transmite normalizado, un segmento a la vez; programas grandes pueden tardar mucho. La referencia MATLAB usa alturas simuladas y se bloquea para ejecución física directa; necesita una transformación explícita y auditada que esta entrega no realiza. Una pérdida de USB puede ocurrir después de aceptar un movimiento que continuará. La parada o pérdida invalida referencia y autorización, sin reanudación automática. Los auxiliares permanecen bloqueados por el firmware provisional. El panel de telemetría general muestra valores simulados; la posición reportada por el firmware aparece en el panel físico.

La vista 3D es geometría propia esquemática inspirada en [Root 2 CNC](https://github.com/RootCNC/Root-2-CNC); no se copiaron STL. El repositorio upstream indica CC BY-NC-SA 4.0. Para diseño y alcance de integración consulta [arquitectura](docs/arquitectura.md), [protocolo](docs/protocolo.md) y [calibración y riesgos](docs/integracion.md).
