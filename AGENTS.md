# Proyecto Cordada

Juego web multijugador cooperativo (mezcla de Pico Park y Bread & Fred):
jugadores atados con una cuerda, llave y puerta, niveles generados al azar.

## Stack
- Servidor: Node.js + Express + Socket.IO
- Física: Matter.js, ejecutada en el servidor (servidor autoritativo, 30 ticks/s)
- Cliente: HTML + Canvas + JavaScript puro (el cliente solo envía teclas y dibuja)

## Estructura
- server/: lógica del servidor, salas y generación de niveles
- public/: cliente
- docs/DIARIO.md: registro del proceso con la IA

## Reglas de trabajo
- Haz un solo cambio por petición y no toques archivos que no te pida.
- Explica brevemente cada librería o concepto nuevo que introduzcas.
- Código sencillo y comentado, apto para un estudiante.
- Propón un mensaje de commit al terminar cada tarea, pero no hagas commit sin que lo pida.
- Si algo es ambiguo, pregunta antes de implementarlo.