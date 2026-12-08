import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { FIREBASE_SDK_VERSION } from '../../firebase-config.js';

const origin = 'https://www.gstatic.com';
const checkedVersion = '10.12.2';
const manifest = await readFile(new URL('./firebase.sha256', import.meta.url), 'utf8');
const hashes = Object.fromEntries(manifest.trim().split('\n').map(line => {
  const match = /^([a-f0-9]{64})  (firebase-(?:app|auth|firestore|app-check)\.js)$/.exec(line);
  assert.ok(match, 'Formato inválido no manifesto do SDK');
  return [match[2], match[1]];
}));
assert.equal(FIREBASE_SDK_VERSION, checkedVersion, 'Revalide o SDK do navegador ao trocar sua versão');
const cache = new URL('../../.local-cache/browser-sdk/', import.meta.url);
export const sdkBase = `${origin}/firebasejs/${checkedVersion}/`;

function verify(name, content) {
  assert.equal(createHash('sha256').update(content).digest('hex'), hashes[name], `Hash divergente em ${name}`);
  return content;
}

export async function readSdkAssets() {
  return new Map(await Promise.all(Object.keys(hashes).map(async name =>
    [sdkBase + name, verify(name, await readFile(new URL(name, cache)))]
  )));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await mkdir(cache, { recursive: true });
  for (const name of Object.keys(hashes)) {
    const path = new URL(name, cache);
    try {
      verify(name, await readFile(path));
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      const response = await fetch(sdkBase + name, { redirect: 'error', signal: AbortSignal.timeout(30000) });
      assert.ok(response.ok, `Falha ao obter o SDK estático: HTTP ${response.status}`);
      const temporary = new URL(name + '.download', cache);
      await writeFile(temporary, verify(name, Buffer.from(await response.arrayBuffer())));
      await rename(temporary, path);
    }
  }
  console.log(`Módulos públicos Firebase ${checkedVersion} validados para os testes.`);
}
