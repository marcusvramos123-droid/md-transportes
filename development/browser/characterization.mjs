import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { after, before, test } from 'node:test';
import axe from 'axe-core';
import { launchBrowser } from './isolation.mjs';

const artifact = resolve(process.env.MD_BROWSER_ROOT || '_site');
let servedArtifact = artifact;
const mock = await readFile(new URL('./firebase.fixture.js', import.meta.url), 'utf8');
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml'
};
const server = createServer(async (req, res) => {
  try {
    if (req.method !== 'GET') { res.writeHead(405).end(); return; }
    const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    if (pathname === '/api/fixture-privada') {
      res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }).end('fixture sintética');
      return;
    }
    const local = resolve(servedArtifact, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!local.startsWith(servedArtifact + sep)) { res.writeHead(403).end(); return; }
    const body = await readFile(local);
    res.writeHead(200, {
      'content-type': types[extname(local)] || 'text/plain',
      'content-security-policy': "connect-src 'self'; object-src 'none'; frame-src 'none'"
    }).end(body);
  } catch {
    if (!res.headersSent) res.writeHead(404);
    res.end();
  }
});

const measurements = {};
let origin, browser;
before(async () => {
  assert.ok((await stat(artifact)).isDirectory(), 'Gere _site antes da suíte');
  await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await launchBrowser();
});
after(async () => {
  await browser?.close();
  if (server.listening) await new Promise(resolveClose => server.close(resolveClose));
  if (process.env.MD_BROWSER_REFERENCE) {
    const reference = JSON.parse(await readFile(process.env.MD_BROWSER_REFERENCE, 'utf8'));
    assert.deepEqual(measurements, reference.pages, 'Capturas ou estilos divergiram da baseline');
  }
  if (process.env.MD_BROWSER_METRICS) {
    const assets = await readdir(artifact, { recursive: true, withFileTypes: true });
    const files = assets.filter(item => item.isFile());
    const sizes = await Promise.all(files.map(item => stat(resolve(item.parentPath, item.name))));
    await writeFile(process.env.MD_BROWSER_METRICS, JSON.stringify({
      browser: browser?.version(), files: files.length, bytes: sizes.reduce((n, item) => n + item.size, 0),
      pages: measurements
    }, null, 2) + '\n');
  }
});

async function scenario(t, access = 'public', serviceWorkers = 'block', viewport = { width: 390, height: 844 }) {
  const context = await browser.newContext({
    viewport, locale: 'pt-BR', timezoneId: 'America/Manaus',
    reducedMotion: 'reduce', serviceWorkers
  });
  t.after(() => context.close());
  const blocked = [];
  const apis = new Map();
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      if (url.pathname === '/__axe.js') return route.fulfill({ body: axe.source, contentType: 'application/javascript' });
      if (/^\/__sdk\/firebase-(app|auth|firestore)\.js$/.test(url.pathname)) {
        return route.fulfill({ body: mock, contentType: 'application/javascript' });
      }
      if (apis.has(url.pathname)) return apis.get(url.pathname)(route);
      if (url.pathname === '/api/alerta-novo-pedido') return route.fulfill({ json: { ok: true } });
      return route.continue();
    }
    blocked.push(url.origin);
    return route.abort('blockedbyclient');
  });
  await context.addInitScript(role => {
    window.mdFixture = { access: role, writes: [], signIns: [] };
    navigator.geolocation.getCurrentPosition = (_ok, fail) => fail?.({ code: 1 });
    navigator.geolocation.watchPosition = () => 1;
    navigator.geolocation.clearWatch = () => {};
  }, access);
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.clock.setFixedTime(new Date('2026-12-07T16:00:00Z'));
  return { context, page, blocked, apis, open: path => page.goto(origin + path) };
}

async function visual(page, name, selector) {
  const target = page.locator(selector).first();
  await target.waitFor({ state: 'visible' });
  // O compilador no navegador da baseline injeta CSS após montar o DOM.
  await page.waitForFunction(() => getComputedStyle(document.body).marginTop === '0px');
  const style = await target.evaluate(element => {
    const css = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    return {
      x: +box.x.toFixed(2), y: +box.y.toFixed(2), width: +box.width.toFixed(2), height: +box.height.toFixed(2),
      background: css.backgroundColor, color: css.color, font: css.fontFamily, size: css.fontSize,
      display: css.display, padding: css.padding, radius: css.borderRadius
    };
  });
  const screenshot = await page.screenshot({ animations: 'disabled' });
  measurements[name] = { style, sha256: createHash('sha256').update(screenshot).digest('hex') };
}

