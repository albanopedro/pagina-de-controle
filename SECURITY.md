# Segurança

Este arquivo consolida o estado da segurança do projeto e as pendências
registradas. Tudo aqui foi verificado em auditoria (agosto/2026).

## Postura

O dashboard opera **sem autenticação** (decisão ADR-004: operador único em rede
local). Quem alcança as portas 3000/3333 alcança tudo — leitura e escrita, sem
distinção de cliente. Logo, **a interface de escuta é o controle de acesso**, e
não um detalhe de configuração.

Por isso os dois serviços escutam em `127.0.0.1` por padrão (`BIND_HOST` na API,
`WEB_BIND_HOST` no web; no compose, portas publicadas em `127.0.0.1`). A TV roda
na mesma máquina, então escutar na rede não entrega função nenhuma — só
superfície. Abrir para `0.0.0.0` é decisão deliberada: significa publicar
faturamento, pedidos e auditoria sem senha para todo aparelho do mesmo Wi-Fi.

Fechar a rede tem um custo que precisa estar dito: **o marketplace deixa de
alcançar o endpoint de webhook.** Isso não é aceito como perda — a varredura
periódica (`OrderSyncService`) pergunta ao canal o que mudou de minuto em
minuto, e entrega venda nova sem nenhuma porta aberta. Quem reabrir a rede para
receber webhook está trocando a postura inteira por latência de segundos.

Nenhuma mudança de código substitui um **firewall/IP-allowlist na borda** se a
instalação for exposta além da LAN, e jamais publicar em internet sem adicionar
autenticação.

> **Auditoria de agosto/2026 encontrou isto aberto.** A API tinha `0.0.0.0`
> fixo e o servidor do Next caía em `HOSTNAME || '0.0.0.0'` sem ninguém definir
> `HOSTNAME` — inclusive no `start.command`, que é o caminho de produção.
> Verificado do IP da LAN: `/orders` devolveu 238 pedidos com comprador,
> `/dashboard` o faturamento, `/audit` o log inteiro, e o painel web respondeu 200. O firewall do macOS estava desligado. O defeito é invisível de dentro da
> máquina, porque por `localhost` o comportamento é idêntico nos dois casos.

## Vulnerabilidades de dependências

`pnpm audit --prod`:

- **11 → 5** após a correção de agosto/2026 (Next 15.5.23 + overrides).
- As **5 restantes são todas de ferramentas de dev** (eslint/prettier/ajv):
  `brace-expansion` (2), `fast-uri`, `js-yaml`. Não entram na imagem de
  produção. Conferir se persistem: `pnpm audit --prod`.
- O caminho de produção está limpo: `sharp 0.35.3`, `postcss 8.5.23`,
  `nanoid 3.3.18`. O Next 15 pina `postcss@8.4.31` (vulnerável), por isso os
  `overrides` em `pnpm-workspace.yaml`. Revisar os overrides ao subir para
  Next 16.

## CSP com nonce (web)

`apps/web/src/middleware.ts` emite CSP com `script-src 'self' 'nonce-<aleatório>'`,
sem `'unsafe-inline'`.

- O Next extrai o nonce do header `Content-Security-Policy` **do request** e o
  aplica nos scripts inline que injeta. Por isso o middleware encaminha o CSP
  em `NextResponse.next({ request: { headers } })` — sem isso o nonce nunca é
  aplicado (foi o que quebrou a tentativa anterior).
- Verificado em build de produção: 8/8 scripts inline com nonce, batendo com o
  header. Páginas dinâmicas estão todas cobertas.
- **O Next só cobre os scripts que ele mesmo injeta.** Os de biblioteca não: o
  `next-themes` insere um script inline **bloqueante** — o que aplica a classe de
  tema antes da primeira pintura — e ele nasce sem nonce. Bloqueado, a página
  pintava clara e só escurecia na hidratação: flash branco a cada carregamento.
  O middleware passou a publicar o nonce também em `x-nonce`, o layout raiz o lê
  e repassa ao `ThemeProvider`. Ao adicionar qualquer biblioteca que injete
  script inline, verificar este mesmo ponto.
