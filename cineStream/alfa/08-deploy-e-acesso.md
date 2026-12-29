# 08 — Deploy na VM e acesso de fora

Como pôr a alfa a correr numa VM e testá-la a partir de outros dispositivos (portátil, telemóvel). Tudo é feito por um único script, `install.sh`, que instala e actualiza.

---

## 1. Preparar a VM (uma vez)

1. Criar a VM conforme [02 — VM e infraestrutura](02-vm-e-infra.md#1-a-vm): Ubuntu Server 24.04, 4 vCPU, 8 GB RAM, disco do sistema de 40 GB e, de preferência, um **segundo disco** vazio para dados.
2. **Rede em modo bridged.** A VM fica com IP próprio na LAN e os outros dispositivos chegam a ela directamente.
3. Na instalação do Ubuntu, activar o OpenSSH (dá jeito para copiar ficheiros) e criar um utilizador com `sudo`.
4. Depois do primeiro arranque, ver o IP com `ip -4 addr` e **reservá-lo no router** (DHCP reservation pelo MAC da VM), para não mudar.

Não é preciso instalar mais nada à mão: o script trata do Docker, da firewall e do resto.

## 2. Instalar

Na máquina de desenvolvimento, gerar o instalador e copiá-lo:

```bash
cd cinestream-alfa
npm run installer                                # build/cinestream-alfa-0.1.0.run (~1 MB)
scp build/cinestream-alfa-0.1.0.run eu@192.168.1.50:
```

Na VM:

```bash
lsblk                                            # identificar o segundo disco (ex.: /dev/sdb, vazio)
sudo bash cinestream-alfa-0.1.0.run --data-disk /dev/sdb --ssh-from 192.168.1.10
```

Sem segundo disco, omitir `--data-disk` (os dados ficam em `/srv/cinestream` no disco do sistema). `--ssh-from` é o IP da máquina de onde se administra; sem ele, o SSH fica aberto à LAN e o script avisa.

O que o script faz, por ordem, com ✔/✘ em cada passo:

| Passo | Detalhe |
| --- | --- |
| Pacotes | `curl`, `ufw`, `rsync`, `jq`, `openssl` (só os que faltam) |
| Docker | Repositório oficial do Docker, se ainda não estiver instalado; arranca com a VM |
| Disco | Com `--data-disk`: formata **só se o disco estiver vazio**, monta em `/srv/cinestream` por etiqueta. Recusa discos com dados |
| Pastas | `media/{uploads,originals,hls}`, `pgdata`, `backups`, com as permissões certas |
| Código | Copia para `/opt/cinestream`; cria `.env` com uma palavra-passe aleatória para a base de dados |
| Firewall | Entrada bloqueada excepto a porta 80 (e SSH conforme as opções) |
| Serviços | Descarrega as imagens base, constrói `api`, `web` e `worker`, arranca os seis serviços. As migrações e as contas de teste são criadas automaticamente |
| Backup diário | Dump da base de dados às 03:15, mantém 7 dias |
| Verificações | Docker, 6 serviços a correr, porta 80 à escuta, portas internas (3000, 4000, 5432, 8080) fechadas, API e base de dados, página inicial, `/internal` bloqueado, upload disponível, FFmpeg, espaço em disco, firewall |

A primeira instalação demora uns 5–10 minutos (download e build das imagens). No fim:

```text
✔ Tudo pronto em 6m12s

Abrir num browser da mesma rede:
  http://192.168.1.50/

Contas de teste (alfa):
  root   root@alfa.local  / AlfaRoot!2026
  aluno  aluno@alfa.local / AlunoTeste!2026
```

## 3. Testar de fora da VM

### Mesma rede (recomendado na alfa)

- **Portátil ou telemóvel na mesma Wi-Fi:** abrir `http://192.168.1.50/`. Entrar como `aluno`, carregar um vídeo do telemóvel no Studio, ver a barra de progresso, o processamento e o player.
- **Dispositivos a experimentar** (a app é responsiva; ver [05 §6](05-api-e-ecras.md#6-regras-de-uxui-aplicadas)):

  | Dispositivo | O que confirmar |
  | --- | --- |
  | iPhone (Safari) | Carregar um vídeo da galeria com o ecrã ligado; player HLS nativo em fullscreen; Studio em cartões |
  | Android (Chrome) | Mesmo fluxo; reprodução via hls.js; teclado sem maiúsculas no handle |
  | Tablet ao alto e ao baixo | Studio numa e em duas colunas; diálogos; menu |
  | Portátil (Chrome/Firefox/Safari) | Arrastar ficheiro para o Studio; navegação só com teclado (Tab, Enter, Esc) |

- **Smoke test automático** a partir de qualquer máquina com `curl`, `jq` e `ffmpeg`:

  ```bash
  scripts/smoke-test.sh http://192.168.1.50
  ```

  Faz login (como a app móvel, com token), cria um vídeo, envia-o por tus, espera pelo HLS, confirma que um privado dá 404 sem sessão e que um não listado toca, e apaga-o.

### Se a VM estiver em NAT

Só a máquina anfitriã chega à VM. No hipervisor, reencaminhar uma porta do anfitrião para a 80 da VM (por exemplo, 8080 → 80) e abrir `http://localhost:8080/` no anfitrião. Para o telemóvel chegar, mudar para bridged.

### Fora de casa (opcional, com cuidado)

A alfa corre em HTTP simples e tem contas de teste com palavras-passe conhecidas. **Não abrir a porta 80 no router.** Se for preciso mostrar a alguém fora da LAN:

1. **Mudar as palavras-passe** das contas de teste: entrar como root em `/admin` e usar "Repor palavra-passe" na linha do `aluno` e na do próprio `root` (a sessão do root termina e entra-se de novo com a nova).
2. Usar **Tailscale** (rede privada, sem abrir portas): `curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up` na VM e no dispositivo de quem vai ver. Abrir `http://<nome-da-vm>/` pelo nome Tailscale. O cookie e o upload funcionam sem configuração porque a API compara a origem com o host do pedido.
3. Para acesso público a sério (domínio + HTTPS), ver as notas de HTTPS em [02](02-vm-e-infra.md#6-caddyfile); fica para depois da alfa.

## 4. Actualizar

Subir o número em `VERSION`, gerar o instalador e correr na VM da mesma forma:

```bash
sudo bash cinestream-alfa-0.2.0.run
```

| Situação | O que acontece |
| --- | --- |
| Pacote mais recente | Dump da base de dados para `backups/pre-update-…`, cópia da versão anterior para `/opt/cinestream-prev-<versão>`, novo código, rebuild, arranque, migrações automáticas, verificações |
| Mesma versão | Só confirma que está a correr e verifica (`--force` reconstrói) |
| Pacote mais antigo | Recusa; `--force` volta atrás no código (a base de dados não é revertida) |

Vídeos, base de dados e `.env` nunca são apagados. Se as verificações falharem depois de uma actualização, o script mostra os comandos para voltar à versão anterior e restaurar o dump.

## 5. Operação do dia-a-dia

| Tarefa | Comando (na VM) |
| --- | --- |
| Verificar tudo | `sudo /opt/cinestream/install.sh --check` |
| Estado dos serviços | `sudo docker compose -f /opt/cinestream/compose.yaml ps` |
| Logs do processamento | `sudo docker compose -f /opt/cinestream/compose.yaml logs -f worker` |
| Logs da API | `sudo docker compose -f /opt/cinestream/compose.yaml logs -f api` |
| Parar / arrancar | `… compose.yaml stop` / `… compose.yaml up -d` |
| Consola SQL | `sudo docker compose -f /opt/cinestream/compose.yaml exec db psql -U cinestream` |
| Registo da instalação | `/var/log/cinestream-install.log` |
| Backups | `/srv/cinestream/backups/` (diário + antes de cada actualização) |

## 6. Problemas comuns

| Sintoma | Causa provável | O que fazer |
| --- | --- | --- |
| O telemóvel não abre a página | VM em NAT, ou Wi-Fi de convidados isolada | Rede bridged; mesma rede que a VM; `ping 192.168.1.50` |
| "Pedido recusado por segurança" ao guardar | Origem diferente do host (proxy ou extensão do browser a mexer nos cabeçalhos) | Abrir directamente pelo IP ou nome; recarregar |
| O upload pára e não retoma | Separador fechado | Abrir o vídeo no Studio e largar o mesmo ficheiro: continua de onde parou |
| Fica "A processar" muito tempo | Ficheiro grande ou VM com poucos CPUs | `logs -f worker`; com 2 vCPU um vídeo de 10 min demora alguns minutos |
| "Falhou" no processamento | Ficheiro sem vídeo ou corrompido | Mensagem no Studio; detalhe técnico em `/admin` |
| `✘ Portas internas expostas` | Alguém acrescentou `ports:` a um serviço no `compose.yaml` | Remover; só o `caddy` publica portas |
| Disco cheio | Originais grandes | `df -h /srv/cinestream`; apagar vídeos de teste no Studio |
