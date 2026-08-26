#!/usr/bin/env bash
# Prepara o ambiente local. Idempotente — pode rodar quantas vezes quiser.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [ ! -f .env ]; then
  cp .env.example .env
  echo "✓ .env criado a partir de .env.example"
else
  echo "· .env já existe, mantido"
fi

# O Next só enxerga .env no diretório do app. Um link para a raiz mantém uma
# única fonte de verdade e faz `NEXT_PUBLIC_*` funcionar sem duplicar arquivo.
#
# No Windows, o Git Bash só cria link simbólico com `MSYS=winsymlinks:
# nativestrict`. Sem essa variável ele **não falha**: cai para uma cópia, em
# silêncio. Os dois arquivos nascem iguais e divergem na primeira edição da
# raiz — a API passa a ler uma coisa e o front outra, sem sinal nenhum.
# `nativestrict` faz ele falhar alto em vez de copiar. Exige modo desenvolvedor
# ligado (Configurações → Sistema → Para desenvolvedores), que dispensa
# administrador. No macOS e no Linux a variável é ignorada.
#
# Hard link não resolve: `sed -i` (abaixo) e editores que salvam de forma
# atômica gravam um arquivo novo e renomeiam por cima, trocando o inode e
# desfazendo o link sem aviso. O link simbólico aponta para o caminho e
# sobrevive aos dois.
export MSYS=winsymlinks:nativestrict
if [ ! -e apps/web/.env ]; then
  ln -s ../../.env apps/web/.env
  echo "✓ apps/web/.env → ../../.env"
else
  echo "· apps/web/.env já existe, mantido"
fi

# --- Chave do cofre de tokens -----------------------------------------------
#
# Gerada aqui, e não deixada em branco no exemplo, porque sem ela a API recusa
# subir — e o primeiro contato de quem instala seria um erro de validação de
# ambiente, num passo que ele não tem como adivinhar.
#
# **Só é gerada quando está vazia.** Sobrescrever uma chave existente tornaria
# ilegível todo token de marketplace já gravado: eles são cifrados com ela, e
# não há como recuperá-los depois.
if grep -qE '^ENCRYPTION_KEY=$' .env; then
  chave="$(openssl rand -hex 32)"
  # `-i ''` é a forma que funciona no sed do macOS e do BSD; o do GNU aceita
  # o argumento vazio como sufixo de backup e não cria arquivo extra.
  sed -i '' -e "s|^ENCRYPTION_KEY=$|ENCRYPTION_KEY=${chave}|" .env 2>/dev/null ||
    sed -i -e "s|^ENCRYPTION_KEY=$|ENCRYPTION_KEY=${chave}|" .env
  echo "✓ ENCRYPTION_KEY gerada (cofre dos tokens de marketplace)"
else
  echo "· ENCRYPTION_KEY já definida, mantida"
fi

echo
echo "Pronto. Próximo passo:"
echo "  pnpm db:setup    cria bancos, aplica migrations e popula"
