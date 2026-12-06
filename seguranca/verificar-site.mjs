// Vigia de segurança da MD Transportes — roda no GitHub Actions (toda semana e a cada mudança).
// Ataca o site e o banco "por fora", como um invasor faria, e falha se algo estiver aberto.
const SITE = 'https://bright-klepon-70c3d3.netlify.app';
const PROJ = 'md-transportes-d36e1';
const KEY = 'AIzaSyDs5ZkuIBsn78Ttjg5-7Pk4jNyPmWjtORo';   // chave pública do app (não é segredo)
const DB = `https://firestore.googleapis.com/v1/projects/${PROJ}/databases/(default)/documents`;
const falhas = [], ok = [];
const confere = (nome, passou, detalhe = '') => (passou ? ok : falhas).push(`${nome}${detalhe ? ' — ' + detalhe : ''}`);

// 1) Banco: sem login e sem App Check, tudo tem que ser recusado
for (const col of ['cotacoes', 'ponto', 'entregas', 'equipe']) {
  const r = await fetch(`${DB}/${col}?pageSize=1&key=${KEY}`);
  confere(`ler "${col}" sem permissão é recusado`, r.status === 401 || r.status === 403, `HTTP ${r.status}`);
}
const w = await fetch(`${DB}/config/site?key=${KEY}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fields: { telefone: { stringValue: '000' } } }) });
confere('alterar configuração do site sem permissão é recusado', w.status === 401 || w.status === 403, `HTTP ${w.status}`);
const c = await fetch(`${DB}/cotacoes?key=${KEY}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fields: { nome: { stringValue: 'robo' }, status: { stringValue: 'concluida' } } }) });
confere('robô criando pedido falso é recusado', c.status === 401 || c.status === 403, `HTTP ${c.status}`);

// 2) Site: cabeçalhos de proteção
const pag = { '/': ['x-content-type-options', 'x-frame-options', 'strict-transport-security'], '/gestao.html': ['x-frame-options', 'content-security-policy'], '/equipe.html': ['x-frame-options', 'content-security-policy'], '/admin.html': ['x-frame-options'] };
for (const [p, hs] of Object.entries(pag)) {
  const r = await fetch(SITE + p);
  for (const h of hs) confere(`${p} tem ${h}`, !!r.headers.get(h));
}

// 3) Nada de scripts de servidores desconhecidos nas páginas internas
const permitidos = ['www.gstatic.com', 'www.google.com', 'www.googletagmanager.com', 'cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
for (const p of ['/', '/app.html', '/gestao.html', '/equipe.html', '/admin.html']) {
  const html = await (await fetch(SITE + p)).text();
  const externos = [...html.matchAll(/(?:src|href)=["']https:\/\/([^\/"']+)/g)].map(m => m[1]).filter(h => !permitidos.includes(h) && !h.endsWith('wa.me') && !h.includes('google.com') && !h.includes('whatsapp'));
  const scripts = [...html.matchAll(/<script[^>]+src=["']https:\/\/([^\/"']+)/g)].map(m => m[1]).filter(h => !permitidos.includes(h));
  confere(`${p} sem scripts de terceiros desconhecidos`, scripts.length === 0, scripts.join(', '));
}

// 4) Arquivos que não podem estar públicos
for (const p of ['/.env', '/.git/config', '/firebase-debug.log']) {
  const r = await fetch(SITE + p);
  const txt = r.ok ? await r.text() : '';
  confere(`${p} não está exposto`, !r.ok || txt.includes('<!DOCTYPE html'), `HTTP ${r.status}`);
}

console.log('\n✅ Aprovado (' + ok.length + '):\n  ' + ok.join('\n  '));
if (falhas.length) { console.log('\n❌ PROBLEMAS (' + falhas.length + '):\n  ' + falhas.join('\n  ')); process.exit(1); }
console.log('\nTudo certo: nenhuma brecha encontrada.');
