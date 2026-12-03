# Dashboard v3: integración y límites actuales

El sketch original está conservado en `MATHBOT_Firmware/arduino/Mathbot_Dashboard_v3/Mathbot_Dashboard_v3.ino`. Su SHA-256 es `20e364c9deaddbcf152af0407f15f0019cf7f8fce698be713a454ea537ad391f`, idéntico al archivo recibido. No se ha modificado ni cargado al Arduino. Se compiló para `arduino:avr:mega:cpu=atmega2560` con Arduino CLI 1.5.0 y AVR core 1.8.8: 13 722 bytes de flash y 556 bytes de SRAM global.

## Inicio en Windows

Con Node.js instalado, ejecuta `npm ci`, `npm test` y `npm run build`; para iniciar la interfaz usa `npm run dev` y abre la dirección local en Chrome o Edge. El selector USB comienza en Dashboard v3 a 115200 baudios; Marlin histórico es una selección separada. La conexión no envía ARM ni inicia movimientos. Al abrir el puerto el Arduino puede reiniciarse; si no se reciben READY, VERSION 3.0, UNITS MM y MAX completos, desconecta y vuelve a conectar. La identidad por banner no autentica el dispositivo.

La opción explícita Dashboard virtual utiliza un transporte simulado sin USB. Las acciones usan un retraso breve fijo, admiten BUSY y pueden interrumpirse con STOP; las fases del transporte se emiten juntas al terminar. Los finales y sensor están simulados, el timeout del imán se evalúa al recibir comandos y no se reproducen los tiempos físicos, la interpolación ni la totalidad de las condiciones del firmware. La simulación matemática original permanece separada.

Consulta STATUS y comprueba el área, cableado, sentidos, finales, sujeción del eje Z y una parada física independiente antes de autorizar y armar. Cada operación exige STATUS reciente; después de una actuación vuelve a consultarlo. Durante movimiento manual, homing o DRY puede solicitarse un único STATUS concurrente, separado de la confirmación de la actuación; las demás consultas esperan. Durante un programa solo se realizan las consultas internas entre segmentos. La desconexión manual queda bloqueada durante una actuación. Pérdida USB, timeout, reinicio, STOP o error invalidan el estado; el robot podría continuar físicamente sin comunicación. La parada de pantalla no sustituye la parada física. `!` se envía con delimitador y solo después de identificar el banner; el software no puede garantizar su entrega ni una detención instantánea.

El homing X/Y busca solo 5 mm y retrocede 5 mm. HX- y HY- asignan cero después del retroceso; HY+ asigna Y=295. No hay segunda aproximación lenta ni debounce. Confirma físicamente el sentido y la relación entre referencia y recorrido disponible. Un final ya activado impide iniciar el homing normal. REFZ y ZERO son declaraciones del operador y no miden la posición; no existe homing Z. X/Y se liberan después del movimiento; pérdidas de pasos o desplazamiento externo invalidan la confianza en la posición estimada. Z positivo apunta hacia abajo.

M3 ordena el relé, no confirma sujeción; M5 puede soltar una pieza. OFF detiene y libera también Z; asegura físicamente el eje antes de usarlo. El sensor indica una lectura lógica, no una medición física validada. DRY realiza movimientos físicos sin imán y requiere supervisión; PICK permanece bloqueado porque el firmware no comprueba el sensor en el punto de recogida. El presupuesto calculado corresponde al tiempo conservador de energización, no al ciclo completo. Los retardos del loop y de comunicación pueden afectar la temporización de pulsos.

## Estado de implementación

