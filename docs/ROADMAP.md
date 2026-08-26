# Sales Live Dashboard — Roadmap

> Documento de Fase 2. Complementa [ARCHITECTURE.md](./ARCHITECTURE.md).
> Status: **aprovado** em 27/07/2026. Fases 3.1 a 3.4 concluídas.
>
> **Revisão de escopo (29/07/2026).** O produto passou a ser de uso pessoal, numa
> rede local. A autenticação de usuários foi **removida** — login, cadastro,
> sessão, papéis, convites e token de TV. O que as fases 3.3 e 4.4 entregaram
> nessa frente não vale mais; o restante (integrações, metas, vendas, produtos,
> configurações, histórico) continua de pé. Ver ADR-004.

Princípio: **toda fase termina com o sistema compilando, rodando e sem regressão.**
Nenhuma fase deixa código morto ou funcionalidade pela metade.

---

## MVP — "a TV mostra vendas reais em tempo real"

Objetivo: uma empresa conecta o Mercado Livre e vê suas vendas aparecerem na TV sem
recarregar a página.

### Fase 3.1 — Fundação

Monorepo pnpm + Turborepo, TypeScript estrito, ESLint/Prettier, Husky.
Pacotes `domain`, `application`, `infrastructure`, `contracts`, `config` vazios porém
ligados. Docker Compose com Postgres + Redis. `.env.example` completo e validação de env
com Zod (a aplicação recusa subir com env inválida). `dependency-cruiser` guardando a
regra de dependência entre camadas.

**Pronto quando:** `docker compose up` sobe o ambiente e `pnpm build` passa em todos os pacotes.

### Fase 3.2 — Domínio e banco

`schema.prisma` completo (todas as entidades da seção 5 da arquitetura), migration
inicial, seed de `Marketplace` e de uma empresa demo. Entidades e value objects do
domínio (`Money`, `DateRange`, `MarketplaceId`, `Percentage`). Serviços de domínio puros
(progresso de meta, ticket médio, previsão de faturamento) **com testes unitários** — são
as regras que não podem errar. Extensão Prisma de tenant + teste automatizado de
isolamento.

**Pronto quando:** migration aplica limpa, seed roda, testes de domínio verdes, teste de
isolamento entre tenants passa.

**Concluída.** 43 testes verdes. Entidades de domínio ricas (`Order`, `Product`) ficaram
para a 3.5, quando o primeiro caso de uso as consumir — antes disso seriam código sem
chamador. `MetricSnapshot` está modelado, mas o job que o materializa é da 4.3.

### Fase 3.3 — Autenticação e multiempresa

Better Auth com magic link, adapter Prisma, plugin de organização. Telas de login e
seleção de empresa. Guards por papel no Nest e nos Server Components. `DisplayToken` para
TV (geração, hash, revogação). `AuditLog` gravando ações administrativas.

**Pronto quando:** dois usuários de empresas diferentes logam e não enxergam dado um do outro.

**Concluída.** Fluxo de magic link verificado ponta a ponta, guard global fechado por
padrão no Nest, contexto de empresa aplicado por interceptor. A biblioteca de auth ficou
restrita ao app web — ver a revisão do ADR-004. Convites e a UI de gestão de usuários são
da 4.4; o `AuditLog` já grava, tendo a emissão de token de TV como primeira ação auditada.

### Fase 3.4 — Design System e shell

Tokens, preset Tailwind, shadcn/ui instalado. Componentes do design system com os cinco
estados de UX. Storybook-lite (rota `/dev/design-system`) para inspeção visual. Shell
desktop (sidebar, navbar, dark/light) e shell TV (full screen, sem chrome).

**Pronto quando:** todos os componentes renderizam nos cinco estados, dark e light, em
desktop, mobile e resolução de TV.

**Concluída.** Verificado no navegador em 1440×900 e 1920×1080, nos dois temas. Três
ajustes vieram de olhar a tela renderizada: conteúdo estourando o grid da TV, número
sobrepondo o anel do comparativo e animação de gráfico piscando a cada atualização.
`DataTable` e `Drawer` ficaram para quando houver lista real (4.4) — os primitivos do
shadcn já estão instalados.

