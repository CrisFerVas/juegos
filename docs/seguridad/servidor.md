# Publicar el servidor de forma segura

Todo lo de aquí es gratis salvo el alojamiento y el dominio.

## 1. Preparar la máquina (Ubuntu)

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y unattended-upgrades fail2ban ufw      # parches solos y bloqueo de quien prueba contraseñas
sudo dpkg-reconfigure -plow unattended-upgrades
sudo ufw default deny incoming && sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw allow 443/udp && sudo ufw enable
```

Entrar por SSH **solo con clave**: con la clave ya probada en otra ventana, en `/etc/ssh/sshd_config` poner `PasswordAuthentication no` y
`PermitRootLogin no`, y `sudo systemctl reload ssh`. Elegir un disco cifrado si el alojamiento lo ofrece, y activar los dos pasos en su panel.

## 2. Arrancar PlanMark

Con [Docker](https://docs.docker.com/engine/install/ubuntu/) y el dominio apuntando ya a la máquina:

```bash
git clone https://github.com/CrisFerVas/juegos planmark && cd planmark/despliegue
cp ejemplo.env .env && chmod 600 .env && nano .env        # dominio y correo
docker compose up -d --build
docker compose logs app                                   # las líneas «· Seguridad:» dicen lo que falta: no debe quedar ninguna
```

El certificado HTTPS se consigue y se renueva solo (Caddy). El contenedor de la app no se ve desde internet, es de solo lectura, no usa root y
Node solo puede tocar `/data`. Sin Docker: `npm run start:seguro` detrás de un proxy con HTTPS, con `TRUST_PROXY=1`.

Actualizar: `git pull && docker compose up -d --build`. Hacerlo al menos una vez al mes aunque PlanMark no cambie (`docker compose build --pull`):
trae los parches de Node y de Alpine.

## 3. Copias (regla 3-2-1)

| Qué | Quién la hace | Dónde |
|---|---|---|
| Base de datos | PlanMark, cada día; comprueba que se puede leer; guarda 7 | `/data/snapshots` |
| Planos y fotos (`/data/files`, `/data/backups`) | **El alojamiento**: activar la copia diaria del disco | Fuera de la máquina |
| `clave.key` y `.env` | Tú, una vez, al instalar | Un gestor de contraseñas, **separadas** de las copias |

Sin `clave.key` no se pierde ningún dato, pero quien tenga dos pasos deberá entrar con un código de recuperación y activarlos otra vez.
Si la copia del disco sale del alojamiento, cifrarla antes (`restic` y `age` son gratis).

### Recuperar

```bash
docker compose stop app
docker compose run --rm --entrypoint sh app -c 'cd /data && ls snapshots && rm -f obraplan.db-wal obraplan.db-shm && cp snapshots/obraplan-AAAA-MM-DD.db obraplan.db'
docker compose up -d
```

Lo que cada teléfono tenga sin enviar vuelve a subir solo. **Ensayarlo cada 3 meses** en otra máquina y apuntar la fecha y cuánto se tardó: una copia
que nunca se ha restaurado no cuenta como copia. Objetivo: perder como mucho 24 horas y volver en menos de 4.

## 4. Revisiones

- **Cada semana**: `docker compose exec app node server/admin.js actividad 500`. Buscar muchos «contraseña incorrecta» o «segundo paso incorrecto».
- **Cada mes**: actualizar; mirar la pestaña Security de GitHub; `docker compose exec app node server/admin.js users` y quitar cuentas que sobren.
- **Cada 3 meses**: ensayo de recuperación.

Si alguien pierde el teléfono **y** los códigos: `node server/admin.js quitar-dos-pasos <email>`, después de llamarle por teléfono para confirmar que es él o ella.
