# Arquitectura y plan auditado

La aplicación se ejecuta en React/TypeScript estricto con Zustand, Vite, Web Serial, Three/R3F, mathjs, Vitest y Playwright. Se empleó CSS propio en lugar de Tailwind/shadcn: permite una consola compacta sin incorporar una capa de componentes adicional. Las fuentes están empaquetadas localmente.

El flujo es UI → store/controlador virtual → validación de movimiento y parser. Web Serial y cola son módulos separados; la conexión sólo permite identificación y consultas. El contrato `physical-profile.ts` describe datos de despliegue pero no incluye adaptador físico. Ni la persistencia ni una identificación parcial autorizan movimiento. Las operaciones virtuales usan estado de exclusión, parada e invalidación de referencia. La pausa del programa se aplica entre segmentos simulados, no es un mecanismo físico.

Plan aplicado: (1) aislamiento y simulación segura; (2) parser y programa con validación previa; (3) generador y representación; (4) diagnóstico y documentación. Para alcanzar uso físico falta implementar adaptador auditado y realizar las etapas documentadas en integración.

El modelo 3D usa cuboides originales que representan base, pórtico, carros y cabezal. Se revisó la organización upstream Root 2: Y Motion, Y Gantry, X Carriage y Z Carraige, y el montaje de barra métrica 25 mm. Los 331 × 305 × 120 mm son valores de referencia del modelo académico, no medidas del equipo.

## Trayectoria académica

`public/examples/reference_xyz.csv` es copia de `MATHBOT_Avance2/results/mathematics/reference_xyz.csv` del proyecto hermano. Es la referencia optimizada: escalas 51.527752 y 69.593135 mm/unidad, origen (130,153), 9003 muestras, Z entre 10 y 30 mm. La exportación usa la velocidad seleccionada en Studio y no conserva el cronograma de 44.986953 s del CSV; conserva las posiciones y elevaciones. El primer segmento generado parte de la posición simulada actual, por lo cual no debe interpretarse como ruta de acceso físico segura.

Para comparación, `three_petals.m` define 4001 muestras por rama: r1 = −2 cos(3t), t ∈ [π/6,5π/6]; r2 = 2 cos(2t), t ∈ [3π/4,5π/4]; x = −r cos(t), y = r sin(t). La escala baseline es 51.52 mm/unidad para ambas ramas. La simulación no demuestra desempeño físico.
