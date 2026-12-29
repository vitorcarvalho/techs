# Targets e viabilidade de uma empresa

Complemento ao [`briefing.md`](briefing.md). O briefing descreve **uma** app VOD de nicho. Este ficheiro responde a outra pergunta: **há empresa aqui?** Quem paga, em Portugal ou fora, e o que muda na tecnologia para cada caso.

Pesquisa de suporte feita a 21 de outubro de 2026. Preços de concorrentes são públicos nessa data e podem mudar. Tudo o que diz “hipótese” precisa de entrevistas antes de código.

Para opções de empresa puxadas por tendências (acessibilidade, FAST, localização com IA), ver [`tendencias-empresas.md`](tendencias-empresas.md).

---

## Conclusão primeiro

1. **A tecnologia não é o diferencial.** Uma plataforma VOD white-label já se compra a partir de ~$49–$99/mês (web) e ~$450–$1.550/mês (com apps). Construir “mais um Uscreen/Vodlix” de raiz, genérico e global, perde em preço, apps e marketing.
2. **Escolas de cinema, sozinhas, não chegam para uma empresa em Portugal.** O mercado é de meia dúzia de instituições com orçamentos pequenos. E o modelo Swank/Kanopy (licenciar longas para campus) é um **negócio de direitos**, não de software.
3. **Há uma cunha plausível:** plataforma de **arquivo, exibição e distribuição online para o sector cultural e audiovisual de língua portuguesa** — escolas, festivais, agências de curtas, produtoras independentes, municípios e arquivos. Diferencial: português, regras e pagamentos portugueses (Multibanco, MB WAY, faturação com NIF, IVA), alojamento na UE/RGPD, geo-bloqueio por janela de direitos, e serviço humano (ingest, legendas, curadoria).
4. **Modelo realista no arranque:** serviço produtizado (setup + mensalidade + serviços), não SaaS self-service puro. Software multi-tenant por baixo; venda e onboarding feitos por ti.
5. **Risco honesto:** só Portugal dá dimensão de “negócio de uma pessoa”, não de empresa com equipa. A escala vem de **Brasil/PALOP** e de festivais e escolas **europeus** — e isso pede vendas, não só código.
6. **Vídeo pessoal (telemóvel + NAS, “Plex sem o resto”)** é um produto diferente do briefing. A dor existe; a empresa no consumidor é fraca (Google/Apple de um lado, Immich/Jellyfin/Synology Photos de graça do outro). Serve como cão de guarda da pipeline — não como tese de empresa. A alfa de 21 out foca o portefólio de escolas e alunos; o caso pessoal fica para outra iteração.

**Recomendação:** não criar empresa já. Validar a cunha cultural com 10–15 conversas e 1–2 pilotos pagos (festival ou escola). Enquanto isso, uma **alfa numa VM Linux isolada** (sem cloud pública) prova upload, ingest, HLS e o modelo de portefólio com dono e transferência de propriedade — sem factura de egress. Guia técnico em [`alfa/`](alfa/README.md). Só formalizar empresa com receita recorrente à vista.

---

## Panorama competitivo (sinais públicos)

### White-label OTT (genérico, global)

| Fornecedor | Entrada | Com apps nativas | Nota |
| --- | --- | --- | --- |
| Uscreen | $49/mês (≤100 subs) | ~$449/mês + $0,99/sub | Forte em fitness, educadores, comunidade |
| Vodlix | $99/mês web | $1.550/mês (iOS/Android) | SVOD/TVOD/AVOD; multi-DRM no plano $499 |
| Muvi One | ~$299–$399/mês | +$299–$499 por app | Cobertura de devices larga; custos empilham |
| Vimeo OTT | $1/sub/mês + 10% TVOD | Apps só Enterprise | Marca forte, produto parado |
| Castr | ~$20/mês | — | Mais live/streaming que catálogo |
| VPlayed | Licença única | Sim | Código próprio, preço sob proposta |

Também: Brightcove, JW Player, Kaltura (enterprise/educação), Mux/Cloudflare Stream (infra para quem constrói).

**Leitura:** competir no genérico é competir em preço e cobertura de devices contra empresas com anos de apps TV. O espaço livre está em **vertical + idioma + serviço**, não em features.

### Académico (o texto de apoio)

