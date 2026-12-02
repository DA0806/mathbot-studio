# Protocolo y diagnóstico

El adaptador espera dos segundos antes de M115 para permitir el arranque de la placa. Acepta `start` sólo en esa ventana; un reinicio posterior invalida la sesión. Las transiciones y consultas USB son mutuamente excluyentes.

Web Serial requiere Chrome o Edge en localhost, un puerto elegido por el usuario y baud configurado. El transporte enmarca líneas fragmentadas, conserva un lector, libera recursos y envía líneas; la cola permite una instrucción en vuelo. Un error o timeout invalida la cola para impedir asociar un `ok` tardío a una instrucción posterior. Una desconexión o `start` inesperado invalida referencia y programa.

M115 identifica Marlin y habilita M114 y M119 de diagnóstico. Sólo la identidad MATHBOT-XYZ con versión 2.1.3 provoca la consulta M790. La sesión física exige además 115200 baudios, EMERGENCY_PARSER:1, MOTION:1, SHA-256 del archivo exacto y confirmación del operador. No existe envío libre. El homing comprueba M119 y envía G21, G90, G92.1 y G28; cada segmento normalizado G1 espera M400 y M114. El perfil de firmware provisional declara MOTION:0 y AUX:0; no se envían comandos de auxiliares.

`ok` significa aceptación, no finalización de movimiento. M400 espera el planificador, con timeout fatal y sin reanudación automática. M112 se intenta sin esperar el ACK pendiente sólo para identidad y capacidad confirmadas; no reemplaza paro físico. Un movimiento ya aceptado puede continuar tras perder USB. Referencias: [host interface](https://marlinfw.org/docs/features/host_interface.html), [M400](https://marlinfw.org/docs/gcode/M400.html), [M112](https://marlinfw.org/docs/gcode/M112.html), [Web Serial](https://developer.chrome.com/docs/capabilities/serial).

El parser admite G0/G1, G20/G21, G90/G91, G92, coordenadas XYZ y F, comentarios entre paréntesis o tras punto y coma. Resuelve estado modal a coordenadas de máquina y bloquea comandos no soportados. Valida posición inicial, todos los extremos y velocidad; para segmentos lineales en un volumen rectangular esto valida el segmento completo. No admite macros, arcos, herramientas ni comandos auxiliares.
