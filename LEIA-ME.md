# MD Transportes — Site + Banco de Dados (Firebase)

## O que tem nesta pasta

| Arquivo | Para que serve |
|---|---|
| `index.html` | O site. Cada cotação enviada é salva no banco **e** abre o WhatsApp. |
| `app.html` | O **aplicativo** (iPhone e Android): serviços com detalhes, cotação em etapas, histórico e contato. |
| `manifest.webmanifest`, `sw.js`, `icons/` | Fazem o app poder ser instalado na tela do celular e abrir rápido. |
| `gestao.html` | **MD Gestão**, o app do dono no celular: recebe os pedidos na hora, com alerta, números do negócio e resposta pelo WhatsApp. |
| `manifest-gestao.webmanifest` | Faz o MD Gestão ser instalado como um app separado, com ícone próprio. |
| `admin.html` | Seu painel com login (versão para computador): ver cotações, mudar status, anotar, responder no WhatsApp, baixar planilha e editar telefone/horários/serviços do site. |
| `firebase-config.js` | Onde você cola os dados do seu projeto Firebase (passo 3). |
| `firestore.rules` | Regras de segurança do banco (passo 5). |

> Enquanto o `firebase-config.js` não for preenchido, o site continua funcionando normalmente, só pelo WhatsApp.

---

## Passo a passo (uns 15 minutos, tudo gratuito)

### 1. Criar o projeto no Firebase
1. Acesse **console.firebase.google.com** e entre com sua conta Google.
2. Clique em **Criar projeto** → nome: `md-transportes` → pode desativar o Google Analytics → **Criar**.

### 2. Criar o banco de dados (Firestore)
1. No menu: **Criação → Firestore Database → Criar banco de dados**.
2. Local: **southamerica-east1 (São Paulo)**.
3. Escolha **Iniciar no modo de produção** → **Criar**.

### 3. Pegar os dados de conexão
1. Clique na engrenagem ⚙️ → **Configurações do projeto**.
2. Em "Seus apps", clique no ícone **`</>`** (Web) → apelido: `site` → **Registrar app**.
3. Vai aparecer um bloco `const firebaseConfig = { apiKey: "...", ... }`.
4. Copie esses valores para o arquivo **`firebase-config.js`**, substituindo os de exemplo.

### 4. Criar seu login do painel
1. Menu: **Criação → Authentication → Vamos começar**.
2. Em "Método de login", ative **E-mail/senha** → Salvar.
3. Aba **Usuários → Adicionar usuário** → coloque seu e-mail e uma senha forte.

### 5. Publicar as regras de segurança
1. Abra o arquivo **`firestore.rules`** e troque `SEU-EMAIL@gmail.com` pelo e-mail do passo 4 (exatamente igual).
2. No Firebase: **Firestore Database → aba Regras** → apague tudo, cole o conteúdo do arquivo → **Publicar**.

Com isso: qualquer visitante só consegue **enviar** cotação; só você (logado) consegue **ver, editar e apagar**.

### 6. Colocar o site no ar
**Netlify (mais fácil):** acesse **app.netlify.com/drop** e arraste a pasta inteira `md-transportes`. Pronto, ele te dá um endereço `algo.netlify.app`.

**Vercel:** crie uma conta em vercel.com → **Add New → Project** → envie a pasta (ou conecte pelo GitHub) → Deploy.

### 7. Liberar o endereço no Firebase (importante para o login)
**Authentication → Configurações → Domínios autorizados → Adicionar domínio** → cole o endereço do site (ex.: `md-transportes.netlify.app`, sem `https://`). Se depois usar um domínio próprio (ex.: `mdtransportes.com.br`), adicione ele também.

### 8. Testar
1. Abra o site, faça uma cotação de teste.
2. Abra `seu-site/admin.html`, entre com o e-mail e senha do passo 4 — a cotação estará lá.
3. Na aba **Informações do site**, preencha o **e-mail de contato** (ele aparece no app) e clique em **Salvar alterações**.
4. Faça uma cotação de teste também pelo `app.html`.

---

---

## O aplicativo (iPhone e Android)

O app fica em **`seu-site/app.html`** (ex.: `md-transportes.netlify.app/app.html`) e usa o mesmo banco de dados: as cotações do app aparecem no painel com a etiqueta **App**, com todos os detalhes do serviço.

### Como o cliente instala (grátis, sem loja)
- **Android (Chrome):** abre o link → aparece o botão **Instalar** no app (ou menu ⋮ → *Instalar app*).
- **iPhone (Safari):** abre o link → **Compartilhar** → **Adicionar à Tela de Início**.

