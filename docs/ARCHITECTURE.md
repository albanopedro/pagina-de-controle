# Sales Live Dashboard — Arquitetura

> Documento de Fase 1. Define a arquitetura alvo do sistema antes de qualquer implementação.
> Status: **aprovada** em 27/07/2026.

---

## 1. Visão geral do produto

Painel corporativo de vendas em tempo real para empresas que vendem em marketplaces
(Mercado Livre, Shopee, Amazon, Magalu e futuros canais).

Três modos de consumo, mesmo backend:

| Modo        | Consumidor               | Característica                                                                       |
| ----------- | ------------------------ | ------------------------------------------------------------------------------------ |
| **TV**      | Monitor em modo quiosque | Sem menus, full screen, tipografia gigante, tolerante a reconexão                    |
| **Desktop** | Gestor / operador        | Painel administrativo completo, sidebar, configurações, metas, integrações, usuários |
| **Mobile**  | Vendedor / dono          | Consulta rápida, cards empilhados, notificações                                      |

O modo TV é o caso de uso mais exigente do sistema: sessão aberta por semanas, sem
interação humana, precisa sobreviver a queda de rede, deploy do backend e reinício do
navegador sem intervenção.

---

## 2. Decisões arquiteturais (ADRs resumidos)

### ADR-001 — Backend: **NestJS + Next.js (híbrido), não apenas Next API Routes**

**Decisão:** monorepo com dois runtimes:

- `apps/web` — **Next.js 15 (App Router)**: presentation + BFF. Server Components para o
  primeiro paint da dashboard, Route Handlers apenas para o que é do próprio front
  (auth, sessão, leitura agregada com cache).
- `apps/api` — **NestJS**: processo Node de longa duração. Dono de webhooks, filas,
  Socket.IO, agendadores, OAuth callbacks e sincronização com marketplaces.

**Justificativa:**

1. **Socket.IO exige processo persistente.** Route Handlers do Next não expõem o servidor
   HTTP subjacente de forma estável e não sobrevivem em runtimes serverless. Manter o
   gateway no Next amarraria o deploy a um único nó e quebraria em Railway/Vercel.
2. **Webhooks têm SLA de ack.** Mercado Livre exige resposta `200` em até 500 ms, senão
   reenvia e eventualmente desabilita a aplicação. Precisamos de um endpoint magro que
   valida assinatura, grava idempotência e enfileira — não de um handler que compete com
   render de página.
3. **Trabalho agendado é obrigatório.** Refresh de token, reconciliação de pedidos,
   snapshot diário de métricas e polling da Amazon (SP-API não tem webhook HTTP direto)
   precisam de scheduler. Isso não existe em Next.
4. **NestJS combina com Clean Architecture.** DI por construtor, módulos, guards,
   interceptors e pipes mapeiam 1:1 em ports/adapters e mantêm o domínio livre de framework.

**Alternativa descartada:** só Next.js com polling de 5s. Simples, mas viola o requisito
explícito de "não usar polling quando houver suporte", degrada com N TVs abertas e não
resolve agendamento.

**Custo aceito:** dois processos para operar. Mitigado por Docker Compose e por um único
`docker-compose up` no desenvolvimento.

### ADR-002 — Monorepo pnpm + Turborepo

Domínio e casos de uso compartilhados entre `web` e `api` como pacotes internos. Um único
`schema.prisma`, um único cliente gerado, tipos compartilhados de ponta a ponta sem
duplicação nem publicação em registry.

### ADR-003 — Multi-tenant: banco único, schema compartilhado, `companyId` + RLS

- Toda tabela de negócio carrega `companyId` e tem índice composto começando por ele.
- **Camada 1 (aplicação):** Prisma Client Extension injeta `where: { companyId }` em todo
  `find*`/`update*`/`delete*` e `data.companyId` em todo `create`, a partir de um
  `AsyncLocalStorage` com o contexto do tenant. Esquecer o filtro no repositório deixa de
  ser possível.