Hay control relativo con referencia, ajustes J sin referencia, movimiento absoluto XY o Z separado, referencia asistida, M3/M5/OFF, DRY y análisis de G-code. El planificador rechaza variaciones simultáneas de Z y XY; interpreta velocidades F pero el firmware no las controla. La transformación opcional aplica escala uniforme, rotación XY, inversión de Z y la suma de traslación y offset de cabezal. El plan se cuantiza a pulsos y puede exportarse con esos parámetros y posición inicial; revisa dimensiones, vistas XY/3D y cada orden antes de ejecutar. La ejecución supervisada confirma cada orden y consulta STATUS antes de continuar. Resultados acepta CSV con pares de posiciones objetivo y mediciones externas, calcula error espacial, RMSE, máximo, longitud, duración y CSV derivado, y permite exportar observaciones de detección/transporte registradas por el operador. La vista de DRY muestra el espacio físico y su posición estimada cuando está disponible; la vista principal existente sigue marcada como simulada. La calibración registra una medición y propuesta por exportación; no es una gestión completa de campañas experimentales. La interfaz no debe considerarse una validación física del sistema.

Antes de operar físicamente, valida progresivamente con los motores y la carga asegurados: conexión y reinicio, finales y sensor, parada física y pérdida USB, sentidos, referencia y límites, movimiento de cada eje, funcionamiento y timeout del relé, y DRY supervisado. Registra mediciones reales y errores sin atribuir al firmware una exactitud no medida. Nunca flashees automáticamente ni ejecutes PICK físico con esta versión.

## Contrato de comandos y confirmaciones

Los comandos se envían en ASCII, delimitados por CR o LF, a 115200 baudios; el firmware admite hasta 127 caracteres por comando. Los eventos pueden llegar de forma asíncrona. `EVENT MOVIMIENTO_INICIADO` indica comienzo, no finalización. El protocolo no incluye identificadores: el adaptador correlaciona una actuación y, como máximo, un bloque STATUS completo concurrente; un error ambiguo, respuesta incompleta o reinicio invalida la sesión.

| Comando | Respuesta o terminal del firmware |
|---|---|
| `PING` | `PONG`, sin `OK` adicional |
| `POS` | `POS X=… Y=… Z=…`, sin `OK`; `NA` indica eje sin referencia |
| `M119` | `LIMIT X=… Y=…`, sin `OK` |
| `S` | `SENSOR METAL=…`, sin `OK` |
| `STATUS` | `STATUS ARM=… MOV=… IMAN=… AUTO=… RESTANTE_MS=…`, `POS`, `LIMIT`, `SENSOR`, y `OK STATUS`, en ese orden |
| `ARM` | `OK ARM` o error |
| `JX±n`, `JY±n`, `JZ±n`, `X±n`, `Y±n`, `Z±n`, `G1 …` | POS terminal y `OK MOVE`; un desplazamiento nulo puede no emitir evento de inicio |
| `HX-`, `HY-`, `HY+` | POS terminal y `OK HOME`; la búsqueda puede terminar con error y parada |
| `REFZ`, `ZERO` | POS y `OK REFZ` / `OK ZERO` |
| `UNREF` | `OK UNREF` |
| `M3`, `M5` | `OK M3` / `OK M5`; M5 puede detener una actuación y emitir primero eventos de invalidación |
| `DRY …`, `PICK …` | `ESTIMADO_IMAN_MS=…`, eventos de fase, POS final y `OK DRY` / `OK PICK`; no hay `OK MOVE` por fase automática |
| `!` o `STOP` | `EVENT STOP` y `ERR REFERENCIAS_INVALIDADAS`; `!` descarta entrada hasta el siguiente delimitador |
| `OFF` | Eventos de parada e invalidación y `OK OFF`; también libera Z |

`PICK` está documentado para interpretar el firmware, pero su ejecución física está bloqueada en Studio. `DRY` ejecuta movimiento físico y requiere confirmación. Durante un programa se utilizan solo sus consultas internas entre segmentos; no se permite una consulta adicional mientras se ejecuta.

## Capacidades por modo

