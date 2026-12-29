# Tendências e empresas pequenas viáveis (até ~15 pessoas)

Complemento a [`briefing.md`](briefing.md) e [`targets-viabilidade.md`](targets-viabilidade.md). Esses dois partiam de uma pergunta estreita: *“que plataforma construo e a quem a vendo?”* A resposta foi fraca porque plataformas VOD já são uma mercadoria.

Este ficheiro muda a pergunta: **que mudanças no mercado estão a criar procura obrigatória ou nova, onde uma equipa pequena com saber de streaming ganha?** Procurei sinais concretos (regulação, receitas, adopção) a 21 de outubro de 2026. Números de mercado vêm de relatórios de terceiros. Os números de receita e equipa são hipóteses de trabalho, não dados.

---

## Resumo

| # | Empresa | Tendência que a puxa | Encaixe com o teu perfil | Arranque com receita | Veredicto |
| --- | --- | --- | --- | --- | --- |
| **1** | **Estúdio de apps de streaming multi-device + acessibilidade (EAA)** | Lei europeia de acessibilidade em vigor desde junho de 2025; FAST e smart TVs a multiplicar apps | **Muito alto** | Sim, serviços desde o mês 1 | **Melhor aposta** |
| **2** | **Fábrica de canais FAST para conteúdo em português** | FAST na Europa Ocidental $1,9 mil M (2026) → $3,4 mil M (2031); Portugal quase vazio | Alto (linear a partir de VOD, ads, SCTE-35) | Parcial (setup + operação) | **Segunda aposta** |
| 3 | Localização com IA para português europeu e PALOP, com revisão humana e conformidade com o AI Act | Dobragem com IA a crescer ~25%/ano; AI Act obriga a assinalar áudio sintético desde agosto de 2026 | Médio (pipeline e player sim; linguística não) | Sim | Boa com sócio linguístico |
| 4 | Refinaria de arquivos audiovisuais para licenciar a modelos de IA | Laboratórios pagam por vídeo com direitos limpos; mediana pública ~$42/hora de vídeo | Médio (ingest, metadados, pipeline) | Lento (direitos) | Linha secundária, não núcleo |
| 5 | Analytics de qualidade de experiência (QoE) acessível para operadores pequenos | Proliferação de FAST/OTT pequenos sem orçamento para ferramentas enterprise | Alto (Conviva, telemetria de player) | Lento (produto) | Possível, mercado com rivais |
| 6 | Operador local de streaming de desporto amador (câmaras com IA) | Veo em 40 000+ clubes; câmaras a $799; clubes são o segmento que mais cresce | Médio (live é o núcleo) | Sim, com parcerias | Local, margem dependente de patrocínio |
| 7 | Micro-dramas verticais | $3,6 mil M fora da China em 2026; Europa cedo mas paga mais por download | Baixo (é produção e aquisição de utilizadores) | Não | Não para ti |

**Recomendação:** começar pela **1** (receita imediata, encaixe directo com o teu trabalho na Sky). Usar os clientes da 1 para descobrir se a **2** ou a **3** viram produto. É assim que empresas de 10–15 pessoas neste sector costumam nascer: serviço primeiro, produto a partir das dores repetidas.

**Antes de tudo:** confirmar no contrato da Sky cláusulas de não concorrência e de não aliciamento (clientes, fornecedores e colegas). Afecta a quem podes vender no primeiro ano.

---

## 1. Estúdio de apps de streaming multi-device + acessibilidade

### Tendência e evidência

- O **European Accessibility Act (EAA)** aplica-se desde **28 de junho de 2025** a serviços que dão acesso a media audiovisual: sites, apps móveis, apps de smart TV e set-top box, guias de programação (EPG). Têm de ser acessíveis, mostrar que conteúdos têm legendas/audiodescrição/língua gestual, transmitir esses recursos sincronizados e com qualidade, e deixar o utilizador ajustá-los (tamanho da legenda, volume da audiodescrição). A fiscalização é nacional, com queixas e medidas correctivas (ex.: Arcom em França, Coimisiún na Meán na Irlanda).
- **FAST e smart TVs a multiplicar ecrãs:** só na Europa Ocidental há 7 500+ canais FAST (34% mais num ano); LG Channels, Samsung TV Plus, Rakuten TV e VIDAA (Hisense) cresceram sobretudo por virem instalados nas TVs. Cada operador que quer estar nesses ecrãs precisa de apps Tizen, webOS, VIDAA, Android TV, Roku, Apple TV.

