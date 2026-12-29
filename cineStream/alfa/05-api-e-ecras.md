# 05 — API e ecrãs

Rotas do serviço **API** (`apps/api`, Fastify) e páginas da **app web** (`apps/web`, Next.js). A app web não tem rotas `/api` próprias: todas as páginas obtêm dados através de `packages/client`, que chama estas rotas. Separação e regras em [`07-api-e-clientes.md`](07-api-e-clientes.md). JSON em todas as rotas, excepto o cartão SVG. As permissões são as de [`03-dados.md`](03-dados.md) §3.

---

## 1. Convenções

- **Prefixo e versão:** `/api/v1`. Esquemas de pedido e resposta em `packages/contracts`; OpenAPI em `/api/v1/openapi.json`.
- **Sessão (web):** cookie `cs_session` (token aleatório de 32 bytes, base64url), `HttpOnly`, `SameSite=Lax`, `Path=/`, 30 dias. Na base de dados guarda-se só o `sha256` do token. Sem `Secure` na alfa (HTTP na LAN); ligar quando houver HTTPS.
- **Sessão (app móvel, depois):** `POST /api/v1/auth/login` com `client: "mobile"` devolve `{ token }` no corpo; pedidos seguintes com `Authorization: Bearer`. Já suportado na alfa, para os testes de API não dependerem de cookies.
- **Protecção contra pedidos de outros sites:** pedidos autenticados por cookie que alteram dados exigem `Content-Type: application/json` e um `Origin` cujo host seja igual ao host do pedido (`X-Forwarded-Host` ou `Host`). Assim funciona pelo IP, por um nome Tailscale ou por um domínio, sem configurar o endereço público. Com `SameSite=Lax` isto chega na alfa. Pedidos com `Bearer` estão isentos.
- **Palavras-passe:** argon2id (`@node-rs/argon2`), mínimo 8 caracteres.
- **Erros:** `{ "error": { "code": "transfer_pending", "message": "…", "fields"?: { … } } }` com o código HTTP adequado (400, 401, 403, 404, 409, 422). Os `code` são enumerados em `contracts`; o texto mostrado ao utilizador vem de `packages/client/i18n`, não do `message`.
- **Capacidades:** respostas de vídeo do Studio (e `GET /api/v1/assets/{publicId}` quando quem pede gere o vídeo) incluem `capabilities`, `publishRequirements` e `media` (ver `07` §5). Os ecrãs não calculam permissões.
- **Listas:** `{ items, nextCursor }`, paginação por cursor (`?cursor=&limit=`, 24 por omissão).
- **Identificadores nos URLs:** sempre o `publicId` (11 caracteres). O UUID interno só aparece dentro dos URLs de media que a API constrói.
- **Validação:** `zod` em todas as entradas, com os esquemas de `contracts`.

## 2. Rotas da API

### Autenticação

| Método e caminho | Corpo / parâmetros | Resposta | Notas |
| --- | --- | --- | --- |
| `POST /api/v1/auth/signup` | `email, handle, displayName, password, kind: 'student' \| 'institution'`, e se `institution`: `org: { name, slug, institutionId?, country }` | `201 { user, org? }` + cookie | Cria a pessoa; se `institution`, cria a organização com ela como `owner` |
| `POST /api/v1/auth/login` | `email, password, client?: 'web' \| 'mobile'` | `200 { user }` + cookie (web) ou `200 { user, token }` (mobile) | Mensagem genérica em caso de erro |
| `POST /api/v1/auth/logout` | — | `204` | Apaga a sessão (cookie ou bearer) |
| `GET /api/v1/me` | — | `{ user, orgs: [{ slug, name, role }], publishAs: [...], pendingIncomingTransfers }` ou `401` | `publishAs` já traz as opções do seletor "Publicar como"; o contador alimenta o menu do Studio |

### Instituições e organizações

| Método e caminho | Notas |
| --- | --- |
| `GET /api/v1/institutions?q=` | Lista para o seletor (nome, país) |
| `POST /api/v1/orgs` | `{ name, slug, institutionId?, country }` → cria; quem cria fica `owner` |
| `GET /api/v1/orgs/{slug}` | Dados públicos + vídeos públicos da organização |
| `GET /api/v1/orgs/{slug}/members` | Só membros |
| `POST /api/v1/orgs/{slug}/members` | `{ handle, role }` — só `owner`/`admin`; só `owner` cria `owner` |
| `PATCH /api/v1/orgs/{slug}/members/{handle}` | `{ role }` |
| `DELETE /api/v1/orgs/{slug}/members/{handle}` | Não deixar a organização sem nenhum `owner` |

