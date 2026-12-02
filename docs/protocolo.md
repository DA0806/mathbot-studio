# Protocolo y diagnóstico

El adaptador espera dos segundos antes de M115 para permitir el arranque de la placa. Acepta `start` sólo en esa ventana; un reinicio posterior invalida la sesión. Las transiciones y consultas USB son mutuamente excluyentes.

Web Serial requiere Chrome o Edge en localhost, un puerto elegido por el usuario y baud configurado. El transporte enmarca líneas fragmentadas, conserva un lector, libera recursos y envía líneas; la cola permite una instrucción en vuelo. Un error o timeout invalida la cola para impedir asociar un `ok` tardío a una instrucción posterior. Una desconexión o `start` inesperado invalida referencia y programa.

El adaptador tipado Marlin de diagnóstico se usa en la conexión USB y se prueba con un transporte falso. M115 se usa para identificación. M114 y M119 se ofrecen únicamente si la cadena recibida contiene una identidad Marlin; esto es diagnóstico y no prueba versión, capacidades o seguridad. No existe envío libre. No hay control físico implementado y no se envían G28/G1/G92/M400/M112 ni comandos de sensor o electroimán.

En una integración futura, `ok` significa aceptación, no finalización de movimiento. M400 debe esperar el planificador, con timeout fatal y sin reanudación automática. M112 es una parada software dependiente del firmware y su configuración, y puede depender de EMERGENCY_PARSER; no reemplaza paro físico. Referencias: [host interface](https://marlinfw.org/docs/features/host_interface.html), [M400](https://marlinfw.org/docs/gcode/M400.html), [M112](https://marlinfw.org/docs/gcode/M112.html), [Web Serial](https://developer.chrome.com/docs/capabilities/serial).

El parser admite G0/G1, G20/G21, G90/G91, G92, coordenadas XYZ y F, comentarios entre paréntesis o tras punto y coma. Resuelve estado modal a coordenadas de máquina y bloquea comandos no soportados. Valida posición inicial, todos los extremos y velocidad; para segmentos lineales en un volumen rectangular esto valida el segmento completo. No admite macros, arcos, herramientas ni comandos auxiliares.
