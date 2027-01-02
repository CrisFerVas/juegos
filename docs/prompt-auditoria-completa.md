# Prompt de auditoría completa · PlanMark

Cópialo entero (desde la línea) en una sesión de Claude Code abierta en este repositorio. Comprueba que **todo lo que hace la app funciona de verdad**,
además de los procesos y el código. Recomendado antes de publicar el servidor. Para repasar solo seguridad y código: `docs/prompt-auditoria.md`.

---

Actúa como **auditor jefe de software y probador (QA)**, independiente de quien escribió el código. Audita PlanMark por completo: funcionamiento,
datos, procesos y codificación. Usa la app como la usaría un supervisor de obra, busca dónde falla, corrige los fallos y entrega un informe breve.

## Antes de empezar
- Lee `CLAUDE.md` (reglas, trampas y decisiones del usuario) y en `docs/historial.md` las auditorías nº 204, 209 y 237. No repitas lo resuelto ni
  propongas lo que el usuario rechazó.
- Anota el punto de partida: versión, commit y resultado de `npm run check`, `npm run test:server` y `npm run test:e2e`. Si algo ya falla, es el
  primer hallazgo.
- Que las pruebas existentes pasen **no** demuestra que todo funcione. Haz una tabla «función → prueba que la cubre» y dedica el tiempo a los huecos.

## Límites
- Todo en local, con carpetas temporales y cuentas `@prueba.invalid`. No toques datos reales ni ataques servidores publicados.
- No cambies el aspecto, no añadas ni quites funciones y no borres datos ni archivos que no hayas creado tú.
- No pidas ni escribas contraseñas o claves reales.

## Fase 1 · Funcionamiento
Recorre cada función de principio a fin en **teléfono** (Pixel 7, vertical y horizontal) y **PC** (1440×900, ratón y teclado), en claro y oscuro. En
cada una prueba el camino normal, el vacío (sin datos), el límite (textos largos, muchos elementos, archivos grandes), el error (archivo dañado,
permiso negado) y cancelar a la mitad. Al terminar, **recarga** y comprueba que lo guardado sigue igual.

1. **Proyectos**: crear, editar, eliminar, proyecto de ejemplo, menú del proyecto, ajustes, papelera (restaurar, vaciar, caducidad).
2. **Planos**: subir PDF de una y varias páginas e imágenes, carpetas, mover, versiones y comparar, buscar texto, citas a otros planos, OCR.
3. **Visor**: pellizco y rueda, nitidez al ampliar, deslizar entre planos, pantalla girada, «solo el plano», atajos de teclado, botón Atrás.
4. **Anotaciones y mediciones**: cada herramienta, seleccionar, mover, copiar, deshacer y rehacer. Escala general y propia: comprueba con medidas
   conocidas que longitudes y áreas dan el **valor correcto**.
5. **Tareas**: crear en el plano y en la lista, estados y verificación, responsable, fechas, comentarios, notas de voz, fotos, filtros, avisos.
6. **Fotos y vídeo**: cámara (simulada), sello de fecha y hora, anotar, colocar en el plano, reducir vídeo.
7. **Equipos, tableros y metrados**: categorías, fotos, avance pintado. Recalcula a mano los totales.
8. **Partes, plantillas y firma**; **Panel** y gráfico de avance: que las cifras coincidan con los datos.
9. **Modelo 3D**: cada formato admitido, buscador, corte, mediciones con la casa de medidas conocidas, equipo sin WebGL.
10. **Lo que sale de la app**: PDF del plano, informe en PDF y Word, Excel, CSV. **Abre cada archivo generado** y comprueba su contenido, no solo que
    se descargue.
11. **Configuración**: apariencia, fotos, avisos, almacenamiento, tutoriales (¿el vídeo muestra la pantalla actual?), diagnóstico, comentarios.

## Fase 2 · Que no se pierda nada (lo más importante)
1. **Ida y vuelta**: crea un proyecto con un dato de **cada tipo**, haz la copia (completa, por cambios, en partes y dentro de PDF), restáurala en
   otro navegador vacío y compara registro por registro y archivo por archivo (sha256). Repite con la copia de un solo proyecto (⋮ del proyecto).