| Capacidad | Simulación matemática | Dashboard virtual | Diagnóstico USB | Control físico autorizado |
|---|---|---|---|---|
| Matemáticas y trayectoria virtual | Sí | La simulación matemática permanece separada | No actúa sobre el robot | Planificación y ejecución supervisada de comandos compatibles |
| Consultas y eventos Dashboard | No aplica | Modelo simplificado | Sí, tras identificar el banner | Sí; STATUS concurrente en actuación directa |
| Movimiento, referencia, imán y DRY | Solo modelo virtual de la aplicación | Virtuales | Deshabilitados hasta autorización | Supervisados y sujetos a condiciones, estado reciente y confirmaciones |
| PICK | Secuencia virtual existente | El transporte simulado comprende el comando, pero la interfaz física no lo expone | Deshabilitado | **Bloqueado** en v3 |
| Medición real independiente | Requiere importar datos externos | Requiere importar datos externos | Requiere importar datos externos | Requiere importar datos externos |

El simulador no demuestra las condiciones eléctricas, respuesta mecánica, retención de carga, comportamiento completo del protocolo ni temporización física. El diagnóstico nunca arma ni mueve automáticamente.

## Parámetros nominales del sketch

| Eje | Pulsos/mm | Recorrido configurado | Retardo nominal entre flancos | Crucero individual derivado |
|---|---:|---:|---:|---:|
| X | 200 | 237 mm | 900 µs | ≈ 2.78 mm/s |
| Y | 200 | 295 mm | 600 µs si se mueve solo; 900 µs en movimiento combinado | ≈ 4.17 mm/s |
| Z | 2000 | 48 mm | 900 µs | ≈ 0.278 mm/s |

El retardo de homing es 1500 µs y el límite del imán es 30000 ms. Los retardos son entre flancos, no períodos de pulso completos; las velocidades derivadas no son mediciones. La resolución de pulso no demuestra precisión mecánica. `POS` imprime tres decimales, por lo que no representa de forma unívoca cada pulso de Z de 0.0005 mm.

## Secuencia de validación y recuperación

1. Con el equipo asegurado, verifica cableado, alimentación, corriente de drivers, carrera libre, sentidos, finales y parada física independiente. Comprueba que una carga o el eje Z no puedan caer.
2. Conecta a 115200 y verifica el banner y STATUS. Comprueba finales y sensor comparando sus lecturas con estados físicos conocidos; una lectura de sensor sin metal también puede corresponder a circuito abierto.
3. Ensaya parada física y pérdida USB en condiciones controladas. Confirma visualmente que el equipo esté seguro: la ausencia de comunicación o el botón de pantalla no garantizan una detención.
4. Sin carga, verifica cada sentido mediante ajustes pequeños supervisados, homing asistido X/Y y referencia manual Z. Documenta distancia real desde los interruptores y recorrido utilizable. No repitas homing automáticamente.
5. Mide desplazamientos y compara pulsos, recorrido y errores por eje. Comprueba la referencia y la trayectoria completa antes de cada ejecución; confirma el fin con el terminal correspondiente y recuerda que POS es una estimación del controlador.
6. Sin pieza y con el entorno protegido, comprueba M3/M5, el timeout y DRY. Antes de añadir carga, verifica el dispositivo de retención y la protección ante caída por separado. PICK físico sigue deshabilitado.
7. Tras STOP, error, reinicio o enlace perdido, inspecciona y asegura el equipo. Reconecta si corresponde, consulta STATUS, comprueba finales y vuelve a establecer manualmente las referencias y autorización necesarias. No hay recuperación ni reanudación automáticas.

Antes de evaluar una meta de éxito del 90 %, define por escrito la tarea, número y selección de ensayos, criterio de éxito, tratamiento de fallos y evidencia independiente. Una carga de 70 g es un objetivo experimental que debe contrastarse con un procedimiento seguro y mediciones; no se afirma aquí que el sistema la sostenga ni que alcance ningún porcentaje de éxito.

## Verificación de software registrada

En esta integración se verificaron 53 pruebas unitarias, siete pruebas Playwright en una ejecución independiente y seis pruebas Python históricas. El sketch original compiló para Mega con el resultado indicado arriba; no se abrió un puerto real ni se cargó firmware. En otra repetición de Playwright, seis pruebas pasaron y la última recibió `ERR_CONNECTION_REFUSED` del servidor local; no se identificó la causa de ese cierre. La compilación web también informó advertencias de tamaño de bundle y directivas de dependencias. Estas pruebas no sustituyen la validación física.
