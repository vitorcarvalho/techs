# 02 — VM e infraestrutura

Tudo corre numa VM Linux. Este ficheiro cobre a VM, a rede, a instalação e os ficheiros de configuração dos serviços.

---

## 1. A VM

| Item | Valor recomendado | Mínimo |
| --- | --- | --- |
| Sistema | Ubuntu Server 24.04 LTS (amd64 ou arm64) | — |
| vCPU | 4 | 2 (transcode fica lento) |
| RAM | 8 GB | 4 GB |
| Disco do sistema | 40 GB | 25 GB |
| Disco de dados (segundo disco virtual) | 200 GB ou mais, dinâmico | 50 GB |
| Rede | Bridged (a VM tem IP próprio na LAN) | NAT com reencaminhamento de uma porta |

**Hipervisor:** qualquer um serve (Proxmox, VirtualBox, VMware, UTM, Parallels, Hyper-V). Em Apple Silicon usar a imagem arm64; todas as imagens Docker usadas aqui existem em arm64.

**Porquê um segundo disco:** os vídeos e a base de dados ficam separados do sistema. Se a VM for reinstalada, o disco de dados pode ser ligado à VM nova sem perder nada. Também facilita snapshots e aumentar espaço.

**Ordem de grandeza de espaço:** por cada hora de vídeo carregado, contar com o tamanho do original (de 2 GB num telemóvel a 50+ GB em ProRes) mais cerca de 1,7 GB de HLS (720p a ~3 Mbps + 360p a ~0,8 Mbps + áudio).

**Rede:**

- **Bridged** (recomendado): outros dispositivos da LAN (telemóvel, outro portátil) abrem `http://<ip-da-vm>/`. Reservar o IP no router (DHCP reservation) ou fixá-lo com netplan.
- **NAT**: só a máquina anfitriã acede, via reencaminhamento (por exemplo, porta 8080 do anfitrião → 80 da VM). Não dá para testar com o telemóvel.

## 2. Isolamento

O pedido é: **tudo dentro da VM, e de fora só a interface web**.

| Regra | Como |
| --- | --- |
| Só a porta 80 aberta à LAN | `ufw` com `deny incoming` por omissão e `allow 80/tcp` |
| Base de dados, API, web, tusd e worker inacessíveis de fora | No `compose.yaml` só o serviço `caddy` tem `ports:`. **Nunca** publicar portas dos outros serviços |
| Sem pastas partilhadas com o anfitrião | Desligar shared folders / drag-and-drop no hipervisor. Vídeos só entram pelo upload web |
| Sem montar NAS ou discos externos | A alfa não indexa pastas; só aceita uploads |
| Administração | Consola do hipervisor, ou SSH **só com chave** e **só a partir do IP do anfitrião** |
| Rotas internas da API não expostas | As rotas `/internal/*` da API (hooks do tusd, autorização de media) só são chamadas dentro da rede do compose. O Caddy só encaminha `/api/v1/*` para a API e devolve 404 a `/internal/*` |

> **Atenção Docker + ufw:** o Docker escreve regras de iptables próprias e uma porta publicada com `ports:` fica acessível **mesmo que o ufw a bloqueie**. Por isso a regra de ouro é: só o `caddy` publica portas. Para confirmar, a partir de outra máquina: `nc -zv <ip-da-vm> 5432` tem de falhar.

**Saída para a internet:** a VM precisa de internet para instalar pacotes e descarregar imagens. Depois de tudo instalado pode ficar com saída bloqueada no hipervisor se quiseres isolamento total; a plataforma não depende de nenhum serviço externo.

## 3. Instalação do sistema

Depois de instalar o Ubuntu Server (com OpenSSH se fores usar SSH):

```bash
sudo apt update && sudo apt -y upgrade
sudo apt -y install ca-certificates curl gnupg ufw unattended-upgrades
sudo timedatectl set-timezone Europe/Lisbon
```

### Disco de dados

Assumindo que o segundo disco aparece como `/dev/sdb` (confirmar com `lsblk`; em virtio pode ser `/dev/vdb`):

```bash
sudo mkfs.ext4 -L cinestream-data /dev/sdb
sudo mkdir -p /srv/cinestream
echo 'LABEL=cinestream-data /srv/cinestream ext4 defaults,noatime 0 2' | sudo tee -a /etc/fstab
sudo mount -a
sudo mkdir -p /srv/cinestream/{media/uploads,media/originals,media/hls,pgdata,backups}
```

