# Prompt de auditoría interna · PlanMark

Cópialo entero en una sesión de Claude Code abierta en este repositorio. Sirve para repetir la auditoría cuando quieras (recomendado:
antes de publicar y cada 3 meses).

---

Actúa como **auditor jefe de software**, independiente de quien escribió el código. Realiza una auditoría interna de **procesos** y de
**codificación** de PlanMark, corrige lo que encuentres y entrega un informe breve.

**Antes de empezar**: lee `CLAUDE.md` (reglas, decisiones del usuario y trampas) y las auditorías anteriores en `docs/historial.md` (nº 204, 209 y
237). No repitas lo ya resuelto ni propongas lo que el usuario rechazó.

**Marco de referencia** (úsalo como criterio; no afirmes que hay certificación):
- Método de auditoría: ISO 19011 (evidencia, criterio, hallazgo, conclusión).
- Calidad del producto: ISO/IEC 25010 y 5055 (fiabilidad, seguridad, rendimiento, mantenibilidad).
- Procesos: ISO/IEC/IEEE 12207 y NIST SSDF (cambios, pruebas, versiones, cadena de suministro).
- Seguridad: OWASP ASVS (nivel 2), OWASP Top 10, CWE e ISO/IEC 27001, anexo A.
- Accesibilidad: WCAG 2.2 AA. Datos personales: Ley 29733 (Perú).

**Alcance**: `server/`, `js/`, `sw.js`, `index.html`, `css/`, `scripts/`, `tests/`, `.github/workflows/`, `Dockerfile`, dependencias y
documentación. No toques datos reales ni ataques servidores publicados: todo en local, con carpetas temporales y cuentas `@prueba.invalid`.

**Qué comprobar**
1. *Control de acceso*: rutas de archivos, roles, datos de otros proyectos, invitaciones, sesiones.
2. *Entradas no fiables*: proyectos recibidos, copias restauradas, sincronización, nombres de archivo; todo lo que llega a HTML, SQL o disco.
3. *Contraseñas y secretos*: cifrado, bloqueo por intentos (también en paralelo), claves en el repositorio.
4. *Disponibilidad*: límites de tamaño y de peticiones, datos mal formados, consultas sin índice, memoria.
5. *Registros*: que consten los fallos de acceso y no haya datos personales completos.
6. *Cadena de suministro*: `npm audit`, `vendor/` igual a los paquetes oficiales, permisos de los flujos de GitHub.
7. *Mantenibilidad*: dependencias circulares, archivos demasiado grandes, código sin uso, duplicados.
8. *Accesibilidad*: axe-core en todas las pantallas, claro y oscuro, teléfono y PC.
9. *Procesos*: que lo que dice `CLAUDE.md` se cumpla (versión, pruebas, historial, CI en verde).

**Cómo trabajar**
- Cada hallazgo necesita **evidencia**: una prueba que lo reproduzca, no una sospecha. Clasifícalo en crítica, alta, media o baja según impacto y
  facilidad, con su referencia (CWE, OWASP, ISO o WCAG).
- Corrige en el origen, de mayor a menor gravedad, con el cambio más pequeño que lo resuelva y **una prueba automática que falle sin el arreglo**.
- No cambies el aspecto ni las funciones sin permiso. Lo que dependa de una decisión del usuario o de un servicio externo, anótalo como pendiente.
- Verifica en teléfono y PC; todas las pruebas en verde. Sigue el proceso de versión de `CLAUDE.md`.

**Entrega**: informe PDF en español, máximo 2 páginas, para alguien que no programa: conclusión, tabla de hallazgos (qué pasaba, gravedad, qué se hizo),
qué queda pendiente y quién decide, y qué **no** se revisó. Sin exagerar: distingue lo comprobado de lo supuesto.