Swank Digital Campus, Kanopy, Into Film+, Criterion Channel / Criterion on Demand, ACF. O valor deles é o **catálogo licenciado** (dezenas de milhares de títulos) e contratos com bibliotecas. A tecnologia é secundária.

### Portugal (cinema de nicho)

| Quem | O que faz | Implicação |
| --- | --- | --- |
| [Filmin Portugal](https://www.filmin.pt/) | SVOD de cinema de autor, séries, canal de curtas portuguesas (com a Agência da Curta Metragem) | O consumidor cinéfilo português já tem casa. Não competir no B2C. |
| [Cinemateca Digital](https://www.cinemateca.pt/cinemateca-digital.aspx) | 1.700+ filmes portugueses em consulta online; plano de digitalização de 1.000+ títulos | Património já tem player próprio (tecnicamente datado). Possível cliente/parceiro, não alvo fácil. |
| Novocine | Gratuita, cinema em português, um filme de cada vez, apoio ICA | Prova que há vontade de exibição curada, financiada por apoios, não por subscrições. |
| Festivais (IndieLisboa, Doclisboa, Curtas Vila do Conde, Porto/Post/Doc, Monstra, etc.) | Edições online pontuais, geo-bloqueadas, com bilhete | **Alvo forte**: necessidade sazonal e repetida, janelas de direitos, TVOD. |

### Escolas de cinema em Portugal (dimensão)

- **ESTC** (Politécnico de Lisboa, Amadora) — licenciatura em Cinema, **40 vagas** em 2026/27, seis ramos.
- **ESAP** (Porto) — licenciatura em Cinema e Audiovisual.
- **ETIC** (Lisboa) — Cinema e Televisão, BTEC nível 5, turmas até 18; projetos finais exibidos na Cinemateca.
- Outras com cinema/audiovisual/comunicação: Lusófona, Universidade da Beira Interior, Católica (Porto), IPP/ESMAD, Restart, entre outras — confirmar oferta antes de contar.

Ordem de grandeza: **dezenas de instituições**, não centenas, cada uma com algumas centenas de filmes de alunos por ano e orçamento de TI apertado.

---

## Avaliação por target

Escala: **Alta / Média / Baixa** para dor, capacidade de pagar e encaixe com a stack do briefing.

### 1. Escolas de cinema e audiovisual — acervo e montra

**O que precisam (hipótese):** guardar filmes de alunos (curtas, exercícios, finais), acesso privado para júri/docentes, montra pública seleccionada, envio a festivais por link privado, histórico por ano/turma/ramo.

**O que *não* é:** licenciar longas comerciais para aulas (modelo Swank). Isso exige contratos com distribuidores e não é viável de raiz.

| Critério | Avaliação |
| --- | --- |
| Dor | Média — hoje usam Vimeo, Drive, YouTube não listado, discos |
| Capacidade de pagar | Baixa–Média; compras públicas lentas (politécnicos) |
| Mercado PT | Pequeno (dezenas) |
| Global | Grande, mas cada país tem idioma e procurement próprios |
| Encaixe técnico | Alto |

**Alterações/extras face ao briefing** (revistas a 21 out — modelo portefólio):

- **Uma plataforma para todas as escolas e países**, não um tenant por escola. O aluno é dono do seu portefólio e leva-o de uma faculdade para outra; a faculdade é uma organização dentro da plataforma (dona de alguns vídeos, ou só contexto nos metadados).
- **Um só tipo de login.** Cada vídeo tem um dono: uma pessoa ou uma organização. A pessoa age em nome próprio ou como `owner`/`admin` de uma organização.
- **Transferência de propriedade** entre aluno e organização, nos dois sentidos, com aceitação; enquanto pendente o vídeo não é visível para ninguém; aceite, fica privado para o novo dono.
- Visibilidade por obra: privada, não listada (por link), pública.
- Metadados de obra e académicos: realização, elenco, âmbito, sinopse, instituição, país, idiomas, ano, curso, ano lectivo, orientador. Sem avaliação por agora; os campos ficam para quando existir.
- O dono descarrega o **original**; a plataforma guarda-o enquanto o vídeo existir.
- **SSO** institucional (Google Workspace / Microsoft 365) passa a opção para organizações, mais tarde; não substitui a conta do aluno.
- Links privados com expiração para festivais e júris; marca d’água opcional (depois da alfa).
- Legendas multi-idioma (PT/EN no mínimo), depois da alfa.
- Sem Stripe no MVP.

**Financiamento neste modelo (hipótese, fora da alfa):**

| Dono dos direitos | Quem financia |
| --- | --- |
| Aluno | Opcional: patrocínio ou anúncios nos seus vídeos, com parte da receita para o aluno |
| Faculdade | Anúncios da plataforma por omissão; a faculdade paga para os remover dos seus conteúdos. A plataforma não paga à universidade |

Condição: termos de upload com licença para publicidade e declaração de autorizações (actores, música, equipa). Sem isso, nenhum anúncio.

**Veredicto:** bom **cliente-piloto e prova social**, mau mercado sozinho. Entra como parte do vertical cultural (ponto 3). O modelo portefólio é o que a alfa implementa ([`alfa/01-produto.md`](alfa/01-produto.md)).

### 2. White-label genérico de fácil deploy (online-only)

**Ideia:** qualquer criador ou marca lança a sua plataforma VOD em minutos.

| Critério | Avaliação |
| --- | --- |
| Dor | Real, mas já resolvida |
| Concorrência | Muito alta (tabela acima), preços baixos |
| Diferencial possível | Português, pagamentos PT, faturação PT, UE/RGPD, suporte local |
| Encaixe técnico | Médio — exige produto self-service polido |

**Alterações/extras face ao briefing (grandes):**

- Multi-tenancy completa: `tenant_id` em todas as tabelas, isolamento por políticas na base de dados (RLS no Postgres/Supabase).
- Onboarding self-service: criar tenant, tema (logo, cores), domínio próprio com TLS automático (ex.: Cloudflare for SaaS), páginas.
- Pagamentos **do tenant para os utilizadores dele**: Stripe Connect (ou Easypay/ifthenpay para Multibanco e MB WAY). Tu cobras ao tenant à parte.
- Faturação portuguesa certificada para os teus clientes (integração com software certificado).
- Medição de uso (storage, minutos vistos, egress) e limites por plano.
- SVOD + TVOD (aluguer/compra) + cupões; AVOD só depois.
- Apps: **PWA** primeiro; nativas e TV são onde os concorrentes cobram $1.000+/mês — não entrar cedo.
- Suporte, termos, DPA (acordo de tratamento de dados), uptime.

**Veredicto:** **não como posicionamento inicial.** Usar a mesma base técnica, mas vender um vertical. White-label “com cara portuguesa” pode ser uma linha secundária para PMEs locais (formação, ginásios) mais tarde.

### 3. Sector cultural e audiovisual lusófono — **cunha recomendada**

Junta escolas, **festivais**, agências de curtas, produtoras independentes, cineclubes, municípios e arquivos regionais.

**Casos de uso:**

- **Festival online:** catálogo da edição, bilhete por sessão ou passe (TVOD), geo-bloqueio a Portugal, janela de 48–72 h por filme, limite de visualizações, legendas, júri com acesso antecipado.
- **Screening room / mercado:** links privados para programadores, distribuidores e jurados, com registo de quem viu.
- **Distribuição de nicho de produtoras/agências:** catálogo próprio com aluguer, depois de passar nos festivais.
- **Arquivo municipal/regional:** memória audiovisual local, acesso público e escolar.

| Critério | Avaliação |
| --- | --- |
| Dor | Alta nos festivais (sazonal, repetida, prazos curtos); média nos restantes |
| Capacidade de pagar | Média — muitas vezes via apoios (ICA, municípios, Europa Criativa) |
| Mercado PT | Pequeno mas concreto (dezenas de festivais e entidades) |
| Expansão | Brasil e PALOP (idioma), festivais europeus (geo + TVOD é igual) |
| Encaixe técnico | Alto |

**Alterações/extras face ao briefing:**

- Tudo do ponto 1 (multi-tenant, visibilidade, metadados, links privados).
- **Direitos e janelas por título:** território, datas início/fim, nº máximo de visualizações, preço por território.
- **Geo-bloqueio** fiável (por IP na CDN/edge) — requisito contratual dos filmes.
- **Ticketing/TVOD:** bilhete por sessão, passe de festival, códigos de convite/imprensa, Multibanco e MB WAY.
- Programação por **sessões** (agrupar curtas, horários de abertura).
- Relatórios para produtores e financiadores (views por filme e território).
- **DRM** passa a ser provável: distribuidores de longas exigem Widevine/FairPlay; curtas muitas vezes aceitam URLs assinadas + geo + marca d’água. Ter Shaka Packager/Player como caminho.
- Live opcional: Q&A pós-sessão e abertura — encaixa na ordem do briefing (live ocasional + replay).
- Serviço: ingest de ficheiros de cinema (ProRes, DCP→mezzanine), legendagem, curadoria da página.

**Veredicto:** **melhor relação dor / encaixe / diferenciação.** Mesmo assim, PT sozinho é pequeno: o plano tem de incluir Brasil/PALOP ou festivais da UE em 2–3 anos.

### 4. Formação e vídeo interno em empresas (B2B)

Onboarding, formação técnica, comunicação interna com controlo de acesso.

| Critério | Avaliação |
| --- | --- |
| Dor | Média — muitos já usam LMS, SharePoint/Stream, Vimeo |
| Capacidade de pagar | Alta |
| Concorrência | Alta (Microsoft Stream, Kaltura, Vimeo Enterprise, LMS) |
| Encaixe técnico | Médio |

**Extras:** SSO empresarial (SAML/OIDC), grupos/permissões, quizzes ou integração com LMS (SCORM/xAPI), transcrição e pesquisa no conteúdo, conformidade, sem monetização ao utilizador final.

**Veredicto:** receita mais alta, mas afasta-te do cinema e entra em vendas enterprise. Linha possível depois de ter produto estável, não ponto de partida.

### 5. Criadores e estúdios de nicho (fitness, yoga, cursos, religioso)

| Critério | Avaliação |
| --- | --- |
| Dor | Real |
| Concorrência | Muito alta — Uscreen domina fitness/educadores; Subsplash/similares no religioso |
| Diferencial PT | Pagamentos e idioma; pouco mais |
| Encaixe técnico | Alto (é exactamente SVOD) |

**Extras:** comunidade, emails de retenção, trials, apps móveis — o que os concorrentes já vendem.

**Veredicto:** baixo. Só como cliente oportunista local, não como estratégia.

### 6. Universidades em geral — gravação de aulas

**Veredicto:** não. Mercado de lecture capture (Panopto, Kaltura, Echo360) integrado em LMS e procurement público. Fora do encaixe.

### 7. Clubes e federações desportivas

**Veredicto:** não no arranque. O valor está no **live** (que o briefing deixa para depois) e em direitos desportivos.

### 8. Arquivo pessoal — vídeos em casa, telemóvel e NAS

**A ideia:** as pessoas têm anos de vídeo no telemóvel, em discos e numa NAS. Querem uma app simples para **rever a vida**, não um servidor de cinema. O Plex (e o Jellyfin) são “demasiado genéricos”: assumem filmes/séries com ficha da internet, música, TV, utilizadores de homelab. Isto seria só **os teus vídeos**, organizados no tempo, por pessoas e por acontecimentos.

Isto **não é** o briefing (SVOD, Stripe, catálogo editorial). É um arquivo pessoal com player.

#### O que as pessoas usam hoje (2026)

| Caminho | O que resolve | Onde falha para “só os meus vídeos” |
| --- | --- | --- |
| Google Photos / iCloud | Backup do telemóvel, faces, procura | Custa conforme os GB; vídeos longos enchem o plano; a vida antiga em discos fica de fora |
| Plex | Transcode, apps em todas as TVs, família remota | Feito para *media library*; Pass paga (transcode/remoto). Lifetime subiu muito. Demasiado produto |
| Jellyfin | Grátis, local, sem conta | Mesmo paradigma Plex; UX para quem já faz homelab |
| Immich | Backup do telemóvel estilo Google Photos, open source | Fotos primeiro; biblioteca própria, não “aponta à pasta da NAS e não mexas” |
| PhotoPrism | Indexa pastas existentes, EXIF, faces | Sem app nativa forte; mais arquivo fotográfico |
| Synology Photos (e equivalentes NAS) | Já está na máquina que a pessoa comprou | Prende ao fabricante; vídeo é secundário |

A queixa “o Plex tem coisas que não me interessam” é verdadeira. O sítio livre seria: **vídeo doméstico primeiro** (crianças, férias, câmara velha, GoPro), **ler pastas que já existem** sem as engolir, timeline por data, pessoas, sítios, partilha simples com família (avós no browser), sem biblioteca de filmes.

#### Como empresa

| Critério | Avaliação |
| --- | --- |
| Dor | Média–Alta (toda a gente tem o caos; pouca gente paga para o arrumar) |
| Capacidade de pagar | Baixa no self-host (esperam grátis); Média se hospedares tu (mas o storage come a margem) |
| Mercado PT | Grande em utilizadores, pequeno em receita |
| Global | Enorme, já ocupado |
| Encaixe com o briefing | Médio na pipeline (FFmpeg, HLS, player, metadata); baixo no resto (sem Stripe, DRM, rails editoriais) |
| Concorrência | Muito alta |

Dois modelos de negócio, os dois maus no arranque:

1. **SaaS na cloud a guardar os vídeos deles.** Competes com Google/Apple. Vídeo doméstico é pesado (HEVC 4K). Egress e encoding destroem a margem. RGPD ajuda o discurso, não paga os discos.
2. **Software na NAS / PC deles (licença).** Competes com Immich e Jellyfin a €0 e com o Photos que veio com a Synology. Quem tem NAS costuma ser o utilizador que instala Docker de graça. Quem não tem NAS não instala o teu servidor.

Um terceiro modelo — **híbrido** (índice e app na cloud, ficheiros ficam na NAS, acesso remoto via túnel) — é o Plex. Exige NAT, relay, confiança e suporte. Não é alfa.

**Veredicto:** **não como tese de empresa.** Sim como **produto de aprendizagem e alfa**, e como história (“o teu arquivo, não o da Netflix”) que mais tarde pode vestir o arquivo de uma escola ou de uma família de cineasta. Se no futuro houver venda, seria pacote para NAS / um clique, preço único baixo — não SaaS global.

**Alterações/extras face ao briefing:**

- **Ingest passivo:** montar pastas (`/volume1/video/familia`) e indexar; não obrigar upload para o teu bucket.
- **Ingest activo:** backup do telemóvel (iOS/Android) — aqui o Immich já ganhou; só vale se for o núcleo, não um extra.
- Formatos sujos: HEVC/H.265 do iPhone, MOV, AVI/MPEG de câmara antiga, vertical, GoPro, MKV. Transcode para HLS só quando o browser não toca nativo (direct play primeiro — poupa CPU).
- Catálogo **timeline**, não rails editoriais: ano → mês → dia → evento. Faces e GPS se existirem no EXIF; sem ficha IMDb.
- Sem Stripe, SVOD, ads, DRM, geo de direitos.
- Contas: dono + família (partilha por link ou utilizador), não tenants B2B.
- Deduplicação, originais intocáveis, checksum.
- TV: Chromecast/AirPlay chega; apps Tizen/webOS não.
- Hardware: transcode HEVC pede iGPU ou máquina decente. Numa NAS ARM antiga o produto morre.

---

### 9. Teatros, orquestras e artes performativas

Gravação de espectáculos para VOD pago ou arquivo.

| Critério | Avaliação |
| --- | --- |
| Dor | Média |
| Pagar | Baixa–Média (apoios públicos) |
| Encaixe | Alto, idêntico ao cultural |

**Veredicto:** **adjacente ao ponto 3** — mesmo produto, mesmo comprador-tipo (cultura financiada). Bom segundo segmento.

---

## Matriz resumida

| Target | Dor | Paga | Concorrência | Encaixe | Recomendação |
| --- | --- | --- | --- | --- | --- |
| Escolas de cinema (portefólio do aluno + montra) | Média | Baixa–Média | Baixa (usam Vimeo/Drive) | Alto | Piloto, dentro do vertical cultural; modelo da alfa |
| Licenciamento académico (tipo Swank) | Alta | Média | Alta | Baixo (é direitos) | Não |
| White-label genérico | Média | Média | Muito alta | Médio | Não como arranque |
| **Cultural/audiovisual lusófono (festivais, agências, arquivos)** | **Alta** | Média | Baixa–Média | **Alto** | **Cunha** |
| Artes performativas | Média | Baixa–Média | Baixa | Alto | Segundo segmento |
| Vídeo interno empresas | Média | Alta | Alta | Médio | Mais tarde |
| Criadores/fitness/religioso | Média | Média | Muito alta | Alto | Não |
| Universidades (aulas) | Média | Média | Alta | Baixo | Não |
| Desporto | Alta | Média | Alta | Baixo (live) | Não |
| **Arquivo pessoal (casa / NAS / telemóvel)** | Média–Alta | Baixa | Muito alta | Médio (só pipeline) | **Dogfood, não empresa; fora da alfa actual** |

---

## Fase alfa — tudo numa VM Linux isolada (sem cloud pública)

Isto **faz sentido**, e é o único arranque barato enquanto não há clientes. **Guia técnico completo: [`alfa/`](alfa/README.md)** (iteração de 21 out). Esta secção resume as decisões.

**O que é:** uma VM Ubuntu Server com `docker compose` (Caddy, API, app web Next.js, tusd, worker FFmpeg, Postgres). A lógica de negócio fica toda na API; a app web é só interface, para que uma futura app móvel reutilize a API e o código cliente ([`alfa/07-api-e-clientes.md`](alfa/07-api-e-clientes.md)). Vídeos e base de dados num disco de dados da própria VM. De fora só se chega à porta 80, à interface web, como visitante ou utilizador registado. Zero AWS/R2/Stripe/Mux/Cloudflare.

**Mudou em relação à primeira versão desta secção:** já não é um `compose` no Mac a indexar pastas da NAS, sem login. Os vídeos entram **só por upload no browser**, há **contas desde o primeiro dia** (com um utilizador `root` de testes) e o produto da alfa é o **modelo portefólio** (dono pessoa ou organização, transferência de propriedade, visibilidade pública / não listada / privada). O caso do arquivo pessoal em NAS fica de fora desta iteração.

**O que prova**

- Pipeline: upload resumível → ffprobe → transcode → HLS (720p + 360p) → player, ao estilo YouTube Studio: o vídeo fica disponível para o dono logo a seguir à ingestão.
- Formatos reais de telemóvel, câmara e ProRes de escola.
- O modelo de produto: login único, organizações, propriedade, transferência, visibilidade, metadados de obra, download do original.
- Custos zero de egress; iteras à noite sem factura.

**O que *não* prova**

- Se alguém paga.
- Acesso fora da LAN (HTTPS, domínio, CDN).
- Facturação, anúncios, geo-bloqueio, picos de festival.
- Backup fora da VM — a alfa só faz dump diário da base de dados e depende de snapshots do hipervisor para os vídeos.

**Arquitectura alfa**

```text
browser (LAN)        (mais tarde: app móvel → mesma /api/v1)
   → Caddy :80 ── /api/v1/* ──→ API (regras de negócio) ──→ Postgres
             ├── /files/* ──→ tusd (upload resumível) ──hooks──→ API
             ├── /media/* ──→ ficheiros HLS / originais (autorizados pela API)
             └── resto ──→ app web Next.js (só interface; fala com a API)
worker FFmpeg ←── fila em Postgres ──→ hls/ no disco de dados
```

Regras da alfa:

1. **Uma plataforma para todas as instituições.** Nada de tenant por escola.
2. O vídeo nunca passa pela API nem pela app web: upload pelo tusd, reprodução e download pelo Caddy.
3. Transcode sempre para HLS (um só caminho; sem direct play nesta fase).
4. Backend mínimo: fila em Postgres, sem Redis, um worker, um transcode de cada vez. Mínimo não quer dizer misturado: regras na API, nunca na app web.
5. Sem túnel para a internet até a LAN estar estável.
6. Um `compose up` e um README. Se precisares de um dia para instalar, a alfa falhou o teste de simplicidade.
7. Hardware honesto: 4 vCPU fazem 720p+360p perto do tempo real; 4K HEVC demora.

**Quando sair da alfa:** um piloto pago pede máquina acessível de fora, HTTPS e backups. Aí sim cloud na UE (ou o servidor do cliente), com object storage e CDN no mesmo layout de pastas. Não antecipar.

---

## Base técnica comum (o que muda no briefing para ser empresa)

O briefing é **single-tenant**. Para qualquer target B2B:

1. **Multi-tenancy desde o dia um** — `tenant_id`, RLS, storage por prefixo de tenant, CDN com paths por tenant. **Excepção decidida a 21 out:** no modelo portefólio (escolas, alunos) não há tenant por instituição; o acesso decide-se pelo **dono do vídeo** (pessoa ou organização) e pela visibilidade. Tenants com tema e domínio próprios só se aparecer um cliente white-label (festival, arquivo).
2. **Tema e domínio por tenant** — logo, cores, textos, domínio próprio com TLS.
3. **Modelo de direitos** — janelas, territórios, limites de views, visibilidade por obra.
4. **Pagamentos em dois níveis** — tu → tenant (subscrição B2B, fatura PT); tenant → público (Stripe Connect e/ou gateway com Multibanco/MB WAY).
5. **Admin por tenant e super-admin teu.**
6. **Medição de custos por tenant** — storage, encoding, egress; é aí que a margem se perde.
7. **Ingest profissional** — ficheiros grandes (upload resumível), ProRes, legendas SRT/VTT, verificação.
8. **PWA antes de nativas.** TV (Tizen, webOS, Roku, Apple TV) só quando um cliente pagar por isso.
9. **Opção B do briefing passa a ser séria:** Mux ou Cloudflare Stream por baixo reduzem o risco de operar encoding/CDN sozinho. Pipeline própria (FFmpeg) fica para aprender ou reduzir custo depois.

---

## Contas de viabilidade (ordem de grandeza, a validar)

Cenário **só Portugal, vertical cultural**, preço médio €150–€300/mês por tenant + setup €500–€1.500 + serviços:

| Tenants activos | Receita recorrente anual (aprox.) |
| --- | --- |
| 10 | €18k–€36k |
| 30 | €54k–€108k |
| 60 | €108k–€216k |

Antes de custos de vídeo (egress de festivais concentra-se em poucos dias), impostos e o teu tempo. **30 clientes recorrentes em Portugal já é difícil** neste sector; por isso a expansão lusófona/UE não é opcional se o objectivo é empresa e não projecto.

Festivais trazem picos: margem depende de passar egress e DRM ao cliente (preço por visualização/bilhete ou por GB acima de um patamar).

Possíveis apoios a investigar (verificar regras e calendários actuais): ICA, Portugal 2030, Europa Criativa — MEDIA (distribuição online e ferramentas inovadoras), municípios. Apoios ajudam o **cliente** a pagar; não substituem clientes.

---

## Validação antes de código

1. **10–15 conversas:** 3–4 escolas, 4–5 festivais, 2 agências/distribuidores de curtas, 2 municípios/arquivos, 1–2 teatros.
2. Perguntas: o que usam hoje, quanto pagam, quem decide e com que orçamento, o que falhou na última edição online, que exigências de direitos/DRM têm, se pagariam setup + mensalidade.
3. **Critério para avançar:** 2 cartas de intenção ou pilotos pagos (mesmo baratos) e um caso de festival com datas reais.
4. Piloto técnico: stack do briefing + multi-tenant mínimo + geo-bloqueio + links privados + TVOD simples. Sem apps nativas, sem AVOD.

---

## Riscos

- **Direitos e responsabilidade:** hospedar obras de terceiros exige contratos, autorizações e processo de remoção. Sem isto não há produto B2B.
- **Picos de custo** em festivais (egress, DRM por licença).
- **Ciclos de venda públicos** (escolas, municípios) lentos.
- **Dependência de apoios** do sector cultural.
- **Capacidade de uma pessoa:** produto, vendas, suporte e operação de eventos ao mesmo tempo. Com uma procura de emprego em curso, isto é projecto paralelo até haver receita.
- **Concorrentes descerem ao vertical** (Filmin, Vimeo, Vodlix com plano festivais) — o fosso tem de ser relação, serviço e idioma.

---

## Ideias rejeitadas e porquê

- **Catálogo licenciado para escolas (modelo Swank/Kanopy):** exige comprar direitos a distribuidores e escala de catálogo. É um negócio de licenciamento.
- **Mais um SVOD de cinema para consumidores em PT:** a Filmin ocupa o espaço; a Novocine mostra que o gratuito curado vive de apoios.
- **White-label global self-service:** concorrência com anos de apps TV e preços de $49/mês.
- **Desporto e aulas universitárias:** o valor está no live ou em LMS, fora da proposta.
- **SaaS de vídeos pessoais na cloud:** compete com Google Photos/iCloud no preço do GB; self-host compete com Immich/Jellyfin a €0. A UX “só os meus vídeos, não o Plex” é boa para alfa, má como única tese de empresa.

---

## Próximo passo sugerido

Escrever um **one-pager de proposta** para festivais e escolas (problema, o que entregas no piloto, preço indicativo) e usá-lo nas conversas de validação. Em paralelo, construir a alfa segundo [`alfa/06-plano-de-implementacao.md`](alfa/06-plano-de-implementacao.md) — dá uma demonstração real para essas conversas.