### Vídeos — público

| Método e caminho | Notas |
| --- | --- |
| `GET /api/v1/assets?q=&institution=&country=&lang=&scope=&cursor=` | Só listados (`isListed`). Itens prontos para o cartão da grelha (`cardUrl`, título, realização, ano, duração) |
| `GET /api/v1/assets/{publicId}` | Metadados se `canPlay` ou `canSeeInStudio`; senão `404`. Inclui `playback.state` (`playable`, `processing`, `failed`, `unavailable`) e `media` (ver `07` §5.2) |
| `GET /api/v1/assets/{publicId}/card.svg` | Cartão (ver `04` §6) |
| `GET /api/v1/users/{handle}` | Perfil público + vídeos públicos onde a pessoa é dona |

### Vídeos — Studio

| Método e caminho | Corpo | Notas |
| --- | --- | --- |
| `POST /api/v1/studio/assets` | `{ filename, size, owner: { type: 'user' } \| { type: 'org', slug } }` | Cria em `uploading`; devolve `{ asset, upload }` (ver `04` §2.1) |
| `GET /api/v1/studio/assets` | — | Os meus + das minhas organizações, com estado, visibilidade, dono, transferência pendente e `capabilities` por linha |
| `GET /api/v1/studio/assets/{publicId}` | — | Tudo, incluindo técnicos, `errorMessage`, `processingPct`, transferência pendente, `capabilities`, `publishRequirements`, `media`. Polling a cada 3–5 s enquanto `uploading`/`processing` (o intervalo está no hook de `client`) |
| `PATCH /api/v1/studio/assets/{publicId}` | Qualquer subconjunto de: `title, synopsis, scope, productionYear, institutionId, institutionText, country, course, academicYear, supervisor, credits[], audioLangs[], subtitleLangs[], visibility` | `canManage`. `409 transfer_pending` se bloqueado. `422 publish_requirements_missing` (com `fields`) se `visibility = 'public'` e faltarem obrigatórios (ver `01` §5). `credits` e langs substituem a lista inteira. Devolve o vídeo actualizado (com `capabilities` e `publishRequirements` recalculados) |
| `POST /api/v1/studio/assets/{publicId}/retry` | — | Só se `failed`: volta a `processing` e cria job |
| `DELETE /api/v1/studio/assets/{publicId}` | — | Ver `04` §7 |

### Transferências

| Método e caminho | Corpo | Notas |
| --- | --- | --- |
| `POST /api/v1/studio/assets/{publicId}/transfer` | `{ to: { type: 'user', handle } \| { type: 'org', slug } }` | `canManage`; `409` se já há pendente ou se o destino é o dono actual |
| `GET /api/v1/studio/transfers` | — | `{ incoming: [...], outgoing: [...] }` — recebidas (para mim ou organizações onde sou `owner`/`admin`) e enviadas |
| `POST /api/v1/studio/transfers/{id}/accept` | — | `canDecideTransfer` |
| `POST /api/v1/studio/transfers/{id}/reject` | — | `canDecideTransfer` |
| `POST /api/v1/studio/transfers/{id}/cancel` | — | `canCancelTransfer` |

### Internas (fora de `/api/v1`, bloqueadas no Caddy)

| Método e caminho | Quem chama |
| --- | --- |
| `POST /internal/hooks/tusd` | tusd |
| `GET /internal/media/authorize` | Caddy (`forward_auth`) |

### Administração

| Método e caminho | Notas |
| --- | --- |
| `GET /api/v1/admin/overview` | Só `is_root`. Contagens, últimos uploads, jobs falhados, espaço em disco (`statfs` de `MEDIA_ROOT`) |
| `POST /api/v1/admin/users/{handle}/password` | Só `is_root`. Repõe a palavra-passe (não há email na alfa) |

## 3. Páginas

Todas as páginas são da app web e obtêm dados com os hooks de `packages/client`. Botões activos ou desactivados (e o motivo) vêm de `capabilities`; mensagens vêm de `i18n` a partir dos códigos da API.

### Públicas

| Rota | Conteúdo |
| --- | --- |
| `/` | Grelha de cartões dos públicos mais recentes; filtros por instituição, país, idioma, âmbito |
| `/search?q=` | Mesma grelha, resultado da pesquisa |
| `/v/{publicId}` | Conforme `playback.state`: player (cartão como poster), título, créditos, sinopse, instituição, país, idiomas, âmbito, ano, duração. Link para o portefólio do dono. Botão "Gerir" se a resposta trouxer `capabilities.edit.allowed` |
| `/@{handle}` | Portefólio público da pessoa: nome, vídeos públicos onde é dona |
| `/o/{slug}` | Página da organização: nome, instituição, país, vídeos públicos |
| `/login`, `/signup` | Registo com a escolha "Sou estudante ou criador" / "Represento uma instituição" |

