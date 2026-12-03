# Firmware MATHBOT: diagnóstico primero

Marlin oficial 2.1.3 estable, commit `1f3bcf236341b088251353026ab3757dd101e4d4`, [código fuente GPL-3.0-or-later](https://github.com/MarlinFirmware/Marlin/tree/1f3bcf236341b088251353026ab3757dd101e4d4). Es una adaptación reproducible por script: se descarga el código original a `.work` y se aplican cambios deterministas editables en [prepare.py](prepare.py), sin alterar los proyectos MATLAB/Simulink. No se distribuye un firmware físico validado. Se eligió la versión estable actual en lugar del fork histórico RootCNC/Marlin 2.0.x.

## Windows

Requiere Python 3, Git y conexión para instalar. Ejecuta `setup.cmd` y luego `build.cmd`. El primer comando instala PlatformIO Core 6.1.18 y avrdude 1.60300.200527; el segundo usa Marlin fijado, atmelavr 4.0.1, framework 5.1.0 y compilador AVR 1.70300.191015. El HEX queda bajo `.work/marlin/.pio/build/mega2560/`, fuera de Git. Las compilaciones usan fecha/hora de Marlin: reproducibles en configuración y dependencias, no necesariamente idénticas byte por byte.

El resultado por defecto es **provisional**: M790 informa `PROFILE:UNVALIDATED MOTION:0 AUX:0`. Las constantes de movimiento de este build son marcadores de compilación, no calibración. El despacho bloquea G0/G1/G28 y toda salida/control de pines; sólo permite M115, M114, M119, M400, M112 y M790. Nunca uses `pio upload` directamente.

El contrato de datos es [profile.example.json](profile.example.json): los `null` son deliberados. Copia una versión a `profiles/` (ignorado por Git), completa con valores realmente medidos, evidencia, operador y fecha ISO, revisa los límites y sólo entonces `build.cmd --profile profiles\mi-perfil.json`. El digest de M790 es SHA-256 de los bytes UTF-8 exactos de ese JSON, sin normalizar; conservar copia idéntica para Studio. Todo cambio, incluso espacios, cambia el digest. `calibration.work` es para Studio, no modifica movimiento de Marlin. La validación sintáctica no demuestra que los valores sean seguros.

`upload.cmd --profile profiles\mi-perfil.json --port COM3` es una operación independiente, nunca ejecutada aquí: exige perfil completo, recibo de compilación coincidente, hash de HEX y fuente y la frase exacta mostrada. Tras la frase vuelve a comprobar y usa avrdude directamente con el HEX compilado, sin recompilar. El archivo de ejemplo, perfiles sintéticos marcados y compilaciones `--test-only` no producen recibo desplegable. La autorización, inspección y supervisión del usuario siguen siendo indispensables.

La carga provisional de sólo diagnóstico es una acción separada: después de `build.cmd`, `upload.cmd --diagnostic-only --port COM3` exige el recibo de diagnóstico que corresponde al HEX y fuente exactos y la frase específica `AUTORIZO DIAGNOSTICO MATHBOT`. Permite preparar las comprobaciones físicas 1–3, no movimiento. Tampoco se ejecutó esta carga; seleccionar el puerto correcto y autorizarla corresponde al operador.

Ejecuta pruebas sin hardware con `python -m unittest discover -s tests -v`. El fixture `tests/make_synthetic.py` contiene valores inventados exclusivamente para compilación; **no conectar ni flashear**. Están excluidos de entrega los binarios, fuentes descargadas, cache y perfiles reales.

## Protocolo

115200 baud. M115 publica `FIRMWARE_NAME:Marlin ... MACHINE_TYPE:MATHBOT-XYZ ...` y `Cap:EMERGENCY_PARSER:1`. M790 devuelve exactamente `MATHBOT:1 PROFILE:<UNVALIDATED o SHA-256 en minúsculas> MOTION:<0|1> AUX:0` y luego `ok`. M793 y M794 se rechazan: falta implementar y revisar toda la ruta auxiliar, sin pines asignados. Una futura implementación deberá definir M793 consulta/control y M794 lectura según el contrato de Studio, detectar conflictos, validar etapa de potencia y sensor y mantener AUX:0 hasta aprobación.

Con perfil completo, el despacho agrega G0/G1/G21/G28/G90/G91/G92 (incluido G92.1); excluye M92, M201, M203, M211, pin arbitrario y otras operaciones. Homing y soft limits, `NO_MOTION_BEFORE_HOMING` y `HOME_AFTER_DEACTIVATE` están habilitados. EEPROM deshabilitada. G92.1 restaura offset nativo; G53 no es necesario para el contrato actual y se bloquea. No hay resguardo contra acceso físico directo al microcontrolador o software de flasheo externo. El parser de emergencia de Marlin también intercepta M108/M410 antes del despacho; no deben entenderse como habilitación de movimiento. M112 es software y no sustituye paro físico independiente.

El `ok` confirma aceptación, no final de movimiento: usa M400 para esperar planificador. Ante pérdida USB el movimiento ya aceptado puede continuar; el firmware no dispone de watchdog de enlace. Stop/reset/desconexión requieren recuperación y nueva referencia. No se ha verificado comunicación o movimiento físico.

`G92.9` está bloqueado porque en Marlin modifica la posición nativa. `G28` sólo admite selección de ejes XYZ: opciones como `R` se rechazan para evitar elevaciones automáticas inesperadas. Estos bloqueos se aplican en el despacho; todavía requieren pruebas de integración con hardware supervisado.

Consulta [integración](docs/integracion.md) para cableado, calibración y pruebas supervisadas.
