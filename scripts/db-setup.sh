#!/usr/bin/env bash
# Cria os bancos locais, aplica migrations e popula. Idempotente.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [ ! -f .env ]; then
  echo "✗ .env não encontrado. Rode 'pnpm setup' primeiro." >&2
  exit 1
fi

# --- Ferramentas e serviços -------------------------------------------------
#
# O miolo deste script (papel, bancos, migrations, seed) é idêntico nas duas
# plataformas. Só divergem "onde está o psql" e "como se liga um serviço".
case "$(uname -s)" in
  MINGW* | MSYS* | CYGWIN*) SO=windows ;;
  *) SO=unix ;;
esac

if [ "$SO" = windows ]; then
  for candidate in "/c/Program Files/PostgreSQL/17/bin" "/c/Program Files/PostgreSQL/18/bin"; do
    [ -d "$candidate" ] && export PATH="$candidate:$PATH"
  done
  # O instalador do Windows não cria papel para o usuário do sistema. Sem isto,
  # `psql -d postgres` tentaria conectar como o usuário do Windows, que não
  # existe no banco, e falharia com "role does not exist".
  #
  # A senha **não** vem daqui: sai do %APPDATA%\postgresql\pgpass.conf, que o
  # libpq lê sozinho. É o que evita credencial escrita no repositório e evita
  # rebaixar o pg_hba.conf para "trust" — que é o que o Homebrew faz no macOS,
  # e a razão de o caminho Unix abaixo não precisar de nada disso.
  export PGUSER="${PGUSER:-postgres}"
  export PGHOST="${PGHOST:-localhost}"
else
  # psql do Homebrew não entra no PATH por padrão.
  for candidate in /opt/homebrew/opt/postgresql@17/bin /usr/local/opt/postgresql@17/bin; do
    [ -d "$candidate" ] && export PATH="$candidate:$PATH"
  done
fi

if ! command -v createdb >/dev/null 2>&1; then
  if [ "$SO" = windows ]; then
    echo "✗ PostgreSQL não encontrado. Instale com:" >&2
    echo "    winget install PostgreSQL.PostgreSQL.17" >&2
  else
    echo "✗ PostgreSQL não encontrado. Instale com 'brew install postgresql@17'." >&2
  fi
  exit 1
fi

if ! pg_isready -q 2>/dev/null; then
  echo "· Postgres parado, iniciando…"
  if [ "$SO" = windows ]; then
    # O instalador registra o serviço como automático, então isto quase nunca
    # roda. Quando roda e falha, é falta de privilégio — e a mensagem do
    # Windows não deixa isso claro, então dizemos aqui.
    net start postgresql-x64-17 >/dev/null 2>&1 || {
      echo "✗ Não consegui iniciar o serviço postgresql-x64-17." >&2
      echo "  Abra um PowerShell como administrador e rode:" >&2
      echo "    Start-Service postgresql-x64-17" >&2
      exit 1
    }
  else
    brew services start postgresql@17 >/dev/null
  fi
  sleep 3
fi

if ! command -v redis-cli >/dev/null 2>&1; then
  : # sem redis-cli não há como checar; o app falha depois com mensagem própria.
elif redis-cli ping >/dev/null 2>&1; then
  : # já está no ar.
else
  echo "· Redis parado, iniciando…"
  if [ "$SO" = windows ]; then
    # Build MSYS2 portátil: não há serviço do Windows, sobe como processo
    # comum. O diretório atual importa — a config usa caminho relativo de
    # propósito, porque caminho absoluto é mastigado duas vezes (o MSYS2
    # resolve em estilo POSIX, o Git Bash converte para o formato do Windows).
    REDIS_HOME="${REDIS_HOME:-$HOME/Redis}"
    if [ ! -f "$REDIS_HOME/redis.conf" ]; then
      echo "✗ redis.conf não encontrado em $REDIS_HOME." >&2
      echo "  Defina REDIS_HOME apontando para a pasta com o redis.conf." >&2
      exit 1
    fi
    (cd "$REDIS_HOME" && redis-server redis.conf >/dev/null 2>&1 &)
  else
    brew services start redis >/dev/null
  fi
  sleep 2
fi

# Sem SUPERUSER, e isso não é detalhe: superusuário ignora Row Level Security
# por completo — inclusive com FORCE, e sem erro nenhum. O isolamento entre
# empresas passaria a existir só no papel, sem sinal de que parou de funcionar.
psql -d postgres -tAc "SELECT 1 FROM pg_roles WHERE rolname='sld'" | grep -q 1 \
  || psql -d postgres -q -c "CREATE ROLE sld WITH LOGIN PASSWORD 'sld' CREATEDB NOSUPERUSER"

# Instalação antiga pode ter criado o papel como superusuário.
if psql -d postgres -tAc "SELECT rolsuper FROM pg_roles WHERE rolname='sld'" | grep -q t; then
  psql -d postgres -q -c "ALTER ROLE sld NOSUPERUSER"
  echo "✓ papel sld rebaixado de SUPERUSER (exigência do RLS)"
fi

for db in sales_live_dashboard sales_live_dashboard_shadow sales_live_dashboard_test sales_live_dashboard_test_api; do
  if psql -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$db'" | grep -q 1; then
    echo "· $db já existe"
  else
    createdb -O sld "$db"
    echo "✓ $db criado"
  fi
done

pnpm --filter @sld/infrastructure db:deploy
pnpm --filter @sld/infrastructure db:seed

echo
echo "Pronto."
echo "  pnpm dev        sobe web (:3000) e api (:3333)"
echo "  pnpm test       unidade e integração"
echo "  pnpm test:e2e   ponta a ponta (exige 'pnpm dev' rodando)"
