#!/bin/bash
#
# Atalho de duplo clique: sobe o painel em modo produção e o mantém no ar.
#
# Quem usa este arquivo não abre terminal. Isso define tudo o que vem abaixo:
# nada pode exigir um comando digitado, toda falha precisa dizer o que fazer em
# português, e um processo que morrer às 3 da manhã tem que voltar sozinho.
#
# Roda o build (`node dist/main.js`, servidor standalone do Next) e não `pnpm
# dev`. O modo de desenvolvimento recompila a cada arquivo tocado, serve código
# sem otimização e não sobrevive a uma queda — três coisas que só fazem sentido
# para quem está escrevendo o código.

# A pasta do próprio script, e não um caminho absoluto: versionado com o
# caminho da máquina de quem o escreveu, o atalho não funcionava em nenhuma
# outra — inclusive depois de mover o projeto de lugar. Precisa ser o primeiro
# passo: é o que permite localizar scripts/lib.sh logo abaixo.
cd "$(dirname "${BASH_SOURCE[0]}")" || {
  echo "Erro: pasta do projeto nao encontrada"
  exit 1
}

RAIZ="$PWD"
LOG="$RAIZ/logs/painel.log"
STAMP="$RAIZ/.painel-build"
FLAG_PARADA="$RAIZ/.painel-parando"
PIDFILE="$RAIZ/logs/painel.pid"
URL="http://localhost:3000/monitor"

mkdir -p "$RAIZ/logs"

# PATH do Homebrew e a função `registrar()` — compartilhados com
# conectar.command, em scripts/lib.sh. Depende de `$LOG` já estar definida.
source "$RAIZ/scripts/lib.sh"

# O log é a única testemunha de uma queda de madrugada. Cortado em 5 MB para
# não crescer sem limite numa máquina que nunca vai ser administrada.
if [ -f "$LOG" ] && [ "$(wc -c <"$LOG")" -gt 5242880 ]; then
  mv "$LOG" "$LOG.anterior"
fi

# --- Uma instância só --------------------------------------------------------
#
# Sem esta trava, abrir o atalho com ele já rodando derruba o painel: a segunda
# instância mata as portas da primeira, a primeira reinicia os processos por
# cima, e as duas passam a brigar pela mesma porta até o supervisor desistir.
# No meio da briga o navegador chega a receber a página sem o CSS, porque o
# servidor que respondeu não é o dono do build em disco.
#
# E clicar de novo é o reflexo natural de quem achou que não abriu. Então o
# segundo clique tem que fazer a coisa óbvia: trazer o painel para a frente.
if [ -f "$PIDFILE" ]; then
  outro="$(cat "$PIDFILE" 2>/dev/null)"
  # Confirmar que o número existe não basta — PID é reciclado, e adotar um
  # processo alheio que herdou o número faria o atalho se recusar a abrir. A
  # checagem olha o comando, e mora em scripts/lib.sh porque macOS e Windows
  # não têm forma comum de consultá-lo (`ps -o command=` contra WMI).
  if processo_e_o_atalho "$outro"; then
    echo
    echo "  O painel já está aberto."
    echo "  Trazendo a janela para a frente…"
    echo
    registrar "segundo clique ignorado (instância $outro já no ar)"
    abrir_navegador "$URL"
    sleep 2
    exit 0
  fi
  registrar "removendo pid antigo ($outro) — processo não existe mais"
fi

echo $$ >"$PIDFILE"
rm -f "$FLAG_PARADA"

# Falha que impede o painel de subir. Explica, aponta a saída e **segura a
# janela aberta** — se o script simplesmente sair, o Terminal fecha e a
# mensagem some antes de alguém conseguir ler.
desistir() {
  echo
  echo "  ✗ $1"
  echo
  [ -n "${2:-}" ] && {
    echo "    $2"
    echo
  }
  echo "    Detalhes técnicos: $LOG"
  echo
  registrar "PARADA: $1"
  echo "  Pressione Enter para fechar."
  read -r _
  exit 1
}

