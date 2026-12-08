# MD Transportes V2.0 · Fase 00

**Status WARN · 7 de dezembro de 2026**

A baseline estática passou e o backup foi validado. Autorização em execução, comportamento em dispositivos e configurações publicadas ficaram sem validação. Os achados abaixo descrevem a cópia local.

## Backup

- Arquivo `~/Backups/MD-Transportes/md-transportes-20261207T124531-0300.tar.gz` e manifesto de checksum com sufixo `.sha256`.
- SHA-256 `fdbec7e227b68ede7584140c9ce6ce27e4b1365c91ea0ac1bdb9bd900e9cf8c8`.
- Snapshot anterior à documentação, com todos os arquivos e diretórios visíveis no workspace, inclusive ocultos, preservando modo, ACLs e atributos estendidos quando disponíveis. `tar --compare` passou antes da cópia e `sha256sum -c` passou no destino definitivo. Arquivo e checksum com modo `0600`.
- O diretório `.git` estava vazio na visão do workspace. O snapshot cobre essa visão e o histórico Git ficou indisponível.

## Arquitetura e integração

| Entrada | Contrato e dependências |
| --- | --- |
| [Site](index.html) e [MD Transportes](app.html) | Criam `cotacoes` com ID Firestore e protocolo visível. O WhatsApp é o canal alternativo e carrega o protocolo quando disponível. O app mantém histórico, contato e rascunhos locais. Site e app leem `config/site` na inicialização. |
| [MD Gestão](gestao.html) e [Admin](admin.html) | Firebase Auth e lista de administrador. Os dois acompanham e editam cotações, e gravam `config/site`. Gestão também administra equipe, consulta jornada e entregas e cadastra Web Push. Configuração gravada por um painel pode substituir o documento editado pelo outro. |
| [MD Equipe](equipe.html) | Instância Firebase nomeada e sessão própria. Usa `equipe/{uid}`, cria `ponto` e controla `entregas` por chave de nota. Registra evidências com câmera, hora do servidor e GPS quando disponível. Gestão consulta esses registros. |
| [Functions](netlify/functions) | Três rotas para chave pública, inscrições e envio de push. ID token administrativo protege inscrições. App Check protege a rota de envio. Netlify Blobs guarda inscrições, VAPID e contador. O push abre o detalhe por hash na Gestão. |
| [PWA](sw.js) e [Netlify](netlify.toml) | Três manifestos, service worker comum com precache e estratégia de rede para navegação. Build copia arquivos permitidos para `_site`. Firebase fornece autenticação e persistência. |

O campo textual de equipe em uma cotação e a entrega do motorista têm modelos independentes. O histórico do cliente registra o envio local e o canal WhatsApp. O código revisado não sincroniza o status da Gestão para esse histórico.

HTML, estilos e lógica ficam concentrados nas páginas. Gestão tem 823 linhas e reúne autenticação, consultas, renderização, notificações, exportação e cadastro. Há versões repetidas de bootstrap Firebase, escape de HTML, catálogo, valores padrão, edição de configuração e operações sobre cotações. Alterações paralelas no Admin e na Gestão podem causar deriva de esquema e comportamento.

O lockfile fixa três dependências diretas (`@netlify/blobs` 8.2.0, `jose` 5.10.0 e `web-push` 3.6.7) e 16 entradas transitivas. O navegador importa Firebase SDK 10.12.2 de CDN e usa Tailwind 3.4.17, Lucide 0.460.0 e html5-qrcode 2.3.8 locais. Há dependências externas para App Check, analytics, fontes e geocodificação. Apenas os três bundles locais de frontend somam cerca de 1,14 MB em disco. O manifesto npm carece de scripts de verificação e versão de runtime declarada. O CI usa Node 20 para seu script, enquanto a baseline usou Node 24.

## Diagnóstico por prioridade

### P1 · Segurança e confiabilidade

