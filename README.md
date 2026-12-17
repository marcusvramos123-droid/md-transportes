# MD Transportes V2.0 · Fase 06 DEV

Cópia autônoma para desenvolvimento com dados sintéticos. Inclui o site, o Cliente, a Gestão, o Admin, a Equipe, o acompanhamento privado e o build estático. O projeto Firebase é `demo-md-transportes`. O backend recusa configurações de produção.

## Instalar e rodar

Use Node.js 24.12+ na linha 24, Java 21 e Python 3.11+. A preparação pode baixar dependências do registro npm, o Chromium de teste, o emulador Firestore e os módulos públicos do SDK Firebase. O SDK e o emulador são verificados por SHA-256. A aplicação em execução usa apenas loopback.

```sh
npm ci --ignore-scripts
npm run emulators:setup
npm run browser:setup
npm run dev:serve
```

Abra `http://127.0.0.1:4173/`. Use `/app.html` para cotações, `/gestao.html` ou `/admin.html` para Gestão e `/equipe.html` para tarefas. A sessão de Gestão usa `gestor@example.test`. A Equipe usa `motorista` (executa) ou `escritorio` (confere as ordens antes da aprovação). Todos usam a senha sintética `senha-demo-local-4173`. O servidor cria as contas nos emuladores ao iniciar. Use Ctrl+C para encerrar. Cada nova sessão do launcher começa com dados descartáveis.

O servidor fornece o SDK verificado, APIs locais e simuladores de contato. Analytics, atestação externa, geocodificação, envio de mensagens, Web Push real, QR externo e links de lojas ficam desativados na cópia. O rastreio usa atestado sintético somente no servidor local. As páginas têm CSP local, e o service worker DEV usa cache próprio. Escolha arquivos e use câmera e localização somente com dados de teste. Para evitar conflito de portas, encerre o servidor antes de executar suites que iniciam emuladores.

## Validar

```sh
npm run lint
npm run check
npm run build
npm test
npm run test:browser
npm run test:browser:sdk
npm run test:browser:dev
```

O harness do Playwright bloqueia saídas externas. Os cenários usam mocks ou Firebase emulado, com fixtures sintéticas. O arquivo estático sozinho exibe a interface, mas requer `npm run dev:serve` para autenticação, cotações, ordens e APIs. Veja [TESTING.md](TESTING.md), [ROADMAP.md](ROADMAP.md) e [ANALYSIS.md](ANALYSIS.md) para a cobertura e o histórico.

Este pacote não inclui histórico Git, backups, logs, cache de instalação ou evidências privadas. Preserve o isolamento ao desenvolver. A configuração deste pacote não é de deploy.