### Requisito novo das pessoas/empresas

Broadcasters, VOD regionais, operadoras e canais FAST têm de **pôr apps em 6–10 plataformas** e **provar acessibilidade**. As agências de acessibilidade clássicas sabem de websites; quase nenhuma sabe de foco em comando de TV, leitores de ecrã em Tizen/webOS, legendas em Shaka/ExoPlayer/AVPlayer, ou de EPG.

### O que a empresa vende

1. **Auditoria EAA de serviços de vídeo** (web, mobile, TV, EPG, player): relatório, plano de correcção, declaração de acessibilidade. Pacote fixo.
2. **Correcção e desenvolvimento** de apps e players multi-device (LightningJS, React Native TV, Tizen/webOS, Android TV, tvOS, Roku).
3. **Retainer** de conformidade (testes por release, monitorização, resposta a queixas).

### Encaixe contigo

Directo: és arquitecto de cliente e apps em iOS, Android, Web, Roku, Apple TV, smart TVs, set-top boxes, consolas, Chromecast e LightningJS, e fizeste player (legendas, ads, DRM, QoE). Não precisas de inventar competência; precisas de a vender.

### Equipa até 15

Fundador (arquitectura + vendas técnicas) · 1 especialista em acessibilidade (WCAG/EN 301 549, testes com utilizadores) · 6–9 engenheiros (TV/web, mobile, Roku) · 1–2 QA com dispositivos reais · 1 gestor de projecto / delivery · parte-time jurídico/financeiro.

### Modelo e ordem de grandeza (hipótese)

- Auditoria: **€8k–€30k** por serviço, consoante plataformas.
- Desenvolvimento nearshore a partir de Lisboa: **€400–€650/dia**.
- 10 pessoas faturáveis × ~200 dias × €500 ≈ **€1 M/ano** de faturação; margem típica de consultora pequena.

### Clientes

Portugal: operadoras com box e app (MEO, NOS, Vodafone), RTP Play, SIC/TVI streaming, Rakuten e canais FAST com presença local. Fora: broadcasters e VOD regionais no Reino Unido, Irlanda, Benelux, nórdicos, DACH — Lisboa é nearshore barato e no mesmo fuso que Londres.

### Concorrência

Grandes integradores de OTT (Accedo, 24i, Zappware, entre outros) e agências de acessibilidade web. O buraco: **pequeno, especialista, rápido, com acessibilidade em TV como competência central**.

### Riscos

Fiscalização desigual por país (alguns operadores adiam). Venda de serviços depende do fundador. Concorrência de preço com offshore. Mitigação: começar por auditorias (venda curta) que abrem projectos.

### Primeiros 90 dias

1. Checklist própria EAA para serviços de vídeo (web, TV, EPG, player) e uma auditoria-demonstração de uma app pública (sem nomear o cliente).
2. 20 conversas com responsáveis de produto/engenharia em broadcasters e VOD europeus.
3. Primeiro contrato de auditoria; primeiro freelancer de acessibilidade.

**Sinal para parar:** zero auditorias pagas em 6 meses.

---

## 2. Fábrica de canais FAST para conteúdo em português

### Tendência e evidência

- FAST na Europa Ocidental: **$1,9 mil M em 2026 → $3,4 mil M em 2031** (3Vision). Plataformas embutidas nas TVs ganham; broadcasters nacionais estão a pôr canais na Samsung TV Plus e na LG Channels.
- **Portugal:** segundo o mesmo tracker, a Rakuten TV é a única plataforma FAST com oferta significativa no país; Samsung e LG ainda concentram as grandes listas noutros mercados. **Brasil** é um mercado FAST grande em português.

### Requisito novo

Donos de catálogos portugueses (produtoras, distribuidoras, arquivos, canais temáticos, criadores grandes) têm conteúdo parado e não sabem transformá-lo num canal linear com publicidade, com metadados de EPG, marcadores de anúncios e entrega às plataformas.

### O que a empresa vende

Canal “chave na mão”: curadoria/grelha a partir do VOD → playout em cloud → marcadores SCTE-35 → inserção de anúncios (SSAI) → EPG → entrega a Rakuten/Samsung/LG/VIDAA. Mais operação mensal e relatórios. Opcional: venda de publicidade com uma rede de anúncios parceira.

