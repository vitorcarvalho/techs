# 01 — Regras de produto

O que a alfa tem de fazer, em linguagem de produto. O esquema e o código seguem estas regras; quando houver dúvida, este ficheiro manda.

---

## 1. Uma plataforma, muitas instituições

- Existe **uma única instalação** para todas as faculdades, escolas e países. Na alfa é uma VM; mais tarde é um serviço na cloud, mas continua a ser uma plataforma.
- Uma faculdade **não** tem a sua própria instância nem a sua própria base de dados. Tem uma **organização** dentro da plataforma.
- Os ficheiros de vídeo de toda a gente ficam no mesmo armazenamento (na alfa, o disco da VM), organizados por identificador do vídeo, não por instituição.
- A instituição aparece de duas formas diferentes, que não se devem confundir:
  - como **dona** de um vídeo (quando a organização é a titular dos direitos);
  - como **contexto** da obra nos metadados ("feito na Faculdade X"), mesmo que o dono seja o aluno e a faculdade nem tenha conta.

## 2. Contas e organizações

**Um só tipo de login.** Toda a gente entra como **pessoa** (email + palavra-passe).

No registo há uma pergunta simples:

- **"Sou estudante ou criador"** → cria a conta e entra no Studio pessoal.
- **"Represento uma instituição"** → cria a conta **e** uma organização (nome, endereço curto, instituição da lista ou "outra", país). A pessoa fica `owner` dessa organização.

A resposta só escolhe o caminho inicial. Depois, qualquer pessoa pode criar ou juntar-se a organizações, e uma pessoa pode ser aluna num lado e administradora noutro.

**Papéis numa organização**

| Papel | Pode |
| --- | --- |
| `owner` | Tudo o que `admin` pode, mais gerir outros `owner` |
| `admin` | Carregar vídeos em nome da organização, editar e apagar vídeos da organização, mudar visibilidade, descarregar originais, pedir e aceitar transferências, gerir membros |
| `member` | Ver vídeos privados da organização |

Na alfa, adicionar membros é feito por um `admin` que escreve o handle da pessoa. Não há convites por email.

**Utilizador raiz.** Existe um utilizador `root` para testes, com uma página `/admin` que lista todos os utilizadores, organizações e vídeos. Não é um "super-dono": para gerir um vídeo de outra pessoa continua a precisar de ser dono ou admin da organização dona. A página `/admin` serve para ver e diagnosticar.

## 3. Propriedade do vídeo

- Cada vídeo tem **exactamente um dono**: uma pessoa **ou** uma organização.
- Ao carregar, a pessoa escolhe "publicar como": ela própria, ou uma organização onde é `owner`/`admin`. Por omissão, ela própria.
- **Quem gere** um vídeo: o dono (se for pessoa) ou os `owner`/`admin` da organização dona.
- O dono, e só o dono, decide visibilidade, metadados, download do original, transferência e remoção.
- O utilizador que fez o upload fica registado (`uploaded_by`), mas isso não lhe dá direitos se o dono for outro.

## 4. Transferência de propriedade

Serve para corrigir erros ("carreguei como meu, mas é da faculdade") e para passar obras entre aluno e instituição, nos dois sentidos.

**Fluxo**

1. Quem gere o vídeo pede a transferência para um destino: uma pessoa (pelo handle) ou uma organização (pelo endereço curto).
2. A partir desse momento o vídeo fica **bloqueado**:
   - não toca para ninguém, incluindo o dono actual;
   - não aparece na página inicial, na pesquisa nem nos portefólios;
   - o link não listado devolve "indisponível";
   - o download do original fica suspenso;
   - os metadados continuam visíveis **no Studio** de quem pediu, com a etiqueta "transferência pendente".
3. O destino vê o pedido na sua caixa de transferências e **aceita** ou **recusa**. Se o destino for uma organização, decide qualquer `owner`/`admin` dela.
4. **Aceite:** o dono passa a ser o destino; a visibilidade passa a **privado**, para o novo dono configurar. O antigo dono perde o acesso de gestão.
5. **Recusado**, **cancelado** por quem pediu, ou **expirado** (14 dias sem resposta): o bloqueio sai e tudo volta a estar como antes do pedido, incluindo a visibilidade anterior.

**Regras**

- Só pode haver **um pedido pendente** por vídeo.
- Não se pode transferir para o próprio dono actual.
- Um vídeo ainda a carregar ou a processar pode ser transferido; o bloqueio aplica-se quando ficar pronto.
- Fica registado quem pediu, quem decidiu e quando.

## 5. Visibilidade

| Estado | Quem vê | Onde aparece |
| --- | --- | --- |
| **Privado** (omissão) | Quem gere o vídeo; membros da organização dona | Só no Studio |
| **Não listado** | Qualquer pessoa com o link `/v/{id}` | Não aparece em listas nem pesquisa |
| **Público** | Toda a gente, com ou sem conta | Página inicial, pesquisa, portefólio do dono, página da organização |

