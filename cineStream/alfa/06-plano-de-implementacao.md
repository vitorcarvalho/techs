# 06 — Plano de implementação

Ordem de construção, estrutura do repositório e testes para dar cada passo como feito. Cada marco termina com algo que se vê no browser.

---

## 1. Estrutura do repositório

Um repositório próprio (por exemplo `cinestream-alfa`), monorepo com npm workspaces, clonado na VM em `/opt/cinestream`. A divisão entre API, web e pacotes partilhados segue [`07-api-e-clientes.md`](07-api-e-clientes.md).

```text
cinestream-alfa/
├── compose.yaml
├── .env.example
├── package.json                 # workspaces: apps/*, packages/*
├── tsconfig.base.json
├── .dependency-cruiser.cjs      # regras de imports (07 §3); corre no CI
├── caddy/
│   └── Caddyfile
├── scripts/
│   ├── backup-db.sh
│   └── smoke-test.sh            # testes de aceitação por curl contra /api/v1 (ver §4)
├── packages/
│   ├── contracts/src/
│   │   ├── auth.ts, assets.ts, studio.ts, transfers.ts, orgs.ts   # esquemas zod de pedido/resposta
│   │   ├── capabilities.ts      # forma de capabilities e códigos de reason
│   │   └── errors.ts            # códigos de erro estáveis
│   ├── core/src/                # puro, sem I/O, 100% testável
│   │   ├── permissions.ts       # canManage, canPlay… (03 §3)
│   │   ├── capabilities.ts      # capabilitiesFor(asset, viewer) a partir de permissions
│   │   ├── publish-rules.ts     # requisitos para público (01 §5)
│   │   ├── transfers.ts         # transições permitidas
│   │   ├── ids.ts               # publicId base62
│   │   └── card-svg.ts          # gerador do cartão
│   ├── db/src/
│   │   ├── migrations/0001_init.sql
│   │   ├── migrate.ts, seed.ts  # root, aluno, escola-teste, instituições
│   │   ├── pool.ts              # postgres.js
│   │   └── repos/               # assets, users, orgs, transfers, jobs (queries e transacções do 03 §4)
│   └── client/src/
│       ├── http.ts              # fetch tipado com contracts; transporte cookie ou bearer
│       ├── api.ts               # api.auth.*, api.assets.*, api.studio.*, api.transfers.*, api.orgs.*
│       ├── hooks/               # TanStack Query: useAsset, useStudioAssets (com polling), useTransfers…
│       ├── upload.ts            # tusOptionsFrom(upload, auth)
│       ├── storage.ts           # interface injectada (localStorage / expo-secure-store)
│       └── i18n/pt.ts           # textos para códigos de estado, erro e reason
└── apps/
    ├── api/
    │   ├── Dockerfile           # node:22-slim, USER 1000, porta 4000
    │   └── src/
    │       ├── server.ts        # Fastify, zod type provider, swagger, cookie
    │       ├── auth.ts          # argon2, sessões, resolveViewer (bearer ou cookie), verificação de Origin
    │       ├── media.ts         # caminhos, saneamento de nomes, URLs de media, apagar pastas
    │       └── routes/          # v1/*.ts (públicas) e internal/*.ts (hooks tusd, authorize)
    ├── worker/
    │   ├── Dockerfile           # node:22-slim + apt ffmpeg, USER 1000
    │   └── src/
    │       ├── index.ts         # ciclo, limpeza
    │       ├── ingest.ts        # ffprobe + ffmpeg
    │       └── ffmpeg-args.ts   # construção dos argumentos (testável sem ffmpeg)
    └── web/
        ├── Dockerfile           # Next.js standalone, USER 1000, porta 3000; sem core/db
        └── src/
            ├── app/             # só páginas; sem pasta api/, sem server actions que escrevem
            │   ├── page.tsx                         # /
            │   ├── search/page.tsx
            │   ├── v/[publicId]/page.tsx
            │   ├── u/[handle]/page.tsx              # servido como /@handle (ver nota abaixo)
            │   ├── o/[slug]/page.tsx
            │   ├── login/page.tsx, signup/page.tsx
            │   ├── studio/…
            │   └── admin/page.tsx
            └── components/      # Card, Player, AssetForm, Uploader, VisibilityPicker…
```

