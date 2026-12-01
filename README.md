# MD Transportes — site, aplicativos e painel

Site institucional, app dos clientes, app do dono (MD Gestão) e painel da **MD Transportes** (Manaus/AM).
Publicado automaticamente pela Netlify a cada mudança neste repositório.

| Endereço | O que é |
|---|---|
| `/` | Site institucional |
| `/app.html` | App dos clientes (iPhone e Android) |
| `/gestao.html` | MD Gestão, app do dono |
| `/admin.html` | Painel no computador |

Banco de dados: Firebase (projeto `md-transportes-d36e1`). Regras de segurança em `firestore.rules`,
publicadas pelo console do Firebase (Firestore Database → Regras).

Passo a passo completo: [LEIA-ME.md](LEIA-ME.md).

**Ao mudar o app:** aumente a `VERSAO` no começo de `sw.js` para os celulares pegarem a versão nova.