### Encaixe contigo

Alto. O briefing já trata **linear a partir de VOD** como a via recomendada. Conheces ads no player (CSAI/SSAI, FreeWheel), marcadores e QoE.

### Equipa até 15

Fundador · 2–3 engenheiros de playout/vídeo · 1 operador/NOC · 1–2 programadores de grelha/curadores · 1 pessoa de parcerias/ads · edição/metadados.

### Modelo (hipótese)

Setup **€5k–€20k** por canal; operação **€1,5k–€5k/mês** por canal; ou partilha de receita publicitária. 15–30 canais tornam a empresa sustentável. CPMs em Portugal são baixos: é preciso **Brasil + Portugal + comunidades lusófonas na Europa**.

### Concorrência

Fornecedores de playout em cloud (Amagi, Wurl e semelhantes) e agregadores. Diferencial: catálogo e relações lusófonas, curadoria, serviço próximo.

### Riscos

Receita publicitária volátil. Plataformas decidem quem entra. Direitos FAST (janelas) do catálogo têm de estar limpos. Mitigação: cobrar setup e operação, não viver só de partilha de anúncios.

### Primeiros 90 dias

1. Montar um canal piloto com conteúdo de domínio público ou cedido (ex.: arquivo, curtas) usando a fase alfa local do `targets-viabilidade.md` + playout.
2. Conversar com 10 donos de catálogo (produtoras, distribuidoras, arquivos) e com 2 plataformas FAST sobre requisitos de entrada.
3. Assinar um primeiro canal com setup pago.

**Sinal para parar:** plataformas sem interesse em canais portugueses e donos de catálogo sem direitos FAST.

---

## 3. Localização com IA para português europeu e PALOP

### Tendência e evidência

- Dobragem com IA para OTT: **~$0,75 mil M (2026) → ~$2,45 mil M (2031)** (Mordor Intelligence); localização com IA ~$0,91 mil M em 2026.
- O português é das línguas de destino mais usadas em dobragem com IA, mas puxado sobretudo pelo **Brasil**. O **português europeu** fica para trás, tal como o português dos PALOP.
- **AI Act da UE:** obrigações de assinalar conteúdo sintético (incluindo áudio dobrado por IA) aplicam-se a partir de **2 de agosto de 2026**. Mercados europeus de dobragem têm resistência sindical — favorece fluxos **híbridos com revisão humana**, auditáveis.

### O que a empresa vende

Legendagem, legendas para surdos e audiodescrição (ligação directa ao ponto 1 e ao EAA), dobragem com IA e revisão humana, em PT-PT, PT-BR e variantes africanas. Com registo de consentimento de vozes e marcação conforme o AI Act. Clientes: produtoras portuguesas que vendem para fora, plataformas que entram em Portugal, formação corporativa, criadores, museus.

### Encaixe contigo

Médio: pipeline, formatos de legendas, players e entrega são teus. Precisas de **sócio de tradução/legendagem**.

### Equipa

Fundador técnico · sócio linguístico · 4–8 revisores/tradutores · 1–2 engenheiros · vendas. Até 15.

### Riscos

Ferramentas de IA viram mercadoria; o valor está na qualidade PT-PT, nos acessíveis (legendas para surdos, audiodescrição) e na conformidade. Concorrência de estúdios de legendagem existentes.

**Melhor como extensão da empresa 1** (acessibilidade inclui legendas e audiodescrição) do que como empresa separada no início.

---

## 4. Refinaria de arquivos para licenciar a modelos de IA

### Tendência e evidência

- Laboratórios de IA compram vídeo com direitos limpos por intermediários. Preços públicos muito dispersos: referência de **$1–$4/minuto**, mas a mediana de vendas registadas ronda **$42 por hora de vídeo**; agregadores costumam partilhar receita 50/50; uma empresa do sector reporta pipeline de dezenas de milhões e crescimento forte em 2025.
- Vídeo em **português** é escasso para modelos multimodais.

### O que a empresa faria

Ajudar produtoras, televisões regionais e arquivos a **limpar direitos, gerar metadados, empacotar e licenciar** coleções a laboratórios ou agregadores — com regras éticas e de privacidade.

### Avaliação