- **Camada 2 (banco):** Row Level Security no Postgres, **entregue**. As políticas são
  _fail-closed_: sem `app.current_company` nem `app.bypass_rls`, a consulta não enxerga
  linha alguma. Isso cobre o que a camada 1 não alcança — SQL cru, que escapa da extensão
  do Prisma.

  Duas condições operacionais, ambas descobertas na implementação e fáceis de violar sem
  perceber:

  1. **O papel do banco não pode ser `SUPERUSER`.** Superusuário ignora RLS inteiramente,
     mesmo com `FORCE ROW LEVEL SECURITY`, e sem erro nenhum.
  2. **`FORCE` é obrigatório**, porque o dono da tabela também ignora RLS por padrão — e a
     aplicação conecta com o mesmo papel que rodou as migrations.

  A configuração viaja por `set_config(..., true)`, local à transação: um `SET` de sessão
  vazaria o recorte de uma empresa para a requisição seguinte que reusasse a conexão do pool.

Descartado schema-por-tenant (migrations O(n) tenants) e banco-por-tenant (custo
operacional incompatível com o estágio do produto).

### ADR-004 — **Sem autenticação de usuários**

**Decisão:** o produto não tem login, cadastro, sessão, papel nem convite.

**Justificativa:** a instalação é de um operador só, numa rede local. Toda a
maquinaria de identidade existia para responder "quem é você e o que pode
fazer" — perguntas que, com um usuário, têm resposta constante. Um sistema de
permissões cuja tabela-verdade tem uma linha não protege nada; só adiciona
superfície para manter, telas para atravessar e uma classe inteira de defeito.

**O que **não** foi removido, e por quê:**

- **`companyId`.** Parece tenancy, e por isso é tentador arrancar junto. Mas ela
  não identifica _quem acessa_: é a chave que particiona pedidos, métricas,
  metas, as salas do Socket.IO (`company:{id}`), as chaves do Redis
  (`m:{companyId}:{data}`) e as políticas de RLS. Removê-la exigiria reescrever
  o pipeline de ingestão e o tempo real inteiros, sem entregar nada. A coluna
  fica, apontando sempre para a mesma linha — a empresa da instalação, resolvida
  uma vez do banco por `CurrentCompany`.
- **RLS e a extensão de tenant.** Continuam valendo. Com um tenant só elas não
  separam clientes, mas seguem sendo a rede que faz uma consulta sem contexto
  devolver vazio em vez de tudo — o que continua sendo o comportamento certo.
- **OAuth com marketplaces.** É a única autenticação que restou, e é com
  terceiros. Ver ADR-006 e a seção 7.

**Consequência aceita:** quem alcança a porta da aplicação alcança a aplicação.
Numa LAN isso é a premissa, não uma brecha — mas significa que expor a porta
para a internet passa a ser uma decisão de segurança, e não de rede.

**Modo TV:** `/tv`, sem token de dispositivo. A tela roda no mesmo computador do
operador; o token existia para autorizar um aparelho separado e revogá-lo depois.

### ADR-005 — Métricas: caminho quente em Redis, caminho frio em Postgres

Recalcular "faturamento de hoje" com `SUM()` sobre `Order` a cada venda não escala com
N empresas × M TVs.

- **Quente (hoje, ao vivo):** ao ingerir um pedido, incrementamos estruturas em Redis —
  `HINCRBYFLOAT metrics:{companyId}:{YYYY-MM-DD}` (revenue, orders, units),
  `ZINCRBY` para ranking de produtos e categorias, bucket por hora para o gráfico.
  Leitura da dashboard é O(1).
- **Frio (histórico e comparativos):** job noturno materializa `MetricSnapshot`
  (por empresa, por dia, por marketplace). "Ontem", "semana passada", "mês anterior" e
  previsões leem snapshot, nunca a tabela de pedidos.
- **Reconciliação:** o Postgres é sempre a fonte da verdade. Um job periódico
  recalcula o Redis a partir dos pedidos do dia; divergência é logada. Redis pode cair
  e ser reconstruído sem perda.

### ADR-006 — `MarketplaceProvider` suporta push **e** pull

As três integrações iniciais não funcionam do mesmo jeito, e a interface precisa admitir
isso desde o começo:

| Marketplace   | Entrega de eventos                                                    | Observação crítica                                                                                                                                             |
| ------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mercado Livre | Webhook HTTP                                                          | A notificação traz só `{ topic, resource, user_id }`. É preciso chamar a API para obter o pedido. Refresh token é **de uso único** — rotaciona a cada refresh. |
| Shopee        | Push HTTP assinado (HMAC)                                             | Assinatura sobre `path\|timestamp\|body`. Janela de timestamp curta.                                                                                           |
| Amazon        | **Sem webhook HTTP.** SP-API entrega notificações via SQS/EventBridge | Exige consumidor SQS ou polling `getOrders` com `LastUpdatedAfter`.                                                                                            |

