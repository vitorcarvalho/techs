# 07 — API e clientes (web agora, telemóvel depois)

Regra desta fase: **a app web não tem lógica de negócio.** Quem pode fazer o quê, que estados existem, o que falta para publicar, como se transfere um vídeo — tudo isso vive num serviço de API. A app web só mostra ecrãs, guarda o estado dos formulários e fala com a API. Uma app de telemóvel, mais tarde, é outro cliente da mesma API e reutiliza o mesmo código de acesso a ela.

Ler antes de [`02-vm-e-infra.md`](02-vm-e-infra.md): este ficheiro decide que serviços existem.

---

## 1. Onde vive cada coisa

| Responsabilidade | Onde | Nunca em |
| --- | --- | --- |
| Regras de permissão (`canManage`, `canPlay`…) | `packages/core` (usado pela API e pelo worker) | web, app móvel |
| Estados do vídeo e transições (upload, processamento, transferência) | `packages/core` + transacções em `packages/db` | web, app móvel |
| Campos obrigatórios para público, limites, validação de negócio | `packages/core` | web, app móvel |
| Acesso à base de dados | `packages/db` (só API e worker) | web, app móvel |
| Forma dos pedidos e respostas (esquemas `zod`, tipos, códigos de erro) | `packages/contracts` | — (partilhado por todos) |
| Chamar a API, sessão, upload tus, polling | `packages/client` | — (partilhado por web e app móvel) |
| Textos visíveis ("A processar", mensagens de erro) | `packages/client/i18n` | API (devolve códigos, não frases) |
| Ecrãs, navegação, formulários, player, arrastar ficheiros | `apps/web` (e mais tarde `apps/mobile`) | API |
| Transcodificação, limpeza, expiração de transferências | `apps/worker` | API, web |

**Teste rápido para saber se algo é lógica de negócio:** se a app móvel tivesse de fazer o mesmo cálculo, então pertence à API (ou a `core`), não ao ecrã.

## 2. BFF separado? Não na alfa

A API desta fase **já é desenhada para os ecrãs** (respostas com a forma que o ecrã precisa, capacidades por vídeo, estados prontos a mostrar). Isso é o papel de um BFF. Um segundo serviço só para a web, à frente da API, duplicaria rotas sem ganho enquanto só há um tipo de cliente e uma equipa.

Separar em "núcleo + BFF por cliente" quando acontecer uma destas:

- a app móvel precisar de respostas muito diferentes das da web (por exemplo, agregar três ecrãs num pedido para poupar rede);
- aparecer um cliente de terceiros (escola, festival) a integrar com a plataforma;
- a API pública precisar de regras de versão mais rígidas do que os clientes próprios.

Como a lógica está em `packages/core` e não nas rotas, essa separação é mover rotas, não reescrever regras.

## 3. Serviços e pacotes

```text
cinestream-alfa/
├── apps/
│   ├── api/       # Fastify + TypeScript; única porta de entrada para dados (/api/v1)
│   ├── web/       # Next.js; só UI. Sem acesso à base de dados nem ao disco de media
│   └── worker/    # Node + FFmpeg; usa core e db
├── packages/
│   ├── contracts/ # zod: pedidos, respostas, enums, códigos de erro. Sem dependências de Node
│   ├── client/    # SDK: fetch tipado, hooks TanStack Query, upload tus, i18n. Sem DOM obrigatório
│   ├── core/      # regras de negócio puras (sem I/O): permissões, transições, validação de publicação, cartão SVG
│   └── db/        # postgres.js, migrações, seed, queries e transacções
└── (mais tarde) apps/mobile/  # Expo / React Native: reutiliza contracts + client
```

**Quem pode importar o quê** (verificar no CI com `dependency-cruiser` ou `eslint no-restricted-imports`):

| Pacote | Pode importar | Não pode importar |
| --- | --- | --- |
| `apps/web`, `apps/mobile` | `contracts`, `client` | `core`, `db`, `node:fs`, `postgres` |
| `packages/client` | `contracts` | `core`, `db`, `next/*`, `react-dom` |
| `apps/api` | `contracts`, `core`, `db` | `client`, `apps/web` |
| `apps/worker` | `contracts`, `core`, `db` | `client`, `apps/web` |
| `packages/core` | `contracts` | `db`, qualquer I/O |
| `packages/db` | `contracts`, `core` | `client` |

