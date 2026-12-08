# Camada de produção da V2

O pacote V2 é desenvolvido para rodar só com emuladores. Esta pasta transforma o artefato gerado (`_site`) no site de verdade, sem alterar os fontes de desenvolvimento.

## O que o build faz

`netlify.toml` → `npm run build && node producao/aplicar.mjs _site`

1. Troca `firebase-config.js` (projeto real + App Check), `analytics.js`, `robots.txt` e `sitemap.xml` pelas versões desta pasta.
2. Troca links simulados (`/simular/...`) por WhatsApp, telefone, e-mail, Google Maps e Nominatim reais.
3. Troca dados sintéticos (CNPJ, telefone, endereço e domínio da equipe) pelos dados da MD Transportes.
4. Aplica a CSP de produção em todas as páginas.
5. Muda o service worker para `md-app-v30+` e passa a limpar todos os caches `md-app-*` antigos, incluindo os da V1.
6. Acrescenta no site o endereço canônico, a prévia de link e os dados estruturados.
7. **Falha o build** se algum padrão esperado sumir ou se sobrar qualquer resíduo DEV (`127.0.0.1`, `/simular/`, `example.test`, dados sintéticos…).

Quando chegar uma fase nova, copie os fontes novos por cima e rode `npm run build && node producao/aplicar.mjs _site`. Se falhar, a mensagem diz qual troca precisa ser ajustada.

## Backend (Functions)

`netlify/functions/_comum.mjs` ganhou o modo `MD_BACKEND_MODE=live`, aceito só para o projeto `md-transportes-d36e1`. Nesse modo, o backend:
- usa a conta de serviço guardada no cofre da Netlify;
- verifica o App Check de verdade;
- usa o mesmo par de chaves de push que a V1 já guardou, para os celulares já inscritos continuarem recebendo os alertas.

## Variáveis no cofre da Netlify (Site configuration → Environment variables, só no escopo Functions)

| Variável | Valor |
|---|---|
| `MD_BACKEND_MODE` | `live` |
| `MD_FIREBASE_PROJECT` | `md-transportes-d36e1` |
| `MD_PUBLIC_ORIGIN` | `https://SEU-DOMINIO,https://www.SEU-DOMINIO,https://bright-klepon-70c3d3.netlify.app` (lista separada por vírgula: domínio próprio + endereço antigo, para os apps já instalados) |
| `MD_FIREBASE_APP_ID` | `1:888788545624:web:823219691e24e0b08a1a2d` |
| `MD_VAPID_SUBJECT` | `mailto:marcusvramos321@gmail.com` |
| `MD_SA_CLIENT_EMAIL` | e-mail da conta de serviço (Firebase → Configurações → Contas de serviço) |
| `MD_SA_PRIVATE_KEY` | chave privada da conta de serviço — **segredo, só a pessoa dona da conta cola** |

Use `MD_SERVICE_ACCOUNT_JSON` (o JSON inteiro) no lugar das duas últimas, se couber no limite de tamanho das variáveis. As variáveis `MD_VAPID_PUBLIC` e `MD_VAPID_PRIVATE` são opcionais: sem elas, o backend usa o par de chaves já guardado.

## Antes de publicar (ordem)

1. Dar a claim `mdAdmin: true` ao dono e confirmar o e-mail verificado (veja `MIGRATION.md`). **Sem isso, as regras novas tiram o dono do MD Gestão.**
2. Publicar os índices do `firestore.indexes.json` e esperar que fiquem prontos.
3. Criar a política de TTL em `_rastreioLimites`, no campo `expiraEm`.
4. Fazer um backup completo do Firestore.
5. Publicar regras, Functions e site juntos, e testar em iPhone e Android.

## Domínio próprio

O endereço principal vem da Netlify (variável `URL` no build). Ao trocar o domínio principal, canonical, sitemap e robots acompanham sozinhos. Também é preciso acrescentar o domínio em três lugares: Firebase Authentication (Domínios autorizados), chave reCAPTCHA Enterprise do App Check (Domínios) e `MD_PUBLIC_ORIGIN`.