Por isso a porta define capacidades declaradas, e o motor de sincronização decide a
estratégia por conexão:

```ts
interface MarketplaceProvider {
  readonly id: MarketplaceId;
  readonly capabilities: ProviderCapabilities; // { webhooks, sqs, polling, stock, catalog }

  buildAuthorizationUrl(input): string;
  exchangeCode(input): Promise<OAuthTokens>;
  refreshTokens(input): Promise<OAuthTokens>;

  verifyWebhook(raw: RawWebhook): WebhookVerification;
  parseWebhook(raw: RawWebhook): MarketplaceEvent[];

  fetchOrder(ref: OrderRef, ctx: ProviderContext): Promise<NormalizedOrder>;
  listOrdersSince(cursor, ctx): AsyncIterable<NormalizedOrder>;
  listProducts(ctx): AsyncIterable<NormalizedProduct>;
}
```

Adicionar Magalu no futuro = uma classe nova + um registro no `ProviderRegistry`.
Nenhuma alteração em domínio, casos de uso, banco ou frontend.

### ADR-007 — Fila: BullMQ sobre o mesmo Redis

Webhook nunca processa em linha. Fila dá retry com backoff exponencial, DLQ,
rate limit por provider (a API do ML tem cota) e concorrência controlada.

---

## 3. Arquitetura da aplicação

```mermaid
flowchart LR
  subgraph MP["Marketplaces"]
    ML["Mercado Livre"]
    SP["Shopee"]
    AZ["Amazon SP-API"]
  end

  subgraph API["apps/api — NestJS"]
    WH["Webhook Controller<br/>verify + idempotency + 200 rápido"]
    Q["BullMQ<br/>orders / tokens / metrics"]
    SY["Sync Workers<br/>fetch + normalize"]
    SC["Schedulers<br/>refresh, snapshot, poll Amazon"]
    WS["Socket.IO Gateway<br/>rooms company:{id}"]
  end

  subgraph DATA["Dados"]
    PG[("PostgreSQL<br/>fonte da verdade")]
    RD[("Redis<br/>cache, filas, pub/sub, métricas quentes")]
  end

  subgraph WEB["apps/web — Next.js 15"]
    RSC["Server Components<br/>primeiro paint"]
    BFF["Route Handlers<br/>auth / leitura"]
    UI["React 19 + Zustand + TanStack Query"]
  end

  TV["TV / Desktop / Mobile"]

  ML & SP --> WH
  AZ -->|SQS / polling| SC
  WH --> Q --> SY
  SC --> SY
  SY --> PG
  SY --> RD
  SY -->|publish| RD
  RD -->|pub/sub adapter| WS
  WS -->|socket| TV
  RSC --> PG
  BFF --> RD
  UI --> BFF
  TV --> WEB
```

### Camadas (Clean Architecture)

```
Presentation   apps/web (React/Next)  |  apps/api (controllers, gateways, cron)
      ↓ depende de
Application    packages/application — casos de uso, ports, DTOs, orquestração
      ↓ depende de
Domain         packages/domain — entidades, value objects, regras, eventos
      ↑ implementado por
Infrastructure packages/infrastructure — Prisma, Redis, providers HTTP, crypto, mailer
```

Regra de dependência: **domain não importa nada**. Application conhece apenas interfaces
(`OrderRepository`, `MetricsStore`, `EventBus`, `MarketplaceProvider`). Infrastructure
implementa. Presentation injeta. Verificado em CI por `dependency-cruiser`.

---

## 4. Estrutura de pastas