- **A limitação do 404 deixou de existir.** Ler `headers()` no layout raiz
  tornou a árvore dinâmica — inclusive `/_not-found`, antes pré-renderizado
  estático e por isso sem nonce. Verificado no build de produção: 0 scripts sem
  nonce na página de 404. Custo aceito: nenhuma rota é estática, o que já era o
  caso de todas as páginas do painel (`force-dynamic`, porque mostram número de
  venda).
- `style-src 'unsafe-inline'` permanece: o Tailwind injeta estilos em runtime e
  `style-src-attr` não aceita nonce.

## Infraestrutura (docker-compose)

- `POSTGRES_PASSWORD` e `REDIS_PASSWORD` são **obrigatórios** (fail-fast): sem
  eles o container não sobe, em vez de subir com credencial padrão.
- Redis roda com `requirepass`; o `REDIS_URL` do compose já inclui a senha.
- Portas `5432` e `6379` estão restritas a `127.0.0.1` no host. Containers se
  falam pela rede interna do compose; a LAN não enxerga banco/cache.
- **Pendência**: o papel criado pelo compose (`POSTGRES_USER`) é **superuser**
  na imagem oficial do Postgres — superusuário ignora RLS mesmo com `FORCE`.
  O caminho nativo cria o papel com `NOSUPERUSER`
  (`scripts/db-setup.sh`). No Docker, criar um papel de aplicação
  `NOSUPERUSER` separado em `docker-entrypoint-initdb.d` antes de usar em
  produção.
- Serviços trafegam em claro na rede (sem TLS entre Postgres/Redis). Aceitável
  em LAN confiável; revisar antes de qualquer trânsito não confiável.

## Proxy reverso

`TRUST_PROXY` no `.env` da API (desligado por padrão). Sem proxy, um
`X-Forwarded-For` forjado burlaria o rate limit — por isso é opt-in. Ao colocar
a API atrás de Caddy/nginx, setar `TRUST_PROXY=1` (ou lista de proxies).

## Pendências registradas

