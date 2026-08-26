# Sales Live Dashboard

Dashboard corporativa de vendas em tempo real para marketplaces (Mercado Livre, Shopee,
Amazon e futuros canais). Feita para ficar aberta numa TV, atualizando sozinha a cada venda.

> **Status:** MVP completo e Beta em andamento. Mercado Livre e Shopee implementados,
> tempo real na TV, painel administrativo, snapshots diários, RLS e testes de ponta a ponta.
> Arquitetura em [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · roadmap em [docs/ROADMAP.md](docs/ROADMAP.md) ·
> lacunas conhecidas ao [final deste arquivo](#o-que-ainda-não-existe).

---

## Requisitos

| Ferramenta | Versão | Instalação no macOS                     |
| ---------- | ------ | --------------------------------------- |
| Node       | ≥ 22   | `brew install node`                     |
| pnpm       | 11     | `npm i -g pnpm`                         |
| PostgreSQL | 17     | `brew install postgresql@17`            |
| Redis      | 7+     | `brew install redis`                    |
| Docker     | ≥ 24   | opcional — `brew install --cask docker` |

## Começando

```bash
pnpm install
pnpm setup
pnpm db:setup
pnpm dev
```

`pnpm setup` cria o `.env` e o link `apps/web/.env`. `pnpm db:setup` sobe os serviços,
cria os bancos, aplica as migrations e roda o seed.

- Web: http://localhost:3000
- API: http://localhost:3333 (`/health/live`, `/health/ready`)

A dashboard abre direto — não há login.

### Uso no dia a dia (máquina de quem só quer ver as vendas)

Duplo clique em **`start.command`**. Não requer terminal, e é o caminho de produção:
sobe Postgres e Redis se estiverem parados, reconstrói só quando há código novo, aplica
migrations pendentes, sobe os dois processos e abre o navegador no Monitor Geral.

Se um processo cair, ele volta sozinho — até 5 quedas em 2 minutos, ponto em que desiste
e mostra o que fazer, porque daí o problema não é transitório. A janela do Terminal é o
que mantém tudo no ar: fechá-la desliga o painel. Log em `logs/painel.log`.

Abrir o atalho com ele já rodando **não** sobe uma segunda instância: ele apenas traz a
janela do navegador para a frente. Sem essa trava as duas instâncias brigam pelas mesmas
portas e derrubam o painel — inclusive servindo a página sem CSS no meio da briga.

`pnpm dev` continua sendo o caminho de desenvolvimento — recompila a cada arquivo salvo,
mas não sobrevive a uma queda.

### Ver a dashboard com dado plausível

Sem integração conectada a tela nasce vazia. O simulador resolve:

```bash
pnpm --filter @sld/infrastructure simulate --count 20 --interval 2000
```

As vendas entram pelo mesmo caminho que um marketplace real usaria — fila, worker,
métricas, socket. Com a TV aberta, os números mudam enquanto o comando roda.

Para abrir a TV: **http://localhost:3000/tv**.

### Conectar um marketplace

Nenhuma senha de conta de vendedor entra neste sistema. Você autentica no site do
marketplace, que devolve um token — guardado cifrado.

1. Crie uma aplicação no Mercado Livre Developers ou na Shopee Open Platform.
2. Em **Configurações → Integrações → Cadastrar credenciais**, cole Client ID/Secret (ou Partner
   ID/Key, na Shopee). A tela mostra a URL de retorno a cadastrar lá.
3. Clique em **Conectar conta** e autorize.

> **O Mercado Livre exige HTTPS na URI de redirecionamento**, e o painel roda em
> `http://localhost:3000` — esse endereço o ML recusa no cadastro da aplicação. O atalho
> **`conectar.command`** resolve: abre um túnel HTTPS temporário, ajusta o `APP_URL`,
> mostra o endereço exato para colar no painel do ML, detecta sozinho quando a conta
> conecta e devolve tudo ao normal.
>
> O túnel existe **só durante a autorização**. Depois que o token existe, a renovação não
> usa URI de redirecionamento e a varredura é tráfego de saída — a máquina volta a ficar
> fechada. Exige `brew install cloudflared`.
>
> Marque **`offline_access`** nos escopos da aplicação: é ele que devolve o _refresh
> token_. Sem ele o ML entrega só um token de poucas horas, o agendador ignora conexões
> sem refresh token, e a conexão morre no mesmo dia.

A credencial é da empresa; quem não cadastrar a própria usa a da plataforma, se
`ML_CLIENT_ID`/`ML_CLIENT_SECRET` estiverem no ambiente.

Conectado, o backfill dos últimos 30 dias roda em segundo plano e, a partir daí, uma
**varredura de minuto em minuto** pergunta ao canal o que mudou.

> **Por que varredura, e não só webhook.** O painel escuta em `127.0.0.1` — o
> marketplace não tem como entregar notificação nessa máquina. Sem a varredura, conectar
> uma conta real traria os 30 dias e a tela **congelaria para sempre**, sem nenhum sinal
> de que parou. A varredura entrega venda nova em até um minuto **sem abrir porta
> nenhuma**: nada de redirecionamento no roteador, nada de túnel.
>
> O webhook continua valendo onde alcança (`/webhooks/:provider`), como caminho rápido.
> Os dois passam pelo mesmo caso de uso e pela mesma idempotência, então uma venda que
> chegue pelos dois entra uma vez só.

> **Nenhum dos dois canais foi executado contra a API real.** Ambos foram escritos
> contra a documentação e testados com HTTP mockado. O mapeamento de status e de
> valores é a parte mais provável de precisar ajuste no primeiro contato com uma
> conta de verdade.

## Scripts

| Comando           | O que faz                                             |
| ----------------- | ----------------------------------------------------- |
| `pnpm dev`        | Sobe web e api com hot reload                         |
| `pnpm build`      | Build de todos os pacotes, na ordem topológica        |
| `pnpm typecheck`  | `tsc --noEmit` em todo o workspace                    |
| `pnpm lint`       | ESLint em todo o workspace                            |
| `pnpm test`       | Vitest — 263 testes de unidade e integração           |
| `pnpm test:e2e`   | Playwright — ponta a ponta (exige `pnpm dev` rodando) |
| `pnpm arch:check` | Valida a regra de dependência entre camadas           |
| `pnpm db:setup`   | Cria bancos, migra e popula (idempotente)             |
| `pnpm db:migrate` | Cria e aplica uma migration nova                      |
| `pnpm db:seed`    | Repopula o catálogo de marketplaces e a empresa demo  |
| `pnpm db:studio`  | Prisma Studio                                         |
| `pnpm format`     | Prettier                                              |

## Banco de dados

Quatro bancos, todos criados por `pnpm db:setup`:

| Banco                           | Para quê                                                   |
| ------------------------------- | ---------------------------------------------------------- |
| `sales_live_dashboard`          | Desenvolvimento                                            |
| `sales_live_dashboard_shadow`   | Usado pelo Prisma para validar migrations                  |
| `sales_live_dashboard_test`     | Testes de integração — separado para não apagar seu dado   |
| `sales_live_dashboard_test_api` | Suíte da API, que roda em paralelo com a de infraestrutura |

### Isolamento multiempresa

Todo modelo com `companyId` passa pela extensão em
[`tenant-extension.ts`](packages/infrastructure/src/database/tenant/tenant-extension.ts),
que injeta o filtro em toda operação. Consulta sem contexto **falha** em vez de
devolver tudo — ausência de contexto é erro, não permissão:

```ts
await runInTenantContext({ companyId }, async () => await db.order.findMany());
```

`PrismaPromise` é lazy: aguarde a query **dentro** do callback, senão ela executa
fora do contexto. Operações legitimamente globais usam `runWithoutTenant()`.

### Segunda camada: Row Level Security

A extensão cobre operação de modelo, mas **SQL cru escapa dela** — e é justamente o
caminho usado quando o ORM não expressa a consulta. Por isso há políticas de RLS no
Postgres, _fail-closed_: sem contexto, a consulta não enxerga linha alguma.

> O papel do banco **não pode ser `SUPERUSER`**. Superusuário ignora RLS por completo,
> mesmo com `FORCE`, e sem erro nenhum — o isolamento passaria a existir só no papel.
> O `pnpm db:setup` cria o papel corretamente e rebaixa instalações antigas.

Testes de integração contra um Postgres real provam o isolamento nos dois caminhos, e
um teste de deriva compara o `schema.prisma` com a lista de modelos multiempresa.

## Acesso

**Não há login.** Abrir a aplicação abre a dashboard.

A instalação é de um operador só, numa rede local: um sistema de permissões cuja
tabela-verdade tem uma linha não protegeria nada, e cobraria uma tela de login em toda
abertura. O que sobrou de identidade é o mínimo que o dado ainda exige — `companyId`,
resolvido uma vez do banco por `CurrentCompany` e aplicado por interceptor em toda
requisição. A extensão do Prisma e o RLS continuam valendo: uma consulta sem contexto
devolve vazio, nunca tudo.

> **A porta é a fronteira.** Quem alcança `:3000` alcança a dashboard — inteira, com
> escrita junto, porque não há camada que distinga um cliente do outro.
>
> Por isso os dois serviços escutam **só em `127.0.0.1`**: a TV roda nesta mesma
> máquina, então escutar na rede não entregaria função nenhuma e publicaria
> faturamento, pedidos e auditoria para todo aparelho do mesmo Wi-Fi. Isso já esteve
> aberto — ver [SECURITY.md](SECURITY.md).
>
> Se a tela precisar ser outro aparelho, abra de propósito: `BIND_HOST=0.0.0.0` e
> `WEB_BIND_HOST=0.0.0.0` no `.env`. É publicar dado sem senha; ligue o firewall antes.

### Modo TV

`/tv` abre direto, no mesmo computador. Não há token de dispositivo: ele existia para
autorizar um aparelho separado e revogá-lo depois.

## Integrações com marketplaces

Esta é a **única** autenticação do produto — e é com terceiros, não com o sistema.

Em **Configurações › Integrações** há um cartão por canal, com o estado da conexão
(conectado, sincronizando, token expirado, desconectado), a última sincronização e os
botões de conectar, reconectar e desconectar.

Antes de conectar, cadastre no cartão o **Client ID** e o **Client Secret** da sua
aplicação — do painel de desenvolvedor do próprio marketplace. O segredo entra cifrado
(AES-256-GCM) e nunca sai: nenhuma rota o devolve, nem mascarado.

Conectar abre o OAuth oficial do canal. Você autentica **no site dele**, autoriza o
aplicativo, e o que volta para cá é um token de curta duração — renovado sozinho por um
agendador, sob lock distribuído. **Nenhuma senha de marketplace entra neste sistema.**

Conectado, o backfill dos últimos 30 dias roda em segundo plano e os webhooks passam a
alimentar a dashboard em tempo real.

## Design System

Vitrine em `/dev/design-system` e prévia da TV em `/dev/tv` (ambas só em desenvolvimento).

**Nenhum componente escreve cor literal.** Tudo sai dos tokens em
[`globals.css`](apps/web/src/app/globals.css), que define duas famílias: as semânticas do
shadcn (para os primitivos funcionarem sem alteração) e as do produto (`surface-*`,
`brand`, `positive`…). Trocar a marca é editar um arquivo.

### Uma densidade, não dois componentes

A mesma métrica é lida a 60 cm no desktop e a 5 metros na TV. Em vez de duplicar
componentes, cada um aceita `density="desktop" | "tv"`:

```tsx
<Stat label="Faturamento hoje" value={formatMoney(cents)} density="tv" tone="brand" />
```

### Decisões que vieram de olhar a tela

- **Números tabulares** (`.tabular`) em toda métrica — sem isso o valor treme a cada
  atualização, porque cada dígito tem largura diferente.
- **Gráficos não animam em modo TV.** Uma tela que se redesenha a cada venda, o dia
  inteiro, vira ruído em cima do dado — e gasta CPU sem parar.
- **Variação sempre com seta e sinal**, nunca só cor: daltonismo e TV mal calibrada.
- **Ranking corta em vez de estourar** (`limit`): numa TV não existe rolagem.
- **Offline mostra dado congelado com a hora**, em vez de tela vazia.

### Os cinco estados

Todo widget de dados cobre `loading`, `empty`, `error` (com _retry_), `offline` e
`success`. Estão todos em
[`states.tsx`](apps/web/src/components/design-system/states.tsx) — juntos de propósito,
porque quando moram longe alguém implementa só o caminho feliz.

## Estrutura

```
apps/
  web/            Next.js 15 — dashboard TV, desktop e mobile
  api/            NestJS 11 — webhooks, filas, Socket.IO, OAuth, agendadores
packages/
  domain/         Entidades, value objects e regras. Não depende de nada.
  application/    Casos de uso e ports. Depende só de domain.
  infrastructure/ Adapters: Prisma, Redis, providers de marketplace, cripto.
  contracts/      Schemas Zod compartilhados (ambiente, eventos de tempo real).
  config/         Presets de TypeScript e ESLint.
docs/             Arquitetura, roadmap e decisões.
docker/           Dockerfiles de web e api.
```

### Por que dois runtimes

Socket.IO precisa de processo persistente, o webhook do Mercado Livre exige `200` em
menos de meio segundo e o refresh de token precisa de agendador — nada disso cabe em
Route Handlers do Next. O Next cuida da apresentação e do BFF; o Nest cuida de tudo que
é evento, fila e tempo real. Detalhes em [ADR-001](docs/ARCHITECTURE.md#adr-001--backend-nestjs--nextjs-híbrido-não-apenas-next-api-routes).

### A regra de dependência é verificada

```
apps → infrastructure → application → domain
```

`pnpm arch:check` (também no hook de pre-commit) falha se alguém inverter uma seta:
domain importando biblioteca externa, application alcançando Prisma, ou um app importando
o outro. As regras estão em [.dependency-cruiser.cjs](.dependency-cruiser.cjs).

## Ambiente

Um único `.env` na raiz. `pnpm setup` cria a partir de [.env.example](.env.example) e
faz o link que o Next precisa para enxergá-lo.

Os schemas ficam em `packages/contracts/src/env` e a aplicação **recusa subir** com
ambiente inválido — a mensagem diz qual variável e por quê. Variáveis entram no schema
na fase em que passam a ser lidas; o `.env.example` já lista as futuras, comentadas.

## Testes

**Unidade e integração** (`pnpm test`) — domínio puro, casos de uso com dublês em
memória, repositórios contra Postgres e Redis reais, e as funções puras do frontend
(formatação de dinheiro e de intervalo, recorte de canais do monitor). O `apps/web` roda
em ambiente `node`, sem jsdom: componente se verifica no navegador, e é o que os testes
de ponta a ponta fazem.

> **Redis próprio, como já era com o Postgres.** As suítes chamam `flushdb()`, que
> ignora `keyPrefix` e apaga o banco inteiro — apontadas para o Redis da aplicação,
> zeravam as métricas do dia de quem estivesse com o painel aberto. `TEST_REDIS_URL`
> (padrão `redis://localhost:6379/1`) é obrigatória, e os testes **recusam subir** se
> ela apontar para o mesmo banco que `REDIS_URL`.

**Ponta a ponta** (`pnpm test:e2e`) — navegador real, socket real, pipeline real. O teste
central injeta a venda pelo endpoint de webhook e verifica o número mudando na TV sem
nenhum `reload()`. Exige `pnpm dev` rodando; detalhes em [e2e/README.md](e2e/README.md).

## Segurança

Estado consolidado, pendências e como reavaliar: [SECURITY.md](SECURITY.md).

- Nenhuma senha de marketplace é armazenada. A conexão é sempre por OAuth.
- Tokens cifrados em repouso com AES-256-GCM, com versão de chave gravada para
  permitir rotação sem downtime.
- Isolamento entre empresas em duas camadas independentes: extensão do Prisma e RLS.
- Rate limiting em janela deslizante, por origem (`ip`) por padrão. O recorte por
  empresa (`scope: "tenant"`) continua disponível na rota, para o caso de mais de uma
  dividir a instalação — com uma só, ele colapsaria numa constante e não conteria nada.
- CSP com nonce por requisição, sem `unsafe-inline` em script, mais HSTS,
  `frame-ancestors 'none'` e `Permissions-Policy`.
- Toda ação administrativa é registrada em auditoria append-only, com origem.
- Nada de segredo em `NEXT_PUBLIC_*`: esse schema é público por definição.

## Deploy

`docker-compose.yml` e os Dockerfiles estão no repositório, com estágios de
desenvolvimento e produção.

> **O Docker nunca foi executado nesta base.** Foi escrito na primeira fase e a máquina
> de desenvolvimento nunca teve Docker instalado. Trate os arquivos como ponto de
> partida a validar, não como caminho testado — todo o desenvolvimento e toda a
> verificação aconteceram com Postgres e Redis nativos.

## O que ainda não existe

Vale mais que um checklist verde:

- **Amazon e Magalu** não têm implementação. Aparecem no modelo, não na tela.
- **Notificações** não existem, nem em tela nem no schema: o modelo foi removido em
  agosto/2026 por nunca ter tido leitor nem escritor. Se voltarem, voltam junto da tela.
- **Rotação de chave** agora tem um script
  (`pnpm --filter @sld/infrastructure rotate-keys`) que reencripta tokens e
  credenciais gravados com uma versão antiga; falta só rodar isso em produção pela
  primeira vez para validar o processo fora do ambiente local.
- **Observabilidade operacional** — `traceId` correlacionado e um endpoint `/metrics`
  (Prometheus) existem; dashboard, alerta e Sentry não.
- **Nenhum teste de carga.** O custo do RLS — toda consulta virou uma transação de duas
  instruções — não foi medido.
- **Docker nunca subiu de verdade nesta base.** Uma revisão estática do `docker-compose.yml`
  achou e corrigiu três problemas reais que teriam derrubado o boot — `api` e `web` sem
  `ENCRYPTION_KEY`/`BETTER_AUTH_SECRET` (obrigatórios, sem default) — e a ausência de
  `.dockerignore`, que levaria o `.env` (segredos incluídos) para dentro da imagem no
  `COPY . .` do estágio de build. Falta o teste que só roda de verdade: subir os
  containers e ver se compilam e conversam entre si.

## Licença

Privado.