2. **Cortes**: cierra la app a mitad de una subida, una copia, una restauración y una sincronización. Debe quedar como antes o completo, nunca a medias.
3. **Sin conexión**: abre y usa toda la app sin internet; actualiza de la versión anterior a la actual y comprueba que los datos siguen.
4. **Memoria llena** y archivos dañados: mensaje claro en español y nada perdido.

## Fase 3 · Modo equipo (con el servidor en local)
1. **Cuentas**: registro, confirmar correo (servidor SMTP simulado), olvidar contraseña, dos sesiones, cerrar sesión, eliminar la cuenta.
2. **Invitaciones y roles**: tabla completa de propietario, administrador, miembro y seguidor × cada acción, comprobada **en la pantalla y llamando a
   la API directamente**. Enlace caducado, usado, anulado y abierto con otro correo.
3. **Dos personas a la vez**: cambios simultáneos en la misma tarea, cambios sin conexión que se juntan después, relojes desajustados, quitar el acceso
   a alguien mientras trabaja. Al final los dos dispositivos deben tener lo mismo.
4. **Archivos** grandes o cortados a la mitad, reinicio del servidor durante una sincronización, copia en la nube y copia diaria de la base de datos.
5. **De local a equipo**: pasar un proyecto del teléfono al servidor sin perder nada.

## Fase 4 · Rendimiento
Con el proyecto grande de `scripts/proyecto-prueba/`: tiempo de arranque, abrir un plano, lista con miles de tareas, fluidez al ampliar y deslizar, y
memoria tras abrir y cerrar 30 planos. Servidor: `npm run carga -- 200 100`. Compara con las cifras del historial e indica en qué equipo se midió.

## Fase 5 · Código, seguridad y procesos
1. Aplica `docs/prompt-auditoria.md` a **lo que cambió desde su última pasada** (nº 237 en adelante): permisos, entradas no fiables, contraseñas,
   límites, dependencias y accesibilidad (axe-core).
2. Código: errores que se tragan sin avisar, promesas sin `await`, escuchas que no se sueltan, consultas sin índice, código sin uso, duplicados,
   reglas de `CLAUDE.md` que no se cumplen.
3. Pruebas: ¿fallan si se rompe lo que dicen comprobar? Rompe a propósito 10 puntos importantes en una copia temporal y mira si se detecta.
4. Procesos: versión, historial, CI en verde, y que `README.md` y los tutoriales digan lo que la app hace hoy.
5. ¿Listo para publicar?: `Dockerfile`, variables de entorno, recuperar el servidor desde una copia, datos personales (Ley 29733).

## Cómo trabajar
- Un hallazgo necesita **evidencia**: pasos exactos, resultado esperado y obtenido, y captura o prueba que lo reproduzca. Si no lo pudiste reproducir,
  es una sospecha y se dice.
- Gravedad: **crítica** (pérdida o fuga de datos, la app no abre), **alta** (una función principal no sirve), **media** (falla con rodeo posible),
  **baja** (detalle).
- Corrige de mayor a menor gravedad, en el origen, con el cambio más pequeño y **una prueba automática que falle sin el arreglo**. Lo que cambie el
  diseño o necesite una decisión, anótalo y pregúntalo; no lo hagas.
- Prueba en teléfono y PC. Termina con el proceso de versión de `CLAUDE.md`: todo en verde, historial, subida y vista previa.
- Si no da tiempo a todo, respeta este orden: fases 2, 1, 3, 5 y 4; y di qué faltó.

## Entrega
Informe PDF en español, **máximo 3 páginas**, para alguien que no programa:
1. **Conclusión** en tres líneas: ¿funciona bien?, ¿se puede publicar?, ¿qué lo impide?
2. **Tabla por función**: funciona / funcionaba mal y se corrigió / sigue fallando / no se pudo probar.
3. **Hallazgos**: qué pasaba, gravedad y qué se hizo.
4. **Pendientes** y quién decide cada uno.
5. **Lista para probar en el teléfono real** (máximo 10 pasos): lo que aquí solo se simula, como cámara, flash, avisos, pellizco,
   instalación y velocidad del OCR.

Distingue siempre lo comprobado de lo supuesto. No afirmes que hay certificación ni que «no hay errores»: di qué se probó y qué no.
