#!/usr/bin/env bash
# Instala PlanMark en un servidor Ubuntu 24.04 recién creado (nº 269). Guía paso a paso: docs/publicar.md
#   curl -fsSL https://raw.githubusercontent.com/CrisFerVas/juegos/claude/fieldwire-like-app-xgfr2a/despliegue/instalar.sh -o instalar.sh
#   bash instalar.sh
# Se puede repetir sin perder nada: enseña lo que se escribió la vez anterior y solo cambia lo que se escriba de nuevo.
set -euo pipefail

REPO=${PLANMARK_REPO:-https://github.com/CrisFerVas/juegos}
DIR=${PLANMARK_DIR:-/opt/planmark}
ENVF=$DIR/despliegue/.env
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a

title() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
fail() { printf '\n\033[31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || fail 'Ejecútalo como root (en DigitalOcean, la consola web ya entra así).'
grep -q '^ID=ubuntu' /etc/os-release || fail 'Este instalador es para Ubuntu (se recomienda la 24.04 LTS).'

title '1 de 5 · Programas y actualizaciones'
apt-get update -q
apt-get install -y -q ca-certificates curl git ufw fail2ban unattended-upgrades docker.io docker-buildx docker-compose-v2 python3
# Con 2 GB o menos, algo de memoria de reserva en el disco
if [ "$(awk '/MemTotal/{print $2}' /proc/meminfo)" -lt 3000000 ] && [ -z "$(swapon --show 2>/dev/null)" ] && [ ! -e /swapfile ]; then
  if fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile; then
    echo '/swapfile none swap sw 0 0' >> /etc/fstab
  else
    rm -f /swapfile
  fi
fi

title '2 de 5 · Protección'
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades
ufw allow OpenSSH >/dev/null
ufw allow 80,443/tcp >/dev/null
ufw allow 443/udp >/dev/null
ufw default deny incoming >/dev/null
ufw --force enable >/dev/null
systemctl enable --now fail2ban docker >/dev/null 2>&1 || true
# Solo si ya se entra con clave SSH se cierra la entrada con contraseña: así nadie se queda fuera
if [ -s /root/.ssh/authorized_keys ]; then
  printf 'PasswordAuthentication no\nPermitRootLogin prohibit-password\n' > /etc/ssh/sshd_config.d/00-planmark.conf
  systemctl reload ssh 2>/dev/null || true
  echo 'Entrada por SSH: solo con clave.'
else
  echo 'Entrada por SSH: con contraseña (que sea larga). fail2ban bloquea a quien prueba contraseñas.'
fi

title '3 de 5 · Descargar PlanMark'
if [ -d "$DIR/.git" ]; then git -C "$DIR" pull --ff-only -q; else git clone -q --depth 1 "$REPO" "$DIR"; fi
echo "Versión $(sed -n "s/^const CACHE = '[a-z-]*\(v[0-9]*\)'.*/\1/p" "$DIR/sw.js")"

title '4 de 5 · Tus datos'
umask 077
[ -f "$ENVF" ] || cp "$DIR/despliegue/ejemplo.env" "$ENVF"
chmod 600 "$ENVF"
# Valor guardado, sin comillas. Los de ejemplo cuentan como vacíos
saved() { sed -n "s/^$1=//p" "$ENVF" | tail -1 | sed "s/^'\(.*\)'\$/\1/" | grep -v 'ejemplo\.pe' || true; }
save() { python3 - "$ENVF" "$1" "$2" <<'PY'
import re, sys
file, key, value = sys.argv[1:]
value = re.sub(r"[\r\n']", ' ', value).strip()
line = f"{key}='{value}'" if value else f"{key}="
text = open(file, encoding='utf-8').read()
new, n = re.subn(rf'(?m)^{key}=.*$', lambda _: line, text)
open(file, 'w', encoding='utf-8').write(new if n else text.rstrip('\n') + '\n' + line + '\n')
PY
}
encode() { python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$1"; }
# ask VARIABLE «pregunta» → guarda la respuesta; con Intro se queda lo que había
ask() {
  local old answer
  old=$(saved "$1")
  read -r -p "$2${old:+ [$old]}: " answer
  save "$1" "${answer:-$old}"
}
EMAIL='^[^[:space:]@,]+@[^[:space:]@,]+\.[^[:space:]@,]+$'

while :; do
  ask DOMINIO 'Dirección de la app, sin https:// (p. ej. app.midominio.pe o miobra.duckdns.org)'
  D=$(saved DOMINIO)
  [[ $D =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] && break
  echo 'Escríbela en minúsculas, sin https:// ni barras.'
done
ask RESPONSABLE 'Tu nombre o razón social y RUC (sale en la política de privacidad)'
while :; do
  ask CONTACTO 'Correo de contacto, público (sale en la política de privacidad)'
  [[ $(saved CONTACTO) =~ $EMAIL ]] && break
  echo 'No parece un correo.'
done
[ -n "$(saved CUENTAS)" ] || save CUENTAS "$(saved CONTACTO)"
echo 'Correos que pueden crear cuenta sin invitación, separados por comas. El resto entra solo si lo invitas a un proyecto.'
echo 'Un guion (-) deja que se registre cualquiera.'
ask CUENTAS 'Correos'

echo
echo 'Servicio de correo: envía las invitaciones y los códigos. Déjalo vacío para ponerlo después repitiendo este instalador.'
if [ -n "$(saved SMTP_URL)" ]; then read -r -p 'Ya hay uno puesto. ¿Cambiarlo? (s/N): ' change; else change=s; fi
if [[ ${change:-n} =~ ^[sS] ]]; then
  read -r -p 'Usuario SMTP (en Brevo: Configuración › SMTP y API › Login): ' user
  if [ -n "$user" ]; then
    read -r -s -p 'Clave SMTP (no se ve al pegarla): ' key; echo
    read -r -p 'Servidor y puerto [smtp-relay.brevo.com:2525]: ' host
    host=${host:-smtp-relay.brevo.com:2525}
    scheme=smtp; [ "${host##*:}" = 465 ] && scheme=smtps
    save SMTP_URL "$scheme://$(encode "$user"):$(encode "$key")@$host"
    unset key
  fi
fi
if [ -n "$(saved SMTP_URL)" ]; then
  while :; do
    old=$(saved MAIL_FROM | sed -n 's/.*<\(.*\)>.*/\1/p')
    read -r -p "Correo desde el que se envía, ya autorizado en ese servicio${old:+ [$old]}: " from
    from=${from:-$old}
    [[ $from =~ $EMAIL ]] && break
    echo 'No parece un correo.'
  done
  save MAIL_FROM "PlanMark <$from>"
fi
# Cada proyecto, como mucho la mitad del disco (el servidor deja siempre 1 GB libre)
size=$(df -BG --output=size "$DIR" | tail -1 | tr -dc 0-9)
save PROJECT_QUOTA_GB "$((size / 2 > 1 ? size / 2 : 1))"

title '5 de 5 · Encender'
ips=" $(hostname -I) "
found=$(getent ahostsv4 "$D" | awk '{print $1; exit}' || true)
insecure=()
[ -z "${PLANMARK_PRUEBA:-}" ] || insecure=(-k) # prueba en local (dirección app.localhost): sin DNS y con certificado propio
if [ -z "${PLANMARK_PRUEBA:-}" ] && { [ -z "$found" ] || [[ $ips != *" $found "* ]]; }; then
  if [ -n "$found" ]; then echo "$D apunta a $found, que no es este servidor."; else echo "$D todavía no apunta a ningún sitio."; fi
  ip=$(echo "$ips" | awk '{print $1}')
  if [[ $D == *.duckdns.org ]]; then
    echo "En duckdns.org, escribe $ip en «current ip» de «${D%%.*}» y pulsa «update ip»."
  else
    # Sin subdominio: «obra.pe», pero también «obra.com.pe»
    if [[ $D =~ ^[^.]+\.([^.]+|(com|org|net|edu|gob|nom|co)\.[a-z]{2})$ ]]; then
      echo "En la web donde compraste el dominio, crea un registro de tipo A en la raíz («@») con el valor $ip."
    else
      echo "En la web donde compraste el dominio, crea un registro de tipo A con el nombre «${D%%.*}» y el valor $ip."
    fi
  fi
  fail 'Cuando esté (de unos minutos a unas horas), repite: bash instalar.sh. Tus respuestas quedan guardadas.'
fi
cd "$DIR/despliegue"
docker compose up -d --build
echo 'Esperando el certificado y la app…'
for _ in $(seq 60); do
  if [[ $(curl -fsS "${insecure[@]}" "https://$D/api/health" 2>/dev/null || true) == *'"ok":true'* ]]; then ready=1; break; fi
  sleep 3
done
if [ -z "${ready:-}" ]; then
  docker compose logs --tail 25
  fail "La app no contesta en https://$D. Copia estas líneas y envíaselas a quien te ayuda (no llevan contraseñas)."
fi
printf '\n\033[32mPlanMark funciona en https://%s\033[0m\n' "$D"
docker compose logs app 2>/dev/null | grep 'Seguridad:' | sed 's/.*Seguridad:/Falta:/' | sort -u || true
if [ -n "$(saved SMTP_URL)" ]; then docker compose exec -T app node --disable-warning=ExperimentalWarning server/admin.js probar-correo "$(saved CONTACTO)" || true; fi
echo 'Para poner una versión nueva: bash /opt/planmark/despliegue/actualizar.sh'
