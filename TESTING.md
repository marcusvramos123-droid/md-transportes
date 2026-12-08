# Desenvolvimento e testes da MD Transportes

## Preparação

Use Node 24.12 ou superior na linha 24, Java 21 e Python 3.11 ou superior. A execução registrada usou Node 24.22.2, npm 11.19.1, Java 21.0.7 e Python 3.13.3.

```sh
npm ci --ignore-scripts
npm run emulators:setup
npm run browser:setup
npm run lint
npm run check
npm run build
npm test
npm run test:browser
npm run test:browser:sdk
```

A instalação consulta o registro público npm. O setup de navegador baixa o Chromium de teste e valida os módulos públicos do Firebase 10.12.2 por SHA-256. A preparação baixa o JAR oficial Firestore 1.22.0 se necessário e valida o SHA-256 fornecido pela versão do Firebase CLI no lockfile. O cache fica em `.local-cache/emulators/` e está ignorado pelo Git. Se a verificação detectar corrupção, mova o JAR para fora do cache e execute a preparação novamente.

## Isolamento

Use `npm run dev` para iniciar apenas Auth e Firestore. Use Ctrl+C para encerrar. `npm test` inicia os mesmos serviços, executa as suítes de regras, Auth e Functions e encerra os emuladores. Ambos aceitam exclusivamente o projeto `demo-md-transportes` e a configuração [firebase.local.json](firebase.local.json). O runner valida a configuração antes de iniciar, usa um perfil temporário sem credenciais herdadas, define proxy de bloqueio para chamadas HTTP(S) externas que respeitem o ambiente e exige JAR já verificado. O projeto demo e os endereços explícitos continuam sendo as barreiras dos SDKs.

| Serviço | Endpoint |
| --- | --- |
| Authentication | `http://127.0.0.1:9099` |
| Firestore | `127.0.0.1:8080` |

Os dados duram apenas enquanto o processo está em execução. Os testes limpam o Firestore do projeto demo entre casos e inserem fixtures com privilégio do emulador antes de validar as regras. Use apenas ferramentas conectadas explicitamente a esses endpoints. Rodar a suíte diretamente sem as variáveis corretas, com projeto diferente ou com host diferente falha antes de inicializar clientes. Os cenários da aplicação servem somente o artefato estático em loopback e substituem os imports Firebase por módulos de fixture. O smoke test separado usa os módulos CDN reais, servidos por interceptação local, com configuração demo.

Os testes de regras usam tokens de fixture. As Functions verificam tokens emitidos pelo Auth Emulator e usam transações reais no Firestore Emulator. O atestador App Check, o transporte Web Push e falhas selecionadas de Auth ou Firestore são simulados. Nada envia notificações reais. Os casos cobrem concorrência, prova imutável do pedido, retomada de cadastro, revogação de claim e exclusão de fotografias da exportação. Os testes integrados da Fase 04 criam cotações com o SDK web conectado ao emulador e exercitam os handlers Netlify com Auth e Firestore reais do ambiente demo.

## Matriz exercitada

| Papel | Permitido no escopo exercitado | Negado no escopo exercitado |
| --- | --- | --- |
| Visitante | Ler configuração pública, criar cotação válida | Ler cotações e registros privados, gravar configuração, equipe, ponto ou entrega |
| Cliente | Criar cotação válida e ler configuração | Ler ou alterar cotações existentes, acessar dados de equipe ou gravar ponto e entrega |
| Funcionário ativo | Ler perfil e registros próprios, consultar ponto e entrega por UID, criar ponto e concluir entrega própria válida | Ler registros de colegas, consultar coleções sem filtro, editar ou apagar ponto, reabrir entrega concluída, gravar campos inválidos |
| Funcionário bloqueado | Ler o próprio perfil e usar os fluxos públicos | Ler ponto ou entrega, criar ou concluir registros, desbloquear o próprio perfil |
| Administrador | Consultar coleções privadas, atualizar pedido dentro do contrato, alterar configuração e perfil, excluir cotações e pontos | Gravar campos de cotação proibidos, valor negativo e documentos fora das coleções autorizadas |
| Usuário não autorizado | Usar os fluxos públicos | Acessar dados privados, mudar configuração ou gravar registros de equipe |

As negações esperadas verificam `permission-denied`. O SDK pode registrá-las no console durante a suíte. As regras negam operações de administrador sem claim verdadeira ou e-mail verificado. Também negam leituras e escritas operacionais de funcionários bloqueados. Cliente autenticado sem vínculo e usuário alheio têm a mesma autorização pelas regras atuais. O app público usa o fluxo de visitante.

## Navegador e comparação de baseline