```
dashboard/
├─ apps/
│  ├─ web/                                # Next.js 15 — Presentation
│  │  ├─ src/app/
│  │  │  ├─ (auth)/sign-in/
│  │  │  ├─ (dashboard)/                  # layout com sidebar
│  │  │  │  ├─ overview/
│  │  │  │  ├─ orders/
│  │  │  │  ├─ products/
│  │  │  │  ├─ goals/
│  │  │  │  ├─ integrations/
│  │  │  │  ├─ users/
│  │  │  │  └─ settings/
│  │  │  ├─ tv/[displayToken]/            # layout limpo, sem chrome
│  │  │  └─ api/                          # auth + leituras do BFF
│  │  ├─ src/components/
│  │  │  ├─ ui/                           # primitivos (button, sheet, skeleton)
│  │  │  ├─ design-system/                # Stat, GoalProgress, RankingList, DataTable…
│  │  │  ├─ charts/                       # Recharts encapsulado
│  │  │  ├─ layout/                       # DashboardShell, TvShell, navegação
│  │  │  └─ theme/
│  │  ├─ src/hooks/                       # useRealtime, usePanelRotation, useSaleSound
│  │  ├─ src/stores/                      # Zustand (realtime)
│  │  └─ src/lib/                         # api-client, db, format, auth, mail
│  │
│  └─ api/                                # NestJS — Presentation + composition root
│     └─ src/modules/
│        ├─ ingestion/                    # webhook, fila BullMQ, worker
│        ├─ oauth/                        # authorize/exchange, backfill, refresh
│        ├─ realtime/                     # Socket.IO gateway, tick, leitura
│        ├─ scheduler/                    # cron: snapshot, reconciliação, expurgo
│        ├─ catalog/ connections/ goals/ settings/ audit/
│        ├─ auth/ security/ observability/ health/
│        └─ shared/                       # pipe Zod
│
├─ packages/
│  ├─ domain/
│  │  ├─ entities/                        # Order, Product, Goal, Company, Connection
│  │  ├─ value-objects/                   # Money, DateRange, MarketplaceId, Percentage
│  │  ├─ events/                          # OrderCreated, GoalReached, StockDepleted
│  │  ├─ services/                        # GoalProgress, RevenueForecast, TicketAverage
│  │  └─ errors/
│  ├─ application/
│  │  ├─ ports/                           # interfaces de repositório e infra
│  │  ├─ use-cases/
│  │  │  ├─ orders/IngestMarketplaceOrder
│  │  │  ├─ metrics/GetLiveDashboard, GetComparisons, ForecastRevenue
│  │  │  ├─ connections/ConnectMarketplace, RefreshConnectionTokens
│  │  │  └─ goals/SetDailyGoal, SetMonthlyGoal
│  │  └─ dto/
│  ├─ infrastructure/
│  │  ├─ database/prisma/                 # schema, migrations, repositórios
│  │  ├─ cache/redis/                     # metrics store, locks, idempotency
│  │  ├─ messaging/                       # BullMQ, Redis pub/sub event bus
│  │  ├─ marketplaces/
│  │  │  ├─ registry.ts
│  │  │  ├─ mercado-livre/
│  │  │  ├─ shopee/
│  │  │  └─ amazon/
│  │  ├─ crypto/                          # AES-256-GCM token vault
│  │  └─ mail/
│  ├─ contracts/                          # schemas Zod + tipos de eventos socket
│  └─ config/                             # eslint, tsconfig, tailwind preset
│
├─ docker/                                # Dockerfiles
├─ docs/                                  # ARCHITECTURE, ROADMAP
├─ e2e/                                   # Playwright: TV e tempo real
├─ docker-compose.yml
├─ .env.example
├─ turbo.json
└─ pnpm-workspace.yaml
```

> **Diferenças em relação ao plano.** Não existem `features/`, `components/dashboard/`
> nem `components/tv/`: a variação entre desktop e TV virou uma prop `density` nos
> componentes do design system, o que saiu melhor que duplicar a árvore. `styles/`
> não existe — os tokens vivem em `app/globals.css`. Não há `mail/`: o único
> e-mail do produto era o magic link, que saiu com a autenticação.
> `docker-compose.prod.yml`, Caddy e PgBouncer são da Fase 5.2 e ainda não existem.

---

## 5. Modelagem do banco

```mermaid
erDiagram
  Company ||--o{ MarketplaceConnection : conecta
  Marketplace ||--o{ MarketplaceConnection : define
  MarketplaceConnection ||--o{ Order : origina
  MarketplaceConnection ||--o{ Product : sincroniza
  Order ||--o{ OrderItem : contem
  Product ||--o{ OrderItem : referencia
  Customer ||--o{ Order : realiza
  Company ||--o{ Goal : define
  Company ||--o{ MetricSnapshot : agrega
  Company ||--o{ AuditLog : registra
  MarketplaceConnection ||--o{ WebhookEvent : recebe
```

### Entidades principais

**Company** — a empresa da instalação; existe uma só. `name`, `slug`, `timezone` (padrão `America/Sao_Paulo`),
`currency`, `plan`, `settings` (Json: som, tema, metas padrão).

