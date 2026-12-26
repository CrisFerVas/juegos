// Verificación en dos pasos (nº 267): códigos de 6 cifras que cambian cada 30 s (TOTP, RFC 6238), los de Google Authenticator, Microsoft
// Authenticator, Aegis… Gratis y sin conexión. Sin librerías: solo `node:crypto`.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP = 30000;

export function toBase32(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of buf) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += B32[(value >>> bits) & 31];
      value &= (1 << bits) - 1;
    }
  }
  return bits ? out + B32[(value << (5 - bits)) & 31] : out;
}

/** Código de 6 cifras de un paso de 30 s. */
export function totpCode(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const mac = crypto.createHmac('sha1', secret).update(msg).digest(); // SHA-1 es lo que admiten todas las aplicaciones de códigos
  const at = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1000000).padStart(6, '0');
}

/**
 * Paso al que corresponde un código, o 0 si no vale. Admite el anterior y el siguiente (relojes algo desajustados) y nunca uno ya usado
 * (`last`): quien vea el código por encima del hombro no puede repetirlo.
 */
export function checkTotp(secret, code, last = 0, now = Date.now()) {
  if (!/^\d{6}$/.test(code)) return 0;
  const current = Math.floor(now / STEP);
  for (const step of [current, current - 1, current + 1]) {
    if (step > last && crypto.timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(code))) return step;
  }
  return 0;
}

export const newSecret = () => crypto.randomBytes(20);
/** Dirección que entienden las aplicaciones de códigos (se enseña como QR). */
export const totpUri = (secret, email) =>
  `otpauth://totp/${encodeURIComponent(`PlanMark:${email}`)}?secret=${toBase32(secret)}&issuer=PlanMark&algorithm=SHA1&digits=6&period=30`;

/**
 * Caja para guardar cifrados (AES-256-GCM) los secretos de la verificación en dos pasos. La clave está en DATA_DIR/clave.key, fuera de la
 * base de datos: quien consiga una copia de la base de datos no puede generar códigos. `owner` ata cada secreto a su cuenta.
 * Si se pierde la clave no se pierde nada más: cada persona entra con un código de recuperación y la vuelve a activar.
 */
export function openVault(dataDir) {
  const file = path.join(dataDir, 'clave.key');
  let key;
  const load = () => {
    if (key) return key;
    try {
      fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
    const buf = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex');
    if (buf.length !== 32) throw new Error('clave.key está dañada: recupérala de la copia del servidor');
    return (key = buf);
  };
  return {
    seal(data, owner) {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', load(), iv).setAAD(Buffer.from(owner));
      return Buffer.concat([iv, c.update(data), c.final(), c.getAuthTag()]).toString('base64');
    },
    open(sealed, owner) {
      const buf = Buffer.from(String(sealed), 'base64');
      const d = crypto.createDecipheriv('aes-256-gcm', load(), buf.subarray(0, 12), { authTagLength: 16 });
      d.setAAD(Buffer.from(owner));
      d.setAuthTag(buf.subarray(-16));
      return Buffer.concat([d.update(buf.subarray(12, -16)), d.final()]);
    },
  };
}
