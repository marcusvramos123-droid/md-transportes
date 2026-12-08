> Referência histórica. Este pacote funciona exclusivamente com os emuladores e não deve ser publicado. Veja [README.md](README.md).

# Migração de segurança da MD Transportes

A Fase 02 validou a sequência com dados sintéticos e emuladores. Qualquer preparação com contas reais, publicação ou mudança de enforcement exige autorização própria. Registre um ponto de retorno antes de iniciar essa janela.

## Acesso administrativo

1. Identifique pelo UID os administradores atuais e pelo menos uma conta de recuperação aprovada. Confirme que o e-mail de cada conta foi verificado pelo fluxo de Auth. Mantenha uma via de acesso ao plano de controle do Firebase independente do painel.
2. Em ambiente privilegiado e autorizado, salve as claims anteriores em armazenamento restrito. Leia o usuário pelo UID e acrescente `mdAdmin: true` com o Admin SDK. Preserve as outras claims ao chamar `setCustomUserClaims(uid, { ...claimsAtuais, mdAdmin: true })`, pois a operação substitui o conjunto inteiro. O backend da aplicação não concede claims.
3. Antes de alterar as regras, confirme que cada conta habilitada recebe um token novo com `mdAdmin === true` e `email_verified === true`. Verifique as claims na sessão sem imprimir o ID token. Teste separadamente a conta de recuperação. Adie a mudança se alguma dessas verificações falhar. [Firebase Custom Claims](https://firebase.google.com/docs/auth/admin/custom-claims)
4. Coordene a publicação futura das regras, Functions e frontend. As regras aceitam as cotações legadas sem prova de push. Entre a mudança de regras e a atualização do frontend, cadastros por clientes antigos podem ser rejeitados. Durante a janela, evite cadastros e confirme que o gestor principal e a conta de recuperação conseguem reautenticar e ler dados autorizados. Revise o fluxo nos dispositivos atualizados antes de retomar cadastros.
5. Para revogar um gestor, restaure as claims anteriores ou retire `mdAdmin`, depois revogue os refresh tokens. As Functions consultam o usuário atual, além de validar a sessão. Firestore Rules avaliam as claims do token apresentado. Considere a janela de validade de um token já emitido ao planejar revogação. [Sessões Firebase](https://firebase.google.com/docs/auth/admin/manage-sessions)

## Configuração do servidor

Configure estes valores no cofre da hospedagem, limitados ao ambiente autorizado e sem disponibilizá-los ao build do frontend.

| Variável | Finalidade |
| --- | --- |
| `MD_BACKEND_MODE` | `live` somente no ambiente autorizado. O modo `emulator` aceita apenas `demo-md-transportes` e as portas de loopback fixadas. |
| `MD_FIREBASE_PROJECT` | ID do projeto correspondente à credencial e à configuração do frontend. |
| `MD_SERVICE_ACCOUNT_JSON` | Credencial de servidor com os acessos necessários a Auth e Firestore. Não deve ficar no repositório, no browser ou nos previews. |
| `MD_PUBLIC_ORIGIN` | Origem HTTPS canônica da aplicação. Exemplo sintético `https://md.example.test`. |
| `MD_FIREBASE_APP_ID` | ID do app web permitido para a verificação de App Check. |
| `MD_VAPID_SUBJECT` | Contato administrativo válido no formato `mailto:` ou HTTPS. |
| `MD_VAPID_PUBLIC`, `MD_VAPID_PRIVATE` | Par VAPID persistente. Se ambos estiverem ausentes, a Function procura o par existente no Blob `md-alertas/vapid`. Mantenha o mesmo par para aceitar inscrições existentes no navegador. |

Em uma janela autorizada, verifique domínio, IAM, compatibilidade dos provedores Web Push e configuração App Check com uma conta controlada. O endpoint de alerta valida atestação e restringe o app ID. Enforcement do Firestore fica como decisão separada, após monitoramento e testes nas PWAs instaladas. [App Check para backends](https://firebase.google.com/docs/app-check/custom-resource-backend)

A nova lista de dispositivos fica no Firestore. As inscrições antigas em Blobs ficam inertes. Com o par VAPID original, cada dispositivo volta a registrar a inscrição ao abrir a Gestão com alertas ligados. Se o par for trocado, desligue e religue os alertas para gerar uma inscrição nova. Não faça importação em massa de inscrições antigas sem confirmar o vínculo com um administrador ativo.

## Retomada de cadastros e de alertas

- O cadastro reserva um UID e uma operação, cria Auth desativado, grava um perfil inativo e só libera o acesso operacional ao concluir a transação final. Retome pela mesma tela e usando os mesmos dados e senha. O navegador guarda o identificador da operação, sem guardar a senha. Depois da criação do Auth, repetir a operação não altera a senha inicial.
- Se o identificador local foi perdido ou a inscrição ficou incompatível, um operador autorizado deve reconciliar a reserva em `_equipeCadastro`, o UID registrado no Auth e o documento em `equipe`. Antes de cancelar um cadastro pendente, desative ou confirme que a conta está desativada, confira que o perfil está inativo e que não existem registros operacionais. Preserve reservas concluídas e contas preexistentes. Não adote um UID por coincidência de e-mail.
- `_pushDispatches` registra a reserva antes da chamada a um provedor. Timeout ou queda após a reserva pode deixar envio parcial ou indeterminado. Uma tentativa duvidosa jamais é repetida automaticamente. Consulte o pedido na Gestão e use o canal comercial cadastrado quando necessário. Preserve os marcadores de envio no rollback para evitar duplicidades em nova adoção.
- A inscrição removida deixa de ser elegível para novos envios. Um push que o provedor já recebeu pode chegar depois do desligamento. Se a confirmação remota falhar, a Gestão permite tentar a remoção novamente.

## Rollback

Para recuperação local, siga [TESTING.md](TESTING.md). Para uma mudança externa já autorizada, restaure as versões anteriores de frontend, Functions e regras como um conjunto, preservando cotações, perfis e marcadores escritos. Verifique acesso de gestores e fluxos comerciais antes de restaurar claims anteriores ou remover configuração da migração. Preserve o par VAPID e mantenha o controle de publicação sob a mesma janela de autorização.

## Artefato modular da Fase 03

A mudança de arquitetura preserva os contratos da Fase 02 e mantém as rotas, os manifestos, as Functions e a configuração Netlify. Na entrega do frontend, mantenha HTML, módulos, CSS compilado e service worker da mesma revisão. A versão de cache da Fase 03 é `md-app-v23`. A atualização da versão anterior foi exercitada em Chromium isolado. Para um eventual rollback público autorizado, restaure o artefato inteiro e valide a atualização do service worker e a abertura dos três aplicativos instalados.

## Logística integrada da Fase 04

### Compatibilidade e migração seletiva

1. Mantenha os documentos existentes de `cotacoes`, `equipe`, `ponto` e `entregas`. Em uma janela autorizada, preserve um snapshot de dados e políticas e valide as regras, o índice e as funções em ambiente de homologação isolado.
2. Implante o contrato de forma coordenada. O índice de consulta por estado de `ordens` deve ficar disponível antes do uso dos filtros. As páginas Fase 04 dependem das funções `/api/ordens` e `/api/acompanhar` e das regras com `rastreioHash`. Versões antigas podem continuar a gravar cotações sem link e operar registros desvinculados. Operações diretas contra ordens vinculadas são bloqueadas pelas regras da Fase 04.
3. Selecione uma cotação com orçamento enviado e confirme a aprovação, modo, prazo e quantidade de entregas. Uma cotação antiga já agendada pode ser convertida individualmente. O determinismo de `ordens/{idCotacao}` e a reserva transacional tornam a repetição idempotente. Notas fiscais já existentes ficam em seus vínculos originais. Um conflito de chave exige revisão operacional, sem reaproveitamento automático do comprovante.
4. Use **Desfazer vínculo legado** para um agendamento convertido que ainda está pendente ou atribuído, com zero coletas. A transação restaura o prazo anterior e arquiva a ordem com auditoria. Uma aprovação posterior preserva o mesmo ID e a sequência de revisões. Após o início da execução, a reversão automática é bloqueada. Uma ordem operacional pode ser cancelada conforme as transições atuais.
5. O acompanhamento é emitido nas novas cotações que completam a gravação. Registros antigos continuam legíveis nos painéis. A conversão de uma cotação anterior não cria um token retroativo.

### Índices, retenção e endpoints

- `firestore.indexes.json` contém o índice composto de `ordens` para `status ASC` e `atualizadaEm DESC`. Mescle o índice ao inventário do ambiente para preservar outros índices. As demais consultas usam índices de campo único ou combinação de igualdades, incluindo `cotacoes.rastreioHash`, `entregas.ordemId`, `entregas.uid`, `ordens.responsavelUid` e os campos `rev` e `statusPublico` nos eventos. O emulador aceita as consultas sem comprovar disponibilidade externa desses índices. [Índices Firestore](https://firebase.google.com/docs/firestore/query-data/index-overview) · [Limitações do emulador](https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production)
- As duas novas funções usam o mesmo projeto, credencial, origem e configuração de App Check da Fase 02. O acesso de acompanhamento exige App Check, protocolo e token em POST, com resposta sem cache. O limite transacional é de 20 consultas válidas por origem IP de rede e 600 no total por janela de cinco minutos. O IP vem do contexto Netlify e a chave de rate limit usa seu hash. Use TTL externo em `_rastreioLimites.expiraEm` para descarte dos contadores antigos. A exclusão por TTL não faz parte do cálculo. [Contexto das Functions](https://docs.netlify.com/build/functions/api/#ip)
- O token funciona como credencial de posse. Compartilhe o link apenas com o cliente. O portal tira o fragmento da barra de endereços e não carrega analytics. A Firestore guarda somente o SHA-256. O histórico local do app guarda o link confirmado no aparelho para reutilização. Proteja o dispositivo e evite encaminhar o link a terceiros. Revogação ou reemissão individual ainda requer procedimento privilegiado autorizado.
- O prazo é horário civil de Manaus. A meta é de uma a 20 entregas por ordem física. Para tarefas sem entrega física, a conclusão exige resumo. Imagens de canhoto e nota permanecem privadas. GPS é associado quando o dispositivo o disponibiliza. APIs validam forma e consistência, e câmera e GPS não comprovam autenticidade física.
- O frontend usa o cache `md-app-v24`. Regras, funções, módulos, service worker e CSS devem viajar juntos. Valide com dispositivos representativos, App Check e configuração Netlify em janela própria.

### Rollback de uma publicação futura

O rollback Git local é independente de qualquer estado externo. Se houver ordens reais, interrompa novas conversões, faça inventário de ordens e entregas vinculadas e preserve as proteções contra gravação direta. Reverta individualmente apenas agendamentos legados elegíveis. Para ordens iniciadas ou concluídas, mantenha documentos, eventos e comprovantes e reconcilie a projeção comercial antes de trocar os clientes. Restaurar as regras anteriores isoladamente reabriria gravações diretas em entregas vinculadas. O roteiro requer validação de regras, functions e dados como um conjunto.

## Fase 05 — dados, ativação e reversão

- A configuração inicial de tarifas fica vazia. Um administrador verificado cadastra parâmetros por serviço a partir de valores aprovados pela operação. `_tarifas/atual` aponta para a configuração vigente, `_tarifaVersoes/{versão}` guarda o snapshot, e `cotacoes/{id}/estimativas/{operação}` armazena cálculo e aprovação. A cotação guarda apenas o identificador aprovado e o valor comercial compatível com a interface anterior.
- `ordens` ganha `atribuicaoRev`, `regiao` e `rotaPosicao` conforme o uso. A atribuição existente sem geração explícita usa zero. A geração muda na reatribuição e impede que uma fila antiga confirme a entrega após troca de responsável. A agenda da rota opera por data de Manaus, funcionário e região, com limite de 100 ordens por funcionário/dia.
- `_avisosOperacionais` é o histórico e fila transacional. `avisosEquipe/{uid}/ordens/{id}` contém o aviso mais recente daquela ordem. `_preferenciasOperacionais` guarda tipos de push por administrador. `_whatsappOperacional` registra preparo, declaração manual de envio e confirmação. Reserve até 50 candidatos de prazo por avaliação e 20 envios por lote. Investigue reservas de push sem resolução antes de qualquer reprocessamento.
- Antes de um piloto autorizado, publique e aguarde a criação dos índices declarados em `firestore.indexes.json`. A agenda a cada 15 minutos requer `MD_AUTOMACAO_OPERACIONAL=1`, modo live e chaves VAPID válidas. Registre limites de Firestore e consumo de invocações no plano da Netlify. [Agendamento na Netlify](https://docs.netlify.com/build/functions/scheduled-functions/)
- O padrão persiste evidência em Base64. O adaptador opcional usa `MD_EVIDENCIAS_MODE=objetos` e `MD_EVIDENCIAS_BUCKET` com o bucket padrão `.firebasestorage.app` do mesmo projeto. Exija bloqueio de acesso público, bloqueio de acesso direto por cliente, conta de serviço com privilégio mínimo para criar/ler/excluir objetos no bucket e configuração de retenção. As evidências são lidas no backend, por caminho determinístico e com verificação SHA-256. A agenda recolhe reservas expiradas com mais de 24 horas. Configure e teste o acesso e a limpeza em ambiente autorizado antes de ativar o modo de objetos.
- A migração futura pode copiar um lote para objetos, conferir o tamanho e a integridade SHA-256, anexar as referências em transação e verificar os PDFs antes de eliminar qualquer Base64. O leitor aceita ambos os formatos. Preserve backups e limite o primeiro lote a registros sintéticos. O plano Blaze pode ser necessário para Cloud Storage for Firebase. Região, volume, operações, transferência, retenção e invocações influenciam a cobrança. Os links de destino abrem o Google Maps por ação do operador. [Faturamento do Cloud Storage for Firebase](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024) [Preços do Cloud Storage](https://cloud.google.com/storage/pricing)
- Em rollback após um piloto, desative a agenda, preserve os registros de auditoria e drene ou isole a fila de cada dispositivo antes de atualizar a aplicação. Se houver evidências em objetos, mantenha o leitor compatível e o acesso privado até reidratar as provas com verificação de integridade. Preserve as filas IndexedDB e as chaves locais. Limpar dados do navegador elimina operações pendentes daquele dispositivo.
- O checkpoint local anterior à fase foi restaurado em clone temporário e conferido no commit `370ad26a351fa6187141aaf659de82c089f40b0d`. Para reproduzir, substitua o diretório abaixo por uma pasta temporária vazia e confirme o resultado de cada comando.

```sh
cd ~/Backups/MD-Transportes/fase05-20261207T141448-0300
sha256sum -c antes-fase05.bundle.sha256
git clone --branch fase-04-integration antes-fase05.bundle /tmp/md-restauracao-fase05
git -C /tmp/md-restauracao-fase05 bundle verify "$PWD/antes-fase05.bundle"
git -C /tmp/md-restauracao-fase05 rev-parse HEAD
git -C /tmp/md-restauracao-fase05 status --short
```
