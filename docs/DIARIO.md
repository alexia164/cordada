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
- **Herramienta usada:**
- **Qué pedí (resumen):**
- **Qué respondió / qué generó:**
- **¿Funcionó a la primera? Qué falló:**
- **Cómo lo reformulé o arreglé:**
- **Tecnología nueva que investigué:**
- **Commit:**