**Nota sobre `/@handle`:** no App Router uma pasta começada por `@` é um "parallel route". Usar uma rota `u/[handle]` e um `rewrite` em `next.config.ts` de `/@:handle` para `/u/:handle`.

**Dependências principais:**

- API: `fastify`, `@fastify/cookie`, `@fastify/swagger`, `fastify-type-provider-zod`, `postgres` (postgres.js), `@node-rs/argon2`.
- Partilhadas: `zod` (contracts), `@tanstack/react-query` e `tus-js-client` (client).
- Web: `next`, `react`, `hls.js`, `tus-js-client`. Estilo: um único `globals.css` com as regras de UX/UI de [05](05-api-e-ecras.md#6-regras-de-uxui-aplicadas).
- Testes: `vitest`, `dependency-cruiser`.

## 2. Marcos

### M0 — VM e esqueleto (meio dia)

- VM instalada segundo [`02-vm-e-infra.md`](02-vm-e-infra.md): disco de dados, ufw, Docker.
- Monorepo com os quatro pacotes vazios e as três apps; regra de imports a correr no CI desde o primeiro commit.
- `compose.yaml` com os seis serviços; a web é um "Hello" do Next.js; a API responde `GET /api/v1/health`.
- **Feito quando:** `http://<ip-da-vm>/` e `http://<ip-da-vm>/api/v1/health` abrem a partir de outro dispositivo da LAN; `nc -zv <ip-da-vm> 5432`, `3000`, `4000` e `8080` falham; um import de `packages/db` dentro de `apps/web` parte o CI.

### M1 — Base de dados e contas (1 dia)

- Migração `0001_init.sql`, `migrate.ts`, `seed.ts`.
- API: signup (com a escolha estudante/instituição), login (cookie e bearer), logout, `GET /api/v1/me`, sessões. Contratos em `contracts`, chamadas em `client`.
- Web: páginas de login e registo; `/studio` vazia e protegida, usando os hooks de `client`.
- **Feito quando:** entras como `root@alfa.local` / `AlfaRoot!2026`; crias uma conta nova como instituição e a organização aparece em `/studio/orgs`; o mesmo fluxo passa por `curl` com `client: "mobile"` e `Authorization: Bearer`.

### M2 — Upload (1 dia)

- `POST /api/v1/studio/assets` (devolve `upload`), tus-js-client no Studio configurado por `tusOptionsFrom`, hooks `pre-create`, `post-finish`, `post-terminate` em `/internal/hooks/tusd`.
- Página `/studio/v/{publicId}` com barra de progresso e título editável.
- **Feito quando:** um ficheiro de 2 GB carrega; interromper a rede a meio e retomar continua do ponto onde parou; o ficheiro aparece em `/srv/cinestream/media/originals/{id}/` com o mesmo tamanho e `sha256` do original; um upload sem sessão é rejeitado no `pre-create`.

### M3 — Ingestão e player (1–2 dias)

- Worker: ciclo, `ingest` (ffprobe, decisão de variantes, ffmpeg, rename atómico, estados), tentativas, limpeza.
- `/internal/media/authorize` + blocos `/media/*` no Caddy.
- `/v/{publicId}` com hls.js, a partir de `playback.state` e `media.manifestUrl`; player também no formulário do Studio quando pronto.
- **Feito quando:** os vídeos da tabela de testes (§3) ficam `ready` e tocam em Chrome, Firefox, Safari macOS, Safari iOS e Chrome Android; um ficheiro que não é vídeo fica `failed` com mensagem legível.

### M4 — Metadados, visibilidade, listagem (1–2 dias)

- Formulário completo (créditos, idiomas, instituição, país, âmbito, académicos), gravação automática por campo.
- Regras de visibilidade e obrigatórios para público em `core`; `capabilities` e `publishRequirements` nas respostas; o formulário só os mostra.
- Cartão SVG.
- `/`, `/search`, `/@handle`, `/o/{slug}`.
- **Feito quando:** um vídeo público aparece na página inicial e na pesquisa por nome do realizador; um não listado abre pelo link e não aparece em lado nenhum; um privado devolve 404 numa janela anónima, **incluindo** o pedido directo ao `master.m3u8` e a um segmento `.ts`.

### M5 — Organizações, transferências, original, apagar (1–2 dias)

- Membros e papéis, "Publicar como" no upload.
- Transferências: pedir, aceitar, recusar, cancelar, expirar (worker).
- Download do original, apagar vídeo.
- **Feito quando:** passam os cenários de transferência do §4.

### M6 — Fecho da alfa (meio dia)

- `/admin` para o `root`.
- Backup diário da base de dados (cron), teste de restauro.
- README do repositório com: instalar, arrancar, utilizadores de teste, limitações conhecidas.
- **Feito quando:** a lista "alfa feita" do [`README.md`](README.md) passa toda, de uma VM nova, seguindo só o README.

Total: perto de 8–10 dias de trabalho concentrado. A separação em API + pacotes custa cerca de um dia a mais do que uma app Next.js única; é o dia que evita reescrever as regras quando vier a app móvel.

## 3. Ficheiros de teste

Juntar antes do M3. A alfa tem de lidar com o que as pessoas têm de facto.

| Ficheiro | O que testa |
| --- | --- |
| iPhone, vertical, HEVC, HDR (Dolby Vision/HLG) | Rotação, 10 bits → `yuv420p`, vídeo vertical, cores HDR (aceite que fiquem lavadas) |
| Android, horizontal, H.264, 60 fps | Framerate alto, keyframes a cada 2 s |
| Câmara ou exportação de montagem, ProRes 422 `.mov` 1080p, 2–5 min | Ficheiro grande, upload longo, transcode pesado |
| MP4 4K H.264 | Redução de 4K para 720p |
| Vídeo sem áudio | Ramo sem `-map 0:a` |
| Vídeo com resolução baixa (ex.: 640×360) | Uma só variante |
| `.mkv` com várias faixas de áudio | Escolhe a primeira faixa |
| Ficheiro truncado (cortar os últimos MB de um MP4) | Falha com mensagem, ou HLS até ao ponto de corte |
| PDF com extensão `.mp4` | Falha imediata "não tem vídeo" |

## 4. Testes de aceitação

Correr no fim de cada marco relevante. **Todos os cenários de regras (contas, visibilidade, transferências, original, apagar) têm de passar só contra a API**, em testes Vitest (`apps/api`) e em `scripts/smoke-test.sh` (curl + jq, com `Authorization: Bearer`). Os de ecrã e de browsers são manuais. Se um cenário só passa pela web, há lógica no sítio errado.

**Separação web / API**

- [ ] `dependency-cruiser` passa: `apps/web` não importa `core`, `db`, `postgres` nem `node:fs`.
- [ ] A imagem da `web` não tem `DATABASE_URL` nem o volume de media.
- [ ] Não existe `apps/web/src/app/api/`.
- [ ] Os testes de `core` correm sem base de dados.

**Isolamento**

- [ ] De outra máquina: porta 80 abre; 22 só do anfitrião (se SSH ligado); 3000, 4000, 5432, 8080 fecham.
- [ ] `curl http://<ip>/internal/hooks/tusd` → 404. `curl http://<ip>/internal/media/authorize` → 404.

**Contas**

- [ ] Login `root` e `aluno` com as palavras-passe do README.
- [ ] Registo como instituição cria pessoa + organização com a pessoa `owner`.
- [ ] Palavra-passe errada → mensagem genérica.

**Upload e ingestão**

- [ ] Upload retoma depois de cortar a rede.
- [ ] Durante o upload já se edita o título e a visibilidade.
- [ ] Original no disco com o mesmo `sha256` do ficheiro carregado.
- [ ] Todos os ficheiros da tabela §3 terminam em `ready` ou em `failed` com motivo; nenhum fica preso em `processing`.
- [ ] Matar o worker a meio (`docker compose kill worker`) e voltar a arrancar → o job volta à fila e conclui.

**Visibilidade**

- [ ] Público: aparece em `/`, `/search`, `/@dono`; toca em janela anónima.
- [ ] Não listado: toca em janela anónima com o link; não aparece em listas nem pesquisa.
- [ ] Privado: em janela anónima, `/v/{id}`, `master.m3u8` e um `.ts` → 404/403. Com membro da organização dona → toca.
- [ ] Passar a público sem realização ou sem idioma → recusado com indicação dos campos em falta.
- [ ] Escolher público durante o processamento → aparece em `/` quando ficar pronto.

**Transferências**

- [ ] `aluno` carrega um vídeo público e transfere para `escola-teste` → deixa de tocar para todos (anónimo, `aluno`, `root`); some de `/` e da pesquisa; o link não listado diz "indisponível"; download do original bloqueado.
- [ ] `root` (owner de `escola-teste`) vê o pedido em `/studio/transfers` e aceita → o vídeo fica privado no Studio de `escola-teste`; `aluno` deixa de o ver no Studio.
- [ ] Repetir e **recusar** → volta a público do lado de `aluno`.
- [ ] Repetir e **cancelar** do lado de `aluno` → volta a público.
- [ ] Forçar `expires_at` no passado → no minuto seguinte o worker expira e repõe.
- [ ] Segundo pedido sobre o mesmo vídeo com um pendente → 409.
- [ ] Transferir de `escola-teste` para `aluno` (sentido inverso) funciona igual.

**Original e apagar**

- [ ] Dono descarrega o original; `sha256` igual. Membro `member` da organização não consegue.
- [ ] Apagar remove as pastas `originals/{id}` e `hls/{id}` e o vídeo some de todas as listas.

**Browsers**

- [ ] Chrome e Firefox (desktop), Safari macOS, Safari iOS, Chrome Android: upload a partir do próprio dispositivo e reprodução.

## 5. Limitações aceites (escrever no README do repositório)

- HTTP sem TLS; só para a LAN. Palavras-passe de teste em claro na documentação.
- Um transcode de cada vez; uploads em paralelo ficam em fila.
- Sem cópia dos vídeos fora da VM.
- HDR fica com cores lavadas.
- Pesquisa sem acentos tolerantes nem stemming.
- Cartões em SVG (pré-visualização em redes sociais não funciona).
- Sem recuperação de palavra-passe por email; o `root` repõe em `/admin`.

## 6. Depois da alfa (não fazer agora)

Pela ordem provável, ligada ao [`../briefing.md`](../briefing.md) e a [`../targets-viabilidade.md`](../targets-viabilidade.md):

1. HTTPS, domínio, VPS na UE; ficheiros em object storage (S3/R2) com o mesmo layout `originals/` e `hls/`; CDN à frente com URLs assinadas em vez de `forward_auth` por segmento.
2. Recuperação de palavra-passe e verificação de email.
3. Legendas (`.vtt`) e cartão em PNG.
4. Termos de upload com licença para publicidade; depois anúncios da plataforma e opção paga de remoção para organizações.
5. SSO institucional para organizações.
6. Avaliação/júri sobre os metadados académicos já guardados.
7. App móvel (Expo / React Native) sobre `contracts` + `client`, com token de media no caminho e cartão em PNG ([`07`](07-api-e-clientes.md) §7 e §9).