async function login(page, input = '#email') {
  await page.locator(input).fill(input === '#usuario' ? 'fixture' : 'fixture@example.test');
  await page.locator('#senha').fill('senha-fixture');
  await page.locator('#loginForm').getByRole('button', { name: 'Entrar', exact: true }).click();
}

test('Site abre menu acessível, valida campos e confirma uma única cotação', async t => {
  const { page, open, blocked } = await scenario(t);
  await open('/');
  await visual(page, 'site', 'header');
  const menu = page.locator('#menuBtn');
  await menu.focus();
  await page.keyboard.press('Enter');
  assert.equal(await menu.getAttribute('aria-expanded'), 'true');
  await menu.click();
  assert.equal(await menu.getAttribute('aria-expanded'), 'false');
  await page.locator('#quoteForm').evaluate(form => form.requestSubmit());
  await page.locator('#formError').waitFor({ state: 'visible' });
  await page.locator('#nome').fill('Pessoa sintética');
  await page.locator('#servico').selectOption('Coleta e Entrega');
  await page.locator('#descricao').fill('Pedido de teste');
  await page.evaluate(() => { window.open = () => null; });
  await page.locator('#quoteForm').evaluate(form => form.requestSubmit());
  await page.waitForFunction(() => document.querySelector('#protoTxt').textContent.includes('Cotação recebida'));
  await page.locator('#quoteForm').evaluate(form => form.requestSubmit());
  assert.equal(await page.evaluate(() => mdFixture.writes.length), 1);
  assert.match(await page.locator('#waFallback').getAttribute('href'), /MD-90ABCD/);
  await page.evaluate(async () => { try { await fetch('https://bloqueado.example.invalid/'); } catch {} });
  assert.deepEqual(blocked, []);
});

test('Site desktop preserva menu horizontal, catálogo e composição visual', async t => {
  const { page, open } = await scenario(t, 'public', 'block', { width: 1280, height: 900 });
  await open('/');
  await visual(page, 'siteDesktop', 'header');
  assert.equal(await page.locator('#menuBtn').isVisible(), false);
  assert.equal(await page.locator('#svcGrid article').count(), 5);
});

test('App preserva catálogo, mensagens do formulário, protocolo e histórico', async t => {
  const { page, open } = await scenario(t);
  await open('/app.html#servicos');
  await visual(page, 'app', '#tabbar');
  assert.equal(await page.locator('a[href="#s-coleta"]').count(), 1);
  await open('/app.html#c-coleta');
  await page.locator('#btnAvancar').click();
  await page.locator('#wizErro').waitFor({ state: 'visible' });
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
  assert.match(await page.getByRole('link', { name: 'Confirmar no WhatsApp' }).getAttribute('href'), /MD-90ABCD/);
  await page.getByRole('link', { name: 'Ver minhas cotações' }).click();
  await page.getByText('Recebida', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => mdFixture.writes[0].data.fonte), 'app');
});

test('Admin autentica, lista cotações e muda para configuração', async t => {
  const { page, open } = await scenario(t, 'admin');
  await open('/admin.html');
  await visual(page, 'admin', '#loginForm');
  await login(page);
  await page.getByText('Cliente sintético', { exact: true }).waitFor();
  const tab = page.getByRole('tab', { name: 'Informações do site' });
  await tab.click();
  assert.equal(await tab.getAttribute('aria-selected'), 'true');
  await page.locator('#tab-config').waitFor({ state: 'visible' });
});