`packages/client` não usa nada exclusivo do browser no núcleo: `fetch` existe em React Native, e o armazenamento do token e do URL do upload é injectado (`localStorage` na web, `expo-secure-store` no telemóvel).

**Gestor de pacotes:** npm workspaces (ou pnpm). Um `tsconfig` base partilhado.

## 4. O contrato

- Prefixo **`/api/v1`**. Uma app móvel instalada não se actualiza ao mesmo tempo que o servidor; mudanças incompatíveis passam a `/api/v2` e a `v1` mantém-se enquanto houver versões da app a usá-la.
- Os esquemas `zod` de `packages/contracts` são a fonte de verdade. A API usa-os para validar (`fastify-type-provider-zod`) e gera **OpenAPI** em `/api/v1/openapi.json` (`@fastify/swagger`). O `client` usa os mesmos tipos, por isso uma mudança no contrato parte a compilação da web antes de partir em produção.
- Erros sempre `{ "error": { "code": "...", "message": "...", "fields"?: {...} } }`. Os `code` são estáveis e enumerados em `contracts` (`transfer_pending`, `publish_requirements_missing`, `not_found`…). O `message` é só para logs e diagnóstico; o cliente mostra o texto de `i18n` correspondente ao `code`.
- Datas em ISO 8601 UTC; durações em milissegundos; idiomas BCP 47; países ISO 3166-1 alfa-2.
- Nunca devolver UUIDs internos nas rotas públicas, excepto dentro de URLs de media que a própria API constrói.

## 5. Respostas desenhadas para os ecrãs

### 5.1 Capacidades em vez de regras no cliente

Cada vídeo devolvido ao Studio traz o que o utilizador **pode fazer agora** e porquê não pode o resto. O cliente desactiva botões e mostra o motivo; não decide nada.

```json
{
  "publicId": "aZ3kP9qL0xT",
  "title": "O Último Eléctrico",
  "status": "ready",
  "visibility": "private",
  "owner": { "type": "user", "handle": "aluno", "displayName": "Aluno Teste" },
  "transfer": null,
  "processingPct": null,
  "capabilities": {
    "edit":             { "allowed": true },
    "setVisibility":    { "allowed": true, "options": ["private", "unlisted", "public"] },
    "transfer":         { "allowed": true },
    "downloadOriginal": { "allowed": true },
    "delete":           { "allowed": true },
    "retry":            { "allowed": false, "reason": "not_failed" }
  },
  "publishRequirements": { "met": false, "missing": ["credits.director", "audioLangs"] },
  "media": {
    "manifestUrl": "/media/hls/6f1c…/master.m3u8",
    "cardUrl": "/api/v1/assets/aZ3kP9qL0xT/card.svg",
    "originalUrl": "/media/originals/6f1c…/curta_final_v3.mov"
  }
}
```

- `capabilities` é calculado em `core` com as mesmas funções que a API usa para aceitar ou recusar o pedido. Não há duas versões da regra.
- `reason` é um código (`transfer_pending`, `not_owner_role`, `not_failed`…) com texto em `i18n`.
- `publishRequirements` permite ao formulário marcar os campos que faltam **antes** de o utilizador tentar publicar. A API continua a recusar com `422` se alguém tentar na mesma.

### 5.2 Estado de reprodução decidido pela API

`GET /api/v1/assets/{publicId}` devolve `playback.state`, e o ecrã só escolhe o que desenhar:

| `playback.state` | O ecrã mostra |
| --- | --- |
| `playable` | Player com `media.manifestUrl` e cartão como poster |
| `processing` | Cartão + "A processar" (só quem gere chega a ver isto) |
| `failed` | Cartão + motivo (só quem gere) |
| `unavailable` | "Este vídeo está temporariamente indisponível" (transferência pendente) |

Sem permissão para ver um privado: `404`, igual a um vídeo que não existe.

### 5.3 URLs construídos pela API

O cliente **nunca** monta caminhos de media nem de upload. Recebe-os:

- `POST /api/v1/studio/assets` devolve `upload: { endpoint: "/files/", metadata: { assetId, filename } }`;
- respostas de vídeo trazem `media.manifestUrl`, `media.cardUrl`, `media.originalUrl` (só quando a capacidade correspondente existe).

Assim, a passagem para object storage, CDN ou URLs assinados (ver §7) muda só a API.

### 5.4 Listas

