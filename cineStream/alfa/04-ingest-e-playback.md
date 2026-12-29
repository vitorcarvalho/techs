# 04 — Ingest e playback

Do ficheiro no browser até ao vídeo a tocar. Uma regra atravessa tudo: **o vídeo nunca passa pela API nem pela app web**. O upload vai para o tusd; a reprodução e o download saem do Caddy. A API só decide quem pode e devolve os URLs; a app web limita-se a usá-los (ver [`07`](07-api-e-clientes.md) §5.3).

---

## 1. Visão geral

```mermaid
sequenceDiagram
  participant B as Browser (Studio)
  participant A as API
  participant T as tusd
  participant D as Postgres
  participant W as Worker FFmpeg
  participant C as Caddy

  B->>A: POST /api/v1/studio/assets {filename, size, owner}
  A->>D: insert asset (uploading, private)
  A-->>B: {publicId, upload: {endpoint, metadata}}
  B->>B: abre formulário de detalhes
  B->>T: upload tus (endpoint e metadata recebidos)
  T->>A: hook pre-create (Cookie / Authorization)
  A-->>T: ok / rejeita
  T-->>B: progresso…
  T->>A: hook post-finish
  A->>A: move ficheiro para originals/{id}/
  A->>D: asset processing + insert job
  W->>D: pega no job
  W->>W: ffprobe + ffmpeg → hls/{id}/
  W->>D: asset ready
  B->>A: GET /api/v1/studio/assets/{id} (polling)
  B->>C: GET media.manifestUrl (/media/hls/{id}/master.m3u8)
  C->>A: forward_auth /internal/media/authorize
  A-->>C: 200
  C-->>B: manifesto e segmentos
```

## 2. Upload

### 2.1 Criar o vídeo antes do upload

Quando o utilizador larga um ficheiro no Studio:

```http
POST /api/v1/studio/assets
Content-Type: application/json

{ "filename": "curta_final_v3.mov", "size": 4823112099, "owner": { "type": "user" } }
```

`owner` pode ser `{ "type": "org", "slug": "escola-teste" }` se a pessoa for `owner`/`admin` dessa organização.

A API:

1. valida sessão, tamanho (≤ 20 GB) e o dono escolhido;
2. cria o `asset` com `status = 'uploading'`, `visibility = 'private'`, `title` = nome do ficheiro sem extensão, `original_filename`, `original_size_bytes`;
3. responde com o vídeo no formato do Studio (com `capabilities`) e as instruções de upload:

```json
{
  "asset": { "publicId": "aZ3kP9qL0xT", "status": "uploading", "...": "..." },
  "upload": {
    "endpoint": "/files/",
    "chunkSize": 52428800,
    "metadata": { "assetId": "6f1c…", "filename": "curta_final_v3.mov" }
  }
}
```

O cliente não sabe onde fica o tusd nem que metadados ele espera; usa o que vem aqui.

O browser navega logo para `/studio/v/{publicId}` (formulário de detalhes) e o upload continua em segundo plano nessa página.

### 2.2 Upload resumível (tus)

No browser, **tus-js-client**, configurado com a resposta do §2.1. A função que traduz `upload` em opções do tus vive em `packages/client` (`tusOptionsFrom(upload, auth)`), e a app móvel reutiliza-a com a mesma biblioteca. Implementado em `apps/web/src/components/uploads.tsx`:

```ts
const { asset, upload } = await api.studio.create({ filename, size, owner });

const opts = await tusOptionsFrom(upload, { kind: 'cookie' }); // endpoint, chunkSize, metadata, retryDelays
const u = new Upload(file, { ...opts, onProgress, onSuccess, onError });
const previous = await u.findPreviousUploads();
if (previous.length > 0) u.resumeFromPreviousUpload(previous[0]); // retomar depois de fechar o separador
u.start();
```

Os uploads em curso vivem num contexto React acima das páginas: navegar no Studio não os interrompe.

Na app móvel, `{ kind: 'bearer', token }` acrescenta `Authorization` aos pedidos tus; o tusd reenvia esse cabeçalho no hook.

- O cliente tus guarda o URL do upload em `localStorage` (chave por ficheiro). Se o utilizador fechar o separador e voltar a largar o mesmo ficheiro, o upload continua de onde parou.
- O cookie de sessão é `SameSite=Lax`; como `/files/` está no mesmo host, segue nos pedidos.

### 2.3 Hooks do tusd

