# Pruebas de carga de PlanMark

Herramientas para comprobar cuántas personas a la vez aguanta el servidor de PlanMark. Puedes usarlas sin Claude. Todas generan
un **informe PDF**. Usan solo **usuarios y obras inventados** (`carga<N>@prueba.invalid`; el dominio `.invalid` no existe), nunca
tus datos.

> ⚠️ **Nunca contra el servidor real** que usan las personas: estas pruebas crean miles de cuentas falsas y lo cargan a propósito.
> `npm run admin -- prueba-carga crear` se niega a ejecutarse si el servidor tiene cuentas reales.

## 1. En tu PC, sin nada publicado

Prepáralo una vez:

1. Instala Node.js 22.5 o posterior.
2. En la carpeta del proyecto, ejecuta `npm ci` y luego `npx playwright install chromium`.
3. Instala k6: en Windows, `winget install k6 --source winget`; en otros sistemas, consulta https://grafana.com/docs/k6/latest/set-up/install-k6/.

| Qué | Comando | Duración aprox. |
| --- | --- | --- |
| Uso normal con 500 usuarios, 5 min | `npm run pruebas:k6 -- 500 trabajo 5` | 7 min |
| Escalones para ver dónde empieza a empeorar | `npm run pruebas:k6 -- 0 escalones 3 500,1000,2000,4000` | 13 min |
| Inicio de turno (todos entran en 2 min) | `npm run pruebas:k6 -- 1000 pico 3` | 6 min |
| Prueba completa con la app real en 3 teléfonos y verificación de datos | `node scripts/carga1000.mjs 1000 5` y después `node scripts/carga1000-informe.mjs` | 9 min |
| La misma, escalonada | `node scripts/carga1000.mjs 1000,2500,5000 3` y después `node scripts/carga1000-informe.mjs resultados/carga-escalonada.json` | 15-25 min |

- El PDF queda en la carpeta `resultados/`. Esa carpeta no se sube a GitHub.
- El servidor de la prueba solo escucha en `127.0.0.1`, así que nadie de fuera puede entrar. Su carpeta de datos se borra al terminar.
- El servidor y los usuarios simulados comparten tu PC, así que el resultado es **orientativo** y depende de la potencia del equipo.

## 2. Desde GitHub (también desde el móvil, con el navegador)

1. Ve a github.com › repositorio `juegos` › pestaña **Actions** › **Prueba de carga (k6)** › **Run workflow**.
2. Elige `servidor: github` (no necesita nada publicado), el escenario, los usuarios y los minutos.
3. Al terminar, abre la ejecución y descarga **informe-pdf** en «Artifacts». Se guarda 14 días.

- Corre en una máquina de GitHub (4 núcleos, 16 GB) y es gratis porque el repositorio es público.
- Como el repositorio es público, cualquiera con cuenta de GitHub puede descargar ese PDF. Solo contiene números de la prueba: ni direcciones ni contraseñas.

## 3. La prueba de verdad: 10.000 usuarios contra un servidor de pruebas

Esta es la que vale para decidir si el servidor aguanta. Sirve en cuanto el servidor esté publicado.

1. **Monta un servidor de pruebas** igual que el real: mismo plan de alojamiento, HTTPS y versión. No debe ser el real.
2. Arráncalo una vez con `IP_LIMIT=1000000`. Así los inicios de sesión de miles de usuarios que salen de pocas máquinas no cuentan como ataque. Nunca pongas esa variable en el servidor real.
3. **Con el servidor parado**, crea los datos de prueba con `DATA_DIR=<su carpeta> npm run admin -- prueba-carga crear 10000`. Apunta la contraseña que muestra y vuelve a arrancar el servidor.
4. En GitHub, ve a **Settings › Secrets and variables › Actions** y crea dos secretos:
   - `PRUEBA_URL`: la dirección del servidor de pruebas, por ejemplo `https://pruebas.midominio.com`.
   - `PRUEBA_PASSWORD`: la contraseña del paso 3.

   Los secretos no aparecen en los registros ni en el PDF.
5. En **Actions › Prueba de carga (k6)**, elige `servidor: pruebas` y `máquinas: 4`. Con eso, 4 máquinas de GitHub reparten la carga, unos 2.500 usuarios cada una.
6. Mientras dura la prueba, mira la CPU, la memoria y el disco en el panel del alojamiento. k6 solo ve los tiempos desde fuera.
7. Al acabar, borra los datos de prueba con `npm run admin -- prueba-carga borrar` y quita `IP_LIMIT`.

**Orden recomendado:**

1. `escalones` con `1000,2500,5000,10000,15000`, 3 min cada uno, para saber dónde empieza a empeorar.
2. `pico` con 10000 usuarios: todos entran a la vez, como al inicio del turno.
3. `trabajo` con 10000 usuarios durante 60 min o más: detecta si la memoria o el disco crecen sin parar.

**Superada** = sincronización p95 < 300 ms y menos de 0,1 % de errores. Son los umbrales de `planmark.js`.

## Archivos

| Archivo | Qué hace |
| --- | --- |
| `planmark.js` | Script de k6: usuarios que hacen las mismas peticiones que la app (`js/core/sync.js`). |
| `local.mjs` | Servidor temporal + datos de prueba + k6 + medidas del servidor + PDF, todo en tu PC. |
| `informe.mjs` | Junta los resúmenes de todas las máquinas (`resultados/k6-*.json`) en un PDF. |
| `../../.github/workflows/carga-k6.yml` | Lanzar las pruebas desde GitHub. |
| `../../scripts/carga1000.mjs` | Prueba con la app real en teléfonos simulados y verificación de que no se pierden datos. |
