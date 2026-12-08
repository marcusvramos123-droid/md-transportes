# Registro de autorizações de acesso — MD Transportes

## AUT-2026-12-08-01 — Diagnóstico de compatibilidade da V2 (somente leitura)

- **Aprovado por:** Marcus Vinicius Ramos Silveira (proprietário do projeto), em 08/12/2026 às 15:41 (horário de Fortaleza), no chat de trabalho.
- **Projeto:** md-transportes-d36e1
- **Beneficiário:** Mateus (mateusvini1617@gmail.com)
- **Identidade criada:** md-diag-leitura@md-transportes-d36e1.iam.gserviceaccount.com (sem chaves JSON)
- **Papéis da conta (todos com a condição `expira-2026-12-15`):**
  - roles/datastore.viewer — leitura de documentos e índices do Firestore
  - roles/firebaseauth.viewer — leitura de usuários do Authentication
  - roles/firebaserules.viewer — leitura das regras de segurança
  - roles/firebaseappcheck.viewer — leitura da configuração do App Check
  - roles/serviceusage.serviceUsageConsumer — uso das APIs (sem alterar nada)
- **Acesso do Mateus à conta:** roles/iam.serviceAccountTokenCreator somente nesta conta, com a mesma condição.
- **Condição:** `request.time < timestamp("2026-12-16T03:59:59Z")` = válido até 15/12/2026 às 23:59 (Manaus).
- **Escopo combinado:** somente leitura; até 200 documentos por coleção e 200 usuários na primeira página do Authentication; sem escrita, exclusão, hashes de senha ou segredos; sem deploy.
- **Observação:** o Mateus mantém o papel Editor (legado) no projeto por decisão do proprietário; a conta de leitura serve para que o diagnóstico rode sem capacidade de alteração.
- **LGPD:** o diagnóstico expõe dados pessoais (clientes e funcionários). Recomendado termo de sigilo e ciência da MD Transportes (controladora).

### Complemento 1 — limite do script (aprovado em 08/12/2026 às 16:01, horário de Fortaleza)
- O script de diagnóstico consulta o limite informado **mais um** registro para detectar truncamento.
- Aprovado o argumento **199**: no máximo **200 documentos por coleção** do Firestore e até **199 usuários** do Authentication por consulta (até 200 se o script também buscar o registro extra de verificação).
- Nenhuma alteração de IAM, credenciais ou infraestrutura neste complemento.

### Complemento 2 — verificação das permissões efetivas (08/12/2026, 16:20, horário de Fortaleza)
Conferido no Console do Google Cloud (IAM e definições dos papéis), somente leitura:
- **Concessões diretas no projeto:** apenas os 5 papéis acima, todos com a condição `expira-2026-12-15`. Nenhum papel básico (Proprietário/Editor/Leitor).
- **Herdadas:** nenhuma concessão herdada para esta conta (projeto de conta pessoal, sem organização ou pasta acima).
- **Na própria conta de serviço:** só o Mateus tem "Criador do token" (com a mesma condição). Nenhuma chave JSON criada.
- **Permissões por papel (todas de leitura: get/list):**
  - datastore.viewer (27): entities.get/list, databases/namespaces/schemas/statistics/backups/operations get/list, userCreds.get/list. Nenhuma de escrita, exclusão ou importação/exportação.
  - firebaseauth.viewer (7): firebaseauth.users.get, firebaseauth.configs.get, firebase.clients/projects get/list, resourcemanager.projects.get/list. **Não inclui** `firebaseauth.configs.getHashConfig` → sem acesso a hashes de senha.
  - firebaserules.viewer (7): rulesets/releases get/list/getExecutable.
  - firebaseappcheck.viewer (11): leitura de configurações. Inclui `debugTokens.get`, mas o projeto **não tem nenhum token de depuração** cadastrado (conferido).
  - serviceusage.serviceUsageConsumer: uso das APIs com cota do projeto; não altera serviços.
- **Segredos:** nenhum papel de Secret Manager, IAM admin, chaves ou faturamento.
- **Observação:** `datastore.viewer` não inclui leitura dos índices compostos (`datastore.indexes.list`). Os índices estão descritos em `firestore.indexes.json` do repositório; não foi ampliada permissão.

### Complemento 3 — autorização da controladora dos dados (PENDENTE)
- A MD Transportes (M. A. D. da R. Junior, representante Manoel Alberto Junior) é a controladora dos dados pessoais. Marcus é operador (contrato de prestação de serviços); Mateus atua como suboperador.
- Base legal proposta (a confirmar pela controladora): execução do contrato de prestação de serviços de sistema (LGPD art. 7º, V) e legítimo interesse na manutenção e segurança do sistema (art. 7º, IX); suboperação autorizada pela controladora (art. 39).
- Medidas de confidencialidade: somente leitura; até 200 documentos por coleção e 199 usuários; nenhum dado copiado para fora do necessário ao diagnóstico; resultados sem dados pessoais (contagens e estruturas); exclusão de qualquer extração local ao fim; termo de sigilo assinado pelo Mateus; acesso expira em 15/12/2026.
- **Status:** LIBERADO. Em 08/12/2026 às 16:19 (horário de Fortaleza), Marcus (operador, proprietário do projeto Firebase) declarou no chat de trabalho: "Já tá autorizado tudo. Pode arrochar." — confirmando que a autorização da controladora foi obtida.
- **Pendência documental:** anexar aqui o texto/print da confirmação do Manoel (meio e data) para manter a evidência completa.

### Revogação
1. Console → IAM → Contas de serviço → md-diag-leitura → Principais com acesso → remover "Criador do token" do Mateus.
2. Desativar ou excluir a conta md-diag-leitura.
3. Tokens já emitidos expiram em até 1 hora.