- Um vídeo só **toca** quando o processamento terminou (`ready`). O dono pode escolher "público" antes disso; o vídeo aparece publicamente quando ficar pronto (como no YouTube Studio).
- Para passar a **público** são obrigatórios: título, pelo menos um nome em realização, ano, âmbito, país e pelo menos um idioma de áudio (ou "sem diálogos"). Privado e não listado aceitam metadados incompletos.
- O identificador público tem 11 caracteres aleatórios. Não se consegue adivinhar um link não listado.

## 6. Metadados

**Obra**

| Campo | Notas |
| --- | --- |
| Título | Obrigatório. Pré-preenchido com o nome do ficheiro |
| Sinopse | Texto livre |
| Âmbito | Lista: exercício, curta-metragem, projecto final, documentário, animação, videoclipe, experimental, outro |
| Ano de produção | Número |
| Instituição | Da lista de instituições, ou texto livre se não existir |
| País | Código ISO de 2 letras (`PT`, `BR`, `AO`, …) |
| Curso, ano lectivo, orientador | Texto livre, opcionais. Suportam uma futura avaliação sem a implementar |
| Idiomas de áudio | Um ou vários (`pt-PT`, `pt-BR`, `en`, …) ou "sem diálogos" |
| Idiomas de legendas | Só declarados na alfa (não há ficheiros de legenda) |

**Créditos** — lista ordenada de pares função + nome:

- funções: realização, elenco, argumento, produção, direcção de fotografia, montagem, som, música, outra;
- o nome é texto livre; mais tarde pode ligar-se a uma conta da plataforma.

**Técnicos (automáticos, não editáveis)**: duração, resolução, nome e tamanho do ficheiro original, data de carregamento.

**Sem avaliação.** Não há notas, júris nem comentários na alfa. Os campos de curso, ano lectivo e orientador ficam guardados para quando isso existir.

## 7. Download do original

- Quem gere o vídeo pode descarregar o **ficheiro original**, tal como foi carregado, com o nome original.
- O original fica guardado enquanto o vídeo existir. O público só tem acesso ao HLS gerado.
- Durante uma transferência pendente o download fica suspenso.
- Ao apagar o vídeo, o original e o HLS são apagados do disco.

## 8. Cartão em vez de thumbnail

Não há thumbnails nem upload de imagens. Cada vídeo tem um **cartão** gerado automaticamente (imagem 16:9) com:

- título;
- realização e ano;
- instituição e país;
- âmbito e duração.

A cor de fundo deriva do identificador do vídeo, para os cartões não serem todos iguais. O mesmo cartão serve de imagem de capa no player (antes do play), nas listas e na pré-visualização de links.

## 9. Experiência tipo YouTube Studio

- Arrastar um ficheiro para o Studio cria logo o vídeo (privado) e abre o formulário de detalhes.
- Barra de estado no topo: "A carregar 42%" → "A processar" → "Pronto" (ou "Falhou: motivo").
- Enquanto carrega e processa, o dono já edita metadados e escolhe a visibilidade.
- Quando fica pronto, o player aparece no próprio formulário e o vídeo fica disponível segundo a visibilidade escolhida.
- Lista do Studio: cartão, título, estado, visibilidade, dono (pessoa ou organização), data, duração. Acções: editar, ver, copiar link, descarregar original, transferir, apagar.
- Se o upload cair a meio, retomar o mesmo ficheiro continua de onde parou.

## 10. Financiamento (fora da alfa, mas já decidido)

Fica registado para o modelo de dados não fechar portas. **Nada disto se implementa na alfa.**

| Dono dos direitos | Modelo |
| --- | --- |
| **Aluno** | Pode optar por patrocínio ou anúncios nos seus vídeos e receber parte da receita |
| **Organização** | A plataforma pode mostrar anúncios próprios por omissão; a organização paga uma mensalidade para os remover dos seus conteúdos |

Condição para qualquer anúncio: os termos de upload têm de dar à plataforma a licença para mostrar publicidade, e quem carrega declara que tem autorização de actores, música e equipa. Sem isso não há anúncios, independentemente do dono.

## 11. Fora da alfa

- Pagamentos, anúncios, patrocínios.
- Avaliação, júris, comentários, gostos.
- Legendas (ficheiros), várias faixas de áudio, capítulos.
- Login com Google/Microsoft, SSO institucional, convites por email, recuperação de palavra-passe por email (na alfa o `root` repõe à mão).
- Apps nativas, TV, Chromecast.
- DRM, marca d'água, URLs assinadas com expiração.
- Acesso fora da LAN, HTTPS público, CDN.
- Moderação, denúncias, remoção por direitos de autor.
- Analytics de visualização (só logs do servidor).