Encaixe técnico bom (ingest, metadados, pipeline). Mas a matemática exige dezenas de milhares de horas com direitos limpos, e o trabalho pesado é jurídico. Ex.: 20 000 h × $42 ≈ $840k bruto, metade para o agregador. **Linha de receita adicional** para quem já gere arquivos (ponto 2 ou vertical cultural), não empresa por si.

---

## 5. Analytics de QoE para operadores pequenos

Ferramentas enterprise (tipo Conviva) são caras; operadores FAST/VOD pequenos precisam de saber arranque, buffering, erros por dispositivo e CDN. Há rivais com preços acessíveis (Mux Data, NPAW/Youbora em Espanha, Bitmovin Analytics). Diferencial possível: dados alojados na UE, standards abertos (CMCD), integração simples com TVs. Encaixe alto contigo; é produto com venda lenta. **Melhor como módulo da empresa 1 ou 2** do que como arranque.

---

## 6. Desporto amador com câmaras de IA

Veo está em 40 000+ clubes e já é perto de rentável; câmaras PTZ a $799 com streaming incluído; clubes são o segmento que mais cresce. Em Portugal, futebol e futsal de formação e associações distritais são enormes. Uma empresa local pode ser **operador**: câmaras + streaming + highlights + patrocínio local, em parceria com associações. Encaixe médio (live é o núcleo, não o VOD do briefing). Margem depende de patrocinadores e de não competir de frente com o próprio fabricante.

### 6.1 Ténis em concreto

Há procura, mas **não no ténis profissional** e **não como plataforma VOD genérica**. O dinheiro está no clube, na academia e no torneio pequeno. Pesquisa a 21 de outubro de 2026.

#### Três camadas, três verdades

| Camada | Quem já manda | Há espaço? |
| --- | --- | --- |
| ATP / WTA / Grand Slams | ATP Media (Tennis TV), Tennis Channel, direitos nacionais (ex.: Eurosport / Discovery) | **Não.** Direitos fechados, apps maduras, FAST já em estudo pelos donos dos direitos. |
| Circuitos em Portugal (ATP Challenger, ITF, WTA 125, nacionais) | A FPT já fez transmissões de 9 ATP Challenger, 1 WTA 125 e 1 ITF W100 em 2024. Challenger TV cobre parte. Qualidade e cobertura de campos laterais são irregulares. | **Pequeno.** Produção “chave na mão” para organizadores (clubes, autarquias, FPT) que não querem uma equipa de TV. |
| Clubes, academias, juvenis, veteranos | SwingVision, PlaySight, Wingfield, Mojjo, SportReTiNA, Pixellot | **Sim, como operador/instalador**, não como concorrente de IA. |

#### Tamanho do mercado em Portugal

- **~27 000 federados** em 2024 (ligeira descida de 2,3%). 115 clubes no programa Play and Stay da FPT. Calendário nacional cheio (regionais, Smashtour, veteranos, juvenis) mas **orçamentos de clube baixos**.
- Comparação útil: padel em Portugal, em outubro de 2026, tinha **176 clubes e 734 campos**, ~€2,7 M de reservas medidas no último mês (Padelnomics). O padel já pensa em campo como negócio; o ténis muitas vezes ainda pensa em clube associativo.
- Conclusão de escala: **ténis só em Portugal não sustenta 15 pessoas**. Precisa de Península Ibérica, academias, e/ou raquete (ténis + padel + pickleball).

#### O que as pessoas realmente querem (requisito novo)

Não é “mais uma Netflix de ténis”. É:

1. **Pais de juvenis:** ver o jogo do filho em directo ou no telemóvel, sem ir ao campo. Pagam pouco, mas pagam todos os fins de semana.
2. **Treinadores e academias:** vídeo cortado por ponto, estatísticas, linha electrónica. Já pagam SwingVision / Wingfield / PlaySight.
3. **Clubes:** diferenciar a quota (campo “inteligente”), aumentar taxa de inscrição em torneios, vender o replay.
4. **Organizadores de ITF / Challenger / nacionais:** um feed decente no YouTube/Twitch com overlay de resultado, sem camião de OBs.

SwingVision (oficial da LTA, Tennis Australia e ITA; 200 000+ jogadores a gravar por mês, 500 000+ utilizadores) resolve (1) e (2) com um iPhone. Wingfield (~$5k hardware + $100–$200/mês) e PlaySight resolvem o campo permanente. **Não faz sentido construir outra câmara de IA.**