Listas (`/assets`, `/studio/assets`, `/studio/transfers`) devolvem `{ items, nextCursor }` com paginação por cursor (estável em scroll infinito, que é o padrão no telemóvel). Cada item já traz o necessário para a linha ou cartão do ecrã, incluindo `capabilities` no Studio, para não haver um pedido por linha.

## 6. Autenticação para dois tipos de cliente

Uma só tabela de sessões, dois transportes:

| Cliente | Login | Pedidos seguintes |
| --- | --- | --- |
| Web | `POST /api/v1/auth/login { email, password }` → cookie `cs_session` (`HttpOnly`, `SameSite=Lax`) | Cookie automático (mesmo host) |
| App móvel (depois) | `POST /api/v1/auth/login { email, password, client: "mobile" }` → `{ token }` no corpo | `Authorization: Bearer <token>` |

- A API resolve a sessão por ordem: `Authorization: Bearer`, depois cookie. O resto do código só vê um `viewer`.
- A verificação de `Origin` (protecção contra pedidos de outros sites) aplica-se só a pedidos autenticados por cookie. Pedidos com `Bearer` não precisam dela.
- `sessions.client` guarda `web` ou `mobile` (para listar e terminar sessões por dispositivo mais tarde).
- O tusd reenvia `Cookie` **e** `Authorization` nos hooks; o `forward_auth` do Caddy também. Assim o upload e a reprodução funcionam com os dois transportes sem rotas novas.

## 7. Media no telemóvel (preparado, não feito)

- **Upload:** `tus-js-client` funciona em React Native; o endpoint e os metadados vêm da API (§5.3). Nada muda no servidor.
- **Reprodução:** os players nativos (AVPlayer, ExoPlayer via `expo-video`) não garantem envio de cookies nem de cabeçalhos em todos os pedidos de segmentos. Quando houver app, a API passa a devolver um `manifestUrl` com um token curto **no caminho**, por exemplo `/media/t/{token}/hls/{id}/master.m3u8`; os segmentos herdam o prefixo porque os caminhos no manifesto são relativos. O `forward_auth` valida o token em vez da sessão. Como o cliente nunca monta o URL, a web não muda.
- **Cartão:** React Native não mostra SVG em `<Image>` sem biblioteca extra. Na altura, `cardUrl` passa a apontar para PNG (conversão com `resvg`, já prevista depois da alfa).

## 8. O que fica na app web

- Páginas e navegação (App Router), componentes, estilos.
- Estado dos formulários e gravação por campo, chamando o `client`.
- A zona de upload (tus-js-client) configurada com o que a API devolve.
- O player (hls.js / HLS nativo) com o `manifestUrl` recebido.
- Validação de formato no formulário (comprimentos, campos vazios) com os mesmos esquemas de `contracts`, só para dar resposta imediata. A decisão é sempre da API.

**Não fazer na web:** route handlers `/api`, server actions que escrevem dados, imports de `core` ou `db`, `if (asset.status === …)` para decidir permissões, construir URLs de media.

**Busca de dados:** do lado do browser, com os hooks de `client` (TanStack Query). É o mesmo padrão que a app móvel vai usar. Renderização no servidor fica para quando as páginas públicas precisarem de pré-visualização em redes sociais; nessa altura o servidor Next.js chama a mesma API (`http://api:4000/api/v1`, reenviando o cookie) através do mesmo `client`.

## 9. O que a app móvel reutiliza

| Peça | Reutilização |
| --- | --- |
| API, regras, base de dados, worker | Total (nada novo no servidor, excepto o token de media do §7) |
| `contracts` (tipos e validação) | Total |
| `client` (chamadas, hooks, polling, upload tus, i18n) | Total; muda o armazenamento injectado |
| Ecrãs e componentes | Não (React Native tem componentes próprios); a estrutura dos ecrãs e os estados são os mesmos |
| Player e upload | Biblioteca diferente, mesma configuração vinda da API |

## 10. Testes que protegem a separação

- **Testes de API** (Vitest + `fastify.inject`, base de dados real em contentor): cada regra do [`06`](06-plano-de-implementacao.md) §4 é testada contra a API, sem browser. Se os testes de aceitação passam só pela API, a regra não está escondida na web.
- **Testes de `core`:** funções puras, sem base de dados (permissões, transições, requisitos de publicação, capacidades).
- **Regra de imports no CI** (§3): falha se `apps/web` importar `core` ou `db`.
- **Contrato:** o CI gera `openapi.json` e falha se mudar sem mudar também a versão, ou sem o `client` compilar.
