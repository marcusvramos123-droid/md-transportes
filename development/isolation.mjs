import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export const projectId = 'demo-md-transportes';
export const host = '127.0.0.1';
export const authPort = 9099;
export const firestorePort = 8080;

export function verifyConfig() {
  const config = JSON.parse(readFileSync(new URL('../firebase.local.json', import.meta.url)));
  assert.deepEqual(config, {
    firestore: { rules: 'firestore.rules', indexes: 'firestore.indexes.json' },
    emulators: {
      auth: { host, port: authPort },
      firestore: { host, port: firestorePort },
      hub: { host },
      logging: { host },
      ui: { enabled: false },
      singleProjectMode: true
    }
  }, 'A configuração deve usar somente Auth e Firestore em loopback');
}

export function requireEmulators() {
  verifyConfig();
  assert.equal(process.env.GCLOUD_PROJECT, projectId);
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, `${host}:${authPort}`);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, `${host}:${firestorePort}`);
}