**Marketplace** — catálogo estático: `ML`, `SHOPEE`, `AMAZON`, `MAGALU`. Guarda
`capabilities`, `authType`, `docsUrl`. Seed, não editável pelo cliente.

**MarketplaceConnection** — o vínculo empresa ↔ conta do marketplace.
`companyId`, `marketplaceId`, `externalAccountId`, `nickname`,
`accessTokenCiphertext`, `refreshTokenCiphertext`, `iv`, `authTag`, `keyVersion`,
`expiresAt`, `scopes`, `status` (`ACTIVE|EXPIRED|REVOKED|ERROR`), `lastSyncAt`,
`syncCursor`. **Nenhum token em texto claro. Nenhuma senha de marketplace, nunca.**

**Order** — pedido normalizado. `companyId`, `connectionId`, `externalId`,
`status` (`PENDING|PAID|SHIPPED|DELIVERED|CANCELLED|REFUNDED`), `grossAmount`,
`netAmount`, `feeAmount`, `shippingAmount`, `currency`, `placedAt`, `paidAt`,
`customerId`, `raw` (Json do payload original, para reprocessamento).
Unicidade em `(connectionId, externalId)` — chave de idempotência natural.
Índices: `(companyId, placedAt DESC)`, `(companyId, status, placedAt)`.

**OrderItem** — `orderId`, `productId`, `sku`, `title`, `quantity`, `unitPrice`,
`totalPrice`. Título e preço são copiados (snapshot histórico), não referenciados.

**Product** — `companyId`, `connectionId`, `externalId`, `sku`, `title`, `category`,
`imageUrl`, `price`, `stock`, `status`, `syncedAt`. Índice parcial para
`stock = 0` (widget "produtos sem estoque").

**Customer** — `companyId`, `externalId`, `nickname`, `city`, `state`. **Sem PII
desnecessária** — não armazenamos CPF, endereço completo, telefone ou e-mail, porque a
dashboard não precisa disso e guardar aumenta a superfície LGPD.

**Goal** — `companyId`, `type` (`DAILY|MONTHLY`), `scope` (`COMPANY|MARKETPLACE`),
`targetAmount`, `period`, `active`. Histórico preservado por período.

**MetricSnapshot** — agregado materializado. `companyId`, `date`, `marketplaceId?`,
`revenue`, `orders`, `units`, `avgTicket`, `uniqueBuyers`, `hourlyBuckets` (Json[24]).
Único em `(companyId, date, marketplaceId)`. Base de todos os comparativos.

**WebhookEvent** — auditoria e idempotência durável. `provider`, `externalEventId`,
`topic`, `payload`, `signatureValid`, `status` (`RECEIVED|PROCESSED|FAILED|IGNORED`),
`attempts`, `error`, `receivedAt`, `processedAt`.

> **Notification foi removida** (migration `20260730120000_remove_notifications`).
> O modelo existia desde a migration inicial e nunca teve leitor nem escritor:
> nenhuma rota, tela ou consulta o consumia. Uma tabela assim custa confusão em
> toda leitura futura do schema e não paga nada. Se o produto ganhar notificações,
> o modelo volta com o formato que a tela precisar — não com este, desenhado
> antes de existir leitor.

**AuditLog** — `companyId`, `action`, `entity`, `entityId`, `diff`, `ip`,
`userAgent`, `createdAt`. Append-only, sem autor: registra o que mudou e quando.

**Estratégia de crescimento:** `Order` e `WebhookEvent` são as tabelas que explodem.
Retenção de 90 dias para `WebhookEvent.payload` **entregue** (job diário; a linha
fica, só o corpo sai). Particionamento por mês de `Order` quando passar de ~50M
linhas segue como plano. Comparativos já leem `MetricSnapshot`, então o
particionamento não afeta a dashboard.

---

## 6. Acesso

Não há fluxo de autenticação: abrir a aplicação abre a dashboard.

O contexto de empresa é aberto por interceptor em toda requisição, a partir de
`CurrentCompany` — que resolve a única empresa do banco e a mantém em cache. A
partir daí, a extensão do Prisma injeta `companyId` em toda consulta e o RLS
recebe a configuração que exige, exatamente como antes. O que mudou é só a
origem do identificador: era a sessão, agora é a instalação.

**Modo TV:** `/tv` abre direto, no mesmo computador.

## 7. Fluxo de integração com marketplaces (OAuth)

