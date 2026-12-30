#!/usr/bin/env bash
# Atualiza o servidor com a main: backup do banco, pull, build, migrations e verificação.
# Uso, no servidor: ./scripts/deploy.sh
set -euo pipefail

BRANCH=main
PASTA_BACKUP="${PASTA_BACKUP:-$HOME/backups-nfe}"
URL_PUBLICA="${URL_PUBLICA:-https://api.nfelab.com.br/api/v1}"
ESPERA_SEGUNDOS="${ESPERA_SEGUNDOS:-90}"

etapa() { printf '\n==> %s\n' "$1"; }
falhar() { printf '\nERRO: %s\n' "$1" >&2; exit 1; }

responde() { curl -fsS -m 5 -o /dev/null "$1" 2>/dev/null; }

aguardar_api() {
  local limite=$((SECONDS + ESPERA_SEGUNDOS)) endereco
  while [ "$SECONDS" -lt "$limite" ]; do
    endereco=$(docker compose port api 3000 2>/dev/null || true)
    if [ -n "$endereco" ] && responde "http://$endereco/api/v1"; then return 0; fi
    sleep 2
  done
  return 1
}

# Tudo dentro de uma função: o git pull pode trocar este arquivo durante a execução
main() {
  cd "$(dirname "${BASH_SOURCE[0]}")/.."

  etapa 'Conferindo o servidor'
  [ -f .env ] || falhar 'arquivo .env não encontrado.'
  [ "$(git branch --show-current)" = "$BRANCH" ] ||
    falhar "o servidor não está na $BRANCH. Rode: git switch $BRANCH"
  [ -z "$(git status --porcelain --untracked-files=no)" ] ||
    falhar 'há arquivos do projeto alterados no servidor. Veja com: git status'
  docker compose exec -T postgres true </dev/null 2>/dev/null || falhar 'o container do Postgres não está rodando.'

  etapa 'Backup do banco'
  umask 077 # o backup tem dados fiscais e pessoais
  mkdir -p "$PASTA_BACKUP"
  local backup
  backup="$PASTA_BACKUP/nfe-$(date +%F-%H%M%S).sql.gz"
  docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' </dev/null | gzip >"$backup" ||
    falhar 'o backup falhou. Nada foi atualizado.'
  gzip -dc "$backup" | grep -q 'PostgreSQL database dump complete' ||
    falhar "backup incompleto em $backup. Nada foi atualizado."
  echo "$backup ($(du -h "$backup" | cut -f1))"
  umask 022

  etapa "Baixando a $BRANCH"
  local anterior
  anterior=$(git rev-parse --short HEAD)
  git pull --ff-only origin "$BRANCH"

  etapa 'Gerando a nova versão (a atual continua no ar)'
  docker compose build api

  etapa 'Trocando a versão e aplicando as migrations'
  docker compose up -d
  if ! aguardar_api; then
    docker compose logs --tail 50 api >&2
    falhar "a API não respondeu em ${ESPERA_SEGUNDOS}s. Commit anterior: $anterior. Backup: $backup"
  fi

  etapa 'Verificando'
  # O comando termina com sucesso mesmo com pendências, que aparecem como "[ ]"
  local migrations
  migrations=$(docker compose exec -T api npx typeorm migration:show -d ./dist/config/data-source.js </dev/null) ||
    falhar 'não foi possível consultar as migrations.'
  echo "$migrations"
  case "$migrations" in
    *'[ ]'*) falhar 'há migrations pendentes. Confira se o .env tem DB_MIGRATIONS_RUN=true.' ;;
    *'[X]'*) ;;
    *) falhar 'a consulta das migrations não trouxe resultado.' ;;
  esac
  responde "$URL_PUBLICA" ||
    falhar "a API está no ar no servidor, mas $URL_PUBLICA não respondeu. Verifique o nginx."

  printf '\nOK: versão %s no ar em %s\n' "$(git rev-parse --short HEAD)" "$URL_PUBLICA"
}

main "$@"
exit