| #   | Item                                                            | Risco                                                                 | Status                                                                                                                                                      |
| --- | --------------------------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Sem autenticação (ADR-004)                                      | Se expor à internet = exposição total                                 | Documentado; firewall de borda recomendado                                                                                                                  |
| 2   | Webhook do Mercado Livre não assinado                           | Push forjado gera chamadas à API do ML                                | Mitigado por re-fetch idempotente com token próprio                                                                                                         |
| 3   | Webhook: janela entre claim (`SET NX`) e `queue.add`            | Se o processo morre, reenvio descartado por 24h → venda perdida       | **Resolvida**: reserva curta (2min) + confirmação em 24h após enfileirar; reenvio duplicado é inofensivo (upsert por `connectionId`+`externalId`)           |
| 4   | Backfill fire-and-forget, sem retomada/lock                     | Pode perder ordens se o processo cair no meio                         | **Resolvida**: cursor persistido a cada página + lock Redis por conexão                                                                                     |
| 5   | `/metrics` e `/health` sem rate limit                           | Info disclosure menor (métricas de processo)                          | Por design, documentado                                                                                                                                     |
| 6   | `saveSettings` não invalida o cache de empresa em memória       | Settings podem ficar obsoletos até reiniciar                          | **Resolvida**: `company.forget()` após salvar                                                                                                               |
| 7   | `scope: "tenant"` no decorator de rate limit é código morto     | Só recorta por IP hoje                                                | **Resolvida**: scope honrado de verdade; padrão agora é `"ip"` explícito                                                                                    |
| 8   | `panelRotationSeconds`/`saleSound` persistidos, nunca aplicados | TV usa 20s fixos; som manual                                          | **Resolvida**: TV lê as settings e aplica ambas (a rotação converte para ms — passar os segundos crus fazia a tela piscar ~50×/s)                           |
| 9   | Shopee `feeAmount = 0`                                          | Margem errada até implementar `get_escrow_detail`                     | Aberta (funcional)                                                                                                                                          |
| 10  | Dashboard desktop não é tempo real (só `/tv` assina socket)     | Métricas desatualizam no desktop                                      | **Resolvida**: `DashboardLive` no layout da dashboard refaz o RSC a cada evento (tetos 5s e tick 30s)                                                       |
| 11  | Script do `next-themes` bloqueado pela CSP com nonce            | Flash de tema claro a cada carregamento                               | **Resolvida**: nonce publicado em `x-nonce` e repassado ao `ThemeProvider`; verificado no navegador (0 violações na página corrente)                        |
| 12  | API e web escutando em `0.0.0.0`, sem autenticação              | **Toda a rede local lia e escrevia** faturamento, pedidos e auditoria | **Resolvida**: `BIND_HOST`/`WEB_BIND_HOST` com padrão `127.0.0.1`, `HOSTNAME` no `start.command`, portas do compose em `127.0.0.1`; padrão travado em teste |
| 13  | `.env` com modo 644 (legível por qualquer conta da máquina)     | `ENCRYPTION_KEY` expõe **todos** os tokens de marketplace             | **Resolvida**: `chmod 600`. Verificar depois de recriar o arquivo — `pnpm setup` não define modo                                                            |
| 14  | Redação de log não cobria `refreshToken` nem `clientSecret`     | Latente: vazaria no dia em que alguém logasse o objeto inteiro        | **Resolvida**: paths acrescentados, com os dois níveis (`*.x` e `*.*.x`, porque o curinga do pino casa um nível só)                                         |
| 15  | `BETTER_AUTH_SECRET` vivo no `.env`, sem nenhum leitor          | Segredo morto que ninguém rotaciona e todo backup copia               | **Resolvida**: removido do `.env` (o código já não o lia desde a remoção do login)                                                                          |
| 16  | Testes dão `flushdb()` no **mesmo** Redis da aplicação          | `pnpm test` zerava as métricas do dia com o painel aberto             | **Resolvida**: `TEST_REDIS_URL` obrigatória, e recusada se apontar para o mesmo banco que `REDIS_URL`                                                       |
| 17  | Redis nativo sem AOF (`appendonly no`)                          | Reboot no meio do dia voltava com métricas de até 1h atrás, ou vazias | **Resolvida**: `start.command` liga `appendonly` e faz `config rewrite` a cada abertura                                                                     |
| 18  | Cache perdido nunca era reconstruído durante o dia              | TV em R$ 0,00 num dia de venda, até o fechamento das 3h               | **Resolvida**: a reconciliação horária reescreve o cache quando ele está zerado e o banco tem venda                                                         |

## Integridade do número na tela

Não é segurança no sentido de acesso, mas é o mesmo tipo de falha silenciosa: a
TV mostrando um valor errado sem nada indicar que está errado.

As métricas do dia vivem no Redis; o Postgres é a fonte da verdade. Três coisas
sustentam isso, e as três estiveram quebradas ao mesmo tempo:

1. **Os testes não escrevem no Redis da aplicação.** As suítes chamam
   `flushdb()`, que ignora `keyPrefix` e apaga o banco todo. `TEST_REDIS_URL` é
   obrigatória e **recusada se apontar para o mesmo banco** que `REDIS_URL` —
   sem essa comparação, bastaria copiar a URL e o defeito voltava calado.
2. **O Redis persiste.** `start.command` garante `appendonly yes` a cada
   abertura. Sem AOF, o RDB só salva "1h depois se houve ao menos uma mudança":
   um reboot à tarde voltava com um retrato velho, ou vazio.