echo
echo "  Sales Live Dashboard"
echo "  ────────────────────"
echo

# --- Configuração ------------------------------------------------------------

[ -f .env ] || desistir "Configuração não encontrada (.env)." \
  "Abra o Terminal nesta pasta e rode: pnpm setup"

# As variáveis precisam existir no ambiente antes de subir os processos. O
# servidor standalone do Next não lê o .env da raiz sozinho — ele procura ao
# lado do próprio server.js, que fica enterrado dentro de .next/standalone.
#
# Lido linha a linha em vez de `source`, porque `source` **executa** o arquivo:
# um caminho com parêntese — e a pasta deste projeto tem um — vira erro de
# sintaxe, o sourcing aborta no meio, e todas as variáveis dali para baixo
# somem em silêncio. O sintoma não parece nada com a causa: o build morria
# reclamando de `<Html>` no prerender do /404.
carregar_env() {
  local linha chave valor
  while IFS= read -r linha || [ -n "$linha" ]; do
    linha="${linha%$'\r'}"
    linha="${linha#"${linha%%[![:space:]]*}"}"
    [ -z "$linha" ] && continue
    case "$linha" in '#'*) continue ;; esac

    linha="${linha#export }"
    chave="${linha%%=*}"
    [ "$chave" = "$linha" ] && continue
    [[ "$chave" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue

    valor="${linha#*=}"
    # Aspas envolventes são delimitador do formato, não parte do valor.
    case "$valor" in
      \"*\") valor="${valor:1:${#valor}-2}" ;;
      \'*\') valor="${valor:1:${#valor}-2}" ;;
    esac

    export "$chave=$valor"
  done <.env
}
carregar_env

# O .env traz `NODE_ENV=development`, que é o certo para `pnpm dev` — mas este
# atalho é o caminho de produção, e a diferença não é cosmética: com NODE_ENV
# em development o `next build` falha no prerender do /404 com uma mensagem
# sobre `<Html>` que não tem relação nenhuma com a causa. Sobrepor aqui, depois
# de carregar o arquivo, mantém o .env servindo ao desenvolvimento sem que este
# script dependa de alguém lembrar de trocá-lo.
export NODE_ENV=production

# Só esta máquina enxerga o painel — a menos que o `.env` diga o contrário.
#
# O servidor do Next lê `HOSTNAME`, não `BIND_HOST`/`WEB_BIND_HOST` — por isso
# a variável muda de nome aqui. O padrão é `127.0.0.1`: sem isso o painel
# inteiro ficava publicado na rede local, e como não existe login, qualquer
# aparelho no mesmo Wi-Fi lia faturamento, pedidos e auditoria, e escrevia por
# cima. A TV roda neste mesmo computador, então escutar na rede nunca serviu
# para nada aqui.
#
# `${WEB_BIND_HOST:-127.0.0.1}`, e não um valor fixo: o `.env.example` já
# documenta trocar `BIND_HOST`/`WEB_BIND_HOST` para `0.0.0.0` como o jeito de
# abrir a rede quando a TV for outro aparelho — um valor fixo aqui *sobrescreveria*
# essa edição sempre que alguém abrisse o painel por este atalho, tornando a
# instrução do `.env.example` falsa para quem usa o caminho documentado. Sabendo
# disso, é publicar dado sem senha — ligue o firewall antes.
export HOSTNAME="${WEB_BIND_HOST:-127.0.0.1}"
export BIND_HOST="${BIND_HOST:-127.0.0.1}"

# Telemetria do Next, desligada. Vem ligada de fábrica e envia dados de build e
# uso para a Vercel. É anônima, mas é a única conexão de saída que este sistema
# abriria sem ninguém ter pedido — e o painel roda fechado em 127.0.0.1.
# Exportada aqui, e não só no .env, porque o Next lê esta chave antes de
# carregar o arquivo.
export NEXT_TELEMETRY_DISABLED=1

# --- Banco e cache -----------------------------------------------------------

echo "  Verificando serviços…"

if ! pg_isready -q 2>/dev/null; then
  echo "  · Postgres parado, iniciando…"
  registrar "iniciando postgres"
  iniciar_postgres
  for _ in $(seq 1 20); do
    pg_isready -q 2>/dev/null && break
    sleep 1
  done
fi
pg_isready -q 2>/dev/null || desistir "O banco de dados não subiu." \
  "Reinicie o computador e abra este atalho de novo."

if ! redis-cli ping >/dev/null 2>&1; then
  echo "  · Redis parado, iniciando…"
  registrar "iniciando redis"
  iniciar_redis
  for _ in $(seq 1 15); do
    redis-cli ping >/dev/null 2>&1 && break
    sleep 1
  done
fi
redis-cli ping >/dev/null 2>&1 || desistir "O cache não subiu." \
  "Reinicie o computador e abra este atalho de novo."

# Persistência do Redis (AOF), garantida a cada abertura.
#
# É onde vivem as métricas do dia — faturamento, pedidos, últimas vendas. Sem
# AOF, o Redis só grava em disco por RDB, cujo gatilho mais frouxo é "1 hora se
# houve ao menos uma mudança": reiniciar a máquina no meio da tarde volta com
# um retrato de até uma hora atrás, ou vazio se ainda não salvou nada no dia.
#
# O painel não se recupera sozinho disso durante o dia — o que reconstrói tudo
# do Postgres é o fechamento das 3h. Até lá a TV mostraria menos venda do que
# houve, ou zero, sem nenhum sinal de que está errada.
#
# `config set` vale já; `config rewrite` grava no redis.conf para valer no
# próximo boot. Ambos são idempotentes e silenciosos se já estiverem certos.
if [ "$(redis-cli config get appendonly 2>/dev/null | tail -1)" != "yes" ]; then
  registrar "ligando persistencia AOF do redis"
  redis-cli config set appendonly yes >>"$LOG" 2>&1
  redis-cli config rewrite >>"$LOG" 2>&1 || registrar "aviso: config rewrite falhou (AOF vale nesta sessao)"
fi

echo "  ✓ Banco e cache no ar"

# --- Build -------------------------------------------------------------------

# Reconstrói só quando algum arquivo de código está mais novo que o último
# build. Numa máquina que nunca recebe alteração isso nunca dispara, e o painel
# abre em segundos; depois de um `git pull`, dispara sozinho e evita rodar
# silenciosamente uma versão velha.
precisa_build() {
  [ -f apps/api/dist/main.js ] || return 0
  [ -f apps/web/.next/standalone/apps/web/server.js ] || return 0
  [ -f "$STAMP" ] || return 0
  [ -n "$(find apps packages -type f \
    \( -name '*.ts' -o -name '*.tsx' -o -name '*.css' -o -name '*.prisma' \) \
    -not -path '*/node_modules/*' -not -path '*/.next/*' -not -path '*/dist/*' \
    -not -path '*/generated/*' \
    -newer "$STAMP" -print -quit 2>/dev/null)" ]
}

if precisa_build; then
  echo "  · Preparando o painel (leva 1 ou 2 minutos)…"
  registrar "build iniciado"
  if ! pnpm install --frozen-lockfile >>"$LOG" 2>&1; then
    desistir "Não consegui preparar as dependências." \
      "Verifique se há internet e abra o atalho de novo."
  fi
  if ! pnpm build >>"$LOG" 2>&1; then
    desistir "Não consegui preparar o painel." \
      "Mande o arquivo de log para quem cuida do sistema."
  fi
  touch "$STAMP"
  echo "  ✓ Painel preparado"
  registrar "build concluído"
fi

# Idempotente e rápido quando não há nada pendente. Existe para o caso de uma
# atualização trazer mudança de banco: sem isso o painel subiria e quebraria em
# cima de um schema velho, com um erro que ninguém aqui saberia interpretar.
if ! pnpm --filter @sld/infrastructure db:deploy >>"$LOG" 2>&1; then
  desistir "Não consegui atualizar o banco de dados." \
    "Mande o arquivo de log para quem cuida do sistema."
fi

# --- Processos ---------------------------------------------------------------

# `liberar_porta` mora em scripts/lib.sh: descobrir quem escuta numa porta não
# tem nada em comum entre `lsof` e `netstat`, e concentrar lá mantém as
# diferenças de sistema num arquivo só. Em ambos, só quem **escuta** é morto —
# incluir quem tem uma conexão para a porta derrubaria o próprio navegador
# aberto no painel.
liberar_porta 3000
liberar_porta 3333

# Mantém um processo no ar. Se ele cair, sobe de novo — mas desiste depois de 5
# quedas em 2 minutos: passado esse ponto o problema não é transitório, e ficar
# reiniciando em laço só esquenta a máquina e enche o disco de log.
supervisionar() {
  local rotulo="$1"
  shift
  local quedas=0
  local janela=$SECONDS

  while [ ! -f "$FLAG_PARADA" ]; do
    "$@" >>"$LOG" 2>&1
    [ -f "$FLAG_PARADA" ] && return 0

    if [ $((SECONDS - janela)) -gt 120 ]; then
      quedas=0
      janela=$SECONDS
    fi
    quedas=$((quedas + 1))

    if [ "$quedas" -ge 5 ]; then
      registrar "$rotulo caiu $quedas vezes seguidas — desistindo"
      echo
      echo "  ✗ O $rotulo não para de cair."
      echo "    Feche esta janela, reinicie o computador e tente de novo."
      echo "    Se continuar, mande este arquivo: $LOG"
      touch "$FLAG_PARADA"
      return 1
    fi

    registrar "$rotulo caiu, reiniciando (tentativa $quedas)"
    echo "  · O $rotulo parou. Reiniciando…"
    sleep 3
  done
}

encerrar() {
  touch "$FLAG_PARADA"
  echo
  echo "  Encerrando…"
  # Daqui em diante só resta derrubar processos, e o barulho de job control do
  # bash não acrescenta nada a quem está fechando a janela. O log já tem tudo.
  exec 2>>"$LOG"
  registrar "encerrado pelo usuário"
  liberar_porta 3000
  liberar_porta 3333
  rm -f "$PIDFILE"
  exit 0
}
trap encerrar INT TERM

registrar "iniciando painel"
echo "  · Subindo o painel…"

# A saída de erro de cada supervisor vai para o log, e não para a tela. O que
# se quer esconder é o aviso de job control do bash — "Killed: 9" — emitido
# pelo shell do supervisor quando o processo morre por sinal. Ele não passa
# pelo redirecionamento lá de dentro, porque quem escreve é o shell, não o
# programa; e na tela ele só assusta quem veio ver as vendas. A linha em
# português que vem logo depois é a que informa de fato.
supervisionar "serviço de dados" node apps/api/dist/main.js 2>>"$LOG" &
supervisionar "painel" node apps/web/.next/standalone/apps/web/server.js 2>>"$LOG" &

# --- Abertura do navegador ---------------------------------------------------

(
  for _ in $(seq 1 60); do
    [ -f "$FLAG_PARADA" ] && exit 0
    if curl -s -o /dev/null "$URL" 2>/dev/null; then
      abrir_navegador "$URL"
      echo
      echo "  ✓ Painel aberto em $URL"
      echo
      echo "  Deixe esta janela aberta — ela é quem mantém o painel no ar."
      echo "  Para desligar: feche a janela ou pressione Ctrl+C."
      echo
      exit 0
    fi
    sleep 1
  done
  echo
  echo "  ✗ O painel demorou demais para responder."
  echo "    Feche esta janela e abra o atalho de novo."
) &

wait

# Chegar aqui sem passar pelo `encerrar` significa que os supervisores saíram
# sozinhos — ou seja, algum processo desistiu de subir. A mensagem do supervisor
# já foi impressa; falta segurar a janela, senão o Terminal fecha e ela some
# antes de alguém ler.
rm -f "$PIDFILE"
if [ -f "$FLAG_PARADA" ]; then
  echo
  echo "  Pressione Enter para fechar."
  read -r _
fi
