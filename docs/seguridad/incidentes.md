# Qué hacer si algo va mal

Un incidente es que alguien vea, cambie, borre o pierda datos que no debía: una cuenta robada, un teléfono perdido, el servidor atacado, una clave publicada.

## Primera hora: cortar

| Qué ha pasado | Qué hacer ya |
|---|---|
| Teléfono perdido | Desde otro: Mi cuenta › Dispositivos › Cerrar. Bloquearlo con «Encontrar mi dispositivo» de Google |
| Cuenta de PlanMark robada | Cambiar la contraseña (cierra las demás sesiones), activar dos pasos, avisar a sus proyectos |
| Clave publicada (correo, alojamiento) | Anularla y crear otra. Borrarla del repositorio no basta: ya se pudo copiar |
| Cuenta de GitHub robada | Recuperarla, cerrar sesiones, revisar los últimos commits: desde ahí se cambia la app de todos |
| Servidor atacado | `docker compose stop`. **No borrar nada**: copiar el disco para investigar. Volver en una máquina nueva con una copia anterior |

## Primer día: saber y apuntar

Anotar desde el minuto uno: cuándo se supo, qué se ve, qué se hizo y a qué hora. Con `server/admin.js actividad` ver qué cuentas, desde dónde y cuándo.
Decidir: ¿hay **datos personales** afectados? ¿De cuántas personas? ¿Qué les puede pasar?

## 48 horas: avisar

El reglamento de la Ley 29733 (D.S. 016-2024-JUS, vigente desde marzo de 2025) da **48 horas desde que se conoce** para notificar los incidentes con
datos personales a la Autoridad Nacional de Protección de Datos Personales, aunque ya esté resuelto, y para avisar con palabras claras a las personas si
les afecta. Si es digital, también al Centro Nacional de Seguridad Digital. Las fuentes consultadas no coinciden en si hay que notificar todos los casos o
solo los que cumplen ciertas condiciones: **leer el artículo o preguntar a un abogado ese mismo día, y ante la duda, notificar.**

> **Modelo para las personas afectadas.** «El [fecha] detectamos que [qué pasó]. Pudieron verse estos datos tuyos: [cuáles]. Ya hemos [qué se hizo].
> Te recomendamos [cambiar la contraseña / activar dos pasos]. Para cualquier duda: [correo].»

## Después

En una semana: causa, arreglo y una prueba automática que falle sin el arreglo. Anotarlo en `docs/historial.md` (sin nombres ni datos).