| Achado e evidência | Consequência e tratamento |
| --- | --- |
| [CI](.github/workflows/seguranca.yml) chama script remoto histórico após push, em agenda e sob disparo manual. | Se a política remota falhar, o próprio teste pode alterar configuração ou criar dados. Substituir por testes de regras em ambiente descartável com fixtures e retirar escritas contra produção do fluxo. |
| [Envio de push](netlify/functions/alerta-novo-pedido.mjs#L8) valida App Check e formato do ID, sem vínculo com a existência da cotação, com seu conteúdo persistido ou com um evento único. O contador em Blobs é leitura seguida de escrita. [Criação de VAPID](netlify/functions/_comum.mjs#L30) usa inicialização concorrente sem operação condicional. | Há risco de alertas inconsistentes, repetidos ou perdidos e de limite incorreto sob concorrência. Projetar uma origem de evento confiável, idempotência, limitação atômica e inicialização de VAPID estável. Testar com mocks. |
| [Autorização do dono](firestore.rules#L13) e [validação de JWT](netlify/functions/_comum.mjs#L13) dependem de e-mail repetido em regras, cliente e servidor. Os guards locais não exigem e-mail verificado. | O ciclo de concessão, revogação e recuperação é difícil de controlar. Unificar a política por identidade estável ou claims governadas, com migração compatível. A configuração efetiva de Auth, MFA, revogação, domínios, restrições de API e enforcement de App Check exige evidência de ambiente autorizado. Ativar App Check no SDK é distinto de exigir sua validação no serviço. |
| [Bloqueio de funcionário](firestore.rules#L58) restringe novas escritas, enquanto leituras de registros próprios seguem vinculadas ao UID. [MD Equipe](equipe.html#L247) lê o perfil uma vez por mudança de sessão. | Bloqueio pode deixar sessões antigas exibindo uma interface ativa e permitir a leitura de registros próprios. Definir se o acesso histórico após bloqueio é intencional e alinhar regras, UI e política operacional. |
| [Cadastro em duas etapas](gestao.html#L723) cria Auth antes do perfil. Se a gravação falhar, o login fica sem perfil e a limpeza da sessão secundária é pulada. | A repetição pode falhar por usuário existente. Projetar cadastro recuperável, com reconciliação e limpeza em falha parcial. |
| [Ponto e entregas](firestore.rules#L89) validam identidade, tipos e timestamp, porém a alternância do ponto depende da UI e o ID do ponto é novo a cada gravação. Na entrega a UI valida a chave fiscal com mais rigor que as regras. | Retries e concorrência podem gerar registros inconsistentes. Validar invariantes de negócio e preservar compatibilidade com dados existentes. GPS opcional e conteúdo de foto informado pelo dispositivo exigem expectativas claras de evidência. |

### P2 · Bugs e volume

- [Desligar alertas](gestao.html#L777) só muda a flag local. A UI não chama o DELETE da Function nem remove a inscrição do navegador. Um dispositivo inscrito ainda pode receber lembretes após desligar o recurso ou sair. A função expira inscrições por resposta 404/410 e ignora outras falhas de push.
- [Cotação no app](app.html#L520) corre contra oito segundos. O timeout encerra a espera enquanto a escrita continua, podendo gravar depois do fallback e deixar o histórico divergente. O aviso ao dono é assíncrono, e [avisarDono](firebase-config.js#L31) não verifica o status HTTP. No site a interface de WhatsApp pode avançar apesar de falha no Firestore.
- [Virada operacional](equipe.html#L260). As consultas diárias capturam a data ao instalar listeners. Uma sessão aberta à meia-noite de Manaus pode continuar mostrando o dia anterior enquanto as novas gravações usam a data atual. A criação de ponto no limite do dia também depende da conciliação entre relógio do aparelho e servidor.
- [Histórico limitado](gestao.html#L199). Gestão carrega 400 cotações, 400 pontos do dia e 80 entregas recentes. Admin carrega 500 cotações. Sem paginação, totais, filtros, exportações e links de pedidos antigos podem operar sobre uma janela incompleta. Listeners da equipe em Gestão precisam ter ciclo de vida testado em logout e mudança de rota.
- [Fotos e exportações](gestao.html#L279). JPEG em base64 cresce no tráfego e é recebido com o documento em consultas. Relatório mensal e backup leem coleções ou intervalos inteiros. O filtro “sem fotos” ignora `foto`, mas mantém `fotoNota`. As coleções são lidas em série e a exportação não forma snapshot atômico. Definir mascaramento, paginação e retenção. A divulgação de [privacidade](privacidade.html#L83) menciona eliminação de registros, mas a rotina de retenção não aparece no workspace. Coordenadas são compartilhadas com serviço externo de geocodificação.
- [Regras de entrada](firestore.rules#L23) permitem cotação de visitante se o contrato for atendido. Configuração inteira tem leitura pública e escrita ampla para admin. O mapa de detalhes limita quantidade de chaves, e não valida cada valor. Avaliar orçamento, antiabuso, validação do documento de configuração e do esquema de detalhes. Preservar a cotação de visitante no desenho.
- [Headers](netlify.toml#L25) incluem HSTS, anti-frame, nosniff, restrições de câmera e geolocalização. A CSP não restringe scripts e conexões. A implementação usa scripts inline e dependências externas. Planejar endurecimento gradual, com inventário de origens e testes de integração.
- [Atualização](atualizar.js#L4) tem proteção parcial contra recarga durante digitação. `controllerchange` recarrega diretamente. [Service worker](sw.js#L11) remove todos os caches antigos da origem e faz cache de recursos externos bem-sucedidos, com precache limitado. Testar instalação, atualização, câmera e fallback de offline real antes de alterar a política.

### P3 · Manutenção e automação

- Extrair contratos compartilhados de serviços, estados, configuração e cotação antes de consolidar UI. Preservar os dois painéis até validar paridade.
- Automatizar sintaxe, validação do build e assets, fixtures de autorização, regressões de cotação e verificações de dependências em CI. A análise de advisories e a varredura completa de segredos ficam pendentes.
- Tornar erros de consulta, exportação, provisionamento e alertas observáveis com métricas e logs sem dados pessoais. Separar autenticação, autorização, falhas de rede e rejeição de esquema nos registros operacionais.

## Verificações locais

| Verificação | Resultado |
| --- | --- |
| Integridade e comparação do snapshot | PASS. Comparação do tar com a origem e SHA-256 no destino. |
| Sintaxe JavaScript | PASS. Node 24.22.2 aceitou 25 arquivos ou blocos, incluindo 13 inline, os bundles locais, Functions e script de segurança em modo apenas sintático. |
| Estrutura | PASS. Seis HTMLs analisados, 138 referências em HTMLs, manifestos e precache inspecionadas, sem referências locais ausentes ou IDs estáticos duplicados. Três manifestos, JSON npm, dados estruturados, TOML e XML parseados. Dependências diretas coerentes com o lock. |
| Empacotamento estático | PASS. Cópia equivalente do build em diretório temporário, com 38 arquivos. Regras, Functions e verificações ficaram fora da publicação estática. |
| Estado Git | WARN. `git status` falhou porque a visão de `.git` está vazia. |
| Execução de regras e Functions | Pendente. Sem Firebase CLI, dependências de Functions instaladas ou configuração local de emulador. A sintaxe JS foi validada e os guardas foram revisados estaticamente. |
| Testes de navegador e serviços | Pendentes. Login, câmera, GPS, Push e a política publicada exigem fixtures, mocks ou ambiente isolado. Gitleaks indisponível localmente, e não houve consulta de advisories nem execução do script remoto. |

O risco mais imediato é a combinação de verificações de escrita apontadas para produção e falhas de integridade operacional em alertas, permissões e cadastro. Os achados estáticos orientam prioridade. Nenhum incidente ou configuração efetiva de produção foi verificado.

## Fase 01 · Desenvolvimento e isolamento

**Status WARN · 7 de dezembro de 2026**

- O SHA-256 do backup integral da Fase 00 foi revalidado. O checkpoint anterior às edições está em `~/Backups/MD-Transportes/fase01-20261207T1249-0300/`. SHA-256 do tar `796fbd7acbe85948ccdf3718ead89e3ea8d3c5f7b254529cd13d839d00ed09b1`.
- O workspace chegou sem revisão de origem verificável. O nome do diretório, a documentação e as configurações identificam o projeto, sem comprovar commit ou repositório original. A tag local `fase-00-baseline` aponta para `0373783`, criada a partir de 54 arquivos no checkpoint. Git local sem remotos.
- O workflow agora usa Auth e Firestore emulados, verificação estática e varredura redigida. O script antigo com escritas remotas foi removido da árvore atual. Nenhum workflow remoto foi disparado para validar esta fase.
- **PASS:** 14 testes, zero falhas e zero ignorados no projeto `demo-md-transportes`. O teste Auth usou login real no emulador. As regras foram executadas a partir da cópia original, byte a byte. A execução direta sem o ambiente emulado e com projeto incompatível falhou antes de inicializar clientes.
- **WARN:** confirmou-se em emulador que o funcionário bloqueado lê seus próprios registros anteriores e que a autorização administrativa aceita o e-mail previsto sem exigir `email_verified`. A política de bloqueio e identidade precisa de definição antes de mudar as regras. Algumas negações geram erro de avaliação no emulador, inclusive conferência por câmera com campo de foto ausente. As negações continuam sendo aplicadas.
- **PASS:** seis HTMLs, 28 scripts, três manifestos e 138 referências. O build gerou 38 arquivos, com 37 idênticos aos gerados pelo comando anterior. O comando antigo produzia `versao.json` inválido. O novo gera JSON válido e mantém o valor de versão.
- **PASS:** instalação reproduzida com `npm ci --offline --ignore-scripts` em diretório novo. Mantidas as versões, origens e hashes das dependências de runtime. Gitleaks 8.30.0 verificou o checkpoint e os arquivos da fase com redação.

### Advisories no lockfile

O npm audit registrou **0 vulnerabilidades no escopo de runtime** e **20 entradas no inventário completo** (6 altas, 14 moderadas e 0 críticas), todas na árvore de desenvolvimento. Os totais incluem propagação de vulnerabilidade nas dependências que carregam os pacotes afetados. O resultado cobre o lockfile npm. A revisão dos SDKs de CDN e bundles incorporados continua pendente.

| Cadeia | Achado e próximo tratamento |
| --- | --- |
| Firebase SDK 13.4.0 → Firestore 4.20.0 → `@grpc/grpc-js` 1.9.16 | Alta. A faixa `~1.9.0` impede o upgrade para 1.14.7 pelo resolver normal. Priorizar uma versão do Firebase SDK que permita gRPC corrigido. Avaliar override direcionado somente após regressões com Auth e Firestore. [GHSA-m9gg-hp2v-232j](https://github.com/advisories/GHSA-m9gg-hp2v-232j) · [GHSA-f596-whhp-79r4](https://github.com/advisories/GHSA-f596-whhp-79r4) |
| Firebase CLI 15.38.1 → `tar` 7.5.24 | Alta. O audit aponta faixa até 8.0.1. A versão 8.1.4 está fora da faixa `^7.5.21` do CLI. Preferir release do CLI com dependência atualizada e validar aquisição do emulador e CI. [Exemplo de advisory](https://github.com/advisories/GHSA-25mm-r35j-6hgm) |
| Dependências transitivas do CLI | Moderadas em cadeias de OpenTelemetry, `glob`, `minimatch`, `uuid`, metadados e gRPC auxiliar. Avaliar correções upstream e atualizar um subconjunto por vez. Os downgrades maiores sugeridos pelo audit não foram aplicados. [Glob](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) · [Minimatch](https://github.com/advisories/GHSA-g3hv-75wg-m249) · [UUID](https://github.com/advisories/GHSA-w5hq-g745-h8pq) |

A Fase 02 pode partir da suíte atual. Netlify Functions, enforcement de App Check, fluxos de navegador e políticas publicadas ainda precisam de testes compatíveis com o escopo autorizado.

## Fase 02 · Segurança e integridade

**Status WARN · 7 de dezembro de 2026**

O checkpoint contém a tag `fase-01-foundation` no commit `6db1129`. O bundle verificado está em `~/Backups/MD-Transportes/fase02-20261207T125849-0300/antes-fase02.bundle`. SHA-256 `c70f9f4a364e3f5bbfcc8491769f0167c48f0d0ca27cc44d60bc7059a5669daf`.

| Área | Resultado |
| --- | --- |
| Administração | A claim Firebase `mdAdmin: true` e o e-mail verificado são exigidos em Rules, Functions e interface. As Functions também conferem revogação, estado atual e claim do usuário pelo UID. As listas de e-mails foram removidas. A migração por UID e a reversão da claim foram exercitadas no Auth Emulator. |
| Equipe | O bloqueio impede leituras e gravações de ponto e entregas. O próprio perfil continua legível para informar o bloqueio. O app observa mudanças e descarta seus registros operacionais quando o acesso é negado. |
| Cadastro | A Function exige gestor autorizado e reserva o identificador do usuário em transação. A conta começa desativada e o perfil inativo. A transação final libera operações. A mesma operação retoma falhas de escrita, ativação ou conclusão. Colisões com contas existentes de outro UID não dão acesso ao perfil e campos de privilégio são rejeitados. |
| Push | A Function exige App Check do app permitido e a origem configurada. O cliente envia uma prova vinculada ao hash imutável da cotação. A Function deriva conteúdo, destino e protocolo do registro. A reserva por documento e o limite de 60 por hora são transacionais. A inscrição é vinculada a um UID, removida no desligamento e revalidada antes de cada envio. O service worker restringe a abertura à Gestão da mesma origem. |
| Dados | O app apresenta confirmação somente após persistência, e o WhatsApp fica disponível com o mesmo protocolo enquanto aguarda. O site reutiliza a tentativa para o mesmo formulário e mantém um link manual. Novas gravações validam o protocolo quando informado. Edições administrativas validam a transição de etapa, campos alterados e timestamp. A exportação sem fotos exclui `foto` e `fotoNota`. O fluxo aceita cotações legadas sem a prova e preserva campos antigos que ficaram fora da edição. |
| Verificações | **29 testes aprovados**, zero falhas ou ignorados. Os handlers usaram Auth e Firestore locais e simularam App Check, entrega Web Push e falhas selecionadas. A checagem estática confirmou seis HTMLs, três manifestos, 139 referências e 32 scripts. O build gerou 39 arquivos, com as rotas e os três manifestos e com `operacao.js` na lista pública. Gitleaks não encontrou segredos nas mudanças preparadas. O bundle foi restaurado em diretório temporário e retornou exatamente a revisão da Fase 01. |

### Dependências e exposição residual

- `firebase-admin@14.5.1` foi instalado para o backend e `jose` foi removido da lista direta. Foram fixados `@grpc/grpc-js@1.14.7` sob Firestore e `tar@8.1.4` na árvore de ferramentas. Os dois overrides cruzam as faixas declaradas pelos pais. Foram validados com instalação limpa, a suíte que usa gRPC, o launcher dos emuladores e criação/extração de um tar sintético. Comandos de publicação ou outras funções do Firebase CLI ficaram fora da validação. [Notas do Firebase Admin](https://firebase.google.com/support/release-notes/admin/node)
- O audit completo passou de **6 altas e 14 moderadas** para **0 altas e 14 moderadas**. O audit de runtime retornou **0 entradas**. As 14 restantes incluem propagação a partir de `@opentelemetry/core`, `glob`, `minimatch` e `uuid` na cadeia de ferramentas, com riscos de alocação excessiva, padrões de caminhos e validações de buffer. As versões corrigidas avaliadas exigem mudanças de faixa mais amplas. A CI instala sem scripts e executa o CLI apenas com a configuração demo e entradas controladas. Preferir atualização upstream e revalidar a cadeia antes de ampliar o uso. [OpenTelemetry](https://github.com/advisories/GHSA-8988-4f7v-96qf) · [Glob](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) · [Minimatch](https://github.com/advisories/GHSA-g3hv-75wg-m249) · [UUID](https://github.com/advisories/GHSA-w5hq-g745-h8pq)
- O audit isolado do pacote npm completo `firebase@10.12.2` reportou 12 entradas, 6 altas e 6 moderadas, com origem em `@grpc/grpc-js`, `undici` e `@fastify/busboy`. Essas cadeias são de transporte e parsing do Node.js. Os quatro módulos CDN efetivamente importados foram baixados como artefatos públicos e revisados. Os únicos imports externos explícitos dos três módulos dependentes apontam para `firebase-app.js` da mesma versão. Os resultados do pacote npm completo não determinam exposição do bundle de navegador. O SDK CDN permanece fixo e a atualização aguarda teste de navegador. [Firebase JavaScript SDK](https://firebase.google.com/support/release-notes/js)
- Tailwind 3.4.17, Lucide 0.460.0 e html5-qrcode 2.3.8 passaram em comparação byte a byte com os artefatos públicos. O audit isolado dos três pacotes npm nessas versões retornou 0 entradas. A verificação de versão, procedência e advisories não equivale a uma revisão completa do código distribuído.

### Limites da validação e da entrega

- A autenticação administrativa publicada, a migração real por UID, a configuração Netlify, a atestação reCAPTCHA Enterprise, o enforcement Firebase e a entrega por provedores Web Push não foram exercitados. Dependem de autorização e do roteiro [MIGRATION.md](MIGRATION.md). O site, a câmera e as PWAs instaladas precisam de smoke test com ambiente isolado e navegadores representativos.
- A estratégia de push é de no máximo uma tentativa por inscrição para cada cotação reservada. Ela evita reenvio em resultado incerto, com risco de perda em queda, falta de configuração, indisponibilidade ou quando o navegador fecha antes da chamada ao endpoint. O limite global impede disparos acima da cota, mas não distingue uma solicitação comercial de outra que satisfaz as mesmas regras. Cotações legadas continuam consultáveis e clientes pré-atualização podem gravar sem gerar o novo push.
- Após perda de conectividade, o histórico local pode continuar exibindo a gravação como não confirmada até uma resposta da sessão atual. A cotação continua disponível no WhatsApp com o mesmo protocolo. O protocolo curto preservado serve à comunicação e o ID completo permanece a chave de persistência e idempotência.
- A recuperação de conta administrativa e a reconciliação de cadastros sem o identificador de operação são procedimentos externos. Regras usam claims do token apresentado, enquanto o backend confere também o estado corrente. O usuário bloqueado pode conservar informações que já visualizou antes do bloqueio ser recebido pelo dispositivo.

## Fase 03 · Arquitetura frontend

**Status WARN · 7 de dezembro de 2026**

A tag anterior `fase-02-security` foi confirmada em `8c20872` com a árvore limpa. O bundle está em `~/Backups/MD-Transportes/fase03-20261207T132239-0300/antes-fase03.bundle`. SHA-256 `5bc20dc3fa6092bd8f379e566e5b87dd9f349866994686afec960db20e43e000`. A verificação do bundle e a restauração em clone temporário recuperaram exatamente a tag anterior.

| Antes | Depois |
| --- | --- |
| HTML com CSS e scripts inline, regras de interface intercaladas com acesso ao Firebase. | Seis rotas HTML na raiz. `pages/` mantém orquestração, rotas internas e renderização. `styles/` reúne os estilos particulares e recebe o Tailwind compilado no build. |
| Catálogo e valores padrão repetidos no site, app, Admin e Gestão. | `services/catalogo.js` define o catálogo base e `services/catalogo-app.js` preserva os campos próprios do app. `services/configuracao.js` concentra valores padrão e o documento `config/site`. |
| Cinco bootstraps de frontend e blocos paralelos de edição. | `services/firebase.js` centraliza a inicialização, incluindo a instância própria da Equipe. `services/cotacoes.js` é compartilhado pelos dois formulários e pelos dois painéis. `services/equipe.js` reúne operações de perfil, ponto e entrega e `services/notificacoes.js` mantém a fila de inscrições. |
| Duplicação de escape, formatos, storage, feedback de login e configuração Tailwind. | `components/` reutiliza login e renderização de ícones, `utils/` reúne as transformações puras e interações DOM comuns. Cinco configurações inline do Tailwind deram lugar a um tema compilado. O escape de HTML das cinco interfaces passou a uma definição. |
| Tailwind compilado no navegador. | Tailwind 3.4.17 compilado em CSS, ESLint 10.16.0 para os módulos próprios e Playwright 1.65.2 para caracterização. O cliente continua em ES Modules e JavaScript puro. |

O protótipo Vite 8.4.1 gerou as seis páginas com entradas múltiplas e reescreveu caminhos de módulos e assets. A saída experimental deixou ausentes `/sw.js`, `/manifest.webmanifest`, `/firebase-config.js`, os ícones nos caminhos originais e o scanner carregado sob demanda. Uma adoção exigiria gerar o precache a partir do grafo e mapear arquivos com nomes públicos estáveis. Para esta migração, o build estático com lista de publicação e CSS compilado preservou a compatibilidade verificada com a PWA v22. Vite ficou fora do lockfile. [Vite multipágina](https://vite.dev/guide/build.html#multi-page-app)

### Medições e validação

| Medida no artefato local | Fase 02 | Fase 03 |
| --- | ---: | ---: |
| Arquivos públicos | 39 | 65 |
| Tamanho bruto total | 3.957.526 bytes | 3.574.768 bytes |
| HTML das seis páginas | 233.292 bytes | 62.089 bytes |
| Runtime Tailwind ou CSS compilado | 407.279 bytes em JavaScript | 27.332 bytes em CSS |

O tamanho bruto total caiu **9,67%**. Parte dos bytes do HTML passou para módulos e folhas de estilo. As medidas não incluem rede, compressão HTTP, cache em dispositivos ou Core Web Vitals.

- Os 29 testes da Fase 02 passaram. Os fluxos de cada página foram caracterizados no checkpoint e os cinco módulos foram validados individualmente durante a extração.
- Os **9 cenários** em Chromium 159.0.8154.6 passaram. A suíte verificou navegação, formulário e fallback de cotação, login, pedido pelo hash, Equipe ativa e bloqueada, manifestos, atualização da PWA e acesso offline. Foram comparadas sete capturas em viewports de 390 × 844 e 1280 × 900, com estilos calculados e hashes idênticos.
- O teste separado com módulos reais do Firebase CDN 10.12.2, verificados por SHA-256, aprovou cadastro Auth, gravação Firestore, negação de leitura e logout no projeto demo. O export App Check foi carregado sem contato com reCAPTCHA.
- Lint, sintaxe e referências locais passaram. Um `npm ci --offline --ignore-scripts` em cópia limpa seguido de build reproduziu os hashes dos 65 arquivos públicos. Os manifestos, o Netlify TOML, as Functions e o Firestore Rules ficaram idênticos à Fase 02. O Gitleaks do artefato não encontrou segredos.
- O npm audit registrou **0 altas e 14 moderadas** no lockfile completo, e **0 entradas** no escopo de runtime. Os riscos de ferramentas documentados na Fase 02 continuam aplicáveis.

Safari, câmera física, PWAs em dispositivos e entrega real de Web Push continuam fora da validação local. O workflow foi atualizado para reproduzir a suíte atual. A integração externa e as permissões publicadas continuam sujeitas à autorização e ao plano de [MIGRATION.md](MIGRATION.md).

## Fase 04 · Logística integrada

**Status WARN · 7 de dezembro de 2026**

A tag `fase-03-architecture` aponta para `3f18e7e`. A árvore estava limpa. O bundle restaurado em clone independente ficou na revisão exata. Caminho `~/Backups/MD-Transportes/fase04-20261207T134558-0300/antes-fase04.bundle` e SHA-256 `893528801b63f8c9ea4a14bc7342e667e96ee0fc4eb69b0bfd304dbcbbe2427b`.

### Dados e fontes de verdade

| Entidade | Dados e vínculo |
| --- | --- |
| `cotacoes/{id}` | Solicitação comercial e protocolo. `ordemId` é gravado na conversão e referencia a ordem de mesmo ID. A etapa comercial vinculada é atualizada pelo backend. `rastreioHash` guarda o SHA-256 do token privado quando emitido. |
| `ordens/{id}` | Estado operacional, responsável UID, prazo de Manaus, revisão e progresso. Contém a projeção mínima de execução para o funcionário, sem replicar nome, e-mail ou telefone do cliente. |
| `ordens/{id}/eventos/{operacao}` | Eventos privados de aprovação, alterações, progresso e cancelamento. Guarda UID do autor, revisão, assinatura da ação, estado relevante e timestamp do servidor. As reservas de operação fazem parte do mesmo commit que a alteração. |
| `equipe/{uid}` | Perfil e autorização operacional ativa. A reassociação consulta o estado do novo responsável na transação. |
| `entregas/{chaveFiscal}` | Chave única e comprovante. Quando vinculada, inclui `ordemId`, UID de acesso e atribuições históricas de coleta e entrega. A reatribuição concede o vínculo ao novo responsável e preserva a autoria anterior. Entregas legadas continuam disponíveis no fluxo original. |

- **Gestão e Admin** usam o mesmo painel de ordens e o mesmo controle de aprovação. Consultas por estado, paginação progressiva, prazo, atribuição, histórico e comprovantes aparecem no painel. Após a conversão, as regras bloqueiam manipulação direta da etapa e do comprovante vinculados. Atualizações de status e notas operacionais usam revisão, idempotência e horário do servidor.
- **Equipe** recebe apenas tarefas atribuídas ao UID ativo. A seção Tarefas oferece iniciar, atualizar, registrar NF e comprovar entrega com canhoto, recebedor e coordenadas quando disponíveis. A transação conclui a ordem física somente ao atingir a meta, com todas as notas confirmadas. O serviço sem entrega física exige registro explícito do resumo. Registro de ponto e entregas avulsas continuam nas rotas anteriores.
- **Cliente** obtém link persistente após confirmar a gravação. O portal usa App Check e token de 256 bits no corpo da solicitação, limite atômico por janela, resposta sem cache e projeção explícita. A linha do tempo deriva dos marcos de estado. UID, endereço, observações operacionais, dados do recebedor e fotos ficam fora da resposta.
- **Migração** seletiva e idempotente pelo mesmo ID da cotação. Agendamentos antigos convertidos podem ser desvinculados enquanto estiverem pendentes ou atribuídos, sem coletas. O prazo anterior é restaurado e os eventos permanecem para auditoria. Registros em execução exigem conciliação operacional.

### Validação e limites

- **49 testes aprovados**, com os 39 herdados preservados. A suíte registrou 36 casos em Node com emuladores, 12 cenários Chromium e um teste com SDK CDN real em Chromium contra os emuladores. Gitleaks não encontrou segredos no artefato publicado.
- O lint, o build e a validação estática cobrem sete HTMLs, três manifestos, 180 referências e 51 scripts. O artefato tem 70 arquivos e mantém regras, Functions, índices, testes e documentação fora da publicação estática.
- A arquitetura e as dependências continuam Firebase, Netlify e PWAs, sem novas dependências npm. A consulta npm audit registrou 0 altas e 14 moderadas no escopo completo, e 0 entradas no escopo de runtime.
- Consultas por estado usam o novo índice composto, com caminho de preparação em [MIGRATION.md](MIGRATION.md). O emulador não confirma a disponibilização do índice real. Os testes usam somente serviços emulados ou mocks. Atestação externa de App Check, permissões, NAT de dispositivos e comportamento físico de câmera/GPS requerem validação futura. O teste de SDK valida o uso emulado e a suíte Chromium valida navegação, captura com fixture e a troca de cache da instalação anterior.
- Links privados funcionam por posse, e os antigos usuários sem token não ganham link retroativo. Os contadores dependem de retenção operacional externa para descarte. Um agente que controle o dispositivo ou receba o link pode consultar a projeção pública. Comprovantes fotográficos e coordenadas são registros operacionais, sem garantia de autenticidade física.

## Fase 05 — automação operacional local

| Área | Implementação |
| --- | --- |
| Estimativa | Parâmetros por serviço, versões imutáveis, medidas em milésimos, parcelas em centavos, mínimo e ajuste administrativo justificado. Aprovação registrada para envio manual. |
| Comprovante | PDF gerado no backend após verificar a sessão e a autorização vigente. O resumo é vinculado à ordem concluída. O comprovante individual inclui evidências da entrega. |
| Equipe offline | IndexedDB com chave AES-GCM não exportável por UID, reserva entre abas, retentativa com espera progressiva e UUID preservado. Conflitos e falhas definitivas ficam visíveis. A confirmação depende da resposta do servidor. |
| Rotas | Paradas por data de Manaus, funcionário e região. Revisões da ordem protegem a edição concorrente da sequência manual. O destino abre no Maps sob comando do operador. |
| Pendências | Eventos derivados da transação, avisos no MD Equipe, preferências de push e auditoria de preparo, envio declarado e confirmação manual no WhatsApp. |
| Evidências | Validação de JPEG e tamanho, compressão pela captura existente, Base64 como padrão e previsão de objetos privados com integridade, reserva e limpeza recuperável. |

- O artefato estático cresceu de 70 para 73 arquivos e de 3.606.282 para 3.638.526 bytes, diferença de 32.244 bytes (+0,89%). As sete capturas de caracterização em Chromium 159.0.8154.6 conservaram hashes e estilos da Fase 04. A comparação mede os cenários capturados.
- Os 49 testes herdados permaneceram aprovados. A fase acrescentou integração emulando tarifas, comprovantes e objetos, rotas e avisos, caracterização do modal de estimativa e a retomada da fila com Chromium e o SDK Firebase real em loopback. Consulte [TESTING.md](TESTING.md).
- `npm audit` retornou 14 entradas moderadas da árvore de desenvolvimento, com `firebase-tools` como dependência direta afetada. A auditoria de runtime retornou zero entradas. A versão instalada de `pdf-lib` é 1.17.1, fixada no manifesto e no lockfile. O pacote é carregado pela Function de PDF.
- O armazenamento em objetos e a agenda externa seguem desativados. A limpeza, o upload recuperável e o envio de alertas foram exercitados localmente com serviços simulados. O piloto externo precisa verificar IAM, índices, agenda, VAPID, retenção, latência e custo. [MIGRATION.md](MIGRATION.md)
- A fila depende do perfil do navegador, da disponibilidade do IndexedDB e da preservação de suas chaves locais. O volume aberto é limitado a 25 registros por UID. A criptografia ajuda a proteger a cópia persistida, mas o código executado na mesma origem pode usar a chave. Ao reabrir o app depois de ficar offline, a tela de operações exige revalidação do perfil. Depois que o servidor confirma, o payload criptografado sai da fila.
- Safari, câmera e GPS físicos, visualizador nativo de PDF e serviços de produção ficaram fora do ensaio local. O adiamento de avisos em recortes com mais de 50 candidatos e a conciliação de envios de resultado incerto devem ser avaliados em volume representativo.

## Fase 06 — Design System e experiência local

### Baseline e checkpoint

- `main` começou em `0905b9b`, com 18 arquivos rastreados modificados e `styles/design.css` não rastreado. A baseline de produto passou com 39 testes de emuladores, 12 cenários Chromium e 2 testes com o SDK real em loopback. Lint, checagem estática, build e `git diff --check` passaram.
- A padronização anterior já ligava a folha compartilhada às sete entradas, centralizava campos, foco e áreas seguras, ampliava a Gestão no desktop e anunciava conexão. O axe-core, o harness de capturas e o precache v26 também já estavam no workspace. A auditoria transacional de ordens e suas asserções integradas vieram da revisão anterior da Fase 04.
- O Admin excedia a largura em 13 px a 768 px e em 3 px a 1024 px. A busca media aproximadamente 28 px em todas as larguras a partir de 768 px. A causa era a disputa pela largura entre a regra compartilhada de campo e os controles da linha flexível.
- A primeira execução opcional de capturas falhou na Equipe porque a união de seletores incluía um campo de login oculto. O seletor foi corrigido no harness, e a série comparativa foi repetida usando o build preservado.
- O checkpoint privado está em `.local-cache/fase06-preflight.FIAmV1/`. O tar abrange fontes rastreadas e não rastreadas e tem SHA-256 `3a6023cfb9ceeadbf512dc108a9ba68e9e5002ab0011006feadb7167eb2d3d3c`. O bundle tem SHA-256 `3dd6600a870b8de5300b70ea6ce15e6f8cab78418742ba2f151b66416d89d7a7`. O tar foi comparado à origem, o bundle verificado e a recuperação feita em repositório independente. Status, diff e folha compartilhada corresponderam à origem.

### Estrutura e convenções

| Camada | Responsabilidade |
| --- | --- |
| Tailwind compilado | Layout, tipografia utilitária e media queries das páginas. |
| `styles/design.css` | Tokens `--md-*` de cor, tipo, espaçamento, borda, sombra e alvo de toque. `.field` e `.md-*` dão forma a botões, cards, diálogos, barras de ação, avisos, badges, vazios, atalhos e progresso. |
| `styles/<página>.css` | Regras específicas, incluindo a grade de filtros do Admin. |
| `components/ordens.js` e `components/automacao.js` | Marcação reutilizada pelos painéis e pela Equipe. Diálogos nativos conservam foco e Escape. Estados combinam rótulo e cor. |
| PWA | O cache v27 inclui o CSS compartilhado. Autorização, dados da fila, câmera, GPS, rotas e persistência continuam nos módulos existentes. |

O azul da marca acompanha a ação primária, o contorno marca ações auxiliares, o vermelho marca ações de risco e o verde identifica WhatsApp ou confirmação, conforme o rótulo. Abas preservam o foco por teclado e filtros permanecem em coluna no celular. A apresentação de cotações, ordens e tarefas usa cards nas telas avaliadas. Os estilos específicos continuam próximos das respectivas páginas.

### Verificação e limites

- As evidências estão em `.local-cache/fase06-evidencias.sbEY66/`. Os diretórios `baseline` e `final` contêm as capturas e medidas por ambiente. A série final inclui o diálogo de ordens acessado por teclado e a Equipe sem rede.
- **PASS local.** A série final passou com 64 testes, sendo 39 de emuladores, 23 de Chromium com SDK simulado e 2 de Chromium com SDK real em loopback. As 23 verificações Chromium incluem os 12 cenários funcionais herdados, três cenários novos de teclado, validação e conexão, a atualização de cache ampliada e sete matrizes de captura. A comparação da baseline executou separadamente as sete matrizes.
- As 42 combinações finais de página e largura carregaram `styles/design.css` sem overflow horizontal do documento. O campo de busca do Admin passou de 28 para 321 px em 768 px e de 28 para 577 px em 1024 px. O artefato manteve 74 arquivos e passou de 3.640.585 para 3.644.686 bytes brutos, aumento de 4.101 bytes. O lint, a checagem estática, o build e `git diff --check` passaram.
- O axe-core 4.11.1 registrou zero violações nas sete telas em 390 px. Apontou 18 alvos de contraste inconclusivos, sendo 16 no Site e dois na Gestão. Gradientes, fundos ilustrados e outros casos inconclusivos requerem revisão manual. A auditoria é amostral.
- O Chromium 159.0.8154.6 confirmou a troca do cache v26 para v27, o carregamento offline do CSS, a preservação e retomada única de uma entrega sintética no IndexedDB e a exclusão da resposta privada de fixture do Cache Storage.
- A validação externa ainda inclui Safari, dispositivos físicos, câmera, GPS, App Check real, Web Push real, índices de produção, IAM, TTL, retenção e hospedagem. O procedimento de recuperação local está em [TESTING.md](TESTING.md).