### Studio (com sessão)

| Rota | Conteúdo |
| --- | --- |
| `/studio` | Lista de vídeos (ver abaixo) + zona de arrastar ficheiros + botão "Carregar vídeo" |
| `/studio/v/{publicId}` | Formulário de detalhes, estado, player quando pronto, acções |
| `/studio/transfers` | Pedidos recebidos e enviados |
| `/studio/orgs` | As minhas organizações; criar organização |
| `/studio/orgs/{slug}` | Membros e papéis (só `owner`/`admin` editam) |
| `/admin` | Só `root`: utilizadores, organizações, vídeos, jobs falhados, disco |

## 4. Fluxos de ecrã

### 4.1 Carregar (o fluxo central)

1. Em `/studio`, a pessoa arrasta um ficheiro (ou carrega no botão).
2. Se `GET /api/v1/me` devolver mais de uma opção em `publishAs`, aparece um pequeno seletor "Publicar como: Eu / Escola de Teste". Por omissão, "Eu".
3. `POST /api/v1/studio/assets` → navegação imediata para `/studio/v/{publicId}`.
4. O upload continua nessa página. No topo:

```text
┌────────────────────────────────────────────────────────────┐
│ ▓▓▓▓▓▓▓▓▓▓░░░░░░░░░░  A carregar 47% · 2,1 de 4,5 GB        │
└────────────────────────────────────────────────────────────┘
```

5. Por baixo, já editável (os campos em falta para publicar vêm marcados a partir de `publishRequirements.missing`): título (pré-preenchido), sinopse, âmbito, ano, instituição, país, curso/ano lectivo/orientador, créditos (lista com função + nome, botão "+"), idiomas de áudio e de legendas, visibilidade (Privado / Não listado / Público). Guardar automaticamente ao sair de cada campo (`PATCH`), com indicação "Guardado".
6. Upload termina → barra passa a "A processar" (ou "A processar 37%").
7. Processamento termina → barra passa a "Pronto", aparece o player no lado direito e o link `/v/{publicId}` com botão "Copiar".
8. Se a visibilidade já era "Público", o vídeo aparece na página inicial nesse momento.
9. Se falhar: "Falhou: {motivo}" e botões "Tentar outra vez" e "Apagar".

**Fechar o separador a meio do upload:** a lista do Studio mostra o vídeo com "Upload interrompido — largue o mesmo ficheiro para continuar".

### 4.2 Lista do Studio

```text
Cartão  Título                 Estado      Visibilidade   Dono             Data        Duração
[▣]     O Último Eléctrico     Pronto      Público        Eu               21/10/2026  12:41
[▣]     Exercício 3            A processar Privado        Escola de Teste  21/10/2026  —
[▣]     Teste câmara           Pronto      Não listado    Eu               20/10/2026  03:12   ⇄ pendente
```

Acções por linha (menu): Editar · Ver · Copiar link · Descarregar original · Transferir · Apagar. Cada uma corresponde a uma entrada de `capabilities`; as que vêm com `allowed: false` ficam desactivadas com o texto do `reason` ao passar o rato (por exemplo, `transfer_pending` → "Transferência pendente").

### 4.3 Transferir

1. No formulário do vídeo, "Transferir propriedade".
2. Diálogo: escolher **pessoa** (escrever handle, com sugestões) ou **organização** (escrever endereço curto, com sugestões).
3. Aviso explícito antes de confirmar:

> Enquanto o pedido estiver pendente, este vídeo não pode ser visto por ninguém, nem por si. Se for aceite, deixa de o gerir e o vídeo fica privado para o novo dono. Se for recusado ou expirar em 14 dias, volta ao estado actual.

4. Confirmar → o vídeo mostra a etiqueta "Transferência pendente para @escola-teste" e o botão "Cancelar pedido".
5. Do outro lado, `/studio/transfers` mostra o pedido com o cartão, título, quem pede e data limite, e os botões "Aceitar" e "Recusar". Um contador no menu do Studio indica pedidos recebidos.
6. Aceite → o vídeo aparece no Studio do novo dono, privado.

### 4.4 Registo como instituição