- `npm run test:browser` executa Playwright Chromium com viewport móvel, uma amostra desktop, dados sintéticos, chamadas Firebase e as APIs simuladas, com contexto offline para o app. O servidor só escuta em loopback. Proxy de descarte, resolução restrita, interceptação com lista explícita e CSP de conexão local bloqueiam tráfego externo.
- `npm run test:browser:sdk` inicia os emuladores pelo mesmo launcher, carrega os arquivos CDN verificados do cache local e testa o SDK real com Auth e Firestore demo. O teste valida a presença do export de App Check. A interação com o provedor reCAPTCHA fica fora do cenário.
- Compare com a Fase 02 usando o artefato do bundle anterior. Faça o build nessa árvore com `node development/build.mjs`. Na árvore atual, rode os comandos a seguir ajustando o caminho da cópia restaurada. O segundo comando inclui a atualização do service worker da baseline, a remoção do cache anterior e o shell atualizado em offline.

```sh
MD_BROWSER_ROOT=/tmp/md-transportes-fase02-restaurado/_site \
  MD_BROWSER_METRICS="$PWD/.local-cache/phase03-baseline.json" npm run test:browser
MD_BROWSER_PREVIOUS=/tmp/md-transportes-fase02-restaurado/_site \
  MD_BROWSER_REFERENCE="$PWD/.local-cache/phase03-baseline.json" \
  MD_BROWSER_METRICS="$PWD/.local-cache/phase03-final.json" npm run test:browser
```

O relatório registra contagem e tamanho bruto dos arquivos e hashes das capturas. Para comparação exata, use a mesma versão do Chromium, as mesmas fontes do sistema e o mesmo ambiente de renderização. A CI executa o fluxo atual. A comparação com o bundle da Fase 02 é uma verificação local adicional.

## Build, segredos e dependências

- `npm run check` valida estrutura, referências locais no artefato, arquivos de configuração, lockfile e sintaxe, sem iniciar o site ou os serviços. `npm run build` recria apenas `_site/` a partir da lista pública de entradas, módulos, estilos, manifestos e assets. O build da Fase 06 gera 74 arquivos, incluindo `styles/tailwind.css` e `styles/design.css`. O ESLint cobre JavaScript próprio do frontend. `versao.json` usa JSON válido. Evite guardar arquivos de trabalho em `_site/`.
- Com Gitleaks 8.30.0 disponível, execute `gitleaks git --log-opts=--all --config seguranca/gitleaks.toml --redact=100 --no-banner` para verificar o histórico local. Use `gitleaks git --staged --config seguranca/gitleaks.toml --redact=100 --no-banner` antes de cada commit. A configuração preserva a exceção para os identificadores públicos do cliente web.
- Use `npm audit` para o inventário completo e `npm audit --omit=dev` para o escopo de runtime do lockfile. Essas consultas vão ao registro npm. Os scripts de validação, build e testes não usam produção.

## Logística integrada

- `npm test` executa `development/integration.test.mjs` junto das suítes herdadas. Os cenários incluem cotação, aprovação, atribuição, entrega múltipla, reatribuição durante entrega, cancelamento, execução sem entrega física, reversão de um agendamento legado, abortos, concorrência e rastreio privado. Todos os dados e comprovantes são sintéticos.
- `npm run test:browser` exercita criação e atribuição pelo Admin, Tarefas e envio de canhoto na Equipe e o link privado em outro contexto de navegador. A API e o SDK do cenário de interface são simulados. O upload usa imagem de fixture e o geolocalizador é isolado. O teste de SDK e a suíte emulada são independentes dos mocks de interface.
- Para conferir a atualização da PWA a partir da Fase 03, faça o build do snapshot restaurado com as dependências do seu lockfile e rode `MD_BROWSER_PREVIOUS=/tmp/md-transportes-fase03-restaurado/_site npm run test:browser`. O teste verifica a instalação anterior, o cache novo e a abertura offline.
- O emulador não valida a disponibilidade de índices compostos de produção. Confira `firestore.indexes.json` e a preparação externa em [MIGRATION.md](MIGRATION.md). [Limitações do emulador Firestore](https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production)

## Rollback

Para recuperação isolada e comparação da fase anterior:

```sh
cd ~/Backups/MD-Transportes/fase04-20261207T134558-0300
sha256sum -c antes-fase04.bundle.sha256
git clone --branch fase-03-architecture antes-fase04.bundle /tmp/md-transportes-fase03-restaurado
git -C /tmp/md-transportes-fase03-restaurado remote remove origin
```

O clone independente foi testado e recuperou o commit `3f18e7e` com a árvore limpa. Para reverter a implementação no repositório atual preservando o histórico, revise `git diff fase-03-architecture..fase-04-integration` e execute `git revert fase-04-integration` com a árvore limpa. Para reverter a conversão de um agendamento individual antes de iniciá-lo, use **Desfazer vínculo legado** no painel. A reversão de código em um ambiente com ordens reais exige a reconciliação descrita em [MIGRATION.md](MIGRATION.md).

## Fase 05 — automação

