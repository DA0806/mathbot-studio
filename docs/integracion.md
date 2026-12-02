# Integración, calibración y riesgos

No se detectó firmware definitivo en el material académico. El controlador reportado es Arduino Mega 2560 con RAMPS 1.4; asignación de pines, polaridad, baud, homing, firmware y etapa eléctrica siguen pendientes. El repositorio [RootCNC/Marlin](https://github.com/RootCNC/Marlin) es un candidato, no una identificación del firmware instalado.

## Antes de habilitar movimiento

1. Identificar exactamente firmware, versión, configuración compilada y hash; verificar documentación y capacidad real de M114, M119, M400 y parada. Medir baud y final de línea.
2. Medir recorrido útil real, orientación de ejes, límites, velocidades y aceleraciones seguras, ubicación de finales y polaridad; definir homing y origen de trabajo. Los valores del simulador no acreditan calibración.
3. Revisar conexiones RAMPS, alimentación, finales y paro físico independiente. Para WNOK NK25/20 y LJ18A3-8-Z/BX verificar tensiones, corriente, protección, aislamiento, lógica, etapa de potencia y contrato de protocolo. No inventar pines ni comandos.
4. Implementar un adaptador físico nuevo que consuma un perfil auditado tipado, compare identidad exacta y capacidades verificadas, exija confirmación explícita y homing supervisado por sesión, controle una sola operación y valide la ruta completa y sus velocidades. El contrato actual es sólo un punto de integración: no implementa esa autorización ni movimiento. La referencia debe ser efímera y perderse ante timeout, reset, desconexión o parada. Usar M400 verificado antes de declarar finalización.
5. Probar primero con transporte falso, incluidas pérdidas y confirmaciones tardías. Después, con autorización y supervisión: sólo lectura; finales; homing; movimiento lento sin herramienta; lápiz; sensor; electroimán; traslado de objeto cerca de la superficie.

La detección inductiva no identifica ferromagnetismo ni confirma sujeción. Una pérdida de alimentación puede soltar la carga. La secuencia virtual no verifica liberación real, fuerza, colisiones ni trayectoria segura de acceso. En parada se conserva el estado virtual de electroimán y la carga queda desconocida; la recuperación exige inspección y nueva referencia. No existe seguridad funcional certificada.
