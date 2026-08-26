# Compartilhado entre start.command e conectar.command.
#
# Só o que é puramente mecânico mora aqui — nenhuma decisão de negócio, nenhum
# fluxo específico de um dos dois atalhos. Os dois continuam autocontidos no
# resto: `desistir`/`limpar`/`trap` de cada um têm semântica própria (um sobe
# processo e mantém a janela aberta; o outro abre um túnel temporário e o
# fecha), e duplicar isso teria custo maior do que o ganho de unificar.
#
# Precisa ser lido com `source`, depois que o script chamador já resolveu a
# própria pasta (`cd "$(dirname "${BASH_SOURCE[0]}")"`) — este arquivo não
# pode resolver o próprio caminho antes disso, e por isso não tenta.
#
# `$LOG` já precisa estar definida por quem chama `source`: `registrar()`
# grava nela, e cada atalho decide o próprio arquivo de log.

# `SO` fica exportada porque os dois atalhos ramificam nela — serviço, porta e
# abertura de navegador não têm forma comum entre macOS e Windows.
case "$(uname -s)" in
  MINGW* | MSYS* | CYGWIN*) SO=windows ;;
  Darwin) SO=macos ;;
  *) SO=linux ;;
esac
export SO

if [ "$SO" = windows ]; then
  # Node e pnpm. O atalho não pode depender do PATH de quem abriu: quem dá
  # duplo clique não tem terminal, e uma sessão herdada de antes da instalação
  # não enxerga o que o winget acrescentou. Sem isto o painel morre em
  # "pnpm: command not found" — mensagem que não diz nada a quem só quer ver
  # as vendas.
  #
  # Duas origens, nesta ordem: o instalador oficial (Program Files) e o pacote
  # portátil do winget, cujo caminho carrega a versão — daí o glob, senão a
  # primeira atualização quebraria o atalho.
  for candidato in "/c/Program Files/nodejs"; do
    [ -d "$candidato" ] && export PATH="$candidato:$PATH"
  done
  for candidato in "$HOME"/AppData/Local/Microsoft/WinGet/Packages/*NodeJS*/node-v*/; do
    [ -d "$candidato" ] && export PATH="${candidato%/}:$PATH"
  done

  for candidato in "/c/Program Files/PostgreSQL/17/bin" "/c/Program Files/PostgreSQL/18/bin"; do
    [ -d "$candidato" ] && export PATH="$candidato:$PATH"
  done
  # O Redis do winget é portátil e o caminho carrega a versão, então
  # localizamos por glob em vez de fixar — senão a primeira atualização do
  # pacote quebraria o atalho.
  for candidato in "$HOME"/AppData/Local/Microsoft/WinGet/Packages/*redis-windows*/Redis-*/; do
    [ -d "$candidato" ] && export PATH="${candidato%/}:$PATH"
  done
  # O instalador do Windows não cria papel para o usuário do sistema; sem isto
  # o `pg_isready` tenta conectar como o usuário do Windows e sempre falha, o
  # que faria o atalho achar que o banco está parado e tentar subi-lo em laço.
  # A senha sai do %APPDATA%\postgresql\pgpass.conf, nunca daqui.
  export PGUSER="${PGUSER:-postgres}"
  export PGHOST="${PGHOST:-localhost}"
else
  export PATH="/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:$PATH"
  # psql/pg_isready do Homebrew não entram no PATH por padrão.
  for candidato in /opt/homebrew/opt/postgresql@17/bin /usr/local/opt/postgresql@17/bin; do
    [ -d "$candidato" ] && export PATH="$candidato:$PATH"
  done
fi

registrar() {
  printf '[%s] %s\n' "$(date '+%d/%m %H:%M:%S')" "$1" >>"$LOG"
}

# --- Diferenças de sistema, num lugar só -------------------------------------

# Abre o navegador no endereço dado.
abrir_navegador() {
  if [ "$SO" = windows ]; then
    # O `start` é embutido do cmd, não um executável — daí o `cmd //c`. O ""
    # é o título da janela: sem ele o cmd trata a URL como título e não abre
    # nada, silenciosamente.
    cmd //c start "" "$1" >/dev/null 2>&1
  else
    open "$1"
  fi
}

# Mata quem estiver escutando na porta. Só quem escuta: incluir quem tem uma
# *conexão* para ela derrubaria o próprio navegador aberto no painel.
liberar_porta() {
  if [ "$SO" = windows ]; then
    netstat -ano 2>/dev/null |
      grep -E "^ +TCP +[0-9.]+:$1 +.*LISTENING" |
      awk '{print $5}' | sort -u |
      while read -r pid; do
        [ -n "$pid" ] && [ "$pid" != "0" ] && taskkill //F //PID "$pid" >/dev/null 2>&1
      done
  else
    lsof -ti "tcp:$1" -sTCP:LISTEN 2>/dev/null | xargs kill -9 2>/dev/null
  fi
}

# Sobe o Postgres. No Windows é serviço; no macOS, Homebrew.
iniciar_postgres() {
  if [ "$SO" = windows ]; then
    # `net start` exige administrador. O instalador registra o serviço como
    # automático, então na prática ele já está no ar e isto é um no-op.
    net start postgresql-x64-17 >>"$LOG" 2>&1 ||
      net start postgresql-x64-18 >>"$LOG" 2>&1 || true
  else
    brew services start postgresql@17 >>"$LOG" 2>&1
  fi
}

# Sobe o Redis. No Windows é build portátil, sem serviço: processo comum,
# iniciado de dentro da própria pasta porque a config usa caminho relativo
# (caminho absoluto é convertido duas vezes — MSYS2 e Git Bash — e quebra).
iniciar_redis() {
  if [ "$SO" = windows ]; then
    local casa="${REDIS_HOME:-$HOME/Redis}"
    if [ ! -f "$casa/redis.conf" ]; then
      registrar "redis.conf nao encontrado em $casa"
      return 1
    fi
    (cd "$casa" && redis-server redis.conf >>"$LOG" 2>&1 &)
  else
    brew services start redis >>"$LOG" 2>&1
  fi
}

# Diz se o PID informado ainda é uma instância deste atalho. PID é reciclado,
# então confirmar que o número existe não basta — é preciso olhar o comando.
processo_e_o_atalho() {
  local pid="$1"
  [ -n "$pid" ] || return 1
  if [ "$SO" = windows ]; then
    # `tasklist` não mostra a linha de comando; o WMI mostra. Custa meio
    # segundo, e roda uma vez só, na abertura.
    powershell -NoProfile -Command \
      "\$p = Get-CimInstance Win32_Process -Filter 'ProcessId=$pid' -ErrorAction SilentlyContinue; if (\$p -and \$p.CommandLine -match 'start.command') { exit 0 } else { exit 1 }" \
      >/dev/null 2>&1
  else
    kill -0 "$pid" 2>/dev/null &&
      ps -p "$pid" -o command= 2>/dev/null | grep -q "start.command"
  fi
}