test('Gestão autentica e abre o pedido pelo hash preservado', async t => {
  const { page, open } = await scenario(t, 'admin');
  await open('/gestao.html#p-AbCdEf1234567890AbCd');
  await visual(page, 'gestao', '#loginForm');
  await login(page);
  await page.getByRole('heading', { name: 'Cliente sintético', exact: true }).waitFor();
  assert.match(page.url(), /#p-AbCdEf1234567890AbCd$/);
  await page.locator('[data-tab="inicio"]').click();
  await page.locator('[data-tab="inicio"][aria-current="page"]').waitFor();
  await page.locator('[data-tab="equipe"]').click();
  await page.getByText('Equipe', { exact: true }).first().waitFor();
});

test('Equipe apresenta o ponto, abre entregas e bloqueia perfil inativo', async t => {
  const { page, open } = await scenario(t, 'employee');
  await open('/equipe.html');
  await visual(page, 'equipe', '#loginForm');
  await login(page, '#usuario');
  await page.getByText('Olá, Pessoa', { exact: true }).waitFor();
  await page.locator('[data-tab="entregas"]').click();
  await page.getByText('Bipar notas que peguei').waitFor();
  assert.equal(await page.locator('[data-tab="entregas"]').getAttribute('aria-current'), 'page');

  const bloqueado = await scenario(t, 'blocked');
  await bloqueado.open('/equipe.html');
  await login(bloqueado.page, '#usuario');
  await bloqueado.page.locator('#vSemAcesso').waitFor({ state: 'visible' });
  assert.equal(await bloqueado.page.locator('#vApp').isVisible(), false);
});

test('Privacidade e manifestos preservam páginas e escopo do service worker', async t => {
  const { page, open, context } = await scenario(t, 'public', 'allow');
  await open('/privacidade.html');
  await visual(page, 'privacidade', 'h1');
  await open('/app.html');
  await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated');
  const manifests = await page.evaluate(async () => {
    const urls = ['manifest.webmanifest', 'manifest-gestao.webmanifest', 'manifest-equipe.webmanifest'];
    return Promise.all(urls.map(async url => (await fetch(url)).json()));
  });
  assert.deepEqual(manifests.map(m => new URL(m.start_url, origin).pathname), ['/app.html', '/gestao.html', '/equipe.html']);
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).scope);
  assert.equal(scope, origin + '/');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await open('/app.html#minhas');
  await page.getByText('Nenhuma cotação ainda').waitFor();
});

test('App usa WhatsApp quando o Firestore recusa a gravação', async t => {
  const { page, open } = await scenario(t);
  await open('/app.html#c-coleta');
  await page.evaluate(() => { mdFixture.denyWrite = true; });
  await page.locator('#f_origem').fill('Origem sintética');
  await page.locator('#f_destino').fill('Destino sintético');
  await page.locator('[data-chip="transporte"][data-v^="Distribuição"]').click();
  await page.locator('#f_pesokg').fill('35');
  await page.locator('#btnAvancar').click();
  await page.locator('#f_nome').fill('Cliente sintético');
  await page.locator('#f_whats').fill('92900000000');
  await page.locator('#btnAvancar').click();
  await page.locator('#btnAvancar').click();
  await page.getByRole('heading', { name: 'Quase lá!' }).waitFor();
  const wa = page.getByRole('link', { name: 'Enviar no WhatsApp' });
  assert.match(await wa.getAttribute('href'), /MD-90ABCD/);
  await page.waitForFunction(() => !document.querySelector('#tela').textContent.includes('A gravação ainda não foi confirmada'));
  assert.equal(await page.evaluate(() => mdFixture.writes.length), 0);
});