### Fase 3.5 — Provider abstrato + FakeProvider ✅

`MarketplaceProvider`, `ProviderCapabilities`, `ProviderRegistry`. `FakeProvider` que
gera pedidos realistas em intervalo configurável — **desbloqueia toda a stack sem depender
de credencial de marketplace**. Caso de uso `IngestMarketplaceOrder` end-to-end.

**Pronto quando:** o FakeProvider grava pedidos normalizados no banco pelo mesmo pipeline
que os providers reais usarão. ✅

> **Entregue.** `MarketplaceProvider` com capacidades declaradas, `InMemoryProviderRegistry`,
> `FakeProvider` determinístico e `IngestMarketplaceOrder`. Surgiu uma porta não prevista,
> `TenantScope`: a ingestão começa **sem** empresa — um webhook só identifica a conta do
> marketplace — então é o caso de uso que abre o escopo depois de resolver a conexão.
> Script `pnpm simulate` injeta vendas pelo pipeline real.

### Fase 3.6 — Pipeline de ingestão e tempo real ✅

Endpoint de webhook (verificação, idempotência, ack rápido), BullMQ, workers de
normalização, métricas quentes no Redis, event bus por pub/sub, gateway Socket.IO com
rooms por empresa e autenticação de handshake. Cliente: `useSocket`, `useRealtime`,
`ConnectionStore`, reconexão com backoff.

**Pronto quando:** um pedido do FakeProvider aparece na TV em menos de 1 segundo, sem refresh. ✅

> **Entregue.** Webhook com verificação de assinatura, idempotência em Redis e ack
> em ~90 ms; BullMQ com retry exponencial; métricas quentes em Redis; gateway
> Socket.IO com salas por empresa; ponte Pub/Sub para escalar réplicas; tick de
> reconciliação de 30 s; cliente com reconexão infinita.
>
> As últimas vendas passaram a viver no Redis, não só no cliente: sem isso, uma TV
> que reinicia ficava com o painel vazio até a próxima venda.

### Fase 3.7 — Mercado Livre real 🟡

OAuth completo (authorize, callback, state, cofre de tokens), registro de webhook,
refresh automático com lock, backfill de 30 dias, `fetchOrder`/`listOrdersSince`,
sincronização de produtos e estoque. Tela de Integrações com status da conexão.

**Pronto quando:** uma conta real de ML conecta, faz backfill e reflete uma venda real na TV.
🟡 **Parcial — falta validação contra conta real.**

> **Entregue.** Cofre AES-256-GCM com rotação por versão de chave; `MercadoLivreProvider`
> completo (OAuth, notificações, pedidos, catálogo) coberto por HTTP mockado;
> `state` de uso único no Redis; renovação automática sob lock distribuído;
> backfill de 30 dias em segundo plano.
>
> **Pendente:** execução contra conta real do Mercado Livre. Sem `ML_CLIENT_ID` e
> `ML_CLIENT_SECRET`, o canal não é registrado e o sistema sobe com o simulador.
> Divergências de campo da API só aparecem nessa execução.

### Fase 3.8 — Dashboard TV v1 ✅

Widgets: faturamento de hoje, pedidos, unidades, ticket médio, pedidos por hora
(Recharts), meta diária com progresso, top produtos, últimas vendas, comparação com
ontem, indicador de conexão ao vivo. Animações Framer Motion, toast e som opcional de
venda. Rotação automática entre painéis quando houver mais conteúdo que tela.

**Pronto quando:** a TV roda 24h sem intervenção, sem vazamento de memória e sem
divergência de números. 🟡 **Sessão longa não observada.**

> **Entregue.** Meta do dia com progresso, comparativo com ontem, som opcional de
> venda, destaque da venda recém-chegada, rotação de painéis e recorte por canal.
>
> **Pendente:** ninguém observou a TV por 24h reais. Os pontos conhecidos de
> vazamento foram fechados (temporizadores, ouvintes de socket, nós de áudio,
> lista limitada), mas isso é revisão de código, não medição.

