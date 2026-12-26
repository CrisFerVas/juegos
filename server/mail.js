// Envío de correos por SMTP sin dependencias (nº 251): invitaciones a un proyecto, código para confirmar el email y para recuperar
// la contraseña. Vale cualquier proveedor: SMTP_URL=smtps://usuario:clave@servidor:465 (o smtp://…:587, con STARTTLS).
import net from 'node:net';
import tls from 'node:tls';
import os from 'node:os';
import crypto from 'node:crypto';

const TIMEOUT = 20000;
const oneLine = (s) => String(s ?? '').replace(/[\r\n\0]+/g, ' ').trim();
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const wrap = (s) => s.replace(/.{76}/g, '$&\r\n');
/** Texto de una cabecera: con tildes va codificado (RFC 2047), en trozos cortos sin partir ningún carácter. */
function header(text) {
  const s = oneLine(text);
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  const parts = [''];
  for (const ch of s) {
    if (Buffer.byteLength(parts.at(-1) + ch) > 42) parts.push('');
    parts[parts.length - 1] += ch;
  }
  return parts.map((p) => `=?UTF-8?B?${b64(p)}?=`).join('\r\n ');
}
const ADDRESS = /^[^\s<>@"(),;:\\]+@[^\s<>@"(),;:\\]+$/;