```mermaid
sequenceDiagram
  participant U as Usuário
  participant W as Next.js
  participant A as NestJS
  participant M as Marketplace
  participant V as Token Vault (AES-256-GCM)

  U->>W: "Conectar Mercado Livre"
  W->>A: GET /oauth/ml/authorize
  A->>A: gera state (nonce + companyId + userId) no Redis, TTL 10 min
  A-->>U: 302 para o OAuth oficial do marketplace
  U->>M: faz login NO MARKETPLACE (o sistema nunca vê a senha)
  M-->>A: GET /oauth/ml/callback?code&state
  A->>A: valida state (uso único), consome do Redis
  A->>M: troca code por tokens (PKCE quando suportado)
  M-->>A: access_token, refresh_token, expires_in
  A->>V: criptografa
  V-->>A: ciphertext + iv + authTag + keyVersion
  A->>A: persiste MarketplaceConnection
  A->>A: registra webhook/subscription no marketplace
  A->>A: enfileira backfill inicial (últimos 30 dias)
  A-->>W: redireciona para /integrations?connected=ml
```

**Cofre de tokens:** AES-256-GCM, chave de 32 bytes em `ENCRYPTION_KEY`, com
`keyVersion` gravada para permitir rotação sem downtime. Migração para KMS/Vault é troca
de adapter, não de schema.

**Renovação automática:** job repetível a cada 5 min busca conexões com
`expiresAt < now + 15min`. Cada refresh adquire um **lock Redis por conexão** — crítico
para o Mercado Livre, cujo refresh token é de uso único: dois refreshes concorrentes
invalidam a conexão. Falha → backoff; após N falhas → `status = ERROR`, que o cartão do
canal em **Configurações › Integrações** exibe com a ação de reconectar. (O desenho
original previa uma notificação ao admin; não há mais nem `Notification` nem usuários.)

---

## 8. Fluxo de webhooks

```mermaid
sequenceDiagram
  participant M as Marketplace
  participant C as Webhook Controller
  participant R as Redis
  participant Q as BullMQ
  participant WK as Worker
  participant API as API do Marketplace
  participant PG as Postgres

  M->>C: POST /webhooks/ml (raw body)
  C->>C: verifica assinatura/origem (provider.verifyWebhook)
  C->>R: SET idem:ml:{eventId} NX EX 86400
  alt já processado
    C-->>M: 200 OK (descarta)
  else novo
    C->>PG: grava WebhookEvent (RECEIVED)
    C->>Q: enfileira job
    C-->>M: 200 OK  (alvo < 100 ms)
  end
  Q->>WK: processa
  WK->>API: busca o recurso completo (webhook do ML só traz a URL)
  WK->>WK: normaliza via provider → NormalizedOrder
  WK->>PG: upsert Order + OrderItems (unique connectionId+externalId)
  WK->>R: incrementa métricas quentes do dia
  WK->>R: PUBLISH company:{id} { type: "order.created", payload }
  WK->>PG: WebhookEvent → PROCESSED
```

**Garantias:** ack rápido e desacoplado; idempotência em duas camadas (Redis para
velocidade, unique constraint no Postgres para correção); retry com backoff exponencial
(5 tentativas) e DLQ inspecionável no painel admin; reconciliação periódica via
`listOrdersSince` cobre webhooks perdidos.

**Amazon:** sem webhook HTTP. `AmazonProvider` declara `capabilities.polling = true` e o
scheduler roda `listOrdersSince(cursor)` no intervalo configurado, entrando exatamente no
mesmo pipeline de normalização. A Fase Beta adiciona o consumidor SQS opcional.

---

## 9. Fluxo de atualização em tempo real

```mermaid
flowchart LR
  WK["Worker"] -->|PUBLISH| PS[("Redis Pub/Sub")]
  PS --> G1["Gateway réplica 1"]
  PS --> G2["Gateway réplica 2"]
  G1 --> T1["TV A"]
  G1 --> T2["Desktop B"]
  G2 --> T3["TV C"]
```

**Contrato de eventos** (tipado em `packages/contracts`, versionado):

| Evento             | Payload                        | Efeito no cliente                            |
| ------------------ | ------------------------------ | -------------------------------------------- |
| `order.created`    | pedido + métricas recalculadas | cards, gráfico, ranking, meta, toast, som    |
| `order.updated`    | mudança de status              | atualiza linha, reverte receita se cancelado |
| `metrics.tick`     | snapshot completo a cada 30 s  | reconciliação preguiçosa contra drift        |
| `goal.reached`     | meta + percentual              | celebração em tela cheia                     |
| `stock.depleted`   | produto                        | badge de alerta                              |
| `connection.error` | conexão                        | banner administrativo                        |