**→ Entrega do MVP:** uma empresa, um marketplace, uma TV, dados reais, tempo real.

---

## Beta — "produto multi-marketplace e administrável"

### Fase 4.1 — Shopee ✅

`ShopeeProvider`: OAuth, assinatura HMAC de webhook, normalização de pedidos e produtos.
Agregação multi-marketplace na dashboard (total consolidado + recorte por canal).

> **Entregue.** Provider completo com 22 testes de HTTP mockado. A segunda implementação
> forçou duas correções na porta que a primeira não revelava: `refreshTokens` passou a
> receber a conexão inteira (a Shopee exige `shop_id` no refresh) e `CodeExchange` ganhou
> `externalAccountId` (a Shopee identifica a loja já no callback).
>
> **Nunca executado contra a API real.** Assim como o Mercado Livre.

### Fase 4.2 — Amazon

`AmazonProvider` via SP-API com estratégia de polling (`capabilities.polling`), cursor de
sincronização e, opcionalmente, consumidor SQS. Valida na prática que a abstração aguenta
um provider sem webhook.

### Fase 4.3 — Métricas avançadas ✅

`MetricSnapshot` com job noturno. Comparativos com ontem, semana passada e mês anterior.
Ranking de categorias, tempo médio entre vendas, previsão de faturamento pela velocidade
atual, meta mensal. Reconciliação Redis ↔ Postgres.

> **Entregue.** Snapshot recalcula o dia do zero a partir dos pedidos, o que o torna a
> _correção_ do cache e não uma cópia dele. Comparativos leem snapshot; dia sem snapshot
> mostra "sem base" em vez de fingir zero. `forecastRevenue` e
> `calculateAverageTimeBetweenSales` deixaram de ser código morto. Reconciliação de hora em
> hora compara Redis com Postgres e registra divergência.
>
> Corrigido de passagem um bug do gráfico que vinha desde a 3.8: os pontos chegavam em
> reais e o eixo formatava como centavos, dividindo por cem duas vezes.

### Fase 4.4 — Painel administrativo ✅ 🟡 (parcial)

Gestão de usuários e convites, gestão de metas (diária, mensal, por marketplace),
configurações da empresa (fuso, moeda, som, tema), central de notificações, visualização
de webhooks e DLQ com reprocessamento manual, leitor de audit log.

> **Entregue.** Integrações (com cadastro de credenciais), Telas, Metas diárias, Vendas,
> Produtos, Usuários com convite por e-mail, Configurações da empresa e leitor de
> auditoria. `DataTable`, `Pagination` e `StatusFilter` entraram no Design System, todos
> como Server Components e com filtro/paginação na URL.
>
> Convites usam o plugin de organização do Better Auth em vez de reimplementação no Nest:
> ele é dono da associação, porque a empresa ativa vive na sessão que ele emite.
>
> **Falta:** meta mensal na interface (a API já suporta). A DLQ de
> webhooks com reprocessamento **foi entregue** — tela `/webhooks`, filtro por
> status e reenvio do que falhou.
>
> **Central de notificações saiu do escopo** (ago/2026): o modelo `Notification`
> foi removido do schema por nunca ter tido leitor nem escritor. Volta, se voltar,
> junto da tela que a consumir.

> **Antecipado.** Integrações, Telas e Metas foram construídas fora de ordem, logo após
> o MVP: sem elas ninguém consegue conectar um marketplace, gerar o endereço de uma TV
> ou definir meta sem `curl` e `psql` — inclusive a validação do Mercado Livre com
> credenciais reais ficava bloqueada.
>
> **Pendente:** usuários e convites, configurações da empresa, notificações, DLQ e
> leitor de auditoria.

### Fase 4.5 — Mobile e polimento de UX

Layout mobile dedicado, offline mode com dados congelados e timestamp, empty/error states
revisados em todas as telas, acessibilidade (contraste, foco, `prefers-reduced-motion`),
i18n pt-BR com base preparada para en-US.