### Firewall

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 80/tcp
# só se usares SSH; substituir pelo IP do anfitrião
sudo ufw allow from 192.168.1.10 to any port 22 proto tcp
sudo ufw enable
sudo ufw status verbose
```

SSH só com chave: em `/etc/ssh/sshd_config` pôr `PasswordAuthentication no` e `PermitRootLogin no`, depois `sudo systemctl restart ssh`.

### Docker

Instalar a partir do repositório oficial do Docker (não o pacote `docker.io` do Ubuntu):

```bash
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" \
| sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt update
sudo apt -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker $USER   # sair e voltar a entrar
docker compose version
```

## 4. Pastas no disco de dados

```text
/srv/cinestream/
├── media/
│   ├── uploads/          # ficheiros em curso de upload (tusd); temporário
│   ├── originals/
│   │   └── {asset_id}/{nome-original-saneado}
│   └── hls/
│       └── {asset_id}/
│           ├── master.m3u8
│           ├── v0/index.m3u8 + seg_00000.ts …   # 720p
│           └── v1/index.m3u8 + seg_00000.ts …   # 360p
├── pgdata/               # dados do Postgres
└── backups/              # dumps diários da base de dados
```

`{asset_id}` é o UUID interno do vídeo. O nome original é saneado (só letras, números, `.`, `-`, `_`; resto vira `_`) para não haver caminhos estranhos no disco. O nome original verdadeiro fica na base de dados e é usado no download.

## 5. Serviços (`compose.yaml`)

Seis serviços. Só o `caddy` publica uma porta. A separação entre `api` e `web` está explicada em [`07-api-e-clientes.md`](07-api-e-clientes.md): a `web` não tem acesso à base de dados nem ao disco de media.

```mermaid
flowchart LR
  browser[Browser na LAN] -->|":80"| caddy[Caddy]
  caddy -->|"/api/v1/*"| api[API Fastify]
  caddy -->|"/files/*"| tusd[tusd]
  caddy -->|"/media/* + forward_auth"| files[(/srv/cinestream/media)]
  caddy -->|"resto"| web[Web Next.js]
  tusd -->|"hooks HTTP /internal"| api
  tusd --> files
  api --> db[(Postgres)]
  api --> files
  worker[Worker FFmpeg] --> db
  worker --> files
```

> **Implementado:** o ficheiro real está em [`cinestream-alfa/compose.yaml`](cinestream-alfa/compose.yaml) e é instalado pelo `install.sh` ([08](08-deploy-e-acesso.md)). Abaixo, a versão comentada; as diferenças no ficheiro real são variáveis para a pasta de dados (`DATA_DIR`) e a porta (`HTTP_PORT`), `APP_VERSION` (aparece em `/api/v1/health`), versões fixas das imagens (`caddy:2.11`, `tusproject/tusd:v2.10.1`) e `-disable-download` no tusd.

```yaml
name: cinestream-alfa

x-server-env: &server-env
  DATABASE_URL: postgres://cinestream:${POSTGRES_PASSWORD}@db:5432/cinestream
  MEDIA_ROOT: /srv/media
  SESSION_DAYS: "30"

services:
  caddy:
    image: caddy:2
    ports:
      - "80:80"
    volumes:
      - ./caddy/Caddyfile:/etc/caddy/Caddyfile:ro
      - /srv/cinestream/media:/srv/media:ro
      - caddy_data:/data
      - caddy_config:/config
    depends_on: [api, web, tusd]
    restart: unless-stopped

  api:
    build:
      context: .
      dockerfile: apps/api/Dockerfile
    environment: *server-env           # porta 4000
    volumes:
      - /srv/cinestream/media:/srv/media
    depends_on:
      db:
        condition: service_healthy
    restart: unless-stopped

  web:
    build:
      context: .
      dockerfile: apps/web/Dockerfile
    environment:                       # porta 3000; sem DATABASE_URL nem volume de media
      API_INTERNAL_URL: http://api:4000
    depends_on: [api]
    restart: unless-stopped

  worker:
    build:
      context: .
      dockerfile: apps/worker/Dockerfile
    environment: *server-env
    volumes:
      - /srv/cinestream/media:/srv/media
    depends_on:
      db:
        condition: service_healthy
    restart: unless-stopped

  tusd:
    image: tusproject/tusd:v2
    command:
      - -host=0.0.0.0
      - -port=8080
      - -base-path=/files/
      - -behind-proxy
      - -upload-dir=/srv/media/uploads
      - -max-size=21474836480            # 20 GB
      - -hooks-http=http://api:4000/internal/hooks/tusd
      - -hooks-http-forward-headers=Cookie,Authorization
      - -hooks-enabled-events=pre-create,post-finish,post-terminate
    volumes:
      - /srv/cinestream/media:/srv/media
    depends_on: [api]
    restart: unless-stopped

  db:
    image: postgres:16
    environment:
      POSTGRES_USER: cinestream
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: cinestream
    volumes:
      - /srv/cinestream/pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U cinestream"]
      interval: 5s
      retries: 10
    restart: unless-stopped

volumes:
  caddy_data:
  caddy_config:
```

`.env` ao lado do `compose.yaml` (não versionar). O `install.sh` cria-o na primeira instalação a partir de `.env.example`, com uma palavra-passe aleatória para o Postgres, e nunca o substitui depois. Não é preciso indicar o IP da VM: a API compara a origem dos pedidos com o host pedido, por isso funciona pelo IP, por um nome Tailscale ou por um domínio.

```bash
POSTGRES_PASSWORD=<aleatória>
DATA_DIR=/srv/cinestream
HTTP_PORT=80
APP_VERSION=0.1.0
```

**Imagens:** o contexto de build é a raiz do repositório (monorepo), para cada imagem copiar os `packages/` de que depende. A imagem da `web` não leva `packages/core` nem `packages/db`.

**Utilizadores dos contentores:** os três serviços que escrevem em `/srv/cinestream/media` (api, worker, tusd) têm de escrever com o mesmo UID. A imagem do tusd corre como UID 1000; usar o mesmo UID nas imagens da API e do worker (`USER 1000:1000` no Dockerfile) e fazer `sudo chown -R 1000:1000 /srv/cinestream/media`.

**tusd:** fixado em `v2.10.1`. O formato JSON dos hooks HTTP mudou entre a v1 e a v2; a API implementa o da v2 (ver [04](04-ingest-e-playback.md) §2.3).

## 6. `Caddyfile`

```caddy
:80 {
	encode zstd gzip

	# Rotas internas da API: só chamadas entre contentores, nunca de fora.
	handle /internal/* {
		respond 404
	}

	# API (web e, mais tarde, app móvel)
	handle /api/v1/* {
		reverse_proxy api:4000
	}

	# Upload resumível
	handle /files/* {
		reverse_proxy tusd:8080
	}

	# HLS: cada pedido é autorizado pela API
	handle /media/hls/* {
		forward_auth api:4000 {
			uri /internal/media/authorize
		}
		@m3u8 path *.m3u8
		header @m3u8 Content-Type application/vnd.apple.mpegurl
		@ts path *.ts
		header @ts Content-Type video/mp2t
		header Cache-Control "private, max-age=30"
		root * /srv
		file_server
	}

	# Original: só quem gere o vídeo
	handle /media/originals/* {
		forward_auth api:4000 {
			uri /internal/media/authorize
		}
		header Content-Disposition attachment
		header Cache-Control "private, no-store"
		root * /srv
		file_server
	}

	# Tudo o resto: páginas da app web
	handle {
		reverse_proxy web:3000
	}
}
```

Notas:

- Os blocos `handle` são exclusivos e avaliados pela ordem em que aparecem; o primeiro que casa ganha.
- `root * /srv` + caminho `/media/hls/{id}/…` → ficheiro `/srv/media/hls/{id}/…` dentro do contentor, que é `/srv/cinestream/media/hls/{id}/…` na VM.
- O `forward_auth` reenvia os cabeçalhos do pedido original (incluindo `Cookie` e `Authorization`) e acrescenta `X-Forwarded-Uri` com o caminho pedido. Se a API responder 2xx, o Caddy serve o ficheiro; caso contrário devolve a resposta da API (403/404).
- Como API e web estão no mesmo host (`/api/v1` e `/`), o cookie de sessão serve às duas e não é preciso CORS.
- **HTTPS opcional na LAN:** trocar `:80` por `https://192.168.1.50` e acrescentar `tls internal`. O browser vai avisar do certificado; é preciso instalar a CA local do Caddy nos dispositivos de teste. Na alfa não vale o esforço.

## 7. Operação

Instalação, actualização e verificação: `sudo ./install.sh` (ver [08](08-deploy-e-acesso.md)). Os passos manuais das secções 3 a 5 são o que o script faz; ficam aqui como referência. Os comandos abaixo correm em `/opt/cinestream`.

| Tarefa | Comando |
| --- | --- |
| Verificar tudo | `sudo ./install.sh --check` |
| Arrancar tudo | `docker compose up -d --build` |
| Ver estado | `docker compose ps` |
| Logs do worker | `docker compose logs -f worker` |
| Migrações + contas de teste | Automáticas no arranque da API (`SEED_ON_START=false` desliga o seed) |
| Consola SQL | `docker compose exec db psql -U cinestream` |
| Parar | `docker compose down` (os dados ficam em `/srv/cinestream`) |
| Espaço em disco | `df -h /srv/cinestream && du -sh /srv/cinestream/media/*` |

## 8. Backups

A alfa pode perder dados, mas convém não perder sem querer.

- **Base de dados:** dump diário, 7 dias.

```bash
# /etc/cron.d/cinestream-backup
15 3 * * * root docker compose -f /opt/cinestream/compose.yaml exec -T db \
  pg_dump -U cinestream -Fc cinestream > /srv/cinestream/backups/db-$(date +\%F).dump \
  && find /srv/cinestream/backups -name 'db-*.dump' -mtime +7 -delete
```

- **Vídeos:** snapshot do disco de dados no hipervisor antes de mudanças grandes. Não há cópia dos vídeos fora da VM na alfa — se o disco virtual se perder, perdem-se os vídeos. É uma limitação aceite e tem de estar escrita para quem testar.
- **Restauro da base de dados:** `docker compose exec -T db pg_restore -U cinestream -d cinestream --clean < ficheiro.dump`.

## 9. Limpeza periódica

O worker faz, a cada minuto:

- expirar transferências pendentes com mais de 14 dias;
- apagar de `media/uploads/` ficheiros de uploads abandonados com mais de 24 horas (tusd guarda `.info` + dados);
- devolver à fila jobs em `running` há mais de 1 hora (worker que morreu a meio).