if (process.env.MD_BROWSER_PREVIOUS) {
  test('Service worker atualiza a instalação da baseline e abre o novo shell offline', async t => {
    const { page, open, context } = await scenario(t, 'public', 'allow');
    servedArtifact = resolve(process.env.MD_BROWSER_PREVIOUS);
    try {
      await open('/app.html');
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      // O app recarrega em controllerchange. Observo a troca do cache em uma
      // segunda aba da origem, sem o listener de recarga do cliente.
      const observador = await context.newPage();
      await observador.goto(origin + '/privacidade.html');
      const oldVersion = (await readFile(resolve(servedArtifact, 'sw.js'), 'utf8')).match(/const VERSAO = '([^']+)'/)[1];
      const legacy = await observador.evaluate(() => caches.keys());
      assert.ok(legacy.includes(oldVersion));
      const temFila = await stat(resolve(servedArtifact, 'services/fila-entregas.js')).then(() => true, () => false);
      const registro = temFila ? await observador.evaluate(async () => {
        const { criarFilaEntregas } = await import('/services/fila-entregas.js');
        const fila = criarFilaEntregas({ usuario: () => ({ uid: 'fixture-pwa' }) });
        return fila.enfileirar({ id: 'ordem-sintetica', acao: 'entregar', operacao: crypto.randomUUID(),
          chave: '0'.repeat(44), foto: 'data:image/jpeg;base64,/9j/2Q==' });
      }) : null;
      servedArtifact = artifact;
      const version = (await readFile(resolve(artifact, 'sw.js'), 'utf8')).match(/const VERSAO = '([^']+)'/)[1];
      assert.notEqual(version, oldVersion);
      await observador.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update(); });
      await observador.waitForFunction(async ({ version, oldVersion, temFila }) => {
        const versions = await caches.keys();
        return versions.includes(version) && !versions.includes(oldVersion) &&
          (!temFila || !!await (await caches.open(version)).match('/styles/design.css'));
      }, { version, oldVersion, temFila });
      await observador.waitForFunction(async () => (await navigator.serviceWorker.getRegistration()).active?.state === 'activated');
      if (registro) {
        const privada = await observador.evaluate(async () => {
          const resp = await fetch('/api/fixture-privada');
          return { conteudo: await resp.text(), cache: !!await caches.match('/api/fixture-privada') };
        });
        assert.deepEqual(privada, { conteudo: 'fixture sintética', cache: false });
      }
      await page.close();
      const offline = await context.newPage();
      await context.setOffline(true);
      await offline.goto(origin + '/app.html#minhas');
      await offline.getByText('Nenhuma cotação ainda').waitFor();
      assert.match(await offline.locator('link[href="styles/tailwind.css"]').getAttribute('href'), /tailwind/);
      if (registro) {
        const estado = await offline.evaluate(async registro => {
          const { criarFilaEntregas } = await import('/services/fila-entregas.js');
          const fila = criarFilaEntregas({ usuario: () => ({ uid: 'fixture-pwa' }) });
          return fila.estado(registro);
        }, registro);
        assert.equal(estado, 'pendente');
        assert.ok(await offline.locator('link[href="styles/design.css"]').evaluate(el => !!el.sheet));
        await context.setOffline(false);
        const retomada = await offline.evaluate(async registro => {
          const { criarFilaEntregas } = await import('/services/fila-entregas.js');
          const enviados = [];
          const fila = criarFilaEntregas({
            usuario: () => ({ uid: 'fixture-pwa' }),
            enviar: async dados => enviados.push(dados.id)
          });
          await fila.sincronizar();
          await fila.sincronizar();
          return { enviados, estado: await fila.estado(registro) };
        }, registro);
        assert.deepEqual(retomada, { enviados: ['ordem-sintetica'], estado: 'confirmado' });
      }
    } finally {
      servedArtifact = artifact;
    }
  });
}

test('Cliente recupera a cotação por link privado em outro contexto', async t => {
  const site = await scenario(t);
  await site.open('/');
  await site.page.locator('#nome').fill('Cliente sintético');
  await site.page.locator('#servico').selectOption('Coleta e Entrega');
  await site.page.locator('#descricao').fill('Fixture de rastreio');
  await site.page.evaluate(() => { window.open = () => null; });
  await site.page.locator('#quoteForm').evaluate(form => form.requestSubmit());
  const link = site.page.getByRole('link', { name: 'Acompanhar pedido pelo link privado' });
  await link.waitFor();
  const url = await link.getAttribute('href');
  const [, protocolo, token] = /#(MD-[A-Z0-9]{6})\/([a-f0-9]{64})$/.exec(url);
  const gravado = await site.page.evaluate(() => JSON.stringify(mdFixture.writes[0].data));
  assert.ok(!gravado.includes(token));
  assert.equal(JSON.parse(gravado).rastreioHash, createHash('sha256').update(token).digest('hex'));
  const outro = await scenario(t);
  const consultas = [];
  outro.apis.set('/api/acompanhar', route => {
    consultas.push(route.request().postDataJSON());
    return route.fulfill({ json: { protocolo, servico: 'Coleta e Entrega', status: 'concluida', progresso: { entregues: 1, total: 1 },
      etapas: [{ status: 'nova', data: null }, { status: 'concluida', data: null }] } });
  });
  await outro.open('/' + url);
  await outro.page.getByText('1 de 1 entregas concluídas').waitFor();
  assert.equal(await outro.page.getByRole('progressbar').getAttribute('value'), '1');
  await outro.page.locator('#linhaRastreio [aria-current="step"]').getByText('Serviço concluído').waitFor();
  assert.equal(new URL(outro.page.url()).hash, '');
  assert.deepEqual(consultas, [{ protocolo, token }]);
});