### Fase 4.6 — Endurecimento (parcial)

RLS no Postgres, rate limiting por tenant, CSP restritiva, rotação de chave de
criptografia (`keyVersion`), testes E2E (Playwright) dos fluxos críticos, testes de
integração dos providers com HTTP mockado, cobertura mínima em domínio e casos de uso.

**→ Entrega do Beta:** três marketplaces, administração completa, três modos de tela.

---

## Produção — "opera sozinho e escala"

### Fase 5.1 — Observabilidade (parcial)

Logs estruturados com `traceId` + `companyId`, métricas Prometheus, dashboards
operacionais (lag de fila, latência de webhook, conexões de socket, falhas de refresh),
alertas, Sentry.

> **Entregue.** Retenção de 90 dias do corpo dos webhooks, com lock por job para
> não multiplicar o trabalho por réplica. `traceId` atravessa webhook, fila e worker: o log do processamento carrega
> o mesmo identificador da notificação que o originou, e um identificador vindo de fora é
> reaproveitado em vez de descartado. Endpoint `/metrics` com webhooks por desfecho,
> pedidos ingeridos, latência do recebimento até a gravação, jobs esgotados e conexões de
> tempo real vivas.
>
> **Falta:** dashboards, alertas e Sentry.

### Fase 5.2 — Infraestrutura de produção

Compose de produção com Caddy, PgBouncer, réplicas de web/api/worker, adapter Redis
Streams no Socket.IO, backup automatizado com restore testado, CI/CD com migrations
versionadas e rollback.

### Fase 5.3 — Escala e performance

Teste de carga (k6) de webhooks e sockets, particionamento de `Order`, retenção de
payloads de webhook, tuning de cache e índices, orçamento de performance no CI.

### Fase 5.4 — Documentação e handoff

README completo, guia de contribuição, runbook operacional (o que fazer quando a fila
travar, a conexão expirar, a TV congelar), ADRs consolidados, guia de "como adicionar um
novo marketplace" (o teste real da arquitetura), documentação de API.

---

## Sequenciamento e dependências

```mermaid
flowchart TD
  F1["3.1 Fundação"] --> F2["3.2 Domínio + Banco"]
  F2 --> F3["3.3 Auth"]
  F2 --> F5["3.5 Provider + Fake"]
  F1 --> F4["3.4 Design System"]
  F3 --> F6["3.6 Ingestão + Realtime"]
  F5 --> F6
  F6 --> F7["3.7 Mercado Livre"]
  F4 --> F8["3.8 Dashboard TV"]
  F6 --> F8
  F7 --> B1["4.1 Shopee"]
  F8 --> B1
  B1 --> B2["4.2 Amazon"]
  B2 --> B3["4.3 Métricas avançadas"]
  B3 --> B4["4.4 Admin"]
  B4 --> B5["4.5 Mobile + UX"]
  B5 --> B6["4.6 Endurecimento"]
  B6 --> P1["5.x Produção"]
```

Caminho crítico: **3.1 → 3.2 → 3.5 → 3.6 → 3.8**. É o que prova a tese do produto
(venda entra, TV atualiza). Auth e Design System correm em paralelo. O `FakeProvider`
existe justamente para que a Fase 3.6 não fique bloqueada esperando credencial do
Mercado Livre.

---

## O que preciso de você antes da Fase 3

Nada disso bloqueia começar a Fase 3.1 — mas quanto antes forem respondidos, menos
retrabalho:

1. **Credenciais de marketplace** — já existe app criado no Mercado Livre
   (`client_id`/`client_secret`) ou começo tudo com o `FakeProvider`?
2. **Alvo de deploy** — VPS própria ou Railway? Muda o `docker-compose.prod.yml`.
3. **E-mail transacional** — provedor para o magic link (Resend, SES, SMTP próprio)?
4. **Escopo do MVP** — confirma Mercado Livre primeiro, Shopee no Beta? A dashboard de
   referência mostra ML e Shopee lado a lado; posso inverter ou fazer os dois no MVP,
   ao custo de ~1 fase.