**Cliente:** um socket por aba (singleton), reconexão exponencial com jitter,
`ConnectionStore` (Zustand) expõe `online | reconnecting | offline`. Ao reconectar, o
cliente pede um `metrics.tick` completo em vez de tentar reproduzir eventos perdidos —
convergência por estado, não por log. Cada evento faz patch otimista no store e um
`queryClient.setQueryData` correspondente; `metrics.tick` é a verdade que corrige
qualquer divergência.

**Por que também existe `metrics.tick`:** a TV fica aberta por semanas. Qualquer
estratégia puramente incremental acumula drift. O tick de 30 s custa quase nada e garante
que a tela nunca mostre número errado por muito tempo. Não é polling do banco — é
publicação a partir do Redis quente.

---

## 10. Design System

Tokens (CSS variables + preset Tailwind compartilhado), não cores hardcoded:

- **Superfícies:** `--surface-0` (preto absoluto, fundo TV), `--surface-1` (card),
  `--surface-2` (elevado), `--border-subtle`.
- **Marca:** `--accent` laranja, `--accent-strong`, `--accent-muted`.
- **Semântica:** `--success`, `--warning`, `--danger`, `--info`.
- **Tipografia:** escala com dois eixos — densidade _desktop_ e densidade _TV_. A mesma
  `<Stat>` renderiza `text-4xl` no desktop e `text-8xl` na TV via variante, não via
  componente duplicado.

Componentes: `Card`, `StatCard`, `MetricTile`, `ProgressBar`, `GoalGauge`,
`RankingList`, `DataTable`, `TrendChart`, `ComparisonDonut`, `LiveIndicator`,
`Sidebar`, `Navbar`, `Dialog`, `Drawer`, `Toast`, `Skeleton`, `EmptyState`,
`ErrorState`, `OfflineBanner`.

Temas dark e light por `data-theme`; o modo TV força dark e desativa a alternância.

Animações (Framer Motion) contidas: entrada de números com `spring` curto, transições de
rank com `layout`, pulso no `LiveIndicator`. Respeitar `prefers-reduced-motion`.

---

## 11. Estados de UX (obrigatórios em todo widget)

Todo componente de dados implementa cinco estados: `loading` (skeleton com a forma real
do conteúdo), `empty` (mensagem + ação), `error` (mensagem + botão _retry_),
`offline` (dados congelados com timestamp de "última atualização" — na TV isso é
essencial: melhor mostrar dado antigo rotulado do que tela vazia), e `success`.

---

## 12. Performance

- **Server Components** para o shell e o primeiro paint; apenas widgets ao vivo são Client.
- **Dynamic imports** para Recharts, tabelas pesadas e diálogos administrativos.
- **Virtualização** (`@tanstack/react-virtual`) em listas de pedidos e produtos.
- **Memoização** cirúrgica: seletores Zustand com igualdade rasa, `React.memo` nos tiles
  que recebem eventos de alta frequência.
- **Cache:** TanStack Query com `staleTime` alinhado ao tick; Redis com TTL curto para
  agregados; `unstable_cache` do Next para dados estáticos por tenant.
- **Streaming** com `<Suspense>` por widget — a dashboard não espera o widget mais lento.
- **Orçamento TV:** memória estável em sessão de 7 dias (sem crescimento de listener),
  60 fps nas animações, reconexão < 5 s.

---

## 13. Segurança

| Vetor                  | Controle                                                                                      |
| ---------------------- | --------------------------------------------------------------------------------------------- |
| Entrada inválida       | Zod em toda fronteira (route handlers, DTOs Nest, payload de webhook, env)                    |
| Cabeçalhos             | Helmet no Nest, CSP restritiva no Next                                                        |
| Abuso / laço acidental | Rate limit por origem em Redis (janela deslizante); limite separado e mais alto para webhooks |
| CSRF no OAuth          | `state` de uso único no Redis, TTL de 10 min — impede vincular conta de marketplace alheia    |
| XSS                    | React escapa por padrão; proibido `dangerouslySetInnerHTML`; CSP sem `unsafe-inline`          |
| SQL Injection          | Prisma parametrizado; `$queryRaw` só com `Prisma.sql`                                         |
| Consulta sem contexto  | Extensão Prisma + RLS fail-closed: devolve vazio, nunca tudo (ADR-003)                        |
| Webhook forjado        | Verificação de assinatura HMAC por provider + janela de timestamp + idempotência              |
| Roubo de token         | AES-256-GCM em repouso, TLS em trânsito, nunca serializado para o cliente, redigido em logs   |
| Repúdio                | `AuditLog` append-only para toda ação administrativa                                          |
| Segredos               | Só em env/secret manager; `.env` no gitignore; `.env.example` sem valores reais               |