3. **O cache perdido é reconstruído.** A reconciliação horária reescreve o dia a
   partir do Postgres quando o cache está zerado e o banco tem venda. Antes só
   registrava um aviso, e a tela ficava em R$ 0,00 até as 3h.

O reparo é deliberadamente conservador: só o cache **totalmente** vazio. A
ingestão grava no Postgres antes de aplicar no Redis, então sobrescrever um
cache apenas defasado contaria duas vezes a venda que estiver nessa janela — e
num painel de vendas, número inflado é pior que número velho, porque ninguém
desconfia dele. Perda parcial continua só avisando; o fechamento das 3h corrige
o histórico.

## Verificações que passaram (não regredir)

- Sem segredos em git/docker/logs; `.env` ignorado em `.gitignore`/`.dockerignore`.
- RLS fail-closed com `FORCE` em todas as tabelas; `set_config` transacional;
  `rlsSettingFor()` devolve `undefined` sem escopo → RLS nega.
- Credenciais de marketplace cifradas com AES-256-GCM (`TokenVault`, nonce 12B,
  `keyVersion` para rotação).
- OAuth: `state` 24 bytes aleatórios, consumo único (`GETDEL`), TTL 600s,
  rate limit 20/min.
- Shopee verifica HMAC com `timingSafeEqual`; payload verificado contra a API.
- Zod valida env e DTOs em toda fronteira; SQL sempre parametrizado.
- Sem `dangerouslySetInnerHTML`/`eval` no app; React escapa saída.
- pino redige `authorization`, cookies, `accessToken`, `refreshToken` e
  `clientSecret`. A defesa real, porém, é nenhum log receber objeto: todos
  passam ID e `String(error)`. Varredura dos 206 KB de `logs/painel.log`: zero
  ocorrências de `accessToken`, `refresh_token`, `client_secret` ou `Bearer`.
- Docker de produção roda como usuário `node` (não-root).
- **`Order.raw` nunca é populado** (0 de 238 linhas): guardaria o payload cru do
  marketplace, com PII de comprador. O mapper extrai só `buyer.id`. A promessa
  de não guardar PII desnecessária vale de fato, não só no schema.
- **Rotas `/dev/*` chamam `notFound()` em produção** — e o gate resiste ao
  `.env`, que traz `NODE_ENV=development`: `process.loadEnvFile` **não**
  sobrescreve variável já definida, então o `export NODE_ENV=production` do
  `start.command` prevalece. Verificado no Node 26.
- **Papel do banco não é `SUPERUSER` nem `BYPASSRLS`** na instalação nativa
  (`sld`: `rolsuper=f`, `rolbypassrls=f`) — o RLS é de verdade. O bypass
  explícito existe, mas só o harness de e2e o usa.
- **CORS restrito** a `CORS_ORIGINS` no HTTP e no Socket.IO (listas separadas):
  um site externo não lê resposta pelo navegador do operador.
- **Erros não vazam interno ao navegador**: `error.tsx` mostra texto de ação e,
  no máximo, o `digest` — nunca mensagem nem stack.
- **`clientSecret` não volta por rota alguma**, nem mascarado, nem na auditoria.

## Como reavaliar

```sh
pnpm audit --prod        # dependências
pnpm typecheck && pnpm lint && pnpm test
```

Com o painel no ar, confirmar que ele **não** responde fora da máquina. Trocar
`<IP>` pelo endereço da máquina na rede (`ipconfig getifaddr en0`):

```sh
curl -s -m 4 -o /dev/null -w "%{http_code}\n" http://<IP>:3333/orders   # esperado: falha
curl -s -m 4 -o /dev/null -w "%{http_code}\n" http://localhost:3333/orders # esperado: 200
```

Um `200` na primeira linha significa que o painel está publicado sem senha para
toda a rede. Conferir também o modo do `.env` (`ls -l .env` → `-rw-------`):
`pnpm setup` recria o arquivo e não define permissão.
