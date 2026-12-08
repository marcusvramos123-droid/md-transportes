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

### Revogação
1. Console → IAM → Contas de serviço → md-diag-leitura → Principais com acesso → remover "Criador do token" do Mateus.
2. Desativar ou excluir a conta md-diag-leitura.
3. Tokens já emitidos expiram em até 1 hora.
