# Briefing — app de streaming de nicho

Nome de trabalho da pasta: `cineStream`. O produto ainda **não tem nome**.

Este ficheiro estrutura o conteúdo de [`init.txt`](init.txt) (quatro conversas). O dump original fica como arquivo; daqui para a frente usa este briefing.

Restrição herdada: **não usar identificadores internos nem nomes de pessoas** de empregadores anteriores. Conceitos de plataformas grandes entram só como padrões públicos (BFF, thin client, HLS, CSAI, etc.).

---

## Intenção

Plataforma pessoal / de nicho de **VOD**, com monetização **SVOD** e, mais tarde, **AVOD**.

| Papel | Decisão |
| --- | --- |
| Core | VOD (SVOD primeiro; AVOD fase posterior) |
| Fora do MVP | Live events, linear 24/7, SLE |
| Nice-to-have | Eventos live ocasionais com replay; linear pop-up / simulated live |
| Evitar até haver escala | Linear 24/7 profissional, SSAI live, multi-DRM live, start-over/catch-up complexos |

Uma app de streaming não é “um player”. Mesmo pequena, precisa de catálogo, pipeline de vídeo, playback, entitlements, modelo comercial, frontend, observabilidade, backoffice, analytics e enquadramento legal.

**Objectivo do primeiro lançamento:** publicar conteúdo de nicho, fazê-lo descobrir, playback fiável, e validar se alguém paga ou aceita ads. Não construir uma Netflix.

**Arranque técnico:** a **fase alfa** corre numa VM Linux isolada, sem cloud pública, e implementa o modelo portefólio (dono pessoa ou organização, transferência de propriedade, visibilidade). Guia técnico em [`alfa/`](alfa/README.md); enquadramento em [`targets-viabilidade.md`](targets-viabilidade.md).

---

## MVP e o que não fazer

### Incluir

- Web app responsiva (Next.js).
- VOD only; login simples; catálogo básico; player HLS.
- SVOD simples **ou** conteúdo free — não os dois modelos maduros no dia um.
- Backoffice mínimo (upload/gestão).
- Analytics básico.
- Sem DRM, salvo se o conteúdo o exigir.

### Adiar

Apps nativas (iOS/Android/TV), multi-CDN, DRM multi-device, SSAI profissional, recomendações ML, pagamentos multi-país, downloads offline, perfis familiares, parental control avançado, legendagem multi-idioma complexa, live/linear.

**AVOD no MVP:** não. Publicidade complica a experiência; CSAI só depois de haver catálogo e playback estáveis.

---

## Arquitectura conceptual

```mermaid
flowchart TD
  upload[Upload do vídeo] --> source[Storage original]
  source --> validate[Validação técnica]
  validate --> transcode[Transcode ABR]
  transcode --> pack[Packaging HLS ou DASH]
  pack --> output[Storage de outputs]
  output --> cdn[CDN]
  meta[Catálogo e metadata] --> api[API]
  api --> playApi[API de playback]
  playApi --> player[Player]
  cdn --> player
  player --> tel[Telemetry]
```

```mermaid
flowchart LR
  web[Frontend web] --> api[Backend API]
  api --> auth[Auth]
  api --> cat[Catálogo]
  api --> ent[Entitlements]
  api --> sess[Sessão de playback]
  api --> bill[Billing]
  api --> hist[Watch history]
  api --> events[Analytics]
  web --> player[Player]
  player --> cdn[HLS ou DASH via CDN]
```

Nunca servir vídeo pelo backend da app. Fluxo: **Player → CDN → object storage**.

---

## Stack

Três opções. Para validar viabilidade, **Opção A**.

### A — Controlo da pipeline, custo baixo

| Área | Escolha |
| --- | --- |
| Frontend / admin | Next.js |
| Backend / auth / DB | Supabase (Postgres + Auth) ou Node (Express/NestJS) |
| Storage | S3-compatible: Cloudflare R2, AWS S3, Backblaze B2, ou Supabase Storage |
| Transcode | FFmpeg em worker (nunca na request HTTP) |
| Packaging | FFmpeg HLS no início; Shaka Packager ou Bento4 depois |
| CDN | Cloudflare, CloudFront ou Bunny |
| Player | Video.js (simples); Shaka Player se DRM/DASH; hls.js se só HLS |
| Pagamentos | Stripe Billing |
| Analytics / erros | PostHog, Plausible, Umami ou eventos próprios; Sentry |