/** «PlanMark <avisos@obra.pe>» o solo la dirección → { name, address }. */
function parseFrom(from) {
  const m = /^(.*)<([^<>]+)>\s*$/.exec(oneLine(from));
  const out = m ? { name: m[1].replace(/"/g, '').trim(), address: m[2].trim() } : { name: '', address: oneLine(from) };
  if (!ADDRESS.test(out.address)) throw new Error('MAIL_FROM no es un email válido');
  return out;
}

function buildMessage({ from, to, subject, text, html }) {
  const boundary = `pm-${crypto.randomBytes(12).toString('hex')}`;
  const part = (type, body) => `--${boundary}\r\nContent-Type: ${type}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(b64(body))}\r\n`;
  return [
    `From: ${from.name ? `${header(/^[\x20-\x7e]*$/.test(from.name) ? `"${from.name}"` : from.name)} ` : ''}<${from.address}>`,
    `To: <${to}>`,
    `Subject: ${header(subject)}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@${from.address.split('@')[1]}>`,
    'MIME-Version: 1.0',
    'Auto-Submitted: auto-generated',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `${part('text/plain', text)}${part('text/html', html)}--${boundary}--`,
  ].join('\r\n');
}

/** Conversación SMTP sobre un socket: `cmd` envía una línea y espera la respuesta esperada. */
function dialog(socket) {
  let buffer = '';
  let lines = [];
  const ready = [];
  const waiting = [];
  let dead = null;
  const fail = (err) => {
    dead ||= err;
    waiting.splice(0).forEach((w) => w.reject(dead));
  };
  const onData = (chunk) => {
    buffer += chunk.toString('utf8');
    if (buffer.length > 65536) return socket.destroy(new Error('Respuesta SMTP demasiado larga'));
    for (let i; (i = buffer.indexOf('\n')) >= 0; ) {
      const line = buffer.slice(0, i).replace(/\r$/, '');
      buffer = buffer.slice(i + 1);
      lines.push(line);
      if (/^\d{3}(?: |$)/.test(line)) {
        const reply = { code: Number(line.slice(0, 3)), text: lines.join('\n') };
        lines = [];
        const w = waiting.shift();
        if (w) w.resolve(reply);
        else ready.push(reply);
      }
    }
  };
  const onClose = () => fail(new Error('El servidor de correo cerró la conexión'));
  socket.on('data', onData);
  socket.on('error', fail);
  socket.on('close', onClose);
  const read = () => (ready.length ? Promise.resolve(ready.shift()) : dead ? Promise.reject(dead) : new Promise((resolve, reject) => waiting.push({ resolve, reject })));
  return {
    async cmd(line, ok, label = String(line).split(' ')[0]) {
      if (line !== null) socket.write(`${line}\r\n`);
      const r = await read();
      if (Math.floor(r.code / 100) !== ok) throw new Error(`SMTP ${label || 'saludo'}: ${r.text.slice(0, 200)}`);
      return r;
    },
    release() {
      socket.off('data', onData);
      socket.off('close', onClose);
      socket.off('error', fail);
    },
  };
}

/** Crea el que envía: `send({ to, subject, text, html })`. Lanza un error si la configuración no es válida. */
export function createMailer({ url, from, tlsOptions = {} }) {
  const u = new URL(url);
  if (!['smtp:', 'smtps:'].includes(u.protocol)) throw new Error('SMTP_URL debe empezar por smtp:// o smtps://');
  const secure = u.protocol === 'smtps:';
  const host = u.hostname;
  const port = Number(u.port) || (secure ? 465 : 587);
  const user = decodeURIComponent(u.username);
  const pass = decodeURIComponent(u.password);
  const sender = parseFrom(from || user);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(host);
  const secureOptions = { host, ...(net.isIP(host) ? {} : { servername: host }), ...tlsOptions };

  async function talk(first, message, to) {
    let socket = first.socket;
    let d = dialog(socket);
    const hello = `EHLO ${os.hostname().replace(/[^A-Za-z0-9.-]/g, '') || 'localhost'}`;
    await d.cmd(null, 2, 'saludo');
    let caps = (await d.cmd(hello, 2)).text;
    if (!secure && /STARTTLS/i.test(caps)) {
      await d.cmd('STARTTLS', 2);
      d.release();
      socket = first.replace(tls.connect({ ...secureOptions, socket }));
      d = dialog(socket);
      caps = (await d.cmd(hello, 2)).text;
    } else if (!secure && !local) {
      throw new Error('El servidor de correo no ofrece conexión cifrada'); // la clave y los códigos nunca van sin cifrar
    }
    if (user) {
      if (/AUTH[ =][^\n]*PLAIN/i.test(caps)) await d.cmd(`AUTH PLAIN ${b64(`\0${user}\0${pass}`)}`, 2);
      else {
        await d.cmd('AUTH LOGIN', 3);
        await d.cmd(b64(user), 3, 'AUTH');
        await d.cmd(b64(pass), 2, 'AUTH');
      }
    }
    await d.cmd(`MAIL FROM:<${sender.address}>`, 2);
    await d.cmd(`RCPT TO:<${to}>`, 2);
    await d.cmd('DATA', 3);
    await d.cmd(`${message.replace(/^\./gm, '..')}\r\n.`, 2, 'mensaje');
    socket.write('QUIT\r\n');
    d.release();
  }

  return {
    async send({ to, subject, text, html }) {
      if (!ADDRESS.test(to)) throw new Error('Dirección de correo no válida');
      const message = buildMessage({ from: sender, to, subject, text, html });
      let current = secure ? tls.connect({ ...secureOptions, port }) : net.connect({ host, port });
      const base = current;
      const ignore = () => {};
      base.on('error', ignore);
      const holder = {
        socket: current,
        replace(s) {
          current = s;
          s.on('error', ignore);
          return s;
        },
      };
      let timer;
      try {
        await Promise.race([
          talk(holder, message, to),
          new Promise((_, reject) => (timer = setTimeout(() => reject(new Error('El servidor de correo no responde')), TIMEOUT))),
        ]);
        current.end();
      } catch (err) {
        current.destroy();
        base.destroy();
        throw err;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

// ---------- Textos ----------
const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const page = (body) => `<!doctype html><html lang="es"><body style="margin:0;padding:24px 12px;background:#eef1f5;font-family:Arial,Helvetica,sans-serif;color:#1b2733">
<div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden">
<div style="background:#12305a;color:#ffffff;padding:16px 24px;font-size:18px;font-weight:bold">PlanMark</div>
<div style="padding:24px;font-size:15px;line-height:1.5">${body}</div></div></body></html>`;

export const ROLE_TEXT = {
  admin: ['Administrador', 'cambiar todo el proyecto, incluido quién tiene acceso'],
  miembro: ['Miembro', 'crear y editar tareas, planos y equipo'],
  seguidor: ['Seguidor', 'ver el proyecto, sin modificarlo'],
};

export function inviteMail({ projectName, role, invitedBy, url, email, days }) {
  const [name, can] = ROLE_TEXT[role];
  const who = invitedBy || 'El administrador';
  return {
    subject: `${who} te invita al proyecto «${projectName}»`,
    text: `${who} te invita al proyecto «${projectName}» en PlanMark.\n\nTu rol: ${name} (${can}).\n\nAcepta la invitación aquí:\n${url}\n\n`
      + `La invitación es personal: entra con el correo ${email}. Caduca en ${days} días.\nSi no esperabas este mensaje, ignóralo.\n`,
    html: page(`<p>${escHtml(who)} te invita al proyecto <strong>«${escHtml(projectName)}»</strong>.</p>
<p>Tu rol: <strong>${name}</strong> (${can}).</p>
<p style="margin:24px 0"><a href="${escHtml(url)}" style="background:#12305a;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block">Aceptar la invitación</a></p>
<p style="font-size:13px;color:#5a6876">La invitación es personal: entra con el correo ${escHtml(email)}. Caduca en ${days} días. Si no esperabas este mensaje, ignóralo.</p>`),
  };
}

export function codeMail({ code, reason, minutes }) {
  const why = { verify: 'para confirmar tu correo', recover: 'para cambiar tu contraseña' }[reason];
  return {
    subject: `${code} es tu código de PlanMark`,
    text: `Tu código ${why}: ${code}\n\nCaduca en ${minutes} minutos. No se lo des a nadie. Si no lo has pedido tú, ignora este mensaje.\n`,
    html: page(`<p>Tu código ${why}:</p><p style="font-size:28px;font-weight:bold;letter-spacing:3px;margin:16px 0">${code}</p>
<p style="font-size:13px;color:#5a6876">Caduca en ${minutes} minutos. No se lo des a nadie. Si no lo has pedido tú, ignora este mensaje.</p>`),
  };
}

/** Aviso de algo importante en la cuenta (nº 267): así, si no fue la persona, se entera enseguida. */
export function alertMail({ title, detail, when, url }) {
  const act = 'Si has sido tú, no tienes que hacer nada. Si no, entra en PlanMark, cambia la contraseña y cierra los dispositivos que no reconozcas (Mi cuenta).';
  return {
    subject: `PlanMark: ${title}`,
    text: `${title}\n\n${detail}\n${when}\n\n${act}\n${url ? `\n${url}\n` : ''}`,
    html: page(`<p><strong>${escHtml(title)}</strong></p><p>${escHtml(detail)}<br>${escHtml(when)}</p><p style="font-size:13px;color:#5a6876">${act}</p>`),
  };
}
