#!/usr/bin/env bash
set -euo pipefail

# Configuracoes (podem ser sobrescritas via variaveis de ambiente)
APP_DIR="${APP_DIR:-/home/vinicius/www/rastreio-chatbot-telegram}"
SERVICE_NAME="${SERVICE_NAME:-rastreio-bot}"
BRANCH="${BRANCH:-main}"
LOCK_FILE="${LOCK_FILE:-/tmp/rastreio-deploy.lock}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8080}"
NVM_NODE_BIN="${NVM_NODE_BIN:-/home/vinicius/.nvm/versions/node/v24.18.0/bin}"
BACKUP_DIR="${BACKUP_DIR:-/home/vinicius/data/rastreio/backups}"
DB_FILE="${DB_FILE:-/home/vinicius/data/rastreio/dev.db}"

export PATH="${NVM_NODE_BIN}:$PATH"

log() {
  echo "[deploy $(date '+%Y-%m-%d %H:%M:%S')] $*"
}

# Impede dois deploys simultaneos
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  log "ERROR: Outro deploy ja esta em andamento (lock: $LOCK_FILE)."
  exit 1
fi

cd "$APP_DIR"

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  log "ERROR: node ou npm nao encontrado no PATH ($PATH)."
  exit 1
fi

PREV_COMMIT="$(git rev-parse HEAD)"
ROLLBACK_NEEDED=0

rollback() {
  local exit_code=$?
  if [ "$ROLLBACK_NEEDED" -eq 1 ]; then
    log "ERROR: Falha detectada (exit $exit_code). Iniciando rollback para $PREV_COMMIT..."
    set +e
    git reset --hard "$PREV_COMMIT"
    npm ci --no-audit --no-fund
    npm run build
    sudo systemctl restart "$SERVICE_NAME"
    log "Rollback concluido para $PREV_COMMIT."
  fi
  exit "$exit_code"
}
trap rollback ERR

log "Iniciando deploy a partir de $PREV_COMMIT (branch: $BRANCH)..."

git fetch origin "$BRANCH"
TARGET_COMMIT="$(git rev-parse "origin/$BRANCH")"

if [ "$PREV_COMMIT" = "$TARGET_COMMIT" ]; then
  log "Ja esta no commit mais recente ($TARGET_COMMIT). Nada a fazer."
  exit 0
fi

# Backup do SQLite antes de qualquer alteracao
if [ -f "$DB_FILE" ]; then
  mkdir -p "$BACKUP_DIR"
  BACKUP_PATH="${BACKUP_DIR}/dev-$(date '+%Y%m%d-%H%M%S').db"
  cp "$DB_FILE" "$BACKUP_PATH"
  log "Backup do banco salvo em $BACKUP_PATH"
  # Mantem apenas os 5 backups mais recentes
  ls -1t "${BACKUP_DIR}"/dev-*.db 2>/dev/null | tail -n +6 | xargs -r rm -f
fi

ROLLBACK_NEEDED=1

git reset --hard "$TARGET_COMMIT"

# Instala dependencias somente se package-lock.json mudou
if git diff --name-only "$PREV_COMMIT" "$TARGET_COMMIT" | grep -q '^package-lock\.json$'; then
  log "package-lock.json alterado. Executando npm ci..."
  npm ci --no-audit --no-fund
else
  log "package-lock.json inalterado. Pulando npm ci."
fi

log "Aplicando migrations do Prisma (se houver)..."
npx prisma migrate deploy

log "Gerando Prisma Client e compilando TypeScript..."
npm run build

log "Reiniciando servico $SERVICE_NAME..."
sudo systemctl restart "$SERVICE_NAME"

# Health check com ate 10 tentativas (1s de intervalo)
log "Verificando health check em $HEALTH_URL..."
HEALTH_OK=0
for i in $(seq 1 10); do
  if curl -sf --max-time 2 "$HEALTH_URL" >/dev/null 2>&1; then
    HEALTH_OK=1
    break
  fi
  log "Aguardando servidor subir ($i/10)..."
  sleep 1
done

if [ "$HEALTH_OK" -ne 1 ]; then
  log "ERROR: Health check falhou em $HEALTH_URL apos restart."
  exit 1
fi

if ! sudo systemctl is-active --quiet "$SERVICE_NAME"; then
  log "ERROR: Servico $SERVICE_NAME nao esta ativo."
  exit 1
fi

ROLLBACK_NEEDED=0
log "Deploy concluido com sucesso! Commit ativo: $TARGET_COMMIT"