### B — Vídeo gerido, menos engenharia

Mux, Cloudflare Stream, AWS VOD, Bitmovin, Vimeo OTT, etc. Custa mais por minuto/GB; encoding, packaging e CDN saem do teu prato.

### C — Semi-profissional

NestJS, Postgres, BullMQ+Redis, workers Docker (FFmpeg + Shaka), Meilisearch/Typesense, ClickHouse ou PostHog, Unleash/GrowthBook. Deploy: Fly.io, Render, Railway, Vercel, ECS. Kubernetes só se quiseres complicar.

**Recomendação de 4–6 semanas:** Next.js, Supabase Auth+Postgres, R2+CDN, FFmpeg→HLS, Video.js, Stripe, admin simples. Sem DRM, AVOD, nativas, live.

---

## Pipeline de vídeo (VOD)

Estados do asset: `draft` → `uploaded` → `validating` → `validated` → `transcoding` → `packaging` → `ready` → `published` (e `failed` / `unpublished`).

### Ingest (MVP)

Upload manual no admin: ficheiro (MP4/MOV/MKV), metadata editorial, imagens, legendas, direitos, classificação etária, disponibilidade geográfica (mesmo que só PT no início). Original no bucket `source`; registo na DB.

### Validação

`ffprobe` antes de transcodificar: duração, resolução, codecs, framerate, áudio, corrupção, tamanho, bitrate. Guardar em `asset_technical_metadata`.

### Transcode (ABR)

Ladder completa (1080p 5 Mbps … 240p 400 kbps). **Nicho pequeno:** 720p / 480p / 360p. `libx264` + AAC.

### Packaging

- Fase 1: **HLS** (FFmpeg, segmentos ~6 s).
- Fase 2: HLS + DASH.
- Fase 3: CMAF + DRM se o conteúdo o exigir.

Shaka Packager / Bento4 quando houver DRM ou CMAF.

### Storage

```
/source/{asset-id}/original.mp4
/intermediate/{asset-id}/{quality}.mp4
/output/{asset-id}/hls/...
/output/{asset-id}/subtitles/pt.vtt
/output/{asset-id}/images/poster.jpg
```

R2 reduz egress; S3+CloudFront é o padrão clássico.

---

## Playback

`POST /api/playback/start` com `assetId`, `profileId`, `device`, `sessionId`.

A API valida login, entitlement, disponibilidade e `published`; devolve URL do manifesto, legendas, `licenseUrl` (null no MVP), intervalo de heartbeat. **Não** expor o manifesto a partir da DB no cliente.

Sessão em `playback_sessions`. Eventos MVP: `playback_started`, `heartbeat`, `playback_error`, `playback_completed`. Depois: first frame, buffer, bitrate, seek, complete.

Player: start rápido, qualidade Auto, legendas acessíveis, retry, gravar progresso.

---

## Catálogo, discovery e identidade

**Catálogo:** assets, colecções, rails editoriais, imagens, géneros, tags. Discovery no MVP: home com rails, search simples, detail page, continue watching, watchlist. Recomendações ML: depois.

**Auth:** Supabase Auth. Perfis familiares: não no MVP (um perfil = user).

---

## Monetização

### SVOD (Stripe)

Product → Price → Customer → Subscription → Invoice → webhooks.

Fluxo: conta → plano → Checkout → webhook → entitlement → playback.

Tratar, com assinatura validada e handlers **idempotentes**: `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted`. Não confiar só no redirect do Checkout.

Entitlement: `active` | `past_due` | `cancelled` | `expired` | `trialing`.

Regra de playback: `free` → allow; `svod` → entitlement activo; `avod` → allow + fluxo de ads.

### AVOD (fase 5)

CSAI (IMA / VAST / plugin Video.js) antes de SSAI. MVP de ads: 1 pre-roll; mid-roll só em vídeos longos; frequency cap simples. Tabela `ad_rules`.

---

## DRM e protecção