O tusd chama `POST http://api:4000/internal/hooks/tusd` com um JSON que inclui o tipo de hook, os metadados do upload (`assetId`, `filename`), o tamanho, o caminho no disco e os cabeçalhos HTTP do pedido original (só `Cookie` e `Authorization`, os reenviados). Formato do tusd v2: `{ Type, Event: { Upload: { ID, Size, MetaData, Storage }, HTTPRequest: { Header } } }`; para rejeitar, a API responde `{ RejectUpload: true, HTTPResponse: { StatusCode, Body } }`. Implementado em `apps/api/src/routes/internal.ts` e coberto pelos testes de aceitação.

| Hook | O que a API faz |
| --- | --- |
| `pre-create` | Lê `Authorization` ou cookie → sessão. Carrega o asset por `assetId`. Rejeita se não houver sessão, se o asset não existir, se `status <> 'uploading'`, se a pessoa não passar `canManage`, ou se o tamanho declarado for diferente do registado. Rejeitar = responder com `RejectUpload: true` e um código HTTP (401/403/409) |
| `post-finish` | Move o ficheiro de `uploads/{tusId}` para `originals/{assetId}/{nome-saneado}` (mesmo sistema de ficheiros → `rename`, instantâneo). Apaga o `.info`. Actualiza o asset: `original_path`, `status = 'processing'`. Insere `jobs (asset_id, kind='ingest')`. Tudo numa transacção; o `rename` antes do `commit` |
| `post-terminate` | O cliente cancelou o upload. Se o asset ainda está `uploading`, apaga-o |

A rota `/internal/hooks/tusd` não está acessível de fora: o Caddy devolve 404 a `/internal/*` (ver `02`). Só o tusd, dentro da rede do compose, lhe chega.

### 2.4 Uploads abandonados

Se o browser desaparecer a meio, o asset fica em `uploading`. O worker, na limpeza de cada minuto:

- apaga assets em `uploading` há mais de 24 horas sem ficheiro em `originals/`;
- apaga ficheiros em `uploads/` com mais de 24 horas.

## 3. Worker de ingestão

Um processo Node (TypeScript) no contentor `worker`, imagem Debian com `ffmpeg` do apt. **Concorrência 1** na alfa (um transcode de cada vez; os outros esperam na fila).

### 3.1 Ciclo

```text
loop:
  limpeza (a cada 60 s): transferências expiradas, uploads abandonados, jobs presos
  job = pegar job (SQL do 03 §4)
  se não há job: dormir 2 s; continuar
  ingest(job)
```

Ao arrancar: jobs em `running` com `locked_at` há mais de 1 hora voltam a `queued`.

### 3.2 `ingest(job)`

1. Carregar o asset. Se já não existe (foi apagado), marcar o job `done` e sair.
2. **Analisar** com ffprobe:

```bash
ffprobe -v error -print_format json -show_format -show_streams "$ORIGINAL"
```

   - sem stream de vídeo → falha imediata: "O ficheiro não tem vídeo".
   - guardar em `assets`: `duration_ms`, `width`, `height` (já com a rotação aplicada: se `side_data` tiver rotação de 90/270, trocar largura e altura), `probe` (JSON completo).
   - registar se há áudio (`codec_type = 'audio'`).

3. **Decidir variantes:**
   - altura de saída referida ao **lado menor** da imagem (assim um vídeo vertical de telemóvel 1080×1920 fica 720×1280, e não 405×720);
   - lado menor ≥ 480 → duas variantes: **720** (ou o próprio, se menor) e **360**;
   - lado menor < 480 → uma só variante, com a resolução original.

4. **Transcodificar** para uma pasta temporária `hls/{id}.tmp/`.

Duas variantes, com áudio (caso horizontal; no vertical trocar `scale=-2:H` por `scale=H:-2`):

```bash
ffmpeg -hide_banner -y -i "$ORIGINAL" \
  -filter_complex "[0:v]split=2[a][b];[a]scale=-2:720[v720];[b]scale=-2:360[v360]" \
  -map "[v720]" -map 0:a:0 -map "[v360]" -map 0:a:0 \
  -c:v libx264 -preset veryfast -profile:v main -pix_fmt yuv420p \
  -crf:v:0 21 -maxrate:v:0 3000k -bufsize:v:0 6000k \
  -crf:v:1 23 -maxrate:v:1 800k  -bufsize:v:1 1600k \
  -force_key_frames "expr:gte(t,n_forced*2)" \
  -c:a aac -b:a 128k -ac 2 -ar 48000 \
  -f hls -hls_time 6 -hls_playlist_type vod -hls_flags independent_segments \
  -hls_segment_filename "$OUT/v%v/seg_%05d.ts" \
  -master_pl_name master.m3u8 \
  -var_stream_map "v:0,a:0 v:1,a:1" \
  "$OUT/v%v/index.m3u8"
```

