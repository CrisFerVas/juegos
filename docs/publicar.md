# Publicar PlanMark: servidor compartido y Play Store

Guía para quien no es programador (nº 269). Precios consultados el 28/12/2026: confirmarlos al contratar. **Nunca compartas contraseñas, claves ni tarjetas en un chat.**

## Solo para probar con unos amigos

Sin comprar dominio, sin servicio de correo y sin Play Store: 12 USD al mes (se cobra por el tiempo usado).

1. **Servidor**: en DigitalOcean, *Create › Droplets*: región Nueva York, **Ubuntu 24.04 LTS**, *Basic* de 2 GB (12 USD) y una contraseña larga. Al terminar muestra su **IP**.
2. **Dirección gratuita**: en [duckdns.org](https://www.duckdns.org), entrar, crear un nombre (p. ej. `miobra`), escribir la IP en *current ip* y pulsar *update ip*.
3. **Instalar**: en DigitalOcean, abrir el servidor › *Console* y pegar las dos líneas del paso 5 de la Parte 1. Como dirección, `miobra.duckdns.org`; en *Usuario SMTP*, solo Intro.
4. **Entrar** en `https://miobra.duckdns.org`, crear la cuenta con el correo puesto en el instalador e invitar desde el proyecto › Personas: sin servicio de correo, se copia el enlace de cada persona y se le pasa (solo sirve para su correo).

Sin servicio de correo no se confirma el correo de las cuentas, no hay avisos de accesos nuevos y, para una contraseña olvidada, hay que usar los códigos de recuperación o `npm run admin -- reset-password <correo>`.
Al acabar: guardar una copia de los proyectos desde la app y **borrar** el servidor (*Destroy*); apagarlo no detiene el cobro.

## Lo que se contrata para publicarla

| Qué | Dónde | Costo aproximado |
|---|---|---|
| Servidor (2 GB de memoria, 50 GB de disco) | [DigitalOcean](https://www.digitalocean.com/pricing/droplets), región de Nueva York o Atlanta | 12 USD al mes |
| Copia diaria del servidor | La misma web, opción *Backups › Daily* (30 %) | 3,60 USD al mes |
| Dirección web (dominio) | punto.pe o un revendedor | [~S/ 110-150 al año](https://kom.pe/cuanto-cuesta-un-dominio-pe-en-2026-y-donde-comprarlo/) según un revendedor |
| Correo de invitaciones y códigos | [Brevo](https://help.brevo.com/hc/en-us/articles/208580669), plan gratuito | 0 (300 correos al día) |
| Cuenta de Play Console | Google | 25 USD, una sola vez |

**Antes de comprar el dominio, decidir el nombre.** Ya existe otra herramienta gratuita para marcar planos llamada [Vynoriq PlanMark](https://alternativeto.net/software/vynoriq-planmark/about/): conviene
buscar el nombre en Indecopi. Cambiar de dirección después obliga a pasar los datos a mano, y el nombre de paquete de Play Store no se puede cambiar nunca.

## Parte 1 · El servidor

1. **Dominio**: comprarlo. La app irá en `app.tudominio.pe`, así la dirección principal queda libre para una página de presentación.
2. **Servidor**: en DigitalOcean, *Create › Droplets*: región, **Ubuntu 24.04 LTS**, Basic de 2 GB, *Backups › Daily*, y una contraseña larga (o clave SSH). Activar los dos pasos de la cuenta. Al
   terminar muestra una **IP** (cuatro números con puntos).
3. **Unir los dos**: en la web del dominio, crear un registro **A** con nombre `app` y valor esa IP.
4. **Correo**: en Brevo, crear la cuenta, autorizar el dominio (*Remitentes y dominios*: da unos registros para copiar donde el dominio) y generar una **clave SMTP** (*SMTP y API*).
5. **Instalar**: en DigitalOcean, abrir el servidor › *Console* y pegar estas dos líneas, una por una:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/CrisFerVas/juegos/claude/fieldwire-like-app-xgfr2a/despliegue/instalar.sh -o instalar.sh
   bash instalar.sh
   ```

   Pregunta la dirección, el nombre y correo de contacto, quién puede registrarse y los datos de Brevo; al final manda un correo de prueba. Si algo falta se puede repetir: recuerda lo contestado.
6. **Entrar**: abrir `https://app.tudominio.pe`, crear la cuenta con el correo indicado y, en el menú de Chrome, *Instalar app*.
7. **Pasar los proyectos del teléfono**: en la app de siempre, ⚙ › Copia de seguridad › **Guardar copia**; en la nueva, ⚙ › Copia de seguridad › **Restaurar copia**. No borrar la app antigua hasta comprobar que está todo.
8. **Invitar**: en el proyecto, Personas › Acceso al proyecto › Invitar (correo y rol). No necesitan Play Store: abren el enlace, crean su cuenta y ya comparten la obra.

Poner una versión nueva: `bash /opt/planmark/despliegue/actualizar.sh` (si la nueva no arranca, vuelve sola a la anterior). Mantenimiento y copias: [`seguridad/servidor.md`](seguridad/servidor.md).
Si el repositorio pasa a ser privado, el servidor necesitará una clave de lectura para descargar las versiones.

DigitalOcean [cierra los puertos 465 y 587](https://docs.digitalocean.com/support/why-is-smtp-blocked/) de correo: por eso el instalador usa el 2525 de Brevo, que también va cifrado.

## Parte 2 · Play Store

Se empieza con el servidor ya funcionando: la app de la tienda abre esa dirección a pantalla completa.

1. **Cuenta** de [Play Console](https://play.google.com/console). Una cuenta personal nueva debe hacer una [prueba cerrada con 12 personas durante 14 días seguidos](https://support.google.com/googleplay/android-developer/answer/14151465)
   antes de publicar para todos; una fuente no oficial dice que las cuentas de empresa están exentas.
2. **El archivo**: `npm run android:play -- app.tudominio.pe pe.tudominio.app` crea el `.aab` (el que se sube) y un `.apk` para probar antes. La clave de subida se guarda fuera del repositorio. Apunta ya a Android 16
   (API 36), que [Google exige desde el 31/08/2026](https://support.google.com/googleplay/android-developer/answer/11926878).
3. **Unir la app con la web**: en Play Console › *Integridad de la app* copiar la huella SHA-256 de la firma y ponerla en `/opt/planmark/despliegue/.env` (`ANDROID_HUELLA`, junto con `ANDROID_PAQUETE`); después,
   `docker compose up -d` en esa carpeta. Sin esto sale la barra del navegador arriba.
4. **Ficha**: icono de 512 px (`icons/icon-512.png`), imagen de 1024×500, capturas de teléfono y tablet, descripción.
5. **Formularios**: política de privacidad (`/privacidad`), [eliminación de cuentas](https://support.google.com/googleplay/android-developer/answer/13327111) (`/eliminar-cuenta`), seguridad de los datos (según
   [`seguridad/datos-personales.md`](seguridad/datos-personales.md)), clasificación de contenido y una cuenta de prueba para que Google pueda entrar.
6. **Registro**: mientras `CUENTAS` tenga correos, solo entran esas personas y las invitadas. Para abrirlo a cualquiera, poner `CUENTAS=-`.

## Antes de abrirlo al público

- Que un abogado revise `/privacidad` y `/terminos` (son un borrador, en `server/legal.js`) e inscribir el banco de datos en la ANPD (gratis).
- Límite de espacio por cuenta según el plan (`planes.md`): hoy solo hay límite por proyecto y por copias.
- Si se cobran los planes dentro de la app de Android, revisar antes las reglas de pagos de Google Play para el Perú.
