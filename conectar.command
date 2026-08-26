#!/bin/bash
#
# Atalho de duplo clique: conecta a conta do marketplace.
#
# Existe por causa de uma exigência do Mercado Livre: a URI de redirecionamento
# do OAuth **tem que ser HTTPS**. O painel roda em `http://localhost:3000`, e
# esse endereço o ML recusa no cadastro da aplicação. A saída é um túnel HTTPS
# temporário apontando para esta máquina.
#
# O túnel só é necessário durante a autorização. Depois que o token existe, a
# renovação não usa URI de redirecionamento e a varredura de pedidos é tráfego
# de saída — o painel volta a funcionar com a máquina inteiramente fechada. Por
# isso este script derruba o túnel e devolve o `.env` ao normal no fim.
#
# Mesmas regras do start.command: quem usa não abre terminal, nada pode exigir
# comando digitado, e toda falha diz o que fazer em português.

# Mesmo primeiro passo do start.command: localiza a pasta antes de qualquer
# outra coisa, porque é o que permite achar scripts/lib.sh logo abaixo.
cd "$(dirname "${BASH_SOURCE[0]}")" || {
  echo "Erro: pasta do projeto nao encontrada"
  exit 1
}

RAIZ="$PWD"
LOG="$RAIZ/logs/conectar.log"
ENV="$RAIZ/.env"
TUNEL_LOG="$RAIZ/logs/tunel.log"

mkdir -p "$RAIZ/logs"
: >"$TUNEL_LOG"

# PATH do Homebrew e a função `registrar()` — compartilhados com
# start.command, em scripts/lib.sh. Depende de `$LOG` já estar definida.
source "$RAIZ/scripts/lib.sh"

desistir() {
  echo
  echo "  ✗ $1"
  echo
  [ -n "${2:-}" ] && {
    echo "    $2"
    echo
  }
  registrar "PARADA: $1"
  echo "  Pressione Enter para fechar."
  read -r _
  # Sem chamar `limpar` aqui: o `trap limpar EXIT ...` abaixo já dispara
  # quando o `exit 1` seguinte sai do script. Chamar os dois faria o túnel
  # ser derrubado e o `.env` reescrito duas vezes toda vez que este caminho
  # rodasse — inofensivo, mas redundante.
  exit 1
}

TUNEL_PID=""
APP_URL_ORIGINAL=""

# Devolve o mundo ao estado anterior, aconteça o que acontecer.
#
# Em `trap` além do fim normal: se alguém fechar a janela no meio, o `.env` não
# pode ficar apontando para um túnel que morreu — o painel subiria com uma URI
# de redirecionamento inválida e a próxima tentativa de conectar falharia com
# uma mensagem que não ajuda ninguém.
limpar() {
  [ -n "$TUNEL_PID" ] && kill "$TUNEL_PID" 2>/dev/null
  if [ -n "$APP_URL_ORIGINAL" ]; then
    definir_app_url "$APP_URL_ORIGINAL"
    registrar "APP_URL restaurada para $APP_URL_ORIGINAL"
  fi
}
trap limpar EXIT INT TERM

definir_app_url() {
  # `.env` tem modo 600 e precisa continuar assim: guarda a chave que decifra
  # todos os tokens de marketplace.
  local tmp
  tmp="$(mktemp)"
  chmod 600 "$tmp"
  sed "s|^APP_URL=.*|APP_URL=$1|" "$ENV" >"$tmp" && mv "$tmp" "$ENV"
  chmod 600 "$ENV"
}

echo
echo "  Conectar conta do marketplace"
echo "  ─────────────────────────────"
echo

# --- Pré-requisitos ----------------------------------------------------------

[ -f "$ENV" ] || desistir "Não encontrei o arquivo .env." \
  "Rode o start.command uma vez antes deste."

command -v cloudflared >/dev/null 2>&1 || desistir \
  "Falta o programa que cria o túnel seguro (cloudflared)." \
  "Abra o Terminal e rode:  brew install cloudflared"

APP_URL_ORIGINAL="$(grep '^APP_URL=' "$ENV" | head -1 | cut -d= -f2-)"
[ -n "$APP_URL_ORIGINAL" ] || desistir "Não encontrei APP_URL no .env."

DB_URL="$(grep '^DATABASE_URL=' "$ENV" | head -1 | cut -d= -f2-)"
[ -n "$DB_URL" ] || desistir "Não encontrei DATABASE_URL no .env."