#### O que uma empresa tua de ≤15 pessoas poderia vender

**A — Operador de raquete para clubes e academias (Ibéria).** Instalas e operas hardware já existente (Swing Court, Wingfield, PlaySight, Pixellot): rede, armazenamento, página de replay por QR, integração com reservas (Playtomic / TieSports). Cobra instalação + retainer. Margem de serviços, não de produto. Encaixa no teu perfil (streaming, player, multi-device). Competes com o próprio fabricante e com integradores locais.

**B — Produção de torneio sem camião.** Pacote de 1–4 câmaras, gráfico de resultado, SSAI/YouTube, arquivo por jogo, para ITF, nacionais e circuitos seniores. A FPT já transmite os internacionais grandes; o buraco são campos 2–4, regionais e provas de clube. Receita por evento (€1,5k–€8k) + arquivo. Sazonal.

**C — Canal / VOD de ténis português.** Arquivo fino, direitos fragmentados, audiência pequena. **Não.**

#### Matemática honesta (hipótese)

- 40 clubes ibéricos × €250/mês de operação + 8 academias × €500/mês ≈ **€168k/ano**. Não chega para 15 pessoas.
- Somar 80 eventos/ano × €3k médios ≈ **+€240k**. Ainda é empresa de 4–8 pessoas, não de 15.
- Só fecha a 10–15 pessoas se incluir **padel** (mais campos, mais horas, mais disposição a pagar) ou se fores o operador preferencial de uma federação/associação com contrato âncora.

#### Veredicto

- **Potencial real:** sim, no clube e no torneio pequeno, como **serviço de operação e produção**, não como app de ténis.
- **Como empresa só de ténis em Portugal:** fraco. Federados a descer, concorrência de apps de telemóvel, padel a crescer mais depressa.
- **Como vertical de raquete (ténis + padel) na Ibéria, âncora num contrato com academias ou FPT/associações:** possível, 5–10 pessoas.
- **Encaixe contigo:** médio. Sabes de player e entrega; não tens vantagem em visão computacional nem em treino desportivo. Pior arranque do que a empresa 1 (EAA), porque a venda é clube a clube e o produto de IA já está tomado.

**Sinal para avançar:** 10 conversas com academias (Lisboa, Oeiras, Estoril, Porto, Algarve) e 2 com a FPT / associações sobre produção de regionais. Se ninguém pagar instalação nem retainer, para. Uma conversa com a TieSports vale mais do que 10 clubes — ver 6.2.

**Sinal para não avançar:** se a ideia for “plataforma onde se vê ténis”. Isso já existe e não te precisa.

#### 6.2 Canal de distribuição: TieSports / TiePlayer

A ideia de **não vender clube a clube**, e sim meter transmissão no sítio onde os clubes já organizam torneios sociais, é a via certa. TieSports (Loulé, 2017) é o sistema operativo de raquete em Portugal: TieManager (clube), TiePlayer (jogador; ~500k utilizadores, 400+ clubes, 20k+ torneios), TieCoach, e o portal de provas em tietennis.com / portal.tiesports.com. Têm API e webhooks. O módulo de torneios já faz o que o clube odeia fazer à mão: inscrições, sorteio, campos, resultados em directo, página do evento.

**Já não está vazio.** Em fevereiro de 2026 a TiePlayer anunciou a Matchlytics como parceiro oficial de vídeo com IA **para padel**: o jogador reserva um campo com câmara, joga, e o replay + highlights + relatório ficam na app. A Matchlytics vende à parte câmara permanente (~€50–€60/campo/mês, ou modelo com partilha de receita), **live para YouTube/Instagram**, overlays de resultado e de patrocinador. O lugar “gravação automática de padel na TiePlayer” está ocupado.

O que a Matchlytics **não** cobre bem, e é exactamente o teu exemplo:

| Necessidade do torneio social | Matchlytics hoje | Buraco |
| --- | --- | --- |
| Campo de padel com câmara fixa, replay depois do jogo | Sim, na TiePlayer | — |
| Live **dentro** da TiePlayer / página do torneio (não só YouTube) | Não visível no produto TieSports | Sim |
| Ténis (geometria diferente, 1 câmara atrás da baseline) | Parceria anunciada para padel | Sim |
| Prova social num clube **sem** câmaras instaladas (fim de semana, 4–8 campos) | Hardware permanente | Sim — kit portátil de evento |
| Quadros federados em tietennis.com (juvenis, veteranos, Smashtour) | Companion de resultados, sem vídeo | Sim |