O ícone da MD aparece na tela do celular e o app abre em tela cheia, como qualquer aplicativo. Dica: divulgue o link `.../app.html` no WhatsApp Business, Instagram e cartões.

### Colocar na Google Play e na App Store (opcional)
1. Com o site já no ar, acesse **pwabuilder.com** e cole o endereço `https://seu-site/app.html`.
2. Clique em **Package for stores**:
   - **Android:** gera o pacote para a Google Play. Conta de desenvolvedor Google: **US$ 25 (pagamento único)**.
   - **iOS:** gera o projeto para a App Store. Precisa de conta Apple Developer (**US$ 99 por ano**) e de um Mac com Xcode para enviar (ou alguém que faça o envio por você).
3. Use o ícone `icons/icon-1024-lojas.png` no cadastro das lojas.

> A Apple às vezes recusa apps que são “só um site”. Este app tem cotação em etapas, histórico e funciona com internet fraca, o que ajuda, mas não há garantia de aprovação.

### Atualizar o app
Tudo que você muda no painel (telefone, e-mail, horários, textos dos serviços) aparece no app na hora. Se mudar o código do app, publique de novo e aumente a `VERSAO` no topo do arquivo `sw.js` (ex.: `md-app-v2`) para os celulares pegarem a versão nova.

---

---

## MD Gestão: o app do dono

Endereço: **`seu-site/gestao.html`** (ex.: `md-transportes.netlify.app/gestao.html`). Ele usa o mesmo login do painel (o e-mail que está no `firestore.rules`).

### Instalar no celular do dono
- **Android (Chrome):** abra o endereço → menu ⋮ → **Instalar app**.
- **iPhone (Safari):** abra o endereço → **Compartilhar** → **Adicionar à Tela de Início**. Abra pelo ícone novo (com o selo azul de gráfico).
- Entre com e-mail e senha e toque em **Ativar alerta de novo pedido**. Aceite as notificações quando o celular perguntar.

### O que ele faz
- **Início:** quantos pedidos esperam resposta, em andamento, recebidos hoje e concluídos no mês; pedidos por serviço nos últimos 30 dias; quanto vem do app e quanto vem do site.
- **Pedidos:** todos os pedidos ao vivo, com filtro por status e busca por nome, protocolo ou bairro.
- **Cada pedido:** todos os detalhes, botões de WhatsApp (mensagem pronta com o protocolo), ligar e e-mail, status com um toque e anotações internas.
- **Ajustes:** muda telefone, e-mail, endereço, horários e textos dos serviços do site e do app.
- **Protocolo único:** cada pedido recebe um número (ex.: `MD-K7Q2XM`) que aparece igual no WhatsApp do cliente, no app do cliente, no site e no MD Gestão.

### Sobre os alertas
- Com o MD Gestão **aberto ou minimizado há pouco tempo**, cada pedido novo toca um som, vibra e mostra um aviso; o ícone mostra quantos pedidos esperam resposta.
- Com o app **totalmente fechado**, o celular pode não avisar. Para notificação mesmo com o app fechado (como o WhatsApp faz), é preciso ativar o Firebase Cloud Messaging com uma Cloud Function, o que exige o plano **Blaze** do Firebase (pago por uso, com cota gratuita). Isso pode ser adicionado depois.
- Enquanto isso, o WhatsApp continua sendo o aviso garantido: todo pedido também abre o WhatsApp da MD com a mensagem pronta e o protocolo.

### Importante se você já publicou as regras antes
As regras do banco mudaram (agora aceitam o protocolo). Cole o `firestore.rules` atualizado de novo em **Firestore Database → Regras → Publicar**, senão os pedidos novos não serão salvos.

---

## Como fica o dia a dia
- **Cotação nova:** aparece no painel na hora (não precisa atualizar a página).
- **Status:** Nova → Em andamento → Concluída (ou Cancelada).
- **Responder:** botão verde abre o WhatsApp do cliente já com uma mensagem pronta (quando ele informou o número).
- **Planilha:** "Baixar planilha (CSV)" abre no Excel ou Google Planilhas.
- **Mudou horário ou telefone?** Edite em "Informações do site" e salve. O site atualiza sozinho.

## Observações
- O plano gratuito do Firebase (Spark) aguenta com folga o volume de um site institucional (50 mil leituras e 20 mil gravações por dia).
- O link do painel não aparece no site. Mesmo que alguém descubra, sem seu e-mail e senha não vê nada.
- Para trocar a senha, use "Esqueci minha senha" na tela de login.
- Se um dia aparecer spam de cotações falsas, dá para ativar o **App Check** (reCAPTCHA) no Firebase.
