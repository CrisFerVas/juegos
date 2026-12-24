// App Android de demostración (nº 118): copia la web a android/app/src/main/assets/www y compila el APK firmado.
// Uso: npm run android  (necesita JDK 17+, Gradle 8.13+ y el SDK de Android en ANDROID_HOME, p. ej. /opt/android-sdk).
// Resultado: android/PlanMark-demo-v<NN>.apk
import { cpSync, rmSync, mkdirSync, existsSync, copyFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { ROOT, read } from './project.mjs';

const ANDROID = join(ROOT, 'android');
const WWW = join(ANDROID, 'app/src/main/assets/www');
rmSync(WWW, { recursive: true, force: true });
mkdirSync(WWW, { recursive: true });
for (const f of ['index.html', 'manifest.webmanifest', 'sw.js']) copyFileSync(join(ROOT, f), join(WWW, f));
for (const d of ['css', 'js', 'icons', 'vendor', 'tutoriales']) cpSync(join(ROOT, d), join(WWW, d), { recursive: true });

// Firma de demostración (no sirve para Play Store)
const ks = join(ANDROID, 'app/demo.keystore');
if (!existsSync(ks)) {
  execFileSync('keytool', ['-genkeypair', '-keystore', ks, '-storepass', 'planmark-demo', '-keypass', 'planmark-demo', '-alias', 'demo',
    '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', 'CN=PlanMark demo, O=PlanMark, C=PE'], { stdio: 'inherit' });
}
process.env.ANDROID_HOME ||= '/opt/android-sdk';
// Si hay un proxy (HTTPS_PROXY), Gradle no lo hereda en su proceso de compilación: se le pasa explícitamente.
// MAVEN_MIRROR (opcional, lo lee settings.gradle): espejo local de Maven Central si la red es poco fiable.
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const proxyArgs = [];
if (proxy) {
  const u = new URL(proxy);
  proxyArgs.push(`-Dhttps.proxyHost=${u.hostname}`, `-Dhttps.proxyPort=${u.port || 80}`, '-Dhttp.nonProxyHosts=localhost|127.0.0.1');
}
execFileSync('gradle', ['--no-daemon', '-q', ...proxyArgs, 'assembleRelease'], { cwd: ANDROID, stdio: 'inherit' });
const version = JSON.parse(read('package.json')).version.split('.')[1];
const out = join(ANDROID, `PlanMark-demo-v${version}.apk`);
copyFileSync(join(ANDROID, 'app/build/outputs/apk/release/app-release.apk'), out);
console.log(`APK: ${out} · ${(statSync(out).size / 1048576).toFixed(1)} MB`);