**O que vender, então — não “uma app de streaming”, e sim um módulo de evento:**

1. **Produto para a TieSports (B2B2C):** player embebido na página do torneio e na TiePlayer, ligado ao jogo do quadro (campo, hora, jogadores, resultado). A TieSports fica dona da experiência; tu ficas o motor de ingestão/CDN/VOD.
2. **Serviço simples para o clube:** kit de fim de semana (1–4 câmaras + encoder + overlay de resultado a partir do TieManager) **ou** “liga o telemóvel/câmara do clube e aparece no evento”. Preço por prova (€300–€1 500 consoante campos) ou extra na inscrição (€2–€5/jogador). Sem instalar nada de permanente.
3. **Operação tua nas provas âncora** (primeiros 6–12 meses): tu montas, eles distribuem. Serve de prova à TieSports sem eles contratarem uma equipa de vídeo.

**Porque esta conversa vale mais do que 40 clubes:** um acordo com a TieSports dá distribuição a 400 clubes e ao calendário que já vive no portal. Vender o mesmo serviço clube a clube é o caminho lento.

**Riscos honestos**

- A TieSports pode alargar a Matchlytics a live-in-app e a ténis. São o incumbente; abordá-los cedo é melhor do que competir em silêncio.
- O clube social não quer hardware. Se o teu “simples” exigir tripé, 4G estável e alguém a apontar a câmara, a adesão cai. O produto tem de ser: *criar o torneio no TieManager → ligar streaming neste jogo → partilhar o link*.
- Quem paga: o clube (pacote do evento), o patrocinador do torneio (overlay), ou o jogador (replay). Patrocinador local de torneio social é a via mais realista; o jogador já paga inscrição e resiste a mais um extra.
- Não constróis a TiePlayer. Constróis o **pipe** (ingest, live, VOD curto, player). Sem o acordo, voltas ao ponto 6.1.

**Como abordar (uma reunião, não um produto)**

Pergunta a validar, não pitch de plataforma: *“Para torneios sociais e provas em tietennis.com, os clubes pedem vídeo ao vivo na página do evento? A Matchlytics cobre padel com câmara fixa; e o clube que no sábado tem 6 jogos em simultâneo sem câmaras?”* Se disserem que não há procura, para. Se disserem que há e que a Matchlytics não chega, há empresa de 3–6 pessoas aqui — módulo + operação — não de 15.

**Sinal para avançar:** reunião com produto/parcerias da TieSports + um piloto num torneio social de um clube TieManager, com 2 campos. **Sinal para parar:** “já está no roadmap da Matchlytics” ou clubes recusam pagar o kit de evento.

---

## 7. Micro-dramas verticais

Mercado real (**$3,6 mil M fora da China em 2026**, previsão $9,5 mil M em 2031; Europa com receita por download acima da média), mas dominado por 5 apps e com consolidação esperada. O negócio é **produção em série e aquisição de utilizadores**, não tecnologia. Para ti, só como fornecedor (estúdio de produção em PT/ES ou serviço técnico às apps). **Não recomendado.**

---

## Porque a 1 primeiro

- **Procura forçada por lei**, não por moda.
- **Venda curta** (auditoria) que abre projectos maiores.
- **Receita desde o primeiro cliente**; não depende de levantar capital.
- **Usa exactamente** o que fazes há anos, sem esticar o currículo.
- **Gera conhecimento** de mercado para escolher o produto seguinte (FAST, legendas/audiodescrição, QoE).

A plataforma VOD do briefing não desaparece: vira **ferramenta interna** (laboratório de testes de player e acessibilidade) e base técnica do canal FAST piloto.

---

## Próximos passos concretos

1. Ler cláusulas da Sky (não concorrência, não aliciamento, propriedade intelectual).
2. Escrever a checklist EAA para serviços de vídeo e fazer uma auditoria-demonstração.
3. Lista de 30 alvos (PT + UK/IE/Benelux) e 20 conversas em 60 dias.
4. Decidir forma jurídica só quando houver a primeira proposta aceite (pode começar como trabalhador independente).
5. Em paralelo, um canal FAST piloto com conteúdo cedido, para testar a aposta 2.