Sem áudio: tirar os `-map 0:a:0`, as opções `-c:a …` e usar `-var_stream_map "v:0 v:1"`.

Uma variante: um só `scale`, um `-map` de vídeo (+ áudio), `-var_stream_map "v:0,a:0"`.

Notas sobre as opções:

| Opção | Porquê |
| --- | --- |
| `-preset veryfast` | Velocidade antes de compressão; numa VM de 4 vCPU um 720p+360p corre perto do tempo real |
| `-pix_fmt yuv420p` | Vídeos de 10 bits (iPhone HDR, câmaras) não tocam em todos os browsers sem isto |
| `-force_key_frames …*2` | Keyframe a cada 2 s, independentemente do framerate; segmentos de 6 s começam sempre num keyframe |
| `-hls_playlist_type vod` | Manifesto fechado, com `#EXT-X-ENDLIST` |
| `scale=-2:…` | Largura par, obrigatório em H.264 |
| Rotação | O ffmpeg aplica a rotação dos metadados por omissão; não é preciso `transpose` |

HDR → SDR: a alfa aceita que vídeos HDR fiquem com cores lavadas. Mapeamento de tons (`zscale` + `tonemap`) fica para depois.

5. **Publicar no disco:** `rename(hls/{id}.tmp, hls/{id})` (se `hls/{id}` existir de uma tentativa anterior, apagá-lo antes).
6. **Fechar no Postgres** (uma transacção):

```sql
update assets
   set status = 'ready', hls_path = 'hls/' || id || '/master.m3u8',
       ready_at = now(), error_message = null,
       first_public_at = case when visibility = 'public' and first_public_at is null
                              then now() else first_public_at end,
       updated_at = now()
 where id = $1;
update jobs set status = 'done', finished_at = now() where id = $job;
```

7. **Em caso de erro:** guardar os últimos ~2 KB do stderr do ffmpeg em `jobs.last_error`. Se `attempts < 2`, voltar a `queued`; senão `jobs.status = 'failed'`, `assets.status = 'failed'`, `assets.error_message` com uma frase legível ("Formato não suportado", "Ficheiro corrompido a partir de 12:31", ou a última linha do stderr).

### 3.3 Progresso (opcional, mas barato)

`ffmpeg -progress pipe:1` escreve `out_time_ms=…` várias vezes por segundo. O worker actualiza `assets.processing_pct` no máximo a cada 5 s, com `out_time_ms / duration_ms` (atenção: apesar do nome, o valor de `out_time_ms` vem em microssegundos). O Studio mostra "A processar 37%". Se ficar para depois, o Studio mostra só "A processar".

## 4. Playback

### 4.1 Página do vídeo

`/v/{publicId}` pede `GET /api/v1/assets/{publicId}`. A decisão é toda da API (aplica `canPlay` / `canSeeInStudio`); a página só desenha o que recebe:

1. `404` → página "Vídeo não encontrado" (privado sem permissão é indistinguível de inexistente).
2. `playback.state = 'unavailable'` → "Este vídeo está temporariamente indisponível" (transferência pendente).
3. `processing` / `failed` → cartão + "A processar" ou o motivo (só quem gere recebe estes estados).
4. `playable` → player com `media.manifestUrl`, `media.cardUrl` como `poster`, e os metadados.

Estados e formato da resposta em [`07`](07-api-e-clientes.md) §5.2.

### 4.2 Player

```ts
const video = ref.current!;
const src = asset.media.manifestUrl;     // vem da API; o cliente não monta caminhos de media

if (video.canPlayType('application/vnd.apple.mpegurl')) {
  video.src = src;                       // Safari / iOS: HLS nativo
} else if (Hls.isSupported()) {
  const hls = new Hls({ xhrSetup: (xhr) => { xhr.withCredentials = true; } });
  hls.loadSource(src);
  hls.attachMedia(video);
  hls.on(Hls.Events.ERROR, (_, data) => { if (data.fatal) showRetry(); });
}
```