MVP: sem DRM. Depois: URLs assinadas / token na CDN, rate limit, watermark visível se fizer sentido. Multi-DRM (Widevine / FairPlay / PlayReady) só com conteúdo que o exija e Shaka Packager + Shaka Player.

---

## Backend, dados e jobs

### Superfície da API (MVP)

Auth, catálogo, rails, search, playback start, progresso, watchlist, billing/webhooks, admin upload, jobs.

### Tabelas iniciais

`users`, `profiles`, `assets`, `asset_files`, `asset_images`, `asset_subtitles`, `collections`, `rails`, `rail_items`, `watch_progress`, `watchlist`, `playback_sessions`, `playback_events`, `plans`, `subscriptions`, `entitlements`, `processing_jobs`.

Jobs: `validate`, `transcode`, `package`, `thumbnail`, `subtitle_convert`, `publish`. Fila: BullMQ+Redis (ou SQS). Workers em Docker.

---

## Frontend (MVP)

Rotas: Home, Search, Detail, Player, Login/Signup, Paywall (se SVOD), Account, Watchlist. Continue watching na Home. Browse/categorias podem viver dentro da Home.

TV: fora do MVP (10-foot, D-pad, focus).

---

## Telemetry, QA, legal

**KPIs:** time-to-first-frame, erros de playback, completion rate, views, conversão SVOD, churn, buffers.

**QA:** um vídeo de referência por qualidade; testar Safari (HLS nativo), Chrome, mobile; falha de entitlement; webhook Stripe; job failed.

**Legal (atenção, não aconselhamento jurídico):** direitos do conteúdo, território, RGPD, política de privacidade, termos, cookies/analytics, menores se o nicho o exigir. Sem direitos claros, não lances.

---

## Custos (ordem de grandeza, projecto pessoal)

Dominam **storage + egress + encoding**, depois Stripe fees e o teu tempo. R2/Bunny para conter egress. Encoding próprio (FFmpeg) é barato em máquina e caro em horas; Mux/Stream invertem isso. Linear 24/7 e SSAI mudam a conta por completo — por isso ficam fora.

---

## Decisões críticas a fechar antes de código

1. Qual é o **nicho** e de onde vem o conteúdo (próprio vs licenciado)?
2. SVOD, free, ou hybrid — **um** modelo no MVP.
3. Opção A (pipeline própria) vs B (vídeo gerido).
4. Só Portugal ou geo desde o dia um?
5. Aprender a pipeline vs lançar comercialmente — isso escolhe A vs B.

---

## Roadmap VOD

| Fase | Objectivo | Critério |
| --- | --- | --- |
| 0 | Um HLS a tocar no browser | Start em poucos segundos, desktop + mobile |
| 1 | Catálogo | 10–20 vídeos publicados à mão |
| 2 | Auth + SVOD | Paga → acede; cancela → corta no fim do período |
| 3 | Continue watching + analytics | Sabes quem viu e onde falhou |
| 4 | Pipeline automática | Upload → outputs prontos |
| 5 | AVOD CSAI | Free com pre-roll |
| 6 | Hardening | Signed URLs, limites, alertas, search, DRM se preciso |

**Journey feliz:** aterrar → home → detail → play → progresso guardado → voltar → continue watching → (opcional) subscrever.

---

## Live e linear (nice-to-have)

Só **depois** de VOD e de alguém pagar ou aceitar ads.

| Tipo | Quando |
| --- | --- |
| Evento live ocasional + replay | Primeiro nice-to-have viável |
| Linear pop-up / VOD-as-live | Segundo, se a curadoria justificar |
| Linear 24/7 | Não, até haver escala operacional |

### Três pipelines

1. **VOD** — a de cima.
2. **Live event** — contribuição (OBS → RTMP/SRT) → encode live → package HLS → origin/CDN → player; slates/failover; fim → **event-to-VOD**.
3. **Linear** — *recomendado a partir de VOD*: scheduler + playout (FFmpeg ou OBS) → mesmo caminho live. Não construas um canal FAST profissional no início.

### Acrescentar ao sistema VOD

`live_events`, canais, EPG/`epg_programs`, estados de evento (`scheduled` / `live` / `ended` / `vod_ready`), playback API para live, health/alerting, runbook de operação (um evento de cada vez).

