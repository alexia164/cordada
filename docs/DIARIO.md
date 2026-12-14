# Diario de desarrollo con IA: Cordada

## Idea del juego
Juego web multijugador cooperativo, mezcla de Pico Park y Bread & Fred:
varios jugadores atados por una cuerda deben recoger una llave y cruzar
una puerta todos juntos en niveles generados al azar.

## Herramientas de IA usadas
- **Claude (chat, plan gratuito):** lluvia de ideas, elección del juego,
  planificación por fases y guía de instalación.
- **Codex (plan gratuito de ChatGPT, extensión de VS Code):** agente
  principal que escribirá el código del proyecto.
- (Si cambio de agente, apuntar aquí cuándo y por qué.)

## Fase 0: Preparación
- **Herramienta usada:** Claude (planificación) y Codex (configuración).
- **Qué pedí (resumen):** ideas para un juego multijugador estilo
  hyper-casual, y después una variante mezclando Pico Park y Bread & Fred.
  Pedí una guía paso a paso de principio a fin y los comandos para crear
  el proyecto en Windows (Command Prompt).
- **Qué respondió / qué generó:** varias propuestas de juego, una hoja de
  ruta en fases (jugador local, multijugador, cuerda, llave y puerta,
  salas, estética, despliegue), el stack (Node.js, Express, Socket.IO,
  Matter.js, Canvas) y la estructura de carpetas.
- **¿Funcionó a la primera? Qué falló:** [...] Node.js ya lo tenía
  instalado (v24.13.0). Primero abrí la consola de Node (REPL) en lugar de
  la terminal de VS Code; lo corregí usando la terminal integrada.
- **Decisiones que tomé yo:** elegí la idea de Cordada entre varias
  opciones; elegí Codex gratuito por coste, con Claude Code de pago como
  plan B si se agota la cuota.
- **Tecnología nueva que investigué:** [...] (por ejemplo: servidor
  autoritativo, WebSockets/Socket.IO, Matter.js, seeds para niveles).
- **Qué hice:** instalé/comprobé VS Code, Node.js y Git; creé el proyecto
  con Git y las librerías; creé la estructura de carpetas y el
  `.gitignore`; añadí `AGENTS.md` con las reglas para el agente.
- **Commit:** `fase0: estructura inicial del proyecto`


## Fase 1: Jugador local con física
- **Herramienta usada:** Codex (plan gratuito, extensión de VS Code).
- **Qué pedí (resumen):** un canvas con Matter.js, un jugador que se
  mueve con flechas/A-D y salta solo desde el suelo, con 5 plataformas
  y gravedad, sin red.
- **Qué respondió / qué generó:** [...] (qué archivos creó o modificó).
- **¿Funcionó a la primera? Qué falló:** No. El canvas aparecía pero sin
  jugador. En la consola del navegador salía un 404 en `/matter.js` y
  después `Matter is not defined`.
- **Cómo lo reformulé o arreglé:** investigué el error con la consola
  (F12): el servidor solo sirve `public/` y la librería estaba en
  `node_modules`. Copié `matter.js` a `public/` y funcionó.
- **Tecnología nueva que investigué:** Matter.js (motor de física 2D:
  cuerpos, gravedad, colisiones) y la consola del navegador para depurar.
- **Commit:** `fase1: jugador local con física`
## Fase 2: Multijugador con servidor autoritativo
- **Herramienta usada:** Codex (plan gratuito).
- **Qué pedí (resumen):** mover la física al servidor (30 ticks/s),
  que los clientes solo envíen teclas y dibujen el estado recibido
  por Socket.IO, con id y color por jugador.
- **Qué respondió / qué generó:** [...]
- **¿Funcionó a la primera? Qué falló:** [...]
- **Cómo lo reformulé o arreglé:** [...]
- **Tecnología nueva que investigué:** servidor autoritativo,
  WebSockets/Socket.IO (eventos, emisión a todos los clientes),
  bucle de ticks en el servidor.
- **Commit:** `fase2: multijugador con servidor autoritativo`
## Fase 4: Llave, puerta, victoria y botón
- **Herramienta usada:** Codex
- **Qué pedí (resumen):** dividí la fase en 3 prompts pequeños (llave y
  puerta, victoria con temporizador, botón de presión) para gastar menos
  cuota y poder volver atrás con Git.
- **Qué respondió / qué generó:** [...]
- **¿Funcionó a la primera? Qué falló:** [...]
- **Cómo lo reformulé o arreglé:** [...]
- **Commits:** fase4a, fase4b, fase4c