# Ministack UI

Control plane web para **[MiniStack](https://ministack.org/)** — o emulador AWS local open-source.

Descobre instâncias MiniStack no Docker, coleta recursos (S3, SQS, DynamoDB, Lambda, SNS, SSM, Secrets, Logs, EventBridge) e controla containers + APIs internas (`/_ministack/*`).

```
┌─────────────┐     ┌──────────────┐     ┌────────────────────┐
│  React UI   │────▶│  Node API    │────▶│ Docker Engine      │
│  :8080      │     │  :4000       │     │ (descoberta/start) │
└─────────────┘     └──────┬───────┘     └────────────────────┘
                           │
                           ▼
                 ┌─────────────────────┐
                 │ MiniStack × N       │
                 │ :4566 / :4567 …     │
                 │ AWS APIs + /_ministack
                 └─────────────────────┘
```

## Stack

| Camada | Tech |
|--------|------|
| Web | React + Vite + TypeScript |
| API | Node.js + Express + Dockerode + AWS SDK v3 |
| Runtime | Docker Compose (UI + 2 MiniStacks de exemplo) |

## Subir tudo com Docker

```bash
docker compose up -d --build
```

| Serviço | URL |
|---------|-----|
| **Ministack UI** | http://localhost:8080 |
| API | http://localhost:4000/api/health |
| MiniStack **dev** | http://localhost:4566 |
| MiniStack **qa** | http://localhost:4567 |

## Desenvolvimento local

Pré-requisitos: Node 20+, Docker Desktop.

```bash
# dependências
npm install

# terminal 1 — API (usa o Docker do host)
npm run dev:api

# terminal 2 — UI com proxy /api → :4000
npm run dev:web
```

- UI: http://localhost:5173  
- API: http://localhost:4000  

Opcional: copie `.env.example` e ajuste endpoints estáticos.

## O que a UI faz

### Descoberta
- Containers Docker com imagem `ministack*` ou labels:
  - `com.ministack.ui=true`
  - `com.ministack.role=gateway`
- Endpoints manuais (form no sidebar)
- `MINISTACK_ENDPOINTS` (env da API)

### Controle Docker
- Start / Stop / Restart
- Logs
- CPU / memória (stats)

### MiniStack
- Health (`/_ministack/health`)
- Reset de estado (`POST /_ministack/reset`)
- Reset + init
- Recursos AWS via SDK (endpoint da instância)
- Mensagens internas SQS (`/_ministack/sqs/messages`)

## API (resumo)

| Método | Path | Descrição |
|--------|------|-----------|
| GET | `/api/instances` | Lista instâncias + health |
| POST | `/api/instances` | `{ name, endpoint, region? }` |
| DELETE | `/api/instances/:id` | Remove manual |
| GET | `/api/instances/:id` | Detalhe + stats Docker |
| POST | `/api/instances/:id/docker/:action` | `start\|stop\|restart\|kill` |
| GET | `/api/instances/:id/logs` | Logs do container |
| GET | `/api/instances/:id/resources` | Snapshot AWS |
| POST | `/api/instances/:id/reset` | `{ init?: boolean }` |
| GET | `/api/instances/:id/internal/*` | Proxy API interna MiniStack |

## Seed rápido em uma MiniStack

Com `dev` no ar (`:4566`):

```bash
aws --endpoint-url=http://localhost:4566 s3 mb s3://demo-bucket
aws --endpoint-url=http://localhost:4566 sqs create-queue --queue-name jobs
aws --endpoint-url=http://localhost:4566 dynamodb create-table \
  --table-name Users \
  --attribute-definitions AttributeName=id,AttributeType=S \
  --key-schema AttributeName=id,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST
```

Credenciais fictícias: `AWS_ACCESS_KEY_ID=test` / `AWS_SECRET_ACCESS_KEY=test`.

## Labels úteis nos seus compose

```yaml
labels:
  com.ministack.ui: "true"
  com.ministack.name: "meu-projeto"
  com.ministack.region: us-east-1
  com.ministack.account: "000000000000"
  com.ministack.role: gateway
```

## Estrutura

```
apps/
  api/     # control plane Node
  web/     # dashboard React
docker-compose.yml
```

## Notas Windows

- Docker Desktop precisa estar rodando.
- A API no host usa o named pipe `//./pipe/docker_engine`.
- Dentro do Compose o socket é `/var/run/docker.sock`.
- Se já existir um MiniStack nativo escutando em `127.0.0.1:4566`, o browser/`localhost` pode bater nele em vez do container. Nesse caso use as portas publicadas do Compose (`4566`/`4567` via IP do Docker) ou pare o processo local. A API **dentro** do Compose fala com `ministack-dev:4566` na rede interna e não sofre com esse conflito.
- Multi-tenant MiniStack: se a instância tiver label `com.ministack.account=111111111111`, a UI usa essa conta como access key ao listar recursos.

## Licença

MIT — projeto de controle local; MiniStack é projeto separado (MIT) da comunidade ministackorg.
