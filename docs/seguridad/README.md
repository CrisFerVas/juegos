# Seguridad y privacidad de PlanMark

Qué protege la app, qué falta y quién lo hace. Se revisa en cada auditoría (`docs/prompt-auditoria.md`) y cuando cambia algo de la lista.

> **PlanMark no está certificada** en ISO 27001, ISO 27701 ni SOC 2, y no debe anunciarse como si lo estuviera. Este documento sigue sus temas para
> tener el trabajo hecho si algún día un cliente lo exige. Certificarse requiere un auditor externo y evaluar a toda la empresa, no solo la app.

- [`servidor.md`](servidor.md): publicar el servidor de forma segura, copias y recuperación.
- [`incidentes.md`](incidentes.md): qué hacer si algo va mal.
- [`datos-personales.md`](datos-personales.md): qué datos se guardan, para qué, cuánto tiempo y los derechos de cada persona (Ley 29733).

## Reglas (política de seguridad, en corto)

1. **Accesos**: cada persona con su cuenta; nadie comparte contraseñas. El rol más bajo que le sirva. Quien deja la obra se quita del proyecto ese mismo día.
2. **Dos pasos obligatorios** para quien administra: GitHub, alojamiento, dominio, correo y su cuenta de PlanMark.
3. **Claves** (correo, alojamiento): solo en el archivo `.env` del servidor. Nunca en el repositorio, en un chat ni en una captura.
4. **Cambios**: ninguno se publica sin las pruebas en verde. Los avisos de seguridad graves se corrigen en 7 días; los demás, en 30.
5. **Datos reales** solo en el servidor real. Las pruebas, con cuentas inventadas (`@prueba.invalid`).
6. **Proveedores**: alojamiento y correo con certificación propia (ISO 27001 o SOC 2) y contrato que cubra datos personales.

## Controles

✔ hecho y con prueba automática · ◐ hecho en parte · ○ pendiente. Referencias: ISO/IEC 27001:2022 (anexo A) y criterios SOC 2.

| | Control | Cómo | ISO | SOC 2 |
|---|---|---|---|---|
| ✔ | Contraseñas | scrypt con el coste de OWASP; se rechazan las fáciles; bloqueo tras 8 fallos | 5.17, 8.5 | CC6.1 |
| ✔ | Verificación en dos pasos | Códigos TOTP, secreto cifrado fuera de la base de datos, códigos de recuperación | 8.5 | CC6.1 |
| ✔ | Sesiones | Solo se guarda su huella; caducan a los 30 días sin uso y a los 180 en total; cierre a distancia | 8.5 | CC6.1 |
| ✔ | Permisos por proyecto y rol | Los comprueba el servidor en cada petición; nadie cambia el suyo | 5.15, 5.18, 8.3 | CC6.3 |
| ✔ | Avisos a la persona | Correo por acceso desde un dispositivo nuevo, contraseña, correo o dos pasos (necesita `SMTP_URL`) | 5.24 | CC7.3 |
| ✔ | Registro de seguridad | Accesos, contraseñas y permisos durante 1 año, sin contraseñas ni correos completos | 8.15 | CC7.2 |
| ✔ | Contra ataques web | Política CSP, sin scripts de fuera, archivos subidos sin poder ejecutar nada, cabeceras | 8.26, 8.28 | CC6.6 |
| ✔ | Abuso y disco lleno | Límites de peticiones, de espacio por proyecto y reserva de disco | 8.6 | A1.1 |
| ✔ | Cifrado en camino | Sin HTTPS, la API se niega y la página se redirige | 8.24 | CC6.7 |
| ✔ | Mínimo permiso del servidor | Cuenta sin privilegios, contenedor de solo lectura, permisos de Node | 8.2, 8.9 | CC6.8 |
| ✔ | Copia diaria de la base de datos | Se comprueba al hacerla y hay prueba de restauración | 8.13 | A1.2 |
| ✔ | Revisión del código | CodeQL y avisos de librerías en cada subida y cada lunes; pruebas automáticas | 8.8, 8.25, 8.29 | CC8.1 |
| ✔ | Borrado de verdad | Lo borrado se sobrescribe; al borrar la cuenta desaparecen sus copias y su registro | 8.10 | C1.2 |
| ◐ | Que la información no salga de las cuentas | La app no envía nada a otras apps (sin menú «Compartir», con prueba automática). Quedan las descargas (copias, PDF, Excel, fotos): falta limitarlas por rol al publicar el servidor | 5.14, 8.12 | C1.1 |
| ◐ | Derechos de la persona | Descargar sus datos, corregirlos y borrar la cuenta desde «Mi cuenta». Falta publicar la política de privacidad | 5.34 | P5, P6 |
| ◐ | Datos en el teléfono | Los protege el bloqueo y el cifrado del propio teléfono. Las copias `.zip`/PDF **no** van cifradas | 8.1, 8.24 | CC6.7 |
| ○ | Copia fuera del servidor | Depende del alojamiento: ver `servidor.md` | 8.13 | A1.2 |
| ○ | Vigilancia de caídas | Un servicio gratuito que consulte `/api/health` cada 5 minutos | 8.16 | CC7.2 |
| ○ | Análisis de riesgos firmado, formación, contratos con proveedores, auditor externo | Es trabajo de la empresa, no del programa | 4 a 10 | CC1 a CC5 |

## Lo que solo puede hacer el dueño del repositorio (gratis, 5 minutos)

En GitHub › repositorio › **Settings › Advanced Security** (o *Code security*):

1. **Private vulnerability reporting**: activar (es el botón que cita `SECURITY.md`).
2. **Dependabot alerts**: activar. Dejar *version updates* apagado: las librerías se suben con `npm run vendor`.
3. **Secret Protection** y **Push protection**: activar. Avisa o frena si alguien sube una clave por error.

Y en la cuenta de GitHub › Settings › **Password and authentication**: verificación en dos pasos. Quien entre en esa cuenta puede cambiar la app que
usan todos: es la puerta más importante.