5. **Metas** — meta única por empresa ou meta por marketplace desde o MVP?

---

## Auditoria técnica — 29/07/2026

Revisão completa da base antes de retomar as fases pendentes. O relatório
levantou 35 itens; o que mudou no código:

**Corrigido.** Autenticação religada nas duas pontas (a causa da remoção era o
`start` servindo o standalone sem `.next/static`, o que deixava a página sem
hidratar — o build agora produz saída completa). `rawBody` populado, sem o qual
toda notificação assinada da Shopee era recusada. Snapshot passou a aplicar a
mesma regra de faturamento da entidade `Order`, incluindo `PENDING`. Fim da
dupla contagem do dia no acumulado do mês. TV: som de venda deixou de disparar a
cada segundo. Fuso e moeda da empresa passaram a valer na exibição. Ordem dos
guards, corridas em metas e reprocessamento, laços sem teto na Shopee, categoria
mapeada no Mercado Livre, receita real nos rankings ao vivo, lock nos jobs
agendados, expurgo de payload.

**Removido.** 15 arquivos sem consumidor, três dependências não usadas e a porta
`ProviderRegistry`, substituída pela `ProviderFactory`.

**Descoberto ao corrigir.** O `dependency-cruiser` nunca resolveu o alias `@/`, o
que tornava todo módulo folha do web um falso órfão — e foi por isso que a regra
`sem-orfaos` acabou excluindo `apps/` inteiro. Corrigido; a regra agora cobre o
frontend.

**Em aberto.** Meta mensal na UI; colunas do schema sem uso
(`Customer.nickname`, `Product.status`, `OrderItem.productId`), que exigem
migration destrutiva e decisão de produto.

`apps/web` deixou de ser ponto cego: a suíte existe (ambiente `node`, sem jsdom)
e cobre as funções puras que decidem o que a tela mostra. Componente continua
sendo verificado no navegador, pelos testes de ponta a ponta.

---

## Varredura de pedidos — 11/08/2026

A ingestão dependia inteiramente do webhook, e o endurecimento de rede da mesma
data fechou a API em `127.0.0.1`. As duas decisões estavam certas e juntas
produziam um produto quebrado: conectar uma conta real traria o backfill de 30
dias e a tela **congelaria**, porque o marketplace não alcança a máquina.

`OrderSyncService` fecha isso perguntando ao canal, de minuto em minuto, o que
mudou desde a última sincronização — pelo mesmo `listOrdersSince` que o backfill
usa, pelo mesmo caso de uso e com a mesma idempotência. **Sem abrir porta
nenhuma**, que é o ponto: numa máquina doméstica, exigir redirecionamento de
porta ou túnel seria trocar o defeito por um risco.

É também o que `capabilities.polling` sempre descreveu — "o caminho de
reconciliação quando um evento se perde". O webhook segue valendo onde alcança.

Detalhes que custaram decisão:

- **A janela tem sobreposição e teto.** Sem sobreposição, um pedido na borda não
  é visto por passagem nenhuma; sem teto, a primeira passagem depois de dias
  desligado vira um backfill no meio do expediente. Um teste pegou um terceiro
  caso na revisão: marca d'água adiantada por relógio dessincronizado devolvia
  uma janela no futuro, e a tela congelaria sem erro em lugar nenhum.
- **Lock compartilhado com o backfill.** Os dois varrem a mesma conta pelo mesmo
  endpoint; correr juntos desperdiça chamada e embaralha paginação.
- **O simulador fica de fora.** Ele não consulta vendas, inventa: cada chamada
  devolve de 3 a 12 pedidos com identificadores novos, e a idempotência não
  segura nada. Varrido a cada minuto, encheria o banco com milhares de vendas
  falsas por dia.

`Notification` estava nesta lista e **saiu**: a migration
`20260730120000_remove_notifications` derrubou a tabela, o enum e as políticas de
RLS que a acompanhavam. Era o único item da lista sem decisão de produto pendente
— nunca houve leitor nem escritor, então não havia dado a preservar.