Use o mesmo projeto `demo-md-transportes`, com Auth e Firestore em loopback e os assets de SDK do harness local.

```sh
npm ci
npm run emulators:setup
npm run browser:setup
npm run lint
npm run check
npm run build
npm test
npm run test:browser
npm run test:browser:sdk
npm audit --json
npm audit --omit=dev --json
gitleaks git --staged --config seguranca/gitleaks.toml --redact=100 --no-banner
gitleaks dir _site --config seguranca/gitleaks.toml --redact=100 --no-banner
```

- `integration.test.mjs` cobre arredondamento em meio centavo, tarifa mínima, concorrência no versionamento, aprovação com justificativa, entrega concorrente na mesma atribuição, revisão de atribuição divergente, recuperação de escrita parcial no adaptador de objetos, PDF privado, exclusão de evidência preparada expirada, ordenação e avisos. Push e interface de armazenamento externos usam mocks.
- `browser/sdk-compatibility.mjs` usa o SDK Firebase distribuído pelo CDN a partir de cache, captura JPEG sintético em canvas, corta a rede no Chromium, testa a persistência ao fechar a aba e retoma a autenticação local. Checa o mesmo UUID até a conclusão no Firestore e a assinatura do PDF. O interceptador e a CSP limitam o acesso a loopback e ao SDK servido do cache.
- Para métricas do artefato, compile a partir de uma restauração separada de `fase-04-integration` e passe a raiz compilada por `MD_BROWSER_PREVIOUS`. Defina `MD_BROWSER_METRICS=.local-cache/phase05-comparison.json` e rode `npm run test:browser`. Use o mesmo navegador, viewport e harness para a comparação.

## Fase 06 — Design System

Use o build estático e o mesmo Chromium isolado das fases anteriores. A suíte funcional inclui o atalho de conteúdo da PWA, o foco nos erros da cotação, as abas e os diálogos do Admin por teclado e a comunicação de perda e retorno de rede na Equipe.

```sh
npm run lint
npm run check
npm run build
npm test
npm run test:browser:sdk
git diff --check

checkpoint="$PWD/.local-cache/fase06-preflight.FIAmV1"
evidencias="$PWD/.local-cache/fase06-verificacao"
mkdir -p "$evidencias"
MD_BROWSER_PREVIOUS="$checkpoint/baseline-site" \
  MD_UI_CAPTURES="$evidencias/atual" MD_UI_ASSERT=1 \
  MD_BROWSER_METRICS="$evidencias/artefato.json" npm run test:browser
```

O modo de capturas abre Site, Cliente, Admin, Gestão, Equipe, acompanhamento privado com fixture e Privacidade em 360, 390, 768, 1024, 1440 e 1920 px. Salva imagens PNG de página inteira e `medidas.json` por ambiente. Com `MD_UI_ASSERT=1`, verifica o carregamento da folha compartilhada, a largura do documento e a largura da busca do Admin. Em 390 px, gera o relatório axe-core e exige zero violações automáticas nas regras selecionadas. Casos inconclusivos de contraste requerem inspeção manual. O ensaio de atualização parte do build anterior, preserva um comprovante de fixture no IndexedDB, abre a PWA offline com o CSS compartilhado e valida o reenvio único após reconectar. Também verifica que uma resposta sintética de API fica fora do Cache Storage.

Para reproduzir as capturas da baseline com o seletor corrigido do harness, use o artefato preservado. A execução inclui apenas os sete cenários de captura.

```sh
MD_BROWSER_ROOT="$checkpoint/baseline-site" MD_UI_CAPTURES="$evidencias/baseline" \
  PLAYWRIGHT_BROWSERS_PATH=.local-cache/browsers node --test \
  --test-name-pattern='Capturas responsivas' --test-timeout=18000 development/browser/characterization.mjs
```

### Recuperação local da Fase 06

Valide os checksums e restaure em diretório separado. O checkpoint inclui os arquivos rastreados e o arquivo não rastreado do Design System. Dependências, caches e artefatos gerados ficam fora do tar.

```sh
checkpoint="$PWD/.local-cache/fase06-preflight.FIAmV1"
(cd "$checkpoint" && sha256sum -c SHA256SUMS)
restauro=$(mktemp -d /tmp/md-fase06-restauro.XXXXXX)
git clone --branch main "$checkpoint/history.bundle" "$restauro"
git -C "$restauro" remote remove origin
tar -xf "$checkpoint/workspace.tar" -C "$restauro"
git -C "$restauro" status --porcelain=v1 | cmp "$checkpoint/status.txt"
git -C "$restauro" diff --binary HEAD | cmp "$checkpoint/working.patch"
```

Use o restauro para revisar e recuperar apenas as mudanças autorizadas. Preserve o IndexedDB, a fila e as chaves locais dos navegadores. A reversão de uma publicação futura exige uma nova versão do cache e validação isolada da atualização sobre a instalação anterior.