- `<video controls playsinline preload="metadata" poster={asset.media.cardUrl}>`.
- Qualidade automática (ABR do hls.js / do Safari). Sem seletor manual na alfa.
- Mesmo host → o cookie segue nos pedidos de manifesto e segmentos, tanto no hls.js como no Safari nativo.

### 4.3 Autorização dos ficheiros (`/internal/media/authorize`)

O Caddy chama esta rota da API antes de servir qualquer ficheiro em `/media/*`.

```ts
// GET /internal/media/authorize   (só chamada pelo Caddy, dentro da rede do compose)
app.get('/internal/media/authorize', async (req, reply) => {
  const uri = String(req.headers['x-forwarded-uri'] ?? '');
  const m = uri.match(/^\/media\/(hls|originals)\/([0-9a-f-]{36})\/[^?#]*$/);
  if (!m || uri.includes('..')) return reply.code(404).send();

  const [, area, assetId] = m;
  const viewer = await resolveViewer(req);            // Authorization: Bearer, senão cookie
  const asset = await getAssetForAuth(assetId);       // cache em memória 30 s
  if (!asset) return reply.code(404).send();

  const ok = area === 'hls' ? canPlay(asset, viewer) : canDownloadOriginal(asset, viewer);
  return reply.code(ok ? 204 : 403).send();
});
```

- Cada segmento de 6 s gera um pedido de autorização. Com cache de 30 s por `(sessão, asset)` em memória, é desprezável na alfa.
- Um vídeo não listado é autorizado a qualquer pessoa: o segredo é o link.
- A cache curta significa que, ao passar um vídeo a privado, quem já estava a ver pode continuar até 30 s. Aceitável.

## 5. Download do original

- No Studio, botão "Descarregar original" → link para `media.originalUrl`, que a API só inclui quando `capabilities.downloadOriginal.allowed`.
- O Caddy autoriza via `/internal/media/authorize` (`canDownloadOriginal`) e serve o ficheiro com `Content-Disposition: attachment`. Suporta pedidos por intervalos (downloads retomáveis) sem configuração extra.
- O nome descarregado é o nome saneado do disco. Para devolver o nome original exacto (com espaços, acentos), a API pode responder ao `forward_auth` com um cabeçalho e o Caddy copiá-lo (`copy_headers`) — melhoria opcional.

## 6. Cartão SVG

`GET /api/v1/assets/{publicId}/card.svg` — imagem 1280×720 gerada na hora pela API (gerador em `packages/core`), sem ficheiros. Os clientes usam `media.cardUrl`.

**Regras de acesso:** se `canPlay` ou `canSeeInStudio`, cartão completo; caso contrário, cartão genérico ("Vídeo indisponível"). Nunca revelar o título de um privado.

**Conteúdo e desenho:**

```text
┌──────────────────────────────────────────────────────────┐
│                                                          │
│  CURTA-METRAGEM · 12:41                                  │
│                                                          │
│  O Último Eléctrico                                      │
│  para Belém                                              │
│                                                          │
│  Realização: Ana Silva · 2026                            │
│  ESTC · Portugal                                         │
│                                                          │
└──────────────────────────────────────────────────────────┘
```

- Fundo: cor sólida com `hue = hash(publicId) % 360`, saturação e luminosidade fixas (escuro, texto branco).
- Título: até 2 linhas, quebra por palavras com limite aproximado de caracteres por linha (~28 a tamanho 72 px); reticências se exceder.
- Fonte: `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` (sem carregar fontes).
- **Escapar** todo o texto para XML (`&`, `<`, `>`, `"`, `'`) antes de o pôr no SVG.
- Cabeçalhos: `Content-Type: image/svg+xml`, `Cache-Control: private, max-age=60` (o cartão muda quando os metadados mudam).

Para pré-visualização de links em redes sociais seria preciso PNG (muitas não aceitam SVG). Fora da alfa: converter com `resvg` quando houver acesso público.

## 7. Apagar um vídeo

`DELETE /api/v1/studio/assets/{publicId}` (só `canManage`, e não durante transferência pendente):

1. Apaga a linha do asset (créditos, idiomas, transferências e jobs vão em cascata).
2. Apaga `originals/{id}/` e `hls/{id}/` (e `hls/{id}.tmp/` se existir).
3. Se o worker estiver a processar esse vídeo, ao terminar não encontra o asset (passo 1 do `ingest`) e apaga a pasta que criou.