1. `/signup` → escolha "Represento uma instituição".
2. Campos da pessoa (nome, email, handle, palavra-passe) + campos da organização (nome, endereço curto, instituição da lista ou "Outra", país).
3. Resultado: pessoa criada, organização criada, pessoa `owner`. Entra em `/studio` com o seletor "Publicar como" já a mostrar a organização.

## 5. Estado vazio, carregamento e erros

| Situação | O que aparece |
| --- | --- |
| Página inicial sem vídeos públicos | "Ainda não há vídeos públicos." e, se tiver sessão, "Carregar o primeiro" |
| Studio vazio | Zona grande de arrastar ficheiros e uma frase: "Os vídeos carregados ficam privados até escolher outra visibilidade." |
| Pesquisa sem resultados | "Sem resultados para '…'." e sugestão de limpar filtros |
| Player com erro fatal | Mensagem e botão "Tentar outra vez" |
| Sessão expirada no Studio | Redirecção para `/login?next=…` |
| Carregamentos | Esqueletos de cartões nas grelhas; nunca página em branco |
| Erro ao carregar uma secção | Erro só nessa secção (não na página inteira), com "Tentar outra vez"; na página de vídeo, também "Ir para o início" |
| Vídeo inexistente ou sem acesso | "Este vídeo não existe ou não está disponível." + "Ir para o início" (a API devolve 404 nos dois casos) |

## 6. Regras de UX/UI aplicadas

Resumo, para a alfa, da secção "UI/UX" do [briefing](../briefing.md#uiux) e das notas originais de boas práticas. Os componentes base estão em `apps/web/src/components/ui.tsx`.

| Regra | Como se aplica na alfa |
| --- | --- |
| Tempo até ao play é o KPI | `/v/{id}` mostra o player primeiro, com o cartão como poster. Sem passos antes do play para vídeos públicos ou não listados; o login só é pedido no Studio |
| Um CTA claro por ecrã | Botão principal amarelo (Carregar vídeo, Guardar, Aceitar); os restantes com contorno |
| A imagem domina | Cartões 16:9 com título e 1–2 linhas de metadados; sem texto extra nem overlays ruidosos |
| Fallback de imagem | Se o cartão falhar, aparece um bloco neutro; a grelha não fica com buracos |
| Hierarquia sem excesso | Detalhe: título, realização, ano, duração, sinopse curta; créditos completos e dados escolares numa secção abaixo |
| Pesquisa acessível | Atalho no menu; o campo abre já focado; o estado vazio sugere limpar filtros |
| Sistema de componentes | Botão, cartão, diálogo, aviso (toast), badge, barra de progresso, estado de erro, estado vazio, skeleton: um só de cada, usados em todas as vistas |
| Acessibilidade desde o início | Contraste ≥ 4.5:1; tipografia em `rem`; foco sempre visível; link "Saltar para o conteúdo"; labels ligadas aos campos; erros anunciados (`role="alert"`) com ícone e texto, não só cor; diálogos fecham com Esc e devolvem o foco; `aria-current` no menu; barra de progresso com `role="progressbar"` |
| Movimento e som | Sem autoplay nem som automático; animações desligadas com `prefers-reduced-motion` |
| Responsivo | Telemóvel (< 640px), tablet (640–1024px), desktop. Tudo em `rem` e grelhas fluidas; a grelha de vídeos passa a uma coluna no telemóvel; Studio e página do vídeo passam a uma coluna abaixo de ~900px (tablet ao alto) |
| Telemóvel e tablet | Alvos de toque ≥ 44px; menu numa linha que desliza; tabelas (Studio, transferências, membros, admin) viram cartões com etiqueta por campo; diálogos abrem como folha a partir de baixo; respeita o notch (`safe-area`); zoom permitido; teclado certo por campo (numérico no ano, sem maiúsculas nem autocorrecção em handles e endereços); hover desligado em ecrãs tácteis |
| Upload no telemóvel | "Carregar vídeo" abre a galeria ou os ficheiros (sem arrastar); o ecrã fica ligado durante o upload (Wake Lock, onde existe); aviso ao fechar o separador; se parar, escolher o mesmo ficheiro retoma |
| Player | Controlos nativos (fullscreen, gestos e Picture-in-Picture do sistema), `playsInline` no iOS, HLS nativo no Safari |
| Web | Hover discreto nos cartões; tudo navegável por teclado (Tab/Enter/Esc) |
| Fora da alfa | Rails personalizados, "continuar a ver", lista, legendas carregadas pelo dono, consentimento de analytics: entram quando houver histórico de visualização e analytics |