# Sem a query string. O `?schema=public` do fim é parâmetro **do Prisma**; a
# libpq não o conhece e o psql recusa a URL inteira com "parâmetro da consulta
# de URI inválido". O banco é o mesmo — só o dialeto da URL difere.
DB_URL="${DB_URL%%\?*}"

# Quantas conexões reais já existem. É o marcador do "antes": o script sabe que
# deu certo quando aparecer uma a mais. O simulador não conta.
contar_conexoes() {
  psql "$DB_URL" -tAc \
    "SELECT count(*) FROM marketplace_connections WHERE status = 'ACTIVE' AND \"marketplaceId\" <> 'FAKE';" \
    2>/dev/null | tr -d ' '
}

ANTES="$(contar_conexoes)"
[ -n "$ANTES" ] || desistir "Não consegui falar com o banco de dados." \
  "Abra o painel (start.command) uma vez e tente de novo."

# --- Túnel -------------------------------------------------------------------

echo "  · Abrindo o túnel seguro…"
registrar "iniciando cloudflared"

cloudflared tunnel --url http://localhost:3000 >"$TUNEL_LOG" 2>&1 &
TUNEL_PID=$!

PUBLICA=""
for _ in $(seq 1 30); do
  PUBLICA="$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$TUNEL_LOG" | head -1)"
  [ -n "$PUBLICA" ] && break
  sleep 1
done

[ -n "$PUBLICA" ] || desistir "O túnel não abriu." \
  "Verifique sua conexão com a internet e tente de novo."

CALLBACK="$PUBLICA/api/oauth/mercado-livre/callback"
registrar "tunel em $PUBLICA"

definir_app_url "$PUBLICA"

# --- Instruções --------------------------------------------------------------

echo "  ✓ Túnel aberto"
echo
echo "  ══════════════════════════════════════════════════════════════"
echo
echo "  1) Feche a janela do painel e abra o start.command de novo."
echo "     (é o que faz o painel enxergar o endereço novo)"
echo
echo "  2) No site do Mercado Livre, em Minhas Aplicações, cole este"
echo "     endereço no campo \"URI de redirect\":"
echo
echo "     $CALLBACK"
echo
echo "     Confira também que o escopo offline_access está marcado —"
echo "     sem ele a conexão morre em algumas horas."
echo
echo "  3) No painel, vá em Configurações → Integrações, cadastre o"
echo "     Client ID e o Client Secret, e clique em Conectar conta."
echo
echo "  ══════════════════════════════════════════════════════════════"
echo
echo "  Deixe esta janela aberta. Eu aviso quando a conexão entrar."
echo

# --- Espera ------------------------------------------------------------------

# Vinte minutos: sobra para quem nunca criou aplicação no ML e vai ler cada
# campo. Passou disso, provavelmente a pessoa saiu — e um túnel esquecido
# aberto a noite toda é exatamente o que este script existe para evitar.
LIMITE=$((20 * 60))
DECORRIDO=0

while [ "$DECORRIDO" -lt "$LIMITE" ]; do
  sleep 5
  DECORRIDO=$((DECORRIDO + 5))

  AGORA="$(contar_conexoes)"
  if [ -n "$AGORA" ] && [ "$AGORA" -gt "$ANTES" ]; then
    echo "  ✓ Conta conectada!"
    echo
    echo "    O histórico dos últimos 30 dias está sendo importado agora,"
    echo "    em segundo plano. Daqui em diante as vendas novas entram"
    echo "    sozinhas, a cada minuto."
    echo
    registrar "conexao detectada"

    limpar
    TUNEL_PID=""
    APP_URL_ORIGINAL=""

    echo "  · Túnel fechado. A máquina voltou a ficar fechada."
    echo
    echo "  Falta só um passo: feche a janela do painel e abra o"
    echo "  start.command outra vez, para ele voltar ao endereço normal."
    echo
    echo "  Pressione Enter para fechar."
    read -r _
    exit 0
  fi

  # Sinal de vida a cada minuto, para a janela não parecer travada.
  if [ $((DECORRIDO % 60)) -eq 0 ]; then
    echo "  · Esperando… ($((DECORRIDO / 60)) min)"
  fi
done

desistir "Passaram 20 minutos e a conexão não entrou." \
  "Sem problema — abra este atalho de novo quando quiser tentar."
