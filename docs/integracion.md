# Integración, calibración y riesgos

El controlador reportado es Arduino Mega 2560 con RAMPS 1.4; la configuración instalada, polaridad, homing y etapa eléctrica siguen pendientes de medición. El repositorio incluye un firmware MATHBOT basado en Marlin 2.1.3, sin perfil medido; su compilación provisional anuncia movimiento deshabilitado. Esto no identifica ni modifica el firmware instalado en ningún equipo.

## Antes de habilitar movimiento

1. Identificar exactamente firmware, versión, configuración compilada y hash; verificar documentación y capacidad real de M114, M119, M400 y parada. Medir baud y final de línea.
2. Medir recorrido útil real, orientación de ejes, límites, velocidades y aceleraciones seguras, ubicación de finales y polaridad; definir homing y origen de trabajo. Los valores del simulador no acreditan calibración.
3. Revisar conexiones RAMPS, alimentación, finales y paro físico independiente. Para WNOK NK25/20 y LJ18A3-8-Z/BX verificar tensiones, corriente, protección, aislamiento, lógica, etapa de potencia y contrato de protocolo. No inventar pines ni comandos.
4. Completar y revisar el manifiesto de calibración en el panel físico, incluso los campos de drivers en JSON. La app valida el perfil y compara el SHA-256 de sus bytes con M790; exige confirmación y homing supervisado en cada sesión. El hash no autentica el hardware. La referencia es efímera y se invalida ante timeout, reset, desconexión o parada. M400 y M114 verifican la finalización y posición reportada por el firmware; no sustituyen una medición independiente.
5. Probar primero con transporte falso, incluidas pérdidas y confirmaciones tardías. Después, con autorización y supervisión: sólo lectura; finales; homing; movimiento lento sin herramienta; lápiz; sensor; electroimán; traslado de objeto cerca de la superficie.

La detección inductiva no identifica ferromagnetismo ni confirma sujeción. Una pérdida de alimentación puede soltar la carga. La secuencia virtual no verifica liberación real, fuerza, colisiones ni trayectoria segura de acceso. En parada se conserva el estado virtual de electroimán y la carga queda desconocida; la recuperación exige inspección y nueva referencia. No existe seguridad funcional certificada.
