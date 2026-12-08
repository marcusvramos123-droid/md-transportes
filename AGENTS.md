# MD Transportes

## Escopo e autorização

- Fases 00 a 05 têm escopo exclusivamente local. A Fase 06 e qualquer migração externa dependem de autorização expressa.
- Trabalhe com arquivos locais e dados sintéticos. Mantenha produção, deploy e credenciais fora das verificações.
- Em fases posteriores, execute apenas as mudanças autorizadas. Preserve identidade visual, tecnologias, rotas, dados existentes e os fluxos de cotação, WhatsApp, gestão e equipe.
- Consulte [ANALYSIS.md](ANALYSIS.md) para a baseline e [ROADMAP.md](ROADMAP.md) para os critérios de aceitação.

## Entradas e contratos

- `index.html` é o site público. `app.html`, `gestao.html` e `equipe.html` são as três PWAs. `admin.html` também edita cotações e configuração.
- Preserve as entradas HTML na raiz. Use `pages/` para orquestração, `components/` para comportamento reutilizável, `services/` para contratos com Firebase e APIs, `utils/` para utilitários e `styles/` para CSS das páginas. Tailwind é compilado no build.
- Mudanças de payload, coleção, estado ou consulta precisam considerar todos os consumidores e `firestore.rules`. O dia operacional é o de Manaus.
- A autorização administrativa exige token Firebase com `mdAdmin: true` e e-mail verificado. Functions conferem também o usuário atual pelo UID. Flags locais servem à navegação. Consulte [MIGRATION.md](MIGRATION.md) antes de qualquer alteração de acesso.
- Preserve o vínculo entre `cotacoes/{id}`, `ordens/{id}` e `entregas/{chave}`. Ordens, progresso e eventos vinculados são gravados na Function transacional. Use revisões e identificadores de operação ao alterar o fluxo.
- Trate o token de acompanhamento como uma credencial. Mantenha o token fora de logs, URLs enviadas ao servidor, analytics e registros do Firestore.
- Preserve o fallback para WhatsApp e os fluxos de câmera, conferência de nota, ponto e entrega. Mudanças em `sw.js` ou no build precisam contemplar atualização de instalações existentes.

## Verificação segura

- Use `npm run lint` para os módulos públicos, `npm run check` para sintaxe e integridade de assets e `npm run build` para gerar `_site`.
- Use `npm test` para regras, Auth e Functions em `demo-md-transportes`, com App Check e envio Web Push simulados. Consulte [TESTING.md](TESTING.md) para preparação e verificações.
- Use `npm run test:browser` para os fluxos das páginas com SDK simulado e `npm run test:browser:sdk` para verificar o SDK Firebase real com o projeto demo. Sirva o artefato pelo harness de loopback com bloqueio de rede. Evite apontar navegadores de teste para a configuração padrão dos clientes.
- O snapshot histórico inclui um script de segurança que tentava gravar remotamente. Nunca execute esse script nem restaure o workflow antigo como parte de um teste.
- Relate versões, resultados, cobertura e limitações sem imprimir tokens, chaves ou dados pessoais. Preserve permissões privadas de backups e exportações.

- Mantenha tarifas e aprovações no backend. Preserve as versões de tarifa e os dados de cálculo em centavos. Use tarifas sintéticas nas verificações.
- A fila do MD Equipe mantém as evidências no IndexedDB do navegador até a confirmação. Preserve a identidade da operação e a geração da atribuição. O comprovante PDF passa pela autorização do backend.
- Mantenha a agenda externa e o adaptador de objetos desativados nos testes. Simule envio e armazenamento em memória.
