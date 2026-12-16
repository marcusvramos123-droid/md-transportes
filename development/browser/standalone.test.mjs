import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test } from 'node:test';
import { requireEmulators } from '../isolation.mjs';
import { launchBrowser } from './isolation.mjs';

requireEmulators();
const origin = 'http://127.0.0.1:4173';
const allowed = new Set([origin, 'http://127.0.0.1:9099', 'http://127.0.0.1:8080']);
test('Pacote DEV cria cotação e autentica Gestão com SDK real apenas em loopback', async t => {
  const server = spawn(process.execPath, ['development/serve-dev.mjs'], { stdio: 'inherit' });
  t.after(async () => {
    if (server.exitCode === null && server.signalCode === null) {
      const saiu = once(server, 'exit');
      server.kill();
      await saiu;
    }
  });
  const limite = Date.now() + 45000;
  while (!(await fetch(origin, { signal: AbortSignal.timeout(1000) }).then(r => r.ok, () => false))) {
    assert.ok(Date.now() < limite && server.exitCode === null, 'O servidor DEV não iniciou');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const externos = [], vistos = new Set();
  await context.route('**/*', route => {
    const destino = new URL(route.request().url()).origin;
    vistos.add(destino);
    if (allowed.has(destino)) return route.continue();
    externos.push(destino);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  await page.goto(origin + '/app.html#c-coleta');
  await page.locator('#f_origem').fill('Origem sintética');
  await page.locator('#f_destino').fill('Destino sintético');
  await page.locator('[data-chip="transporte"][data-v^="Distribuição"]').click();
  await page.locator('#f_pesokg').fill('35');
  await page.locator('#btnAvancar').click();
  await page.locator('#f_nome').fill('Cliente sintético');
  await page.locator('#f_whats').fill('92900000000');
  await page.locator('#btnAvancar').click();
  await page.locator('#btnAvancar').click();
  await page.getByRole('heading', { name: 'Cotação recebida!' }).waitFor();
  await page.getByRole('link', { name: 'Acompanhar pelo link privado' }).click();
  await page.getByRole('heading', { name: /MD-[A-Z0-9]+ · Coleta e Entrega/ }).waitFor();
  await page.goto(origin + '/admin.html');
  await page.locator('#email').fill('gestor@example.test');
  await page.locator('#senha').fill('senha-demo-local-4173');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.getByText('Cliente sintético', { exact: true }).waitFor();
  assert.deepEqual(externos, []);
  assert.deepEqual(vistos, allowed);
});
