# Integración y calibración: pendiente de medición

La arquitectura reportada usa Mega 2560, RAMPS 1.4 y DRV8825 para XYZ. Las asignaciones siguientes son las definiciones de [pins_RAMPS.h fijado](https://github.com/MarlinFirmware/Marlin/blob/1f3bcf236341b088251353026ab3757dd101e4d4/Marlin/src/pins/ramps/pins_RAMPS.h), no una comprobación del cableado real.

| Función | Step | Dir | Enable | Final mínimo / máximo |
|---|---:|---:|---:|---:|
| X | 54 | 55 | 38 | 3 / 2 |
| Y | 60 | 61 | 56 | 14 / 15 |
| Z | 46 | 48 | 62 | 18 / 19 |

Serial0 usa D0/RX y D1/TX vía USB. Los conectores AUX2/AUX4 tienen candidatos digitales, por ejemplo D40 y D42, pero pueden compartir función con pantallas, periféricos u otros recursos: **ninguno está asignado ni aprobado**. El sensor LJ18A3-8-Z/BX debe verificarse con su hoja de datos, tensión y salida reales antes de conectarlo al Mega; el electroimán WNOK NK25/20 necesita una etapa de potencia, protección y suministro apropiados, nunca conexión directa a un pin. Determinar polaridades, aislamiento y estados seguros. Una pérdida de energía puede soltar una carga.

Para cada eje medir transmisión y calcular pasos/mm: motor pasos/vuelta × microsteps / avance lineal por vuelta. En correa el avance es dientes de polea × paso de correa; en husillo es avance real por vuelta, no necesariamente paso de una rosca. Registrar modelo de motor, pasos/vuelta, microsteps efectivos y jumpers DRV8825, Rsense y Vref medidos y procedimiento de corriente según hoja de datos de la placa concreta. Medir recorrido útil, dirección, polaridad de finales y velocidad/aceleración con margen. Los valores nominales o los 331×305×120 de la simulación no son calibración.

El manifiesto exige recorrido y aceleración enteros por restricciones de preprocesamiento de Marlin; redondea el recorrido hacia abajo con margen. Las velocidades del perfil son mm/s por eje; homing se especifica en mm/min y no puede superar 60×velocidad máxima. Posiciones de máquina desde 0 al máximo; para la comprobación de safe Z se supone Z creciente hacia arriba. Confirmar físicamente orientación y ajuste antes de utilizarla. G28 puede mover varios ejes en el orden interno de Marlin y no realiza una elevación automática previa en esta configuración: despeje y secuencia deben revisarse y supervisarse.

## Pruebas automatizadas sin hardware

Compilar los dos perfiles, comprobar que el perfil nulo y los valores inconsistentes se rechazan incluso con Python optimizado, y verificar que los perfiles sintéticos no producen recibo desplegable son pruebas de software. No acreditan ninguna de las pruebas físicas siguientes.

## Plan de 13 pruebas físicas supervisadas

| # | Prueba | Criterio requerido |
|---|---|---|
| 1 | Eléctrica sin movimiento | Revisar alimentación, cableado, drivers, Vref y paro físico antes de energizar motores. |
| 2 | M115 | Confirmar identidad y capacidades; consultar M790 diagnóstico. |
| 3 | Cada final | Verificar con M119 cada final y su polaridad, sin movimiento. |
| 4 | Orientación de ejes | Confirmar sentidos y configuración con procedimiento supervisado y herramienta retirada. |
| 5 | Homing | Ejecutar homing supervisado tras revisar despeje, topes y perfil auditado. |
| 6 | Movimientos pequeños y lentos | Verificar respuesta controlada de cada eje. |
| 7 | Calibración | Medir pasos, recorridos, velocidades y límites; actualizar y revisar el perfil. |
| 8 | Trayectoria simple sin herramienta | Confirmar movimiento completo y paro. |
| 9 | Cuadrado y circunferencia | Comparar dimensiones y recorridos medidos. |
| 10 | Pétalos revisados | Validar acceso seguro y trayectoria académica antes de ejecutar. |
| 11 | Sensor | Revisar interfaz eléctrica y verificar detección sin activar carga. |
| 12 | Imán | Revisar etapa y activar de forma controlada sólo con firmware y circuito verificados. |
| 13 | Traslado de aproximadamente 70 g | Verificar sujeción y traslado cerca de la superficie bajo supervisión. |

Todas las pruebas físicas requieren autorización y supervisión. Sólo las etapas 1–3 pueden prepararse con el perfil de diagnóstico; las siguientes requieren configuración auditada y, para las etapas 11–13, una extensión auxiliar aún no implementada. La compilación y los tests locales no las acreditan. M112 puede detener procesamiento pero no es un circuito de seguridad; implementa paro físico independiente. No se ha demostrado comportamiento de caída de carga, electrónica ni homing.
