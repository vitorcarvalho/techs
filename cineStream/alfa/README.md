# Fase alfa — guia técnico

Iteração de 21 de outubro de 2026. O produto continua **sem nome**; `cineStream` é só o nome da pasta.

A alfa corre **numa única VM Linux**, isolada. Tudo o que existe (base de dados, ficheiros de vídeo, transcode, interface web) vive dentro dessa VM. De fora só se chega à interface web, como visitante ou como utilizador registado.

O objectivo é provar o modelo de produto que ficou decidido nesta iteração, com o backend mais simples possível:

- **um login** para toda a gente; uma pessoa pode agir em nome próprio ou de uma organização (faculdade);
- **o dono do vídeo** é uma pessoa **ou** uma organização, e a propriedade pode ser **transferida** com aceitação;
- **upload → ingestão → disponível para o dono** logo a seguir, ao estilo YouTube Studio;
- visibilidade **pública / não listada / privada**;
- metadados de obra (realização, elenco, âmbito, sinopse, instituição, país, idiomas);
- o dono pode **descarregar o original**;
- sem thumbnails: um **cartão gerado** com a informação da obra.

## Ficheiros

| Ficheiro | Conteúdo |
| --- | --- |
| [`01-produto.md`](01-produto.md) | Regras de produto: contas, organizações, propriedade, transferência, visibilidade, metadados, download, cartão, financiamento futuro |
| [`08-deploy-e-acesso.md`](08-deploy-e-acesso.md) | Instalar e actualizar na VM com um único script, testar a partir do telemóvel e de outros dispositivos, operação e problemas comuns |
| [`cinestream-alfa/`](cinestream-alfa/README.md) | O código: monorepo, testes, CI (GitHub Actions), `install.sh` |
| [`capturas/`](capturas/) | Capturas da web app em telemóvel (390px), tablet (820px) e desktop (1366px), com dados de exemplo |
| [`07-api-e-clientes.md`](07-api-e-clientes.md) | **Ler a seguir ao 01.** Separação entre API e app web, pacotes partilhados, contrato `/api/v1`, capacidades por vídeo, autenticação web + telemóvel, o que a futura app móvel reutiliza |
| [`02-vm-e-infra.md`](02-vm-e-infra.md) | VM, isolamento de rede, instalação, `compose.yaml`, `Caddyfile`, pastas, backups |
| [`03-dados.md`](03-dados.md) | Esquema SQL completo, estados, regras de permissão |
| [`04-ingest-e-playback.md`](04-ingest-e-playback.md) | Upload resumível, worker FFmpeg, HLS, controlo de acesso aos ficheiros, download do original, cartão SVG |
| [`05-api-e-ecras.md`](05-api-e-ecras.md) | Rotas da API, páginas públicas e Studio, fluxos de ecrã |
| [`06-plano-de-implementacao.md`](06-plano-de-implementacao.md) | Estrutura do repositório, marcos, testes de aceitação |

## Decisões em uma página

| Tema | Decisão na alfa |
| --- | --- |
| Instância | **Uma plataforma para todas as instituições e países.** Não há um tenant por faculdade. A faculdade é uma organização (dona ou afiliação), não um silo. |
| Máquina | Uma VM Ubuntu Server 24.04 LTS, `docker compose`, disco de dados separado |
| Exposição | Só a porta 80 (HTTP) da VM. Base de dados, worker e serviços internos sem portas publicadas |
| Lógica de negócio | Toda num serviço **API** (Fastify, TypeScript, `/api/v1`), com as regras em `packages/core`. A app web não tem regras, não acede à base de dados nem ao disco. Ver [`07`](07-api-e-clientes.md) |
| App web | **Next.js** (App Router) só como interface: ecrãs, formulários, upload, player. Fala com a API através de `packages/client`, que a futura app móvel reutiliza |
| BFF | Não há serviço separado na alfa: a API já devolve respostas com a forma dos ecrãs e as capacidades de cada vídeo. Separar quando houver necessidades de cliente muito diferentes |
| Base de dados | **PostgreSQL 16**. Metadados e estado; o vídeo nunca entra na base de dados |
| Ficheiros | Sistema de ficheiros da VM em `/srv/cinestream/media` (originais + HLS) |
| Upload | **tusd** (protocolo tus, resumível) + **tus-js-client** no browser (a mesma biblioteca serve a app móvel) |
| Fila de trabalho | Tabela `jobs` no Postgres com `FOR UPDATE SKIP LOCKED`. Sem Redis |
| Transcode | Um worker Node com **FFmpeg**: sempre para **HLS** (720p + 360p, H.264/AAC) |
| Entrega | **Caddy** serve os ficheiros HLS; cada pedido passa por `forward_auth` na API |
| Player | **hls.js** (Safari usa HLS nativo) |
| Auth | Email + palavra-passe (argon2id), sessões no Postgres. Web: cookie `httpOnly`. App móvel (depois): `Authorization: Bearer`, mesma tabela. Sem OAuth |
| HTTPS | Não na alfa (LAN). Opcional: `tls internal` no Caddy |
| Pagamentos, anúncios, DRM, apps nativas | Fora da alfa |

## Utilizadores de teste (em claro, só alfa)

Criados pelo script de seed. Valem só dentro da VM de alfa; mudar antes de qualquer exposição fora da LAN.

| Papel | Email | Handle | Palavra-passe |
| --- | --- | --- | --- |
| Raiz (testes, vê tudo em `/admin`) | `root@alfa.local` | `root` | `AlfaRoot!2026` |
| Aluno de teste (para testar transferências) | `aluno@alfa.local` | `aluno` | `AlunoTeste!2026` |

O seed cria também a organização **`escola-teste`** ("Escola de Teste", Portugal), com `root` como `owner`.

## Critério de "alfa feita"

1. Um utilizador regista-se, carrega um vídeo do telemóvel e de uma câmara, e vê-o a tocar em menos de alguns minutos depois do upload acabar.
2. Durante o upload e o processamento já consegue preencher metadados e escolher a visibilidade.
3. Um vídeo público aparece na página inicial e na pesquisa; um não listado só abre com o link; um privado só abre para quem gere.
4. O aluno transfere um vídeo para a `escola-teste`; enquanto o pedido está pendente o vídeo não toca para ninguém; ao aceitar fica privado do lado da escola.
5. O dono descarrega o ficheiro original, byte a byte igual ao carregado.
6. De outra máquina da LAN só se consegue abrir a porta 80. Postgres, tusd, API e web não respondem directamente.
7. Todos os cenários de aceitação passam chamando só a API (sem browser), e a app web não importa `packages/core` nem `packages/db` (verificado no CI).

## Relação com o resto da pasta

- [`../briefing.md`](../briefing.md) continua a ser o MVP de streaming (catálogo, SVOD, player). A alfa usa a mesma pipeline (ffprobe → transcode → HLS → player) e o mesmo princípio: **o vídeo não passa pela API**, passa pelo servidor de ficheiros.
- [`../targets-viabilidade.md`](../targets-viabilidade.md) tem a análise de mercado; a secção da fase alfa foi actualizada para apontar para aqui.
- [`../tendencias-empresas.md`](../tendencias-empresas.md) é uma análise separada de opções de empresa.