test('Admin cria a ordem para conferência e, na urgência, libera direto ao motorista', async t => {
  const { page, open, apis } = await scenario(t, 'admin');
  const chamadas = [];
  apis.set('/api/ordens', async route => {
    const dados = route.request().postDataJSON();
    chamadas.push(dados);
    await page.evaluate(d => {
      if (d.acao === 'aprovar') mdFixture.ordem = { servico: 'Coleta e Entrega', status: 'triagem', prazo: d.prazo,
        modo: d.modo, meta: d.meta, entregues: 0, coletadas: 0, rev: 1, responsavelUid: null, responsavelNome: '' };
      if (d.acao === 'liberar') Object.assign(mdFixture.ordem, { status: 'liberada', responsavelUid: d.uid,
        responsavelNome: 'Pessoa Sintética', motoristaNome: 'Pessoa Sintética', override: true, overrideMotivo: d.motivo, rev: 2 });
    }, dados);
    await route.fulfill({ json: { ok: true } });
  });
  await open('/admin.html');
  await page.evaluate(() => { mdFixture.proposta = 'orcamento'; });
  await login(page);
  await page.getByRole('button', { name: 'Aprovar e criar ordem' }).click();
  const janela = page.getByRole('dialog');
  await janela.getByLabel('Prazo em Manaus').fill('2030-06-15T09:30');
  await janela.getByRole('button', { name: 'Criar ordem e enviar para conferência' }).click();
  await janela.getByText(/Ninguém do escritório com conferência ligada/).waitFor();
  await janela.getByText('Liberar direto (urgência, pula a conferência)').click();
  await janela.getByLabel('Quem executa (motorista / ajudante)').selectOption('fixture-uid');
  await janela.getByLabel('Motivo da urgência (fica no histórico)').fill('Cliente pediu para hoje');
  await janela.getByRole('button', { name: 'Liberar agora' }).click();
  await janela.getByText('Com: Pessoa Sintética').waitFor();
  assert.deepEqual(chamadas.map(d => d.acao), ['aprovar', 'liberar']);
  assert.equal(chamadas[1].rev, 1);
  assert.equal(chamadas[1].uid, 'fixture-uid');
  assert.equal(chamadas[1].motivo, 'Cliente pediu para hoje');
});

test('Equipe inicia a tarefa, vincula nota e envia comprovante pelo controle da ordem', async t => {
  const { page, open, apis } = await scenario(t, 'employee');
  const comandos = [];
  apis.set('/api/ordens', async route => {
    const dados = route.request().postDataJSON();
    comandos.push(dados);
    await page.evaluate(d => {
      const o = mdFixture.ordem;
      o.rev++;
      if (d.acao === 'iniciar') o.status = 'em_execucao';
      if (d.acao === 'coletar') {
        o.coletadas++;
        mdFixture.notas = [{ chave: d.chave, numero: '1', status: 'rota' }];
      }
      if (d.acao === 'entregar') {
        o.entregues++;
        o.status = 'concluida';
        mdFixture.notas[0].status = 'entregue';
      }
    }, dados);
    await route.fulfill({ json: { ok: true } });
  });
  await open('/equipe.html');
  await page.evaluate(() => {
    mdFixture.ordem = { servico: 'Coleta e Entrega', status: 'liberada', prazo: '2030-06-15T09:30',
      modo: 'entregas', meta: 1, entregues: 0, coletadas: 0, responsavelUid: 'fixture-uid', rev: 2 };
  });
  await login(page, '#usuario');
  await page.getByRole('link', { name: 'Tarefas' }).click();
  await page.getByRole('button', { name: 'Abrir ordem' }).click();
  const janela = page.getByRole('dialog');
  await janela.getByRole('button', { name: 'Iniciar tarefa' }).click();
  const chave = '0'.repeat(44);
  await janela.getByLabel('Chave fiscal').fill(chave);
  await janela.getByRole('button', { name: 'Vincular nota fiscal' }).click();
  await janela.getByText('Comprovar entrega da NF 1').click();
  await janela.getByLabel('Chave fiscal').fill(chave);
  await janela.getByLabel('Nome do recebedor').fill('Pessoa sintética');
  const captura = page.waitForEvent('filechooser');
  await janela.getByRole('button', { name: 'Foto do canhoto' }).click();
  await (await captura).setFiles(resolve(artifact, 'icons/favicon-64.png'));
  await janela.getByRole('button', { name: 'Foto pronta · trocar' }).waitFor();
  await janela.getByRole('button', { name: 'Registrar entrega' }).click();
  await janela.getByText('Progresso: 1/1 entregas').waitFor();
  assert.deepEqual(comandos.map(d => d.acao), ['iniciar', 'coletar', 'entregar']);
  assert.match(comandos[2].foto, /^data:image\/jpeg;base64,/);
  assert.equal(comandos[2].chave, chave);
});

