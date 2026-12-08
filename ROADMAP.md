# MD Transportes V2.0 · Roadmap

A Fase 00 estabelece a baseline em [ANALYSIS.md](ANALYSIS.md). A Fase 01 preparou o ambiente isolado. A Fase 02 reforçou a segurança e a integridade. A Fase 03 modulou o frontend. A Fase 04 integrou a logística, e a Fase 05 implementou a automação operacional local, versionada em `0905b9b`. A autorização da Fase 06 cobre o Design System e a experiência de uso em ambiente local.

| Fase | Escopo proposto | Critério de saída |
| --- | --- | --- |
| **01 · Ambiente e controles críticos** | Recuperar acesso ao histórico Git ou identificar a revisão de origem. Preparar verificação local e CI sem contato com produção. Versionar configuração do emulador e fixtures sintéticas. Revisar a política de administrador e funcionário bloqueado. Validar dependências e segredos com ferramentas aprovadas. | Baseline repetível. CI sem escritas remotas. Matriz de regras com permissões verificadas por papel e coleção. Plano de migração de identidade e rollback revisado. |
| **02 · Integridade de pedidos e notificações** | Definir o evento de cotação persistida, envio idempotente e limite concorrente. Corrigir desligamento de push, inicialização VAPID, falhas de envio e estados de confirmação do cliente. Tornar o cadastro da equipe recuperável. Validar ponto na virada do dia e em retries. | Em ambiente isolado, cotação e WhatsApp preservam protocolo. Retries e concorrência não duplicam os efeitos previstos. Inscrição removida deixa de receber push. Erros parciais têm recuperação verificável. |
| **03 · Arquitetura frontend** | Extrair JavaScript e CSS por página, compartilhar catálogo e serviços, compilar Tailwind e estabelecer testes no navegador. | Fluxos caracterizados antes e depois, build reproduzível, testes do SDK e migração do cache PWA em ambiente isolado. |
| **04 · Logística integrada** | Converter cotações aprovadas em ordens, atribuir e executar tarefas, registrar entregas e oferecer acompanhamento privado. | Fluxo local transacional validado, migração seletiva de legados com reversão antes da execução e isolamento de dados verificado. |
| **05 · Automação operacional** | Tarifas versionadas, estimativas, comprovantes privados, fila offline, rotas e pendências. | Fluxos validados localmente com emuladores, fixtures e adaptadores simulados. |
| **06 · Design System e experiência** | Componentes compartilhados, cotação, acompanhamento, painéis e tarefas em campo. | Revisão visual de seis larguras, navegação por teclado, contraste automatizado e atualização PWA com preservação da fila. |

## Fechamento da Fase 01

- Baseline Git local marcada com `fase-00-baseline` e checkpoint verificado. A revisão original segue desconhecida.
- Auth e Firestore emulados com matriz executada nos seis papéis. O workflow remoto foi substituído. Scripts e rollback estão em [TESTING.md](TESTING.md).
- A política de acesso histórico do funcionário bloqueado e a migração da identidade administrativa seguem como decisões de produto e segurança. Autorizações, App Check e Netlify publicados ficaram fora do ambiente local.
- Os advisories de desenvolvimento permanecem abertos até existir uma correção direcionada validada. Priorizar esse trabalho junto da integridade dos alertas.

Cada entrega inclui verificações reproduzíveis e revisão de compatibilidade. Qualquer acesso a ambientes reais, mudança de regras publicadas ou deploy depende de escopo autorizado nessa fase.

## Fechamento da Fase 02

- As regras, o cadastro administrativo e as rotas de push agora têm testes com Auth e Firestore emulados. O guia [MIGRATION.md](MIGRATION.md) descreve as pré-condições, a recuperação e a reversão.
- Integração real de navegador, verificação externa App Check, provedores Web Push e liberação do ambiente de hospedagem continuam pendentes de janela própria.
- Manter como próximos insumos a retenção das reservas privadas, as consultas paginadas, o tratamento de fotos e os fluxos de reconciliação. As vulnerabilidades residuais de ferramentas e a auditoria do navegador estão em [ANALYSIS.md](ANALYSIS.md).

## Fechamento da Fase 03

- As seis entradas públicas mantêm os mesmos caminhos. Cinco módulos de página, um redirecionamento de arranque e seis folhas de estilo substituem os blocos inline de apresentação e comportamento.
- Catálogo, configuração, login, bootstrap Firebase, cotações, equipe e notificações passaram a usar código compartilhado. Regras e Netlify Functions permanecem byte a byte iguais à Fase 02.
- O build permaneceu estático após o teste de Vite e passou a compilar Tailwind. A CI local inclui ESLint e suítes no Chromium. Ver [ANALYSIS.md](ANALYSIS.md) para métricas e limites e [TESTING.md](TESTING.md) para reproduzir.
- Ficam para autorização futura a validação em Safari e dispositivos físicos, a preparação externa descrita em [MIGRATION.md](MIGRATION.md) e as revisões de paginação, dados e monitoramento.

## Fechamento da Fase 04

- Gestão e Admin compartilham a interface de ordens. A Equipe usa a seção Tarefas, com leitura fiscal, confirmação de canhoto e atualização de progresso. O portal de acompanhamento mostra apenas o estado público autorizado.
- A migração é por cotação aprovada. O fluxo legado continua disponível para registros sem ordem. As gravações vinculadas usam transações no backend e têm testes de concorrência, bloqueio, reversão seletiva e falha antes do commit.
- Índices, TTL, VAPID, IAM, App Check, câmera e GPS físicos e validação de hospedagem dependem do ambiente e de autorização. [MIGRATION.md](MIGRATION.md)

## Fase 05 — automação operacional

- Admin e Gestão compartilham tarifas versionadas, revisão de estimativas, rota manual e pendências operacionais. O MD Equipe mantém entregas vinculadas na fila local e as confirma com o servidor. O comprovante privado inclui os dados e as evidências autorizadas da entrega.
- O armazenamento de objetos é opcional. A próxima janela autorizada pode validar a conta de serviço, índices, políticas de retenção e custos, seguida por piloto com dados sintéticos. A agenda e a entrega real de push também requerem validação externa.
- Safari, aparelho físico, recuperação após longo período sem conexão e carga representativa seguem como insumos de validação.

## Fase 06 — Design System e experiência local

- `styles/design.css` reúne os tokens e componentes usados pelas sete entradas. Site e Cliente têm orientação e feedback de cotação. O acompanhamento privado mostra linha do tempo e progresso. Admin, Gestão e Equipe compartilham estados, ações e diálogos operacionais.
- A revisão local passou com 64 testes, 42 combinações de página e largura em Chromium e atualização PWA de v26 para v27 com preservação da fila. O checkpoint, a comparação visual, os limites de acessibilidade e a recuperação estão em [ANALYSIS.md](ANALYSIS.md) e [TESTING.md](TESTING.md).
- Permanecem pendentes Safari, aparelhos físicos, câmera e GPS físicos, App Check e Web Push reais, índices, IAM, TTL, retenção, hospedagem e validação externa autorizada.