**Latência:** para nicho, HLS “normal” chega; low-latency só se o formato (Q&A, leilão) o exigir.

**Ads live:** CSAI no início; SSAI live só com escala.

**Stack live gerida:** Mux Live / Cloudflare Stream Live / MediaLive+MediaPackage / Vimeo Live. Ingest RTMP, HLS out, recording ligado para replay.

**Linear simples:** playlist no OBS → RTMP → HLS. Scheduler próprio só para aprender; é frágil.

### Ordem

VOD → pagamento/ads → um live simples → replay VOD → canal pop-up → só então 24/7.

---

## UI/UX

Regra: o utilizador responde depressa a **o que posso ver?**, **porque é relevante?** e **como começo ou continuo sem fricção?**

### Princípios

- Tempo até ao primeiro play é o KPI de produto.
- Re-engagement (continuar), taste (parecido), prova social (popular), força do catálogo.
- Trailer, título, género, sinopse, duração e mood decidem o play.
- Search, continue watching, watchlist e detail page são **core**.
- Login tardio se o conteúdo for free; cedo só se SVOD bloquear o play.

### Navegação MVP

`Home` · `Search` · `My List` · `Account`  
Vistas obrigatórias: Home, Search, Detail, Player, Login/Signup, Paywall se SVOD, Account, Watchlist, Continue Watching na Home.

### Home

Autenticado: Hero → Continue Watching → Recommended → Because You Watched → New → Popular → colecções → categorias.  
Anónimo: Hero → valor do catálogo → popular → free → new → CTA de subscrição.  
Rails com nome explícito; erro **por rail**, não página inteira; skeletons.

### Search

Intenção exacta e vaga. Campo focado, sugestões, resultados agrupados, filtros simples, empty state útil.

### Detail

O quê / para mim? / duração / incluído no plano? / trailer / já comecei? / episódios / relacionados. CTA único e claro.

### Player, commerce, estados

Player: Auto, legendas, retry, progresso.  
Pricing: preço, período, o que inclui, ads ou não, cancelamento, trial. Sem surpresas.  
Empty/loading/erro: cada vista tem estado vazio útil, skeleton, e recuperação (retry, homepage).  
Acessibilidade e privacidade desde o MVP (legendas, contraste, consentimento de analytics).

### Live / linear na UI (quando existirem)

Estados explícitos: scheduled / starting / live / ended / replay. Linear: Now / Next, não um guia TV completo.

### Métricas UX

Time-to-play, abandono na detail, uso de search vs rails, resume rate, conversão no paywall, erros no player.

---

## Padrões de apps cliente

Aplicar no desenho das apps (web agora; nativas só muito depois). Sem acoplar a uma plataforma interna.

| Padrão | Prática |
| --- | --- |
| Thin client | UI no cliente; negócio, composição e sanitização no servidor |
| BFF | Uma API de experiência por superfície; o cliente não junta N backends |
| Server-driven | Layout e acções via dados/hints; evitar forks por plataforma |
| Data-driven | Variação por território/marca/device por configuração, não `if` hardcoded |
| Experimentação | Features desligadas por defeito; flags, A/B, kill switch, rollout faseado |
| Retrocompatibilidade | Campos novos com fallback; versionar acções que clientes velhos não entendem |
| Forward compatibility | Ignorar / esconder o que o cliente não sabe; sem “ugly fail” |
| Performance | Time-to-play e carga da home como guardrail de qualquer mudança |
| Observabilidade | Medir antes/depois; reverter por flag |
| Separação | Bootstrap, UI, player, estado, analytics e workers com fronteiras claras |

---

## Fora de âmbito neste briefing

Pedidos no dump que **ainda não foram feitos** (próximo trabalho, se quiseres):

- Schema SQL completo + estrutura Supabase + worker FFmpeg + player Next.js passo a passo.
- Schema `live_events` / canais / EPG + OBS → RTMP → HLS.

---

## Fonte

Conversas em `init.txt`, por ordem:

1. Manual VOD/SVOD/AVOD para projecto pessoal.
2. Extensão live/linear como nice-to-have.
3. UI/UX por vista.
4. Padrões de clientes (thin client, BFF, flags, compatibilidade).