test('Gestão sugere orçamento pela tabela da MD e registra revisão com confirmação administrativa', async t => {
  const { TABELA_MD_PADRAO } = await import('../../utils/tarifario-md.js');
  const { page, open, apis } = await scenario(t, 'admin');
  const comandos = [];
  let estimativa;
  apis.set('/api/orcamentos', async route => {
    const dados = route.request().postDataJSON();
    comandos.push(dados);
    if (dados.acao === 'ler-md') return route.fulfill({ json: { versao: 0, tabela: TABELA_MD_PADRAO } });
    if (dados.acao === 'historico') {
      return route.fulfill({ json: { vigente: null, registros: estimativa ? [estimativa] : [],
        proposta: { servico: 'Coleta e Entrega', detalhes: { 'Peso aproximado': 'Até 50 kg' } } } });
    }
    if (dados.acao === 'estimar-md') {
      estimativa = { id: dados.estimativa, modelo: 'md', versao: 0, estado: 'estimada',
        composicao: { total: 11200, linhas: [{ rotulo: 'Taxa mínima (até 10 kg)', valor: 8000 }, { rotulo: 'Excedente', valor: 3200 }] } };
      return route.fulfill({ json: estimativa });
    }
    return route.fulfill({ json: { total: 12000 } });
  });
  await open('/gestao.html#p-AbCdEf1234567890AbCd');
  await login(page);
  await page.getByRole('button', { name: 'Calcular orçamento' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Orçamento sugerido' });
  await dialogo.getByText(/112,00/).first().waitFor();
  assert.equal(await dialogo.getByLabel('Peso (kg)').inputValue(), '50');
  await dialogo.getByRole('button', { name: 'Registrar este orçamento' }).click();
  await dialogo.getByRole('heading', { name: /Estimativa registrada.*112,00/ }).waitFor();
  const estimar = comandos.find(d => d.acao === 'estimar-md');
  assert.equal(estimar.dados.modalidade, 'distribuicao');
  assert.equal(estimar.dados.peso, '50');
  assert.equal(comandos.some(d => d.acao === 'aprovar'), false);
  await dialogo.getByLabel('Ajustar valor (opcional, R$)').fill('120,00');
  await dialogo.getByLabel('Motivo do ajuste').fill('Ajuste da fixture');
  await dialogo.getByRole('button', { name: /^Aprovar R\$\s?120,00/ }).click();
  await dialogo.getByText(/Preço confirmado:.*120,00/).waitFor();
  const aprovar = comandos.find(d => d.acao === 'aprovar');
  assert.equal(aprovar.valorManual, '120,00');
  assert.equal(aprovar.motivo, 'Ajuste da fixture');
  assert.equal(aprovar.estimativa, estimativa.id);
});

test('Atalho preserva a rota da PWA e o formulário associa erro e campo obrigatório', async t => {
  const { page, open } = await scenario(t);
  await open('/app.html#c-coleta');
  await page.keyboard.press('Tab');
  const atalho = page.getByRole('button', { name: 'Ir para o conteúdo' });
  assert.ok(await atalho.evaluate(el => el === document.activeElement));
  assert.notEqual(await atalho.evaluate(el => getComputedStyle(el).outlineStyle), 'none');
  await page.keyboard.press('Enter');
  assert.ok(await page.locator('#tela').evaluate(el => el === document.activeElement));
  assert.equal(new URL(page.url()).hash, '#c-coleta');
  await page.locator('#btnAvancar').click();
  const origem = page.getByRole('textbox', { name: /Endereço de coleta/ });
  assert.equal(await origem.getAttribute('aria-invalid'), 'true');
  assert.equal(await origem.getAttribute('aria-describedby'), 'wizErro');
  assert.ok(await origem.evaluate(el => el.required && el === document.activeElement));
  await origem.fill('Origem sintética');
  await page.locator('#f_destino').fill('Destino sintético');
  await page.locator('[data-chip="transporte"][data-v^="Distribuição"]').click();
  await page.locator('#f_pesokg').fill('35');
  await page.locator('#btnAvancar').click();
  assert.ok(await page.locator('#passoTxt').evaluate(el => el === document.activeElement));
});

test('Cotação de coleta: carro dedicado pede veículo e medidas; distribuição não', async t => {
  const { page, open } = await scenario(t);
  await open('/app.html#c-coleta');
  await page.locator('#f_origem').fill('Origem sintética');
  assert.equal(await page.locator('#f_veiculo').count(), 0);
  await page.locator('[data-chip="transporte"][data-v^="Carro dedicado"]').click();
  await page.locator('#f_veiculo').waitFor();
  assert.equal(await page.locator('#f_origem').inputValue(), 'Origem sintética');
  assert.equal(await page.locator('#f_medidas').count(), 1);
  assert.equal(await page.locator('#f_horario').count(), 1);
  await page.locator('#btnAvancar').click();
  const erro = await page.locator('#wizErro').textContent();
  assert.match(erro, /Veículo/);
  assert.match(erro, /Medidas da mercadoria/);
  await page.locator('[data-chip="transporte"][data-v^="Distribuição"]').click();
  await page.locator('#f_veiculo').waitFor({ state: 'detached' });
  assert.equal(await page.locator('#f_medidas').count(), 0);
});

test('Admin alterna abas pelo teclado e devolve foco ao fechar ordens', async t => {
  const { page, open } = await scenario(t, 'admin');
  await open('/admin.html');
  await login(page);
  const cotacoes = page.getByRole('tab', { name: 'Cotações' });
  const config = page.getByRole('tab', { name: 'Informações do site' });
  await cotacoes.focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await config.getAttribute('aria-selected'), 'true');
  assert.ok(await config.evaluate(el => el === document.activeElement));
  await page.getByRole('tabpanel', { name: 'Informações do site' }).waitFor();
  await page.keyboard.press('Home');
  assert.equal(await cotacoes.getAttribute('aria-selected'), 'true');
  const ordens = page.getByRole('button', { name: 'Ordens de serviço' });
  await ordens.focus();
  await page.keyboard.press('Enter');
  const dialogo = page.getByRole('dialog');
  await dialogo.waitFor();
  assert.ok(await dialogo.getByRole('button', { name: 'Fechar' }).evaluate(el => el === document.activeElement));
  if (process.env.MD_UI_CAPTURES) {
    const pasta = resolve(process.env.MD_UI_CAPTURES, 'admin');
    await mkdir(pasta, { recursive: true });
    await page.screenshot({ path: resolve(pasta, 'ordens-teclado-390.png'), animations: 'disabled' });
  }
  await page.keyboard.press('Escape');
  await dialogo.waitFor({ state: 'hidden' });
  assert.ok(await ordens.evaluate(el => el === document.activeElement));
});

test('Equipe anuncia a perda de conexão e a retomada da sincronização', async t => {
  const { page, open, context } = await scenario(t, 'employee');
  await open('/equipe.html#tarefas');
  await login(page, '#usuario');
  await page.getByRole('heading', { name: 'Minhas tarefas' }).waitFor();
  await context.setOffline(true);
  await page.locator('#sinal').filter({ hasText: 'Sem conexão' }).waitFor();
  if (process.env.MD_UI_CAPTURES) {
    const pasta = resolve(process.env.MD_UI_CAPTURES, 'equipe');
    await mkdir(pasta, { recursive: true });
    await page.screenshot({ path: resolve(pasta, 'offline-390.png'), animations: 'disabled' });
  }
  await context.setOffline(false);
  await page.locator('#sinal').filter({ hasText: /Rede disponível|Conectado/ }).waitFor();
});

if (process.env.MD_UI_CAPTURES) {
  const perfis = [
    ['site', '/', 'public'], ['cliente', '/app.html#c-coleta', 'public'],
    ['admin', '/admin.html', 'admin'], ['gestao', '/gestao.html', 'admin'],
    ['equipe', '/equipe.html#tarefas', 'employee'], ['rastreio', '/acompanhar.html#MD-90ABCD/' + 'f'.repeat(64), 'public'],
    ['privacidade', '/privacidade.html', 'public']
  ];
  for (const [nome, caminho, perfil] of perfis) {
    test(`Capturas responsivas · ${nome}`, { timeout: 90000 }, async t => {
      const pasta = resolve(process.env.MD_UI_CAPTURES, nome);
      await mkdir(pasta, { recursive: true });
      const { page, open, apis } = await scenario(t, perfil);
      if (nome === 'rastreio') apis.set('/api/acompanhar', route => route.fulfill({ json: {
        protocolo: 'MD-90ABCD', servico: 'Coleta e Entrega', status: 'em_execucao', progresso: { entregues: 1, total: 3 },
        etapas: ['nova', 'triagem', 'liberada', 'em_execucao'].map(status => ({ status, data: null }))
      } }));
      const medidas = [];
      for (const width of [360, 390, 768, 1024, 1440, 1920]) {
        await page.setViewportSize({ width, height: width < 768 ? 844 : 1000 });
        await open(caminho);
        if (nome === 'equipe') await page.evaluate(() => {
          mdFixture.ordem = {
            servico: 'Coleta e Entrega', status: 'liberada', modo: 'entregas',
            meta: 2, entregues: 0, rev: 2, responsavelUid: 'fixture-uid',
            responsavelNome: 'Pessoa Sintética', prazo: '2026-12-07T16:00'
          };
        });
        if (perfil !== 'public') {
          const campoLogin = page.locator(nome === 'equipe' ? '#usuario' : '#email');
          const painel = page.locator(nome === 'admin' ? '#busca' : '#vApp');
          await campoLogin.locator('visible=true').or(painel.locator('visible=true')).first().waitFor();
          if (await campoLogin.isVisible()) await login(page, nome === 'equipe' ? '#usuario' : '#email');
          if (nome === 'equipe') {
            await page.getByRole('link', { name: 'Tarefas' }).click();
            await page.getByRole('heading', { name: 'Minhas tarefas' }).waitFor();
            await page.getByRole('button', { name: 'Abrir ordem' }).waitFor();
          } else if (nome === 'admin') await page.getByText('Cliente sintético', { exact: true }).waitFor();
          else await page.locator('[data-tab="inicio"][aria-current="page"]').waitFor();
        }
        if (nome === 'rastreio') await page.getByText('1 de 3 entregas concluídas').waitFor();
        await page.evaluate(() => document.fonts.ready);
        const dados = await page.evaluate(() => ({
          viewport: document.documentElement.clientWidth,
          largura: document.documentElement.scrollWidth,
          recursos: performance.getEntriesByType('resource').filter(e => e.transferSize > 0).length,
          bytes: performance.getEntriesByType('resource').reduce((soma, e) => soma + e.transferSize, 0),
          design: [...document.styleSheets].some(folha => folha.href?.endsWith('/styles/design.css')),
          busca: document.querySelector('#busca')?.getBoundingClientRect().width
        }));
        if (process.env.MD_UI_ASSERT) {
          assert.ok(dados.largura <= dados.viewport && dados.design, JSON.stringify({ nome, width, ...dados }));
          if (nome === 'admin') assert.ok(dados.busca >= 200, 'Campo de busca precisa permanecer legível');
          if (width === 390) {
            await page.addScriptTag({ url: '/__axe.js' });
            const auditoria = await page.evaluate(async () => {
              const { violations, incomplete } = await window.axe.run({
                runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
              });
              const resumir = regras => regras.map(({ id, impact, nodes }) => ({ id, impact, alvos: nodes.map(n => n.target) }));
              return { violations: resumir(violations), incomplete: resumir(incomplete) };
            });
            await writeFile(resolve(pasta, 'acessibilidade.json'), JSON.stringify(auditoria, null, 2) + '\n');
            assert.deepEqual(auditoria.violations, [], nome);
          }
        }
        await page.screenshot({ path: resolve(pasta, width + '.png'), animations: 'disabled', fullPage: true });
        medidas.push({ width, ...dados });
      }
      await writeFile(resolve(pasta, 'medidas.json'), JSON.stringify(medidas, null, 2) + '\n');
    });
  }
}
