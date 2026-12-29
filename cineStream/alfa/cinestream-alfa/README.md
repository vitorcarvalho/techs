# cineStream alfa

Portefólio de vídeo para escolas e criadores, a correr numa VM Linux. Upload resumível, processamento para HLS, página pública por vídeo, portefólios de pessoas e organizações, transferência de propriedade.

O guia completo (produto, dados, fluxos, ecrãs, deploy) está em [`../`](../README.md). Este README cobre o repositório.

## Instalar ou actualizar numa VM

Numa VM Ubuntu Server 24.04 com acesso à internet:

```bash
# na máquina de desenvolvimento
npm run installer                      # cria build/cinestream-alfa-<versão>.run
scp build/cinestream-alfa-*.run utilizador@<ip-da-vm>:

# na VM
sudo bash cinestream-alfa-*.run        # instala ou actualiza; no fim mostra o endereço e as contas de teste
sudo bash cinestream-alfa-*.run --check
```

Sem o empacotador: copiar esta pasta para a VM e correr `sudo ./install.sh`. Opções e detalhes em [`../08-deploy-e-acesso.md`](../08-deploy-e-acesso.md).

## Estrutura

```text
packages/
  contracts/   esquemas zod da API (pedidos, respostas, erros) — partilhados por todos
  core/        regras de negócio puras (permissões, capabilities, requisitos de publicação)
  db/          SQL (postgres.js), migrações e seed
  client/      cliente da API, hooks React Query, textos PT, upload tus — web e futura app móvel
apps/
  api/         Fastify: /api/v1 (pública) e /internal (tusd e Caddy)
  worker/      fila de jobs: FFmpeg → HLS, limpezas periódicas
  web/         Next.js: só UI; fala com a API através de packages/client
compose.yaml   caddy, api, web, worker, tusd, postgres
install.sh     instalação/actualização na VM (único ponto de entrada)
```

As regras de dependência (a web não importa `core` nem `db`, o `core` não faz I/O, etc.) são verificadas por `npm run lint:deps`.

## Desenvolvimento

Requisitos: Node 22 ou superior, FFmpeg (para os testes de ingestão). Não é preciso Docker nem Postgres para os testes: usam PGlite (Postgres em WASM).

```bash
npm install
npm run check          # typecheck + regras de dependência + testes com cobertura + build da web
npm test               # só testes
npm run test:coverage  # testes + relatório em coverage/
```

Para correr a stack inteira localmente, usar `docker compose up --build` com um `.env` baseado em `.env.example` e `DATA_DIR` apontado para uma pasta local.

## Testes

| Camada | Onde | O quê |
| --- | --- | --- |
| Regras | `packages/core/src/*.test.ts` | Permissões, capabilities, publicação, papéis, cartões |
| Cliente | `packages/client/src/*.test.ts` | HTTP, erros, mensagens, opções tus |
| Worker | `apps/worker/src/*.test.ts` | Plano de variantes, argumentos FFmpeg, progresso |
| Web | `apps/web/src/lib/*.test.ts` | Utilitários sem React |
| Aceitação | `tests/flow.test.ts` | API real (Fastify `inject`) + Postgres (PGlite) + worker com FFmpeg real: contas, upload, ingestão, reprodução, visibilidade, transferências, organizações, administração, limpeza |

Os testes que precisam de FFmpeg são ignorados se não estiver instalado; na CI está sempre.

## CI (GitHub Actions)

`.github/workflows/ci.yml` corre em cada pull request e em `main`:

| Job | Passos |
| --- | --- |
| `check` | `npm ci`, typecheck, regras de dependência, testes com cobertura (limites: 80% linhas/funções, 70% ramos), resumo da cobertura no PR |
| `web` | `next build` (inclui o typecheck das páginas) |
| `images` | ShellCheck dos scripts, `docker compose config`, build das três imagens, FFmpeg dentro do worker, geração do instalador |

Depois de criar o repositório no GitHub, em **Settings → Branches → Add rule** para `main`:

- Require a pull request before merging.
- Require status checks to pass: `Typecheck, regras, testes e cobertura`, `Build da web`, `Imagens Docker e scripts`.
- Require branches to be up to date before merging.

## Versões

O ficheiro `VERSION` define a versão. O `install.sh` compara-a com a instalada: mais recente actualiza (com backup da base de dados antes), igual só confirma que está a correr, mais antiga recusa sem `--force`. Subir `VERSION` em cada alteração que se queira instalar na VM.
