import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { host, projectId, verifyConfig } from './isolation.mjs';

const [mode, ...extra] = process.argv.slice(2);
assert(['setup', 'start', 'test', 'browser-sdk', 'serve', 'smoke'].includes(mode) && extra.length === 0, 'Use setup, start, test browser-sdk, serve ou smoke sem argumentos extras');
verifyConfig();
const root = fileURLToPath(new URL('..', import.meta.url));
const cache = join(root, '.local-cache', 'emulators');
mkdirSync(cache, { recursive: true });

const cli = join(root, 'node_modules', 'firebase-tools', 'lib');
const { firestore } = JSON.parse(readFileSync(join(cli, 'emulator', 'downloadableEmulatorInfo.json')));
const jarName = `cloud-firestore-emulator-v${firestore.version}.jar`;
const jar = join(cache, jarName);
const downloadUrl = `https://storage.googleapis.com/firebase-preview-drop/emulator/${jarName}`;
assert.match(firestore.version, /^\d+\.\d+\.\d+$/);
assert.equal(firestore.downloadPathRelativeToCacheDir, jarName);
assert.equal(firestore.remoteUrl, downloadUrl);

async function verifyJar(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  assert.equal(hash.digest('hex'), firestore.expectedChecksumSHA256, 'SHA-256 inválido para o emulador');
}

if (mode === 'setup') {
  if (existsSync(jar)) {
    await verifyJar(jar);
  } else {
    const staging = mkdtempSync(join(cache, 'download-'));
    try {
      const response = await fetch(downloadUrl, { redirect: 'error', signal: AbortSignal.timeout(180_000) });
      assert.ok(response.ok && response.body, `Download do emulador falhou: HTTP ${response.status}`);
      const temporaryJar = join(staging, jarName);
      await pipeline(Readable.fromWeb(response.body), createWriteStream(temporaryJar));
      await verifyJar(temporaryJar);
      renameSync(temporaryJar, jar);
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  }
  console.log(`Emulador Firestore ${firestore.version} disponível com SHA-256 validado.`);
} else {
  await runEmulators();
}

async function runEmulators() {
  assert.ok(existsSync(jar), 'Execute npm run emulators:setup para baixar o emulador antes de iniciar');
  await verifyJar(jar);
  const profile = mkdtempSync(join(tmpdir(), 'md-firebase-'));

  const env = {
    PATH: process.env.PATH,
    JAVA_HOME: process.env.JAVA_HOME,
    HOME: profile,
    XDG_CONFIG_HOME: profile,
    TMPDIR: tmpdir(),
    CI: 'true',
    PLAYWRIGHT_BROWSERS_PATH: join(root, '.local-cache', 'browsers'),
    FIREBASE_CLI_DISABLE_UPDATE_CHECK: 'true',
    FIREBASE_EMULATORS_PATH: cache,
    GCLOUD_PROJECT: projectId,
    NODE_USE_ENV_PROXY: '1',
    HTTP_PROXY: 'http://127.0.0.1:1',
    HTTPS_PROXY: 'http://127.0.0.1:1',
    NO_PROXY: `${host},localhost,::1`
  };
  const args = [
    join(cli, 'bin', 'firebase.js'),
    mode === 'start' ? 'emulators:start' : 'emulators:exec',
    '--project', projectId,
    '--config', join(root, 'firebase.local.json'),
    '--only', 'auth,firestore',
    '--non-interactive'
  ];
  if (mode === 'smoke') args.push('node --test --test-timeout=85000 development/browser/standalone.test.mjs');
  if (mode === 'serve') args.push('node development/serve-dev.mjs');
  if (mode === 'test') args.push('node --test --test-concurrency=1 development/*.test.mjs');
  if (mode === 'browser-sdk') args.push('node --test --test-timeout=30000 development/browser/sdk-compatibility.mjs');

  try {
    const child = spawn(process.execPath, args, { cwd: root, env, stdio: 'inherit' });
    const forward = signal => child.kill(signal);
    process.on('SIGINT', forward);
    process.on('SIGTERM', forward);
    const result = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => resolve(code ?? (signal === 'SIGINT' ? 130 : 1)));
    });
    process.exitCode = result;
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}