**Nunca armazenamos a senha do marketplace.** O fluxo OAuth é a única via — você
autentica no site oficial do canal e o que volta para cá é um token.

**O que a ausência de login implica.** Não há barreira entre quem alcança a
porta e a aplicação. Numa rede local isso é a premissa do produto; expor a porta
para a internet deixa de ser uma decisão de rede e passa a ser de segurança.

---

## 14. Deploy

**Desenvolvimento:** `docker compose up` sobe Postgres 16, Redis 7, `web`, `api` e
`worker` com hot reload. Um comando, zero instalação local além de Docker.

**Produção — VPS (recomendado para custo/controle):**

```
Caddy (TLS automático)
 ├─ / ................ web       (Next.js standalone, 2 réplicas)
 ├─ /api ............. api       (NestJS, 2 réplicas)
 └─ /socket.io ....... api       (sticky por IP hash)
worker  (N réplicas, sem porta exposta)
postgres + pgbouncer  (volume persistente, backup diário via pg_dump → S3)
redis                 (AOF everysec)
```

**Produção — Railway:** cada serviço vira um service; Postgres e Redis gerenciados;
migrations no `releaseCommand`. Menos operação, mais custo por GB.

Imagens Docker multi-stage (`deps → build → runner`), Node 22 alpine, usuário não-root,
`output: "standalone"` no Next. Healthchecks `/health/live` e `/health/ready`
(ready valida Postgres + Redis). Migrations com `prisma migrate deploy` em job separado,
nunca no boot da aplicação.

---

## 15. Escalabilidade

| Dimensão               | Estratégia                                                                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Conexões WebSocket     | Gateway stateless + `@socket.io/redis-streams-adapter`; escala horizontal com sticky sessions. ~10k conexões por réplica de 1 vCPU.            |
| Throughput de webhooks | Controller magro (só valida e enfileira) escala independente dos workers.                                                                      |
| Processamento          | BullMQ com concorrência por fila e rate limit por provider, respeitando cota das APIs.                                                         |
| Leitura da dashboard   | Métricas quentes em Redis: leitura O(1) por tenant, independente do volume de pedidos.                                                         |
| Banco                  | PgBouncer (transaction pooling); índices compostos por `companyId`; read replica quando relatórios pesarem; particionamento mensal de `Order`. |
| Fan-out                | Um evento por empresa, não por cliente: broadcast na room `company:{id}`. 50 TVs da mesma empresa = 1 publish.                                 |
| Isolamento             | Fila e rate limit por tenant impedem que uma empresa de alto volume degrade as demais.                                                         |
| Observabilidade        | Logs estruturados (pino) com `traceId` + `companyId`, métricas Prometheus (`/metrics`), OpenTelemetry no Beta.                                 |

**Gargalo previsto e resposta:** o primeiro limite real é a **cota da API do Mercado
Livre**, não nossa infraestrutura. Por isso rate limit por conexão na fila, cache de
recursos já buscados e backfill em janelas paginadas.

---

## 16. Riscos e mitigações

| Risco                                                        | Mitigação                                                                                                        |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Refresh token de uso único do ML invalidado por concorrência | Lock distribuído por conexão no refresh                                                                          |
| Amazon sem webhook                                           | `capabilities` na porta + estratégia de polling desde o MVP                                                      |
| Sandbox/credencial de marketplace demora a ser liberada      | `FakeProvider` com gerador de eventos realistas, permitindo desenvolver e demonstrar toda a stack sem credencial |
| Drift de métricas em sessão longa de TV                      | `metrics.tick` de 30 s + job de reconciliação contra o Postgres                                                  |
| Deploy derruba as TVs                                        | Reconexão automática com backoff; a TV volta sozinha sem intervenção física                                      |
| Vazamento entre tenants                                      | Duas camadas independentes (aplicação + RLS) e teste automatizado de isolamento em CI                            |

```

```
